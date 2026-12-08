// core.js: the game-agnostic engine. Nothing in this file knows about FFBE.
// Everything game-specific comes from games/<id>/game.json and games/<id>/data/.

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

export function img(src, alt = '', o = {}) {
  return h('img', { src: asset(src), alt, loading: o.eager ? 'eager' : 'lazy', decoding: 'async',
    width: o.w, height: o.h, class: o.cls, fetchpriority: o.priority });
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
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const fmt = {
  date(iso, short) {
    if (!iso) return '';
    const [y, m, d] = String(iso).split('-').map(Number);
    const mon = MONTHS[m - 1];
    if (!mon || !d) return String(iso);
    return `${d} ${short ? mon.slice(0, 3) : mon} ${y}`;
  },
  num: n => (n == null ? '' : Number(n).toLocaleString('en-US')),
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
const norm = s => s.toLowerCase().normalize('NFKD').replace(/[^\w\s+]/g, ' ').replace(/\s+/g, ' ').trim();
const allowance = w => (w.length <= 3 ? 0 : w.length <= 6 ? 1 : 2);

// entries: [{type, id, name, route, words: [extra searchable words]}]
// Returns [{entry, score, readAs}] best first. readAs says how a typo was read.
export function search(entries, query) {
  const q = norm(query);
  if (!q) return [];
  const qWords = q.split(' ');
  const out = [];
  for (const e of entries) {
    const name = norm(e.name);
    const words = [...name.split(' '), ...(e.words || []).filter(Boolean).flatMap(w => norm(String(w)).split(' '))];
    let score = 0, readAs = null, all = true;
    if (name.includes(q)) score += name.startsWith(q) ? 6 : 4;
    for (const w of qWords) {
      let best = 0;
      for (const t of words) {
        if (t === w) { best = Math.max(best, 3); continue; }
        if (t.startsWith(w) && w.length >= 2) { best = Math.max(best, 2); continue; }
        const dist = osa(w, t.slice(0, Math.max(w.length, t.length)));
        if (dist <= allowance(w) && dist > 0) { if (best < 1) readAs = t; best = Math.max(best, 1); }
      }
      if (!best) all = false;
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
let queue = Promise.resolve();
export function choose({ title, text = '', items = [], buttons = [['yes', 'OK', true]] }) {
  const run = () => new Promise(done => {
    const dlg = h('dialog.dlg', { 'aria-labelledby': 'dlg-t' },
      h('form.dlg-in', { method: 'dialog' },
        h('h2.dlg-t#dlg-t', title),
        text ? h('p.dlg-x', text) : null,
        items.length ? h('ul.dlg-list', items.map(i => h('li', i))) : null,
        h('div.dlg-b' + (buttons.length > 2 ? '.many' : ''), buttons.map(([value, label, gold]) => h('button.btn.sm' + (gold ? '.gold' : ''), { value, autofocus: gold || null }, label)))));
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
  const dlg = [...document.querySelectorAll('dialog.dlg[open]')].pop();
  if (dlg) { dlg.close('no'); return true; }
  for (const sel of ['#more-sheet:not([hidden])', '.acct-menu:not([hidden])']) {
    const el = document.querySelector(sel);
    if (el) { el.hidden = true; document.querySelectorAll('[aria-controls="more-sheet"], .acct-btn').forEach(b => b.setAttribute('aria-expanded', 'false')); return true; }
  }
  return false;
};

// Sideways rows fade the edge that has more content beyond it.
export function edgeFade(el) {
  const upd = () => {
    el.classList.toggle('less', el.scrollLeft > 2);
    el.classList.toggle('more', el.scrollLeft < el.scrollWidth - el.clientWidth - 2);
  };
  el.addEventListener('scroll', upd, { passive: true });
  new ResizeObserver(upd).observe(el);
  requestAnimationFrame(upd);
  return el;
}
