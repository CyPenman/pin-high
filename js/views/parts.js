// Pieces shared by several screens: the flight picture, the wind dial, the result summary
// and the conditions card.
import { h, s, stepper, segmented, toast, clear } from '../lib/ui.js';
import { simulate } from '../lib/flight.js';
import { airState } from '../lib/air.js';
import { refAirFrom } from '../lib/clubs.js';
import { compassPoint } from '../lib/units.js';
import { windWords, shotWind } from '../lib/playslike.js';
import * as cond from '../lib/conditions.js';
import * as store from '../lib/store.js';
import { describeCode } from '../lib/weather.js';
import { fmtAgo } from '../lib/ui.js';

/**
 * Side view of the chosen club's flight today (solid) against its stock flight (dashed).
 * Redraws at the element's width.
 */
export function flightPicture(U) {
  const svg = s('svg', { class: 'flight', role: 'img', 'aria-label': 'Ball flight today compared with your stock flight' });
  let last = null;
  const draw = () => {
    if (!last) return;
    const { club, env, targetZ, target, refEnv } = last;
    const W = svg.clientWidth || 340;
    const H = svg.clientHeight || 150;
    const today = simulate(club.launch, env, { targetZ, trace: true });
    const stock = simulate(club.launch, refEnv, { trace: true });
    const maxX = Math.max(today.carry, stock.carry, target) * 1.08;
    const maxZ = Math.max(today.apex, stock.apex, targetZ + 2, 6) * 1.25;
    const minZ = Math.min(0, targetZ) - 2;
    const pad = { l: 10, r: 14, t: 10, b: 22 };
    const X = (x) => pad.l + (x / maxX) * (W - pad.l - pad.r);
    const Z = (z) => H - pad.b - ((z - minZ) / (maxZ - minZ)) * (H - pad.t - pad.b);
    const path = (pts) => pts.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)},${Z(p[2]).toFixed(1)}`).join('');
    clear(svg);
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    // ground: level from the ball, then rising/falling to the target height
    const gx = X(target * 0.55);
    svg.append(
      s('path', { d: `M${X(0)},${Z(0)} L${gx},${Z(0)} L${X(target)},${Z(targetZ)} L${X(maxX)},${Z(targetZ)} L${X(maxX)},${H} L${X(0)},${H}Z`, fill: 'rgba(255,255,255,.07)' }),
      s('path', { d: `M${X(0)},${Z(0)} L${gx},${Z(0)} L${X(target)},${Z(targetZ)} L${X(maxX)},${Z(targetZ)}`, stroke: 'rgba(255,255,255,.35)', 'stroke-width': 1.5, fill: 'none' }),
      s('path', { d: path(stock.points), stroke: 'rgba(255,255,255,.45)', 'stroke-width': 2, 'stroke-dasharray': '5 5', fill: 'none' }),
      s('path', { d: path(today.points), stroke: '#ffd23f', 'stroke-width': 3, fill: 'none', 'stroke-linecap': 'round' }),
      // flag
      s('line', { x1: X(target), y1: Z(targetZ), x2: X(target), y2: Z(targetZ) - 34, stroke: '#fff', 'stroke-width': 2 }),
      s('path', { d: `M${X(target)},${Z(targetZ) - 34} l16,6 l-16,6z`, fill: '#ff5a5f' }),
      s('circle', { cx: X(today.carry), cy: Z(targetZ), r: 4, fill: '#ffd23f' }),
      s('text', { x: X(0), y: H - 5 }, 'Today'),
      s('text', { x: X(0) + 50, y: H - 5, opacity: 0.8 }, '- - stock'),
      s('text', { x: W - pad.r, y: H - 5, 'text-anchor': 'end' }, `apex ${Math.round(U.d(today.apex) * (U.dl === 'yds' ? 3 : 1))} ${U.dl === 'yds' ? 'ft' : 'm'} · lands ${Math.round(today.landAngle)}°`),
    );
  };
  const ro = new ResizeObserver(draw);
  ro.observe(svg);
  svg.update = (spec) => {
    last = spec;
    draw();
  };
  svg.stop = () => ro.disconnect();
  return svg;
}

/** Reference air for the stock flight, from settings. */
export function refEnv() {
  return refAirFrom(store.settings().ref);
}

/**
 * Wind dial: the target is at the top; drag the arrow to where the wind comes from.
 * rel = wind-from angle relative to the target line, degrees clockwise (0 = into you).
 */
export function windDial({ rel, bearing, onchange }) {
  const svg = s('svg', { class: 'dial', viewBox: '0 0 200 200', role: 'slider', tabindex: 0, 'aria-label': 'Wind direction relative to the target', 'aria-valuemin': 0, 'aria-valuemax': 359 });
  let cur = rel;
  let brg = bearing;
  const C = 100;
  const draw = () => {
    clear(svg);
    svg.setAttribute('aria-valuenow', String(Math.round(cur)));
    svg.setAttribute('aria-valuetext', `Wind from ${clockText(cur)}`);
    svg.append(s('circle', { cx: C, cy: C, r: 92, fill: 'var(--bg)', stroke: 'var(--line)', 'stroke-width': 2 }));
    for (let i = 0; i < 12; i++) {
      const a = (i * 30 * Math.PI) / 180;
      svg.append(s('line', { x1: C + Math.sin(a) * 84, y1: C - Math.cos(a) * 84, x2: C + Math.sin(a) * 92, y2: C - Math.cos(a) * 92, stroke: 'var(--mute)', 'stroke-width': i % 3 ? 1 : 2.5 }));
    }
    // target flag at 12
    svg.append(s('line', { x1: C, y1: 30, x2: C, y2: 56, stroke: 'var(--ink)', 'stroke-width': 2.5 }), s('path', { d: `M${C},30 l14,5 l-14,5z`, fill: 'var(--red)' }), s('circle', { cx: C, cy: 150, r: 5, fill: 'var(--ink)' }));
    if (brg != null) {
      const na = ((-brg) * Math.PI) / 180;
      svg.append(s('text', { x: C + Math.sin(na) * 72, y: C - Math.cos(na) * 72 + 5, 'text-anchor': 'middle', style: 'fill:var(--red);font-weight:700' }, 'N'));
    }
    // wind arrow from the rim towards the centre
    const a = (cur * Math.PI) / 180;
    const x0 = C + Math.sin(a) * 80;
    const y0 = C - Math.cos(a) * 80;
    const x1 = C + Math.sin(a) * 16;
    const y1 = C - Math.cos(a) * 16;
    const ang = (Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI;
    svg.append(
      s('line', { x1: x0, y1: y0, x2: x1, y2: y1, stroke: 'var(--blue)', 'stroke-width': 7, 'stroke-linecap': 'round' }),
      s('path', { d: 'M0,-13 L18,0 L0,13z', fill: 'var(--blue)', transform: `translate(${x1},${y1}) rotate(${ang})` }),
      s('circle', { cx: x0, cy: y0, r: 13, fill: 'var(--blue)' }),
    );
  };
  const fromEvent = (e) => {
    const r = svg.getBoundingClientRect();
    const x = e.clientX - r.left - r.width / 2;
    const y = e.clientY - r.top - r.height / 2;
    let d = (Math.atan2(x, -y) * 180) / Math.PI;
    d = (Math.round(d / 5) * 5 + 360) % 360;
    if (d !== cur) {
      cur = d;
      draw();
      onchange(cur);
    }
  };
  let dragging = false;
  svg.addEventListener('pointerdown', (e) => {
    dragging = true;
    svg.setPointerCapture(e.pointerId);
    fromEvent(e);
  });
  svg.addEventListener('pointermove', (e) => dragging && fromEvent(e));
  svg.addEventListener('pointerup', () => (dragging = false));
  svg.addEventListener('pointercancel', () => (dragging = false));
  svg.addEventListener('keydown', (e) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 15 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -15 : 0;
    if (!step) return;
    e.preventDefault();
    cur = (cur + step + 360) % 360;
    draw();
    onchange(cur);
  });
  svg.set = (r, b) => {
    cur = r;
    brg = b;
    draw();
  };
  draw();
  return svg;
}

export function clockText(rel) {
  const hr = Math.round((((rel % 360) + 360) % 360) / 30) % 12 || 12;
  return `${hr} o'clock`;
}

/** Signed effect chip: "Wind +12". Longer = plays up. */
export function effectChip(label, m, U) {
  const v = Math.round(U.d(m));
  return h('span', { class: `chip ${v > 0 ? 'up' : v < 0 ? 'down' : ''}` }, label, h('b', v > 0 ? `+${v}` : v < 0 ? `−${-v}` : '0'));
}

/** "lands 4 short", "pin high", "lands 6 long" for a club's carry against the target. */
export function landsText(diffM, U) {
  const d = Math.round(U.d(diffM));
  if (Math.abs(d) <= 2) return 'pin high';
  return d < 0 ? `lands ${-d} short` : `lands ${d} long`;
}

export function aimText(aimM, U) {
  const a = Math.round(U.d(aimM));
  if (Math.abs(a) < 2) return 'Aim straight at it';
  return `Aim ${Math.abs(a)} ${U.dl} ${a > 0 ? 'right' : 'left'}`;
}

/** Club options around the choice, as bars against the target. */
export function optionsList(res, U) {
  const pool = res.options.filter((o) => o.carry > 0).sort((a, b) => a.club.stockCarry - b.club.stockCarry);
  const i = pool.findIndex((o) => o.club === res.best?.club);
  const pick = pool.slice(Math.max(0, i - 2), i + 3);
  if (!pick.length) return h('p', { class: 'mute' }, 'Add clubs to your bag to see options.');
  const maxC = Math.max(res.target, ...pick.map((o) => o.carry)) * 1.04;
  const minC = Math.min(res.target, ...pick.map((o) => o.carry)) * 0.9;
  const pct = (v) => `${(((v - minC) / (maxC - minC)) * 100).toFixed(1)}%`;
  return h(
    'div',
    { class: 'opts' },
    pick.reverse().map((o) => {
      const diff = o.carry - res.target;
      return h(
        'div',
        { class: `opt ${o.club === res.best?.club ? 'best' : ''}` },
        h('span', { class: 'c' }, o.club.short),
        h('div', { class: 'bar', 'aria-hidden': 'true' }, h('span', { style: { left: '0', width: pct(o.carry) } }), h('i', { style: { left: pct(res.target) } })),
        h('span', { class: 'd' }, `${Math.round(U.d(o.carry))} `, h('span', { class: 'mute small' }, `(${diff >= 0 ? '+' : '−'}${Math.abs(Math.round(U.d(diff)))})`)),
      );
    }),
    h('p', { class: 'small mute' }, `Carry today to the target's height, with this wind. The black mark is the target.`),
  );
}

/**
 * Conditions card: live/by-hand switch, live summary or manual steppers.
 * onchange() fires whenever the conditions change.
 */
export function conditionsCard(U, onchange) {
  const card = h('div', { class: 'card stack' });
  const render = () => {
    const st = cond.state();
    const c = cond.current();
    clear(card);
    card.append(
      h(
        'div',
        { class: 'row between' },
        h('h3', { style: { margin: 0 } }, 'Conditions'),
        segmented(
          'source',
          [
            ['live', 'Live'],
            ['manual', 'By hand'],
          ],
          st.mode,
          async (v) => {
            if (v === 'manual') {
              cond.copyLiveToManual();
              cond.setMode('manual');
              render();
              onchange();
            } else {
              await goLive(card, render, onchange);
            }
          },
          { small: true, label: 'Where conditions come from' },
        ),
      ),
    );
    if (st.mode === 'live' && c.source !== 'manual') {
      const w = c;
      card.append(
        h(
          'div',
          { class: 'kpis', style: { gridTemplateColumns: 'repeat(2,minmax(0,1fr))' } },
          kpi(`${Math.round(U.t(w.tempC))}${U.tl}`, 'Temperature'),
          kpi(`${Math.round(U.w(w.windMs))}`, `Wind ${U.wl} from ${compassPoint(w.windFromDeg)}`),
          kpi(`${Math.round(U.w(w.gustMs || 0))}`, `Gusts ${U.wl}`),
          kpi(`${Math.round(w.pressureHpa)}`, `Pressure hPa · ${Math.round(w.rhPct)}% humid`),
        ),
        h(
          'div',
          { class: 'row between' },
          h('span', { class: 'source' }, h('span', { class: `dot ${c.source === 'live' ? 'live' : 'old'}` }), `${c.source === 'live' ? 'Live' : 'Forecast for this hour'} from Open-Meteo, ${fmtAgo(Date.now() - c.at)}${describeCode(c.code) ? ` · ${describeCode(c.code)}` : ''}`),
          h('button', { class: 'btn small', onclick: () => goLive(card, render, onchange, true) }, 'Refresh'),
        ),
      );
    } else {
      if (st.mode === 'live') card.append(h('p', { class: 'small mute' }, 'No live weather yet: using the values below.'));
      const m = st.manual;
      const set = (patch) => {
        cond.setManual(patch);
        onchange();
      };
      card.append(
        h(
          'div',
          { class: 'grid2' },
          field('Temperature', stepper({ id: 'm-temp', value: Math.round(U.t(m.tempC)), min: U.tl === '°F' ? 14 : -10, max: U.tl === '°F' ? 110 : 43, step: 1, label: 'temperature', unit: U.tl, onchange: (v) => set({ tempC: U.tC(v) }) })),
          field('Wind speed', stepper({ id: 'm-wind', value: Math.round(U.w(m.windMs)), min: 0, max: 60, step: 1, label: 'wind speed', unit: U.wl, onchange: (v) => set({ windMs: U.wMs(v) }) })),
          field('Gusts (optional)', stepper({ id: 'm-gust', value: Math.round(U.w(m.gustMs || 0)), min: 0, max: 80, step: 1, label: 'gust speed', unit: U.wl, onchange: (v) => set({ gustMs: U.wMs(v) }) })),
          field('Course altitude', stepper({ id: 'm-alt', value: Math.round(U.e(m.altitudeM || 0) / 10) * 10, min: 0, max: U.el === 'ft' ? 12000 : 3600, step: U.el === 'ft' ? 50 : 10, label: 'altitude', unit: U.el, onchange: (v) => set({ altitudeM: U.eM(v) }) })),
          field('Humidity', stepper({ id: 'm-rh', value: Math.round(m.rhPct), min: 0, max: 100, step: 5, label: 'humidity', unit: '%', onchange: (v) => set({ rhPct: v }) })),
          field(
            'Wind from (compass)',
            h(
              'select',
              { id: 'm-dir', 'aria-label': 'Wind from', onchange: (e) => set({ windFromDeg: +e.target.value }) },
              ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'].map((p, i) => h('option', { value: i * 45, selected: Math.round(m.windFromDeg / 45) % 8 === i }, p)),
            ),
          ),
        ),
      );
    }
    const ex = store.settings().exposure;
    card.append(
      h('div', null, h('span', { class: 'field-label' }, 'Where you are standing'), segmented('exposure', [[1, 'Open'], [0.85, 'Some shelter'], [0.7, 'Sheltered']], ex, (v) => {
        store.saveSettings({ exposure: v });
        onchange();
      }, { small: true, label: 'Exposure to the wind' })),
      h('p', { class: 'hint' }, 'Forecast wind is for open ground. Among trees it is weaker: pick a shelter level, or set the wind by hand to what you feel.'),
    );
  };
  render();
  card.refresh = render;
  return card;
}

async function goLive(card, render, onchange, force = false) {
  const btns = card.querySelectorAll('button');
  btns.forEach((b) => (b.disabled = true));
  toast('Getting your position and the weather…');
  try {
    await cond.goLive({ force });
    toast('Live weather updated');
  } catch (e) {
    toast(`${e.message || 'Could not get live weather'}. Using values set by hand.`, 4000);
  }
  render();
  onchange();
}

function field(label, control) {
  return h('label', { class: 'fieldbox' }, h('span', { class: 'field-label' }, label), control);
}

export function kpi(v, k) {
  return h('div', { class: 'kpi' }, h('div', { class: 'v' }, v), h('div', { class: 'k' }, k));
}

export { shotWind, airState };

/** Strokes gained as text: +0.42, −1.10, 0.00. */
export function signed(v) {
  const r = Math.round(v * 100) / 100;
  return r > 0 ? `+${r.toFixed(2)}` : r < 0 ? `−${Math.abs(r).toFixed(2)}` : '0.00';
}
