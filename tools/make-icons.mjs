// Render the app icons from an SVG with the pre-installed Chromium.
//   node tools/make-icons.mjs
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { writeFileSync } from 'node:fs';

const svg = (maskable) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" ${maskable ? '' : 'rx="112"'} fill="#0c3324"/>
  <g transform="${maskable ? 'translate(56 56) scale(.78)' : ''}">
    <ellipse cx="256" cy="402" rx="150" ry="34" fill="#5ec46a"/>
    <ellipse cx="256" cy="398" rx="22" ry="7" fill="#0c3324"/>
    <path d="M256 398V108" stroke="#f3f8f4" stroke-width="16" stroke-linecap="round"/>
    <path d="M264 108h132l-38 52 38 52H264z" fill="#ffd23f"/>
    <circle cx="176" cy="370" r="20" fill="#f3f8f4"/>
  </g>
</svg>`;

const browser = await chromium.launch();
const page = await browser.newPage();
for (const [name, size, mask] of [
  ['icon-192.png', 192, false],
  ['icon-512.png', 512, false],
  ['icon-maskable-512.png', 512, true],
]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg(mask).replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`);
  const buf = await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
  writeFileSync(new URL(`../icons/${name}`, import.meta.url), buf);
  console.log('wrote', name);
}
await browser.close();
