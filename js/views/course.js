// Course: find a course on OpenStreetMap, then play it hole by hole with GPS yardages to the
// front, middle and back of the green, hazards, and the plays-like number to the flag.
import { h, s, clear, toast, ask, segmented, debounce } from '../lib/ui.js';
import * as store from '../lib/store.js';
import * as cond from '../lib/conditions.js';
import * as rounds from '../lib/rounds.js';
import { makeUnits } from '../lib/units.js';
import { findCourses, loadCourse, parseCourse, pack, unpack, holeTarget, holeBearing, nearestHole } from '../lib/osm.js';
import { demoCourseResponse, DEMO_ENTRY } from '../lib/demo.js';
import { distance, bearing, projector, greenDepths, hazardAlong, pointInPolygon } from '../lib/geo.js';
import { geocode, elevations } from '../lib/weather.js';
import { watchPosition, getPosition, wakeLock } from '../lib/sensors.js';
import { playsLike } from '../lib/playslike.js';
import { YD } from '../lib/flight.js';
import { landsText, aimText, effectChip } from './parts.js';
import { logger } from './roundlog.js';

const elevCache = new Map();
const ekey = (p) => `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`;

let elevFailedAt = 0;
async function elevationOf(points) {
  const need = points.filter((p) => !elevCache.has(ekey(p)));
  // after a failure (no signal), wait a minute before asking again
  if (need.length && Date.now() - elevFailedAt > 60000) {
    try {
      const z = await elevations(need.slice(0, 100));
      need.slice(0, 100).forEach((p, i) => elevCache.set(ekey(p), z[i]));
    } catch {
      elevFailedAt = Date.now(); // offline: no slope for now
    }
  }
  return points.map((p) => elevCache.get(ekey(p)) ?? null);
}

export function render(root) {
  const U = makeUnits(store.settings().units);
  const cv = store.get('courseView', {});
  const saved = store.courses();
  if (cv.courseId && saved[cv.courseId]) return holeView(root, unpack(saved[cv.courseId]), cv.hole || 1, U);
  return pickView(root, U);
}

// ---------------------------------------------------------------------------------------
function pickView(root, U) {
  const results = h('div', { class: 'list' });
  const savedBox = h('div', { class: 'list' });
  const q = h('input', { type: 'search', id: 'place', placeholder: 'Town or village, e.g. Carnoustie', 'aria-label': 'Search near a place', enterKeyHint: 'search' });
  const listCourses = (list, where) => {
    clear(results);
    if (!list.length) {
      results.append(h('p', { class: 'mute' }, `No golf courses found within 20 km of ${where}.`));
      return;
    }
    results.append(h('p', { class: 'small mute' }, `${list.length} course${list.length > 1 ? 's' : ''} near ${where}`));
    for (const c of list.slice(0, 25)) {
      results.append(
        h(
          'button',
          { class: 'item', onclick: () => open(c) },
          h('span', null, h('b', c.name), h('br'), h('span', { class: 'small mute' }, [c.town, c.holes ? `${c.holes} holes` : ''].filter(Boolean).join(' · '))),
          h('span', { class: 'num' }, c.km != null ? `${c.km.toFixed(1)} km` : ''),
        ),
      );
    }
  };
  const search = async (lat, lon, where) => {
    clear(results).append(h('p', { class: 'mute' }, 'Looking for courses…'));
    try {
      listCourses(await findCourses(lat, lon), where);
    } catch (e) {
      clear(results).append(h('p', null, `Could not reach the map server (${e.message}). Check your connection and try again.`));
    }
  };
  const nearMe = async () => {
    clear(results).append(h('p', { class: 'mute' }, 'Finding you…'));
    try {
      const p = await getPosition();
      cond.setLastPos(p);
      await search(p.lat, p.lon, 'you');
    } catch (e) {
      clear(results).append(h('p', null, `${e.message} Search by place instead.`));
    }
  };
  const byPlace = async (e) => {
    e?.preventDefault();
    const name = q.value.trim();
    if (!name) return;
    clear(results).append(h('p', { class: 'mute' }, 'Searching…'));
    try {
      const places = await geocode(name);
      if (!places.length) {
        clear(results).append(h('p', null, `No place called “${name}” found.`));
        return;
      }
      const gb = places.find((p) => /United Kingdom|Ireland/.test(p.detail)) || places[0];
      await search(gb.lat, gb.lon, `${gb.name}${gb.detail ? `, ${gb.detail.split(', ').slice(-2).join(', ')}` : ''}`);
    } catch (err) {
      clear(results).append(h('p', null, `Search failed (${err.message}).`));
    }
  };
  async function open(entry) {
    clear(results).append(h('p', { class: 'mute' }, `Loading ${entry.name} from OpenStreetMap…`));
    try {
      const course = await loadCourse(entry);
      if (!course.holes.length) {
        clear(results).append(
          h(
            'div',
            { class: 'card stack' },
            h('b', `${entry.name} has no holes mapped yet.`),
            h('p', { class: 'small' }, `OpenStreetMap has its outline${course.greens.length ? ` and ${course.greens.length} greens` : ''}, but not the hole lines that say which green belongs to which hole. Anyone can add them at openstreetmap.org (a line from each tee to its green, tagged golf=hole with ref and par). Until then, use the Shot screen with a rangefinder distance.`),
          ),
        );
        return;
      }
      store.saveCourse(pack(course));
      store.set('courseView', { courseId: course.id, hole: 1 });
      location.hash = '#course';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    } catch (e) {
      clear(results).append(h('p', null, `Could not load the course (${e.message}).`));
    }
  }
  const drawSaved = () => {
    const all = Object.values(store.courses());
    clear(savedBox);
    if (!all.length) return;
    savedBox.append(h('h3', 'Your courses'));
    for (const c of all.sort((a, b) => a.name.localeCompare(b.name))) {
      savedBox.append(
        h(
          'div',
          { class: 'row', style: { flexWrap: 'nowrap' } },
          h(
            'button',
            {
              class: 'item',
              onclick: () => {
                store.set('courseView', { courseId: c.id, hole: 1 });
                window.dispatchEvent(new HashChangeEvent('hashchange'));
              },
            },
            h('span', null, h('b', c.name), h('br'), h('span', { class: 'small mute' }, `${c.holes.length} holes mapped · saved for offline`)),
            h('span', '›'),
          ),
          h(
            'button',
            {
              class: 'icon-btn',
              'aria-label': `Forget ${c.name}`,
              onclick: async () => {
                if (await ask('Forget course', `Remove ${c.name} from this phone?`, 'Remove')) {
                  store.deleteCourse(c.id);
                  drawSaved();
                }
              },
            },
            '✕',
          ),
        ),
      );
    }
  };

  root.append(
    h(
      'section',
      { class: 'hero' },
      h(
        'div',
        { class: 'wrap stack', style: { paddingTop: '10px' } },
        h('h1', 'Find your course'),
        h('p', { class: 'sub' }, 'Course maps come from OpenStreetMap, drawn by golfers and mappers. Most UK courses have their holes, greens and bunkers mapped. Once loaded, a course is saved on your phone and works without signal.'),
        h('div', { class: 'row' }, h('button', { class: 'btn flag', onclick: nearMe }, 'Courses near me')),
        h('form', { class: 'row', onsubmit: byPlace, style: { flexWrap: 'nowrap' } }, q, h('button', { class: 'btn', type: 'submit' }, 'Search')),
      ),
    ),
    h(
      'div',
      { class: 'wrap section stack' },
      results,
      savedBox,
      h(
        'div',
        { class: 'card stack' },
        h('h3', 'Not at a course?'),
        h('p', { class: 'small' }, 'Open a small made-up links to see how it works: the hole maps, yardages, hazards and round tracking. Use “Tap: my ball” to put yourself anywhere on a hole.'),
        h(
          'button',
          {
            class: 'btn',
            onclick: () => {
              const c = parseCourse(demoCourseResponse(), DEMO_ENTRY);
              store.saveCourse(pack(c));
              store.set('courseView', { courseId: c.id, hole: 1 });
              window.dispatchEvent(new HashChangeEvent('hashchange'));
            },
          },
          'Try the demo course',
        ),
      ),
    ),
  );
  drawSaved();
}

// ---------------------------------------------------------------------------------------
function holeView(root, course, holeNo, U) {
  let hole = course.holes.find((x) => x.number === holeNo) || course.holes[0];
  let player = null; // GPS {lat, lon, acc}
  let manualBall = null; // placed by tapping
  let layup = null; // tapped target point
  let tapMode = 'target';
  let wake = null;
  const pins = store.get(`pins.${course.id}`, {}); // pin positions this round, by hole

  const holeBar = h('div', { class: 'hole-bar', role: 'tablist', 'aria-label': 'Holes' });
  const head = h('div', { class: 'row between' });
  const dist3 = h('div', { class: 'dist3' });
  const plEl = h('div', { class: 'stack', style: { gap: '6px' } });
  const svg = s('svg', { class: 'holemap', role: 'img', 'aria-label': 'Hole map' });
  const mapNote = h('p', { class: 'small mute' });
  const hazBox = h('div', { class: 'haz' });
  const logBox = h('div', { class: 'card stack' });
  const roundBtns = h('div', { class: 'row' });

  root.append(
    h(
      'section',
      { class: 'hero', style: { paddingBottom: '14px' } },
      h(
        'div',
        { class: 'wrap stack', style: { gap: '10px' } },
        h(
          'div',
          { class: 'row between' },
          h('span', { class: 'label' }, course.name),
          h(
            'button',
            {
              class: 'btn small ghost',
              style: { color: 'var(--deep-ink)', borderColor: 'rgba(255,255,255,.25)' },
              onclick: () => {
                store.set('courseView', {});
                window.dispatchEvent(new HashChangeEvent('hashchange'));
              },
            },
            'Change course',
          ),
        ),
        holeBar,
        head,
        dist3,
        plEl,
      ),
    ),
    h(
      'div',
      { class: 'wrap section stack' },
      h('div', { class: 'grid2' }, h('div', { class: 'stack' }, h('div', { class: 'mapbox' }, svg), h('div', { class: 'row between' }, segmented('tap', [['target', 'Tap: target'], ['ball', 'Tap: my ball']], tapMode, (v) => (tapMode = v), { small: true, label: 'What a tap on the map sets' }), h('button', { class: 'btn small', onclick: () => ((layup = null), (manualBall = null), update()) }, 'Clear')), mapNote), h('div', { class: 'stack' }, h('div', { class: 'card' }, h('h3', 'Hazards on your line'), hazBox), logBox, roundBtns)),
      h('p', { class: 'legend-free' }, 'Map data © OpenStreetMap contributors. Heights from Open-Meteo’s terrain model (90 m), so the slope figure is a guide.'),
    ),
  );

  function drawHoleBar() {
    clear(holeBar);
    const act = rounds.active();
    for (const x of course.holes) {
      const done = act && act.courseId === course.id && rounds.hole(act, x.number)?.done;
      holeBar.append(
        h(
          'button',
          {
            role: 'tab',
            'aria-current': String(x === hole),
            'aria-label': `Hole ${x.number}`,
            class: done ? 'done' : '',
            onclick: () => goHole(x.number),
          },
          String(x.number),
        ),
      );
    }
    holeBar.querySelector('[aria-current=true]')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }

  function goHole(n) {
    hole = course.holes.find((x) => x.number === n) || hole;
    layup = null;
    manualBall = null;
    store.set('courseView', { courseId: course.id, hole: hole.number });
    drawHoleBar();
    drawLogger();
    update();
  }

  const target = () => {
    const t = holeTarget(course, hole);
    return { ...t, pin: pins[hole.number] || null, aim: pins[hole.number] || t.point };
  };

  /**
   * Where the ball is: placed by hand, else GPS when you are on this hole, else this hole's
   * tee (you are elsewhere, or previewing the next hole).
   */
  function ballPos() {
    if (manualBall) return { p: manualBall, src: 'placed' };
    if (player && distance(player, course.center) < 2500) {
      const onHole = distance(player, target().point) < (hole.lengthM || 400) + 60;
      if (onHole) return { p: player, src: 'gps' };
      return { p: hole.path[0], src: 'elsewhere' };
    }
    return { p: hole.path[0], src: 'tee' };
  }

  // ---------- drawing ----------
  let geom = null;
  function drawMap() {
    const W = svg.clientWidth || 360;
    const H = svg.clientHeight || 480;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const tee = hole.path[0];
    const pr = projector(tee);
    const b = (holeBearing(course, hole) * Math.PI) / 180;
    const cb = Math.cos(b);
    const sb = Math.sin(b);
    const rot = ([x, y]) => [x * cb - y * sb, x * sb + y * cb];
    const t = target();
    const pts = [...hole.path, ...(t.green ? t.green.poly : [])].map((p) => rot(pr.xy(p)));
    let minX = Math.min(...pts.map((p) => p[0])) - 40;
    let maxX = Math.max(...pts.map((p) => p[0])) + 40;
    const minY = Math.min(...pts.map((p) => p[1])) - 18;
    const maxY = Math.max(...pts.map((p) => p[1])) + 28;
    const pad = 10;
    const k = Math.min((W - 2 * pad) / (maxX - minX), (H - 2 * pad) / (maxY - minY));
    const cx = (minX + maxX) / 2;
    const toS = ([x, y]) => [W / 2 + (x - cx) * k, H - pad - (y - minY) * k];
    const P = (p) => toS(rot(pr.xy(p)));
    const fromS = (sx, sy) => {
      const x = (sx - W / 2) / k + cx;
      const y = (H - pad - sy) / k + minY;
      // inverse rotation
      return pr.ll([x * cb + y * sb, -x * sb + y * cb]);
    };
    geom = { fromS };
    void maxX;
    void minX;
    const poly = (ring, fill, extra = {}) => s('path', { d: `M${ring.map((p) => P(p).map((v) => v.toFixed(1)).join(',')).join('L')}Z`, fill, ...extra });
    clear(svg);
    svg.append(s('rect', { x: 0, y: 0, width: W, height: H, fill: 'var(--map-bg)' }));
    for (const r of course.rough || []) svg.append(poly(r, 'var(--rough)', { opacity: 0.6 }));
    for (const f of course.fairways) svg.append(poly(f, 'var(--fairway)'));
    for (const f of course.tees) svg.append(poly(f, 'var(--tee)'));
    for (const g of course.greens) svg.append(poly(g.poly, 'var(--putt)', { stroke: 'rgba(255,255,255,.5)', 'stroke-width': 1 }));
    for (const f of course.water) svg.append(poly(f, 'var(--water)'));
    for (const f of course.bunkers) svg.append(poly(f, 'var(--sand)', { stroke: 'rgba(0,0,0,.12)', 'stroke-width': 1 }));
    // yardage arcs from the middle of the green
    const gc = P(t.point);
    for (const yd of U.dl === 'yds' ? [100, 150, 200, 250] : [100, 150, 200]) {
      const r = U.dM(yd) * k;
      if (r > H * 1.3) continue;
      svg.append(s('circle', { cx: gc[0], cy: gc[1], r, fill: 'none', stroke: 'rgba(255,255,255,.55)', 'stroke-width': 1, 'stroke-dasharray': '2 5' }));
      const ly = gc[1] + r;
      if (ly < H - 8) svg.append(s('text', { x: gc[0] + 6, y: ly - 4, fill: 'rgba(255,255,255,.9)', style: 'font-size:12px' }, String(yd)));
    }
    // the hole line
    svg.append(s('path', { d: `M${hole.path.map((p) => P(p).join(',')).join('L')}`, fill: 'none', stroke: 'rgba(255,255,255,.65)', 'stroke-width': 1.5, 'stroke-dasharray': '6 6' }));
    // flag
    const fp = P(t.aim);
    svg.append(s('line', { x1: fp[0], y1: fp[1], x2: fp[0], y2: fp[1] - 26, stroke: '#fff', 'stroke-width': 2 }), s('path', { d: `M${fp[0]},${fp[1] - 26} l14,5 l-14,5z`, fill: '#ff5a5f' }), s('circle', { cx: fp[0], cy: fp[1], r: 2.5, fill: '#fff' }));
    // ball and lines
    const bp = ballPos();
    const B = P(bp.p);
    const inView = B[0] > -20 && B[0] < W + 20 && B[1] > -20 && B[1] < H + 20;
    if (layup) {
      const L = P(layup);
      svg.append(
        s('line', { x1: B[0], y1: B[1], x2: L[0], y2: L[1], stroke: '#ffd23f', 'stroke-width': 2.5 }),
        s('line', { x1: L[0], y1: L[1], x2: fp[0], y2: fp[1], stroke: '#ffd23f', 'stroke-width': 2.5, 'stroke-dasharray': '6 5' }),
        s('circle', { cx: L[0], cy: L[1], r: 7, fill: 'none', stroke: '#ffd23f', 'stroke-width': 3 }),
        label((B[0] + L[0]) / 2, (B[1] + L[1]) / 2, `${Math.round(U.d(distance(bp.p, layup)))}`),
        label((L[0] + fp[0]) / 2, (L[1] + fp[1]) / 2, `${Math.round(U.d(distance(layup, t.aim)))}`),
      );
    } else if (inView) {
      svg.append(s('line', { x1: B[0], y1: B[1], x2: fp[0], y2: fp[1], stroke: 'rgba(255,210,63,.85)', 'stroke-width': 2 }));
    }
    if (inView) {
      if (bp.src === 'gps' && player?.acc) svg.append(s('circle', { cx: B[0], cy: B[1], r: Math.max(8, player.acc * k), fill: 'rgba(47,127,193,.18)' }));
      svg.append(s('circle', { cx: B[0], cy: B[1], r: 8, fill: bp.src === 'gps' ? '#2f7fc1' : '#fff', stroke: bp.src === 'gps' ? '#fff' : '#14211a', 'stroke-width': 2.5 }));
    }
  }
  function label(x, y, text) {
    const g = s('g');
    g.append(s('rect', { x: x - 20, y: y - 13, width: 40, height: 24, rx: 12, fill: 'rgba(12,51,36,.92)' }), s('text', { x, y: y + 5, 'text-anchor': 'middle', fill: '#ffd23f', style: 'font-size:15px;font-weight:700' }, text));
    return g;
  }

  // tap on the map
  let down = null;
  svg.addEventListener('pointerdown', (e) => (down = { x: e.clientX, y: e.clientY }));
  svg.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 10 || !geom) return;
    const r = svg.getBoundingClientRect();
    const p = geom.fromS(e.clientX - r.left, e.clientY - r.top);
    const t = target();
    if (tapMode === 'ball') {
      manualBall = p;
      toast('Ball placed');
    } else if (t.green && pointInPolygon(p, t.green.poly)) {
      pins[hole.number] = p;
      store.set(`pins.${course.id}`, pins);
      layup = null;
      toast('Flag moved');
    } else if (layup && distance(layup, p) < 12) layup = null;
    else layup = p;
    update();
  });

  // ---------- numbers ----------
  const elevLater = debounce(async () => {
    const bp = ballPos().p;
    const t = target();
    await elevationOf([bp, t.aim]);
    numbers();
  }, 600);

  function numbers() {
    const bp = ballPos();
    const t = target();
    const pos = bp.p;
    const totalLen = hole.lengthM ? Math.round(U.d(hole.lengthM)) : null;
    clear(head).append(
      h('h2', { style: { color: 'var(--deep-ink)' } }, `Hole ${hole.number}`),
      h('span', { class: 'sub' }, [hole.par ? `Par ${hole.par}` : null, totalLen ? `${totalLen} ${U.dl}` : null, hole.hcp ? `SI ${hole.hcp}` : null].filter(Boolean).join(' · ')),
    );
    let front;
    let back;
    let mid;
    if (t.green) {
      const d = greenDepths(pos, t.green.poly);
      front = d.front;
      back = d.back;
      mid = t.pin ? distance(pos, t.pin) : d.middle;
    } else {
      mid = distance(pos, t.point);
    }
    const cell = (k, v, cls = '') => h('div', { class: cls }, h('div', { class: 'v num' }, v == null ? '–' : String(Math.round(U.d(v)))), h('div', { class: 'k' }, k));
    clear(dist3).append(cell('Front', front), cell(t.pin ? 'Flag' : 'Middle', mid, 'mid'), cell('Back', back));
    const srcText =
      bp.src === 'gps'
        ? `From you (GPS ±${Math.round(player.acc || 0)} m)`
        : bp.src === 'placed'
          ? 'From the ball you placed'
          : bp.src === 'elsewhere'
            ? 'You are on another hole, so these are from this hole’s tee'
            : player
              ? 'You are not on this course: yardages from the tee'
              : 'Yardages from the tee: GPS starts when you allow location';
    mapNote.textContent = `${srcText}. Tap the map for a lay-up point, tap the green to move the flag.`;

    // plays like to the flag
    const toward = layup || t.aim;
    const dist = distance(pos, toward);
    const [zb, zt] = [elevCache.get(ekey(pos)), elevCache.get(ekey(toward))];
    const elevM = zb != null && zt != null ? zt - zb : 0;
    const c = cond.current();
    const res = playsLike(store.fitted(), c, { distanceM: dist, elevM, bearingDeg: bearing(pos, toward) }, { windScale: store.settings().exposure });
    clear(plEl).append(
      h(
        'div',
        { class: 'row between', style: { alignItems: 'flex-end' } },
        h('div', null, h('div', { class: 'label' }, layup ? 'To your lay-up, plays like' : 'Plays like'), h('div', { class: 'num', style: { fontSize: '58px', fontWeight: 700, color: 'var(--flag)', lineHeight: 0.9 } }, String(Math.round(U.d(res.playsLike))))),
        res.outOfReach
          ? h('div', { style: { textAlign: 'right' } }, h('div', { class: 'club' }, 'Out of reach'), h('div', { class: 'sub' }, `${res.best.club.name} carries ${Math.round(U.d(res.best.carry))} today`), h('div', { class: 'sub' }, 'Tap the map to plan a lay-up'))
          : h('div', { style: { textAlign: 'right' } }, h('div', { class: 'club' }, res.best ? res.best.club.name : ''), h('div', { class: 'sub' }, res.best ? landsText(res.best.diff, U).replace(/^./, (c) => c.toUpperCase()) : ''), h('div', { class: 'sub' }, aimText(res.aim, U))),
      ),
      h('div', { class: 'chips' }, effectChip('Wind', res.effect.wind, U), effectChip('Slope', res.effect.slope, U), effectChip('Air', res.effect.air, U), zb == null || zt == null ? h('span', { class: 'chip' }, 'slope: no height data') : h('span', { class: 'chip' }, `${elevM >= 0 ? '+' : '−'}${Math.abs(Math.round(U.e(elevM)))} ${U.el}`)),
    );
    // hazards
    clear(hazBox);
    const list = [];
    const scan = (polys, kind) => {
      for (const p of polys) {
        const hz = hazardAlong(pos, t.aim, p, 30);
        if (hz && hz.carry > 5 && hz.reach < dist + 20) list.push({ kind, ...hz });
      }
    };
    scan(course.bunkers, 'Bunker');
    scan(course.water, 'Water');
    list.sort((a, b) => a.reach - b.reach);
    if (!list.length) hazBox.append(h('p', { class: 'small mute' }, 'No mapped bunkers or water near the line to the green.'));
    for (const z of list.slice(0, 7)) {
      hazBox.append(h('div', null, h('span', `${z.kind}, ${z.side}`), h('span', { class: 'num' }, `${Math.max(0, Math.round(U.d(z.reach)))} reach · ${Math.round(U.d(z.carry))} carry`)));
    }
  }

  function update() {
    drawMap();
    numbers();
    elevLater();
  }

  // ---------- round ----------
  let log = null;
  function drawLogger() {
    const act = rounds.active();
    clear(logBox);
    clear(roundBtns);
    if (!act || act.courseId !== course.id) {
      logBox.append(
        h('h3', 'Track this round'),
        h('p', { class: 'small' }, 'Log each stroke as you go and Pin High scores every shot with strokes gained, then shows where your strokes go.'),
        h(
          'button',
          {
            class: 'btn pri',
            onclick: async () => {
              if (act && !(await ask('Round in progress', `You have an unfinished round at ${act.courseName}. Finish it and start here?`, 'Start new'))) return;
              if (act) rounds.finish();
              rounds.start({ courseId: course.id, courseName: course.name, holes: course.holes.map((x) => ({ number: x.number, par: x.par })) });
              wake = await wakeLock();
              drawLogger();
              drawHoleBar();
            },
          },
          'Start a round here',
        ),
      );
      return;
    }
    log = logger(logBox, {
      number: hole.number,
      U,
      autoDistM: () => {
        const bp = ballPos();
        if ((bp.src === 'tee' || bp.src === 'elsewhere') && rounds.hole(rounds.active(), hole.number)?.shots.length) return null;
        return distance(bp.p, target().aim);
      },
      onHoled: () => {
        const i = course.holes.indexOf(hole);
        if (i < course.holes.length - 1) goHole(course.holes[i + 1].number);
        else toast('Last hole done: finish the round below');
      },
      onChange: () => drawHoleBar(),
    });
    roundBtns.append(
      h(
        'button',
        {
          class: 'btn pri',
          onclick: async () => {
            if (!(await ask('Finish round', 'Save this round and see your strokes gained?', 'Finish'))) return;
            rounds.finish();
            store.set(`pins.${course.id}`, {});
            location.hash = '#stats';
          },
        },
        'Finish round',
      ),
      h(
        'button',
        {
          class: 'btn ghost',
          onclick: async () => {
            if (!(await ask('Abandon round', 'Throw this round away without saving it?', 'Abandon'))) return;
            rounds.abandon();
            drawLogger();
            drawHoleBar();
          },
        },
        'Abandon',
      ),
    );
  }

  // ---------- go ----------
  const stopGps = watchPosition(
    (p) => {
      const first = !player;
      player = p;
      cond.setLastPos(p);
      if (first && distance(p, course.center) < 2500) {
        const nh = nearestHole(course, p);
        if (nh && distance(p, nh.path[0]) < 60 && nh !== hole) goHole(nh.number);
      }
      update();
    },
    () => {},
  );
  const ro = new ResizeObserver(() => drawMap());
  ro.observe(svg);
  drawHoleBar();
  drawLogger();
  update();
  if (cond.state().mode === 'live') cond.refreshQuietly();
  const off = store.on('weather', numbers);
  return () => {
    stopGps();
    ro.disconnect();
    off();
    wake?.release?.();
  };
}
