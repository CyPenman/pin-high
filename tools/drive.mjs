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
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message} @ ${(e.stack || '').split('\n').slice(1, 3).join(' | ')}`));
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
// start a round tracking shots, with a partner, standing on the first tee
const tee1 = pr.ll([0, 3]);
await ctx.setGeolocation({ latitude: tee1.lat, longitude: tee1.lon, accuracy: 4 });
await page.click('text=Start a round here');
await page.waitForSelector('.sheet');
await page.click('.sheet button[role=radio]:has-text("Track shots")');
await page.click('.sheet button:has-text("Add a player")');
await page.fill('#pl-name-1', 'Sam');
await page.fill('#pl-index-1', '6.4');
await page.press('#pl-index-1', 'Tab');
await page.fill('#pl-index-0', '14.2');
await page.press('#pl-index-0', 'Tab');
await shot('09b-round-setup');
await page.click('.sheet button:has-text("Start round")');
await page.waitForSelector('.rd-nums');
await page.waitForTimeout(1500);
if (!(await page.locator('.rd-plays:has-text("Middle plays")').count())) errors.push('GPS plays-like should say it is to the middle of the green');
await shot('10-round-hole1');
// tee shot by GPS, walk to the ball, second shot by GPS, then two putts from 15 ft
await page.click('.rd-mark');
await ctx.setGeolocation({ latitude: here.lat, longitude: here.lon, accuracy: 4 });
await page.waitForTimeout(1500);
await page.click('.rd-mark');
const row = (label) => `.rd-row:has(.rd-lab:has-text("${label}"))`;
await page.click(`${row('Putts')} button:text-is("2")`);
await page.click(`${row('First putt')} button:text-is("15")`);
const myScore = await page.locator('.rd-pl').first().locator('.rd-nums button[aria-checked=true]').innerText();
if (myScore.trim() !== '4') errors.push(`tracked score should be 4 (2 shots + 2 putts), got ${myScore}`);
const fw = await page.locator(`${row('Tee shot')} button[aria-checked=true]`).innerText();
if (fw.trim() !== 'Fairway') errors.push(`tee shot result from GPS should be Fairway, got ${fw}`);
// nothing on the page moves while scoring: scroll down, tap things, check the scroll
await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
for (const sel of [
  `.rd-pl >> nth=1 >> .rd-nums button:text-is("5")`,
  `${row('Penalties')} .rd-tog`,
  `${row('Penalties')} button[aria-label="One more penalty"]`,
  `${row('Penalties')} button[aria-label="One fewer penalty"]`,
  `${row('Tee shot')} button[aria-label="Missed left"]`,
  `${row('Tee shot')} button:text-is("Fairway")`,
  `${row('Putts')} button:text-is("3")`,
  `${row('Putts')} button:text-is("2")`,
]) {
  const y0 = await page.evaluate(() => window.scrollY);
  await page.click(sel);
  await page.waitForTimeout(150);
  const y1 = await page.evaluate(() => window.scrollY);
  if (Math.abs(y1 - y0) > 1) errors.push(`page moved ${y0}→${y1} after tapping ${sel}`);
}
await page.click(`${row('Tee shot')} button:text-is("Fairway")`).catch(() => {});
await shot('10b-hole-tracked');
await page.click('.rd-line button:has-text("Card")');
await page.waitForSelector('.card-table');
await shot('10c-card');
await page.click('.sheet .icon-btn[aria-label="Close"]');
await page.waitForTimeout(300);
await page.click('.rd-foot button:has-text("Hole 2")');
await page.waitForSelector('.rd-hno:has-text("Hole 2")');
await page.click('.rd-pl >> nth=0 >> .rd-nums button:text-is("3")');
await page.click('.rd-chip[aria-label^="Hole 3"]');
await page.waitForSelector('.rd-hno:has-text("Hole 3")');
await shot('10d-round-hole3');
// your own yardage on a hole you're not standing on: direction from the hole map
await page.click('.rd-plays button:has-text("Yardage")');
await page.waitForSelector('#yd-dist');
if ((await page.evaluate(() => document.activeElement?.id)) !== 'yd-dist') errors.push('yardage: the number box should be ready to type into');
if (!(await page.locator('.yd-prompt').count())) errors.push('yardage: should start empty, asking for your number');
await page.fill('#yd-dist', '152');
await page.press('#yd-dist', 'Enter');
await page.waitForTimeout(400);
if (!(await page.locator('.sheet .hint:has-text("along the hole from the course map")').count())) errors.push('yardage: wind direction should come from the hole map');
const ydBig = (await page.locator('.yd-big').innerText()).replace(/\D+$/, '');
if (!/^\d+/.test(ydBig) || ydBig.startsWith('152') === false && Math.abs(parseInt(ydBig, 10) - 152) > 60) errors.push(`yardage: odd plays-like ${ydBig}`);
await shot('10e-yardage-sheet');
await page.click('.sheet button:has-text("Done")');
await page.waitForSelector('.rd-plays:has-text("Your 152 plays")');
await shot('10f-yardage-band');
// over to the map for this hole, then back by the round button
await page.click('.rd-foot button:has-text("Map")');
await page.waitForSelector('.holemap');
await page.waitForTimeout(800);
await shot('11-course-hole3');
if (!(await page.locator('#round-pill').count())) errors.push('no round button on the map screen');
// zoom to the green and back, and wheel-zoom
await page.click('button[aria-label="Zoom to the green"]');
await page.evaluate(() => document.querySelector('.mapbox').scrollIntoView());
await shot('11b-green-view');
await page.click('button[aria-label="Show the whole hole"]');
const box = await page.locator('.holemap').boundingBox();
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 3);
await page.mouse.wheel(0, -400);
await page.waitForTimeout(200);
await page.click('#round-pill');
await page.waitForSelector('.rd-hno:has-text("Hole 3")');
// finish the round
await page.click('.rd-line button[aria-label="Round options"]');
await page.click('.sheet button:has-text("Finish round")');
await page.waitForSelector('.sheet button:has-text("Save round")');
await shot('11c-finish');
await page.click('.sheet button:has-text("Save round")');
await page.waitForSelector('text=Seaward Links');
await shot('12-stats-one-round');
// a course that isn't on the map: add it, map hole 1 by standing on the tee and the green
await page.goto(base + '#course');
await page.click('button:has-text("Change course")');
await page.click('button:has-text("Add a course")');
await page.fill('#own-name', 'Home Golf Club');
await page.click('.sheet button:has-text("Add and start mapping")');
await page.waitForSelector('text=Map hole 1');
await shot('12c-own-course');
const teeAt = pr.ll([300, -200]);
const greenAt = pr.ll([330, 120]);
await ctx.setGeolocation({ latitude: teeAt.lat, longitude: teeAt.lon, accuracy: 4 });
await page.waitForTimeout(1500);
await page.click('button:has-text("Tee is here")');
await ctx.setGeolocation({ latitude: greenAt.lat, longitude: greenAt.lon, accuracy: 4 });
await page.waitForTimeout(1500);
await page.click('button:has-text("Green is here")');
await page.waitForSelector('button[aria-label="Zoom to the green"]');
await page.evaluate(() => window.scrollTo(0, 0));
await shot('12d-own-hole-mapped');
// a scorecard-only round with a partner
await page.click('text=Start a round here');
await page.waitForSelector('.sheet');
await page.click('.sheet button[role=radio]:has-text("Scorecard")');
await page.click('.sheet button:has-text("Add a player")');
await page.fill('#pl-index-0', '14.2');
await page.press('#pl-index-0', 'Tab');
await page.fill('#pl-index-1', '22');
await page.press('#pl-index-1', 'Tab');
await page.click('.sheet button:has-text("Start round")');
await page.waitForSelector('.rd-nums');
await page.click('.rd-pl >> nth=0 >> .rd-nums button:text-is("5")');
await page.click('.rd-pl >> nth=1 >> .rd-nums button:text-is("6")');
await page.click(`${row('Putts')} button:text-is("2")`);
await page.click(`${row('Tee shot')} button[aria-label="Missed right"]`);
await shot('12e-score-entry');
await page.click('.rd-pl >> nth=1 >> .rd-nums button[aria-label="Other score"]');
await page.click('.sheet button:has-text("Picked up")');
await page.click('.rd-foot button:has-text("Hole 2")');
await page.waitForSelector('.rd-hno:has-text("Hole 2")');
// an unmapped hole: enter a yardage and set the wind on the dial
await page.click('.rd-plays button:has-text("Yardage")');
await page.waitForSelector('#yd-dist');
await page.fill('#yd-dist', '140');
await page.press('#yd-dist', 'Enter');
if (!(await page.locator('.sheet .hint:has-text("Which way is it blowing")').count())) errors.push('yardage on an unmapped hole should ask for the wind direction');
const into = parseInt(await page.locator('.yd-big').innerText(), 10);
await page.focus('.sheet .dial');
for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowRight'); // wind from behind (6 o'clock)
await page.waitForTimeout(300);
const behind = parseInt(await page.locator('.yd-big').innerText(), 10);
if (!(behind < into)) errors.push(`yardage: downwind (${behind}) should play shorter than into the wind (${into})`);
await shot('12e2-yardage-dial');
await page.click('.sheet button:has-text("Done")');
await page.waitForSelector('.rd-plays:has-text("Your 140 plays")');
await page.click('.rd-line button[aria-label="Round options"]');
await page.click('.sheet button:has-text("Finish round")');
await page.click('.sheet button:has-text("Save round")');
await page.waitForSelector('text=Home Golf Club');
// a course mapped as hole lines only (no greens): estimated greens, then the player fixes one
await ctx.setGeolocation({ latitude: here.lat, longitude: here.lon, accuracy: 4 });
await page.evaluate(async () => {
  const osm = await import('./js/lib/osm.js');
  const demo = await import('./js/lib/demo.js');
  const j = demo.demoCourseResponse();
  j.elements = j.elements.filter((e) => e.tags?.golf !== 'green');
  const c = osm.parseCourse(j, { id: 'way/4242', name: 'Lines Only (demo)', center: demo.DEMO_ORIGIN });
  const all = JSON.parse(localStorage.getItem('pinhigh.courses') || '{}');
  all[c.id] = osm.pack(c);
  localStorage.setItem('pinhigh.courses', JSON.stringify(all));
  localStorage.setItem('pinhigh.courseView', JSON.stringify({ courseId: c.id, hole: 1 }));
});
await page.goto(base + '#stats');
await page.goto(base + '#course');
await page.waitForSelector('.holemap');
await page.waitForTimeout(1500);
if (!(await page.locator('.dist3 .k:text-is("Front (est.)")').count())) errors.push('lines-only course: front yardage not marked as an estimate');
const frontEst = await page.locator('.dist3 > div >> nth=0 >> .v').innerText();
if (!/^\d+$/.test(frontEst.trim())) errors.push(`lines-only course: no front yardage (${frontEst})`);
await shot('12f-estimated-green');
await page.evaluate(() => document.querySelector('.mapbox').scrollIntoView());
await shot('12g-estimated-green-map');
const nGreens = () => page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('pinhigh.courses'))).find((c) => c.id === 'way/4242').greens.length);
const before = await nGreens();
// stand on the real green, 10 m short and right of where the line ends, and fix it
await page.evaluate(async () => {
  const geo = await import('./js/lib/geo.js');
  const demo = await import('./js/lib/demo.js');
  window.__realGreen = geo.projector(demo.DEMO_ORIGIN).ll([68, 352]);
});
const rg = await page.evaluate(() => window.__realGreen);
await ctx.setGeolocation({ latitude: rg.lat, longitude: rg.lon, accuracy: 4 });
await page.waitForTimeout(1500);
await page.click('summary:has-text("green estimated")');
await page.click('button:has-text("Green is here")');
await page.waitForTimeout(400);
if ((await nGreens()) !== before) errors.push(`Green is here should move the estimated green, not add one (${before} → ${await nGreens()})`);
if (await page.locator('summary:has-text("green estimated")').count()) errors.push('hole 1 still says its green is estimated after Green is here');
await ctx.setGeolocation({ latitude: here.lat, longitude: here.lon, accuracy: 4 });
await page.waitForTimeout(1200);
await page.evaluate(() => window.scrollTo(0, 0));
await shot('12h-green-fixed');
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
