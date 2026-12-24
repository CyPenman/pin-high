# ⛳ Pin High

A golf caddie that works out how far each shot **really** plays. It flies your own clubs through a physics model of the golf ball, with today's wind, temperature, air pressure and the slope to the target, then tells you the plays-like yardage, the club and where to aim.

It also maps your course from OpenStreetMap for GPS yardages (front, middle, back, hazards), keeps a scorecard for you and up to three partners with Stableford and a World Handicap System estimate, tracks your stats, and can score every shot with **strokes gained** and learn your real club distances from GPS.

It is an installable web app (PWA): open it once in Chrome on Android, add it to the home screen, and it runs full-screen and keeps working on the course with no signal.

**Live app:** https://cypenman.github.io/pin-high/ · **Full specification:** [docs/SPEC.md](docs/SPEC.md) (what was built, why, and how the ball-flight model was fitted and checked).

## What's inside

| | |
|---|---|
| **Shot** | Distance to the target, how far it's uphill or downhill, and the wind (live, or drag the arrow on the dial). Out comes the **plays-like number**, the club that lands pin high today, how far to aim off for the crosswind, what the gusts do, and a picture of today's flight against your stock flight. Point the phone at the target and lock it, and the live wind direction sets itself. |
| **Course** | Find courses near you or near a town, or add your own and map each hole as you play (stand on the tee, tap; stand on the green, tap). Each hole is drawn like a yardage book, rotated so it plays up the screen. GPS gives front, middle and back of the green, bunkers and water on your line ("212 to reach, 236 to carry"), and the plays-like number to the flag using the terrain height of the green. Pinch or tap **Green** to zoom in; tap the map to plan a lay-up, tap the green to move the flag. Courses are saved on the phone, so they work with no signal. Where a course's holes are on the map as lines but its greens aren't drawn, Pin High puts a typical-sized green at the end of each line (dashed) and marks front and back as estimates; stand on the real green and tap **Green is here** to move it. Tees and greens you set yourself are kept if the course is ever reloaded from the map. |
| **Scorecard** | A round screen built for one hand on the course: swipe or tap between holes, and score each player with one tap on a row of numbers centred on par (anything else under **…**, including a pick-up). Up to four players with their Handicap Indexes: shots received shown as dots by stroke index, Stableford points per hole and running totals. For you: putts, fairway left/hit/right, penalties and greenside bunker, with greens in regulation worked out. The hole strip along the top shows your scores in classic card marks (circles under par, squares over) with Out and In. GPS front/middle/back and the plays-like club sit right on the scoring screen, and **Yardage** takes your own number to the flag (rangefinder, marker post, sprinkler head; GPS only measures to the middle of the green) and works out how it plays with today's wind, air and slope: the wind's direction comes from GPS or the hole map where there is one, else from the phone's compass or a drag of the arrow; **Map** opens the hole map, and a bar on every other screen brings you back. Nothing on the page moves while you tap. |
| **Handicap** | Score differentials and an estimated Handicap Index, worked out the World Handicap System way (net double bogey, best 8 of the last 20, the table for fewer than 20). Enter your official index from the My EG app in Settings and that is used instead. |
| **Stats** | The Grint-style: scoring average, Stableford average, fairways (and which side you miss), greens in regulation, putts per round and per green, scrambling, sand saves, three-putts, penalties, scoring by par, and the share of eagles to doubles. |
| **Strokes gained** | Choose **Track shots** when you start a round. Stand by your ball and tap **Hitting from here** before each shot: GPS records the spot, the distance to the flag and the lie from the course map (tee, fairway, rough, bunker), guesses the club, and works out whether your drive found the fairway or missed left or right. On the green, just enter the putts and the first putt's length; the score fills itself in. Every shot is scored with **strokes gained** against the PGA Tour baseline from Mark Broadie's *Every Shot Counts*, split into off the tee, approach, around the green and putting, round by round. **What to practise** ranks the shot types costing you the most strokes per round and gives a drill for each. |
| **Bag** | Your clubs and how far each one carries. **Smart distances** measures your tracked shots by GPS (change the club on a shot with a tap), takes out the wind, temperature and roll with the flight model, and suggests your real carries. A **today's carries** table shows every club in today's air, into the wind, with the wind and how far a crosswind drifts it. **Best time to play** picks the calmest, driest three hours in the next two days. |
| **Learn** | What moves a yardage, worked out live for *your* club: wind, temperature, altitude, slope, humidity (it's a myth that damp air is heavy) and crosswind drift. Plus how the model works and what it leaves out. |

## How the plays-like number works

1. You enter your stock **carry** for each club and the conditions those numbers come from (a mild still day at sea level, by default).
2. Each club gets a launch angle and spin from TrackMan's published tour averages, slid between slower and faster swingers to match your speed, and a ball speed solved so it carries exactly your stock number.
3. For a shot, every club is flown again in today's air, with the wind and target height, through the same physics: gravity, drag, the lift that backspin gives a dimpled ball, spin dying away, and wind that's weaker near the ground and stronger higher up.
4. The plays-like number is the stock carry of the club that would land exactly on the target today.

The aerodynamic constants were fitted to TrackMan's tour tables (carry, peak height and landing angle for 22 club rows) and then checked against published wind studies: a 10 mph headwind costs a tour 7-iron 18 yards in the model (Golf Digest's simulation: 17; Golf Australia's testing: 17). Details in the spec.

**Rules of Golf:** distance and direction are fine in competition. Slope and plays-like (club advice from conditions) are not allowed in a competition round under Rule 4.3 unless a Local Rule says so. Use them in practice rounds and casual golf.

## Your data stays on your phone

Your bag, rounds and saved courses live in the browser on your phone. Nothing is uploaded and there are no accounts. **Bag → Settings → Back up** saves everything to a file; **Restore** loads it back (for example on a new phone).

The only network requests are to [Open-Meteo](https://open-meteo.com) (weather, terrain height, place search) and the [Overpass API](https://overpass-api.de) (OpenStreetMap course data). Both are free and need no keys.

## Put it on your phone

The app is plain HTML, CSS and JavaScript: GitHub Pages can serve it as it is.

### 1. Turn on GitHub Pages (one-time)

GitHub Pages on a free account needs a **public** repository. The repository holds only app code and no personal data.

1. On GitHub, open the **pin-high** repository → **Settings** → **Pages**.
2. *Build and deployment* → Source: **Deploy from a branch** → Branch: **main** / **(root)** → **Save**.
3. Wait a minute or two. The app is then live at **https://cypenman.github.io/pin-high/**.

### 2. Install it

1. Open that link in **Chrome** on your Android phone and allow location when asked.
2. Tap **⋮** → **Add to Home screen** (or **Install app**).
3. Open **Pin High** from the home screen. It runs full-screen, stays upright, and works offline from then on.

Updates: after a new version is pushed, the app picks it up the next time it's opened online and says "Pin High was updated". Close and reopen it to switch to the new version.

Pin High first lived in a folder of the CyPenman repository (https://cypenman.github.io/CyPenman/pin-high/). Both addresses are on the same site, so your bag, rounds and courses carry over to the new address.

## Development

No build step and no dependencies.

```bash
python3 -m http.server 8000          # then open http://localhost:8000
node --test tests/*.test.mjs         # 49 unit tests: physics, fit, plays-like, geometry, OSM, strokes gained, weather, WHS, scorecards, smart distances
node tools/build-sw.mjs              # run after changing any app file: refreshes the offline file list
node tools/calibrate.mjs --check     # show the flight model against the TrackMan tables
node tools/calibrate.mjs             # refit the aerodynamic constants
node tools/drive.mjs http://127.0.0.1:8000/ shots   # drive every screen in Chromium with fixture data, save screenshots
node tools/audit-phone.mjs http://127.0.0.1:8000/       # every screen as a Galaxy S23, upright and sideways: clipped boxes, overflow
```

Layout:

```
index.html, manifest.webmanifest, sw.js   PWA shell and offline service worker
css/app.css                               all styles
js/app.js                                 router, header, navigation
js/lib/flight.js                          ball-flight model (RK4: drag, Magnus lift, spin decay, wind profile)
js/lib/air.js                             air density with humidity, viscosity, pressure with altitude
js/lib/launchdata.js                      TrackMan tour averages (calibration data)
js/lib/clubs.js                           club types, fitting a club to a stock carry
js/lib/playslike.js                       plays-like solver, today's carries
js/lib/sg.js                              strokes-gained baseline, shot categories, practice priorities
js/lib/whs.js, score.js                   World Handicap System sums; scorecards, Stableford, stats
js/lib/coursecard.js, distances.js        par, stroke index and tees per course; smart club distances
js/lib/osm.js, geo.js                     OpenStreetMap course loading and parsing, course geometry
js/lib/weather.js, conditions.js          Open-Meteo forecast, terrain heights, place search; live or manual conditions
js/lib/sensors.js                         GPS, compass, screen wake lock
js/lib/store.js, rounds.js                on-device storage, the round in progress, sample rounds
js/lib/demo.js                            a small made-up course for trying the course screen anywhere
js/views/                                 screens: shot, course, round (scoring), scorecard (set-up, card), stats (rounds), bag, learn, settings
js/lib/track.js                           shot tracking: lie from the map, fairway side, club guess
tests/                                    unit tests and fixtures in the APIs' own response shapes
tools/                                    calibration, service worker list, icons, browser driver
```

## Credits and licences

- Weather, terrain heights and place search: [Open-Meteo.com](https://open-meteo.com), CC BY 4.0.
- Course maps: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, ODbL, via the Overpass API.
- Calibration data: TrackMan's published PGA Tour and LPGA Tour averages.
- Strokes-gained baseline: PGA Tour averages (ShotLink, 2004–2012) as published in Mark Broadie, *Every Shot Counts* (2014).
- **Barlow** and **Barlow Condensed** fonts: © The Barlow Project Authors, [SIL OFL 1.1](fonts/OFL-Barlow.txt).
