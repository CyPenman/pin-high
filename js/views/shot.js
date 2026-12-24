// Shot: the plays-like calculator. Distance, slope and wind in; the real yardage, the club and
// the aim out, with the flight drawn.
import { h, stepper, toast, clear, fill } from '../lib/ui.js';
import * as store from '../lib/store.js';
import * as cond from '../lib/conditions.js';
import { makeUnits, compassPoint } from '../lib/units.js';
import { playsLike, windWords } from '../lib/playslike.js';
import { YD } from '../lib/flight.js';
import { startCompass } from '../lib/sensors.js';
import { flightPicture, windDial, effectChip, landsText, aimText, optionsList, conditionsCard, refEnv, clockText } from './parts.js';

const DEFAULT_SHOT = { distanceM: 150 * YD, elevM: 0, windRelDeg: 0, bearingDeg: null, bearingLocked: false };

export function render(root) {
  const S = store.settings();
  const U = makeUnits(S.units);
  let shot = { ...DEFAULT_SHOT, ...store.get('shot', {}) };
  const saveShot = () => store.set('shot', shot);

  // ---- result band ----
  const bigNum = h('span', { class: 'num' }, '—');
  const clubEl = h('div', { class: 'club' }, '');
  const carryEl = h('div', { class: 'sub' });
  const landsEl = h('div', { class: 'sub' });
  const aimEl = h('div', { class: 'sub' });
  const gustEl = h('div', { class: 'sub' });
  const chips = h('div', { class: 'chips', style: { marginTop: '12px' } });
  const pic = flightPicture(U);
  const hero = h(
    'section',
    { class: 'hero', 'aria-live': 'polite' },
    h(
      'div',
      { class: 'wrap' },
      h(
        'div',
        { class: 'hero-grid' },
        h('div', null, h('div', { class: 'label' }, 'Plays like'), h('div', { class: 'big' }, bigNum, h('small', U.dl))),
        h('div', { class: 'hero-side' }, clubEl, carryEl, landsEl, aimEl, gustEl),
      ),
      chips,
      pic,
    ),
  );

  // ---- inputs ----
  const distStep = stepper({
    id: 'dist',
    value: Math.round(U.d(shot.distanceM)),
    min: 10,
    max: 400,
    step: 1,
    label: 'distance to target',
    unit: U.dl,
    onchange: (v) => {
      shot.distanceM = U.dM(v);
      changed();
    },
  });
  const quickDist = h(
    'div',
    { class: 'quick' },
    [100, 125, 150, 175, 200].map((v) => h('button', { type: 'button', onclick: () => distStep.set(v) }, String(v))),
  );
  const elevStep = stepper({
    id: 'elev',
    value: Math.round(U.e(shot.elevM)),
    min: U.el === 'ft' ? -200 : -60,
    max: U.el === 'ft' ? 200 : 60,
    step: 1,
    label: 'height of target above you',
    unit: U.el,
    onchange: (v) => {
      shot.elevM = U.eM(v);
      changed();
    },
  });
  const elevWords = h('p', { class: 'hint' });
  const quickElev = h(
    'div',
    { class: 'quick' },
    (U.el === 'ft' ? [-30, -15, 0, 15, 30] : [-10, -5, 0, 5, 10]).map((v) => h('button', { type: 'button', onclick: () => elevStep.set(v) }, v > 0 ? `+${v}` : v === 0 ? 'Level' : `−${-v}`)),
  );

  // wind dial
  const dialRead = h('div', { class: 'wind-read' });
  const dial = windDial({
    rel: shot.windRelDeg,
    bearing: null,
    onchange: (rel) => {
      shot.windRelDeg = rel;
      shot.bearingLocked = false;
      changed();
    },
  });
  const compassBtn = h('button', { class: 'btn small', type: 'button' }, 'Aim with phone');
  let stopCompass = null;
  let heading = null;
  compassBtn.addEventListener('click', async () => {
    if (stopCompass) {
      // lock
      if (heading != null) {
        shot.bearingDeg = heading;
        shot.bearingLocked = true;
        toast(`Target direction set: ${Math.round(heading)}° ${compassPoint(heading)}`);
      }
      stopCompass();
      stopCompass = null;
      compassBtn.textContent = 'Aim with phone';
      changed();
      return;
    }
    stopCompass = await startCompass(
      (hd) => {
        heading = hd;
        compassBtn.textContent = `Lock ${Math.round(hd)}° ${compassPoint(hd)}`;
      },
      (msg) => {
        toast(msg, 3500);
        if (stopCompass) stopCompass();
        stopCompass = null;
        compassBtn.textContent = 'Aim with phone';
      },
    );
    compassBtn.textContent = 'Point at the target…';
  });

  const windCard = h(
    'div',
    { class: 'card' },
    h('h3', 'Wind on this shot'),
    h('div', { class: 'dial-wrap' }, dial, h('div', { class: 'stack' }, dialRead, h('div', { class: 'row' }, compassBtn))),
    h('p', { class: 'hint' }, 'Drag the arrow to where the wind is coming from, with the flag as your target. Or point the top of the phone at the target and lock it: the live wind direction then sets itself.'),
  );

  const condCard = conditionsCard(U, () => changed());
  const optsBox = h('div');
  const banner = store.bagIsSample()
    ? h('div', { class: 'banner' }, h('span', 'These yardages use a sample bag. Put in your own carries and every number becomes yours.'), h('a', { class: 'btn small pri', href: '#bag' }, 'My bag'))
    : null;

  root.append(
    hero,
    h(
      'div',
      { class: 'wrap section stack' },
      banner,
      h(
        'div',
        { class: 'grid2' },
        h(
          'div',
          { class: 'stack' },
          h('div', { class: 'card' }, h('label', { class: 'field-label', htmlFor: 'dist' }, 'Distance to the target'), distStep, quickDist),
          h('div', { class: 'card' }, h('label', { class: 'field-label', htmlFor: 'elev' }, 'Target height above you (uphill +, downhill −)'), elevStep, quickElev, elevWords),
          windCard,
        ),
        h('div', { class: 'stack' }, h('div', { class: 'card' }, h('h3', 'Club options'), optsBox), condCard),
      ),
    ),
  );

  let raf = 0;
  function changed() {
    saveShot();
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(compute);
  }

  function compute() {
    const clubs = store.fitted();
    const c = cond.current();
    const windFrom = c.windFromDeg ?? 0;
    let rel = shot.windRelDeg;
    if (shot.bearingLocked && shot.bearingDeg != null) rel = (((windFrom - shot.bearingDeg) % 360) + 360) % 360;
    const bearing = (((windFrom - rel) % 360) + 360) % 360;
    const res = playsLike(clubs, c, { distanceM: shot.distanceM, elevM: shot.elevM, bearingDeg: bearing }, { windScale: store.settings().exposure });

    bigNum.textContent = String(Math.round(U.d(res.playsLike)));
    if (res.outOfReach) {
      clubEl.textContent = 'Out of reach';
      fill(carryEl, `${res.best.club.name} carries `, h('b', `${Math.round(U.d(res.best.carry))}`), ' today');
      landsEl.textContent = 'Lay up, or take two';
    } else if (res.best) {
      clubEl.textContent = res.best.club.name;
      fill(carryEl, 'Carries ', h('b', `${Math.round(U.d(res.best.carry))}`), ' today');
      landsEl.textContent = landsText(res.best.diff, U).replace(/^./, (c) => c.toUpperCase());
    } else {
      clubEl.textContent = 'No clubs';
      carryEl.textContent = '';
      landsEl.textContent = '';
    }
    fill(aimEl, h('b', aimText(res.aim, U)));
    gustEl.textContent = res.gust ? `In the gusts it plays ${Math.round(U.d(res.gust.playsLike))}` : '';
    fill(chips, effectChip('Wind', res.effect.wind, U), effectChip('Slope', res.effect.slope, U), effectChip('Air', res.effect.air, U));

    const ws = res.wind.speedMs;
    dial.set(rel, shot.bearingLocked || c.source !== 'manual' ? bearing : null);
    fill(
      dialRead,
      h('b', ws < 0.9 ? 'Calm' : `${Math.round(U.w(ws))} ${U.wl}`),
      h('span', { class: 'mute' }, ws < 0.9 ? 'No wind to allow for' : `${windWords(ws, windFrom, bearing)} · from ${clockText(rel)}`),
      ws >= 0.9 ? h('div', { class: 'small mute' }, `${Math.round(U.w(Math.abs(res.wind.along)))} ${res.wind.along < 0 ? 'into' : 'behind'}, ${Math.round(U.w(Math.abs(res.wind.across)))} across`) : null,
      shot.bearingLocked && shot.bearingDeg != null ? h('div', { class: 'small mute' }, `Aimed ${Math.round(shot.bearingDeg)}° ${compassPoint(shot.bearingDeg)}`) : null,
    );
    const ev = Math.round(U.e(shot.elevM));
    elevWords.textContent = ev === 0 ? 'Level with you.' : `${Math.abs(ev)} ${U.el} ${ev > 0 ? 'uphill' : 'downhill'}: the ball lands ${ev > 0 ? 'earlier' : 'later'} on its way down.`;
    clear(optsBox).append(optionsList(res, U));
    if (res.best) {
      pic.update({
        club: res.best.club,
        env: { ...res.air, wind: { x: res.wind.x, y: res.wind.y } },
        targetZ: shot.elevM,
        target: shot.distanceM,
        refEnv: refEnv(),
      });
    }
  }

  compute();
  const off = [store.on('weather', () => (condCard.refresh(), compute()))];
  return () => {
    off.forEach((f) => f());
    if (stopCompass) stopCompass();
    pic.stop();
  };
}
