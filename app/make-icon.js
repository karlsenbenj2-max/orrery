// Packs app/icon/icon-<size>.png into app/orrery.ico (PNG-compressed entries) and writes the
// web logo (public/logo.svg) and favicon (public/icon.svg) with the same image embedded.
// The PNGs are renders of the galaxy's own ray-traced black hole (public/galaxy.js).
// Run from the project root: node app/make-icon.js
const fs = require('fs'), path = require('path');
const dir = path.join(__dirname, 'icon'), png = (s) => fs.readFileSync(path.join(dir, `icon-${s}.png`));

const SIZES = [256, 128, 64, 48, 32, 24, 16], imgs = SIZES.map(png);
const head = Buffer.alloc(6 + 16 * SIZES.length); head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(SIZES.length, 4);
let off = head.length;
SIZES.forEach((s, i) => {
  const e = 6 + 16 * i;
  head[e] = s >= 256 ? 0 : s; head[e + 1] = s >= 256 ? 0 : s; head[e + 2] = 0; head[e + 3] = 0;
  head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6); head.writeUInt32LE(imgs[i].length, e + 8); head.writeUInt32LE(off, e + 12);
  off += imgs[i].length;
});
fs.writeFileSync(path.join(__dirname, 'orrery.ico'), Buffer.concat([head, ...imgs]));

const svg = (s) => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 64 64"><image width="64" height="64" xlink:href="data:image/png;base64,${png(s).toString('base64')}"/></svg>\n`;
fs.writeFileSync(path.join(__dirname, '..', 'public', 'logo.svg'), svg(256));
fs.writeFileSync(path.join(__dirname, '..', 'public', 'icon.svg'), svg(64));
console.log('wrote app/orrery.ico, public/logo.svg, public/icon.svg');
