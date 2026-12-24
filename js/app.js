// App shell: hash router, header status and bottom navigation.
import { clear, h, toast } from './lib/ui.js';
import * as store from './lib/store.js';
import * as cond from './lib/conditions.js';
import { makeUnits, compassPoint } from './lib/units.js';
import { fmtAgo } from './lib/ui.js';

const view = document.getElementById('view');
const statusEl = document.getElementById('status');

const VIEWS = {
  shot: () => import('./views/shot.js'),
  course: () => import('./views/course.js'),
  stats: () => import('./views/stats.js'),
  bag: () => import('./views/bag.js'),
  learn: () => import('./views/learn.js'),
  prefs: () => import('./views/settings.js'),
  round: () => import('./views/round.js'),
};
const TAB_OF = { prefs: 'bag', round: 'course' };

let cleanup = null;
let token = 0;

async function route() {
  const name = location.hash.replace(/^#\/?/, '').split(/[/?]/)[0] || 'shot';
  const key = VIEWS[name] ? name : 'shot';
  const my = ++token;
  if (cleanup) {
    try {
      cleanup();
    } catch {
      /* ignore */
    }
    cleanup = null;
  }
  for (const a of document.querySelectorAll('nav.tabs a')) {
    if (a.dataset.tab === (TAB_OF[key] || key)) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  let mod;
  try {
    mod = await VIEWS[key]();
  } catch (e) {
    clear(view).append(h('div', { class: 'wrap section' }, h('p', `Could not load this screen: ${e.message}`)));
    return;
  }
  if (my !== token) return;
  clear(view);
  window.scrollTo(0, 0);
  roundPill(key);
  try {
    cleanup = (await mod.render(view)) || null;
  } catch (e) {
    console.error(e);
    view.append(h('div', { class: 'wrap section' }, h('p', `Something went wrong: ${e.message}`)));
  }
}

export function renderStatus() {
  const U = makeUnits(store.settings().units);
  const c = cond.current();
  const bits = [`${Math.round(U.t(c.tempC))}${U.tl}`, c.windMs < 0.9 ? 'calm' : `${Math.round(U.w(c.windMs))} ${U.wl} ${compassPoint(c.windFromDeg)}`];
  const when = c.source === 'manual' ? 'set by hand' : c.source === 'live' ? `live · ${fmtAgo(Date.now() - c.at)}` : `forecast · ${fmtAgo(Date.now() - c.at)}`;
  statusEl.replaceChildren(h('div', bits.join(' · ')), h('div', when));
}

/** While a round is open, a button on every other screen back to its scorecard. */
let pillKey = null;
function roundPill(key = pillKey) {
  pillKey = key;
  const r = store.get('active', null);
  let el = document.getElementById('round-pill');
  const show = r && key !== 'round';
  document.body.classList.toggle('has-pill', !!show);
  if (!show) {
    el?.remove();
    return;
  }
  if (!el) {
    el = h('a', { id: 'round-pill', class: 'round-pill', href: '#round' });
    document.body.append(el);
  }
  const hole = r.current ?? r.holes?.[0]?.number ?? 1;
  el.setAttribute('aria-label', `Back to your round at ${r.courseName}: hole ${hole}`);
  el.replaceChildren(
    h('span', { class: 'in' }, h('span', { class: 'live' }), h('span', { class: 'txt' }, h('b', `Hole ${hole}`), ` · ${r.courseName}`), h('span', { class: 'go' }, 'Scorecard ›')),
  );
}
store.on('active', () => roundPill());

store.on('cond', renderStatus);
store.on('weather', renderStatus);
store.on('settings', renderStatus);
window.addEventListener('hashchange', route);

// theme from settings
function applyTheme() {
  const t = store.settings().theme;
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
  else delete document.documentElement.dataset.theme;
}
store.on('settings', applyTheme);
applyTheme();

renderStatus();
route();
cond.refreshQuietly().then((w) => w && renderStatus());
setInterval(renderStatus, 60000);

// offline support
if ('serviceWorker' in navigator && window.isSecureContext && window.self === window.top) {
  navigator.serviceWorker
    .register('sw.js')
    .then((reg) => {
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        nw?.addEventListener('statechange', () => {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) toast('Pin High was updated. Close and reopen to use the new version.', 6000);
        });
      });
    })
    .catch(() => {});
}
