// Renders the home-screen icons in apps/web/public from the leaf mark in favicon.svg.
// Run with `npm run web:icons` after changing the mark.
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const out = fileURLToPath(new URL('../apps/web/public/', import.meta.url));
const green = '#32684b';

// Leaf mark adapted from Lucide (ISC): https://lucide.dev/icons/leaf
const leaf = `
  <path d="M11 20a10 10 0 0010-10 25.9 25.9 0 00-1.04-7.281 1 1 0 00-1.755-.325C15.833 5.5 13 5.5 9.8 6.1A7 7 0 0011 20"/>
  <path d="M2 21a5 5 0 012.911-4.544C7.613 15.212 8.351 15.24 11 13"/>`;

/** @param {{ radius: number, leafSize: number }} options Sizes on a 32-unit canvas. */
function svg({ radius, leafSize }) {
  const scale = leafSize / 24;
  const offset = (32 - leafSize) / 2;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
  <rect width="32" height="32" rx="${radius}" fill="${green}"/>
  <g transform="translate(${offset} ${offset}) scale(${scale})" fill="none" stroke="#ffffff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">${leaf}
  </g>
</svg>`);
}

const icons = [
  // Android "any" icons keep the favicon's rounded panel.
  { file: 'icon-192.png', size: 192, radius: 7, leafSize: 18 },
  { file: 'icon-512.png', size: 512, radius: 7, leafSize: 18 },
  // Maskable and Apple icons are full-bleed; the OS applies its own mask.
  { file: 'icon-maskable-512.png', size: 512, radius: 0, leafSize: 15 },
  { file: 'apple-touch-icon.png', size: 180, radius: 0, leafSize: 17 },
];

for (const icon of icons) {
  await sharp(svg(icon), { density: (icon.size / 32) * 72 })
    .resize(icon.size, icon.size)
    .png()
    .toFile(out + icon.file);
  console.log(`wrote ${icon.file}`);
}
