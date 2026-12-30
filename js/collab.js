/* Creapix64 — real-time collaborative painting over WebSocket.
 * Room identity lives in ?room=<8hex>; the server holds the authoritative
 * 320x200 indexed buffer (one byte per pixel: (colour & 15) | (dither << 4)).
 */
(function () {
'use strict';
const WS_URL = (location.protocol === 'https:' ? 'wss://' : 'ws://') +
  location.host + '/ws?app=creapix64&room=';
const ROOM_RE = /^[0-9a-f]{8}$/i;
const W = 320, H = 200, SIZE = W * H;
const PEER_COLORS = ['#ff6b6b', '#4ecdc4', '#ffe66d', '#a78bfa', '#69db7c', '#ff9f43'];

function randomHex(n) {
  const b = new Uint8Array(n);
  if (crypto.getRandomValues) crypto.getRandomValues(b);
  return Array.from(b, v => v.toString(16).padStart(2, '0')).join('');
}
function b64enc(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function b64dec(b64) {
  const s = atob(b64), out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
function pageByte(pg, i) {
  const col = pg.d[i] ? (pg.c[i] >> 4) : (pg.c[i] & 15);
  return (col & 15) | (pg.d[i] ? 16 : 0);
}
function applyByte(pg, i, val) {
  const col = val & 15;
  pg.c[i] = (col & 15) | ((pg.bg & 15) << 4);
  pg.d[i] = (val >> 4) & 1;
}

let eng, render, toast, hooks;
let ws = null, room = '', myId = randomHex(6), peers = new Map(), count = 0;
let lastSent = null, syncTimer = null, reconnectTimer = null, renderQueued = false;
let lastCursorAt = 0, stopped = false;

function urlWithRoom(r) {
  const u = new URL(location.href);
  if (r) u.searchParams.set('room', r);
  else u.searchParams.delete('room');
  history.replaceState(null, '', u.pathname + u.search);
}
function currentRoom() {
  return (new URLSearchParams(location.search).get('room') || '').toLowerCase();
}
function setStatus() {
  if (hooks.setStatus) hooks.setStatus(room ? { room, count } : null);
}
function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => { renderQueued = false; render(); });
}
function send(obj) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    try { ws.send(JSON.stringify(obj)); return true; } catch (e) {}
  }
  return false;
}
function snapshotPage() {
  const pg = eng.current, out = new Uint8Array(SIZE);
  for (let i = 0; i < SIZE; i++) out[i] = pageByte(pg, i);
  return out;
}
function applyBuffer(pixB64) {
  const b = b64dec(pixB64);
  if (b.length !== SIZE) return;
  const pg = eng.current;
  for (let i = 0; i < SIZE; i++) applyByte(pg, i, b[i]);
  lastSent = new Uint8Array(b);
  scheduleRender();
}
function applyOps(ops) {
  const pg = eng.current;
  for (const o of ops) {
    if (!Array.isArray(o) || o.length < 3) continue;
    const x = o[0] | 0, y = o[1] | 0, v = o[2] | 0;
    if (x < 0 || x >= W || y < 0 || y >= H || v < 0 || v > 255) continue;
    const i = y * W + x;
    applyByte(pg, i, v);
    if (lastSent) lastSent[i] = v;
  }
  scheduleRender();
}
function sync() {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  const now = snapshotPage();
  if (!lastSent) { lastSent = now; return; }
  const ops = [];
  for (let i = 0; i < SIZE; i++) {
    if (now[i] !== lastSent[i]) {
      ops.push([i % W, (i / W) | 0, now[i]]);
      lastSent[i] = now[i];
    }
  }
  if (!ops.length) return;
  if (ops.length > 6000) send({ type: 'full', pix: b64enc(now) });
  else send({ type: 'op', ops });
}
function connect(r) {
  disconnect(false);
  stopped = false;
  room = r;
  urlWithRoom(room);
  const sock = new WebSocket(WS_URL + room);
  ws = sock;
  let seeded = false;
  sock.onopen = () => {
    lastSent = null;
    peers = new Map();
    setStatus();
    if (hooks.onConnect) hooks.onConnect();
    toast('Live Paint connected — room ' + room);
  };
  sock.onmessage = e => {
    let m;
    try { m = JSON.parse(e.data); } catch (err) { return; }
    if (m.type === 'init') {
      const b = b64dec(m.pix);
      let empty = true;
      for (let i = 0; i < b.length; i++) if (b[i]) { empty = false; break; }
      if (empty && !seeded) {
        const mine = snapshotPage();
        let any = false;
        for (let i = 0; i < SIZE; i++) if (mine[i]) { any = true; break; }
        if (any) { send({ type: 'full', pix: b64enc(mine) }); lastSent = mine; }
        else lastSent = new Uint8Array(SIZE);
      } else applyBuffer(m.pix);
      seeded = true;
      if (typeof m.pal === 'number' && hooks.onPalette) hooks.onPalette(m.pal);
      count = m.count || 1;
      setStatus();
    } else if (m.type === 'op') {
      applyOps(m.ops || []);
    } else if (m.type === 'full') {
      applyBuffer(m.pix);
    } else if (m.type === 'clear') {
      const v = (m.c | 0) & 15;
      const pg = eng.current;
      for (let i = 0; i < SIZE; i++) { pg.c[i] = v | (v << 4); pg.d[i] = 0; }
      if (lastSent) lastSent.fill(v);
      scheduleRender();
    } else if (m.type === 'pal') {
      if (hooks.onPalette) hooks.onPalette(m.pal);
    } else if (m.type === 'peers') {
      count = m.count || 1;
      setStatus();
    } else if (m.type === 'cursor') {
      if (m.id && m.id !== myId) {
        peers.set(m.id, { x: m.x, y: m.y, c: m.c, at: Date.now() });
        scheduleRender();
      }
    }
  };
  sock.onclose = () => {
    if (ws === sock) ws = null;
    peers.clear(); count = 0; setStatus();
    if (!stopped && room) {
      clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(() => { if (!stopped && room) connect(room); }, 2000);
    }
  };
  sock.onerror = () => {};
}
function disconnect(clearUrl) {
  stopped = true;
  clearTimeout(reconnectTimer);
  if (ws) { try { ws.close(); } catch (e) {} ws = null; }
  peers.clear(); count = 0; room = '';
  lastSent = null;
  if (clearUrl) urlWithRoom(null);
  setStatus();
}
function toggle() {
  if (room) { disconnect(true); toast('Left Live Paint'); }
  else connect(randomHex(4));
}
function onCursor(x, y, c) {
  if (!room || !ws || ws.readyState !== WebSocket.OPEN) return;
  const now = Date.now();
  if (now - lastCursorAt < 45) return;
  lastCursorAt = now;
  send({ type: 'cursor', id: myId, x, y, c });
}
function drawCursors(octx) {
  const now = Date.now();
  let k = 0;
  octx.save();
  octx.scale(4, 4); /* overlay backing store is 4x the pixel canvas */
  for (const [id, p] of peers) {
    if (now - p.at > 4000) { peers.delete(id); continue; }
    const col = PEER_COLORS[k++ % PEER_COLORS.length];
    octx.strokeStyle = col;
    octx.fillStyle = col;
    octx.lineWidth = 0.25;
    octx.strokeRect(p.x - 0.5, p.y - 0.5, 1, 1);
    octx.font = '2px monospace';
    octx.fillText(id.slice(0, 2).toUpperCase(), p.x + 1, p.y - 0.75);
  }
  octx.restore();
}
function onPaletteChanged(idx) {
  if (room) send({ type: 'pal', pal: idx });
}

let canvas;
function init(api) {
  eng = api.eng; render = api.render; toast = api.toast; hooks = api; canvas = api.canvas;
  syncTimer = setInterval(sync, 55);
  const r = currentRoom();
  if (ROOM_RE.test(r)) connect(r);
  else setStatus();
}

window.CPCollab = { init, toggle, connect, disconnect, onCursor, drawCursors, onPaletteChanged,
  get room() { return room; } };
})();
