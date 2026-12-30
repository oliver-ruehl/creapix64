/* Creapix64 Image Converter — preprocessing, colour-space quantization,
 * Bayer ordered dithering, clash-aware C64 8x8 cell palette selection.
 * Output is a native MPEngine page (320x200, c/d bitplanes), directly loadable
 * by the editor or exportable as byte-compatible Koala .kla / PNG. */
(function () {
'use strict';
const E = window.MPEngine;
const $ = id => document.getElementById(id);
const W = E.W, H = E.H, N = W * H;

const BAYER = {
  none:     [[0]],
  bayer2x2: [[1,3],[4,2]],
  bayer4x4: [[1,9,3,11],[13,5,15,7],[4,12,2,10],[16,8,14,6]],
  bayer8x8: [[1,49,13,61,4,52,16,64],[33,17,45,29,36,20,48,31],
             [9,57,5,53,12,60,8,56],[41,25,37,21,44,28,40,24],
             [3,51,15,63,2,50,14,62],[35,19,47,31,34,18,46,30],
             [11,59,7,55,10,58,6,54],[43,27,39,23,42,26,38,22]]
};

let sourceImage = null;
let transformations = { flipH: false, flipV: false, invert: false, norm: false };
let enabled = new Array(16).fill(true);
let currentPage = null;

function setStatus(s) { $('status').textContent = s; }

/* ---- Colour-space distance ---- */
function toSpace(c, space) {
  const r = c[0] / 255, g = c[1] / 255, b = c[2] / 255;
  switch (space) {
    case 'yuv': return [0.299*r + 0.587*g + 0.114*b,
                        -0.14713*r - 0.28886*g + 0.436*b,
                         0.615*r - 0.51499*g - 0.10001*b];
    case 'oklab': {
      const lr = Math.pow((r + 0.055) / 1.055, 2.4), lg = Math.pow((g + 0.055) / 1.055, 2.4), lb = Math.pow((b + 0.055) / 1.055, 2.4);
      const l = 0.4122214708*lr + 0.5363325363*lg + 0.0514459929*lb;
      const m = 0.2119034982*lr + 0.6806995451*lg + 0.1073969566*lb;
      const s = 0.0883024619*lr + 0.2817188376*lg + 0.6299787005*lb;
      const l_ = Math.cbrt(l), m_ = Math.cbrt(m), s_ = Math.cbrt(s);
      return [0.2104542553*l_ + 0.7936177850*m_ - 0.0040720468*s_,
              1.9779984951*l_ - 2.4285922050*m_ + 0.4505937099*s_,
              0.0259040371*l_ + 0.7827717662*m_ - 0.8086757660*s_];
    }
    case 'rainbow': {
      const max = Math.max(r,g,b), min = Math.min(r,g,b), d = max - min;
      let h = 0;
      if (d) {
        if (max === r) h = ((g - b) / d) % 6;
        else if (max === g) h = (b - r) / d + 2;
        else h = (r - g) / d + 4;
        h = (h + 6) % 6;
      }
      return [2*r, h/6, max - min];
    }
    default: return [r, g, b];
  }
}
function dist2(a, b, space) {
  if (space === 'rainbow') {
    let dh = Math.abs(a[1] - b[1]); if (dh > 0.5) dh = 1 - dh;
    return (a[0]-b[0])**2 + (dh * 2.5)**2 + (a[2]-b[2])**2;
  }
  const w = space === 'oklab' ? [1.0, 1.0, 1.0] : [1, 1, 1];
  return w[0]*(a[0]-b[0])**2 + w[1]*(a[1]-b[1])**2 + w[2]*(a[2]-b[2])**2;
}
function nearest(src, pal, allowed, space) {
  let best = allowed[0], bd = Infinity;
  for (let i = 0; i < 16; i++) {
    if (!allowed[i]) continue;
    const d = dist2(src, pal[i], space);
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

/* ---- Preprocessing ---- */
function buildSource() {
  if (!sourceImage) return null;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  cx.fillStyle = '#000'; cx.fillRect(0, 0, W, H);
  const fit = $('fit').value;
  if (fit === 'stretch') {
    cx.drawImage(sourceImage, 0, 0, W, H);
  } else {
    const sx = W / sourceImage.width, sy = H / sourceImage.height;
    const s = fit === 'cover' ? Math.max(sx, sy) : Math.min(sx, sy);
    const dw = sourceImage.width * s, dh = sourceImage.height * s;
    cx.drawImage(sourceImage, (W - dw) / 2, (H - dh) / 2, dw, dh);
  }
  let filter = '';
  const br = +$('bright').value, co = +$('contrast').value, sa = +$('sat').value, bl = +$('blur').value;
  if (br) filter += `brightness(${1 + br / 100}) `;
  if (co) filter += `contrast(${1 + co / 100}) `;
  if (sa) filter += `saturate(${1 + sa / 100}) `;
  if (bl) filter += `blur(${bl}px) `;
  if (filter) {
    const tmp = document.createElement('canvas'); tmp.width = W; tmp.height = H;
    tmp.getContext('2d').drawImage(cv, 0, 0);
    cx.clearRect(0, 0, W, H); cx.filter = filter; cx.drawImage(tmp, 0, 0); cx.filter = 'none';
  }
  const img = cx.getImageData(0, 0, W, H);
  const d = img.data;
  if (transformations.flipH || transformations.flipV) {
    const out = new Uint8ClampedArray(d);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const sx = transformations.flipH ? W - 1 - x : x;
      const sy = transformations.flipV ? H - 1 - y : y;
      const o = (y * W + x) * 4, i = (sy * W + sx) * 4;
      out[o] = d[i]; out[o+1] = d[i+1]; out[o+2] = d[i+2]; out[o+3] = 255;
    }
    d.set(out);
  }
  const th = +$('thresh').value;
  let minV = 255, maxV = 0;
  for (let i = 0; i < d.length; i += 4) {
    const v = 0.299*d[i] + 0.587*d[i+1] + 0.114*d[i+2];
    if (v < minV) minV = v; if (v > maxV) maxV = v;
  }
  const span = Math.max(1, maxV - minV);
  for (let i = 0; i < d.length; i += 4) {
    let r = d[i], g = d[i+1], b = d[i+2];
    if (transformations.invert) { r = 255 - r; g = 255 - g; b = 255 - b; }
    if (transformations.norm) {
      r = (r - minV) * 255 / span; g = (g - minV) * 255 / span; b = (b - minV) * 255 / span;
    }
    if (th > 0) {
      const v = 0.299*r + 0.587*g + 0.114*b >= th ? 255 : 0;
      r = g = b = v;
    }
    d[i] = r; d[i+1] = g; d[i+2] = b; d[i+3] = 255;
  }
  return d;
}

/* ---- Conversion ---- */
function convert() {
  const src = buildSource();
  if (!src) return;
  const palIndex = +$('palette').value;
  const palRGB = window.MP_PALETTES[palIndex].rgb;
  const space = $('colorspace').value;
  const pal = palRGB.map(c => toSpace(c, space));
  let allowed = enabled.map((on, i) => on);
  const bg = +$('bgColor').value;
  if ($('chkBg').checked) allowed[bg] = true;
  if (!allowed.some(Boolean)) allowed[0] = true;
  const dither = $('dither').value;
  const matrix = BAYER[dither];
  const mh = matrix.length, mw = matrix[0].length, mmax = mh * mw;
  const strength = +$('strength').value;
  const enforceClash = $('chkClash').checked;

  const pg = E.newPage();
  pg.bg = bg;
  // quantize every pixel to an allowed palette index
  const idx = new Uint8Array(N);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x, o = i * 4;
      const off = dither === 'none' ? 0 : strength * (matrix[y % mh][x % mw] / mmax - 0.5);
      const c = toSpace([Math.max(0, Math.min(255, src[o] + off)),
                         Math.max(0, Math.min(255, src[o+1] + off)),
                         Math.max(0, Math.min(255, src[o+2] + off))], space);
      idx[i] = nearest(c, pal, allowed, space);
    }
  }

  if (enforceClash) {
    // Per 8x8 cell: choose the best 4-colour subset (including bg) minimizing
    // total perceptual error, then re-quantize the cell to that subset.
    for (let cy = 0; cy < E.GH; cy++) {
      for (let cx = 0; cx < E.GW; cx++) {
        const count = new Uint16Array(16);
        for (let y = cy * 8; y < cy * 8 + 8; y++)
          for (let x = cx * 8; x < cx * 8 + 8; x++)
            count[idx[y * W + x]]++;
        const cellAllowed = allowed.slice();
        // keep the 4 most used colours (forced bg if locked)
        const ranked = [];
        for (let k = 0; k < 16; k++) if (cellAllowed[k]) ranked.push([count[k], k]);
        ranked.sort((a, b) => b[0] - a[0]);
        const keep = new Array(4).fill(-1);
        let nk = 0;
        if ($('chkBg').checked) keep[nk++] = bg;
        for (const [, k] of ranked) {
          if (nk >= 4) break;
          if (!keep.includes(k)) keep[nk++] = k;
        }
        for (let k = 0; k < 16; k++) cellAllowed[k] = keep.includes(k);
        if (!cellAllowed.some(Boolean)) cellAllowed[0] = true;
        for (let y = cy * 8; y < cy * 8 + 8; y++) {
          for (let x = cx * 8; x < cx * 8 + 8; x++) {
            const i = y * W + x, o = i * 4;
            const off = dither === 'none' ? 0 : strength * (matrix[y % mh][x % mw] / mmax - 0.5);
            const c = toSpace([Math.max(0, Math.min(255, src[o] + off)),
                               Math.max(0, Math.min(255, src[o+1] + off)),
                               Math.max(0, Math.min(255, src[o+2] + off))], space);
            idx[i] = nearest(c, pal, cellAllowed, space);
          }
        }
      }
    }
  }
  for (let i = 0; i < N; i++) { pg.c[i] = idx[i]; pg.d[i] = 0; }
  E.computeClash(pg);
  currentPage = pg;
  showPreview(pg, palIndex);
  const clashes = pg.clash.reduce((s, v) => s + v, 0);
  setStatus(`Converted · ${clashes} clash cells`);
  $('btnDownload').disabled = false;
  $('btnPNG').disabled = false;
  $('btnOpen').disabled = false;
}

function showPreview(pg, palIndex) {
  const rgba = E.renderRGBA(pg, palIndex, false, false);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  c.getContext('2d').putImageData(new ImageData(rgba, W, H), 0, 0);
  const pv = $('preview');
  pv.width = W * 2; pv.height = H * 2;
  const cx = pv.getContext('2d');
  cx.imageSmoothingEnabled = false;
  cx.drawImage(c, 0, 0, W * 2, H * 2);
  pv.style.display = 'block';
  $('dropHint').style.display = 'none';
}

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* ---- UI ---- */
function buildUI() {
  const sel = $('palette'), bgSel = $('bgColor');
  window.MP_PALETTES.forEach((p, i) => {
    let o = document.createElement('option'); o.value = i; o.textContent = p.name; sel.appendChild(o);
    o = document.createElement('option'); o.value = i; o.textContent = i + ' · ' + p.name; bgSel.appendChild(o);
  });
  $('bgColor').value = 0;
  renderColorChecks(0);
  sel.onchange = () => { renderColorChecks(+sel.value); convert(); };
  bgSel.onchange = convert;
  ['fit','colorspace','dither','chkClash','chkBg'].forEach(id => $(id).onchange = convert);
  [['bright','vBright'],['contrast','vContrast'],['sat','vSat'],['blur','vBlur'],['thresh','vThresh'],['strength','vStrength']]
    .forEach(([id, out]) => $(id).oninput = () => { $(out).textContent = $(id).value; convert(); });
  $('btnNorm').onclick = () => { transformations.norm = !transformations.norm; $('btnNorm').classList.toggle('on', transformations.norm); convert(); };
  $('btnInvert').onclick = () => { transformations.invert = !transformations.invert; $('btnInvert').classList.toggle('on', transformations.invert); convert(); };
  $('btnFlipH').onclick = () => { transformations.flipH = !transformations.flipH; $('btnFlipH').classList.toggle('on', transformations.flipH); convert(); };
  $('btnFlipV').onclick = () => { transformations.flipV = !transformations.flipV; $('btnFlipV').classList.toggle('on', transformations.flipV); convert(); };
  $('btnPick').onclick = () => $('fileInput').click();
  $('fileInput').onchange = e => { if (e.target.files[0]) loadImage(e.target.files[0]); e.target.value = ''; };
  $('btnReset').onclick = () => {
    transformations = { flipH:false, flipV:false, invert:false, norm:false };
    ['btnNorm','btnInvert','btnFlipH','btnFlipV'].forEach(id => $(id).classList.remove('on'));
    enabled.fill(true);
    [['bright',0],['contrast',0],['sat',0],['blur',0],['thresh',0],['strength',32]].forEach(([id,v]) => { $(id).value = v; });
    ['vBright','vContrast','vSat','vBlur','vThresh'].forEach(id => $(id).textContent = '0');
    $('vStrength').textContent = '32';
    $('fit').value = 'cover'; $('colorspace').value = 'oklab'; $('dither').value = 'bayer4x4';
    $('chkClash').checked = true; $('chkBg').checked = false; $('bgColor').value = 0;
    renderColorChecks(+$('palette').value);
    if (sourceImage) convert();
  };
  $('btnDownload').onclick = () => {
    if (!currentPage) return;
    const kla = E.saveKla(currentPage);
    download(new Blob([kla], { type: 'application/octet-stream' }), 'creapix64-convert.kla');
    setStatus('Downloaded .kla');
  };
  $('btnPNG').onclick = async () => {
    if (!currentPage) return;
    const rgba = E.renderRGBA(currentPage, +$('palette').value, false, false);
    const blob = await E.rgbaToPNGBlob(rgba, W, H);
    download(blob, 'creapix64-convert.png');
    setStatus('Downloaded PNG');
  };
  $('btnOpen').onclick = () => {
    if (!currentPage) return;
    const payload = {
      c: Array.from(currentPage.c), d: Array.from(currentPage.d),
      bg: currentPage.bg, palette: +$('palette').value
    };
    localStorage.setItem('creapix64_import', JSON.stringify(payload));
    location.href = 'index.html?import=1';
  };
  ['btnDownload','btnPNG','btnOpen'].forEach(id => $(id).disabled = true);
  const pv = document.createElement('canvas'); pv.id = 'preview'; $('drop').appendChild(pv);
}
function renderColorChecks(palIndex) {
  const pal = window.MP_PALETTES[palIndex].rgb;
  const box = $('colorChecks'); box.innerHTML = '';
  for (let i = 0; i < 16; i++) {
    const d = document.createElement('div');
    d.className = 'sw' + (enabled[i] ? '' : ' off');
    d.style.background = `rgb(${pal[i][0]},${pal[i][1]},${pal[i][2]})`;
    d.title = 'Colour ' + i + ' — click to toggle';
    d.onclick = () => { if (enabled.filter(Boolean).length <= 1 && enabled[i]) return;
      enabled[i] = !enabled[i]; d.classList.toggle('off', !enabled[i]); convert(); };
    box.appendChild(d);
  }
}
function loadImage(file) {
  const url = URL.createObjectURL(file);
  const im = new Image();
  im.onload = () => {
    URL.revokeObjectURL(url);
    sourceImage = im;
    $('info').textContent = `${file.name} · ${im.width}×${im.height} → 320×200`;
    convert();
  };
  im.onerror = () => { URL.revokeObjectURL(url); setStatus('Cannot load image'); };
  im.src = url;
}
window.addEventListener('dragover', e => { e.preventDefault(); $('drop').classList.add('drag'); });
window.addEventListener('dragleave', () => $('drop').classList.remove('drag'));
window.addEventListener('drop', e => {
  e.preventDefault(); $('drop').classList.remove('drag');
  const f = e.dataTransfer.files[0]; if (f) loadImage(f);
});
$('drop').onclick = () => $('fileInput2').click();
$('fileInput2').onchange = e => { if (e.target.files[0]) loadImage(e.target.files[0]); e.target.value = ''; };

buildUI();
})();
