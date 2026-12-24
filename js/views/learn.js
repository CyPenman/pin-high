// Learn: what moves a yardage, worked out live for the player's own club, and how the model works.
import { h, clear } from '../lib/ui.js';
import * as store from '../lib/store.js';
import { makeUnits } from '../lib/units.js';
import { simulate, MPH, YD, FT } from '../lib/flight.js';
import { airState, standardPressure } from '../lib/air.js';
import { refAirFrom } from '../lib/clubs.js';

export function render(root) {
  const S = store.settings();
  const U = makeUnits(S.units);
  const clubs = store.fitted();
  let club = clubs.reduce((a, c) => (!a || Math.abs(c.stockCarry - 150 * YD) < Math.abs(a.stockCarry - 150 * YD) ? c : a), null);
  const box = h('div', { class: 'effects' });
  const pick = h(
    'select',
    { id: 'learn-club', 'aria-label': 'Club to show', style: { maxWidth: '220px' } },
    clubs.map((c) => h('option', { value: c.typeId, selected: c === club }, `${c.name} (${Math.round(U.d(c.stockCarry))} ${U.dl})`)),
  );
  pick.addEventListener('change', () => {
    club = clubs.find((c) => c.typeId === pick.value);
    draw();
  });

  root.append(
    h(
      'section',
      { class: 'hero' },
      h('div', { class: 'wrap stack', style: { paddingTop: '10px' } }, h('h1', 'Why the yardage changes'), h('p', { class: 'sub' }, 'Every number below is your own club flown through the same ball-flight model the Shot screen uses. Change the club to see how a driver and a wedge react differently.'), h('div', { class: 'row' }, pick)),
    ),
    h('div', { class: 'wrap section stack' }, box, prose(U)),
  );

  function draw() {
    if (!club) {
      clear(box).append(h('p', 'Add clubs to your bag first.'));
      return;
    }
    const ref = refAirFrom(S.ref);
    const base = simulate(club.launch, ref).carry;
    const carry = (env, opts) => simulate(club.launch, env, opts).carry;
    const air = (tempC, altM = S.ref.altitudeM || 0, rh = S.ref.rhPct ?? 60) => airState({ tempC, pressureHpa: standardPressure(altM), rhPct: rh });
    const refT = S.ref.tempC;
    const mph = U.wl === 'mph' ? [5, 10, 15, 20, 25] : U.wl === 'km/h' ? [8, 16, 24, 32, 40] : U.wl === 'kn' ? [5, 10, 15, 20, 25] : [2, 4, 6, 8, 10];
    const toMs = (v) => U.wMs(v);
    const windRows = mph.flatMap((v) => [
      [`${v} ${U.wl} into`, carry({ ...ref, wind: { x: -toMs(v), y: 0 } }) - base],
      [`${v} ${U.wl} behind`, carry({ ...ref, wind: { x: toMs(v), y: 0 } }) - base],
    ]);
    const temps = [0, 5, 10, 20, 25, 30].filter((t) => Math.abs(t - refT) > 0.5);
    const tempRows = temps.map((t) => [`${Math.round(U.t(t))}${U.tl}`, carry(air(t)) - base]);
    const alts = U.el === 'ft' ? [500, 1000, 2500, 5000, 7500] : [150, 300, 750, 1500, 2250];
    const altRows = alts.map((a) => [`${a.toLocaleString()} ${U.el} up`, carry(air(refT, (S.ref.altitudeM || 0) + U.eM(a))) - base]);
    const slopes = U.el === 'ft' ? [-40, -20, -10, 10, 20, 40] : [-12, -6, -3, 3, 6, 12];
    const slopeRows = slopes.map((v) => [`${v > 0 ? '+' : '−'}${Math.abs(v)} ${U.el}`, carry(ref, { targetZ: U.eM(v) }) - base]);
    const humRows = [10, 50, 90].map((rh) => [`${rh}% at ${Math.round(U.t(25))}${U.tl}`, carry(air(25, S.ref.altitudeM || 0, rh)) - carry(air(25, S.ref.altitudeM || 0, 50))]);
    const cross = toMs(mph[1]);
    const driftRows = clubs.map((c) => [c.name, Math.abs(simulate(c.launch, { ...ref, wind: { x: 0, y: -cross } }).lateral)]);

    clear(box).append(
      effect('Wind', `Straight into or straight behind, the wind at 10 m above the course (the forecast number). Into the wind costs more than the same wind behind gives back: the ball flies longer through it, and the extra air speed adds lift that sends it up and steeply down.`, windRows, U),
      effect('Temperature', `Against your reference of ${Math.round(U.t(refT))}${U.tl}. Cold air is denser, so it drags more. This is the air only: a cold ball and a cold body lose a little more on top, so keep balls in a pocket in winter.`, tempRows, U),
      effect('Altitude', 'Thinner air means less drag and less lift. A mountain course is a big deal; most UK courses are within a few hundred feet of the sea, so this is mostly about trips.', altRows, U),
      effect('Slope', 'Where the target sits above or below you. Uphill, the ball meets the ground earlier on the way down; downhill it falls further. The steeper a club comes down, the less the slope matters.', slopeRows, U),
      effect('Humidity', 'The myth is that damp air is heavy. Water vapour is lighter than dry air, so humid air flies a touch further. It is a yard at most: wet grass and a wet ball matter far more.', humRows, U),
      effect(`Crosswind: ${mph[1]} ${U.wl}`, 'How far a crosswind blows each club sideways by the time it lands. The longer the ball is in the air, the more it drifts.', driftRows, U, true),
    );
  }
  draw();
}

function effect(title, text, rows, U, absolute = false) {
  const max = Math.max(1, ...rows.map((r) => Math.abs(r[1])));
  return h(
    'div',
    { class: 'card effect' },
    h('h3', title),
    h('p', { class: 'small mute' }, text),
    h(
      'div',
      { class: 'rows' },
      rows.map(([label, m]) => {
        const v = Math.round(U.d(m));
        const w = (Math.abs(m) / max) * 100;
        return h(
          'div',
          { class: 'r' },
          h('span', label),
          h('div', { class: 'b', 'aria-hidden': 'true' }, h('span', { class: m < 0 && !absolute ? 'neg' : '', style: { width: `${w.toFixed(1)}%` } })),
          h('span', { class: 'n' }, absolute ? `${v}` : v > 0 ? `+${v}` : v < 0 ? `−${-v}` : '0'),
        );
      }),
    ),
    h('p', { class: 'small mute', style: { marginTop: '6px' } }, absolute ? `${U.dl} sideways` : `Change in carry, ${U.dl}`),
  );
}

function prose(U) {
  void U;
  return h(
    'div',
    { class: 'prose' },
    h('h2', 'How Pin High works it out'),
    h('p', 'Each club in your bag becomes a ball launched at a speed, an angle and a spin. Launch angle and spin come from TrackMan’s published averages for tour players, slid between slower and faster swingers to match your speed. The ball speed is then solved so the club carries exactly your stock number in your reference conditions.'),
    h('p', 'For a shot, every club is flown again through today’s air with the wind and the target height, using the same physics: gravity, air drag and the lift that backspin gives a dimpled ball, with the spin slowly dying away. The wind is weaker near the ground and stronger higher up, as it is over real grass, so a high wedge feels more of it than a low punch.'),
    h('p', 'The plays-like number is the stock carry of the club that would land exactly on the target today. If your 7-iron goes 148 and today it would only reach 130, a 150-yard shot needs about a 5-iron, so it plays like the 5-iron’s number.'),
    h('h2', 'What the model was checked against'),
    h('p', 'The drag and lift curves were fitted to TrackMan’s tour tables (carry, peak height and landing angle for every club from driver to pitching wedge, for men and women). It reproduces those carries to within a few yards on average. Checked against published wind studies it lands within a yard or two: a 10 mph headwind costs a tour 7-iron about 18 yards (Golf Digest’s simulation: 17; Golf Australia’s testing: 17), and the same wind behind adds about 14. It also gives 6–10% more carry at a mile high and about three yards per 10°C on a mid-iron.'),
    h('h2', 'What it leaves out'),
    h('ul', null, h('li', 'Roll after landing. Pin High works in carry, which is what matters into a green.'), h('li', 'Your strike. A thin or heeled shot, or a flier from wet rough, flies differently: the model flies your normal shot.'), h('li', 'Cold balls and cold bodies, rain on the ball, and swirling wind among trees. Use the shelter setting, and trust what you see the flag and treetops doing.')),
    h('h2', 'The Rules of Golf'),
    h('p', 'Rule 4.3 lets you use a device for distance and direction in competition, but not one that measures elevation change or recommends a club from your position, unless a Local Rule allows it. Course yardages are fine in competition; keep the plays-like and slope numbers for practice rounds and casual golf.'),
    h('h2', 'Strokes gained'),
    h('p', 'Strokes gained, from Professor Mark Broadie’s work for the PGA Tour, scores each shot by how much closer to holing out it left you. A tour pro takes 2.80 shots on average from 100 yards in the fairway and 1.63 from 10 feet on the green. Hit it from 100 yards to 10 feet and you have used one shot to save 1.17, so that shot gained 0.17. Add the shots up by type and you see exactly where your strokes go.'),
  );
}
