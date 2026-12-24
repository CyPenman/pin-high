# Pin High: Project Specification

| | |
|---|---|
| **What it is** | An installable web app (PWA) golf caddie: plays-like yardages from a ball-flight model, course GPS from OpenStreetMap, and strokes-gained round tracking |
| **Live app** | https://cypenman.github.io/pin-high/ |
| **Code** | https://github.com/CyPenman/pin-high (branch `main`, served by GitHub Pages) |
| **Status** | Version 2: scorecard, handicap, stats, smart distances, self-mapped courses |
| **Last updated** | 24 December 2026 |

This document explains what was built, why, and how it works. The [README](../README.md) is the short user guide.

---

## 1. Summary

Pin High answers the question every golfer asks over every approach shot: *what does this actually play?* It knows how far each of your clubs carries, takes the conditions now (live from Open-Meteo, or set by hand), and flies every club through a physics model of the golf ball to find the one that lands pin high. It shows the plays-like number, the club, the aim-off for crosswind and the effect of gusts, with a picture of the flight.

Around that core:

- **Course**: hole maps drawn from OpenStreetMap, with GPS front, middle and back of the green, hazards on your line, and the plays-like number to the flag worked out automatically from your position, the bearing to the green, the wind and the terrain height of the green.
- **Rounds**: shot-by-shot logging scored with strokes gained against the PGA Tour baseline, by part of the game, round by round, with the shot types costing the most strokes ranked as practice priorities.
- **Bag**: stock carries, today's carries in still air, into and down the wind, crosswind drift, and the best time to play in the next two days.
- **Learn**: what moves a yardage, worked out live for the player's own club, and how the model works.

It runs in Chrome on Android, installs to the home screen, and works offline on the course once a course has been loaded.

---

## 2. Background and goals

### The player

- Golf is their favourite hobby (alongside climbing, for which they built *Dry Rock*, a crag-dryness forecaster, and guitar, for which they built *Fret Forge* and a tuner).
- A programme/project manager: likes data, dashboards and knowing where effort pays off.
- Plays in the UK: wind and cold are the conditions that move yardages most.
- Uses an Android phone, and likes installable web apps that keep data on the phone (the pattern of Fret Forge and Dry Rock).

### Goals

1. Something genuinely useful on the course, not just interesting: a number to trust over a shot.
2. Grounded in real physics and real data, and honest about its limits (the same spirit as Dry Rock's weather model).
3. Personal: every number uses the player's own clubs.
4. Help improve, not only measure: tell the player what to practise.
5. Private and free: no accounts, no subscriptions, no uploads.

---

## 3. Research

| Source | Takeaway |
|---|---|
| Garmin "PlaysLike", Arccos, Shot Scope, 18Birdies, Golfshot | Plays-like distance and strokes gained are premium features, usually behind a subscription or sensors. Most plays-like features use simple rules of thumb rather than a flight model. |
| TrackMan tour averages (PGA Tour, LPGA) | The standard published launch data per club: ball speed, launch angle, spin, peak height, landing angle, carry. Used to fit the model. |
| Golf Digest wind simulation; Golf Australia wind testing; TrackMan on wind | Independent numbers for how far wind moves a shot, used to check the model after fitting. |
| Mark Broadie, *Every Shot Counts* (2014); PGA Tour strokes gained | The strokes-gained method and the tour baseline of expected strokes from each lie and distance. |
| OpenStreetMap golf tagging (`golf=hole`, `green`, `tee`, `fairway`, `bunker`, `water_hazard`, `pin`) | Many UK courses are mapped hole by hole. The Overpass API serves the data free, with CORS. |
| Open-Meteo | Free forecast API with surface pressure, humidity, 10 m wind and gusts; also a 90 m terrain-height API and a place search. Already used by Dry Rock. |
| Rules of Golf, Rule 4.3 | Distance and direction devices are allowed in competition; measuring elevation change, or advice on club selection from conditions, is not unless a Local Rule allows it. |

**The gap:** nothing free combines a real ball-flight model calibrated to the player's own clubs with course GPS and strokes gained, all on the phone with no account.

---

## 4. Decisions

| Question | Decision | Why |
|---|---|---|
| Native app or web app? | **Installable web app (PWA)**, no build step | The pattern of Fret Forge: no Play Store, updates by pushing to GitHub, works offline. Plain ES modules keep it easy to change. |
| How to work out plays-like? | **A ball-flight model**, not rules of thumb | Rules of thumb ("1% per mph") ignore that a wedge and a driver react differently, that headwinds hurt more than tailwinds help, and that slope matters more for flat-landing clubs. A model gets all of that from physics. |
| What does the player enter? | **Stock carry per club**, plus where those numbers come from | Every golfer knows (roughly) how far their clubs carry. Launch and spin are filled in from published averages at the player's speed. Launch-monitor numbers can override them in the data model. |
| Plays-like defined as? | **The stock carry of the club that would land exactly on the target today** | It is the number a golfer can act on: compare it with your stock yardages and pick the club. |
| Weather source | **Open-Meteo**, live at the player's position, cached for offline | Free, no key, CORS, and already proven in Dry Rock. Surface pressure (not sea-level) is what the air density needs. |
| Wind near the ground | **Logarithmic wind profile over grass** | The forecast wind is at 10 m. The ball flies from 0 to 30 m: a punch shot feels less wind than a high wedge. Plus a shelter setting, because a parkland among trees sees less than the forecast. |
| Course maps | **OpenStreetMap via Overpass**, drawn by the app as SVG | No tile server, no key, works offline once loaded, and drawn like a yardage book with each hole pointing up the screen. |
| Slope on the course | **Open-Meteo terrain heights (90 m model)** for the ball and the flag | Phone GPS altitude is too noisy. A 90 m terrain model is coarse but catches real elevation changes; the app labels it as a guide. |
| Strokes-gained baseline | **PGA Tour (Broadie)** | The standard, published baseline. Every amateur loses to it; the analysis focuses on *where* you lose the most. Amateur baselines are not published to the same standard. |
| Practice priorities | **Rank shot types by strokes lost per round** | Frequency matters as much as how bad a shot is: losing a little on 15 approaches can cost more than one disaster. |
| Hosting | **Its own repository, served by GitHub Pages** (like Fret Forge) | Free and HTTPS (which GPS and offline support need). It started in a folder of the CyPenman repository and moved here with its history. |
| Name | **Pin High** | The golf phrase for a ball that finishes level with the flag: exactly what the plays-like number is for. |

---

## 5. Ball-flight model

### 5.1 Physics

The ball is a point mass (45.93 g, 42.67 mm) acted on by gravity, drag and Magnus lift, integrated with fourth-order Runge–Kutta at 20 ms steps (`js/lib/flight.js`). The frame has x down the target line, y to the left, z up.

- **Drag** acts against the ball's velocity relative to the air: F = ½ρA·C<sub>D</sub>·v<sup>2</sup>.
- **Lift** acts along (spin axis × relative velocity): F = ½ρA·C<sub>L</sub>·v<sup>2</sup>. Pure backspin gives lift straight up; a tilted axis curves the ball.
- **Spin decays** exponentially, ω(t) = ω<sub>0</sub>e<sup>−t/25 s</sup>.
- **Wind** is given at 10 m and scaled with height by the logarithmic boundary layer, u(z) = u<sub>10</sub>·ln(z/z<sub>0</sub>)/ln(10/z<sub>0</sub>), with z<sub>0</sub> = 0.03 m (open mown grass) and z held at 1 m or above. The ball feels 60% of the forecast wind at 1 m and 119% at 30 m.
- **Air density** includes humidity (dry air and water vapour as separate ideal gases, Tetens saturation pressure). Station pressure comes from Open-Meteo, or from the altitude by the standard atmosphere when set by hand.
- **Slope**: the flight ends where the ball comes down through the target's height. If it never climbs that high it lands short, into the slope.

### 5.2 Aerodynamic coefficients

Both depend on the spin parameter S = rω/v:

- C<sub>D</sub> = 0.176 + 0.7226·S − 0.505·S<sup>2</sup> (held level beyond S = 0.7)
- C<sub>L</sub> = 0.6044·S / (S + 0.2477)

These were fitted (Nelder–Mead, `tools/calibrate.mjs`) to TrackMan's tour tables: carry, peak height and landing angle for 12 PGA Tour and 10 LPGA rows, taken as 25 °C at sea level. Several forms were tried:

| Form | Fit (cost) | Note |
|---|---|---|
| C<sub>D</sub> linear in S and Reynolds number, saturating C<sub>L</sub> | 76 | |
| Plus a drag rise below Re ≈ 90,000 | 64 | Best fit, **rejected**: see below |
| Plus Reynolds-dependent lift | 51 | Rejected for the same reason, and the lift trend was implausible |
| **C<sub>D</sub> quadratic in S, saturating C<sub>L</sub>** | **72** | **Chosen** |

The Reynolds-number terms fitted better, but they had only learned that fast clubs carry relatively further, and because Reynolds number scales with air density they made thin air *drag more*: a driver carried no further at a mile high, and cold air carried further. Both are wrong, so the chosen model has coefficients that depend on spin only, and density acts through ρ alone.

### 5.3 How well it fits

Carry (yards) and peak height (yards), model / TrackMan:

| Club | PGA carry | PGA height | LPGA carry | LPGA height |
|---|---|---|---|---|
| Driver | 270 / 275 | 34 / 32 | 221 / 218 | 26 / 25 |
| 5-wood | 232 / 230 | 33 / 31 | 189 / 185 | 26 / 26 |
| 4-iron | 203 / 203 | 29 / 28 | 167 / 169 | 24 / 24 |
| 6-iron | 180 / 183 | 32 / 30 | 151 / 152 | 26 / 25 |
| 7-iron | 165 / 172 | 32 / 32 | 141 / 141 | 26 / 26 |
| 9-iron | 145 / 148 | 32 / 30 | 121 / 119 | 26 / 26 |
| PW | 133 / 136 | 33 / 29 | 109 / 107 | 24 / 23 |

The mean carry error over all 22 rows is about 3 yards. Landing angles mostly come out 1–6° shallower than TrackMan's. These absolute errors do not reach the player: each of their clubs is re-fitted to its own stock carry (section 6). What matters is how the model *responds* to conditions, checked next.

### 5.4 Checks against independent data

None of these numbers were used in the fit.

| Effect | Model | Published |
|---|---|---|
| 10 mph headwind, tour 7-iron (uniform wind) | −18 yd | −17 yd (Golf Digest simulation), −17 yd (Golf Australia testing) |
| 10 mph tailwind, tour 7-iron | +14 yd | +13 yd (Golf Digest), about +15 yd (Golf Australia) |
| 10 mph headwind, driver | −18 yd | −18 yd (Golf Australia) |
| 20 mph, driver into / behind | −40 / +25 yd | −41 / +33 yd for a 300-yard carry (Golf.com) |
| 20 mph headwind vs tailwind | hurts 1.8× as much | "almost twice as much" (TrackMan) |
| A mile high (1,609 m) | +7% driver, +9% irons | commonly quoted 6–10% |
| 25 °C → 5 °C, air only | −8 yd driver, −6 yd 7-iron | rules of thumb of 2–3 yd per 10 °F, ball and body effects on top |

`tests/physics.test.mjs` holds the fit and the wind checks as tests.

---

## 6. Fitting the player's clubs

`js/lib/clubs.js` has 22 club types, from driver to lob wedge. Each has two anchors, a slower and a faster player: [ball speed, launch angle, spin]. Where TrackMan publishes both (driver, 5-wood, 4-iron to PW) they are the LPGA and PGA Tour rows. The others (3-wood, 7-wood, 9-wood, hybrids, 2-iron, 3-iron's slow anchor and the wedges) are estimates placed between or beyond the published rows, marked `est.` in the code.

For a club with a stock carry *C*:

1. Guess a ball speed, read launch and spin off the line between the anchors at that speed (slower players launch higher with a little less spin).
2. Fly it in the reference conditions (the player's choice; default 15 °C at sea level, still).
3. Bisect on ball speed until it carries *C*.

The test suite refits a sample bag and checks every club carries its stock number to within 0.3 yards.

## 7. Plays-like

`js/lib/playslike.js`:

1. Wind is resolved into the shot's frame from the forecast direction and the bearing to the target: along (helping or into) and across.
2. Every club is flown in today's air, with that wind, to the target's height.
3. Each club gives a pair (carry today, stock carry). The plays-like number for a target *D* interpolates the stock carry between the two clubs whose carries today bracket *D*; beyond the bag it scales by the nearest club.
4. The breakdown runs the same calculation in layers: air only, then plus the slope, then plus the wind. The chips show each layer's change.
5. The recommended club is the one whose carry today is closest to the target; "lands 4 short" is its difference. The aim-off is the club's sideways drift at landing. If gusts are forecast, the calculation is repeated at the gust speed.
6. "Out of reach" is shown when even the longest club comes up more than 20 yards short.

Shot direction comes from the phone's compass (point and lock), the dial (drag the wind arrow round the target), or, on the Course screen, the bearing from the player to the flag.

## 8. Course

`js/lib/osm.js` asks Overpass for golf courses near a point (`leisure=golf_course`, ways and relations, with centres), then for one course's features inside its boundary (`map_to_area`): holes, greens, tees, fairways, bunkers, water (`golf=water_hazard`, `lateral_water_hazard`, `natural=water`), rough and pins.

Parsing:

- Multipolygon greens and bunkers are stitched from their member ways into rings.
- Each hole line is matched to the green containing (or nearest) its end. Lines drawn the wrong way (green to tee) are flipped when their start is the one on a green.
- Holes are numbered from `ref`, duplicates dropped, and a missing par guessed from length.
- If Overpass has no area for the boundary (it builds areas only for some ways, and with a delay for new ones), the app asks again for everything in the boundary's bounding box and keeps what lies inside the outline.
- A timeout or overload reported by Overpass sends the request to a second public server.
- The course is stored compactly (6-decimal coordinate pairs) for offline use.

Yardages (`js/lib/geo.js`, a local flat projection, accurate well under a metre over a course):

- **Front/back** are where the line from the player through the green's centre crosses the green's outline; **middle** is the centre, or the flag if the player has tapped one.
- **Hazards**: each bunker or water outline within 30 m of the line is projected onto it, giving the distance to reach and to carry it, and which side it lies.
- The ball position is GPS when the player is on the hole being viewed, a point the player placed by tapping, or the hole's tee (for previewing).
- Slope uses Open-Meteo terrain heights for the ball and the flag, cached per point.

The map is SVG: the hole is rotated so the tee-to-green line points up the screen, with 100/150/200/250 arcs from the middle of the green, like a yardage book.

A small made-up course (`js/lib/demo.js`) in Overpass's own format lets the course screen be tried anywhere and gives the tests a known layout.

## 9. Strokes gained

`js/lib/sg.js`. Each stroke is recorded from where it was played: lie (tee, fairway, rough, bunker, trouble, green) and distance to the hole (yards off the green, feet on it).

- Expected strokes to hole out come from Broadie's PGA Tour tables (ShotLink 2004–2012), interpolated by distance. Rows outside the published range (for example fairway shots under 20 yards, recovery under 100) are estimates, marked `est.`.
- Strokes gained for a shot = E(start) − E(next start) − 1 − penalty strokes. A hole's total is E(tee) − strokes taken.
- Categories follow the PGA Tour: off the tee (tee shots on par 4s and 5s), approach (everything else from beyond 50 yards, including par-3 tee shots), around the green (inside 50 yards, not on the green), putting.
- Practice priorities split those into 13 shot types (approaches by distance band, chips vs bunker shots, putts by length) and rank them by strokes lost per 18 holes, each with a drill.
- Classic stats ride along: score, putts, greens in regulation, fairways hit, three-putts.

Tracking on the course takes one tap per stroke off the green (see section 10a); putts are a count plus the first putt's length. A penalty stroke attaches to the shot that caused it.

Three sample rounds (`rounds.sampleRound`, about a 12-handicap profile: averaging roughly 84 on a par 72, 33 putts, 6 greens) let the analysis be explored before playing.

## 10. Version 2: from caddie to golf app

Asked to turn Pin High into a fully fledged app, taking ideas from mScorecard, The Grint and 18Birdies.

| App | What it does well | What Pin High took |
|---|---|---|
| **mScorecard** (UK) | The club golfer's scorecard: players, playing handicaps, shots received by stroke index, Stableford, competitions | Scorecard for up to four players, shots shown as dots, Stableford points live, Out/In/Total card |
| **The Grint** | Handicap tracking and a deep but simple stats page | WHS handicap estimate with a trend; fairways, GIR, putts, scrambling, sand saves, par-type averages, score distribution |
| **18Birdies** | GPS, plays-like, shot tracking, smart club distances, sharing | Shot tracking with the club, smart distances (here with the weather taken out by the flight model), share the card |

Decisions:

| Question | Decision | Why |
|---|---|---|
| Two ways to score | **Scorecard** (strokes, putts, fairway, bunker, penalties) or **Track shots** (also each stroke's GPS position, for strokes gained) | Most golfers won't log every stroke every round; both feed the same stats. |
| Official handicap | **Estimate only, labelled as such**; the official index can be entered | The official index comes from the national body (England Golf's My EG), which also applies the playing-conditions calculation and caps that need everyone's scores. |
| Handicap rules | Course Handicap = Index × Slope/113 + (Course Rating − Par); Playing Handicap = 95% (unrounded Course Handicap) for Stableford and medal; net double bogey for adjusted scores; Rule 5.2a table for fewer than 20 differentials; 18-hole rounds only | Rules of Handicapping (2024) and England Golf's guidance. Checked against England Golf's worked examples in the tests. |
| Course card data | **From OpenStreetMap** (`par`, `handicap` tags on holes), **corrected by the player** and remembered per course; tees with rating and slope added once from the scorecard | OSM rarely has ratings and sometimes lacks stroke indexes. |
| Courses OSM doesn't have | **Map it yourself with GPS**: tee here, green here; snaps to a mapped green within 25 m, else draws a typical 28 × 24 m green | Makes every course usable on day one; the map fills in as you play. |
| Smart distances | Median of GPS shots from tee/fairway/rough with a club and a fix better than 15 m; drop shots outside 60–135% of stock; scale each to the reference air with the flight model using that moment's weather and the shot's direction; take off roll by club and ground firmness; suggest only after 3 shots and a real difference | GPS gives totals, not carries; the weather on the day can move a 7-iron 20 yards. |
| Map | Pinch and drag to zoom and pan, mouse wheel on a computer, **Green** button for a green view | Front/back and flag placement need a close look at the green. |
| Sharing | The card as text through the phone's share sheet (WhatsApp, messages), or copied | Works everywhere, no accounts. |

Not built (they need a server, which Pin High deliberately doesn't have): live leaderboards with friends, social feeds, club competitions and official score submission.

## 10a. Version 3: scoring like a scorecard app

Feedback from the first rounds: scoring sat under the map, each tap redrew the screen and jumped the page to the top, and logging every stroke (lie, distance, **Hit it**) was too much on the course. Asked to make it much closer to The Grint and as simple as possible.

| Question | Decision | Why |
|---|---|---|
| Where scoring lives | **Its own round screen** (`#round`), with the app's tabs hidden and a fixed bar for previous hole, **Map** and next hole; a docked bar on every other screen leads back | Scoring is the job during a round; the map is a tap away rather than in the way. |
| Entering a score | **One tap** on a row of six numbers from par − 2 to par + 3, with par marked; **…** for anything else, a pick-up or clearing it; the same row for every player | The common scores take one tap with no keyboard; four players fit on a 360 px phone. |
| Your stats | Putts 0–3 and 4+, tee shot ← / Fairway / →, penalties, greenside bunker; GIR worked out from score and putts | The stats The Grint's simple mode keeps, each a single row of buttons. |
| No page jumps | Each tap repaints only the scoring parts, in place; the hole strip scrolls itself sideways only (`scrollIntoView` was what dragged the page up); the scroll position is held across each change. The test driver taps eight controls with the page scrolled down and fails if it moves a pixel | The bug the player reported. |
| Changing hole | Swipe left or right, tap the strip, or the bar; the new hole slides in from the side and the page returns to its top | A new hole starts at the hole's numbers. |
| The card on screen | The hole strip shows your score in classic marks (circle birdie, double circle eagle, square bogey, double square double bogey) with Out and In; the full card uses the same marks | Readable at a glance, like a paper card. |
| Shot tracking | **Hitting from here**: one tap by the ball records the GPS position, the distance to the flag, the lie from the course map, a club guess and the weather; the second shot's position decides fairway hit or missed left or right. Putts are a count and the first putt's length (3, 6, 10, 15, 25, 40+ ft), not one tap each | One tap per full shot is about what golfers will do; pacing every putt is not. |
| What the record is | The **scorecard is the record** (version 3 rounds). Tracked shots are added to it: the score fills itself in from shots + putts + penalties until set by hand, and a hole whose shots don't add up still scores normally but is left out of strokes gained, with a note saying why | A forgotten tap never costs a score. |
| Strokes gained from putts | The first putt is at the length entered; later putts get a typical leave. A hole's putting strokes gained is E(first putt) − putts whatever the later lengths, so totals are exact and only the split between short-putt buckets is estimated | Telescoping sums. |
| Rounds already started | An unfinished round from the previous version is converted when opened: strokes and putts to the card, strokes off the green to tracked shots | Nothing lost mid-round. |

## 10b. Courses with hole lines but no greens

Some courses on OpenStreetMap have only the hole lines (tee to green, numbered) and no greens, fairways or bunkers: the player's home course, Batchwood Hall, is one. Pin High drew those holes as a bare line with only a middle yardage.

| Question | Decision | Why |
|---|---|---|
| Front and back with no green outline | **A typical green** (28 m deep, 24 m across, long axis along the last leg of the hole) centred on the end of the hole line, marked as an estimate: dashed on the map, "Front (est.)" and "Back (est.)" on the course screen, "≈" on the round screen | Mappers end the hole line in the middle of the green, so the middle is right; a typical depth gives useful front and back numbers as long as they're labelled. |
| Correcting it | **Green is here** moves this hole's estimated (or previously set) green to where the player stands, keeping the hole line's bends; a green drawn on the map within 25 m is used instead | One tap per hole, the next time the player is on it. |
| Reloading a course | Tees and greens the player set are kept when the course is loaded from the map again; a green the map has since gained within 25 m replaces the player's typical shape | The map improves over time; the player's corrections shouldn't be lost meanwhile. |
| Lines drawn green to tee | Flipped only when the line actually starts on a green (within 8 m), not just nearer a green than its end | A tee often sits beside the previous green; the looser rule flipped such holes on part-mapped courses (caught by a test). |

## 10c. Your own yardage during a round

Asked for: enter the distance to the hole during a round and have the wind worked out for it.

| Question | Decision | Why |
|---|---|---|
| Where | A **Yardage** button on every hole of the round screen, opening a panel with the result on top and the inputs below; afterwards the hole shows "Your 152 plays 158 · 7-iron" until it's changed, cleared, the shot is tracked or the hole changes | Most golfers have a number from a rangefinder or a marker post even where GPS has nothing. |
| Distance | **Your number first.** The box opens empty with the number pad up (focused inside the tap, so phones show the keypad), and the result follows each digit; −10/−5/+5/+10 and, when on the hole, the GPS number as a button labelled "(middle)" or "(flag)" | The player ranges the flag on most holes. GPS measures to the middle of the green (or a flag placed on the map), so it shouldn't be the default; it still sets the shot's direction. |
| Rangefinder slope mode | A note: type the straight-line number, because Pin High adds slope itself | Otherwise slope would be counted twice. |
| GPS line on the hole | Says what it measures to: "Middle plays 158" or "Flag plays 158" | So a GPS number is never mistaken for a flag yardage. |
| Wind direction | **From GPS** (you to the flag) when on a mapped hole; else **from the hole map**: the point that far back along the hole line, to the green, so doglegs come out right; else the phone's **compass** (aim at the flag and lock) or **drag the arrow**. Until set on an unmapped hole it's taken as into you, and the panel says so | Wind strength and direction come from the live forecast; only the shot's line is needed. |
| Slope | From the terrain model at both ends when there is a map or GPS ("Map +8"), else Level and ±15/30 ft buttons | Same model as the course screen; quick buttons where there's nothing to go on. |
| Tracking | A shot entered by hand starts from this yardage, and marking a shot uses it up | The number was for that shot. |

## 11. Data and privacy

Everything is in the browser's localStorage on the phone: settings, bag, rounds (with partners' names and indexes as you typed them), the round in progress, saved courses and their card corrections, the last forecast. There is no server of our own. Network requests go only to Open-Meteo (forecast, terrain heights, place search) and Overpass (course data), and carry nothing but map coordinates or a place name. A backup file can be saved and restored from Settings.

## 12. Testing

- `node --test tests/*.test.mjs`: 63 unit tests covering air density, the wind profile, the fit to TrackMan, time-step independence, club fitting, plays-like (reference conditions, wind, slope, temperature, altitude, crosswind, gusts), published wind studies, geometry (distance, bearing, green depths, hazards), OSM parsing (multipolygons, flipped holes, numbering, storage round trip, the bounding-box fallback, a server timeout), weather parsing, the best-time-to-play window, and strokes gained (baseline values, telescoping totals, penalties, categories, round stats, sample rounds); WHS (course and playing handicap against England Golf's example, strokes received including plus handicaps and nine holes, net double bogey, adjusted gross, differentials, the index table); scorecards (Stableford totals, nine-hole allocation, statistics, first-version rounds still loading); smart distances (what is measured, headwind normalisation, mishits, suggestions); shot tracking (putts added for strokes gained, holes that don't add up, penalties on the right shot, lie from the map, fairway side, upgrading a round in progress); estimated greens (placement, depth along the last leg, drawn greens left alone, storage, courses saved earlier, keeping the player's tees and greens on reload, a point a given distance back along a dogleg); and that every app script parses.
- `tools/drive.mjs` drives every screen in Chromium at phone size with Open-Meteo and Overpass answered from fixtures in their own response formats: live weather, a course search, a hole map, a tracked round with a partner (tee shot and approach marked by GPS, putts, the score filling itself in, fairway found from GPS), the page holding still through eight taps with the page scrolled down, the card, the map and back, finishing, a scorecard-only round with a pick-up, the rounds analysis, Learn and Settings. It fails on any page error or any of those checks.
- `tools/audit-phone.mjs` runs every screen and state as a Samsung Galaxy S23 (360 × 780 CSS pixels), upright and sideways, and fails if a number box is clipped, anything runs off the screen or the page scrolls sideways. It caught the first version's club carry boxes, squeezed to 9 px in portrait.
- Checked at 320, 360 and 412 px (phones), 1280 px (desktop), light and dark, and offline (service worker) with the network cut.
- **Not yet checked against the live services.** The build sandbox could not reach Open-Meteo or Overpass, so those integrations are tested against fixtures in the services' documented response formats. The first real course search is the moment to watch.

## 13. Limits and next steps

- **Carry only.** Roll varies too much with ground conditions to model honestly.
- **Normal strike only.** Fliers, thins and wet balls fly differently.
- **Cold ball and body** effects are not in the model (air only).
- **OSM coverage**: a course with no holes mapped shows a message; anyone can add them on openstreetmap.org.
- **Terrain heights** are from a 90 m model: right for big elevation changes, blurred for small ones.
- Possible next steps: club-by-club dispersion from logged shots (to aim at the safe side of greens), a "strokes gained vs your handicap" baseline once enough rounds exist, and a watch-sized view.
