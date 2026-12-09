'use strict';
/**
 * Генератор иконок без внешних зависимостей.
 * Рисует тёмную иконку с "экраном" и полосой акцента, сглаживание 4x4.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const OUT = path.join(__dirname, '..', 'public', 'icons');
fs.mkdirSync(OUT, { recursive: true });

const BG = [15, 17, 23];
const WHITE = [255, 255, 255];
const ACCENT = [76, 125, 255];

function crc32(buf) {
  let c;
  const table = crc32.table || (crc32.table = (() => {
    const t = [];
    for (let n = 0; n < 256; n++) {
      c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })());
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) crc = table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function png(width, height, rgba) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// геометрия в долях от размера
function shapes(size) {
  const s = size;
  return {
    panel: { x0: 0.17 * s, y0: 0.24 * s, x1: 0.83 * s, y1: 0.72 * s, r: 0.10 * s },
    stroke: 0.042 * s,
    dot: { cx: 0.31 * s, cy: 0.35 * s, r: 0.026 * s },
    bar: { x0: 0.25 * s, y0: 0.47 * s, x1: 0.60 * s, y1: 0.545 * s, r: 0.035 * s }
  };
}

function roundedRectInside(x, y, r) {
  const cx = Math.min(Math.max(x, r.x0 + r.r), r.x1 - r.r);
  const cy = Math.min(Math.max(y, r.y0 + r.r), r.y1 - r.r);
  const dx = x - cx, dy = y - cy;
  if (x >= r.x0 && x <= r.x1 && y >= r.y0 + r.r && y <= r.y1 - r.r) return true;
  if (y >= r.y0 && y <= r.y1 && x >= r.x0 + r.r && x <= r.x1 - r.r) return true;
  return dx * dx + dy * dy <= r.r * r.r;
}

function sample(size, x, y, g) {
  // фон — тёмный скруглённый квадрат на весь холст
  let color = BG;
  if (!g.bleed) {
    const outer = { x0: 0, y0: 0, x1: size, y1: size, r: size * 0.235 };
    if (!roundedRectInside(x, y, outer)) return null;
  }
  const inPanelOuter = roundedRectInside(x, y, g.panel);
  const inner = {
    x0: g.panel.x0 + g.stroke, y0: g.panel.y0 + g.stroke,
    x1: g.panel.x1 - g.stroke, y1: g.panel.y1 - g.stroke,
    r: Math.max(0, g.panel.r - g.stroke)
  };
  const inPanelInner = roundedRectInside(x, y, inner);
  if (inPanelOuter && !inPanelInner) color = WHITE;
  const ddx = x - g.dot.cx, ddy = y - g.dot.cy;
  if (ddx * ddx + ddy * ddy <= g.dot.r * g.dot.r) color = WHITE;
  if (roundedRectInside(x, y, g.bar)) color = ACCENT;
  return color;
}

function render(size, bleed) {
  const g = shapes(size);
  g.bleed = !!bleed;
  const buf = Buffer.alloc(size * size * 4);
  const SS = 4;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, gg = 0, b = 0, a = 0, n = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const px = x + (sx + 0.5) / SS;
          const py = y + (sy + 0.5) / SS;
          const c = sample(size, px, py, g);
          if (c) { r += c[0]; gg += c[1]; b += c[2]; a += 255; }
          n++;
        }
      }
      const i = (y * size + x) * 4;
      if (a === 0) { buf[i] = 0; buf[i + 1] = 0; buf[i + 2] = 0; buf[i + 3] = 0; continue; }
      buf[i] = Math.round(r / (a / 255));
      buf[i + 1] = Math.round(gg / (a / 255));
      buf[i + 2] = Math.round(b / (a / 255));
      buf[i + 3] = Math.round(a / n);
    }
  }
  return png(size, size, buf);
}

// иконки Android (полный квадрат, без прозрачных уголков)
const MIPMAPS = [['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]];
for (const [density, size] of MIPMAPS) {
  const dir = path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'res', 'mipmap-' + density);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'ic_launcher.png'), render(size, true));
  fs.writeFileSync(path.join(dir, 'ic_launcher_round.png'), render(size, true));
}
console.log('android mipmaps ready');

for (const size of [192, 512]) {
  const data = render(size);
  fs.writeFileSync(path.join(OUT, `icon-${size}.png`), data);
  fs.writeFileSync(path.join(OUT, `maskable-${size}.png`), data);
  console.log('icon', size, data.length, 'bytes');
}
// apple-touch-icon
fs.writeFileSync(path.join(OUT, 'apple-touch-icon.png'), render(180));
console.log('done');
