# Creapix64 — C64 Pixel Studio

[![Live Demo](https://img.shields.io/badge/live-tools.packologe.de%2Fcreapix64-e7a801?style=flat-square)](https://tools.packologe.de/creapix64/)
[![License: MIT](https://img.shields.io/badge/license-MIT-3f6b3a?style=flat-square)](LICENSE)

**16 colours, 16 dither patterns, 16 pages — C64 pixel art right in your browser.**

Creapix64 is a browser-based Commodore 64 pixel-art editor, ported from the native
Linux reconstruction of MegaPaint V1.1 (Megastyle64 / MonstersGoBoom, 2025). It
faithfully models the VIC-II's 320×200 multicolour bitmap constraints and produces
byte-compatible Koala Painter `.kla` files.

No build step, no dependencies, no CDN — just plain HTML/CSS/JS plus a small PHP
storage endpoint for server-side saves.

## Live

**https://tools.packologe.de/creapix64/**

## Screenshots

| Editor | Image Converter |
| :-- | :-- |
| ![Creapix64 editor](screenshots/editor.png) | ![Creapix64 converter](screenshots/converter.png) |

## Features

- **Standalone Image Converter** (`convert.html`, linked from the editor) — upload or
  drop any image, crop/normalize/invert/mirror/adjust brightness/contrast/saturation/
  blur/threshold, quantize in RGB/YUV/OKLab/Rainbow space with Bayer 2×2/4×4/8×8
  ordered dithering and per-8×8-cell 4-colour clash enforcement, then download
  `.kla`/PNG or hand off directly to the editor as an undoable step
- **5 authentic C64 palettes** — Default, Pepto, Colodore, Jampal, Ptoing
- **16 dither patterns** — 8×8 bitmaps recovered from the original app
- **16 pages** for animation frames or brush sheets, with ◀/▶ buttons,
  16 clickable page indicators (showing active + non-empty pages), and
  **animated GIF export** of all non-empty pages (configurable frame delay), plus a
  **Preview** overlay that plays the animation in-app with pause/delay controls,
  and **onion skin** (`K` / Onion button) ghosting the previous page at 50%
- **C64 pixel aspect toggle** (1.2× wide, non-square VIC-II pixels)
- **Tools:** Pixel, Line, Rect, Circle, Fill, Grab Brush
- **Channel modifiers:** Shift = snap straight line (H/V/45°), Alt = colour channels only, Ctrl = dither channel only
- **Brush builder:** grab any region, store in 8 slots, paint with it
- **C64 colour-clash** overlay (more than 4 colours per 8×8 cell) + repair
- **Real-time grids:** 8×8 cell grid and pixel grid
- **Undo / Redo** (32 steps)
- **Import / Export:** Koala `.kla` (10003 bytes), 320×200 PNG, drag-and-drop
- **Per-artwork server IDs** via `api.php` with `flock` + atomic rename — every
  **Server Save** (or **Share Link**) creates its own immutable 8-hex ID in
  `data/shares/<id>.json` and puts `?id=xxxxxxxx` in the URL, so multiple visitors
  never overwrite each other's artwork (no login needed, URL is never silently reset).
- **My Saves** dropdown lists the IDs created in this browser (`localStorage`) for
  one-click reload; **Server Load** restores the URL's ID (or your most recent save,
  with a fallback to the legacy `c64.kla` slot).
- **Owner tokens per browser**: a random token in `localStorage` is hashed (`SHA-256`) into
  `owner_hash` in the share JSON; only its creator can overwrite or delete that saved ID
  (**Delete Save**), while public `?id=` links stay readable by everyone.
- **Live Paint**: click **Live Paint** (or open `?room=<8hex>`) to paint together in real time
  over the shared Node WebSocket server (`tools.packologe.de/ws`), with live peer cursors and
  room snapshots in `data/live/<room>.bin`.

## Controls

| Input | Function |
|---|---|
| LMB / RMB | Paint foreground / background colour |
| Middle mouse / Space + drag | Pan canvas |
| Mouse wheel | Zoom (over canvas) / switch page (over page dots) |
| Shift + paint | Snap to straight line (horizontal, vertical, 45°) |
| Ctrl + paint | Update dither channel only |
| Alt + paint | Update colour channels only |
| `P` / `L` / `R` / `E` / `F` / `G` | Pixel / Line / Rect / Circle / Fill / Grab |
| `C` | Round / square brush |
| `T` / `G` | Cell grid / Grab tool |
| `V` | Toggle C64 colour-clash overlay |
| `O` | Toggle dither transparency |
| `K` | Toggle onion skin (previous page at 50%) |
| `[` / `]` | Brush size (1–128) |
| `,` / `.` | Line step (1–32) |
| `←` / `→` (or PgUp / PgDn) | Switch page (1–16) |
| `0`–`9` | Pick colour |
| F1–F5 | Choose C64 palette |
| Alt+1..8 / Shift+1..8 | Store / select brush slot |
| Backspace | Repair C64 colour clashes |
| `Ctrl+Z` / `Ctrl+Y` | Undo / Redo |
| `Ctrl+S` | Server save (`.kla` + `.png`) |
| `Ctrl+A` | Download `.kla` + `.png` |
| `Ctrl+Shift+P` / `Ctrl+Shift+K` | Download PNG / `.kla` |
| `Ctrl+O` | Open `.kla` or PNG |

## Files

| Path | Purpose |
|---|---|
| `index.html`, `css/style.css` | Editor UI |
| `convert.html`, `js/convert.js` | Standalone image-to-C64 converter |
| `js/app.js` | Input, rendering, shortcuts, server persistence |
| `js/gif.js` | Dependency-free GIF89a/LZW encoder for animation export |
| `js/engine.js` | 320×200×16-page C64 model, tools, undo/redo, `.kla` + PNG codec |
| `js/palettes.js` | 5 palettes + 16 dither patterns |
| `patterns/` | Original 8×8 pattern PNGs |
| `api.php` + `data/` | PHP server storage (`data/` protected by `.htaccess`) |

## Server API

- `GET api.php?list` — list saved files
- `GET api.php?get=c64.kla` — fetch base64-encoded file
- `POST api.php` with `{"name":"c64.kla","data":"<base64>"}` — save file
- `GET api.php?share=<8hex>` — load a shared drawing + palette
- `POST api.php` with `{"share":"<base64 .kla>","palette":0..4,"owner":"<64hex>"}` → `{"id":"<8hex>"}`
- `POST api.php` with `{"update":"<8hex>","share":"...","owner":"..."}` — owner-only overwrite
- `POST api.php` with `{"delete":"<8hex>","owner":"..."}` — owner-only delete

Allowed names: `c64.kla`, `c64.png`, `backup.kla`, `backup.png`, `autosave.kla`,
`settings.json`, `brushes.bin` (max 2 MiB).

## Origin

Reconstructed from `go.exe` (MegaPaint V1.1, Megastyle64 / MonstersGoBoom, 2025)
using Ghidra decompilation and PE static analysis. The web port shares the exact
same engine model and `.kla` codec as the native Linux port, verified byte-for-byte
on round-trip.
