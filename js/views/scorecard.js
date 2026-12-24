// Scorecard: setting up a round (tee, format, players), scoring each hole for up to four
// players, and the full card with Stableford points, ready to share.
import { h, clear, sheet, segmented, toast } from '../lib/ui.js';
import * as store from '../lib/store.js';
import * as rounds from '../lib/rounds.js';
import * as cc from '../lib/coursecard.js';
import { normRound, playerPH, received, myHole, cardTotals, playerStrokes, cardText, indexHistory, ME } from '../lib/score.js';
import { stableford, fmtIndex } from '../lib/whs.js';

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
  let mode = 'score';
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
        segmented('mode', [['score', 'Scores only'], ['shots', 'Every shot']], mode, (v) => (mode = v), { small: true, label: 'How you record' }),
        h('p', { class: 'hint' }, 'Every shot: log each stroke (GPS fills the distance) for strokes gained and smart club distances. Scores only: strokes, putts and fairway, like a paper card.'),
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

/** Dots for the strokes a player gets on a hole. */
function dots(n) {
  if (!n) return '';
  return n > 0 ? '•'.repeat(n) : '−'.repeat(-n);
}

/**
 * Score entry for one hole of the active round.
 * @param {HTMLElement} el
 * @param {{number:number, U:object, onPrev?:Function, onNext?:Function, onChange?:Function, shotLogger?:(box:HTMLElement)=>void}} o
 */
export function holeScore(el, o) {
  const draw = () => {
    const raw = rounds.active();
    clear(el);
    if (!raw) return;
    const r = normRound(raw);
    const hole = rounds.hole(r, o.number);
    if (!hole) return;
    hole.scores = hole.scores || {};
    const save = () => {
      // keep the hole marked done once I have a score
      hole.done = r.mode === 'shots' ? hole.done : hole.scores[ME]?.strokes != null;
      rounds.saveActive(r);
      draw();
      o.onChange?.();
    };
    const lenTxt = hole.lengthM ? ` · ${Math.round(o.U.d(hole.lengthM))} ${o.U.dl}` : '';
    el.append(
      h(
        'div',
        { class: 'row between' },
        h('h3', { style: { margin: 0 } }, `Hole ${hole.number} · par ${hole.par}${hole.si ? ` · SI ${hole.si}` : ''}${lenTxt}`),
        h('button', { class: 'btn small ghost', type: 'button', onclick: () => editHole(r, hole, draw) }, 'Edit'),
      ),
    );
    const totals = cardTotals(r);
    for (const p of r.players) {
      const ph = playerPH(r, p);
      const rec = received(r, hole, ph);
      const mine = p.id === ME;
      const tracked = mine && r.mode === 'shots';
      const st = playerStrokes(r, hole, p.id);
      const pts = st != null && ph != null ? stableford(st, hole.par, rec) : null;
      const set = (v) => {
        hole.scores[p.id] = { ...(hole.scores[p.id] || {}), strokes: v };
        save();
      };
      const tot = totals.find((t) => t.player.id === p.id);
      const head = h(
        'div',
        { class: 'row between' },
        h('span', null, h('b', p.name), ' ', h('span', { class: 'dots', title: `${rec} shot${Math.abs(rec) === 1 ? '' : 's'} on this hole` }, dots(rec)), h('span', { class: 'small mute' }, ph == null ? '' : ` · plays off ${ph < 0 ? `+${-ph}` : ph}`)),
        h('span', { class: 'small mute' }, r.format === 'stableford' && ph != null ? `Total ${tot.points} pts` : tot.gross != null && tot.holes ? `Total ${tot.gross} (${tot.toPar > 0 ? '+' : ''}${tot.toPar === 0 ? 'level' : tot.toPar})` : ''),
      );
      let control;
      if (tracked) {
        control = h('div', { class: 'score-line' }, h('span', { class: 'score-num num' }, st == null ? '–' : String(st)), h('span', { class: 'small mute' }, 'from your shots below'));
      } else {
        control = h(
          'div',
          { class: 'score-line' },
          h('button', { class: 'sbtn', type: 'button', 'aria-label': `One fewer for ${p.name}`, onclick: () => set(st == null ? hole.par - 1 : Math.max(1, st - 1)) }, '−'),
          h('span', { class: `score-num num ${st == null ? 'mute' : st < hole.par ? 'under' : st > hole.par ? 'over' : ''}`, 'aria-live': 'polite' }, st == null ? '–' : st === 0 ? 'P' : String(st)),
          h('button', { class: 'sbtn', type: 'button', 'aria-label': `One more for ${p.name}`, onclick: () => set(st == null ? hole.par : st + 1) }, '+'),
          h('span', { class: 'pts' }, pts == null ? '' : `${pts} pt${pts === 1 ? '' : 's'}`),
          h('button', { class: 'btn small ghost', type: 'button', onclick: () => set(st === 0 ? null : 0), title: 'Picked up: no score on this hole' }, st === 0 ? 'Undo' : 'Pick up'),
        );
      }
      const block = h('div', { class: 'player-score' }, head, control);
      if (mine && !tracked) {
        const m = hole.scores[ME] || {};
        const setM = (patch) => {
          hole.scores[ME] = { ...m, ...patch };
          save();
        };
        block.append(
          h(
            'div',
            { class: 'mine' },
            h('div', { class: 'score-line small-line' }, h('span', { class: 'lab' }, 'Putts'), h('button', { class: 'sbtn sm', type: 'button', 'aria-label': 'One fewer putt', onclick: () => setM({ putts: Math.max(0, (m.putts ?? 2) - 1) }) }, '−'), h('span', { class: 'score-num sm num' }, m.putts == null ? '–' : String(m.putts)), h('button', { class: 'sbtn sm', type: 'button', 'aria-label': 'One more putt', onclick: () => setM({ putts: m.putts == null ? 2 : m.putts + 1 }) }, '+')),
            hole.par >= 4
              ? h('div', { class: 'score-line small-line' }, h('span', { class: 'lab' }, 'Tee shot'), segmented(`fw-${hole.number}`, [['left', '← Left'], ['hit', 'Fairway'], ['right', 'Right →']], m.fairway ?? null, (v) => setM({ fairway: m.fairway === v ? null : v }), { small: true, label: 'Fairway' }))
              : null,
            h(
              'div',
              { class: 'score-line small-line' },
              h('span', { class: 'lab' }, 'Penalties'),
              h('button', { class: 'sbtn sm', type: 'button', 'aria-label': 'One fewer penalty', onclick: () => setM({ penalties: Math.max(0, (m.penalties || 0) - 1) }) }, '−'),
              h('span', { class: 'score-num sm num' }, String(m.penalties || 0)),
              h('button', { class: 'sbtn sm', type: 'button', 'aria-label': 'One more penalty', onclick: () => setM({ penalties: (m.penalties || 0) + 1 }) }, '+'),
            ),
            h('div', { class: 'score-line small-line' }, h('button', { class: `btn small ${m.sand ? 'pri' : ''}`, type: 'button', 'aria-pressed': String(!!m.sand), onclick: () => setM({ sand: !m.sand }) }, m.sand ? 'Played from a greenside bunker ✓' : 'Played from a greenside bunker?')),
          ),
        );
      }
      el.append(block);
    }
    if (r.mode === 'shots' && o.shotLogger) {
      const lb = h('div', { class: 'stack' });
      el.append(lb);
      o.shotLogger(lb);
    }
    el.append(
      h(
        'div',
        { class: 'row between', style: { marginTop: '6px' } },
        h('button', { class: 'btn small', type: 'button', disabled: !o.onPrev, onclick: () => o.onPrev?.() }, '‹ Prev'),
        h('button', { class: 'btn small', type: 'button', onclick: () => cardSheet(normRound(rounds.active())) }, 'Card'),
        h('button', { class: 'btn small pri', type: 'button', disabled: !o.onNext, onclick: () => o.onNext?.() }, 'Next ›'),
      ),
    );
  };
  draw();
  return { redraw: draw };
}

function editHole(r, hole, redraw) {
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
    return h('td', { class: cls }, st == null ? '' : st === 0 ? 'P' : String(st), rec > 0 ? h('sup', dots(rec)) : null);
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
      h('p', { class: 'hint' }, 'Dots are strokes received. P is a pick-up. Green: under par; red: over.'),
      h('div', { class: 'row' }, h('button', { class: 'btn pri', type: 'button', onclick: share }, 'Share card')),
    ),
    { wide: true },
  );
}

export { myHole };
