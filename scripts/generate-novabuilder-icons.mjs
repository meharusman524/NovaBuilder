import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const SVG_CONTENT = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="nova-gradient" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#9333ea" />
      <stop offset="50%" stop-color="#7c3aed" />
      <stop offset="100%" stop-color="#4f46e5" />
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="112" fill="url(#nova-gradient)" />
  <path
    d="M 256 64 L 307.2 183.47 L 426.67 234.67 L 307.2 285.87 L 256 405.33 L 204.8 285.87 L 85.33 234.67 L 204.8 183.47 Z"
    fill="none"
    stroke="#ffffff"
    stroke-width="44"
    stroke-linecap="round"
    stroke-linejoin="round"
  />
</svg>`;

function createIcoFromPngBuffers(pngBuffersWithSizes) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // Reserved
  header.writeUInt16LE(1, 2); // Type 1 = ICO
  header.writeUInt16LE(pngBuffersWithSizes.length, 4); // Number of images

  const entrySize = 16;
  let offset = 6 + entrySize * pngBuffersWithSizes.length;
  const entries = [];

  for (const { buffer, size } of pngBuffersWithSizes) {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size >= 256 ? 0 : size, 0); // width (0 = 256)
    entry.writeUInt8(size >= 256 ? 0 : size, 1); // height (0 = 256)
    entry.writeUInt8(0, 2); // color palette (0 = no palette)
    entry.writeUInt8(0, 3); // reserved
    entry.writeUInt16LE(1, 4); // color planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(buffer.length, 8); // image size in bytes
    entry.writeUInt32LE(offset, 12); // file offset
    entries.push(entry);
    offset += buffer.length;
  }

  return Buffer.concat([header, ...entries, ...pngBuffersWithSizes.map((p) => p.buffer)]);
}

async function main() {
  const svgBuffer = Buffer.from(SVG_CONTENT);

  // 1. Save SVG files
  fs.writeFileSync('public/favicon.svg', SVG_CONTENT);
  fs.writeFileSync('public/logo.svg', SVG_CONTENT);
  fs.writeFileSync('icons/logo.svg', SVG_CONTENT);

  // 2. Generate PNG sizes
  const sizes = [16, 32, 48, 64, 128, 192, 256, 512];
  const pngBuffers = [];

  for (const size of sizes) {
    const buf = await sharp(svgBuffer).resize(size, size).png().toBuffer();
    pngBuffers.push({ size, buffer: buf });
  }

  const png512 = pngBuffers.find((p) => p.size === 512).buffer;
  const png256 = pngBuffers.find((p) => p.size === 256).buffer;
  const png192 = pngBuffers.find((p) => p.size === 192).buffer;

  // 3. Save standard icon PNGs
  fs.writeFileSync('assets/icons/icon.png', png512);
  fs.writeFileSync('public/apple-touch-icon.png', png192);
  fs.writeFileSync('public/apple-touch-icon-precomposed.png', png192);
  fs.writeFileSync('public/logo-dark.png', png512);
  fs.writeFileSync('public/logo-light.png', png512);
  fs.writeFileSync('public/logo-dark-styled.png', png512);
  fs.writeFileSync('public/logo-light-styled.png', png512);

  // 4. Generate ICO files for Windows and Favicon
  const icoSizes = pngBuffers.filter((p) => [16, 32, 48, 64, 128, 256].includes(p.size));
  const icoBuffer = createIcoFromPngBuffers(icoSizes);

  fs.writeFileSync('assets/icons/icon.ico', icoBuffer);
  fs.writeFileSync('public/favicon.ico', icoBuffer);

  console.log('Successfully generated all NovaBuilder official logo and icon assets!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
