// core.js: the game-agnostic engine. Nothing in this file knows about FFBE.
// Everything game-specific comes from games/<id>/game.json and games/<id>/data/.

import { norm } from './search-index.js';

export const G = { id: null, base: '', cfg: null };

/* ---------- data loading ---------- */
// One shared promise per file (memoised). no-cache: the browser revalidates, so an
// unchanged file costs a quick 304. A failed fetch resolves to null and the page
// shows an empty state instead of crashing.
const files = {};
export function load(path) {
  return (files[path] ??= fetch(G.base + path, { cache: 'no-cache' })
    .then(r => (r.ok ? r.json() : null))
    .catch(() => null));
}

export async function bootGame() {
  const idx = await fetch('games/index.json', { cache: 'no-cache' }).then(r => r.json());
  const want = new URLSearchParams(location.search).get('game');
  const id = idx.games.some(g => g.id === want) ? want : idx.default;
  G.id = id;
  G.base = `games/${id}/`;
  G.cfg = await load('game.json');
  return G;
}

// a unit's file: units only Exvius Offline has (id eo-<id>) keep theirs apart, in the same layout
export const unitFile = id => (String(id).startsWith('eo-') ? `data/offline/units/${String(id).slice(3)}.json` : `data/units/${id}.json`);
export const asset = p => (p ? G.base + p : '');

// this build's version and build number (site/version.json, written by tools/release.mjs)
let verP;
export const appVersion = () => (verP ??= fetch('version.json', { cache: 'no-cache' }).then(r => (r.ok ? r.json() : null)).catch(() => null));
export const versionLabel = v => (v ? `v${v.version}` : ''); // the build number stays inside the app (Android needs it), not on screen
// what changed in each version, newest first: [{ version, date, changes: [...] }] (site/changelog.json; the release
// workflow copies the same bullets into the GitHub release notes, which the Android update prompt shows)
let logP;
export const changelog = () => (logP ??= fetch('changelog.json', { cache: 'no-cache' }).then(r => (r.ok ? r.json() : [])).catch(() => []));

// Index files store each record as a positional array ("fields" names the slots).
// That keeps the always-loaded files small once a game has thousands of entries.
export function rows(index) {
  if (!index) return [];
  const f = index.fields;
  return Object.entries(index.rows).map(([id, a]) => {
    const o = { id };
    f.forEach((k, i) => (o[k] = a[i]));
    return o;
  });
}

/* ---------- device-local storage (never throws) ---------- */
export const store = {
  get(k, d) {
    try { const v = localStorage.getItem(`${G.id}:${k}`); return v == null ? d : JSON.parse(v); }
    catch { return d; }
  },
  set(k, v) {
    try { localStorage.setItem(`${G.id}:${k}`, JSON.stringify(v)); } catch { /* private mode */ }
  },
};

/* ---------- DOM builder ---------- */
// h('a.btn.blue', {href:'#/x'}, 'text', child). Text always goes in as text nodes,
// never innerHTML, so wiki or user text can't inject markup.
export function h(sel, attrs, ...kids) {
  const m = sel.match(/^([a-z0-9-]+)?((?:[.#][\w-]+)*)$/i);
  const el = document.createElement((m && m[1]) || 'div');
  if (m && m[2]) for (const part of m[2].match(/[.#][\w-]+/g)) {
    if (part[0] === '.') el.classList.add(part.slice(1)); else el.id = part.slice(1);
  }
  if (attrs == null || typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs)) {
    kids.unshift(attrs);
  } else {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className += ' ' + v;
      else if (k === 'style' && typeof v === 'object') for (const [p, pv] of Object.entries(v)) el.style.setProperty(p, pv);
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  append(el, kids);
  return el;
}
function append(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k == null || k === false) continue;
    el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
}

export function onInput(el, fn, ms = 120) {
  let t;
  el.addEventListener('input', () => { clearTimeout(t); t = setTimeout(fn, ms); });
}
// replaceChildren prints null, false and nested lists as text: put() flattens and drops empties
export const put = (el, ...kids) => el.replaceChildren(...kids.flat(Infinity).filter(k => k != null && k !== false && k !== ''));

export function img(src, alt = '', o = {}) {
  return h('img', { src: asset(src), alt, loading: o.eager ? 'eager' : 'lazy', decoding: 'async',
    width: o.w, height: o.h, class: o.cls, fetchpriority: o.priority });
}

/* ---------- banner art: every event, shop and summon banner goes through here ----------
   The game's banner files have an empty, see-through edge that differs from file to file, so a banner never lined up with
   the boxes around it (owner, 2026-12-12). data/art-box.json (tools/<game>-art-box.py) says where the picture sits in each
   file, and the image is zoomed to exactly that part: in lists inside an 8:3 frame, elsewhere (--ar) at its own shape.
   Without the table, or for a file it doesn't know, the image shows as it is. */
let boxT, boxP;
export const artBoxes = () => (boxP ??= load('data/art-box.json').then(t => (boxT = t)));
const FRAME = 8 / 3;
// the transform and clip that make the box [l, t, r, b] of a w x h picture fill a frame of the given shape (width 1)
function zoomTo([w, hh, l, t, r, b], shape) {
  const H = 1 / shape, k = Math.min(1 / w, H / hh), x0 = (1 - w * k) / 2, y0 = (H - hh * k) / 2; // object-fit: contain
  const s = Math.min(1 / ((r - l) * k), H / ((b - t) * k)), hw = .5 / s, hv = H / 2 / s;
  const cx = Math.min(1 - hw, Math.max(hw, x0 + (l + r) / 2 * k)), cy = Math.min(H - hv, Math.max(hv, y0 + (t + b) / 2 * k));
  const p = v => +(v * 100).toFixed(3) + '%';
  return [`translate(${p(-s * (cx - .5))}, ${p(-s * (cy - H / 2) / H)}) scale(${+s.toFixed(5)})`,
    `inset(${p((cy - hv) / H)} ${p(1 - cx - hw)} ${p(1 - (cy + hv) / H)} ${p(cx - hw)} round 3px)`];
}
export function banner(src, alt = '', o = {}) {
  const el = img(src, alt, { w: 640, h: 240, cls: 'ban', ...o });
  const fit = () => {
    const m = /^assets\/(.+)\/([^/]+?)(?:\.webp)?$/.exec(src || ''), box = m && boxT?.boxes[boxT.files[m[1]]?.[m[2]]];
    if (!box) return;
    const own = (box[4] - box[2]) / (box[5] - box[3]), [t, c] = zoomTo(box, FRAME), [to, co] = zoomTo(box, own);
    for (const [k, v] of [['--t', t], ['--c', c], ['--to', to], ['--co', co], ['--ar', own.toFixed(4)]]) el.style.setProperty(k, v);
    el.classList.add('fit');
  };
  if (boxT) fit(); else artBoxes().then(fit);
  return el;
}


// Numbers inside prose are bolded in the accent colour, as the reference site does.
export function rich(text) {
  const frag = document.createDocumentFragment();
  String(text).split(/(\d[\d,.]*(?:%|x|k|M)?)/g).forEach((part, i) => {
    frag.append(i % 2 ? h('b.num', part) : document.createTextNode(part));
  });
  return frag;
}

/* ---------- formatting: identical on every device, whatever its language ---------- */
// one shared formatter and collator: toLocaleString / localeCompare build a new one on every call
const NUM = new Intl.NumberFormat('en-US');
export const cmp = new Intl.Collator().compare; // = a.localeCompare(b), many times faster in sorts
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const fmt = {
  date(iso, short) {
    if (!iso) return '';
    const [y, m, d] = String(iso).split('-').map(Number);
    const mon = MONTHS[m - 1];
    if (!mon || !d) return String(iso);
    return `${d} ${short ? mon.slice(0, 3) : mon} ${y}`;
  },
  num: n => (n == null ? '' : NUM.format(Number(n))),
  pct(p, digits) {
    const v = p * 100;
    const d = digits ?? (v >= 10 ? 1 : v >= 1 ? 1 : 2);
    return `${v.toFixed(d).replace(/\.0+$/, '')}%`;
  },
  compact(n) {
    if (n >= 1e6) return `${(n / 1e6).toFixed(n % 1e6 ? 1 : 0)}M`;
    if (n >= 1e3) return `${(n / 1e3).toFixed(n % 1e3 ? 1 : 0)}k`;
    return String(n);
  },
};

// the six unit stats, in display order (one shared list; was repeated in four views. A game with other stats would
// move this into game.json)
export const STATS = ['HP', 'MP', 'ATK', 'DEF', 'MAG', 'SPR'];

/* ---------- gacha maths ---------- */
export const odds = {
  // chance of at least one hit in n independent pulls at p per pull
  atLeastOne: (p, n) => 1 - Math.pow(1 - p, n),
  // pulls needed to reach chance q
  pullsFor: (p, q) => Math.ceil(Math.log(1 - q) / Math.log(1 - p)),
};

// Per-unit rates for a banner from the game's rate model: each featured unit of a
// rarity adds `perFeatured`; the off-banner share is what is left of that rarity's total.
export function bannerRates(banner, model) {
  return model.tiers.map(t => {
    const featured = banner.featured.filter(f => f.rarity === t.rarity);
    const per = t.perFeatured / 100;
    const total = t.total / 100;
    return { rarity: t.rarity, featured, per, offBanner: Math.max(0, total - per * featured.length), total };
  });
}

/* ---------- search: typo-tolerant ---------- */
// Optimal string alignment distance (Levenshtein + adjacent swaps).
export function osa(a, b) {
  const m = a.length, n = b.length;
  if (Math.abs(m - n) > 2) return 9;
  const d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) {
    const c = a[i - 1] === b[j - 1] ? 0 : 1;
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[m][n];
}
const allowance = w => (w.length <= 3 ? 0 : w.length <= 6 ? 1 : 2);

// Each entry's words are normalised once (kept per entry object), and each distinct word is scored once per query:
// the typo check is the slow part, and thousands of entries share the same words.
const prepped = new WeakMap();
function prep(e) {
  let p = prepped.get(e);
  if (!p) {
    const name = norm(e.name);
    prepped.set(e, p = { name, words: [...name.split(' '), ...(e.words || []).filter(Boolean).flatMap(w => norm(String(w)).split(' '))] });
  }
  return p;
}

// entries: [{type, id, name, route, words: [extra searchable words]}]
// Returns [{entry, score, readAs}] best first. readAs says how a typo was read.
export function search(entries, query) {
  const q = norm(query);
  if (!q) return [];
  // one scorer per query word: 3 exact, 2 prefix, 1 a close typo, 0 no match
  const scorers = q.split(' ').map(w => {
    const memo = new Map();
    return t => {
      let s = memo.get(t);
      if (s === undefined) memo.set(t, s = t === w ? 3 : t.startsWith(w) && w.length >= 2 ? 2 : osa(w, t) <= allowance(w) ? 1 : 0);
      return s;
    };
  });
  const out = [];
  for (const e of entries) {
    const { name, words } = prep(e);
    let score = name.includes(q) ? (name.startsWith(q) ? 6 : 4) : 0, readAs = null, all = true;
    for (const sc of scorers) {
      let best = 0;
      for (const t of words) {
        const s = sc(t);
        if (s === 1 && !best) readAs = t;
        if (s > best) best = s;
      }
      if (!best) { all = false; break; } // every word must match somewhere
      score += best;
    }
    if (all && score) out.push({ entry: e, score, readAs });
  }
  return out.sort((a, b) => b.score - a.score);
}

/* ---------- small UI services ---------- */
export function toast(msg) {
  const t = h('div.toast', { role: 'status' }, msg);
  document.body.append(t);
  requestAnimationFrame(() => t.classList.add('in'));
  setTimeout(() => { t.classList.remove('in'); setTimeout(() => t.remove(), 300); }, 2600);
}

// choose({ title, text, items, buttons }) -> Promise<value>: the app's own pop-up, a menu window with a title, a line of
// text, an optional bullet list and its buttons ([value, label, gold?], drawn left to right). The same box on the website
// and in the Android app. A tap outside it does nothing (only a button closes it); Escape or the phone's back button
// gives 'no'. Pop-ups queue: a second one waits until the first is answered.
// Every pop-up opens at its top. showModal() focuses the first (or autofocus) button, and when that button sits below
// the fold of a long pop-up (the update notes, the save import) the browser scrolls down to it. So focus goes to the
// pop-up itself and anything scrolled is put back to the top; a field focused on purpose straight after opening (a
// search box) keeps its focus. Patched once here so every pop-up in the app gets it.
if (typeof HTMLDialogElement !== 'undefined' && !HTMLDialogElement.prototype.showModal.__top) {
  const show = HTMLDialogElement.prototype.showModal;
  const top = d => { for (const el of [d, ...d.querySelectorAll('*')]) if (el.scrollTop) el.scrollTop = 0; };
  HTMLDialogElement.prototype.showModal = function () {
    show.call(this);
    if (!this.hasAttribute('tabindex')) this.setAttribute('tabindex', '-1');
    this.focus({ preventScroll: true });
    top(this);
    requestAnimationFrame(() => top(this));
  };
  HTMLDialogElement.prototype.showModal.__top = true;
}
let queue = Promise.resolve();
export function choose({ title, text = '', items = [], buttons = [['yes', 'OK', true]] }) {
  const run = () => new Promise(done => {
    const dlg = h('dialog.dlg', { 'aria-labelledby': 'dlg-t' },
      h('form.dlg-in', { method: 'dialog' },
        h('h2.dlg-t#dlg-t', title),
        text ? h('p.dlg-x', text) : null,
        items.length ? h('ul.dlg-list', items.map(i => h('li', i))) : null,
        h('div.dlg-b' + (buttons.length > 2 ? '.many' : ''), buttons.map(([value, label, gold]) => h('button.btn.sm' + (gold ? '.gold' : ''), { value }, label)))));
    dlg.addEventListener('close', () => { done(dlg.returnValue || 'no'); dlg.remove(); });
    document.body.append(dlg);
    dlg.showModal();
  });
  const p = queue.then(run);
  queue = p.catch(() => {});
  return p;
}
// ask({ title, text, items, yes, no }) -> Promise<boolean>: choose() with one or two buttons (no `no`: a notice).
export const ask = ({ title, text = '', items = [], yes = 'OK', no = '' }) =>
  choose({ title, text, items, buttons: [no ? ['no', no] : null, ['yes', yes, true]].filter(Boolean) }).then(v => v === 'yes');

// The phone's back button (MainActivity asks window.appBack() first): close the top pop-up, then the More sheet or the
// Account menu; only when nothing is open does Back go to the previous page.
window.appBack = () => {
  const dlg = [...document.querySelectorAll('dialog[open]')].pop(); // any of the app's pop-ups, sheets and pickers
  if (dlg) { dlg.close('no'); return true; }
  for (const sel of ['#more-sheet:not([hidden])', '.acct-menu:not([hidden])']) {
    const el = document.querySelector(sel);
    if (el) { el.hidden = true; document.querySelectorAll('[aria-controls="more-sheet"], .acct-btn').forEach(b => b.setAttribute('aria-expanded', 'false')); return true; }
  }
  return false;
};

// Long lists draw in batches: the next batch when the sentinel under the list comes within 1200px of the screen.
// next() draws one and says whether it did. After each batch the sentinel is looked at again (observe() reports its
// state at once), so a screen tall enough to show a whole batch keeps filling instead of stopping at the first one.
// Returns recheck(), for a list that redraws itself (a filter change) while the sentinel stays in view.
export function endless(sentinel, next) {
  const recheck = () => { io.unobserve(sentinel); io.observe(sentinel); };
  // one callback can carry several reports for the sentinel (attached, then redrawn): the last one is its state now
  const io = new IntersectionObserver(es => { if (es.at(-1).isIntersecting && next()) recheck(); }, { rootMargin: '1200px' });
  io.observe(sentinel);
  return recheck;
}

// Sideways rows fade the edge that has more content beyond it. One shared observer for every row; it runs after
// layout, so reading the scroll sizes there costs no extra layout pass.
const fade = el => {
  el.classList.toggle('less', el.scrollLeft > 2);
  el.classList.toggle('more', el.scrollLeft < el.scrollWidth - el.clientWidth - 2);
};
let fades;
export function edgeFade(el) {
  el.addEventListener('scroll', () => fade(el), { passive: true });
  (fades ??= new ResizeObserver(es => es.forEach(e => fade(e.target)))).observe(el);
  return el;
}
