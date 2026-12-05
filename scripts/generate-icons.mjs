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
  // Blue room colours: navy ground, cream and sky-blue books on a soft cream shelf.
  const band = (x, y, w, fill, op) => `<rect x="${ox + x * u}" y="${oy + y * u}" width="${w * u}" height="${0.8 * u}" fill="${fill}" opacity="${op}"/>`;
  const lean = `transform="rotate(8 ${ox + 31 * u} ${oy + 34 * u})"`;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}">
    <rect width="${s}" height="${s}" rx="${radius}" fill="#3c5a7c"/>
    ${r(6, 4, 7, 30, '#f6f1ea')}
    ${band(6, 7, 7, '#3c5a7c', 0.35)}${band(6, 30, 7, '#3c5a7c', 0.35)}
    ${r(15, 9, 7, 25, '#7d9ec6')}
    ${band(15, 12, 7, '#f6f1ea', 0.55)}${band(15, 30, 7, '#f6f1ea', 0.55)}
    <g ${lean}>
      ${r(24, 2, 7, 32, '#dce5ef')}
      ${band(24, 5, 7, '#3c5a7c', 0.4)}${band(24, 30, 7, '#3c5a7c', 0.4)}
    </g>
    ${r(2, 34, 36, 1.4, '#f6f1ea')}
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
