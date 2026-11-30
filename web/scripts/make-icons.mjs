// Makes the PWA icons from public/naga-logo.svg (BUILD_PLAN.md 6.1). Run: npm run icons
// icon-192.png and icon-512.png: logo on white, 8 percent margin.
// icon-512-maskable.png: logo inside the 80 percent safe zone on white, so round masks never cut it.
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const svg = fs.readFileSync(path.join(root, 'public/naga-logo.svg'));
const out = path.join(root, 'public/icons');
fs.mkdirSync(out, { recursive: true });

async function icon(size, fraction, file) {
  const inner = Math.round(size * fraction);
  const logo = await sharp(svg, { density: 384 }).resize(inner, inner, { fit: 'contain', background: { r: 255, g: 255, b: 255, alpha: 0 } }).png().toBuffer();
  await sharp({ create: { width: size, height: size, channels: 4, background: '#ffffff' } })
    .composite([{ input: logo, gravity: 'center' }])
    .png()
    .toFile(path.join(out, file));
  console.log(`${file} ${size}x${size}`);
}

await icon(192, 0.84, 'icon-192.png');
await icon(512, 0.84, 'icon-512.png');
await icon(512, 0.6, 'icon-512-maskable.png');
await icon(180, 0.84, 'apple-touch-icon.png');
