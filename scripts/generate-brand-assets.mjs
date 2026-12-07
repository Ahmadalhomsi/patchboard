// Regenerates the raster brand assets from the SVG sources in public/brand.
// Run with: pnpm brand:generate
//
// Outputs (Next.js app icon conventions):
//   app/icon.svg              modern browsers
//   app/favicon.ico           16/32/48 px, legacy browsers
//   app/apple-icon.png        180 px, iOS home screen
//   app/opengraph-image.png   1200x630 social preview
import { readFile, writeFile, copyFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const brand = (f) => path.join(root, "public", "brand", f);
const app = (f) => path.join(root, "app", f);

const markSvg = await readFile(brand("logo-mark.svg"), "utf8");

// Full-bleed square variant for iOS, which applies its own corner mask.
const squareMarkSvg = markSvg.replace('rx="8" fill="#4F46E5"', 'fill="#4F46E5"');

const renderPng = (svg, size) =>
  sharp(Buffer.from(svg), { density: 72 * Math.ceil(size / 32) * 2 })
    .resize(size, size)
    .png()
    .toBuffer();

// ICO container holding PNG frames (supported by every browser since IE Vista era).
function buildIco(frames) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(frames.length, 4);
  const entries = [];
  let offset = 6 + 16 * frames.length;
  for (const { size, data } of frames) {
    const e = Buffer.alloc(16);
    e.writeUInt8(size >= 256 ? 0 : size, 0);
    e.writeUInt8(size >= 256 ? 0 : size, 1);
    e.writeUInt8(0, 2);
    e.writeUInt8(0, 3);
    e.writeUInt16LE(1, 4);
    e.writeUInt16LE(32, 6);
    e.writeUInt32LE(data.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += data.length;
    entries.push(e);
  }
  return Buffer.concat([header, ...entries, ...frames.map((f) => f.data)]);
}

await copyFile(brand("logo-mark.svg"), app("icon.svg"));

const icoFrames = [];
for (const size of [16, 32, 48]) {
  icoFrames.push({ size, data: await renderPng(markSvg, size) });
}
await writeFile(app("favicon.ico"), buildIco(icoFrames));

await writeFile(app("apple-icon.png"), await renderPng(squareMarkSvg, 180));

// Open Graph image
const font = "Inter, 'Segoe UI', 'Helvetica Neue', Arial, sans-serif";
const rows = [
  { name: "acme/web", label: "Healthy", color: "#4ADE80", bg: "#0F2A1A", icon: "check" },
  { name: "acme/api", label: "Security risk", color: "#F87171", bg: "#3A1212", icon: "shield" },
  { name: "acme/docs", label: "Needs attention", color: "#FBBF24", bg: "#33250A", icon: "warn" },
  { name: "acme/cli", label: "Healthy", color: "#4ADE80", bg: "#0F2A1A", icon: "check" },
];
const iconPath = {
  check: '<path d="M-6 0l4 4 8-8" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>',
  warn: '<path d="M0 -8v9M0 6v0.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>',
  shield: '<path d="M0 -9l8 3v5c0 5-3.5 8-8 10-4.5-2-8-5-8-10v-5z" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round"/>',
};
const rowSvg = rows
  .map((r, i) => {
    const y = 214 + i * 78;
    return `
    <g transform="translate(700 ${y})">
      <rect width="420" height="62" rx="14" fill="#151821" stroke="#2A2F3D"/>
      <text x="24" y="39" fill="#E8EAF0" font-family="${font}" font-size="24" font-weight="600">${r.name}</text>
      <g transform="translate(${420 - 24 - (r.label.length * 11 + 52)} 14)">
        <rect width="${r.label.length * 11 + 52}" height="34" rx="17" fill="${r.bg}"/>
        <g transform="translate(22 17)" style="color:${r.color}" color="${r.color}">${iconPath[r.icon]}</g>
        <text x="40" y="23.5" fill="${r.color}" font-family="${font}" font-size="18" font-weight="600">${r.label}</text>
      </g>
    </g>`;
  })
  .join("");

const markInner = markSvg
  .replace(/<svg[^>]*>/, "")
  .replace("</svg>", "");

const ogSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#0D0F14"/>
      <stop offset="1" stop-color="#1B1A3A"/>
    </linearGradient>
    <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
      <path d="M40 0H0V40" fill="none" stroke="#FFFFFF" stroke-opacity="0.04"/>
    </pattern>
  </defs>
  <rect width="1200" height="630" fill="url(#bg)"/>
  <rect width="1200" height="630" fill="url(#grid)"/>
  <g transform="translate(80 118) scale(3.5)">${markInner}</g>
  <text x="80" y="330" fill="#FFFFFF" font-family="${font}" font-size="84" font-weight="800" letter-spacing="-2">Patchboard</text>
  <text x="80" y="390" fill="#C7CBD6" font-family="${font}" font-size="32" font-weight="500">Keep every repo patched,</text>
  <text x="80" y="432" fill="#C7CBD6" font-family="${font}" font-size="32" font-weight="500">from one board.</text>
  <text x="80" y="540" fill="#A5B4FC" font-family="${font}" font-size="22" font-weight="600">Open source  ·  Self-hosted  ·  GitHub App</text>
  ${rowSvg}
</svg>`;

await writeFile(
  app("opengraph-image.png"),
  await sharp(Buffer.from(ogSvg)).png({ compressionLevel: 9 }).toBuffer(),
);
await writeFile(brand("og-image.svg"), ogSvg);

console.log("Brand assets generated.");
