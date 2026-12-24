// Shot logger for strokes gained: one tap per stroke, each recorded from where it was played.
import { h, clear, stepper, toast } from '../lib/ui.js';
import * as rounds from '../lib/rounds.js';
import { LIES, holeSG } from '../lib/sg.js';
import { YD, FT } from '../lib/flight.js';

/**
 * @param {HTMLElement} el
 * @param {{number:number, U:object, autoDistM?:() => number|null, onHoled?:() => void, onChange?:() => void}} o
 */
export function logger(el, o) {
  const { U } = o;
  let lie = null;
  let distM = null;
  let edited = false;

  const draw = () => {
    const r = rounds.active();
    clear(el);
    if (!r) return;
    const hole = rounds.hole(r, o.number);
    if (!hole) return;
    const strokes = hole.shots.length + hole.shots.reduce((a, s) => a + (s.penalty || 0), 0);
    const total = r.holes.reduce((a, x) => a + (x.done ? x.shots.length + x.shots.reduce((b, s) => b + (s.penalty || 0), 0) - x.par : 0), 0);
    el.append(
      h('div', { class: 'row between' }, h('h3', { style: { margin: 0 } }, `Hole ${hole.number} · par ${hole.par}`), h('span', { class: 'mute small' }, `Round: ${total === 0 ? 'level' : total > 0 ? `+${total}` : total}`)),
    );
    const sg = hole.done ? holeSG(hole) : null;
    if (hole.shots.length) {
      el.append(
        h(
          'div',
          { class: 'shots' },
          hole.shots.map((s, i) =>
            h(
              'div',
              null,
              h('span', `${i + 1}. ${lieName(s.lie)} · ${fmtDist(s, U)}${s.penalty ? ` · +${s.penalty} penalty` : ''}`),
              sg ? h('b', { class: 'num' }, signed(sg[i].sg)) : null,
            ),
          ),
        ),
      );
    }
    if (hole.done) {
      const diff = strokes - hole.par;
      el.append(
        h('p', null, h('b', `Holed in ${strokes}`), ` (${diff === 0 ? 'par' : diff === -1 ? 'birdie' : diff === 1 ? 'bogey' : diff < 0 ? `${diff}` : `+${diff}`}). Strokes gained on the hole: `, h('b', signed(sg.reduce((a, s) => a + s.sg, 0)))),
        h(
          'div',
          { class: 'row' },
          h(
            'button',
            {
              class: 'btn small',
              onclick: () => {
                hole.done = false;
                rounds.saveActive(r);
                draw();
                o.onChange?.();
              },
            },
            'Reopen hole',
          ),
          o.onHoled ? h('button', { class: 'btn small pri', onclick: () => o.onHoled() }, 'Next hole') : null,
        ),
      );
      return;
    }

    // what the next stroke is played from
    const prev = hole.shots[hole.shots.length - 1];
    if (!lie) lie = !prev ? 'tee' : prev.lie === 'green' ? 'green' : 'fairway';
    const auto = o.autoDistM ? o.autoDistM() : null;
    if (!edited) {
      if (lie === 'green') distM = prev && prev.lie === 'green' ? Math.max(FT, prev.distM * 0.15) : auto != null && auto < 40 * YD ? auto : 20 * FT;
      else distM = auto ?? (prev ? prev.distM * 0.35 : 380 * YD);
    }
    const onGreen = lie === 'green';
    const dStep = stepper({
      id: `log-d-${hole.number}`,
      value: onGreen ? Math.round(distM / FT) : Math.round(U.d(distM)),
      min: onGreen ? 1 : 1,
      max: onGreen ? 150 : 650,
      step: 1,
      label: onGreen ? 'putt length' : 'distance to the hole',
      unit: onGreen ? 'ft' : U.dl,
      onchange: (v) => {
        distM = onGreen ? v * FT : U.dM(v);
        edited = true;
      },
    });
    dStep.classList.add('sm');
    const add = (holed) => {
      if (!(distM > 0)) return;
      hole.shots.push({ lie, distM, t: Date.now() });
      if (holed) hole.done = true;
      rounds.saveActive(r);
      // next stroke: off the green stays put by default
      lie = holed ? null : lie === 'green' ? 'green' : null;
      edited = false;
      draw();
      o.onChange?.();
      if (holed) toast(`Hole ${hole.number}: ${hole.shots.length + hole.shots.reduce((a, s) => a + (s.penalty || 0), 0)}`);
    };
    el.append(
      h('span', { class: 'field-label' }, `Stroke ${hole.shots.length + 1} is played from`),
      h(
        'div',
        { class: 'lies' },
        LIES.map(([k, label]) =>
          h(
            'button',
            {
              type: 'button',
              'aria-pressed': String(k === lie),
              onclick: () => {
                if (k === lie) return;
                lie = k;
                edited = false;
                draw();
              },
            },
            label,
          ),
        ),
      ),
      h('span', { class: 'field-label', style: { marginTop: '8px' } }, onGreen ? 'Putt length (pace it out: one big step ≈ 3 ft)' : 'Distance to the hole'),
      auto != null && !onGreen ? h('div', { class: 'row', style: { flexWrap: 'nowrap' } }, h('div', { style: { flex: '1' } }, dStep), h('button', { class: 'btn small', onclick: () => ((edited = false), draw()) }, 'Use GPS')) : dStep,
      h(
        'div',
        { class: 'row', style: { marginTop: '10px' } },
        h('button', { class: 'btn pri', onclick: () => add(false) }, onGreen ? 'Putt missed' : 'Hit it'),
        h('button', { class: 'btn flag', onclick: () => add(true) }, 'Holed it'),
        prev
          ? h(
              'button',
              {
                class: 'btn small',
                onclick: () => {
                  prev.penalty = (prev.penalty || 0) + 1;
                  rounds.saveActive(r);
                  toast(`Penalty stroke added to shot ${hole.shots.length}`);
                  draw();
                },
              },
              '+1 penalty',
            )
          : null,
        prev
          ? h(
              'button',
              {
                class: 'btn small ghost',
                onclick: () => {
                  hole.shots.pop();
                  rounds.saveActive(r);
                  lie = null;
                  edited = false;
                  draw();
                  o.onChange?.();
                },
              },
              'Undo',
            )
          : null,
      ),
      h('p', { class: 'hint' }, 'Log each stroke from where you play it: pick the lie, check the distance, then tap Hit it. Tap Holed it for the one that goes in. Water or out of bounds: add a penalty, then log the next stroke from where you drop.'),
    );
  };
  draw();
  return { redraw: draw, setLie: (l) => ((lie = l), draw()) };
}

function lieName(l) {
  return (LIES.find((x) => x[0] === l) || [l, l])[1];
}
function fmtDist(s, U) {
  return s.lie === 'green' ? `${Math.round(s.distM / FT)} ft` : `${Math.round(U.d(s.distM))} ${U.dl}`;
}
export function signed(v) {
  const r = Math.round(v * 100) / 100;
  return r > 0 ? `+${r.toFixed(2)}` : r < 0 ? `−${Math.abs(r).toFixed(2)}` : '0.00';
}
