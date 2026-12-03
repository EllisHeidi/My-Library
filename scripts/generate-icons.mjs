// Rasterises the Reading Room mark into the PNG sizes PWAs and iOS need.
// Usage: npm run icons   (requires the `sharp` dev dependency)
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';

const out = 'public/icons';
mkdirSync(out, { recursive: true });

// `pad` shrinks the mark for maskable icons (Android crops to a circle).
const mark = (size, { pad = 0.16, radius = 0 } = {}) => {
  const s = size;
  const inner = s * (1 - pad * 2);
  const u = inner / 40; // design grid: 40 units
  const ox = s * pad;
  const oy = s * pad;
  const r = (x, y, w, h, fill, rot = '') =>
    `<rect x="${ox + x * u}" y="${oy + y * u}" width="${w * u}" height="${h * u}" fill="${fill}" ${rot}/>`;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}">
    <rect width="${s}" height="${s}" rx="${radius}" fill="#101010"/>
    ${r(6, 4, 7, 30, '#f3efe8')}
    ${r(15, 9, 7, 25, '#672d3f')}
    ${r(24, 2, 7, 32, '#a65d46', `transform="rotate(8 ${ox + 31 * u} ${oy + 34 * u})"`)}
    ${r(2, 34, 36, 1.2, '#92908e')}
  </svg>`);
};

const jobs = [
  ['icon-192.png', 192, {}],
  ['icon-512.png', 512, {}],
  ['icon-maskable-512.png', 512, { pad: 0.24 }],
  ['apple-touch-icon.png', 180, { pad: 0.18 }],
];
for (const [name, size, opts] of jobs) {
  await sharp(mark(size, opts)).png().toFile(`${out}/${name}`);
  console.log('wrote', name);
}
