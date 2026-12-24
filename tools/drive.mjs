// Drive the app in Chromium with Open-Meteo and Overpass answered from test fixtures, check
// each screen for errors and save phone-sized screenshots.
//   node tools/drive.mjs [baseUrl] [outDir]
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { courseResponse, courseListResponse, forecastResponse, elevationResponse, geocodeResponse } from '../tests/fixtures.mjs';
import { projector } from '../js/lib/geo.js';
import { ORIGIN } from '../tests/fixtures.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const base = process.argv[2] || 'http://127.0.0.1:8123/';
const out = process.argv[3] || 'shots';
mkdirSync(out, { recursive: true });

const pr = projector(ORIGIN);
// standing in the fairway of hole 1, about 170 m from the green
const here = pr.ll([42, 190]);

const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: 412, height: 915 },
  deviceScaleFactor: 2,
  geolocation: { latitude: here.lat, longitude: here.lon, accuracy: 4 },
  permissions: ['geolocation'],
  colorScheme: process.env.DARK ? 'dark' : 'light',
});
const errors = [];
const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`));

await ctx.route('https://api.open-meteo.com/v1/forecast**', (r) => r.fulfill({ json: forecastResponse() }));
await ctx.route('https://api.open-meteo.com/v1/elevation**', (r) => {
  const u = new URL(r.request().url());
  const lats = u.searchParams.get('latitude').split(',').map(Number);
  const lons = u.searchParams.get('longitude').split(',').map(Number);
  r.fulfill({ json: elevationResponse(lats, lons) });
});
await ctx.route('https://geocoding-api.open-meteo.com/**', (r) => r.fulfill({ json: geocodeResponse() }));
await ctx.route('https://overpass-api.de/**', (r) => {
  const body = decodeURIComponent(r.request().postData() || '');
  r.fulfill({ json: body.includes('map_to_area') ? courseResponse() : courseListResponse() });
});

const shot = async (name) => {
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/${name}.png`, fullPage: process.env.FULL ? true : false });
  console.log('saved', name);
};

await page.goto(base + '#shot');
await page.waitForSelector('.big .num');
await shot('01-shot-sample');
// live weather
await page.click('.seg[aria-label="Where conditions come from"] button:has-text("Live")');
await page.waitForTimeout(800);
await page.fill('#dist', '152');
await page.press('#dist', 'Enter');
await page.click('.quick button:has-text("+15")');
await shot('02-shot-live');
await page.evaluate(() => window.scrollTo(0, 900));
await shot('03-shot-inputs');
await page.evaluate(() => window.scrollTo(0, 1900));
await shot('04-shot-conditions');

await page.goto(base + '#bag');
await page.waitForSelector('table');
await shot('05-bag');
await page.evaluate(() => window.scrollTo(0, 1100));
await shot('06-bag-clubs');

await page.goto(base + '#course');
await page.click('text=Courses near me');
await page.waitForSelector('text=Seaward Links');
await shot('07-course-list');
await page.click('button.item:has-text("Seaward Links")');
await page.waitForSelector('.holemap');
await page.waitForTimeout(1500);
await shot('08-course-hole1');
await page.evaluate(() => window.scrollTo(0, 560));
await shot('09-course-map');
// start a round and log a couple of strokes
await page.click('text=Start a round here');
await page.waitForTimeout(300);
await page.evaluate(() => window.scrollTo(0, 1300));
await shot('10-round-logger');
// log hole 1: drive, approach, two putts
await page.click('button:has-text("Hit it")');
await page.click('.lies button:has-text("Green")');
await page.fill('#log-d-1', '24');
await page.press('#log-d-1', 'Enter');
await page.click('button:has-text("Putt missed")');
await page.click('button:has-text("Holed it")');
await page.waitForSelector('text=Holed in 3');
await shot('10b-hole-logged');
await page.click('button:has-text("Next hole")');
await page.waitForSelector('h2:has-text("Hole 2")');
await page.click('.hole-bar button[aria-label="Hole 3"]');
await page.waitForTimeout(800);
await page.evaluate(() => window.scrollTo(0, 0));
await shot('11-course-hole3');

// finish the round from the course screen
await page.click('button:has-text("Finish round")');
await page.click('.sheet button:has-text("Finish")');
await page.waitForSelector('text=Seaward Links');
await shot('12-stats-one-round');
await page.goto(base + '#bag');
await page.waitForSelector('.fc');
await page.evaluate(() => document.querySelector('.fc').scrollIntoView());
await shot('12b-forecast');
await page.goto(base + '#stats');
await page.waitForSelector('h1');
const load = page.locator('text=Load sample rounds');
if (await load.count()) {
  await load.click();
  await page.waitForTimeout(600);
}
await shot('13-stats');
await page.evaluate(() => window.scrollTo(0, 800));
await shot('14-stats-priorities');

await page.goto(base + '#learn');
await page.waitForSelector('.effect');
await shot('15-learn');
await page.goto(base + '#prefs');
await page.waitForSelector('h1');
await shot('16-settings');

// portrait on a small phone: every number box must show its whole value
for (const width of [320, 360]) {
  await page.setViewportSize({ width, height: 760 });
  for (const hash of ['#shot', '#bag', '#course']) {
    await page.goto(base + hash);
    await page.waitForTimeout(500);
    const bad = await page.$$eval('.stepper input', (els) =>
      els.filter((i) => i.getBoundingClientRect().width < 48 || i.scrollWidth > i.clientWidth).map((i) => `${i.id} ${Math.round(i.getBoundingClientRect().width)}px`),
    );
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (bad.length) errors.push(`layout ${width}px ${hash}: number boxes too narrow: ${bad.join(', ')}`);
    if (over > 0) errors.push(`layout ${width}px ${hash}: page is ${over}px wider than the screen`);
  }
}

console.log(errors.length ? `ERRORS:\n${errors.join('\n')}` : 'no page errors');
await browser.close();
