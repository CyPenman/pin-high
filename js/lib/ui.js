// Tiny DOM helpers. h() builds elements; strings become text nodes, never HTML.

/**
 * h('div', {class:'x', onclick: fn}, 'text', child, [more])
 * attrs: class, style (string or object), on<event>, data-*, aria-*, any property/attribute.
 */
export function h(tag, attrs, ...children) {
  const el = tag.includes(':') ? document.createElementNS('http://www.w3.org/2000/svg', tag.split(':')[1]) : document.createElement(tag);
  if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) {
    children.unshift(attrs);
    attrs = null;
  }
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.setAttribute('class', v);
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k === 'html') el.innerHTML = v; // only ever used with constant markup
      else if (k in el && !(el instanceof SVGElement) && k !== 'list' && k !== 'form') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children) {
    if (c == null || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else el.append(c instanceof Node ? c : String(c));
  }
}

/** SVG element shorthand: s('path', {d: ...}) */
export function s(tag, attrs, ...children) {
  return h(`svg:${tag}`, attrs, ...children);
}

/** Replace an element's children, skipping null/false like h() does. */
export function fill(el, ...children) {
  clear(el);
  append(el, children);
  return el;
}

export function clear(el) {
  while (el.firstChild) el.firstChild.remove();
  return el;
}

let toastTimer = null;
export function toast(msg, ms = 2600) {
  let el = document.getElementById('toast');
  if (!el) {
    el = h('div', { id: 'toast', role: 'status', 'aria-live': 'polite' });
    document.body.append(el);
  }
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

/**
 * Bottom sheet dialog. content: Node or (close) => Node. Resolves when closed.
 * @returns {{close: Function, el: HTMLElement, done: Promise<any>}}
 */
export function sheet(title, content, opts = {}) {
  let resolve;
  const done = new Promise((r) => (resolve = r));
  const close = (val) => {
    wrap.classList.remove('open');
    setTimeout(() => wrap.remove(), 200);
    document.removeEventListener('keydown', onKey);
    resolve(val);
  };
  const onKey = (e) => e.key === 'Escape' && close();
  const body = typeof content === 'function' ? content(close) : content;
  const wrap = h(
    'div',
    { class: 'sheet-wrap', onclick: (e) => e.target === wrap && close() },
    h(
      'div',
      { class: `sheet ${opts.wide ? 'wide' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('div', { class: 'sheet-head' }, h('h2', title), h('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: () => close() }, '✕')),
      h('div', { class: 'sheet-body' }, body),
    ),
  );
  document.body.append(wrap);
  document.addEventListener('keydown', onKey);
  requestAnimationFrame(() => wrap.classList.add('open'));
  return { close, el: wrap, done };
}

/** Confirm dialog built into the page (window.confirm is blocked in some frames). */
export function ask(title, text, yes = 'OK', no = 'Cancel') {
  const d = sheet(title, (close) =>
    h(
      'div',
      { class: 'ask' },
      h('p', text),
      h('div', { class: 'row end' }, h('button', { class: 'btn', onclick: () => close(false) }, no), h('button', { class: 'btn pri', onclick: () => close(true) }, yes)),
    ),
  );
  return d.done.then((v) => !!v);
}

/** A −/+ stepper around a number input. */
export function stepper({ id, value, min, max, step = 1, big = 5, label, unit, onchange, format }) {
  const input = h('input', {
    id,
    type: 'number',
    inputMode: 'decimal',
    value: String(value),
    min,
    max,
    step,
    'aria-label': label,
  });
  const set = (v) => {
    v = Math.max(min, Math.min(max, Math.round(v / step) * step));
    input.value = format ? format(v) : String(+v.toFixed(2));
    onchange(v);
  };
  input.addEventListener('change', () => {
    const v = parseFloat(input.value);
    if (Number.isFinite(v)) set(v);
    else input.value = String(value);
  });
  const btn = (d, txt, lbl) => {
    let timer = null;
    let rep = null;
    const stop = () => {
      clearTimeout(timer);
      clearInterval(rep);
    };
    return h(
      'button',
      {
        class: 'step',
        type: 'button',
        'aria-label': lbl,
        onpointerdown: (e) => {
          e.preventDefault();
          set((parseFloat(input.value) || 0) + d);
          timer = setTimeout(() => (rep = setInterval(() => set((parseFloat(input.value) || 0) + d), 70)), 380);
        },
        onpointerup: stop,
        onpointerleave: stop,
        onpointercancel: stop,
        onkeydown: (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            set((parseFloat(input.value) || 0) + d);
          }
        },
      },
      txt,
    );
  };
  const el = h('div', { class: 'stepper' }, btn(-step, '−', `Less ${label}`), h('label', { class: 'step-field' }, input, unit ? h('span', { class: 'unit' }, unit) : null), btn(step, '+', `More ${label}`));
  el.set = set;
  el.input = input;
  void big;
  return el;
}

/** Segmented control. options: [[value, label]] */
export function segmented(name, options, value, onchange, opts = {}) {
  const el = h('div', { class: `seg ${opts.small ? 'small' : ''}`, role: 'radiogroup', 'aria-label': opts.label || name });
  const btns = options.map(([v, label]) =>
    h(
      'button',
      {
        type: 'button',
        role: 'radio',
        'aria-checked': String(v === value),
        onclick: () => {
          for (const b of btns) b.setAttribute('aria-checked', String(b === btn(v)));
          onchange(v);
        },
      },
      label,
    ),
  );
  const btn = (v) => btns[options.findIndex((o) => o[0] === v)];
  el.append(...btns);
  return el;
}

export function fmtAgo(ms) {
  const m = Math.round(ms / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const hr = Math.round(m / 60);
  if (hr < 24) return `${hr} h ago`;
  return `${Math.round(hr / 24)} d ago`;
}

export function debounce(fn, ms) {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
}
