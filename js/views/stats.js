// Rounds: strokes gained by part of the game, the trend, what to practise, and the scorecards.
import { h, s, clear, sheet, ask, segmented, toast } from '../lib/ui.js';
import * as store from '../lib/store.js';
import * as rounds from '../lib/rounds.js';
import { makeUnits } from '../lib/units.js';
import { summary, roundSG, CATS } from '../lib/sg.js';
import { logger, signed } from './roundlog.js';

export function render(root) {
  const U = makeUnits(store.settings().units);
  const act = rounds.active();
  if (act && !act.courseId) return manualRound(root, U);

  const all = store.rounds();
  const sm = summary(all);
  const hero = h('section', { class: 'hero' });
  const body = h('div', { class: 'wrap section stack' });
  root.append(hero, body);

  hero.append(
    h(
      'div',
      { class: 'wrap stack', style: { paddingTop: '10px' } },
      h('h1', sm.rounds ? headline(sm) : 'Where do your strokes go?'),
      h(
        'p',
        { class: 'sub' },
        sm.rounds
          ? `Strokes gained against a PGA Tour player, per 18 holes, over ${sm.rounds} round${sm.rounds > 1 ? 's' : ''}. Every golfer loses to the tour; what matters is where you lose the most.`
          : 'Log your strokes on the course and Pin High scores every shot against tour averages, so you can see which part of your game costs the most and what to practise.',
      ),
      act ? h('div', { class: 'banner', style: { color: 'var(--ink)' } }, h('span', `Round in progress at ${act.courseName}.`), h('a', { class: 'btn small pri', href: '#course' }, 'Continue')) : null,
    ),
  );

  if (!sm.rounds) {
    body.append(
      h(
        'div',
        { class: 'grid2' },
        h('div', { class: 'card stack' }, h('h3', 'On the course'), h('p', { class: 'small' }, 'Open your course, tap Start a round, then log each stroke from where you play it. GPS fills in the distances.'), h('a', { class: 'btn pri', href: '#course' }, 'Go to a course')),
        h('div', { class: 'card stack' }, h('h3', 'After the round'), h('p', { class: 'small' }, 'No map for your course? Enter a round by hand: for each stroke, the lie and how far it was from the hole.'), h('button', { class: 'btn', onclick: () => newManual() }, 'Enter a round by hand')),
      ),
      h('div', { class: 'card stack' }, h('h3', 'See it first'), h('p', { class: 'small' }, 'Load three made-up rounds of a mid-handicap golfer to see how the analysis looks. Delete them whenever you like.'), h('button', { class: 'btn', onclick: () => loadSamples() }, 'Load sample rounds')),
    );
    return;
  }

  // category bars
  const max = Math.max(1, ...Object.values(sm.cat18).map(Math.abs));
  body.append(
    h('div', { class: 'kpis' }, kpi(sm.rounds, 'Rounds'), kpi(fmtToPar(avgToPar(sm)), 'Average to par, per 18'), kpi(signed(sm.total18).replace('.00', ''), 'Strokes gained per 18'), kpi(avgPutts(sm), 'Putts per 18')),
    h(
      'div',
      { class: 'grid2' },
      h(
        'div',
        { class: 'card stack' },
        h('h3', 'By part of the game'),
        h(
          'div',
          { class: 'sgbars' },
          CATS.map(([k, label]) => {
            const v = sm.cat18[k];
            const w = (Math.abs(v) / max) * 50;
            return h('div', { class: 'sgbar' }, h('span', label), h('div', { class: 'track' }, h('i', { class: 'zero' }), h('span', { class: v < 0 ? 'neg' : 'pos', style: v < 0 ? { right: '50%', width: `${w}%` } : { left: '50%', width: `${w}%` } })), h('span', { class: 'v' }, signed(v)));
          }),
        ),
        h('p', { class: 'hint' }, 'Strokes per 18 holes against tour averages. Off the tee is drives on par 4s and 5s; around the green is anything within 50 yards that is not a putt.'),
      ),
      trendCard(sm),
    ),
    prioritiesCard(sm),
    roundsCard(all, U),
    h('div', { class: 'row' }, h('a', { class: 'btn pri', href: '#course' }, 'Play a round'), h('button', { class: 'btn', onclick: () => newManual() }, 'Enter a round by hand'), all.some((r) => r.sample) ? h('button', { class: 'btn ghost', onclick: () => removeSamples() }, 'Remove sample rounds') : null),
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
  function newManual() {
    sheet('Enter a round', (close) => {
      const name = h('input', { type: 'text', id: 'mr-name', placeholder: 'Course name', 'aria-label': 'Course name' });
      let n = 18;
      return h(
        'div',
        { class: 'stack' },
        name,
        segmented('holes', [[18, '18 holes'], [9, '9 holes']], 18, (v) => (n = v), { label: 'Number of holes' }),
        h('p', { class: 'small mute' }, 'You set each hole’s par as you go (it starts at 4).'),
        h(
          'button',
          {
            class: 'btn pri',
            onclick: () => {
              rounds.start({ courseId: null, courseName: name.value.trim() || 'Round', holes: Array.from({ length: n }, (_, i) => ({ number: i + 1, par: 4 })) });
              close();
              rerender();
            },
          },
          'Start entering',
        ),
      );
    });
  }
}

function headline(sm) {
  const worst = Object.entries(sm.cat18).sort((a, b) => a[1] - b[1])[0];
  const name = Object.fromEntries(CATS)[worst[0]];
  return `${name} costs you the most`;
}

function avgToPar(sm) {
  let strokes = 0;
  let par = 0;
  let holes = 0;
  for (const r of sm.perRound) {
    strokes += r.strokes;
    par += r.par;
    holes += r.holesPlayed;
  }
  return holes ? ((strokes - par) * 18) / holes : 0;
}
function avgPutts(sm) {
  let p = 0;
  let holes = 0;
  for (const r of sm.perRound) {
    p += r.putts;
    holes += r.holesPlayed;
  }
  return holes ? ((p * 18) / holes).toFixed(1) : '–';
}
function fmtToPar(v) {
  const r = Math.round(v * 10) / 10;
  return r === 0 ? 'Level' : r > 0 ? `+${r}` : `${r}`;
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

function roundsCard(all, U) {
  const box = h('div', { class: 'list' });
  for (const r of all.slice().sort((a, b) => b.date.localeCompare(a.date))) {
    const sg = roundSG(r);
    const toPar = sg.strokes - sg.par;
    box.append(
      h(
        'button',
        { class: 'item', onclick: () => detail(r, U) },
        h('span', null, h('b', r.courseName), r.sample ? h('span', { class: 'small mute' }, ' · sample') : null, h('br'), h('span', { class: 'small mute' }, `${new Date(r.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })} · ${sg.holesPlayed} holes`)),
        h('span', { class: 'num', style: { textAlign: 'right' } }, h('b', { style: { fontSize: '22px' } }, String(sg.strokes)), h('br'), h('span', { class: 'small mute' }, `${toPar === 0 ? 'level' : toPar > 0 ? `+${toPar}` : toPar} · SG ${signed(sg.total)}`)),
      ),
    );
  }
  return h('div', { class: 'card stack' }, h('h3', 'Rounds'), box);
}

function detail(r, U) {
  const sg = roundSG(r);
  void U;
  sheet(
    r.courseName,
    (close) =>
      h(
        'div',
        { class: 'stack' },
        h('p', { class: 'mute small' }, new Date(r.date).toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })),
        h('div', { class: 'kpis' }, kpi(sg.strokes, `Score (${sg.strokes - sg.par >= 0 ? '+' : ''}${sg.strokes - sg.par})`), kpi(sg.putts, 'Putts'), kpi(`${sg.gir}/${sg.holesPlayed}`, 'Greens in regulation'), kpi(`${sg.fairways}/${sg.fairwayHoles}`, 'Fairways')),
        h('div', { class: 'sgbars' }, CATS.map(([k, label]) => h('div', { class: 'kv' }, h('span', label), h('b', { class: 'num' }, signed(sg.byCat[k]))))),
        h(
          'div',
          { class: 'scroll' },
          h(
            'table',
            { class: 'scorecard' },
            h('thead', null, h('tr', null, h('th', 'Hole'), ...sg.holes.map((x) => h('th', x.number)))),
            h(
              'tbody',
              null,
              h('tr', null, h('td', { class: 'name' }, 'Par'), ...sg.holes.map((x) => h('td', x.par))),
              h('tr', null, h('td', { class: 'name' }, 'Score'), ...sg.holes.map((x) => h('td', { style: { fontWeight: 700, color: x.strokes < x.par ? '#2f9e5b' : x.strokes > x.par + 1 ? 'var(--red)' : '' } }, x.strokes))),
              h('tr', null, h('td', { class: 'name' }, 'SG'), ...sg.holes.map((x) => h('td', { style: { fontSize: '14px' } }, x.sg.toFixed(1)))),
            ),
          ),
        ),
        h(
          'button',
          {
            class: 'btn ghost',
            onclick: async () => {
              if (!(await ask('Delete round', 'Delete this round for good?', 'Delete'))) return;
              store.deleteRound(r.id);
              close();
              location.reload();
            },
          },
          'Delete round',
        ),
      ),
    { wide: true },
  );
}

// ---- entering a round by hand ----
function manualRound(root, U) {
  const act = rounds.active();
  let n = act.holes.find((x) => !x.done)?.number || act.holes[0].number;
  const bar = h('div', { class: 'hole-bar' });
  const parBox = h('div');
  const logBox = h('div', { class: 'card stack' });
  root.append(
    h('section', { class: 'hero' }, h('div', { class: 'wrap stack', style: { paddingTop: '10px' } }, h('h1', act.courseName), h('p', { class: 'sub' }, 'Entering a round by hand. Each stroke: where it was played from and how far from the hole.'), bar)),
    h(
      'div',
      { class: 'wrap section stack' },
      parBox,
      logBox,
      h(
        'div',
        { class: 'row' },
        h(
          'button',
          {
            class: 'btn pri',
            onclick: () => {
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
  const draw = () => {
    const r = rounds.active();
    clear(bar);
    for (const x of r.holes) bar.append(h('button', { 'aria-current': String(x.number === n), class: x.done ? 'done' : '', onclick: () => ((n = x.number), draw()) }, String(x.number)));
    const hole = rounds.hole(r, n);
    clear(parBox).append(
      h(
        'div',
        { class: 'row between card' },
        h('b', `Hole ${n} par`),
        segmented('par', [[3, '3'], [4, '4'], [5, '5']], hole.par, (v) => {
          const rr = rounds.active();
          rounds.hole(rr, n).par = v;
          rounds.saveActive(rr);
          lg.redraw();
        }),
      ),
    );
    const lg = logger(logBox, {
      number: n,
      U,
      onHoled: () => {
        const i = r.holes.findIndex((x) => x.number === n);
        if (i < r.holes.length - 1) n = r.holes[i + 1].number;
        draw();
      },
      onChange: () => {
        clear(bar);
        for (const x of rounds.active().holes) bar.append(h('button', { 'aria-current': String(x.number === n), class: x.done ? 'done' : '', onclick: () => ((n = x.number), draw()) }, String(x.number)));
      },
    });
  };
  draw();
}
