// Course: find a course on OpenStreetMap, then play it hole by hole with GPS yardages to the
// front, middle and back of the green, hazards, and the plays-like number to the flag.
import { h, s, clear, toast, ask, segmented, debounce, sheet } from '../lib/ui.js';
import * as store from '../lib/store.js';
import * as cond from '../lib/conditions.js';
import * as rounds from '../lib/rounds.js';
import { makeUnits } from '../lib/units.js';
import { findCourses, loadCourse, parseCourse, pack, unpack, holeTarget, holeBearing, nearestHole, blankHoles, typicalGreen, pathLength, keepMine } from '../lib/osm.js';
import { demoCourseResponse, DEMO_ENTRY } from '../lib/demo.js';
import { distance, bearing, projector, greenDepths, hazardAlong, pointInPolygon, distanceToPolygon } from '../lib/geo.js';
import { geocode } from '../lib/weather.js';
import { elevationOf, cachedElevation } from '../lib/elev.js';
import { watchPosition, getPosition } from '../lib/sensors.js';
import { playsLike } from '../lib/playslike.js';
import { YD } from '../lib/flight.js';
import { landsText, aimText, effectChip } from './parts.js';
import { setupRound } from './scorecard.js';
import { openRound } from './round.js';
import { playerStrokes, ME } from '../lib/score.js';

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
      let course = await loadCourse(entry);
      if (!course.holes.length) {
        // no hole lines on the map: the player maps each hole as they play it
        course.holes = blankHoles(entry.holes === 9 ? 9 : 18);
        course.custom = true;
        toast(`${entry.name} has no holes on the map yet: map each one as you play`, 5000);
      }
      // loaded before: keep the tees and greens the player set by standing on them
      const before = store.courses()[course.id];
      if (before) course = keepMine(course, unpack(before));
      store.saveCourse(pack(course));
      store.set('courseView', { courseId: course.id, hole: 1 });
      location.hash = '#course';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    } catch (e) {
      clear(results).append(h('p', null, `Could not load the course (${e.message}).`));
    }
  }
  function addOwn() {
    sheet('Add a course', (close) => {
      const nm = h('input', { type: 'text', id: 'own-name', placeholder: 'Course name', 'aria-label': 'Course name' });
      let n = 18;
      return h(
        'div',
        { class: 'stack' },
        nm,
        segmented('own-holes', [[18, '18 holes'], [9, '9 holes']], 18, (v) => (n = v), { label: 'Number of holes' }),
        h('p', { class: 'hint' }, 'Do this at the course: Pin High uses your position as the course’s location.'),
        h(
          'button',
          {
            class: 'btn pri',
            type: 'button',
            onclick: async () => {
              const name = nm.value.trim();
              if (!name) return toast('Give the course a name');
              let at = cond.state().lastPos;
              try {
                at = await getPosition(10000);
              } catch {
                if (!at) return toast('Needs your location: allow it and try again', 3500);
              }
              const c = { id: `mine/${store.uid()}`, name, center: { lat: at.lat, lon: at.lon }, boundary: null, fetchedAt: Date.now(), custom: true, holes: blankHoles(n), greens: [], tees: [], fairways: [], bunkers: [], water: [], rough: [], range: [], pins: [] };
              store.saveCourse(pack(c));
              store.set('courseView', { courseId: c.id, hole: 1 });
              close();
              window.dispatchEvent(new HashChangeEvent('hashchange'));
            },
          },
          'Add and start mapping',
        ),
      );
    });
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
            h('span', null, h('b', c.name), h('br'), h('span', { class: 'small mute' }, `${c.holes.filter((x) => x.path.length >= 2).length} of ${c.holes.length} holes mapped · saved for offline`)),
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
        h('h3', 'Course not on the map?'),
        h('p', { class: 'small' }, 'Add it yourself and map each hole as you play: stand on the tee, tap; stand on the green, tap. Pin High keeps it for next time.'),
        h('button', { class: 'btn', type: 'button', onclick: () => addOwn() }, 'Add a course'),
      ),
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
  const pins = store.get(`pins.${course.id}`, {}); // pin positions this round, by hole
  const view = { z: 1, tx: 0, ty: 0 }; // map zoom and pan on top of the fitted hole
  const mapCard = h('div', { class: 'card stack' });
  const zoomBtns = h('div', { class: 'row' });

  // ---------- holes the player maps themselves ----------
  const teeOf = (x) => (x.path.length >= 2 || x.teeOnly ? x.path[0] : null);
  const greenOf = (x) => (x.green >= 0 ? course.greens[x.green].center : x.path.length >= 2 ? x.path[x.path.length - 1] : null);
  const ready = (x) => !!(teeOf(x) && greenOf(x));
  const persist = () => store.saveCourse(pack(course));
  const greenIsEstimate = (x) => x.green >= 0 && !!course.greens[x.green]?.est;
  const greenIsTypical = (x) => x.green >= 0 && !!(course.greens[x.green]?.est || course.greens[x.green]?.mine);
  function setTee(p) {
    const g = greenOf(hole);
    // keep the line's bends; only its start moves
    hole.path = hole.path.length >= 2 ? [p, ...hole.path.slice(1)] : g ? [p, g] : [p];
    hole.teeOnly = !g;
    hole.teeMine = true;
    hole.lengthM = g ? pathLength(hole.path) : 0;
    persist();
    toast(`Hole ${hole.number}: tee saved`);
    update();
  }
  function setGreen(p) {
    // snap to a green drawn on the map within 25 m; else this hole's green (an estimate, or
    // one set before) moves here; else a typical green is drawn where you stand
    const before = hole.path.length >= 2 ? hole.path[hole.path.length - 2] : teeOf(hole);
    let gi = course.greens.findIndex((g) => !g.est && !g.mine && (pointInPolygon(p, g.poly) || distanceToPolygon(p, g.poly) < 25));
    if (gi < 0) {
      const g = { poly: typicalGreen(p, before), center: { lat: p.lat, lon: p.lon }, mine: true };
      if (greenIsTypical(hole)) {
        gi = hole.green;
        course.greens[gi] = g;
      } else {
        course.greens.push(g);
        gi = course.greens.length - 1;
      }
    }
    hole.green = gi;
    hole.greenMine = true;
    const t = teeOf(hole);
    const c = course.greens[gi].center;
    hole.path = hole.path.length >= 2 ? [...hole.path.slice(0, -1), c] : t ? [t, c] : [c];
    hole.teeOnly = false;
    hole.lengthM = t ? pathLength(hole.path) : 0;
    persist();
    toast(`Hole ${hole.number}: green saved`);
    update();
  }
  let mapCardOpen = false; // the "fix this hole" panel stays as you left it while GPS updates
  function drawMapCard() {
    clear(mapCard);
    const has = { tee: !!teeOf(hole), green: !!greenOf(hole) };
    const est = greenIsEstimate(hole);
    const can = !!player && (player.acc ?? 99) < 25;
    const body = [
      h(
        'p',
        { class: 'small' },
        est
          ? 'This hole’s green isn’t drawn on the map, so Pin High has put a typical-sized green at the end of the hole line (dashed outline): front and back are estimates. Stand in the middle of the real green and tap “Green is here” to put it in the right place.'
          : has.tee && has.green
            ? 'This hole is mapped. If the tee or green is wrong, stand on it and tap below.'
            : `This hole isn’t fully mapped yet${has.green ? ' (green done)' : has.tee ? ' (tee done)' : ''}. Stand on the tee and tap “Tee is here”; stand in the middle of the green and tap “Green is here”. Pin High remembers it for next time.`,
      ),
      h(
        'div',
        { class: 'row' },
        h('button', { class: `btn ${has.tee ? '' : 'pri'}`, type: 'button', disabled: !can, onclick: () => setTee({ lat: player.lat, lon: player.lon }) }, 'Tee is here'),
        h('button', { class: `btn ${has.green && !est ? '' : 'pri'}`, type: 'button', disabled: !can, onclick: () => setGreen({ lat: player.lat, lon: player.lon }) }, 'Green is here'),
      ),
      h('p', { class: 'hint' }, can ? `GPS ±${Math.round(player.acc)} m.` : player ? `Waiting for a tighter GPS fix (±${Math.round(player.acc)} m).` : 'Needs your location: allow it when asked.'),
    ];
    if (has.tee && has.green) {
      const d = h('details', { open: mapCardOpen }, h('summary', null, h('b', est ? `Hole ${hole.number}: green estimated` : 'Fix this hole’s map')), h('div', { class: 'stack' }, body));
      d.addEventListener('toggle', () => (mapCardOpen = d.open));
      mapCard.append(d);
    } else mapCard.append(h('h3', `Map hole ${hole.number}`), ...body);
  }

  const holeBar = h('div', { class: 'hole-bar', role: 'tablist', 'aria-label': 'Holes' });
  const head = h('div', { class: 'row between' });
  const dist3 = h('div', { class: 'dist3' });
  const plEl = h('div', { class: 'stack', style: { gap: '6px' } });
  const svg = s('svg', { class: 'holemap', role: 'img', 'aria-label': 'Hole map' });
  const mapNote = h('p', { class: 'small mute' });
  const hazBox = h('div', { class: 'haz' });
  const logBox = h('div', { class: 'card stack' });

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
      h('div', { class: 'grid2' }, h('div', { class: 'stack' }, h('div', { class: 'mapbox' }, svg, zoomBtns), h('div', { class: 'row between' }, segmented('tap', [['target', 'Tap: target'], ['ball', 'Tap: my ball']], tapMode, (v) => (tapMode = v), { small: true, label: 'What a tap on the map sets' }), h('button', { class: 'btn small', onclick: () => ((layup = null), (manualBall = null), update()) }, 'Clear')), mapNote, mapCard), h('div', { class: 'stack' }, h('div', { class: 'card' }, h('h3', 'Hazards on your line'), hazBox), logBox)),
      h('p', { class: 'legend-free' }, 'Map data © OpenStreetMap contributors. Heights from Open-Meteo’s terrain model (90 m), so the slope figure is a guide.'),
    ),
  );

  function drawHoleBar() {
    const sl = holeBar.scrollLeft;
    clear(holeBar);
    const act = rounds.active();
    const mine = act && act.courseId === course.id ? act : null;
    for (const x of course.holes) {
      const rh = mine ? rounds.hole(mine, x.number) : null;
      const done = rh && playerStrokes(mine, rh, ME) != null;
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
    holeBar.scrollLeft = sl;
    // bring the current hole into view sideways only: never scroll the page
    requestAnimationFrame(() => {
      const c = holeBar.querySelector('[aria-current=true]');
      if (c) holeBar.scrollTo({ left: Math.max(0, c.offsetLeft - (holeBar.clientWidth - c.offsetWidth) / 2), behavior: 'smooth' });
    });
  }

  function goHole(n) {
    hole = course.holes.find((x) => x.number === n) || hole;
    layup = null;
    manualBall = null;
    view.z = 1;
    view.tx = 0;
    view.ty = 0;
    store.set('courseView', { courseId: course.id, hole: hole.number });
    const act = rounds.active();
    if (act && act.courseId === course.id && act.current !== hole.number && rounds.hole(act, hole.number)) {
      act.current = hole.number; // the scorecard follows the map
      rounds.saveActive(act);
    }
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
      return { p: teeOf(hole) || player, src: teeOf(hole) ? 'elsewhere' : 'gps' };
    }
    return { p: teeOf(hole) || greenOf(hole) || course.center, src: 'tee' };
  }

  // ---------- drawing ----------
  let geom = null;
  function drawMap() {
    if (!ready(hole)) return;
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
    const base = ([x, y]) => [W / 2 + (x - cx) * k, H - pad - (y - minY) * k];
    const toS = (q) => {
      const [bx, by] = base(q);
      return [bx * view.z + view.tx, by * view.z + view.ty];
    };
    const P = (p) => toS(rot(pr.xy(p)));
    const fromS = (sx, sy) => {
      const bx = (sx - view.tx) / view.z;
      const by = (sy - view.ty) / view.z;
      const x = (bx - W / 2) / k + cx;
      const y = (H - pad - by) / k + minY;
      // inverse rotation
      return pr.ll([x * cb + y * sb, -x * sb + y * cb]);
    };
    geom = { fromS, W, H, baseOf: (p) => base(rot(pr.xy(p))) };
    void maxX;
    void minX;
    const poly = (ring, fill, extra = {}) => s('path', { d: `M${ring.map((p) => P(p).map((v) => v.toFixed(1)).join(',')).join('L')}Z`, fill, ...extra });
    clear(svg);
    svg.append(s('rect', { x: 0, y: 0, width: W, height: H, fill: 'var(--map-bg)' }));
    for (const r of course.rough || []) svg.append(poly(r, 'var(--rough)', { opacity: 0.6 }));
    for (const f of course.fairways) svg.append(poly(f, 'var(--fairway)'));
    for (const f of course.tees) svg.append(poly(f, 'var(--tee)'));
    for (const g of course.greens) svg.append(poly(g.poly, 'var(--putt)', g.est ? { stroke: '#fff', 'stroke-width': 1.5, 'stroke-dasharray': '4 3', opacity: 0.75 } : { stroke: 'rgba(255,255,255,.5)', 'stroke-width': 1 }));
    for (const f of course.water) svg.append(poly(f, 'var(--water)'));
    for (const f of course.bunkers) svg.append(poly(f, 'var(--sand)', { stroke: 'rgba(0,0,0,.12)', 'stroke-width': 1 }));
    // yardage arcs from the middle of the green
    const gc = P(t.point);
    for (const yd of U.dl === 'yds' ? [100, 150, 200, 250] : [100, 150, 200]) {
      const r = U.dM(yd) * k * view.z;
      if (r > H * 1.3 * view.z) continue;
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
      if (bp.src === 'gps' && player?.acc) svg.append(s('circle', { cx: B[0], cy: B[1], r: Math.max(8, player.acc * k * view.z), fill: 'rgba(47,127,193,.18)' }));
      svg.append(s('circle', { cx: B[0], cy: B[1], r: 8, fill: bp.src === 'gps' ? '#2f7fc1' : '#fff', stroke: bp.src === 'gps' ? '#fff' : '#14211a', 'stroke-width': 2.5 }));
    }
  }
  function label(x, y, text) {
    const g = s('g');
    g.append(s('rect', { x: x - 20, y: y - 13, width: 40, height: 24, rx: 12, fill: 'rgba(12,51,36,.92)' }), s('text', { x, y: y + 5, 'text-anchor': 'middle', fill: '#ffd23f', style: 'font-size:15px;font-weight:700' }, text));
    return g;
  }

  // ---------- map gestures: tap, drag to pan, pinch or wheel to zoom ----------
  const ptrs = new Map();
  let g0 = null;
  let moved = false;
  let raf = 0;
  const redraw = () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => drawMap());
  };
  const local = (e) => {
    const r = svg.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const clampView = () => {
    view.z = Math.max(1, Math.min(10, view.z));
    if (view.z === 1) {
      view.tx = 0;
      view.ty = 0;
    }
  };
  const startGesture = () => {
    const ps = [...ptrs.values()];
    g0 = { z: view.z, tx: view.tx, ty: view.ty, ps: ps.map((p) => ({ ...p })) };
  };
  svg.addEventListener('pointerdown', (e) => {
    svg.setPointerCapture(e.pointerId);
    ptrs.set(e.pointerId, local(e));
    if (ptrs.size === 1) moved = false;
    startGesture();
  });
  svg.addEventListener('pointermove', (e) => {
    if (!ptrs.has(e.pointerId) || !g0) return;
    ptrs.set(e.pointerId, local(e));
    const ps = [...ptrs.values()];
    if (ps.length >= 2 && g0.ps.length >= 2) {
      const d0 = Math.hypot(g0.ps[0].x - g0.ps[1].x, g0.ps[0].y - g0.ps[1].y) || 1;
      const d1 = Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y);
      const m0 = { x: (g0.ps[0].x + g0.ps[1].x) / 2, y: (g0.ps[0].y + g0.ps[1].y) / 2 };
      const m1 = { x: (ps[0].x + ps[1].x) / 2, y: (ps[0].y + ps[1].y) / 2 };
      view.z = g0.z * (d1 / d0);
      clampView();
      const f = view.z / g0.z;
      view.tx = m1.x - (m0.x - g0.tx) * f;
      view.ty = m1.y - (m0.y - g0.ty) * f;
      moved = true;
      redraw();
    } else if (ps.length === 1) {
      const dx = ps[0].x - g0.ps[0].x;
      const dy = ps[0].y - g0.ps[0].y;
      if (Math.hypot(dx, dy) > 8) moved = true;
      if (moved && view.z > 1) {
        view.tx = g0.tx + dx;
        view.ty = g0.ty + dy;
        redraw();
      }
    }
  });
  const end = (e) => {
    const wasTap = ptrs.size === 1 && !moved;
    ptrs.delete(e.pointerId);
    if (ptrs.size) startGesture();
    else g0 = null;
    if (!wasTap || e.type !== 'pointerup' || !geom || !ready(hole)) return;
    const q = local(e);
    const p = geom.fromS(q.x, q.y);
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
  };
  svg.addEventListener('pointerup', end);
  svg.addEventListener('pointercancel', end);
  svg.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const q = local(e);
      const z0 = view.z;
      view.z = z0 * Math.exp(-e.deltaY * 0.0015);
      clampView();
      const f = view.z / z0;
      if (view.z > 1) {
        view.tx = q.x - (q.x - view.tx) * f;
        view.ty = q.y - (q.y - view.ty) * f;
      }
      redraw();
    },
    { passive: false },
  );
  /** Zoom to the green (or back out to the whole hole). */
  function greenView() {
    const t = target();
    if (!geom || !t.green) return;
    const pts = t.green.poly.map(geom.baseOf);
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const bw = Math.max(...xs) - Math.min(...xs) || 1;
    const bh = Math.max(...ys) - Math.min(...ys) || 1;
    view.z = Math.min(10, (geom.W * 0.55) / bw, (geom.H * 0.55) / bh);
    clampView();
    const cxg = (Math.max(...xs) + Math.min(...xs)) / 2;
    const cyg = (Math.max(...ys) + Math.min(...ys)) / 2;
    view.tx = geom.W / 2 - cxg * view.z;
    view.ty = geom.H / 2 - cyg * view.z;
    drawMap();
  }
  zoomBtns.className = 'zoom-btns';
  zoomBtns.append(
    h('button', { type: 'button', class: 'zb', 'aria-label': 'Zoom to the green', onclick: () => greenView() }, 'Green'),
    h('button', { type: 'button', class: 'zb', 'aria-label': 'Show the whole hole', onclick: () => ((view.z = 1), clampView(), drawMap()) }, 'Hole'),
  );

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
    const typical = greenIsTypical(hole);
    clear(dist3).append(cell(typical ? 'Front (est.)' : 'Front', front), cell(t.pin ? 'Flag' : 'Middle', mid, 'mid'), cell(typical ? 'Back (est.)' : 'Back', back));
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
    const greenNote = greenIsEstimate(hole) ? ' This green isn’t on the map: front and back assume a typical green at the end of the hole line.' : greenIsTypical(hole) ? ' Front and back assume a typical-sized green where you set it.' : '';
    mapNote.textContent = `${srcText}. Tap the map for a lay-up point, tap the green to move the flag.${greenNote}`;

    // plays like to the flag
    const toward = layup || t.aim;
    const dist = distance(pos, toward);
    const [zb, zt] = [cachedElevation(pos), cachedElevation(toward)];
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
    drawMapCard();
    if (!ready(hole)) {
      unmapped();
      return;
    }
    zoomBtns.hidden = false;
    drawMap();
    numbers();
    elevLater();
  }

  /** A hole without both a tee and a green: what we can show, and how to map it. */
  function unmapped() {
    zoomBtns.hidden = true;
    clear(svg);
    const W = svg.clientWidth || 360;
    const H = svg.clientHeight || 480;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.append(s('rect', { x: 0, y: 0, width: W, height: H, fill: 'var(--map-bg)' }), s('text', { x: W / 2, y: H / 2, 'text-anchor': 'middle', fill: '#fff', style: 'font-size:16px' }, 'Not mapped yet: see “Map hole” below'));
    clear(head).append(h('h2', { style: { color: 'var(--deep-ink)' } }, `Hole ${hole.number}`), h('span', { class: 'sub' }, hole.par ? `Par ${hole.par}` : ''));
    const g = greenOf(hole);
    const cell = (k, v, cls = '') => h('div', { class: cls }, h('div', { class: 'v num' }, v == null ? '–' : String(Math.round(U.d(v)))), h('div', { class: 'k' }, k));
    const mid = g && player ? distance(player, g) : null;
    const gr = hole.green >= 0 && player ? greenDepths(player, course.greens[hole.green].poly) : null;
    clear(dist3).append(cell('Front', gr ? gr.front : null), cell('Middle', mid, 'mid'), cell('Back', gr ? gr.back : null));
    clear(plEl).append(h('p', { class: 'sub' }, g ? (player ? 'To the middle of the green from you.' : 'Green mapped: yardages appear once GPS has you.') : 'Map the green to get yardages on this hole.'));
    clear(hazBox).append(h('p', { class: 'small mute' }, 'Shown once the hole is mapped.'));
    mapNote.textContent = '';
  }

  // ---------- round ----------
  function drawLogger() {
    const act = rounds.active();
    clear(logBox);
    if (act && act.courseId === course.id) {
      const rh = rounds.hole(act, hole.number);
      const st = rh ? playerStrokes(act, rh, ME) : null;
      logBox.append(
        h('h3', 'Round in progress'),
        h('p', { class: 'small' }, rh ? (st != null ? `You scored ${st === 0 ? 'a pick-up' : st} here.` : 'Score this hole on the scorecard.') : 'This hole isn’t part of your round.'),
        h('button', { class: 'btn flag', type: 'button', onclick: () => openRound() }, rh ? `Scorecard: hole ${hole.number}` : 'Scorecard'),
      );
      return;
    }
    logBox.append(
      h('h3', 'Play a round'),
      h('p', { class: 'small' }, 'A scorecard for you and up to three partners, with Stableford points and shots given by stroke index. Track your shots too for strokes gained and smart club distances.'),
      h(
        'button',
        {
          class: 'btn pri',
          onclick: async () => {
            if (act && !(await ask('Round in progress', `You have an unfinished round at ${act.courseName}. Save it and start here?`, 'Start new'))) return;
            if (act) rounds.finish();
            setupRound({
              course,
              onStart: (r) => {
                if (rounds.hole(r, hole.number)) {
                  r.current = hole.number;
                  rounds.saveActive(r);
                }
                openRound();
              },
            });
          },
        },
        'Start a round here',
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
  };
}
