// Settings: units, theme, backup and restore, about.
import { h, segmented, toast, ask } from '../lib/ui.js';
import * as store from '../lib/store.js';

export function render(root) {
  const S = store.settings();
  const setUnit = (k) => (v) => {
    store.saveSettings({ units: { ...store.settings().units, [k]: v } });
    toast('Saved');
  };
  const fileIn = h('input', { type: 'file', accept: 'application/json,.json', class: 'hide', id: 'restore' });
  fileIn.addEventListener('change', async () => {
    const f = fileIn.files[0];
    if (!f) return;
    try {
      const obj = JSON.parse(await f.text());
      if (!(await ask('Restore backup', 'Replace this device’s bag, rounds, courses and settings with the ones in the file?', 'Restore'))) return;
      store.importAll(obj);
      toast('Backup restored');
      location.hash = '#shot';
    } catch (e) {
      toast(e.message || 'That file could not be read', 4000);
    }
  });
  const backup = () => {
    const blob = new Blob([JSON.stringify(store.exportAll())], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: `pin-high-backup-${new Date().toISOString().slice(0, 10)}.json` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(store.exportAll()));
      toast('Backup copied: paste it somewhere safe');
    } catch {
      toast('Copy was blocked here', 3000);
    }
  };

  root.append(
    h('section', { class: 'hero' }, h('div', { class: 'wrap', style: { paddingTop: '10px' } }, h('h1', 'Settings'))),
    h(
      'div',
      { class: 'wrap section stack' },
      h(
        'div',
        { class: 'card stack' },
        h('h3', 'Units'),
        row('Distance', segmented('dist', [['yd', 'Yards'], ['m', 'Metres']], S.units.dist, setUnit('dist'))),
        row('Height', segmented('elev', [['ft', 'Feet'], ['m', 'Metres']], S.units.elev, setUnit('elev'))),
        row('Wind', segmented('wind', [['mph', 'mph'], ['kmh', 'km/h'], ['kn', 'knots'], ['ms', 'm/s']], S.units.wind, setUnit('wind'))),
        row('Temperature', segmented('temp', [['C', '°C'], ['F', '°F']], S.units.temp, setUnit('temp'))),
      ),
      golfCard(),
      h(
        'div',
        { class: 'card stack' },
        h('h3', 'Look'),
        row(
          'Theme',
          segmented('theme', [['auto', 'Match phone'], ['light', 'Light'], ['dark', 'Dark']], S.theme || 'auto', (v) => {
            store.saveSettings({ theme: v });
          }),
        ),
        h('p', { class: 'hint' }, 'Light is easiest to read in bright sun.'),
      ),
      h(
        'div',
        { class: 'card stack' },
        h('h3', 'Your data'),
        h('p', { class: 'small' }, 'Your bag, rounds and saved courses are stored in this browser on this phone only. Nothing is uploaded. Back up now and then, and before changing phones.'),
        h('div', { class: 'row' }, h('button', { class: 'btn pri', onclick: backup }, 'Back up to a file'), h('button', { class: 'btn', onclick: copy }, 'Copy backup'), h('button', { class: 'btn', onclick: () => fileIn.click() }, 'Restore'), fileIn),
      ),
      h(
        'div',
        { class: 'card stack prose' },
        h('h3', 'About Pin High'),
        h('p', { class: 'small' }, 'Weather and terrain heights: Open-Meteo.com (CC BY 4.0). Course maps: © OpenStreetMap contributors (ODbL), through the Overpass API. Ball-flight model fitted to TrackMan’s published tour averages. Strokes-gained baseline: PGA Tour averages from Mark Broadie’s “Every Shot Counts”. Fonts: Barlow, © The Barlow Project Authors (SIL OFL 1.1).'),
        h('p', { class: 'small mute' }, 'Pin High is a guide. Golf rules allow distance-measuring devices, but a device that measures or gauges slope, wind or temperature is not allowed during a competition round (Rule 4.3), unless a Local Rule says otherwise. Use the Shot screen in practice rounds and casual golf.'),
      ),
    ),
  );
}

function golfCard() {
  const S = store.settings();
  const name = h('input', { type: 'text', id: 'my-name', value: S.myName || 'You', 'aria-label': 'Your name on scorecards' });
  name.addEventListener('change', () => store.saveSettings({ myName: name.value.trim() || 'You' }));
  const idx = h('input', { type: 'text', id: 'my-index', inputMode: 'decimal', value: S.myIndex == null ? '' : S.myIndex < 0 ? `+${-S.myIndex}` : String(S.myIndex), placeholder: 'e.g. 14.2', 'aria-label': 'Your official Handicap Index' });
  idx.addEventListener('change', () => {
    const t = idx.value.trim();
    if (!t) {
      store.saveSettings({ myIndex: null });
      toast('Using Pin High’s estimate');
      return;
    }
    const v = t.startsWith('+') ? -parseFloat(t.slice(1)) : parseFloat(t);
    if (!Number.isFinite(v) || v < -10 || v > 54) {
      toast('A Handicap Index is between +10.0 and 54.0', 3000);
      return;
    }
    store.saveSettings({ myIndex: Math.round(v * 10) / 10 });
    toast('Saved');
  });
  return h(
    'div',
    { class: 'card stack' },
    h('h3', 'Your golf'),
    h('label', null, h('span', { class: 'field-label' }, 'Name on scorecards'), name),
    h('label', null, h('span', { class: 'field-label' }, 'Official Handicap Index (from the My EG app or your club); a plus handicap as +1.2'), idx),
    h('p', { class: 'hint' }, 'Leave it empty to use Pin High’s estimate from your rated rounds.'),
    row(
      'Usual ground',
      segmented('firm', [['soft', 'Soft'], ['normal', 'Normal'], ['firm', 'Firm']], S.firmness || 'normal', (v) => store.saveSettings({ firmness: v }), { label: 'How firm the ground usually is' }),
    ),
    h('p', { class: 'hint' }, 'Used to take the roll off GPS-measured shots when suggesting your carry distances.'),
  );
}

function row(label, control) {
  return h('div', { class: 'row between' }, h('span', label), control);
}
