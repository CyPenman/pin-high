// Round: score each hole in a few taps for you and up to three partners, with GPS yardages
// and, when tracking shots, one tap per shot. Scoring changes only the parts that show it,
// so the page never jumps while you tap.
import { h, clear, sheet, ask, toast, stepper } from '../lib/ui.js';
import * as store from '../lib/store.js';
import * as rounds from '../lib/rounds.js';
import * as cond from '../lib/conditions.js';
import { makeUnits, compassPoint } from '../lib/units.js';
import { unpack, holeTarget } from '../lib/osm.js';
import { distance, bearing, greenDepths, alongFromEnd } from '../lib/geo.js';
import { watchPosition, startCompass } from '../lib/sensors.js';
import { playsLike, windWords } from '../lib/playslike.js';
import { elevationOf, cachedElevation } from '../lib/elev.js';
import { airState } from '../lib/air.js';
import { YD } from '../lib/flight.js';
import { holeSG } from '../lib/sg.js';
import { CLUB_TYPES } from '../lib/clubs.js';
import { playerPH, received, cardTotals, playerStrokes, trackedStrokes, sgShots, myHole, ME } from '../lib/score.js';
import { stableford } from '../lib/whs.js';
import { lieAt, fairwayResult, guessClub, upgradeRound } from '../lib/track.js';
import { cardSheet, editHole, setupRound } from './scorecard.js';
import { signed, windDial, effectChip, landsText, aimText, clockText } from './parts.js';
import { shapeOf } from './shapes.js';

const SHOT_LIES = [
  ['tee', 'Tee'],
  ['fairway', 'Fairway'],
  ['rough', 'Rough'],
  ['sand', 'Bunker'],
  ['recovery', 'Trouble'],
];
const LIE_NAME = Object.fromEntries(SHOT_LIES);
const CLUB_SHORT = Object.fromEntries(CLUB_TYPES.map((t) => [t.id, t.short]));
const FIRST_PUTT_FT = [3, 6, 10, 15, 25, 40];

const rel = (st, par) => (!st ? '' : st < par ? 'under' : st === par ? 'level' : st - par === 1 ? 'over' : 'over2');
const toParText = (v) => (v === 0 ? 'E' : v > 0 ? `+${v}` : `−${-v}`);

export function render(root) {
  let r0 = rounds.active();
  if (!r0) return empty(root);
  if ((r0.v || 1) < 3) {
    r0 = upgradeRound(r0);
    rounds.saveActive(r0);
  }
  const U = makeUnits(store.settings().units);
  const savedCourse = r0.courseId ? store.courses()[r0.courseId] : null;
  const course = savedCourse ? unpack(savedCourse) : null;
  const pins = course ? store.get(`pins.${course.id}`, {}) : {};
  const tracking = r0.mode === 'shots';
  let n = r0.current ?? r0.holes[0].number;
  let player = null;

  const R = () => rounds.active();
  const holeOf = (r) => rounds.hole(r, n);
  const idx = () => R().holes.findIndex((x) => x.number === n);

  // ---- course geometry for GPS ----
  const courseHole = (num = n) => (course ? course.holes.find((x) => x.number === num) : null);
  const ready = (ch) => !!(ch && ch.path && ch.path.length >= 2);
  const target = (ch) => {
    const t = holeTarget(course, ch);
    const pin = pins[ch.number] || null;
    return { ...t, aim: pin || t.point };
  };
  /** GPS fix usable on this hole, with the yardages from it. */
  function gpsOnHole() {
    const ch = courseHole();
    if (!player || !ready(ch)) return null;
    const t = target(ch);
    if (distance(player, t.point) > (ch.lengthM || 400) + 80) return null;
    const d = t.green ? greenDepths(player, t.green.poly) : null;
    const typical = !!(t.green?.est || t.green?.mine); // front and back from a typical-sized green
    return { ch, t, typical, front: d?.front ?? null, mid: pins[ch.number] ? distance(player, t.aim) : d ? d.middle : distance(player, t.point), back: d?.back ?? null };
  }

  // ---- regions ----
  const strip = h('div', { class: 'rd-strip', role: 'tablist', 'aria-label': 'Holes' });
  const band = h('div', { class: 'wrap rd-band-in' });
  const players = h('div', { class: 'rd-players' });
  const mine = h('div', { class: 'rd-sec' });
  const shots = h('div', { class: 'rd-sec' });
  const body = h('div', { class: 'wrap rd-body' }, players, mine, tracking ? shots : null);
  const foot = h('div', { class: 'wrap' });
  const titleEl = h('div', { class: 't' });

  root.append(
    h(
      'div',
      { class: 'rd-top' },
      h(
        'div',
        { class: 'wrap rd-line' },
        titleEl,
        h('button', { class: 'rd-btn', type: 'button', onclick: () => cardSheet(R()) }, 'Card'),
        h('button', { class: 'rd-btn', type: 'button', 'aria-label': 'Round options', onclick: () => menu() }, '⋯'),
      ),
      strip,
      h('div', { class: 'rd-band' }, band),
    ),
    body,
    h('div', { class: 'rd-foot' }, foot),
  );
  document.body.classList.add('round-mode');

  // ---------------------------------------------------------------- painting
  function paintTitle() {
    const r = R();
    clear(titleEl).append(h('b', r.courseName), r.tee?.name ? ` · ${r.tee.name}` : '', ` · ${r.format === 'stableford' ? 'Stableford' : 'Stroke play'}`);
  }

  function paintStrip() {
    const r = R();
    const sl = strip.scrollLeft;
    clear(strip);
    const sumMine = (hs) => hs.reduce((a, x) => a + (playerStrokes(r, x, ME) || 0), 0);
    const anyMine = (hs) => hs.some((x) => playerStrokes(r, x, ME) != null);
    r.holes.forEach((x, i) => {
      const st = playerStrokes(r, x, ME);
      strip.append(
        h(
          'button',
          {
            type: 'button',
            role: 'tab',
            class: 'rd-chip',
            'aria-current': String(x.number === n),
            'aria-label': `Hole ${x.number}${st != null ? `, ${st === 0 ? 'picked up' : st}` : ''}`,
            onclick: () => go(x.number),
          },
          h('span', { class: 'n' }, String(x.number)),
          h('span', { class: `s ${st ? shapeOf(st, x.par) : ''}` }, st == null ? '' : st === 0 ? 'P' : String(st)),
        ),
      );
      if (r.holes.length === 18 && (i === 8 || i === 17)) {
        const hs = i === 8 ? r.holes.slice(0, 9) : r.holes.slice(9);
        strip.append(h('div', { class: 'rd-sum' }, h('span', { class: 'n' }, i === 8 ? 'Out' : 'In'), h('span', { class: 's' }, anyMine(hs) ? String(sumMine(hs)) : '–')));
      }
    });
    strip.scrollLeft = sl;
  }
  /** Bring the current hole's chip into view, sideways only (never the page). */
  function centreStrip(smooth) {
    requestAnimationFrame(() => {
      const c = strip.querySelector('[aria-current=true]');
      if (!c) return;
      const left = c.offsetLeft - (strip.clientWidth - c.offsetWidth) / 2;
      strip.scrollTo({ left: Math.max(0, left), behavior: smooth ? 'smooth' : 'auto' });
    });
  }

  function paintBand() {
    const r = R();
    const x = holeOf(r);
    const len = x.lengthM || courseHole()?.lengthM;
    const g = gpsOnHole();
    const left = h(
      'div',
      null,
      h('div', { class: 'rd-hno' }, `Hole ${x.number}`),
      h('div', { class: 'rd-meta' }, [`Par ${x.par}`, len ? `${Math.round(U.d(len))} ${U.dl}` : null, x.si ? `SI ${x.si}` : null].filter(Boolean).join(' · ')),
    );
    let right = null;
    const onGreen = g && g.front != null && g.front <= 0;
    if (onGreen) right = h('div', { class: 'rd-yds' }, h('span', { class: 'fb' }, 'On the green'));
    else if (g) {
      const v = (m) => (m == null ? '–' : String(Math.round(U.d(m))));
      const est = g.typical ? '≈' : '';
      right = h(
        'div',
        { class: 'rd-yds', 'aria-label': `Front ${est ? 'about ' : ''}${v(g.front)}, ${pins[n] ? 'flag' : 'middle'} ${v(g.mid)}, back ${est ? 'about ' : ''}${v(g.back)} ${U.dl}` },
        h('span', { class: 'fb' }, est + v(g.front)),
        h('b', { class: 'num' }, v(g.mid)),
        h('span', { class: 'fb' }, est + v(g.back)),
      );
    }
    const line = [];
    const mine = yd && yd.n === n && yd.distM ? yardage(yd) : null;
    if (mine) {
      // the player's own number (rangefinder, marker post) wins over GPS
      const res = mine.res;
      line.push(h('span', null, 'Your ', h('b', String(Math.round(U.d(yd.distM)))), ' plays ', h('b', String(Math.round(U.d(res.playsLike)))), res.outOfReach ? ' · out of reach' : res.best ? ` · ${res.best.club.name}` : ''));
    } else if (g) {
      const res = !onGreen && g.mid > 25 * YD ? playsLikeFrom(g) : null;
      if (res?.best) line.push(h('span', null, `${pins[n] ? 'Flag' : 'Middle'} plays `, h('b', String(Math.round(U.d(res.playsLike)))), res.outOfReach ? '' : ` · ${res.best.club.name}`));
      else if (!onGreen) line.push(h('span', null, `GPS to the ${pins[n] ? 'flag' : 'middle'}`));
    } else if (course && ready(courseHole())) line.push(h('span', null, player ? 'GPS yardages when you’re on this hole' : 'GPS yardages once it finds you'));
    else line.push(h('span', null, 'Got a yardage? Work out how it plays'));
    const nextTee = nextTeeHint();
    const ydBtn = h('button', { class: `rd-btn ${mine ? '' : 'flag'}`, type: 'button', onclick: () => yardageSheet() }, mine ? 'Change' : 'Yardage');
    const parts = [h('div', { class: 'rd-band-row' }, left, right), h('div', { class: 'rd-plays' }, h('div', { class: 'rd-line-l' }, ...line), nextTee, ydBtn)];
    // GPS fixes arrive every second or so: only touch the page when the numbers change
    const text = parts.map((p) => p.textContent).join('|');
    if (text === band.dataset.text) return;
    band.dataset.text = text;
    clear(band).append(...parts);
  }
  function playsLikeFrom(g) {
    const clubs = store.fitted();
    if (!clubs.length) return null;
    const zb = cachedElevation(player);
    const zt = cachedElevation(g.t.aim);
    try {
      return playsLike(clubs, cond.current(), { distanceM: g.mid, elevM: zb != null && zt != null ? zt - zb : 0, bearingDeg: bearing(player, g.t.aim) }, { windScale: store.settings().exposure });
    } catch {
      return null;
    }
  }
  // ---- your own yardage: rangefinder, marker post or sprinkler head ----
  // {n, distM, elevM, elevSrc: 'map'|'hand'|null, dir: 'auto'|'dial'|'compass', rel, bearing}
  let yd = null;
  /** Which way the shot goes, from GPS (you to the flag) or the hole map (along the hole). */
  function autoDirection(distM) {
    const ch = courseHole();
    if (!ready(ch)) return null;
    const t = target(ch);
    const g = gpsOnHole();
    if (g) return { bearing: bearing(player, t.aim), src: 'gps', from: { lat: player.lat, lon: player.lon }, to: t.aim };
    const from = alongFromEnd(ch.path, distM);
    return { bearing: bearing(from, t.aim), src: 'map', from, to: t.aim };
  }
  /** Plays-like for an entered yardage, with today's wind on the shot's line. */
  function yardage(s) {
    const c = cond.current();
    const windFrom = c.windFromDeg ?? 0;
    const auto = s.dir === 'auto' ? autoDirection(s.distM) : null;
    const brg = s.dir === 'compass' && s.bearing != null ? s.bearing : auto ? auto.bearing : (((windFrom - s.rel) % 360) + 360) % 360;
    const rel = (((windFrom - brg) % 360) + 360) % 360;
    let elevM = s.elevM;
    if (s.elevSrc !== 'hand' && auto) {
      const zb = cachedElevation(auto.from);
      const zt = cachedElevation(auto.to);
      if (zb != null && zt != null) elevM = zt - zb;
    }
    const clubs = store.fitted();
    const res = playsLike(clubs, c, { distanceM: s.distM, elevM, bearingDeg: brg }, { windScale: store.settings().exposure });
    return { res, rel, brg, auto, elevM, c, windFrom, known: s.dir !== 'dial' || s.relSet };
  }
  function yardageSheet() {
    const x = holeOf(R());
    const g = gpsOnHole();
    // your number (rangefinder, marker post) is the one that counts: start empty, ready to type
    if (!yd || yd.n !== n) yd = { n, distM: null, elevM: 0, elevSrc: null, dir: autoDirection(150 * YD) ? 'auto' : 'dial', rel: 0, relSet: false, bearing: null };
    const s = yd;
    let stopC = null;
    const sh = sheet(`Hole ${x.number}: how it plays`, () => {
      const out = h('div', { class: 'yd-res', 'aria-live': 'polite' });
      const windRead = h('div', { class: 'wind-read' });
      const dirNote = h('p', { class: 'hint' });
      const dial = windDial({
        rel: 0,
        bearing: null,
        onchange: (r) => {
          s.rel = r;
          s.relSet = true;
          s.dir = 'dial';
          recalc();
        },
      });
      // a plain number box: the phone's number pad comes up, and the result follows each digit
      const input = h('input', {
        id: 'yd-dist',
        type: 'text',
        inputMode: 'numeric',
        pattern: '[0-9]*',
        autocomplete: 'off',
        enterKeyHint: 'done',
        placeholder: g ? String(Math.round(U.d(g.mid))) : '–',
        value: s.distM ? String(Math.round(U.d(s.distM))) : '',
        'aria-label': `Distance to the flag in ${U.dl}`,
      });
      const setDist = (v) => {
        s.distM = v >= 5 && v <= 650 ? U.dM(v) : null;
        recalc();
        heights();
      };
      input.addEventListener('input', () => setDist(parseInt(input.value.replace(/[^0-9]/g, ''), 10)));
      input.addEventListener('keydown', (e) => e.key === 'Enter' && input.blur());
      const bump = (d) => {
        const base = s.distM ? Math.round(U.d(s.distM)) : g ? Math.round(U.d(g.mid)) : 150;
        input.value = String(Math.max(5, base + d));
        setDist(parseInt(input.value, 10));
      };
      const dist = h('label', { class: 'yd-in' }, input, h('span', { class: 'unit' }, U.dl));
      const quick = h(
        'div',
        { class: 'quick' },
        [-10, -5, 5, 10].map((d) => h('button', { type: 'button', onclick: () => bump(d) }, d > 0 ? `+${d}` : `−${-d}`)),
        g
          ? h(
              'button',
              {
                type: 'button',
                onclick: () => {
                  input.value = String(Math.round(U.d(g.mid)));
                  setDist(parseInt(input.value, 10));
                },
              },
              `GPS ${Math.round(U.d(g.mid))} (${pins[n] ? 'flag' : 'middle'})`,
            )
          : null,
      );
      const elevBox = h('div', { class: 'rd-opts nums', role: 'radiogroup', 'aria-label': 'Uphill or downhill' });
      const steps = U.el === 'ft' ? [-30, -15, 0, 15, 30] : [-10, -5, 0, 5, 10];
      const drawElev = (cur) => {
        const v = Math.round(U.e(cur.elevM));
        const fromMap = s.elevSrc !== 'hand' && cur.auto && cachedElevation(cur.auto.from) != null && cachedElevation(cur.auto.to) != null;
        clear(elevBox).append(
          ...(fromMap ? [h('button', { type: 'button', role: 'radio', class: 'is-map', 'aria-checked': 'true', 'aria-label': `From the terrain map: ${v} ${U.el}` }, `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)}`)] : []),
          ...steps.map((st) =>
            h(
              'button',
              {
                type: 'button',
                role: 'radio',
                'aria-checked': String(!fromMap && v === st),
                'aria-label': st === 0 ? 'Level' : `${Math.abs(st)} ${U.el} ${st > 0 ? 'uphill' : 'downhill'}`,
                onclick: () => {
                  s.elevM = U.eM(st);
                  s.elevSrc = 'hand';
                  recalc();
                },
              },
              st === 0 ? 'Level' : st > 0 ? `+${st}` : `−${-st}`,
            ),
          ),
        );
      };
      const compassBtn = h('button', { class: 'btn small', type: 'button' }, 'Aim with phone');
      let heading = null;
      compassBtn.addEventListener('click', async () => {
        if (stopC) {
          if (heading != null) {
            s.bearing = heading;
            s.dir = 'compass';
          }
          stopC();
          stopC = null;
          compassBtn.textContent = 'Aim with phone';
          recalc();
          return;
        }
        stopC = await startCompass(
          (hd) => {
            heading = hd;
            compassBtn.textContent = `Lock ${Math.round(hd)}° ${compassPoint(hd)}`;
          },
          (msg) => {
            toast(msg, 3500);
            stopC?.();
            stopC = null;
            compassBtn.textContent = 'Aim with phone';
          },
        );
        compassBtn.textContent = 'Point at the flag…';
      });
      const autoBtn = h('button', { class: 'btn small', type: 'button', onclick: () => ((s.dir = 'auto'), recalc()) }, g ? 'Use GPS' : 'Use the map');
      function heights() {
        const a = autoDirection(s.distM || 150 * YD);
        if (a && s.elevSrc !== 'hand') elevationOf([a.from, a.to]).then(recalc);
      }
      function recalc() {
        const y = yardage({ ...s, distM: s.distM || 150 * YD });
        const { res, rel, brg, c, windFrom } = y;
        const ws = res.wind.speedMs;
        dial.set(rel, s.dir !== 'dial' || c.source !== 'manual' ? brg : null);
        clear(windRead).append(
          h('b', ws < 0.9 ? 'Calm' : `${Math.round(U.w(ws))} ${U.wl}`),
          h('span', { class: 'mute' }, ws < 0.9 ? 'No wind to allow for' : `${windWords(ws, windFrom, brg)} · from ${clockText(rel)}`),
          ws >= 0.9 ? h('div', { class: 'small mute' }, `${Math.round(U.w(Math.abs(res.wind.along)))} ${res.wind.along < 0 ? 'into' : 'behind'}, ${Math.round(U.w(Math.abs(res.wind.across)))} across`) : null,
        );
        dirNote.textContent =
          ws < 0.9
            ? ''
            : s.dir === 'auto' && y.auto
              ? y.auto.src === 'gps'
                ? 'Direction: from you to the flag, by GPS. Drag the arrow to change it.'
                : 'Direction: along the hole from the course map, from about where this yardage puts you. Drag the arrow if your line is different.'
              : s.dir === 'compass'
                ? `Direction: aimed with the phone, ${Math.round(s.bearing)}° ${compassPoint(s.bearing)}.`
                : s.relSet
                  ? 'Direction: set by hand.'
                  : 'Which way is it blowing on this shot? Drag the arrow to where the wind comes from (the flag is at the top), or aim the phone at the flag. Until then it’s taken as straight into you.';
        autoBtn.hidden = s.dir === 'auto' || !autoDirection(s.distM || 150 * YD);
        drawElev(y);
        if (!s.distM) {
          clear(out).append(h('div', { class: 'label' }, 'Plays like'), h('p', { class: 'yd-prompt' }, `Type your yardage to the flag below${g ? `, or use GPS (${pins[n] ? 'to the flag you placed' : 'to the middle of the green'})` : ''}.`));
          return;
        }
        clear(out).append(
          h(
            'div',
            { class: 'yd-top' },
            h('div', null, h('div', { class: 'label' }, 'Plays like'), h('div', { class: 'yd-big num' }, String(Math.round(U.d(res.playsLike))), h('small', U.dl))),
            h(
              'div',
              { class: 'yd-side' },
              res.outOfReach
                ? [h('div', { class: 'club' }, 'Out of reach'), h('div', { class: 'sub' }, `${res.best.club.name} carries ${Math.round(U.d(res.best.carry))} today`)]
                : res.best
                  ? [h('div', { class: 'club' }, res.best.club.name), h('div', { class: 'sub' }, landsText(res.best.diff, U).replace(/^./, (m) => m.toUpperCase())), h('div', { class: 'sub' }, aimText(res.aim, U))]
                  : h('div', { class: 'sub' }, 'Add your clubs in Bag'),
              res.gust ? h('div', { class: 'sub' }, `Gusts: plays ${Math.round(U.d(res.gust.playsLike))}`) : null,
            ),
          ),
          h('div', { class: 'chips' }, effectChip('Wind', res.effect.wind, U), effectChip('Slope', res.effect.slope, U), effectChip('Air', res.effect.air, U)),
        );
      }
      recalc();
      heights();
      return h(
        'div',
        { class: 'stack' },
        out,
        h('div', null, h('label', { class: 'field-label', htmlFor: 'yd-dist' }, 'Your yardage to the flag: rangefinder, marker post or sprinkler head'), dist, quick),
        h('div', null, h('span', { class: 'field-label' }, `Uphill or downhill (${U.el})`), elevBox, h('p', { class: 'hint' }, 'If your rangefinder’s slope mode is on, type the straight-line number: Pin High adds the slope itself.')),
        h('div', null, h('span', { class: 'field-label' }, 'Wind on this shot'), h('div', { class: 'dial-wrap' }, dial, h('div', { class: 'stack' }, windRead, h('div', { class: 'row' }, compassBtn, autoBtn))), dirNote),
        h(
          'div',
          { class: 'row' },
          h('button', { class: 'btn pri', type: 'button', onclick: () => sh.close() }, 'Done'),
          h('button', { class: 'btn ghost', type: 'button', onclick: () => ((yd = null), sh.close()) }, 'Clear'),
        ),
      );
    });
    sh.el.querySelector('#yd-dist')?.focus({ preventScroll: true });
    sh.done.then(() => {
      if (yd && !yd.distM) yd = null;
      stopC?.();
      band.dataset.text = '';
      paintBand();
      if (tracking) paintMarkSub();
    });
  }

  /** Standing on the next tee with this hole scored: offer to move on. */
  function nextTeeHint() {
    const r = R();
    const i = idx();
    const nx = r.holes[i + 1];
    if (!nx || !player || playerStrokes(r, holeOf(r), ME) == null) return null;
    const ch = courseHole(nx.number);
    if (!ch || !ch.path?.length || distance(player, ch.path[0]) > 40) return null;
    return h('button', { class: 'rd-btn flag', type: 'button', onclick: () => go(nx.number) }, `On the ${nx.number}${ord(nx.number)} tee? Go ›`);
  }

  function paintPlayers() {
    const r = R();
    const x = holeOf(r);
    const totals = cardTotals(r);
    clear(players);
    for (const p of r.players) {
      const ph = playerPH(r, p);
      const rec = received(r, x, ph);
      const st = playerStrokes(r, x, p.id);
      const tot = totals.find((t) => t.player.id === p.id);
      const pts = st != null && ph != null ? stableford(st, x.par, rec) : null;
      const right = !tot.holes
        ? null
        : r.format === 'stableford' && ph != null
          ? h('span', { class: 'tot' }, pts == null ? '' : h('b', `${pts} pt${pts === 1 ? '' : 's'}`), `${pts == null ? '' : ' · '}${tot.points} total`)
          : h('span', { class: 'tot' }, h('b', tot.toPar == null ? 'NR' : toParText(tot.toPar)), ` thru ${tot.holes}`);
      const lo = Math.max(1, x.par - 2);
      const vals = Array.from({ length: 6 }, (_, k) => lo + k);
      const set = (v) =>
        change((rr, xx) => {
          const cur = { ...(xx.scores[p.id] || {}) };
          cur.strokes = v;
          delete cur.auto;
          xx.scores[p.id] = cur;
        });
      const outside = st != null && (st === 0 || !vals.includes(st));
      players.append(
        h(
          'div',
          { class: 'rd-pl' },
          h(
            'div',
            { class: 'rd-pl-head' },
            h('b', p.name),
            rec ? h('span', { class: 'dots', title: `${Math.abs(rec)} shot${Math.abs(rec) === 1 ? '' : 's'} ${rec > 0 ? 'received' : 'given'} here` }, rec > 0 ? '•'.repeat(rec) : '−'.repeat(-rec)) : null,
            right,
          ),
          h(
            'div',
            { class: 'rd-nums', role: 'radiogroup', 'aria-label': `${p.name}: score on hole ${x.number}` },
            vals.map((v) =>
              h(
                'button',
                {
                  type: 'button',
                  role: 'radio',
                  class: `${v === x.par ? 'is-par ' : ''}${rel(v, x.par)}`,
                  'aria-checked': String(st === v),
                  'aria-label': `${v}${v === x.par ? ' (par)' : ''}`,
                  onclick: () => st !== v && set(v),
                },
                String(v),
              ),
            ),
            h(
              'button',
              {
                type: 'button',
                role: 'radio',
                class: outside ? rel(st, x.par) : '',
                'aria-checked': String(outside),
                'aria-label': outside ? `${st === 0 ? 'Picked up' : st}: change` : 'Other score',
                onclick: () => otherScore(p, st, set),
              },
              outside ? (st === 0 ? 'P' : String(st)) : '…',
            ),
          ),
        ),
      );
    }
  }

  function otherScore(p, st, set) {
    const x = holeOf(R());
    sheet(`${p.name} · hole ${x.number}`, (close) =>
      h(
        'div',
        { class: 'stack' },
        h(
          'div',
          { class: 'rd-grid' },
          Array.from({ length: 12 }, (_, k) => k + 1).map((v) =>
            h('button', { type: 'button', class: rel(v, x.par), 'aria-pressed': String(st === v), onclick: () => (close(), set(v)) }, String(v)),
          ),
        ),
        h(
          'div',
          { class: 'row' },
          h('button', { class: 'btn', type: 'button', onclick: () => (close(), set(0)) }, 'Picked up'),
          st != null ? h('button', { class: 'btn ghost', type: 'button', onclick: () => (close(), set(null)) }, 'Clear score') : null,
        ),
        h('p', { class: 'hint' }, 'Picked up: no score on the hole. It scores 0 Stableford points, and counts as net double bogey for a handicap.'),
      ),
    );
  }

  function paintMine() {
    const r = R();
    const x = holeOf(r);
    const m = x.scores[ME] || {};
    const mh = myHole(r, x);
    // a row of choices; tapping the chosen one again clears it when `toggle` is set
    const opt = (cur, items, onpick, cls = '', toggle = true) =>
      h(
        'div',
        { class: `rd-opts ${cls}`, role: 'radiogroup' },
        items.map(([v, label, aria]) =>
          h('button', { type: 'button', role: 'radio', 'aria-checked': String(cur === v), 'aria-label': aria || null, onclick: () => (cur === v && v !== 4 ? toggle && onpick(null) : onpick(v)) }, label),
        ),
      );
    const setM = (patch, after) =>
      change((rr, xx) => {
        xx.scores[ME] = { ...(xx.scores[ME] || {}), ...patch };
        after?.(rr, xx);
        if (tracking) autoScore(xx);
      });
    const girTxt = mh.gir == null ? '' : mh.gir ? 'Green in regulation ✓' : 'Missed green';
    clear(mine).append(h('div', { class: 'rd-sec-h' }, h('span', 'Your stats'), h('span', { class: `gir ${mh.gir ? 'yes' : ''}` }, girTxt)));
    const putts = m.putts ?? null;
    mine.append(
      h(
        'div',
        { class: 'rd-row' },
        h('span', { class: 'rd-lab' }, 'Putts'),
        opt(
          putts != null && putts >= 4 ? 4 : putts,
          [[0, '0'], [1, '1'], [2, '2'], [3, '3'], [4, putts >= 4 ? String(putts) : '4+', 'Four or more']],
          (v) => (v === 4 ? morePutts(putts, (k) => setM({ putts: k })) : setM({ putts: v })),
          'nums',
          false,
        ),
      ),
    );
    if (tracking && putts > 0) {
      mine.append(
        h(
          'div',
          { class: 'rd-row' },
          h('span', { class: 'rd-lab' }, 'First putt', h('br'), h('small', 'feet')),
          opt(
            m.firstPutt ?? null,
            FIRST_PUTT_FT.map((f) => [f, f === 40 ? '40+' : String(f), `${f} feet`]),
            (v) => setM({ firstPutt: v }),
            `nums ${m.firstPutt ? '' : 'need'}`,
          ),
        ),
      );
    }
    if (x.par >= 4) {
      mine.append(
        h(
          'div',
          { class: 'rd-row' },
          h('span', { class: 'rd-lab' }, 'Tee shot'),
          opt(m.fairway ?? null, [['left', '←', 'Missed left'], ['hit', 'Fairway'], ['right', '→', 'Missed right']], (v) => setM({ fairway: v })),
        ),
      );
    }
    const pen = m.penalties || 0;
    mine.append(
      h(
        'div',
        { class: 'rd-row' },
        h('span', { class: 'rd-lab' }, 'Penalties'),
        h(
          'div',
          { class: 'rd-pen' },
          h('button', { type: 'button', class: 'pm', 'aria-label': 'One fewer penalty', disabled: !pen, onclick: () => setM({ penalties: Math.max(0, pen - 1) }, (rr, xx) => tracking && movePenalty(xx, -1)) }, '−'),
          h('span', { class: 'v', 'aria-live': 'polite' }, String(pen)),
          h('button', { type: 'button', class: 'pm', 'aria-label': 'One more penalty', onclick: () => setM({ penalties: pen + 1 }, (rr, xx) => tracking && movePenalty(xx, 1)) }, '+'),
          h('button', { type: 'button', class: 'rd-tog', 'aria-pressed': String(!!m.sand), title: 'Played from a greenside bunker (for sand saves)', onclick: () => setM({ sand: !m.sand }) }, 'Bunker'),
        ),
      ),
    );
    const t = tracking ? trackedStrokes(x) : null;
    if (tracking && t != null && m.strokes && t !== m.strokes) {
      const marks = (x.marks || []).length;
      mine.append(h('p', { class: 'rd-warn' }, `Your shots add up to ${t} (${marks} shot${marks === 1 ? '' : 's'}${m.putts ? ` + ${m.putts} putt${m.putts === 1 ? '' : 's'}` : ''}${pen ? ` + ${pen} penalt${pen === 1 ? 'y' : 'ies'}` : ''}), not ${m.strokes}. Add the missing shot or fix the score; strokes gained skips this hole until they match.`));
    }
  }
  function morePutts(cur, set) {
    sheet('Putts', (close) => h('div', { class: 'rd-grid' }, [4, 5, 6, 7].map((v) => h('button', { type: 'button', 'aria-pressed': String(cur === v), onclick: () => (close(), set(v)) }, String(v)))));
  }
  /** In tracking mode a penalty belongs to the shot just played: the latest mark. */
  function movePenalty(x, d) {
    const marks = x.marks || [];
    if (!marks.length) return;
    if (d > 0) marks[marks.length - 1].penalty = (marks[marks.length - 1].penalty || 0) + 1;
    else {
      for (let i = marks.length - 1; i >= 0; i--) {
        if (marks[i].penalty) {
          marks[i].penalty--;
          break;
        }
      }
    }
  }
  /** Tracking: the score follows the shots and putts until the player sets it by hand. */
  function autoScore(x) {
    const m = (x.scores[ME] = x.scores[ME] || {});
    const t = trackedStrokes(x);
    if (t != null && (m.strokes == null || m.auto)) {
      m.strokes = t;
      m.auto = true;
    }
  }

  // ---- shot tracking ----
  function markGuess(x) {
    const i = (x.marks || []).length;
    const ch = courseHole();
    const gpsOk = player && (player.acc ?? 99) <= 25;
    let distM = null;
    let pos = null;
    let lie = i === 0 ? 'tee' : 'fairway';
    let src = 'hand';
    if (gpsOk && ready(ch)) {
      const t = target(ch);
      if (distance(player, t.point) < (ch.lengthM || 400) + 80) {
        distM = distance(player, t.aim);
        pos = { lat: player.lat, lon: player.lon, acc: player.acc ?? null };
        lie = lieAt(course, player, i);
        src = 'gps';
      }
    } else if (gpsOk && !course) {
      pos = { lat: player.lat, lon: player.lon, acc: player.acc ?? null }; // for smart distances
    }
    if (distM == null && yd && yd.n === n && yd.distM) distM = yd.distM; // the number they just entered
    if (distM == null && i === 0) distM = x.lengthM || ch?.lengthM || null;
    if (distM == null && i > 0) distM = x.marks[i - 1].distM * 0.3;
    const club = distM ? guessClub(store.fitted(), lie, distM, x.par, i, airState(cond.current())) : null;
    return { lie, distM, pos, club, src };
  }
  function addMark(s) {
    if (yd && yd.n === n) yd = null; // that yardage was for this shot
    change((r, x) => {
      x.marks = x.marks || [];
      const c = cond.current();
      const mark = { lie: s.lie, distM: s.distM, t: Date.now(), wx: { tempC: c.tempC, pressureHpa: c.pressureHpa, rhPct: c.rhPct, windMs: (c.windMs || 0) * store.settings().exposure, windFromDeg: c.windFromDeg } };
      if (s.club) mark.club = s.club;
      if (s.pos) mark.pos = s.pos;
      if (s.penalty) mark.penalty = s.penalty;
      x.marks.push(mark);
      if (s.penalty) setPenaltyTotal(x, s.penalty);
      const m = (x.scores[ME] = x.scores[ME] || {});
      // the tee shot's result, from where the second shot is played
      if (x.marks.length === 2 && x.par >= 4 && m.fairway == null && !x.marks[0].penalty) {
        const ch = courseHole();
        const green = ready(ch) ? target(ch).point : null;
        m.fairway = fairwayResult(s.lie, x.marks[0].pos || ch?.path?.[0] || null, green, s.pos);
      }
      if (s.lie === 'sand' && s.distM <= 50 * YD && m.sand == null) m.sand = true;
      autoScore(x);
    });
    const x = holeOf(R());
    toast(`Shot ${x.marks.length}: ${Math.round(U.d(s.distM))} ${U.dl} from the ${LIE_NAME[s.lie].toLowerCase()}${s.club ? `, ${CLUB_SHORT[s.club] || s.club}` : ''}. Tap it to change.`, 3200);
  }
  function shotSheet(i) {
    const x = holeOf(R());
    const editing = i != null;
    const s = editing ? { ...x.marks[i] } : markGuess(x);
    const clubs = store.fitted();
    sheet(editing ? `Shot ${i + 1}` : `Shot ${(x.marks || []).length + 1}`, (close) => {
      const lieBox = h('div', { class: 'rd-opts wrap5', role: 'radiogroup', 'aria-label': 'Played from' });
      const drawLie = () => clear(lieBox).append(...SHOT_LIES.map(([k, label]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(s.lie === k), onclick: () => ((s.lie = k), drawLie()) }, label)));
      drawLie();
      const clubBox = h('div', { class: 'clubchips', role: 'radiogroup', 'aria-label': 'Club' });
      const drawClubs = () => clear(clubBox).append(...clubs.map((c) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(s.club === c.typeId), 'aria-label': c.name, onclick: () => ((s.club = s.club === c.typeId ? null : c.typeId), drawClubs()) }, c.short)));
      drawClubs();
      const dist = stepper({ id: 'shot-dist', value: Math.round(U.d(s.distM || 150 * YD)), min: 1, max: 700, label: 'distance to the hole', unit: U.dl, onchange: (v) => (s.distM = U.dM(v)) });
      dist.classList.add('sm');
      if (!s.distM) s.distM = 150 * YD;
      let pen = s.penalty || 0;
      const penBox = h('div', { class: 'rd-opts', role: 'radiogroup', 'aria-label': 'Penalty strokes' });
      const drawPen = () => clear(penBox).append(...[0, 1, 2].map((v) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(pen === v), onclick: () => ((pen = v), drawPen()) }, v === 0 ? 'None' : `+${v}`)));
      drawPen();
      return h(
        'div',
        { class: 'stack' },
        h('span', { class: 'field-label' }, 'Played from'),
        lieBox,
        h('span', { class: 'field-label' }, 'Distance to the hole'),
        dist,
        clubs.length ? h('div', null, h('span', { class: 'field-label' }, 'Club'), clubBox) : null,
        h('div', null, h('span', { class: 'field-label' }, 'Penalty on this shot (water, out of bounds)'), penBox),
        h(
          'div',
          { class: 'row' },
          h(
            'button',
            {
              class: 'btn pri',
              type: 'button',
              onclick: () => {
                close();
                if (!editing) return addMark({ ...s, penalty: pen });
                change((rr, xx) => {
                  const before = xx.marks[i].penalty || 0;
                  xx.marks[i] = { ...xx.marks[i], lie: s.lie, distM: s.distM, club: s.club || undefined, penalty: pen || undefined };
                  if (pen !== before) setPenaltyTotal(xx, pen - before);
                  autoScore(xx);
                });
              },
            },
            editing ? 'Save' : 'Add shot',
          ),
          editing
            ? h(
                'button',
                {
                  class: 'btn ghost',
                  type: 'button',
                  onclick: () => {
                    close();
                    change((rr, xx) => {
                      const gone = xx.marks.splice(i, 1)[0];
                      if (gone?.penalty) setPenaltyTotal(xx, -gone.penalty);
                      autoScore(xx);
                    });
                  },
                },
                'Delete shot',
              )
            : null,
        ),
        !editing && s.src !== 'gps' ? h('p', { class: 'hint' }, course ? 'No GPS fix on this hole, so enter the distance by hand. With GPS on the hole, one tap marks the shot.' : 'Enter the distance to the hole by hand.') : null,
      );
    });
  }
  function setPenaltyTotal(x, d) {
    const m = (x.scores[ME] = x.scores[ME] || {});
    m.penalties = Math.max(0, (m.penalties || 0) + d);
  }

  const markSub = h('small');
  function paintMarkSub() {
    const g = markGuess(holeOf(R()));
    markSub.textContent = g.src === 'gps' ? `${Math.round(U.d(g.distM))} ${U.dl} · ${LIE_NAME[g.lie]}${g.club ? ` · ${CLUB_SHORT[g.club] || g.club}` : ''} · GPS ±${Math.round(player?.acc ?? 0)} m` : course ? 'No GPS on this hole: enter it by hand' : 'Enter the distance by hand';
  }
  function paintShots() {
    if (!tracking) return;
    const r = R();
    const x = holeOf(r);
    const marks = x.marks || [];
    const list = sgShots(r, x);
    const sg = list ? holeSG({ par: x.par, shots: list }).reduce((a, s) => a + s.sg, 0) : null;
    clear(shots).append(h('div', { class: 'rd-sec-h' }, h('span', 'Your shots'), h('span', sg == null ? '' : `Strokes gained ${signed(sg)}`)));
    marks.forEach((s, i) => {
      const nx = marks[i + 1];
      const went = s.pos && nx?.pos ? ` · went ${Math.round(U.d(distance(s.pos, nx.pos)))}` : '';
      shots.append(
        h(
          'button',
          { type: 'button', class: 'rd-shot', onclick: () => shotSheet(i), 'aria-label': `Shot ${i + 1}: change` },
          h('span', { class: 'i' }, String(i + 1)),
          h('span', null, `${LIE_NAME[s.lie] || s.lie} · ${Math.round(U.d(s.distM))} ${U.dl}`, s.club ? h('b', ` · ${CLUB_SHORT[s.club] || s.club}`) : null, s.penalty ? h('span', { class: 'pen' }, ` +${s.penalty} pen`) : null),
          h('span', { class: 'w' }, went.replace(/^ · /, ''), ' ›'),
        ),
      );
    });
    paintMarkSub();
    const onGreenHint = (x.scores[ME]?.putts ?? null) != null;
    shots.append(
      h(
        'button',
        {
          type: 'button',
          class: 'btn flag block rd-mark',
          onclick: () => {
            const g = markGuess(holeOf(R()));
            if (g.src === 'gps') addMark(g);
            else shotSheet(null);
          },
        },
        h('span', marks.length ? 'Hitting from here' : 'Teeing off'),
        markSub,
      ),
      h('p', { class: 'hint' }, onGreenHint ? 'Putts go in Your stats above.' : 'Tap before each shot, standing by your ball. On the green, just enter your putts and the first putt’s length.'),
    );
  }

  function paintFoot() {
    const r = R();
    const i = idx();
    const last = i === r.holes.length - 1;
    const allIn = r.players.every((p) => playerStrokes(r, r.holes[i], p.id) != null);
    const nx = r.holes[i + 1];
    clear(foot).append(
      h('button', { class: 'btn rd-prev', type: 'button', 'aria-label': 'Previous hole', disabled: i === 0, onclick: () => go(r.holes[i - 1].number) }, '‹'),
      course
        ? h(
            'button',
            {
              class: 'btn',
              type: 'button',
              onclick: () => {
                store.set('courseView', { courseId: course.id, hole: n });
                location.hash = '#course';
              },
            },
            'Map',
          )
        : h('button', { class: 'btn', type: 'button', onclick: () => cardSheet(R()) }, 'Card'),
      last
        ? h('button', { class: `btn ${allIn ? 'flag' : 'pri'}`, type: 'button', onclick: () => finish() }, 'Finish round')
        : h('button', { class: `btn ${allIn ? 'flag' : 'pri'}`, type: 'button', onclick: () => go(nx.number) }, `Hole ${nx.number} ›`),
    );
  }

  function paintHole() {
    paintBand();
    paintPlayers();
    paintMine();
    paintShots();
    paintFoot();
  }

  /** Apply a change to the current hole, save it and repaint what shows it, in place. */
  function change(fn) {
    const y = window.scrollY;
    const r = R();
    const x = holeOf(r);
    x.scores = x.scores || {};
    fn(r, x);
    rounds.saveActive(r);
    paintStrip();
    paintHole();
    if (Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y);
  }

  function go(num, opts = {}) {
    if (num === n && !opts.force) return;
    const back = num < n;
    n = num;
    const r = R();
    r.current = n;
    rounds.saveActive(r);
    if (course) store.set('courseView', { courseId: course.id, hole: n });
    paintStrip();
    paintHole();
    centreStrip(true);
    body.classList.remove('rd-in-l', 'rd-in-r');
    void body.offsetWidth;
    body.classList.add(back ? 'rd-in-l' : 'rd-in-r');
    if (window.scrollY > 0) window.scrollTo({ top: 0, behavior: 'smooth' });
    fetchHeights();
  }

  // ---- menu and finishing ----
  function menu() {
    const x = holeOf(R());
    sheet('Round', (close) =>
      h(
        'div',
        { class: 'stack' },
        h('button', { class: 'btn block', type: 'button', onclick: () => (close(), editHole(R(), x, () => (paintStrip(), paintHole()))) }, `Hole ${x.number}: par and stroke index`),
        h('button', { class: 'btn block', type: 'button', onclick: () => (close(), cardSheet(R())) }, 'Scorecard'),
        h('button', { class: 'btn pri block', type: 'button', onclick: () => (close(), finish()) }, 'Finish round'),
        h(
          'button',
          {
            class: 'btn ghost block',
            type: 'button',
            onclick: async () => {
              close();
              if (!(await ask('Abandon round', 'Throw this round away without saving it?', 'Abandon'))) return;
              rounds.abandon();
              location.hash = course ? '#course' : '#stats';
            },
          },
          'Abandon round',
        ),
        h('p', { class: 'hint' }, 'The round stays open if you go to another screen: come back from the yellow Round button.'),
      ),
    );
  }
  function finish() {
    const r = R();
    const totals = cardTotals(r);
    const missing = r.holes.filter((x) => playerStrokes(r, x, ME) == null).map((x) => x.number);
    sheet('Finish round', (close) =>
      h(
        'div',
        { class: 'stack' },
        h(
          'div',
          { class: 'list' },
          totals.map((t) =>
            h(
              'div',
              { class: 'item' },
              h('span', null, h('b', t.player.name), h('br'), h('span', { class: 'small mute' }, `${t.holes} hole${t.holes === 1 ? '' : 's'}${t.ph != null ? ` · plays off ${t.ph < 0 ? `+${-t.ph}` : t.ph}` : ''}`)),
              h('span', { class: 'num', style: { textAlign: 'right', fontSize: '22px' } }, t.gross == null ? 'NR' : `${t.gross} (${toParText(t.toPar)})`, t.ph != null ? h('span', { class: 'small mute', style: { display: 'block' } }, `${t.points} pts`) : null),
            ),
          ),
        ),
        missing.length ? h('p', { class: 'small' }, `No score for you on hole${missing.length > 1 ? 's' : ''} ${missing.join(', ')}. ${missing.length > 4 ? 'With more than four missing the round can’t count towards a handicap estimate.' : 'Unplayed holes count as net par for the handicap estimate.'}`) : null,
        h(
          'div',
          { class: 'row' },
          h(
            'button',
            {
              class: 'btn flag',
              type: 'button',
              onclick: () => {
                close();
                rounds.finish();
                if (course) store.set(`pins.${course.id}`, {});
                toast('Round saved');
                location.hash = '#stats';
              },
            },
            'Save round',
          ),
          h('button', { class: 'btn ghost', type: 'button', onclick: () => close() }, 'Keep scoring'),
        ),
      ),
    );
  }

  // ---- swipe between holes ----
  let sw = null;
  body.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length !== 1 || e.target.closest('.clubchips,.rd-strip,input')) return (sw = null);
      sw = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() };
    },
    { passive: true },
  );
  body.addEventListener(
    'touchend',
    (e) => {
      if (!sw) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - sw.x;
      const dy = t.clientY - sw.y;
      const quick = Date.now() - sw.t < 700;
      sw = null;
      if (!quick || Math.abs(dx) < 70 || Math.abs(dx) < 2 * Math.abs(dy)) return;
      const r = R();
      const i = idx();
      const to = r.holes[i + (dx < 0 ? 1 : -1)];
      if (to) go(to.number);
    },
    { passive: true },
  );

  // ---- GPS ----
  const fetchHeights = () => {
    const g = gpsOnHole();
    if (!g) return;
    elevationOf([player, g.t.aim]).then(() => paintBand());
  };
  let lastHeights = 0;
  const stopGps =
    course || tracking
      ? watchPosition(
          (p) => {
            player = p;
            cond.setLastPos(p);
            paintBand();
            if (tracking) paintMarkSub();
            if (Date.now() - lastHeights > 20000) {
              lastHeights = Date.now();
              fetchHeights();
            }
          },
          () => {},
        )
      : () => {};

  paintTitle();
  paintStrip();
  paintHole();
  centreStrip(false);
  if (cond.state().mode === 'live') cond.refreshQuietly();
  const off = store.on('weather', paintBand);
  return () => {
    stopGps();
    off();
    document.body.classList.remove('round-mode');
  };
}

/** Show the round screen (re-rendering it if it is already showing). */
export function openRound() {
  if (location.hash === '#round') window.dispatchEvent(new HashChangeEvent('hashchange'));
  else location.hash = '#round';
}

function ord(k) {
  const t = k % 100;
  if (t >= 11 && t <= 13) return 'th';
  return ['th', 'st', 'nd', 'rd'][k % 10] || 'th';
}

function empty(root) {
  root.append(
    h('section', { class: 'hero' }, h('div', { class: 'wrap stack', style: { paddingTop: '10px' } }, h('h1', 'No round in progress'), h('p', { class: 'sub' }, 'Start one at a course for GPS yardages with your scorecard, or score a round by hand.'))),
    h(
      'div',
      { class: 'wrap section row' },
      h('a', { class: 'btn flag', href: '#course' }, 'Play at a course'),
      h('button', { class: 'btn', type: 'button', onclick: () => setupRound({ onStart: openRound }) }, 'Score a round by hand'),
    ),
  );
}
