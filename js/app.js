/* Creapix64 Web — input, UI, server persistence */
(function () {
'use strict';
const E = window.MPEngine;
const eng = new E.Engine();
const $ = id => document.getElementById(id);
const canvas = $('canvas');
const ctx = canvas.getContext('2d');
const imageData = ctx.createImageData(E.W, E.H);
const gridCanvas = document.createElement('canvas');
gridCanvas.width = E.W * 4; gridCanvas.height = E.H * 4;
const gctx = gridCanvas.getContext('2d');
const scratchPage = E.newPage();

let zoom = 3, camX = 0, camY = 0;
let onionSkin = false;
let c64Aspect = false;
const ASPECT = 1.2;   /* VIC-II pixel width/height ratio for Koala multicolour */
function dispW() { return E.W * zoom * (c64Aspect ? ASPECT : 1); }
function dispH() { return E.H * zoom; }
let drawing = false, rightBtn = false, panning = false;
let dragX0 = 0, dragY0 = 0, dragX1 = 0, dragY1 = 0, dragActive = false;
let spaceDown = false, shiftDown = false, altDown = false, ctrlDown = false;
let anchorX = 0, anchorY = 0;


function setStatus(s) { $('status').textContent = s; }
function toast(s) { setStatus(s); }
function palRGB(c) {
  const v = (window.MP_PALETTES[eng.palette] || window.MP_PALETTES[0]).rgb[c];
  return `rgb(${v[0]},${v[1]},${v[2]})`;
}
function base64Encode(buf) {
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  }
  return btoa(s);
}
function base64Decode(s) {
  const raw = atob(s);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}
function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* ---- Rendering ---- */
function render() {
  const rgba = E.renderRGBA(eng.current, eng.palette, eng.colorClashView, eng.ditherTransparency);
  if (onionSkin && eng.page > 0) {
    // Ghost the previous page at 50% over the current page (an opaque black
    // current background would otherwise hide anything composited underneath).
    const prev = E.renderRGBA(eng.pages[eng.page - 1], eng.palette, false, false);
    const dst = imageData.data;
    for (let i = 0; i < E.W * E.H; i++) {
      const o = i * 4;
      const a = rgba[o + 3] / 255;
      const p = (prev[o + 3] / 255) * 0.5;
      const outA = p + a * (1 - p);
      if (outA === 0) { dst[o+3] = 0; continue; }
      for (let k = 0; k < 3; k++)
        dst[o + k] = Math.round((prev[o + k] * p + rgba[o + k] * a * (1 - p)) / outA);
      dst[o + 3] = Math.round(outA * 255);
    }
    ctx.putImageData(imageData, 0, 0);
  } else {
    imageData.data.set(rgba);
    ctx.putImageData(imageData, 0, 0);
  }
  canvas.style.width = dispW() + 'px';
  canvas.style.height = dispH() + 'px';
  canvas.style.left = camX + 'px';
  canvas.style.top = camY + 'px';
  $('pageLabel').textContent = `Page ${eng.page + 1} / ${E.PAGES}`;
  $('zoomLabel').textContent = `Zoom ${zoom.toFixed(1)}×`;
  $('undoInfo').textContent = `Undo: ${eng.undoStack.length}  Redo: ${eng.redoStack.length}`;
  refreshPageDots();
  drawGridOverlay();
}

function pageHasContent(p) {
  const c = p.c, d = p.d;
  for (let i = 0; i < c.length; i++) {
    if (c[i] !== 0 || d[i] !== 0) return true;
  }
  return false;
}
function refreshPageDots() {
  const box = $('pageDots');
  if (!box.children.length) {
    for (let i = 0; i < E.PAGES; i++) {
      const b = document.createElement('button');
      b.className = 'dot';
      b.title = 'Page ' + (i + 1);
      b.addEventListener('click', () => switchPage(i));
      box.appendChild(b);
    }
  }
  for (let i = 0; i < E.PAGES; i++) {
    const b = box.children[i];
    b.classList.toggle('active', i === eng.page);
    b.classList.toggle('has', i !== eng.page && pageHasContent(eng.pages[i]));
  }
}
function switchPage(n) {
  if (n < 0 || n >= E.PAGES || n === eng.page) return;
  eng.page = n;
  render();
}
$('pageDots').addEventListener('wheel', e => {
  e.preventDefault();
  switchPage(eng.page + (e.deltaY < 0 ? 1 : -1));
}, { passive: false });

function drawGridOverlay() {
  let overlay = document.getElementById('gridOverlay');
  const w = gridCanvas.width, h = gridCanvas.height;
  if (!overlay) {
    overlay = document.createElement('canvas');
    overlay.id = 'gridOverlay';
    overlay.width = w; overlay.height = h;
    overlay.style.cssText = 'position:absolute;pointer-events:none;image-rendering:pixelated';
    $('viewport').appendChild(overlay);
  }
  gctx.clearRect(0, 0, w, h);
  if (eng.cellGrid && zoom >= 2.0) {
    gctx.strokeStyle = 'rgba(90,90,90,.6)'; gctx.lineWidth = 1;
    for (let x = 0; x <= E.GW; x++) { gctx.beginPath(); gctx.moveTo(x * 32, 0); gctx.lineTo(x * 32, h); gctx.stroke(); }
    for (let y = 0; y <= E.GH; y++) { gctx.beginPath(); gctx.moveTo(0, y * 32); gctx.lineTo(w, y * 32); gctx.stroke(); }
  }
  if (eng.pixelGrid && zoom >= 4.0) {
    gctx.strokeStyle = 'rgba(60,60,60,.25)'; gctx.lineWidth = 1;
    for (let x = 0; x <= E.W; x++) { gctx.beginPath(); gctx.moveTo(x * 4, 0); gctx.lineTo(x * 4, h); gctx.stroke(); }
    for (let y = 0; y <= E.H; y++) { gctx.beginPath(); gctx.moveTo(0, y * 4); gctx.lineTo(w, y * 4); gctx.stroke(); }
  }
  overlay.style.width = dispW() + 'px';
  overlay.style.height = dispH() + 'px';
  overlay.style.left = camX + 'px';
  overlay.style.top = camY + 'px';
  const oc = overlay.getContext('2d');
  oc.clearRect(0, 0, w, h);
  oc.imageSmoothingEnabled = false;
  oc.drawImage(gridCanvas, 0, 0);
  if (dragActive && drawing) {
    drawShapePreview(oc, w, h);
  }
  if (window.CPCollab) window.CPCollab.drawCursors(oc);
}

/* Render the pending shape using the engine's real brush/pattern semantics,
 * composited semi-transparently over the live canvas so the user sees exactly
 * what will be committed on mouse-up. */
function drawShapePreview(oc, w, h) {
  const bg = eng.current;
  scratchPage.c.set(bg.c); scratchPage.d.set(bg.d); scratchPage.bg = bg.bg;

  if (eng.tool === E.TOOL_GRAB) {
    const ax = Math.min(dragX0, dragX1), bx = Math.max(dragX0, dragX1);
    const ay = Math.min(dragY0, dragY1), by = Math.max(dragY0, dragY1);
    oc.strokeStyle = '#e7a801'; oc.lineWidth = 2;
    oc.strokeRect(ax * 4, ay * 4, (bx - ax + 1) * 4, (by - ay + 1) * 4);
    return;
  }

  // Stamp directly into scratchPage with a lightweight page-scoped context so
  // the preview uses the exact same brush/pattern/colour rules as the commit.
  const scope = {
    current: scratchPage, pages: [scratchPage], page: 0,
    fg: eng.fg, bk: eng.bk,
    brushSize: eng.brushSize, lineStep: eng.lineStep, roundBrush: eng.roundBrush,
    activePattern: eng.activePattern,
    hasGrabbed: eng.hasGrabbed, grabbed: eng.grabbed,
    brushes: eng.brushes, activeBrushSlot: eng.activeBrushSlot,
    shiftDitherOnly: eng.shiftDitherOnly, altColorOnly: eng.altColorOnly,
    applyPixel: function (x, y, right, ditherOn) {
      if (x < 0 || x >= E.W || y < 0 || y >= E.H) return;
      const i = y * E.W + x;
      const a = right ? this.bk : this.fg, b = right ? this.fg : this.bk;
      if (!this.shiftDitherOnly) scratchPage.c[i] = (a & 15) | ((b & 15) << 4);
      if (!this.altColorOnly) scratchPage.d[i] = ditherOn ? 1 : 0;
    },
    stamp: function (x, y, right) { eng.stamp.call(this, x, y, right); },
    line: eng.line, rect: eng.rect, circle: eng.circle
  };

  if (eng.tool === E.TOOL_LINE) scope.line(dragX0, dragY0, dragX1, dragY1, rightBtn);
  else if (eng.tool === E.TOOL_RECT) scope.rect(dragX0, dragY0, dragX1, dragY1, rightBtn, shiftDown);
  else if (eng.tool === E.TOOL_CIRCLE) {
    const r = Math.round(Math.hypot(dragX1 - dragX0, dragY1 - dragY0));
    scope.circle(dragX0, dragY0, r, rightBtn, shiftDown);
  }

  const rgba = E.renderRGBA(scratchPage, eng.palette, false, false);
  // Guide outline FIRST, offset outside the shape so it never hides the
  // painted stroke (especially with a 1px brush).
  oc.save();
  oc.strokeStyle = 'rgba(231,168,1,.75)'; oc.lineWidth = 1;
  oc.setLineDash([4, 4]);
  if (eng.tool === E.TOOL_RECT || eng.tool === E.TOOL_CIRCLE) {
    const ax = Math.min(dragX0, dragX1), bx = Math.max(dragX0, dragX1);
    const ay = Math.min(dragY0, dragY1), by = Math.max(dragY0, dragY1);
    const pad = 2 + eng.brushSize;
    oc.strokeRect(ax * 4 - pad, ay * 4 - pad,
                  (bx - ax + 1) * 4 + pad * 2, (by - ay + 1) * 4 + pad * 2);
  } else if (eng.tool === E.TOOL_LINE) {
    oc.beginPath();
    oc.moveTo(dragX0 * 4, dragY0 * 4);
    oc.lineTo(dragX1 * 4, dragY1 * 4);
    oc.stroke();
  }
  oc.restore();

  // Draw changed pixels on top at full backing resolution (4x).
  const scale = 4;
  for (let y = 0; y < E.H; y++) {
    for (let x = 0; x < E.W; x++) {
      const i = y * E.W + x;
      if (scratchPage.c[i] === bg.c[i] && scratchPage.d[i] === bg.d[i]) continue;
      const o = i * 4;
      oc.fillStyle = `rgb(${rgba[o]},${rgba[o+1]},${rgba[o+2]})`;
      oc.fillRect(x * scale, y * scale, scale, scale);
    }
  }
  void changedCount;
}

function fitCanvas() {
  const vp = $('viewport');
  const ax = c64Aspect ? ASPECT : 1;
  zoom = Math.min((vp.clientWidth - 24) / (E.W * ax), (vp.clientHeight - 24) / E.H);
  zoom = Math.max(0.5, Math.min(12, zoom));
  camX = Math.round((vp.clientWidth - dispW()) / 2);
  camY = Math.round((vp.clientHeight - dispH()) / 2);
  render();
}
function screenToCanvas(sx, sy) {
  const x = Math.floor((sx - camX) / (zoom * (c64Aspect ? ASPECT : 1)));
  const y = Math.floor((sy - camY) / zoom);
  return { x, y, inside: x >= 0 && x < E.W && y >= 0 && y < E.H };
}

/* ---- Drawing ---- */
function startDraw(ev, right) {
  const pt = screenToCanvas(ev.clientX - $('viewport').getBoundingClientRect().left,
                            ev.clientY - $('viewport').getBoundingClientRect().top);
  if (!pt.inside) return;
  eng.begin();
  drawing = true;
  rightBtn = right;
  dragX0 = dragX1 = anchorX = pt.x;
  dragY0 = dragY1 = anchorY = pt.y;
  dragActive = [E.TOOL_LINE, E.TOOL_RECT, E.TOOL_CIRCLE, E.TOOL_GRAB].includes(eng.tool);
  if (eng.tool === E.TOOL_PIXEL || eng.tool === E.TOOL_FILL) {
    applyTool(pt.x, pt.y);
  }
  render();
}
function snapStraight(x0, y0, x, y) {
  const dx = x - x0, dy = y - y0;
  const a = Math.atan2(dy, dx);
  const snap = Math.round(a / (Math.PI / 4)) * (Math.PI / 4);
  const len = Math.hypot(dx, dy);
  let sx = Math.round(x0 + Math.cos(snap) * len);
  let sy = Math.round(y0 + Math.sin(snap) * len);
  if (Math.abs(Math.sin(snap)) < 0.01) sy = y0;
  else if (Math.abs(Math.cos(snap)) < 0.01) sx = x0;
  else { const s = Math.round((Math.abs(dx) + Math.abs(dy)) / 2); sx = x0 + Math.sign(dx || 1) * s; sy = y0 + Math.sign(dy || 1) * s; }
  return [sx, sy];
}
function applyTool(x, y) {
  if (eng.tool === E.TOOL_PIXEL) eng.line(dragX1, dragY1, x, y, rightBtn);
  else if (eng.tool === E.TOOL_FILL) eng.floodFill(x, y, rightBtn);
}
function endDraw() {
  if (!drawing) return;
  drawing = false;
  if (eng.tool === E.TOOL_LINE) {
    let ex = dragX1, ey = dragY1;
    if (shiftDown) [ex, ey] = snapStraight(anchorX, anchorY, ex, ey);
    eng.line(dragX0, dragY0, ex, ey, rightBtn);
  }
  else if (eng.tool === E.TOOL_RECT) eng.rect(dragX0, dragY0, dragX1, dragY1, rightBtn, shiftDown);
  else if (eng.tool === E.TOOL_CIRCLE) {
    const r = Math.round(Math.hypot(dragX1 - dragX0, dragY1 - dragY0));
    eng.circle(dragX0, dragY0, r, rightBtn, shiftDown);
  } else if (eng.tool === E.TOOL_GRAB) eng.grabBrush(dragX0, dragY0, dragX1, dragY1);
  eng.commit();
  dragActive = false;
  render();
  refreshSlots();
  scheduleAutosave();
}
function updateModifiers() {
  eng.shiftDitherOnly = ctrlDown;
  eng.altColorOnly = altDown;
}
let autosaveTimer = null;
function scheduleAutosave() {
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(() => serverSave('autosave.kla', true), 4000);
}

function collectAnimationFrames() {
  const frames = [];
  for (let p = 0; p < E.PAGES; p++) {
    const pg = eng.pages[p];
    if (!pageHasContent(pg)) continue;
    const indices = new Uint8Array(E.W * E.H);
    for (let i = 0; i < indices.length; i++)
      indices[i] = (pg.d[i] ? (pg.c[i] >> 4) : (pg.c[i] & 15)) & 15;
    frames.push({ page: p, indices });
  }
  return frames;
}
function gifDelayCs() {
  return Math.max(2, Math.min(255, +$('gifDelay').value || 10));
}
function exportGIF() {
  const frames = collectAnimationFrames();
  if (!frames.length) { toast('No non-empty pages to export'); return; }
  const delayCs = gifDelayCs();
  for (const f of frames) f.delayCs = delayCs;
  const pal = (window.MP_PALETTES[eng.palette] || window.MP_PALETTES[0]).rgb;
  const bytes = window.MPGif.encodeGIF(frames, window.MPGif.makePalette(pal), E.W, E.H);
  download(new Blob([bytes], { type: 'image/gif' }), 'creapix64-animation.gif');
  toast(`Exported ${frames.length} pages to GIF`);
}

/* ---- Sharing (URL is the identity, no login) ---- */
async function createShareLink() {
  try {
    const b64 = base64Encode(E.saveKla(eng.current));
    const r = await fetch('api.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ share: b64, palette: eng.palette, owner: ownerToken() })
    });
    const j = await r.json();
    if (!r.ok || !j.id) throw new Error(j.error || 'share failed');
    rememberSave(j.id);
    const url = new URL(location.href);
    url.search = '?id=' + j.id;
    const link = url.toString();
    history.replaceState(null, '', url.pathname + url.search);
    try { await navigator.clipboard.writeText(link); toast('Share link copied: ' + link); }
    catch (e) { toast('Share link: ' + link); }
    return link;
  } catch (err) { toast('Share failed: ' + err.message); }
}
async function deleteShared(id) {
  if (!confirm('Delete saved artwork ' + id + ' from the server?')) return;
  try {
    const r = await fetch('api.php', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ delete: id, owner: ownerToken() })
    });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || 'delete failed');
    try { localStorage.setItem(SAVES_KEY, JSON.stringify(getMySaves().filter(s => s.id !== id))); } catch (e) {}
    refreshSaveList();
    toast('Deleted save ' + id);
  } catch (err) { toast('Delete failed: ' + err.message); }
}
async function loadShared(id) {
  try {
    const r = await fetch('api.php?share=' + encodeURIComponent(id) + '&owner=' + encodeURIComponent(ownerToken()), { cache: 'no-store' });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || 'not_found');
    eng.loadPage(E.loadKla(base64Decode(j.data)));
    if (typeof j.palette === 'number' && j.palette >= 0 && j.palette < 5) eng.palette = j.palette;
    refreshColors(); render();
    toast('Shared drawing loaded (' + id + ')');
  } catch (err) {
    // URL identity is preserved — never silently reset to index.html
    toast('Shared link unavailable (' + id + ') — address kept');
  }
}

/* ---- Animation preview overlay ---- */
let gifFrames = [], gifIndex = 0, gifTimer = null, gifPlaying = false;
function renderGifFrame() {
  if (!gifFrames.length) return;
  const f = gifFrames[gifIndex];
  const pal = (window.MP_PALETTES[eng.palette] || window.MP_PALETTES[0]).rgb;
  const c = $('gifCanvas'), g = c.getContext('2d');
  const im = g.createImageData(E.W, E.H), d = im.data;
  for (let i = 0; i < E.W * E.H; i++) {
    const rgb = pal[f.indices[i]], o = i * 4;
    d[o] = rgb[0]; d[o+1] = rgb[1]; d[o+2] = rgb[2]; d[o+3] = 255;
  }
  g.putImageData(im, 0, 0);
  $('gifFrameInfo').textContent = `Frame ${gifIndex + 1} / ${gifFrames.length} · Page ${f.page + 1}`;
}
function gifRestartTimer() {
  clearInterval(gifTimer);
  if (!gifPlaying || gifFrames.length < 2) return;
  gifTimer = setInterval(() => {
    gifIndex = (gifIndex + 1) % gifFrames.length;
    renderGifFrame();
  }, gifDelayCs() * 10);
}
function openGifPreview() {
  gifFrames = collectAnimationFrames();
  if (!gifFrames.length) { toast('No non-empty pages to preview'); return; }
  gifIndex = 0; gifPlaying = true;
  $('gifModal').hidden = false;
  $('gifPreviewDelay').value = $('gifDelay').value;
  $('gifPlayPause').textContent = 'Pause';
  renderGifFrame();
  gifRestartTimer();
}
function closeGifPreview() {
  clearInterval(gifTimer); gifTimer = null; gifPlaying = false;
  $('gifModal').hidden = true;
}

/* ---- Server persistence ---- */
async function apiGet(name) {
  const r = await fetch('api.php?get=' + encodeURIComponent(name), { cache: 'no-store' });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || 'load failed');
  return base64Decode(j.data);
}
async function apiPost(name, bytes) {
  const r = await fetch('api.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, data: base64Encode(bytes) })
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || 'save failed');
  return j;
}
const OWNER_KEY = 'creapix64_owner';
function ownerToken() {
  let t;
  try { t = localStorage.getItem(OWNER_KEY); } catch (e) {}
  if (!t || !/^[0-9a-f]{32,128}$/i.test(t)) {
    const b = new Uint8Array(32);
    if (crypto.getRandomValues) crypto.getRandomValues(b);
    t = Array.from(b, v => v.toString(16).padStart(2, '0')).join('');
    try { localStorage.setItem(OWNER_KEY, t); } catch (e) {}
  }
  return t;
}
const SAVES_KEY = 'creapix64_saves';
function getMySaves() {
  try { const a = JSON.parse(localStorage.getItem(SAVES_KEY) || '[]'); return Array.isArray(a) ? a : []; }
  catch (e) { return []; }
}
function rememberSave(id) {
  const list = getMySaves().filter(s => s && s.id !== id);
  list.unshift({ id, created: new Date().toISOString() });
  try { localStorage.setItem(SAVES_KEY, JSON.stringify(list.slice(0, 50))); } catch (e) {}
  refreshSaveList();
}
function refreshSaveList() {
  const sel = $('saveList');
  if (!sel) return;
  sel.innerHTML = '<option value="">My Saves…</option>';
  for (const s of getMySaves())
    sel.add(new Option(s.id + (s.created ? ' · ' + s.created.slice(0, 16).replace('T', ' ') : ''), s.id));
}
async function saveWithId() {
  try {
    const b64 = base64Encode(E.saveKla(eng.current));
    const r = await fetch('api.php', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ share: b64, palette: eng.palette, owner: ownerToken() })
    });
    const j = await r.json();
    if (!r.ok || !j.id) throw new Error(j.error || 'save failed');
    rememberSave(j.id);
    const url = new URL(location.href);
    url.search = '?id=' + j.id;
    history.replaceState(null, '', url.pathname + url.search);
    toast('Saved with ID ' + j.id + ' — link: ' + url.toString());
  } catch (err) { toast('Server save error: ' + err.message); }
}
async function serverSave(name, quiet) {
  try {
    await apiPost(name, E.saveKla(eng.current));
    if (!quiet) {
      const rgba = E.renderRGBA(eng.current, eng.palette, false, false);
      const blob = await E.rgbaToPNGBlob(rgba, E.W, E.H);
      const pngName = name.replace(/\.kla$/, '.png');
      await apiPost(pngName, new Uint8Array(await blob.arrayBuffer()));
      toast('Server saved: ' + name);
    }
  } catch (err) { toast('Server save error: ' + err.message); }
}
async function serverLoad() {
  const id = new URLSearchParams(location.search).get('id');
  if (id && /^[0-9a-f]{8}$/i.test(id)) { await loadShared(id.toLowerCase()); return; }
  const latest = getMySaves()[0];
  if (latest) { await loadShared(latest.id); return; }
  try {
    const bytes = await apiGet('c64.kla');
    eng.loadPage(E.loadKla(bytes));
    render();
    toast('Loaded legacy server artwork');
  } catch (err) { toast('Server load error: ' + err.message); }
}
async function exportPNG(baseName) {
  const rgba = E.renderRGBA(eng.current, eng.palette, false, false);
  const blob = await E.rgbaToPNGBlob(rgba, E.W, E.H);
  download(blob, baseName + '.png');
  toast('Saved: ' + baseName + '.png');
}
function exportKLA(baseName) {
  const kla = E.saveKla(eng.current);
  download(new Blob([kla], { type: 'application/octet-stream' }), baseName + '.kla');
  toast('Saved: ' + baseName + '.kla');
}
async function exportBoth(baseName) {
  exportKLA(baseName);
  await exportPNG(baseName);
  // mirror to server
  serverSave('c64.kla', true);
  toast('Saved: ' + baseName + '.kla + .png');
}
async function loadFile(file) {
  try {
    if (file.name.toLowerCase().endsWith('.kla')) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      eng.loadPage(E.loadKla(bytes));
      toast('Loaded: ' + file.name);
    } else {
      const url = URL.createObjectURL(file);
      const img = await new Promise((res, rej) => {
        const im = new Image();
        im.onload = () => res(im); im.onerror = rej;
        im.src = url;
      });
      URL.revokeObjectURL(url);
      eng.loadPage(E.loadPNGToPage(img, eng.palette));
      toast('Loaded: ' + file.name);
    }
    render();
  } catch (err) { toast('Load failed: ' + err.message); }
}

/* ---- UI construction ---- */
const toolNames = [
  ['Pixel (P)', E.TOOL_PIXEL], ['Line (L)', E.TOOL_LINE], ['Rect (R)', E.TOOL_RECT],
  ['Circle (E)', E.TOOL_CIRCLE], ['Fill (F)', E.TOOL_FILL], ['Grab (G)', E.TOOL_GRAB]
];
function buildUI() {
  const pal = $('palette');
  for (let i = 0; i < 16; i++) {
    const d = document.createElement('div');
    d.className = 'swatch';
    d.title = 'Colour ' + i + ' (LMB; Ctrl+click = BK)';
    d.addEventListener('click', ev => {
      if (ev.ctrlKey || ev.metaKey) eng.bk = i; else eng.fg = i;
      refreshColors();
    });
    pal.appendChild(d);
  }
  const sel = $('paletteSel');
  window.MP_PALETTES.forEach((p, i) => {
    const o = document.createElement('option'); o.value = i; o.textContent = p.name; sel.appendChild(o);
  });
  sel.addEventListener('change', () => {
    eng.palette = +sel.value; refreshColors(); render();
    if (window.CPCollab) window.CPCollab.onPaletteChanged(eng.palette);
  });

  const tools = $('tools');
  toolNames.forEach(([label, id]) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.addEventListener('click', () => { eng.tool = id; refreshTools(); });
    tools.appendChild(b);
  });

  const pats = $('patterns');
  window.MP_PATTERNS.forEach((rows, i) => {
    const c = document.createElement('canvas'); c.width = 8; c.height = 8;
    const cx = c.getContext('2d');
    const im = cx.createImageData(8, 8);
    const palRGBA = (window.MP_PALETTES[0]).rgb[1];
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const on = (rows[y] >> (7 - x)) & 1;
      const o = (y * 8 + x) * 4;
      im.data[o] = on ? palRGBA[0] : 0;
      im.data[o + 1] = on ? palRGBA[1] : 0;
      im.data[o + 2] = on ? palRGBA[2] : 0;
      im.data[o + 3] = 255;
    }
    cx.putImageData(im, 0, 0);
    const b = document.createElement('button');
    b.title = 'Pattern ' + i;
    b.style.backgroundImage = 'url(' + c.toDataURL() + ')';
    b.addEventListener('click', () => { eng.activePattern = i; refreshPatterns(); });
    pats.appendChild(b);
  });

  const slots = $('slots');
  for (let i = 0; i < E.BRUSH_SLOTS; i++) {
    const b = document.createElement('button');
    b.textContent = 'Brush ' + (i + 1);
    b.addEventListener('click', ev => {
      if (ev.altKey) eng.storeBrushSlot(i); else eng.activeBrushSlot = eng.activeBrushSlot === i ? -1 : i;
      refreshSlots();
    });
    slots.appendChild(b);
  }
  $('btnClearBrush').onclick = () => clearBrush();

  $('chkRound').onchange = e => eng.roundBrush = e.target.checked;
  $('chkClash').onchange = e => { eng.colorClashView = e.target.checked; render(); };
  $('chkCell').onchange = e => { eng.cellGrid = e.target.checked; render(); };
  $('chkPixel').onchange = e => { eng.pixelGrid = e.target.checked; render(); };
  $('chkDitherTr').onchange = e => { eng.ditherTransparency = e.target.checked; render(); };
  $('chkOnion').onchange = e => { onionSkin = e.target.checked; render(); };
  $('chkAspect').onchange = e => {
    c64Aspect = e.target.checked;
    const vp = $('viewport');
    camX = Math.round((vp.clientWidth - dispW()) / 2);
    camY = Math.round((vp.clientHeight - dispH()) / 2);
    render();
  };
  $('brushSize').oninput = e => { eng.brushSize = +e.target.value; $('brushOut').textContent = eng.brushSize; };
  $('lineStep').oninput = e => { eng.lineStep = +e.target.value; $('stepOut').textContent = eng.lineStep; };

  $('btnLoad').onclick = () => $('fileInput').click();
  $('fileInput').onchange = e => { if (e.target.files[0]) loadFile(e.target.files[0]); e.target.value = ''; };
  $('btnSave').onclick = () => exportBoth('c64');
  $('btnSavePNG').onclick = () => exportPNG('c64');
  $('btnSaveKLA').onclick = () => exportKLA('c64');
  $('btnServerSave').onclick = () => saveWithId();
  $('btnShare').onclick = createShareLink;
  $('btnLive').onclick = () => window.CPCollab && window.CPCollab.toggle();
  $('btnDeleteSave').onclick = () => {
    const id = $('saveList').value;
    if (!id) { toast('Select one of your saves first'); return; }
    deleteShared(id);
  };
  $('btnServerLoad').onclick = () => serverLoad();
  $('saveList').onchange = async e => {
    const id = e.target.value;
    if (!id) return;
    await loadShared(id);
    const url = new URL(location.href);
    url.search = '?id=' + id;
    history.replaceState(null, '', url.pathname + url.search);
    e.target.value = '';
  };
  $('btnNew').onclick = () => { if (confirm('Clear all 16 pages?')) { eng.reset(); render(); toast('New canvas'); } };
  $('btnUndo').onclick = () => { if (eng.undo()) { render(); toast('Undo'); } };
  $('btnRedo').onclick = () => { if (eng.redo()) { render(); toast('Redo'); } };
  $('btnFit').onclick = fitCanvas;
  $('btnPrevPage').onclick = () => switchPage(eng.page - 1);
  $('btnNextPage').onclick = () => switchPage(eng.page + 1);
  $('btnOnion').onclick = () => { onionSkin = !onionSkin; refreshTools(); render(); };
  $('btnGif').onclick = exportGIF;
  $('btnGifPreview').onclick = openGifPreview;
  $('gifClose').onclick = closeGifPreview;
  $('gifModal').onclick = e => { if (e.target === $('gifModal')) closeGifPreview(); };
  $('gifPlayPause').onclick = () => {
    gifPlaying = !gifPlaying;
    $('gifPlayPause').textContent = gifPlaying ? 'Pause' : 'Play';
    gifRestartTimer();
  };
  $('gifPreviewDelay').onchange = () => {
    $('gifDelay').value = $('gifPreviewDelay').value;
    gifRestartTimer();
  };
  $('gifDownload').onclick = exportGIF;
  $('btnRepair').onclick = () => {
    eng.begin(); E.repairClash(eng.current, window.MP_PALETTES[eng.palette].rgb); eng.commit(); render();
    toast('Repaired colour clashes');
  };
}
function refreshColors() {
  const sw = $('palette').children;
  for (let i = 0; i < 16; i++) {
    sw[i].style.background = palRGB(i);
    sw[i].className = 'swatch' + (i === eng.fg ? ' fg' : '') + (i === eng.bk ? ' bk' : '');
  }
  $('fgSwatch').style.background = palRGB(eng.fg);
  $('bkSwatch').style.background = palRGB(eng.bk);
  $('paletteSel').value = eng.palette;
}
function refreshTools() {
  Array.from($('tools').children).forEach((b, i) => b.classList.toggle('on', eng.tool === toolNames[i][1]));
  $('chkRound').checked = eng.roundBrush;
  $('chkClash').checked = eng.colorClashView;
  $('chkCell').checked = eng.cellGrid;
  $('chkPixel').checked = eng.pixelGrid;
  $('chkDitherTr').checked = eng.ditherTransparency;
  $('chkOnion').checked = onionSkin;
  $('chkAspect').checked = c64Aspect;
  $('btnOnion').classList.toggle('on', onionSkin);
  $('brushSize').value = eng.brushSize; $('brushOut').textContent = eng.brushSize;
  $('lineStep').value = eng.lineStep; $('stepOut').textContent = eng.lineStep;
}
function refreshPatterns() {
  Array.from($('patterns').children).forEach((b, i) => b.classList.toggle('on', eng.activePattern === i));
}
function clearBrush() {
  eng.clearBrush();
  refreshSlots();
  setStatus('Brush cleared — plain pixels');
}
function refreshSlots() {
  Array.from($('slots').children).forEach((b, i) => {
    b.classList.toggle('on', eng.activeBrushSlot === i);
    b.textContent = 'Brush' + (i + 1) + (eng.brushes[i] ? ' ●' : '');
  });
}

/* ---- Input events ---- */
canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('pointerdown', e => {
  e.preventDefault();
  canvas.setPointerCapture(e.pointerId);
  updateModifiers();
  if (e.button === 1 || spaceDown) {
    panning = true;
    $('stage').classList.add('panning');
    return;
  }
  if (e.button === 0 || e.button === 2) startDraw(e, e.button === 2);
});
canvas.addEventListener('pointermove', e => {
  if (panning) {
    camX += e.movementX; camY += e.movementY;
    render();
    return;
  }
  const pt = screenToCanvas(e.clientX - $('viewport').getBoundingClientRect().left,
                            e.clientY - $('viewport').getBoundingClientRect().top);
  if (window.CPCollab && pt.inside)
    window.CPCollab.onCursor(pt.x, pt.y, eng.fg | (eng.bk << 4));
  if (!drawing) return;
  let cx = Math.max(0, Math.min(E.W - 1, pt.x));
  let cy = Math.max(0, Math.min(E.H - 1, pt.y));
  if (shiftDown && eng.tool === E.TOOL_PIXEL && eng.beforeSnapshot) {
    [cx, cy] = snapStraight(anchorX, anchorY, cx, cy);
    eng.restoreSnapshot();
    eng.line(anchorX, anchorY, cx, cy, rightBtn);
    dragX0 = dragX1 = cx; dragY0 = dragY1 = cy;
    render();
    return;
  }
  if (pt.inside && (eng.tool === E.TOOL_PIXEL || eng.tool === E.TOOL_FILL)) {
    if (shiftDown && eng.tool === E.TOOL_PIXEL) [cx, cy] = snapStraight(anchorX, anchorY, cx, cy);
    dragX1 = cx; dragY1 = cy;
    applyTool(cx, cy);
  } else if (dragActive) {
    if (shiftDown && eng.tool === E.TOOL_LINE) [cx, cy] = snapStraight(anchorX, anchorY, cx, cy);
    dragX1 = cx; dragY1 = cy;
  }
  render();
});
function stopPointer() {
  panning = false;
  $('stage').classList.remove('panning');
  endDraw();
}
canvas.addEventListener('pointerup', stopPointer);
canvas.addEventListener('pointercancel', stopPointer);

$('viewport').addEventListener('wheel', e => {
  e.preventDefault();
  const nz = Math.max(0.5, Math.min(12, zoom * (e.deltaY < 0 ? 1.2 : 1 / 1.2)));
  const r = $('viewport').getBoundingClientRect();
  const mx = e.clientX - r.left, my = e.clientY - r.top;
  camX = mx - (mx - camX) * (nz / zoom);
  camY = my - (my - camY) * (nz / zoom);
  zoom = nz;
  render();
}, { passive: false });

window.addEventListener('dragover', e => e.preventDefault());
window.addEventListener('drop', e => {
  e.preventDefault();
  const f = e.dataTransfer.files[0];
  if (f) loadFile(f);
});
window.addEventListener('resize', () => { /* keep view */ });

window.addEventListener('keydown', e => {
  if (!$('gifModal').hidden && e.key === 'Escape') { closeGifPreview(); e.preventDefault(); return; }
  if (!$('gifModal').hidden) return;
  shiftDown = e.shiftKey; altDown = e.altKey; ctrlDown = e.ctrlKey || e.metaKey;
  updateModifiers();
  const k = e.key;
  if (ctrlDown) {
    const low = k.toLowerCase();
    if (low === 'z') { e.preventDefault(); if (shiftDown) eng.redo(); else eng.undo(); render(); return; }
    if (low === 'y') { e.preventDefault(); eng.redo(); render(); return; }
    if (low === 's') { e.preventDefault(); serverSave('c64.kla', false); return; }
    if (low === 'o') { e.preventDefault(); $('fileInput').click(); return; }
    if (low === 'a') { e.preventDefault(); exportBoth('c64'); return; }
    if (e.shiftKey && low === 'p') { e.preventDefault(); exportPNG('c64'); return; }
    if (e.shiftKey && low === 'k') { e.preventDefault(); exportKLA('c64'); return; }
  }
  if (k === ' ') { spaceDown = true; e.preventDefault(); return; }
  if (/^[1-8]$/.test(k)) {
    if (altDown) { eng.storeBrushSlot(+k - 1); refreshSlots(); }
    else if (shiftDown) { eng.activeBrushSlot = +k - 1; refreshSlots(); }
    return;
  }
  if (/^[0-9]$/.test(k)) { eng.fg = +k; refreshColors(); return; }
  if (/^F[1-5]$/.test(k)) { eng.palette = +k.slice(1) - 1; refreshColors(); render(); e.preventDefault(); return; }
  switch (k.toLowerCase()) {
    case 'g': eng.tool = E.TOOL_GRAB; break;
    case 't': eng.cellGrid = !eng.cellGrid; break;
    case 'c': eng.roundBrush = !eng.roundBrush; break;
    case 'x': clearBrush(); break;
    case 'v': eng.colorClashView = !eng.colorClashView; break;
    case 'p': eng.tool = E.TOOL_PIXEL; break;
    case 'l': eng.tool = E.TOOL_LINE; break;
    case 'f': eng.tool = E.TOOL_FILL; break;
    case 'r': eng.tool = E.TOOL_RECT; break;
    case 'e': eng.tool = E.TOOL_CIRCLE; break;
    case 'o': eng.ditherTransparency = !eng.ditherTransparency; break;
    case 'k': onionSkin = !onionSkin; break;
    case '[': eng.brushSize = Math.max(1, eng.brushSize - 1); break;
    case ']': eng.brushSize = Math.min(128, eng.brushSize + 1); break;
    case ',': eng.lineStep = Math.max(1, eng.lineStep - 1); break;
    case '.': eng.lineStep = Math.min(32, eng.lineStep + 1); break;
    case 'backspace': eng.begin(); E.repairClash(eng.current, window.MP_PALETTES[eng.palette].rgb); eng.commit(); break;
    case 'pageup': case 'arrowright': switchPage(eng.page + 1); break;
    case 'pagedown': case 'arrowleft': switchPage(eng.page - 1); break;
    default: return;
  }
  e.preventDefault();
  refreshTools();
  render();
});
window.addEventListener('keyup', e => {
  const wasShift = shiftDown;
  shiftDown = e.shiftKey; altDown = e.altKey; ctrlDown = e.ctrlKey || e.metaKey;
  if (wasShift && !shiftDown) { anchorX = dragX0; anchorY = dragY0; }
  if (e.key === ' ') spaceDown = false;
  updateModifiers();
});
window.addEventListener('blur', () => { shiftDown = altDown = ctrlDown = spaceDown = false; updateModifiers(); });

/* ---- Init ---- */
function setLiveStatus(info) {
  const el = $('liveStatus');
  if (!el) return;
  if (!info) { el.hidden = true; el.textContent = ''; $('btnLive').classList.remove('live-on'); return; }
  el.hidden = false;
  $('btnLive').classList.add('live-on');
  el.textContent = `Live · room ${info.room} · ${info.count} painter${info.count === 1 ? '' : 's'}`;
}
function onLivePalette(idx) {
  if (idx >= 0 && idx < window.MP_PALETTES.length) {
    eng.palette = idx; $('paletteSel').value = String(idx);
    refreshColors(); render();
  }
}
buildUI();
refreshColors(); refreshTools(); refreshPatterns(); refreshSlots(); refreshSaveList();
fitCanvas();
if (window.CPCollab) window.CPCollab.init({ eng, render, toast, canvas,
  setStatus: setLiveStatus, onPalette: onLivePalette });
const params = new URLSearchParams(location.search);
const shareId = params.get('id');
if (shareId && /^[0-9a-f]{8}$/i.test(shareId)) {
  loadShared(shareId.toLowerCase());
} else if (shareId) {
  toast('Invalid share ID — address kept');
} else if (params.get('import') === '1') {
  try {
    const raw = localStorage.getItem('creapix64_import');
    if (raw) {
      const p = JSON.parse(raw);
      const pg = E.newPage();
      pg.c.set(p.c); pg.d.set(p.d); pg.bg = p.bg || 0;
      E.computeClash(pg);
      eng.loadPage(pg);
      if (p.palette >= 0 && p.palette < 5) eng.palette = p.palette;
      localStorage.removeItem('creapix64_import');
      render(); refreshColors();
      setStatus('Imported from Converter — Ctrl+Z to undo');
      history.replaceState(null, '', 'index.html');
    }
  } catch (err) { setStatus('Import failed: ' + err.message); }
} else {
  setStatus('Ready — drop a .kla / .png or press Server Load');
}
})();
