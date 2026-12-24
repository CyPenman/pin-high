// Scorecard: setting up a round (tee, format, players), scoring each hole for up to four
// players, and the full card with Stableford points, ready to share.
import { h, clear, sheet, segmented, toast } from '../lib/ui.js';
import * as store from '../lib/store.js';
import * as rounds from '../lib/rounds.js';
import * as cc from '../lib/coursecard.js';
import { normRound, playerPH, received, cardTotals, playerStrokes, cardText, indexHistory, ME } from '../lib/score.js';
import { stableford, fmtIndex } from '../lib/whs.js';
import { shapeOf } from './shapes.js';

/** The player's index: the official one from Settings, else Pin High's estimate. */
export function myIndexGuess() {
  const s = store.settings();
  if (s.myIndex != null && Number.isFinite(s.myIndex)) return { index: s.myIndex, source: 'official' };
  const hist = indexHistory(store.rounds());
  const last = hist.filter((x) => x.index != null).pop();
  return last ? { index: last.index, source: 'estimate' } : { index: null, source: null };
}

const parseIndex = (v) => {
  const t = String(v).trim().replace('−', '-');
  if (!t) return null;
  const n = t.startsWith('+') ? -parseFloat(t.slice(1)) : parseFloat(t);
  return Number.isFinite(n) && n >= -10 && n <= 54 ? Math.round(n * 10) / 10 : NaN;
};

/**
 * Round set-up sheet. With a course, its card (par, stroke index, tees) is used; without one
 * the player names the course and picks 9 or 18 holes.
 * onStart(round) is called with the started round.
 */
export function setupRound({ course = null, onStart }) {
  const S = store.settings();
  const cardData = course ? cc.card(course) : null;
  let tees = cardData ? cardData.tees.slice() : [];
  let teeIdx = tees.length ? 0 : -1;
  let format = 'stableford';
  let mode = store.get('lastRoundMode', 'score');
  let nHoles = 18;
  const guess = myIndexGuess();
  const players = [{ id: ME, name: S.myName || 'You', index: guess.index }];

  sheet('New round', (close) => {
    const box = h('div', { class: 'stack' });
    const draw = () => {
      clear(box);
      if (!course) {
        const nm = h('input', { type: 'text', id: 'r-course', placeholder: 'Course name', 'aria-label': 'Course name', value: box.dataset.name || '' });
        nm.addEventListener('input', () => (box.dataset.name = nm.value));
        box.append(nm, segmented('holes', [[18, '18 holes'], [9, '9 holes']], nHoles, (v) => (nHoles = v), { label: 'Number of holes' }));
      } else {
        const miss = cc.missingSI(cardData.holes);
        box.append(h('p', { class: 'small mute' }, `${course.name}: ${cardData.holes.length} holes, par ${cardData.holes.reduce((a, x) => a + x.par, 0)}.`));
        if (miss.length) box.append(h('p', { class: 'small' }, `No stroke index on hole${miss.length > 1 ? 's' : ''} ${miss.slice(0, 8).join(', ')}${miss.length > 8 ? '…' : ''}. Set them with Edit on each hole so shots are given on the right holes.`));
      }
      // tee
      box.append(h('span', { class: 'field-label' }, 'Tee (course rating and slope, for handicaps)'));
      const teeOpts = [...tees.map((t, i) => [i, `${t.name} ${t.rating}/${t.slope}`]), [-1, 'Not rated']];
      box.append(segmented('tee', teeOpts, teeIdx, (v) => (teeIdx = v), { small: true, label: 'Tee' }));
      const tn = h('input', { type: 'text', id: 't-name', placeholder: 'Tee (e.g. Yellow)', 'aria-label': 'Tee name' });
      const tr = h('input', { type: 'text', id: 't-rating', inputMode: 'decimal', placeholder: 'Course rating, e.g. 70.1', 'aria-label': 'Course rating' });
      const ts = h('input', { type: 'text', id: 't-slope', inputMode: 'numeric', placeholder: 'Slope, e.g. 128', 'aria-label': 'Slope rating' });
      box.append(
        h('details', null, h('summary', { class: 'small' }, 'Add a tee from the scorecard'), h('div', { class: 'stack', style: { marginTop: '8px' } }, tn, tr, ts, h('button', {
          class: 'btn small',
          type: 'button',
          onclick: () => {
            const rating = parseFloat(tr.value);
            const slope = parseInt(ts.value, 10);
            if (!tn.value.trim() || !(rating > 50 && rating < 85) || !(slope >= 55 && slope <= 155)) {
              toast('Give the tee a name, a course rating (50–85) and a slope (55–155)', 3500);
              return;
            }
            const par = cardData ? cardData.holes.reduce((a, x) => a + x.par, 0) : nHoles === 9 ? 36 : 72;
            tees = [...tees, { name: tn.value.trim(), rating, slope, par }];
            teeIdx = tees.length - 1;
            if (course) cc.saveTees(course.id, tees);
            draw();
          },
        }, 'Save tee')), h('p', { class: 'hint' }, 'Both numbers are on the scorecard or the club’s website, by tee colour. Without them Pin High still scores Stableford, but can’t work out a handicap differential.')),
      );
      box.append(
        h('span', { class: 'field-label' }, 'Format'),
        segmented('format', [['stableford', 'Stableford'], ['stroke', 'Stroke play']], format, (v) => (format = v), { small: true, label: 'Format' }),
        h('span', { class: 'field-label' }, 'Your scoring'),
        segmented('mode', [['score', 'Scorecard'], ['shots', 'Track shots']], mode, (v) => (mode = v), { small: true, label: 'How you record' }),
        h('p', { class: 'hint' }, 'Scorecard: score, putts, fairway and penalties, a few taps a hole. Track shots: also one tap by your ball before each shot, and GPS records where you played from, for strokes gained and smart club distances.'),
        h('span', { class: 'field-label' }, 'Players (Handicap Index; a plus handicap as +1.2)'),
      );
      players.forEach((p, i) => {
        const nm = h('input', { type: 'text', id: `pl-name-${i}`, value: p.name, 'aria-label': `Player ${i + 1} name` });
        const ix = h('input', { type: 'text', id: `pl-index-${i}`, inputMode: 'decimal', value: p.index == null ? '' : fmtIndex(p.index), placeholder: 'Index', 'aria-label': `Player ${i + 1} handicap index` });
        nm.addEventListener('input', () => (p.name = nm.value));
        ix.addEventListener('change', () => {
          const v = parseIndex(ix.value);
          if (Number.isNaN(v)) {
            toast('A Handicap Index is between +10.0 and 54.0', 3000);
            ix.value = p.index == null ? '' : fmtIndex(p.index);
          } else p.index = v;
        });
        box.append(
          h(
            'div',
            { class: 'player-row' },
            nm,
            ix,
            i > 0
              ? h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Remove ${p.name || 'player'}`, onclick: () => (players.splice(i, 1), draw()) }, '✕')
              : h('span'),
          ),
        );
      });
      if (players[0].index != null && guess.source === 'estimate') box.append(h('p', { class: 'hint' }, `Your index ${fmtIndex(players[0].index)} is Pin High’s estimate from your rounds. Put your official one in Settings to use that instead.`));
      if (players.length < 4) box.append(h('button', { class: 'btn small', type: 'button', onclick: () => (players.push({ id: `p${Date.now().toString(36)}${players.length}`, name: `Player ${players.length + 1}`, index: null }), draw()) }, '+ Add a player'));
      box.append(
        h(
          'button',
          {
            class: 'btn pri',
            type: 'button',
            onclick: () => {
              const ps = players.map((p, i) => ({ ...p, name: (p.name || '').trim() || (i ? `Player ${i + 1}` : 'You') }));
              if (ps[0].name !== S.myName) store.saveSettings({ myName: ps[0].name });
              const holes = course ? cardData.holes : Array.from({ length: nHoles }, (_, i) => ({ number: i + 1, par: 4, si: null }));
              const tee = teeIdx >= 0 ? tees[teeIdx] : null;
              store.set('lastRoundMode', mode);
              const r = rounds.start({ courseId: course ? course.id : null, courseName: course ? course.name : (box.dataset.name || '').trim() || 'Round', holes, tee, format, mode, players: ps });
              close();
              onStart(r);
            },
          },
          'Start round',
        ),
      );
    };
    draw();
    return box;
  });
}

/** Par and stroke index for a hole of the active round (saved to the course for next time). */
export function editHole(r, hole, redraw) {
  sheet(`Hole ${hole.number}`, (close) => {
    let par = hole.par;
    let si = hole.si || null;
    const siIn = h('input', { type: 'number', id: 'eh-si', inputMode: 'numeric', min: 1, max: 18, value: si ?? '', 'aria-label': 'Stroke index', style: { maxWidth: '120px' } });
    return h(
      'div',
      { class: 'stack' },
      h('span', { class: 'field-label' }, 'Par'),
      segmented('par', [[3, '3'], [4, '4'], [5, '5'], [6, '6']], par, (v) => (par = v), { label: 'Par' }),
      h('label', null, h('span', { class: 'field-label' }, 'Stroke index (1 = hardest hole), from the scorecard'), siIn),
      h(
        'button',
        {
          class: 'btn pri',
          type: 'button',
          onclick: () => {
            const v = parseInt(siIn.value, 10);
            si = v >= 1 && v <= 18 ? v : null;
            const act = rounds.active();
            const hh = rounds.hole(act, hole.number);
            hh.par = par;
            hh.si = si;
            rounds.saveActive(act);
            if (r.courseId) cc.saveHole(r.courseId, hole.number, { par, si });
            close();
            redraw();
          },
        },
        'Save',
      ),
      r.courseId ? h('p', { class: 'hint' }, 'Saved to this course too, for next time.') : null,
    );
  });
}

/** The full card: holes across, players down, with Out/In/Total and Stableford points. */
export function cardSheet(raw) {
  const r = normRound(raw);
  const totals = cardTotals(r);
  const nine = (from, to) => r.holes.filter((x) => x.number >= from && x.number <= to);
  const halves = r.holes.length > 9 ? [nine(1, 9), nine(10, 18)] : [r.holes];
  const sum = (hs, f) => hs.reduce((a, x) => a + (f(x) || 0), 0);
  const cellFor = (p, x) => {
    const st = playerStrokes(r, x, p.id);
    const ph = playerPH(r, p);
    const rec = received(r, x, ph);
    const cls = st == null || st === 0 ? '' : st < x.par ? 'under' : st > x.par ? 'over' : '';
    return h('td', { class: cls }, h('span', { class: `cs ${shapeOf(st, x.par)}` }, st == null ? '' : st === 0 ? 'P' : String(st)), rec > 0 ? h('sup', '•'.repeat(rec)) : null);
  };
  const ptsFor = (p, x) => {
    const st = playerStrokes(r, x, p.id);
    const ph = playerPH(r, p);
    return st == null || ph == null ? null : stableford(st, x.par, received(r, x, ph));
  };
  const head = h('tr', null, h('th', { class: 'name' }, 'Hole'));
  const parRow = h('tr', null, h('td', { class: 'name' }, 'Par'));
  const siRow = h('tr', { class: 'si' }, h('td', { class: 'name' }, 'SI'));
  const pRows = r.players.map((p) => [h('tr', null, h('td', { class: 'name' }, p.name)), h('tr', { class: 'ptsrow' }, h('td', { class: 'name' }, 'pts'))]);
  halves.forEach((hs, hi) => {
    for (const x of hs) {
      head.append(h('th', String(x.number)));
      parRow.append(h('td', String(x.par)));
      siRow.append(h('td', x.si ? String(x.si) : ''));
      r.players.forEach((p, i) => {
        pRows[i][0].append(cellFor(p, x));
        const pt = ptsFor(p, x);
        pRows[i][1].append(h('td', pt == null ? '' : String(pt)));
      });
    }
    const lab = halves.length > 1 ? (hi === 0 ? 'Out' : 'In') : 'Tot';
    head.append(h('th', lab));
    parRow.append(h('td', { class: 'tot' }, String(sum(hs, (x) => x.par))));
    siRow.append(h('td'));
    r.players.forEach((p, i) => {
      pRows[i][0].append(h('td', { class: 'tot' }, String(sum(hs, (x) => playerStrokes(r, x, p.id)))));
      pRows[i][1].append(h('td', { class: 'tot' }, String(sum(hs, (x) => ptsFor(p, x)))));
    });
  });
  if (halves.length > 1) {
    head.append(h('th', 'Tot'));
    parRow.append(h('td', { class: 'tot' }, String(sum(r.holes, (x) => x.par))));
    siRow.append(h('td'));
    r.players.forEach((p, i) => {
      pRows[i][0].append(h('td', { class: 'tot' }, String(sum(r.holes, (x) => playerStrokes(r, x, p.id)))));
      pRows[i][1].append(h('td', { class: 'tot' }, String(sum(r.holes, (x) => ptsFor(p, x)))));
    });
  }
  const share = async () => {
    const text = cardText(r);
    try {
      if (navigator.share) {
        await navigator.share({ title: `${r.courseName} scorecard`, text });
        return;
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return;
    }
    try {
      await navigator.clipboard.writeText(text);
      toast('Scorecard copied: paste it into a message');
    } catch {
      toast('Sharing is blocked here', 3000);
    }
  };
  sheet(
    `${r.courseName}${r.tee?.name ? ` · ${r.tee.name}` : ''}`,
    h(
      'div',
      { class: 'stack' },
      h(
        'div',
        { class: 'kpis' },
        totals.map((t) =>
          h(
            'div',
            { class: 'kpi' },
            h('div', { class: 'v' }, r.format === 'stableford' && t.ph != null ? `${t.points} pts` : t.gross != null ? String(t.gross) : '–'),
            h('div', { class: 'k' }, `${t.player.name}${t.gross != null && t.holes ? ` · ${t.gross} gross` : ''}${t.ph != null ? ` · plays off ${t.ph < 0 ? `+${-t.ph}` : t.ph}` : ''}`),
          ),
        ),
      ),
      h('div', { class: 'scroll' }, h('table', { class: 'card-table' }, h('thead', null, head), h('tbody', null, parRow, siRow, pRows.flat()))),
      h('p', { class: 'hint' }, 'Circles: under par (two for an eagle). Squares: over par (two for double bogey or worse). Dots are strokes received; P is a pick-up.'),
      h('div', { class: 'row' }, h('button', { class: 'btn pri', type: 'button', onclick: share }, 'Share card')),
    ),
    { wide: true },
  );
}

