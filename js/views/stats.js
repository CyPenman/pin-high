// Rounds: strokes gained by part of the game, the trend, what to practise, and the scorecards.
import { h, s, clear, sheet, ask, toast } from '../lib/ui.js';
import * as store from '../lib/store.js';
import * as rounds from '../lib/rounds.js';
import { makeUnits } from '../lib/units.js';
import { summary, roundSG, CATS } from '../lib/sg.js';
import { logger, signed } from './roundlog.js';
import { setupRound, holeScore, cardSheet, myIndexGuess } from './scorecard.js';
import { normRound, myStats, indexHistory, cardTotals, myDifferential, ME } from '../lib/score.js';
import { fmtIndex } from '../lib/whs.js';

export function render(root) {
  const U = makeUnits(store.settings().units);
  const act = rounds.active();
  if (act && !act.courseId) return manualRound(root, U);

  const all = store.rounds().map(normRound);
  const st = myStats(all);
  const sm = summary(all); // strokes gained, from rounds with shots
  const hist = indexHistory(all);
  const guess = myIndexGuess();
  const hero = h('section', { class: 'hero' });
  const body = h('div', { class: 'wrap section stack' });
  root.append(hero, body);

  const lastIdx = hist.filter((x) => x.index != null).pop();
  hero.append(
    h(
      'div',
      { class: 'wrap stack', style: { paddingTop: '10px' } },
      h('h1', st.rounds ? (guess.index != null ? `Handicap ${fmtIndex(guess.index)}` : 'Your rounds') : 'Your rounds'),
      h(
        'p',
        { class: 'sub' },
        !st.rounds
          ? 'Score rounds for you and up to three partners, follow your handicap, and see your stats: fairways, greens, putts, scrambling. Log every shot as well and you get strokes gained.'
          : guess.source === 'official'
            ? `Your official Handicap Index, from Settings.${lastIdx ? ` Pin High’s own estimate from your rounds: ${fmtIndex(lastIdx.index)}.` : ''}`
            : guess.source === 'estimate'
              ? `Pin High’s estimate from ${hist.length} rated round${hist.length > 1 ? 's' : ''}, worked out the World Handicap System way. Your official index comes from your club and England Golf.`
              : `${st.rounds} round${st.rounds > 1 ? 's' : ''} so far. Play three 18-hole rounds on a rated tee (course rating and slope) for a handicap estimate.`,
      ),
      act ? h('div', { class: 'banner', style: { color: 'var(--ink)' } }, h('span', `Round in progress at ${act.courseName}.`), h('a', { class: 'btn small pri', href: '#course' }, 'Continue')) : null,
      h('div', { class: 'row' }, h('a', { class: 'btn flag', href: '#course' }, 'Play a round'), h('button', { class: 'btn ghost', style: { color: 'var(--deep-ink)', borderColor: 'rgba(255,255,255,.3)' }, onclick: () => setupRound({ onStart: rerender }) }, 'Score a round by hand')),
    ),
  );

  if (!st.rounds) {
    body.append(
      h('div', { class: 'card stack' }, h('h3', 'See it first'), h('p', { class: 'small' }, 'Load three made-up rounds of a 12-handicapper, shot by shot, to see the stats, the handicap card and strokes gained. Delete them whenever you like.'), h('button', { class: 'btn', onclick: () => loadSamples() }, 'Load sample rounds')),
    );
    return;
  }

  body.append(statsCard(st), handicapCard(hist, guess));
  if (sm.rounds) {
    const max = Math.max(1, ...Object.values(sm.cat18).map(Math.abs));
    body.append(
      h(
        'div',
        { class: 'grid2' },
        h(
          'div',
          { class: 'card stack' },
          h('h3', `Strokes gained: ${headline(sm).toLowerCase()}`),
          h(
            'div',
            { class: 'sgbars' },
            CATS.map(([k, label]) => {
              const v = sm.cat18[k];
              const w = (Math.abs(v) / max) * 50;
              return h('div', { class: 'sgbar' }, h('span', label), h('div', { class: 'track' }, h('i', { class: 'zero' }), h('span', { class: v < 0 ? 'neg' : 'pos', style: v < 0 ? { right: '50%', width: `${w}%` } : { left: '50%', width: `${w}%` } })), h('span', { class: 'v' }, signed(v)));
            }),
          ),
          h('p', { class: 'hint' }, `Per 18 holes against PGA Tour averages, from ${sm.rounds} round${sm.rounds > 1 ? 's' : ''} logged shot by shot. Off the tee is drives on par 4s and 5s; around the green is anything within 50 yards that is not a putt.`),
        ),
        trendCard(sm),
      ),
      prioritiesCard(sm),
    );
  }
  body.append(
    roundsCard(all, U, rerender),
    all.some((r) => r.sample) ? h('div', { class: 'row' }, h('button', { class: 'btn ghost', onclick: () => removeSamples() }, 'Remove sample rounds')) : null,
  );

  function loadSamples() {
    for (const seed of [3, 7, 11]) store.saveRound(rounds.sampleRound(seed));
    toast('Three sample rounds loaded');
    rerender();
  }
  function removeSamples() {
    for (const r of store.rounds()) if (r.sample) store.deleteRound(r.id);
    rerender();
  }
  function rerender() {
    clear(root);
    render(root);
  }
}

const pct = (v) => (v == null ? '–' : `${Math.round(v)}%`);
const one = (v) => (v == null ? '–' : v.toFixed(1));

function statsCard(st) {
  const d = st.dist;
  const tot = Object.values(d).reduce((a, b) => a + b, 0) || 1;
  const segs = [
    ['eagle', 'Eagle+', '#1f7a4d'],
    ['birdie', 'Birdie', '#2f9e5b'],
    ['par', 'Par', '#9fcf86'],
    ['bogey', 'Bogey', '#f1c453'],
    ['double', 'Double', '#e8833a'],
    ['worse', 'Worse', '#d7263d'],
  ];
  const fwMiss = st.fwLeft + st.fwRight;
  return h(
    'div',
    { class: 'card stack' },
    h('h3', 'Your stats'),
    h(
      'div',
      { class: 'kpis' },
      kpi(st.avgGross == null ? '–' : one(st.avgGross), st.best != null ? `Scoring average (best ${st.best})` : 'Scoring average'),
      kpi(st.avgPoints == null ? '–' : one(st.avgPoints), 'Stableford points'),
      kpi(pct(st.fwPct), fwMiss ? `Fairways (misses ${Math.round((100 * st.fwLeft) / fwMiss)}% left)` : 'Fairways hit'),
      kpi(pct(st.girPct), 'Greens in regulation'),
      kpi(one(st.putts18), `Putts per round${st.puttsPerGir ? ` (${st.puttsPerGir.toFixed(2)} per GIR)` : ''}`),
      kpi(pct(st.scramblePct), 'Scrambling'),
      kpi(pct(st.sandPct), 'Sand saves'),
      kpi(one(st.threePutts18), 'Three-putts per round'),
    ),
    h('span', { class: 'field-label' }, 'Scoring by par'),
    h(
      'div',
      { class: 'kpis' },
      [3, 4, 5].map((p) => kpi(st.parAvg[p] == null ? '–' : st.parAvg[p].toFixed(2), `Par ${p}s${st.parAvg[p] != null ? ` (${st.parAvg[p] - p >= 0 ? '+' : ''}${(st.parAvg[p] - p).toFixed(2)})` : ''}`)),
      kpi(one(st.penalties18), 'Penalties per round'),
    ),
    h('span', { class: 'field-label' }, `Every hole, ${st.holes} played`),
    h('div', { class: 'distbar', role: 'img', 'aria-label': segs.map(([k, l]) => `${l} ${d[k]}`).join(', ') }, segs.map(([k, , c]) => (d[k] ? h('span', { style: { width: `${(100 * d[k]) / tot}%`, background: c }, title: `${d[k]}` }) : null))),
    h('div', { class: 'distkey' }, segs.map(([k, l, c]) => h('span', null, h('i', { style: { background: c } }), `${l} ${Math.round((100 * d[k]) / tot)}%`))),
    h('p', { class: 'hint' }, 'Greens in regulation and scrambling come from strokes and putts; sand saves count holes from a greenside bunker finished in par or better.'),
  );
}

function handicapCard(hist, guess) {
  const svg = s('svg', { class: 'spark', role: 'img', 'aria-label': 'Handicap estimate after each rated round' });
  const pts = hist.slice(-20);
  const draw = () => {
    const W = svg.clientWidth || 320;
    const H = svg.clientHeight || 120;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    clear(svg);
    if (!pts.length) return;
    const vals = pts.flatMap((p) => [p.diff, p.index].filter((v) => v != null));
    const lo = Math.floor(Math.min(...vals) - 1);
    const hi = Math.ceil(Math.max(...vals) + 1);
    const X = (i) => 14 + (i * (W - 28)) / Math.max(1, pts.length - 1);
    const Y = (v) => 8 + ((hi - v) / (hi - lo || 1)) * (H - 26);
    pts.forEach((p, i) => svg.append(s('circle', { cx: X(i), cy: Y(p.diff), r: 4, fill: 'var(--mute)', opacity: 0.55 })));
    const line = pts.map((p, i) => [i, p.index]).filter(([, v]) => v != null);
    if (line.length) svg.append(s('path', { d: line.map(([i, v], k) => `${k ? 'L' : 'M'}${X(i)},${Y(v)}`).join(''), stroke: 'var(--deep2)', 'stroke-width': 3, fill: 'none' }));
    const last = line[line.length - 1];
    if (last) svg.append(s('text', { x: Math.min(W - 4, X(last[0]) + 4), y: Y(last[1]) - 8, 'text-anchor': 'end', style: 'font:700 14px Barlow,sans-serif;fill:var(--ink)' }, fmtIndex(last[1])));
    svg.append(s('text', { x: 4, y: H - 4, style: 'font:12px Barlow,sans-serif;fill:var(--mute)' }, `${lo}–${hi}`));
  };
  const ro = new ResizeObserver(draw);
  ro.observe(svg);
  return h(
    'div',
    { class: 'card stack' },
    h('div', { class: 'row between' }, h('h3', { style: { margin: 0 } }, 'Handicap'), h('a', { class: 'btn small', href: '#prefs' }, guess.source === 'official' ? 'Update index' : 'Enter official index')),
    hist.length
      ? svg
      : h('p', { class: 'small' }, 'No rated 18-hole rounds yet. When you start a round, add the tee’s course rating and slope from the scorecard; after three rounds Pin High estimates your index.'),
    hist.length ? h('p', { class: 'hint' }, `Line: estimated Handicap Index after each round. Dots: that round’s score differential. ${hist.length} rated round${hist.length > 1 ? 's' : ''}; the best 8 of your last 20 count. An estimate only: no playing-conditions adjustment or caps.`) : null,
  );
}

function headline(sm) {
  const worst = Object.entries(sm.cat18).sort((a, b) => a[1] - b[1])[0];
  const name = Object.fromEntries(CATS)[worst[0]];
  return `${name} costs you the most`;
}

function kpi(v, k) {
  return h('div', { class: 'kpi' }, h('div', { class: 'v' }, String(v)), h('div', { class: 'k' }, k));
}

function trendCard(sm) {
  const svg = s('svg', { class: 'spark', role: 'img', 'aria-label': 'Strokes gained per round, oldest to newest' });
  const list = sm.perRound.slice().sort((a, b) => a.date.localeCompare(b.date)).slice(-12);
  const draw = () => {
    const W = svg.clientWidth || 320;
    const H = svg.clientHeight || 120;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    clear(svg);
    const vals = list.map((r) => (r.total * 18) / r.holesPlayed);
    const m = Math.max(2, ...vals.map(Math.abs));
    const zero = vals.every((v) => v <= 0) ? 14 : H / 2;
    const scale = vals.every((v) => v <= 0) ? (H - zero - 16) / m : (H / 2 - 16) / m;
    const bw = Math.min(36, (W - 10) / Math.max(1, vals.length) - 6);
    svg.append(s('line', { x1: 0, x2: W, y1: zero, y2: zero, stroke: 'var(--mute)', 'stroke-width': 1 }));
    vals.forEach((v, i) => {
      const x = 5 + i * (bw + 6);
      const hgt = Math.abs(v) * scale;
      svg.append(s('rect', { x, y: v < 0 ? zero : zero - hgt, width: bw, height: Math.max(1, hgt), rx: 4, fill: v < 0 ? 'var(--red)' : '#2f9e5b', opacity: i === vals.length - 1 ? 1 : 0.7 }));
      svg.append(s('text', { x: x + bw / 2, y: v < 0 ? Math.min(H - 2, zero + hgt + 13) : zero - hgt - 4, 'text-anchor': 'middle', style: 'font:600 12px Barlow,sans-serif;fill:var(--mute)' }, v.toFixed(1)));
    });
  };
  const ro = new ResizeObserver(draw);
  ro.observe(svg);
  return h('div', { class: 'card stack' }, h('h3', 'Round by round'), svg, h('p', { class: 'hint' }, 'Strokes gained per 18 for each round, oldest on the left. Bars getting shorter means you are closing on the tour.'));
}

function prioritiesCard(sm) {
  const top = sm.priorities.filter((p) => p.perRound < -0.15).slice(0, 3);
  return h(
    'div',
    { class: 'card stack' },
    h('h3', 'What to practise'),
    top.length
      ? h(
          'div',
          { class: 'prio' },
          top.map((p, i) =>
            h(
              'div',
              { class: 'p', style: { background: 'var(--bg)' } },
              h('h3', `${i + 1}. ${p.label}`, h('span', { class: 'num' }, `${signed(p.perRound)} / round`)),
              h('p', { class: 'small mute' }, `${p.shots} shots logged, ${signed(p.perShot)} each against the tour.`),
              h('p', p.drill),
            ),
          ),
        )
      : h('p', { class: 'small' }, 'Not enough shots logged yet to call it. Play a couple more rounds.'),
    h('p', { class: 'hint' }, 'Ranked by strokes lost per round, so a shot you play often and lose a little on can outrank a rare disaster.'),
  );
}

function roundsCard(all, U, rerender) {
  const box = h('div', { class: 'list' });
  for (const r of all.slice().sort((a, b) => b.date.localeCompare(a.date))) {
    const me = cardTotals(r).find((t) => t.player.id === ME);
    const hasShots = r.mode === 'shots' && r.holes.some((x) => x.shots && x.shots.length);
    const sg = hasShots ? roundSG(r) : null;
    const others = r.players.length > 1 ? ` · with ${r.players.slice(1).map((p) => p.name).join(', ')}` : '';
    box.append(
      h(
        'button',
        { class: 'item', onclick: () => detail(r, U, rerender) },
        h('span', null, h('b', r.courseName), r.sample ? h('span', { class: 'small mute' }, ' · sample') : null, h('br'), h('span', { class: 'small mute' }, `${new Date(r.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })} · ${me.holes} holes${others}`)),
        h(
          'span',
          { class: 'num', style: { textAlign: 'right' } },
          h('b', { style: { fontSize: '22px' } }, me.gross == null ? 'NR' : String(me.gross)),
          h('br'),
          h('span', { class: 'small mute' }, [me.toPar == null ? null : me.toPar === 0 ? 'level' : me.toPar > 0 ? `+${me.toPar}` : String(me.toPar), me.ph != null ? `${me.points} pts` : null, sg ? `SG ${signed(sg.total)}` : null].filter(Boolean).join(' · ')),
        ),
      ),
    );
  }
  return h('div', { class: 'card stack' }, h('h3', 'Rounds'), box);
}

function detail(r, U, rerender) {
  void U;
  const me = cardTotals(r).find((t) => t.player.id === ME);
  const st = myStats([r]);
  const d = myDifferential(r);
  const hasShots = r.mode === 'shots' && r.holes.some((x) => x.shots && x.shots.length);
  const sg = hasShots ? roundSG(r) : null;
  sheet(
    r.courseName,
    (close) =>
      h(
        'div',
        { class: 'stack' },
        h('p', { class: 'mute small' }, `${new Date(r.date).toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}${r.tee ? ` · ${r.tee.name} ${r.tee.rating}/${r.tee.slope}` : ''}`),
        h(
          'div',
          { class: 'kpis' },
          kpi(me.gross == null ? 'NR' : me.gross, me.toPar == null ? 'Score' : `Score (${me.toPar >= 0 ? '+' : ''}${me.toPar})`),
          kpi(me.ph == null ? '–' : me.points, me.ph == null ? 'Points (no index)' : `Stableford points (off ${me.ph})`),
          kpi(st.putts || '–', 'Putts'),
          kpi(st.girHoles ? `${st.gir}/${st.girHoles}` : '–', 'Greens in regulation'),
          kpi(st.fwHoles ? `${st.fwHit}/${st.fwHoles}` : '–', 'Fairways'),
          kpi(d ? d.diff.toFixed(1) : '–', d ? `Differential (adjusted ${d.ags})` : 'Differential (needs a rated tee)'),
        ),
        sg ? h('div', { class: 'sgbars' }, h('b', `Strokes gained ${signed(sg.total)}`), CATS.map(([k, label]) => h('div', { class: 'kv' }, h('span', label), h('b', { class: 'num' }, signed(sg.byCat[k]))))) : null,
        h(
          'div',
          { class: 'row' },
          h('button', { class: 'btn pri', onclick: () => cardSheet(r) }, 'Scorecard and share'),
          h(
            'button',
            {
              class: 'btn ghost',
              onclick: async () => {
                if (!(await ask('Delete round', 'Delete this round for good?', 'Delete'))) return;
                store.deleteRound(r.id);
                close();
                rerender();
              },
            },
            'Delete round',
          ),
        ),
      ),
    { wide: true },
  );
}

// ---- entering a round by hand (no course map) ----
function manualRound(root, U) {
  const act = rounds.active();
  let n = act.holes.find((x) => !x.done)?.number || act.holes[0].number;
  const bar = h('div', { class: 'hole-bar' });
  const box = h('div', { class: 'card stack' });
  root.append(
    h('section', { class: 'hero' }, h('div', { class: 'wrap stack', style: { paddingTop: '10px' } }, h('h1', act.courseName), h('p', { class: 'sub' }, 'Scoring without a course map. Tap Edit on a hole to set its par and stroke index.'), bar)),
    h(
      'div',
      { class: 'wrap section stack' },
      box,
      h(
        'div',
        { class: 'row' },
        h(
          'button',
          {
            class: 'btn pri',
            onclick: async () => {
              if (!(await ask('Finish round', 'Save this round to your rounds and stats?', 'Finish'))) return;
              rounds.finish();
              location.reload();
            },
          },
          'Finish and save',
        ),
        h(
          'button',
          {
            class: 'btn ghost',
            onclick: async () => {
              if (await ask('Abandon', 'Throw this round away?', 'Abandon')) {
                rounds.abandon();
                location.reload();
              }
            },
          },
          'Abandon',
        ),
      ),
    ),
  );
  const drawBar = () => {
    clear(bar);
    for (const x of rounds.active().holes) bar.append(h('button', { 'aria-current': String(x.number === n), class: x.done ? 'done' : '', 'aria-label': `Hole ${x.number}`, onclick: () => ((n = x.number), draw()) }, String(x.number)));
    bar.querySelector('[aria-current=true]')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  };
  const draw = () => {
    const holes = rounds.active().holes;
    const i = holes.findIndex((x) => x.number === n);
    drawBar();
    const sc = holeScore(box, {
      number: n,
      U,
      onPrev: i > 0 ? () => ((n = holes[i - 1].number), draw()) : null,
      onNext: i < holes.length - 1 ? () => ((n = holes[i + 1].number), draw()) : null,
      onChange: drawBar,
      shotLogger: (lb) =>
        logger(lb, {
          number: n,
          U,
          onHoled: () => {
            if (i < holes.length - 1) n = holes[i + 1].number;
            draw();
          },
          onChange: () => {
            drawBar();
            sc.redraw();
          },
        }),
    });
  };
  draw();
}
