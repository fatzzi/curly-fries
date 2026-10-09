// Generates placeholder PWA icons (a tray of curly fries) as PNGs with no dependencies.
// Run: node scripts/make-icons.js   (output is committed to public/icons/; replace with real art later)
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const BG = [0xf7, 0xb9, 0x2b]; // fry-400
const FRY = [0xff, 0xef, 0xc2]; // fry-100
const FRY_EDGE = [0xc2, 0x7f, 0x06]; // fry-600
const TRAY = [0xd8, 0x39, 0x2b]; // ketchup

function crc32(buf) {
  let c;
  let crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function png(size, pixels) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    pixels.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr.writeUInt8(8, 8); // bit depth
  ihdr.writeUInt8(6, 9); // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** `scale` < 1 shrinks the artwork into the centre (for maskable icons' safe zone). */
function draw(size, scale) {
  const px = Buffer.alloc(size * size * 4);
  const rect = (x0, y0, x1, y1, [r, g, b]) => {
    for (let y = Math.max(0, Math.floor(y0)); y < Math.min(size, Math.ceil(y1)); y++) {
      for (let x = Math.max(0, Math.floor(x0)); x < Math.min(size, Math.ceil(x1)); x++) {
        const i = (y * size + x) * 4;
        px[i] = r;
        px[i + 1] = g;
        px[i + 2] = b;
        px[i + 3] = 255;
      }
    }
  };
  rect(0, 0, size, size, BG);

  // Artwork lives in a unit box centred on the canvas.
  const u = (size * scale) / 100;
  const ox = (size - size * scale) / 2;
  const oy = ox;
  const R = (x0, y0, x1, y1, c) => rect(ox + x0 * u, oy + y0 * u, ox + x1 * u, oy + y1 * u, c);

  // Five fries of different heights, each with a darker outline.
  const fries = [
    [14, 24],
    [28, 14],
    [42, 8],
    [56, 16],
    [70, 26],
  ];
  for (const [x, top] of fries) {
    R(x - 1.2, top - 1.2, x + 14 + 1.2, 66, FRY_EDGE);
    R(x, top, x + 14, 66, FRY);
  }
  // Tray.
  R(8, 60, 92, 90, TRAY);
  R(8, 60, 92, 64, [0xa8, 0x2a, 0x20]);
  return png(size, px);
}

const out = path.join(__dirname, '..', 'public', 'icons');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'icon-192.png'), draw(192, 0.92));
fs.writeFileSync(path.join(out, 'icon-512.png'), draw(512, 0.92));
fs.writeFileSync(path.join(out, 'icon-maskable-512.png'), draw(512, 0.62));
fs.writeFileSync(path.join(out, 'apple-touch-icon.png'), draw(180, 0.92));
fs.writeFileSync(path.join(__dirname, '..', 'public', 'favicon.png'), draw(48, 0.92));
console.log('Wrote icons to public/icons/');
