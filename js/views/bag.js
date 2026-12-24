// Bag: your clubs and stock carries, and how far each one carries in today's air.
import { h, stepper, segmented, clear, debounce, ask } from '../lib/ui.js';
import * as store from '../lib/store.js';
import * as cond from '../lib/conditions.js';
import { makeUnits, compassPoint } from '../lib/units.js';
import { CLUB_TYPES, CLUB_BY_ID, REF_PRESETS, refAirFrom } from '../lib/clubs.js';
import { todayCard } from '../lib/playslike.js';
import { MPH } from '../lib/flight.js';
import { cachedWeather, playWindows, describeCode } from '../lib/weather.js';
import { smartDistances } from '../lib/distances.js';
import { normRound } from '../lib/score.js';

export function render(root) {
  const U = makeUnits(store.settings().units);
  const todayBox = h('div');
  const fcBox = h('div');
  const smartBox = h('div');
  const clubsBox = h('div', { class: 'stack' });
  const refBox = h('div', { class: 'card stack' });

  root.append(
    h(
      'section',
      { class: 'hero' },
      h(
        'div',
        { class: 'wrap stack', style: { paddingTop: '10px' } },
        h('h1', 'Your bag'),
        h('p', { class: 'sub' }, 'Put in how far each club carries (in the air, not including roll) on a normal swing. Pin High works out each club’s launch and spin from that, then flies it in any weather.'),
      ),
    ),
    h(
      'div',
      { class: 'wrap section stack' },
      todayBox,
      smartBox,
      fcBox,
      h('div', { class: 'grid2' }, h('div', { class: 'card stack' }, h('h3', 'Clubs and stock carries'), clubsBox), h('div', { class: 'stack' }, refBox, h('a', { class: 'btn block', href: '#prefs' }, 'Settings, units and backup'))),
    ),
  );

  const redrawToday = debounce(drawToday, 120);

  function drawToday() {
    const clubs = store.fitted();
    const c = cond.current();
    const ref = refAirFrom(store.settings().ref);
    const scale = store.settings().exposure;
    const windMs = c.windMs * scale >= 0.9 ? c.windMs : 10 * MPH / scale;
    const card = todayCard(clubs, { ...c, windMs }, ref.rho, { windScale: scale });
    const pct = card.densityChange * 100;
    const calmChange = card.rows.length ? (card.rows.reduce((a, r) => a + r.calm / r.stock, 0) / card.rows.length - 1) * 100 : 0;
    const wl = `${Math.round(U.w(windMs * scale))} ${U.wl}`;
    clear(todayBox).append(
      h(
        'div',
        { class: 'card' },
        h('h3', 'Today’s carries'),
        h(
          'p',
          { class: 'small mute', style: { marginBottom: '8px' } },
          `${c.label}: ${Math.round(U.t(c.tempC))}${U.tl}, ${Math.round(c.pressureHpa)} hPa, ${Math.round(c.rhPct)}% humidity. The air is ${Math.abs(pct).toFixed(1)}% ${pct >= 0 ? 'thicker' : 'thinner'} than in your reference conditions, so in still air the ball carries about ${Math.abs(calmChange).toFixed(1)}% ${calmChange <= 0 ? 'less' : 'further'}.`,
        ),
        h(
          'div',
          { class: 'scroll' },
          h(
            'table',
            null,
            h('thead', null, h('tr', null, h('th', 'Club'), h('th', 'Stock'), h('th', 'Still air'), h('th', `${wl} into`), h('th', `${wl} behind`), h('th', 'Drift'))),
            h(
              'tbody',
              null,
              card.rows.map((r) =>
                h(
                  'tr',
                  null,
                  h('td', { class: 'name' }, r.club.name),
                  h('td', Math.round(U.d(r.stock))),
                  h('td', Math.round(U.d(r.calm))),
                  h('td', Math.round(U.d(r.into))),
                  h('td', Math.round(U.d(r.help))),
                  h('td', Math.round(U.d(Math.abs(r.drift)))),
                ),
              ),
            ),
          ),
        ),
        h('p', { class: 'hint' }, `Drift is how far a ${wl} crosswind moves the ball sideways by the time it lands.${c.windMs * scale < 0.9 ? ' It is calm now, so the wind columns show 10 ' + U.wl + ' as an example.' : ` Wind now from ${compassPoint(c.windFromDeg)}.`}`),
      ),
    );
  }

  function drawClubs() {
    const bag = store.bag();
    const sample = store.bagIsSample();
    const sorted = bag.slice().sort((a, b) => CLUB_TYPES.findIndex((t) => t.id === a.typeId) - CLUB_TYPES.findIndex((t) => t.id === b.typeId));
    clear(clubsBox);
    if (sample) clubsBox.append(h('div', { class: 'banner' }, h('span', 'Sample numbers for a mid-handicap golfer. Change them to your own.')));
    for (const entry of sorted) {
      const t = CLUB_BY_ID[entry.typeId];
      clubsBox.append(
        h(
          'div',
          { class: 'clubrow' },
          h('span', { class: 'code', title: t.name, 'aria-hidden': 'true' }, t.short),
          h(
            'div',
            null,
            stepper({
              id: `carry-${t.id}`,
              value: Math.round(U.d(entry.carryM)),
              min: 20,
              max: 360,
              step: 1,
              label: `${t.name} carry`,
              unit: U.dl,
              onchange: (v) => {
                const b = store.bag().map((e) => (e.typeId === entry.typeId ? { ...e, carryM: U.dM(v) } : e));
                store.saveBag(b);
                redrawToday();
              },
            }),
          ),
          h(
            'button',
            {
              class: 'icon-btn',
              'aria-label': `Remove ${t.name}`,
              onclick: async () => {
                if (!(await ask('Remove club', `Take the ${t.name} out of your bag?`, 'Remove'))) return;
                store.saveBag(store.bag().filter((e) => e.typeId !== entry.typeId));
                drawClubs();
                drawToday();
              },
            },
            '✕',
          ),
        ),
      );
      clubsBox.lastChild.querySelector('.stepper').classList.add('sm');
    }
    const missing = CLUB_TYPES.filter((t) => !bag.some((e) => e.typeId === t.id));
    if (missing.length) {
      const sel = h('select', { id: 'addclub', 'aria-label': 'Add a club' }, h('option', { value: '' }, 'Add a club…'), missing.map((t) => h('option', { value: t.id }, `${t.name} (${t.loft}°)`)));
      sel.addEventListener('change', () => {
        const id = sel.value;
        if (!id) return;
        const t = CLUB_BY_ID[id];
        // a first guess from the anchors: scale the slow player's carry by loft position
        const guess = guessCarry(t, store.bag());
        store.saveBag([...store.bag(), { typeId: id, carryM: guess }]);
        drawClubs();
        drawToday();
      });
      clubsBox.append(sel);
    }
    if (bag.length > 14) clubsBox.append(h('p', { class: 'hint' }, `That’s ${bag.length} clubs: the rules allow 14 in competition.`));
    clubsBox.append(h('p', { class: 'hint' }, 'Tip: if you know your numbers from a launch monitor, use the carry. If you only know where shots finish, knock 5–10% off your driver and woods for roll.'));
  }

  function drawRef() {
    const S = store.settings();
    const ref = S.ref;
    clear(refBox).append(
      h('h3', 'Where your numbers come from'),
      h('p', { class: 'small mute' }, 'Your stock carries hold in these conditions. Plays-like numbers are worked out against them.'),
      segmented(
        'ref',
        Object.entries(REF_PRESETS).map(([k, v]) => [k, v.label.replace(' at sea level', '')]),
        ref.preset in REF_PRESETS ? ref.preset : null,
        (k) => {
          store.saveSettings({ ref: { preset: k, ...REF_PRESETS[k] } });
          drawRef();
          drawToday();
        },
        { small: true, label: 'Reference conditions' },
      ),
      h(
        'div',
        { class: 'grid2' },
        h(
          'label',
          null,
          h('span', { class: 'field-label' }, 'Temperature'),
          stepper({
            id: 'ref-temp',
            value: Math.round(U.t(ref.tempC)),
            min: -5,
            max: 110,
            step: 1,
            label: 'reference temperature',
            unit: U.tl,
            onchange: (v) => {
              store.saveSettings({ ref: { ...store.settings().ref, preset: 'custom', tempC: U.tC(v) } });
              redrawToday();
            },
          }),
        ),
        h(
          'label',
          null,
          h('span', { class: 'field-label' }, 'Altitude'),
          stepper({
            id: 'ref-alt',
            value: Math.round(U.e(ref.altitudeM)),
            min: 0,
            max: U.el === 'ft' ? 10000 : 3000,
            step: U.el === 'ft' ? 50 : 10,
            label: 'reference altitude',
            unit: U.el,
            onchange: (v) => {
              store.saveSettings({ ref: { ...store.settings().ref, preset: 'custom', altitudeM: U.eM(v) } });
              redrawToday();
            },
          }),
        ),
      ),
    );
    refBox.querySelectorAll('.stepper').forEach((el) => el.classList.add('sm'));
  }

  function drawForecast() {
    const w = cachedWeather();
    const pw = playWindows(w);
    clear(fcBox);
    if (!pw.hours.length) {
      fcBox.append(h('div', { class: 'card' }, h('h3', 'Best time to play'), h('p', { class: 'small mute' }, 'Switch the conditions to Live on the Shot screen to see the next two days here.')));
      return;
    }
    const day = (t) => new Date(t).toLocaleDateString('en-GB', { weekday: 'short' });
    const hm = (t) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    const b = pw.best;
    fcBox.append(
      h(
        'div',
        { class: 'card stack' },
        h('h3', 'Best time to play'),
        b ? h('p', null, h('b', `${day(b.start)} ${hm(b.start)}–${hm(b.end)}`), ` is the pick of the next two days: wind up to ${Math.round(U.w(b.windMs))} ${U.wl}, ${Math.round(b.pop)}% chance of rain, about ${Math.round(U.t(b.tempC))}${U.tl}.`) : null,
        h(
          'div',
          { class: 'fc' },
          pw.hours.map((x) =>
            h(
              'div',
              { class: `fc-h ${b && x.t >= b.start && x.t < b.end ? 'best' : ''}`, title: describeCode(x.code) },
              h('span', { class: 'small mute' }, new Date(x.t).getHours() === 7 || x === pw.hours[0] ? `${day(x.t)} ${new Date(x.t).getHours()}h` : `${new Date(x.t).getHours()}h`),
              h('b', { class: 'num' }, `${Math.round(U.w(x.windMs))}`),
              h('span', { class: 'arrow', style: { transform: `rotate(${x.windFromDeg + 180}deg)` }, 'aria-hidden': 'true' }, '↑'),
              h('span', { class: 'small' }, `${Math.round(U.t(x.tempC))}°`),
              h('span', { class: `small ${(x.pop ?? 0) >= 50 ? 'wet' : 'mute'}` }, `${x.pop ?? 0}%`),
            ),
          ),
        ),
        h('p', { class: 'hint' }, `Daylight hours: wind in ${U.wl} with the arrow showing where it blows to, temperature, and chance of rain. Forecast from Open-Meteo.`),
      ),
    );
  }

  function drawSmart() {
    const S = store.settings();
    const rows = smartDistances(store.rounds().map(normRound), store.fitted(), refAirFrom(S.ref), S.firmness);
    clear(smartBox);
    if (!rows.length) {
      smartBox.append(
        h(
          'div',
          { class: 'card stack' },
          h('h3', 'Smart distances'),
          h('p', { class: 'small' }, 'Play a round with “Track shots” on and tap “Hitting from here” by your ball before each shot (check the club it guessed). GPS measures how far each shot went; Pin High takes out the wind, the temperature and the roll, and tells you what your clubs really carry.'),
        ),
      );
      return;
    }
    smartBox.append(
      h(
        'div',
        { class: 'card stack' },
        h('h3', 'Smart distances'),
        h('p', { class: 'small mute' }, `From your GPS-measured shots. “Still air” takes out the wind and weather on the day; carry also takes off roll for ${S.firmness} ground (Settings). Shots well short or long of normal are left out as mishits.`),
        h(
          'div',
          { class: 'scroll' },
          h(
            'table',
            null,
            h('thead', null, h('tr', null, h('th', 'Club'), h('th', 'Shots'), h('th', 'GPS'), h('th', 'Still air'), h('th', 'Carry'), h('th', 'Stock'), h('th', ''))),
            h(
              'tbody',
              null,
              rows.map((r) =>
                h(
                  'tr',
                  { class: r.suggest ? 'hl' : '' },
                  h('td', { class: 'name' }, r.club.name),
                  h('td', `${r.shots}${r.dropped ? `+${r.dropped}` : ''}`),
                  h('td', r.total == null ? '–' : Math.round(U.d(r.total))),
                  h('td', r.still == null ? '–' : Math.round(U.d(r.still))),
                  h('td', r.carry == null ? '–' : Math.round(U.d(r.carry))),
                  h('td', Math.round(U.d(r.club.stockCarry))),
                  h(
                    'td',
                    r.suggest
                      ? h(
                          'button',
                          {
                            class: 'btn small',
                            onclick: () => {
                              store.saveBag(store.bag().map((e) => (e.typeId === r.club.typeId ? { ...e, carryM: r.suggest } : e)));
                              drawClubs();
                              drawToday();
                              drawSmart();
                            },
                          },
                          `Use ${Math.round(U.d(r.suggest))}`,
                        )
                      : '',
                  ),
                ),
              ),
            ),
          ),
        ),
        h('p', { class: 'hint' }, 'Medians, so one great or awful strike doesn’t move them. A suggestion appears after three good shots with a club when they differ from your stock number.'),
      ),
    );
  }

  drawToday();
  drawSmart();
  drawForecast();
  drawClubs();
  drawRef();
  const off = store.on('weather', () => (drawToday(), drawForecast()));
  return () => off();
}

/** First guess for a new club's carry, between the clubs either side of it in the bag. */
function guessCarry(type, bag) {
  const order = CLUB_TYPES.map((t) => t.id);
  const idx = order.indexOf(type.id);
  const have = bag.map((e) => ({ ...e, i: order.indexOf(e.typeId) })).sort((a, b) => a.i - b.i);
  const before = have.filter((e) => e.i < idx).pop();
  const after = have.find((e) => e.i > idx);
  if (before && after) return (before.carryM + after.carryM) / 2;
  if (before) return before.carryM * 0.92;
  if (after) return after.carryM * 1.08;
  return 120;
}
