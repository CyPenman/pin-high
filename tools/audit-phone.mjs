// Audit every screen on a Samsung Galaxy S23 (360 x 780, portrait and landscape): fails if a
// number box is clipped, anything runs off the screen, or the page scrolls sideways.
//   node tools/audit-phone.mjs [baseUrl] [outDir]
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { courseResponse, courseListResponse, forecastResponse, elevationResponse, geocodeResponse, ORIGIN } from '../tests/fixtures.mjs';
import { projector } from '../js/lib/geo.js';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const out = process.argv[3] || 'shots/phone';
mkdirSync(out, { recursive: true });
// the S24 profile has the S23's CSS screen size; only the model in the user agent differs
const S23 = { ...devices['Galaxy S24'], userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36' };
const here = projector(ORIGIN).ll([42, 190]);
const base = process.argv[2] || 'http://127.0.0.1:8000/';
const b = await chromium.launch();
const problems = [];
for (const [orient, desc] of [['portrait', S23], ['landscape', { ...S23, viewport: { width: 780, height: 360 } }]]) {
  const ctx = await b.newContext({ ...desc, deviceScaleFactor: 1, geolocation: { latitude: here.lat, longitude: here.lon, accuracy: 5 }, permissions: ['geolocation'] });
  await ctx.route('https://api.open-meteo.com/v1/forecast**', (r) => r.fulfill({ json: forecastResponse() }));
  await ctx.route('https://api.open-meteo.com/v1/elevation**', (r) => { const u = new URL(r.request().url()); r.fulfill({ json: elevationResponse(u.searchParams.get('latitude').split(',').map(Number), u.searchParams.get('longitude').split(',').map(Number)) }); });
  await ctx.route('https://geocoding-api.open-meteo.com/**', (r) => r.fulfill({ json: geocodeResponse() }));
  await ctx.route('https://overpass-api.de/**', (r) => r.fulfill({ json: decodeURIComponent(r.request().postData() || '').includes('map_to_area') ? courseResponse() : courseListResponse() }));
  const p = await ctx.newPage();
  p.on('pageerror', (e) => problems.push(`${orient} pageerror ${e.message}`));
  const audit = async (name) => {
    await p.waitForTimeout(500);
    const r = await p.evaluate(() => {
      const vw = document.documentElement.clientWidth;
      const res = { overflow: document.documentElement.scrollWidth - vw, clipped: [], offscreen: [], small: [] };
      for (const i of document.querySelectorAll('input,select')) {
        const bx = i.getBoundingClientRect();
        if (bx.width === 0) continue;
        if (i.type === 'number' && (i.scrollWidth > i.clientWidth || bx.width < 48)) res.clipped.push(`${i.id || i.name} ${Math.round(bx.width)}px`);
      }
      const inScroller = (el) => el.closest('.scroll,.fc,.hole-bar,.rd-strip,.clubchips,.sheet-wrap,svg');
      for (const el of document.querySelectorAll('main *')) {
        if (inScroller(el)) continue;
        const bx = el.getBoundingClientRect();
        if (bx.width && (bx.right > vw + 1 || bx.left < -1)) res.offscreen.push(`${el.tagName.toLowerCase()}.${el.className}`.slice(0, 60) + ` ${Math.round(bx.left)}..${Math.round(bx.right)}`);
        // text cut off by its own box
        if (getComputedStyle(el).overflow === 'hidden' && el.scrollWidth > el.clientWidth + 1 && el.children.length === 0) res.clipped.push(`${el.tagName} "${el.textContent.slice(0, 20)}"`);
      }
      for (const el of document.querySelectorAll('main button, main a.btn, main select, nav a')) {
        const bx = el.getBoundingClientRect();
        if (bx.width && (bx.height < 34 || bx.width < 34)) res.small.push(`${el.textContent.trim().slice(0, 18) || el.getAttribute('aria-label')} ${Math.round(bx.width)}x${Math.round(bx.height)}`);
      }
      res.offscreen = res.offscreen.slice(0, 8);
      return res;
    });
    const bad = r.overflow > 0 || r.clipped.length || r.offscreen.length;
    console.log(`${orient} ${name}: overflow ${r.overflow}px, clipped ${r.clipped.length}, off-screen ${r.offscreen.length}, small targets ${r.small.length}`);
    if (bad) problems.push(`${orient} ${name}: ${JSON.stringify(r)}`);
    if (r.small.length) console.log('   small:', r.small.slice(0, 6).join(' | '));
    await p.screenshot({ path: `${out}/${orient}-${name}.png`, fullPage: true });
  };
  await p.goto(base + '#shot'); await p.waitForSelector('.big .num'); await audit('shot-manual');
  await p.click('.seg[aria-label="Where conditions come from"] button:has-text("Live")'); await p.waitForTimeout(600); await audit('shot-live');
  await p.goto(base + '#bag'); await p.waitForSelector('table'); await audit('bag');
  await p.goto(base + '#prefs'); await p.waitForSelector('h1'); await audit('settings');
  await p.goto(base + '#learn'); await p.waitForSelector('.effect'); await audit('learn');
  await p.goto(base + '#course'); await p.waitForSelector('text=Courses near me'); await audit('course-pick');
  await p.click('text=Courses near me'); await p.waitForSelector('button.item:has-text("Seaward Links")'); await audit('course-list');
  await p.click('button.item:has-text("Seaward Links")'); await p.waitForSelector('.holemap'); await p.waitForTimeout(1000); await audit('course-hole');
  await p.click('text=Start a round here'); await p.waitForSelector('.sheet'); await audit('round-setup');
  await p.click('.sheet button[role=radio]:has-text("Track shots")'); await p.click('.sheet button:has-text("Add a player")'); await p.click('.sheet button:has-text("Start round")');
  await p.waitForSelector('.rd-nums'); await p.waitForTimeout(800); await audit('round');
  await p.click('.rd-pl >> nth=0 >> .rd-nums button:text-is("5")'); await p.click('.rd-pl >> nth=1 >> .rd-nums button:text-is("4")');
  await p.click('.rd-mark');
  if (await p.locator('.sheet').count()) { await p.waitForTimeout(300); await audit('round-shot-sheet'); await p.click('.sheet button:has-text("Add shot")'); await p.waitForTimeout(300); }
  await p.click('.rd-row:has(.rd-lab:has-text("Putts")) button:text-is("2")'); await audit('round-tracked');
  await p.click('.rd-plays button:has-text("Yardage")'); await p.waitForSelector('#yd-dist'); await p.waitForTimeout(300); await audit('round-yardage'); await p.click('.sheet button:has-text("Done")'); await p.waitForTimeout(300);
  await p.click('.rd-pl >> nth=1 >> .rd-nums button[aria-label="Other score"]'); await p.waitForSelector('.sheet'); await audit('round-other-score'); await p.click('.sheet .icon-btn[aria-label="Close"]'); await p.waitForTimeout(300);
  await p.click('.rd-line button:has-text("Card")'); await p.waitForSelector('.card-table'); await audit('card'); await p.click('.sheet .icon-btn[aria-label="Close"]'); await p.waitForTimeout(300);
  await p.click('.rd-foot button:has-text("Map")'); await p.waitForSelector('.holemap'); await p.waitForTimeout(600); await audit('course-in-round');
  await p.goto(base + '#stats'); await p.waitForSelector('h1');
  if (await p.locator('text=Load sample rounds').count()) await p.click('text=Load sample rounds');
  await p.waitForTimeout(400); await audit('stats');
  await p.click('.list button.item >> nth=0'); await p.waitForSelector('.sheet'); await p.waitForTimeout(400); await audit('round-detail');
  await ctx.close();
}
console.log(problems.length ? `\nPROBLEMS:\n${problems.join('\n')}` : '\nno layout problems');
await b.close();
process.exitCode = problems.length ? 1 : 0;
