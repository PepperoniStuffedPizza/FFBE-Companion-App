// views.js: page builders. They read labels, rarities, methods and rates from
// game.json, so the same views serve any gacha game dropped into games/<id>/.
import { G, load, rows, h, img, rich, fmt, odds, bannerRates, store, cmp, toast, edgeFade, search, appVersion } from './core.js';
import { suggest, amount, shownFx, ONE } from './itemfx.js';
import { itemIcon } from './items.js';
import * as O from './offline.js';
import { boxButton } from './box.js';
import { animatedSprite, unitIndex } from './units.js';
import { packEntries, unpackEntries } from './search-index.js';
import { nm, tr } from './i18n.js';

/* =========================================================
   Shared pieces
   ========================================================= */
const cfg = () => G.cfg;
const rarity = id => cfg().rarities.find(r => r.id === id) || { id, label: id, tone: 'steel' };
const element = id => cfg().elements.find(e => e.id === id) || { id, label: id };
const method = id => cfg().methods[id] || { label: id, tone: 'steel' };

function section(id, title, tone, ...kids) {
  return h('section.sec', { id, 'data-tone': tone, 'aria-labelledby': `${id}-h` },
    h('h2.sh', { id: `${id}-h` }, h('span.gem', { 'aria-hidden': 'true' }), h('span.sh-t', title)),
    ...kids);
}
const why = text => h('p.why', text);
const pill = (text, tone = 'steel', o = {}) => h('span.pill', { 'data-tone': tone, title: o.title }, o.icon ? img(o.icon, '', { cls: 'pill-ic', w: 16, h: 16 }) : null, text);
const mtag = m => h('span.mtag', { 'data-tone': method(m).tone }, h('span', method(m).label));
const inferred = note => h('span.inf', { title: note || 'Worked out from other facts, not stated directly by a source' }, 'Inferred');
const stamp = (text, date) => h('p.stamp', h('span.stamp-dot', { 'aria-hidden': 'true' }), text, date ? ` · read ${fmt.date(date)}` : '');

function rarityMark(id) {
  const r = rarity(id);
  return r.icon ? img(r.icon, r.label, { cls: 'rar-ic', h: 18 }) : h('span.rar', { 'data-tone': r.tone }, r.label);
}

function fold(list, n, label) {
  if (list.length <= n) return list;
  const rest = list.slice(n).map(x => { x.hidden = true; return x; });
  const btn = h('button.more-btn', { type: 'button', 'aria-expanded': 'false', onclick() {
    rest.forEach(x => (x.hidden = false)); btn.remove();
  } }, `Show all ${list.length} ${label}`);
  return [...list, btn];
}

// FFBE-style chain timing: one tick per hit on a frame axis. Works for any game with hit frames.
function hitTimeline(name, ch) {
  if (!ch) return null;
  const last = ch.start + ch.step * (ch.hits - 1);
  const span = Math.max(last, 210);
  const ticks = Array.from({ length: ch.hits }, (_, i) => {
    const f = ch.start + ch.step * i;
    return h('i', { style: { left: `${(f / span) * 100}%` } });
  });
  return h('div.hits', { role: 'img', 'aria-label': `${name}: ${ch.hits} hits from frame ${ch.start} to ${last}, every ${ch.step} frames` },
    h('div.hits-bar', ticks),
    h('div.hits-cap', h('span', name), h('span', `${ch.hits} hits · every ${ch.step}f · ${ch.start}–${last}f`)));
}

/* ---------- odds calculator: used on unit and banner pages ---------- */
function lapisPlan() {
  const { multi, pityNote } = cfg().summon, cur = cfg().currency.premium;
  return { max: Infinity, jump: multi.pulls, uses: multi.label + 's', head: cur.name, note: `${multi.note}${pityNote ? ' ' + pityNote : ''}`,
    at(n) { const m = Math.ceil(n / multi.pulls); return { n: fmt.num(m), cost: fmt.num(m * multi.cost), say: [`As ${multi.label}s that is ${m} × ${fmt.num(multi.cost)} = `, h('b.num', fmt.num(m * multi.cost)), ` ${cur.name}.`] }; } };
}
function oddsCalc(p, who, o = {}) {
  const s = cfg().summon, plan = o.plan || lapisPlan(), top = Math.min(400, plan.max);
  let n = Math.min(store.get('calc.pulls', s.multi.pulls), top);
  if (plan.once) n = top; // one purchase is all there is: its pulls come together
  const big = h('div.hero-num');
  const sub = h('p.calc-sub');
  const meterFill = h('div.meter-fill');
  const meter = h('div.meter', { role: 'meter', 'aria-valuemin': 0, 'aria-valuemax': 100 }, meterFill);
  const out = h('output.calc-n', { for: 'calc-range' });
  const range = h('input#calc-range', { type: 'range', min: 1, max: top, value: n, 'aria-label': 'Number of pulls' });
  const draw = () => {
    const c = odds.atLeastOne(p, n);
    big.textContent = fmt.pct(c);
    out.textContent = `${n} ${s.pullNoun}${n === 1 ? '' : 's'}`;
    meterFill.style.width = `${c * 100}%`;
    meter.setAttribute('aria-valuenow', (c * 100).toFixed(1));
    meter.title = `${fmt.pct(c)} chance of at least one ${who} in ${n} pulls`;
    sub.replaceChildren(
      'Chance of at least one ', h('b', who), ` in ${n} pull${n === 1 ? '' : 's'}. Expected copies: `, h('b.num', (n * p).toFixed(2)), '. ', ...plan.at(n).say);
  };
  const set = k => { n = Math.min(top, Math.max(1, k)); range.value = n; draw(); store.set('calc.pulls', n); };
  range.addEventListener('input', () => set(+range.value));
  const step = d => h('button.btn.sm', { type: 'button', onclick() { set(n + d); } }, d > 0 ? `+${d}` : `${d}`);

  const th = t => h('th', { scope: 'col' }, t);
  const line = (first, pulls, at, last) => h('tr', h('th', { scope: 'row' }, first), h('td', fmt.num(pulls)), plan.uses && !plan.stages ? h('td', at.n) : null, plan.head ? h('td', at.cost) : null, last ? h('td', last) : null);
  const table = plan.stages
    ? h('table.tbl.goals', h('caption.sr', `Chance of ${who} at ${fmt.pct(p)} per pull`),
      h('thead', h('tr', th(plan.stageHead), th('Pulls'), plan.head ? th(plan.head) : null, th('Chance'))),
      h('tbody', plan.stages.map(([label, k]) => line(label, k, plan.at(k), fmt.pct(odds.atLeastOne(p, k))))))
    : h('table.tbl.goals', h('caption.sr', `Pulls needed for ${who} at ${fmt.pct(p)} per pull`),
      h('thead', h('tr', th('To reach'), th('Pulls'), plan.uses ? th(plan.uses) : null, plan.head ? th(plan.head) : null)),
      h('tbody', [0.25, 0.5, 0.75, 0.9, 0.95, 0.99].map(q => {
        const pulls = p >= 1 ? 1 : odds.pullsFor(p, q);
        return pulls > plan.max ? h('tr', h('th', { scope: 'row' }, fmt.pct(q, 0)), h('td.dim', { colspan: 1 + !!plan.uses + !!plan.head }, 'over its limit')) : line(fmt.pct(q, 0), pulls, plan.at(pulls));
      })));
  draw();
  return h('div.calc',
    h('div.calc-main', h('div.calc-top',
      h('div.calc-fig', big, h('span.calc-lab', 'chance in')),
      h('div.calc-ctl', out, top > 1 && !plan.once ? [range, h('div.calc-steps', step(-plan.jump), step(-1), step(1), step(plan.jump))] : null)),
    meter, sub),
    h('details.goals-wrap', { open: true }, h('summary', plan.stages ? 'Your chance as you go' : 'Pulls needed for each chance'), table),
    h('p.fine', `Each pull is independent at ${fmt.pct(p)}. ${plan.note}`));
}

/* ---------- small cards ---------- */
function unitTile(u) {
  return h('a.tile', { href: `#/unit/${u.id}`, style: { '--el': `var(--el-${(u.elements || [])[0] || 'none'})` } },
    h('span.tile-ic', img(u.icon, '', { w: 56, h: 38 })),
    h('span.tile-name', u.name),
    h('span.tile-meta', rarityMark(u.rarity), ' ', u.role));
}
function itemTile(it) {
  return h('a.tile', { href: `#/item/${it.id}` },
    h('span.tile-ic.sq', itemIcon(it, 56)),
    h('span.tile-name', it.name),
    h('span.tile-meta', it.category || it.type));
}

function quick(label, value, extra) {
  return h('div.qa', h('span.qa-l', label), h('span.qa-v', value), extra ? h('span.qa-x', extra) : null);
}

function sourcesBlock(list, note) {
  return section('sources', 'Where this data comes from', 'steel',
    note ? why(note) : null,
    h('ul.srcs', list.map(s => h('li', h('a', { href: s.url, target: '_blank', rel: 'noopener' }, s.label), s.read ? h('span.dim', ` · read ${fmt.date(s.read)}`) : null))));
}

function archiveNote() {
  const st = cfg().status;
  if (!st || st.state !== 'archived' || O.isOffline()) return null; // the Offline side is a live fan project
  return h('p.archive-slim', h('b', 'Archive. '), st.servers.map(s => `${s.name} closed ${fmt.date(s.ended, true)}`).join(' · '));
}

/* ---------- sticky jump bar with scroll-spy ---------- */
// A clicked link lights up at once and keeps the highlight while the page scrolls to it: sections at the
// end of a page (Wiki, Sources) can never reach the scroll-spy band, so the spy alone would skip them.
// Reaching the bottom of the page lights the last section that is on screen.
function jumpBar(items) {
  let lockUntil = 0;
  const mark = id => {
    links.forEach(l => (l.dataset.id === id ? l.setAttribute('aria-current', 'true') : l.removeAttribute('aria-current')));
    // centre the link inside the bar only: scrollIntoView would also scroll the page when the sticky bar
    // has slid up at the end of the page, pulling the reader away from the section they chose
    const l = links.find(x => x.dataset.id === id);
    if (l && bar.scrollWidth > bar.clientWidth) bar.scrollTo({ left: l.offsetLeft - (bar.clientWidth - l.offsetWidth) / 2 });
  };
  const links = items.map(([id, label]) => h('a.jump', { href: `#${id}`, 'data-id': id, onclick(e) {
    e.preventDefault();
    foldSec(document.getElementById(id), false); // a folded section opens when its tab is pressed
    mark(id); lockUntil = Date.now() + 1200;
    document.getElementById(id)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  } }, label));
  const bar = edgeFade(h('nav.jumpbar.scroller', { 'aria-label': 'On this page' }, links));
  let tries = 0;
  const start = () => {
    // the page is attached only after its data loads: wait for it before looking the sections up
    if (!bar.isConnected) { if (tries++ < 600) requestAnimationFrame(start); return; }
    const present = items.map(([id]) => document.getElementById(id)).filter(Boolean);
    present.forEach(foldButton);
    // "at the end": the lowest section's bottom edge is on screen (scrollHeight can overstate what scrolls)
    const lowest = present.reduce((a, s) => (!a || s.getBoundingClientRect().top > a.getBoundingClientRect().top ? s : a), null);
    const bottom = () => !!lowest && lowest.getBoundingClientRect().bottom <= innerHeight + 2;
    const io = new IntersectionObserver(es => {
      if (Date.now() < lockUntil) return;
      if (bottom()) return atBottom(); // at the end of the page the last section wins
      for (const e of es) if (e.isIntersecting) mark(e.target.id);
    }, { rootMargin: '-35% 0px -60% 0px' });
    present.forEach(s => io.observe(s));
    function atBottom() {
      if (!bar.isConnected) { removeEventListener('scroll', atBottom); return; }
      if (Date.now() < lockUntil || !bottom()) return;
      // the lowest section on the page (page order, not jump-bar order) that is on screen
      const seen = present.filter(s => s.getBoundingClientRect().top < innerHeight).sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
      if (seen.length) mark(seen[seen.length - 1].id);
    }
    addEventListener('scroll', atBottom, { passive: true });
  };
  requestAnimationFrame(start);
  return bar;
}

/* ---------- folding a section away (the sections a jump bar points to) ----------
   A button at the end of the section's heading hides everything under the heading; the page remembers it per kind of
   page and section (folding "Gear" on the Team Builder folds it there next time, on a unit page every unit's). */
const foldKey = sec => `${(location.hash.split(/[/?]/)[1] || 'home')}:${sec.id}`;
function foldSec(sec, on) {
  if (!sec?.classList.contains('sec')) return;
  sec.classList.toggle('folded', on);
  sec.querySelector(':scope > .sh .sec-fold')?.setAttribute('aria-expanded', String(!on));
  const f = { ...store.get('folds', {}) };
  if (on) f[foldKey(sec)] = 1; else delete f[foldKey(sec)];
  store.set('folds', f);
}
function foldButton(sec) {
  const head = sec.querySelector(':scope > .sh');
  if (!sec.classList.contains('sec') || !head || head.querySelector('.sec-fold')) return;
  const title = head.textContent.trim();
  const b = h('button.sec-fold', { type: 'button', 'aria-expanded': 'true', 'aria-controls': sec.id, 'aria-label': `Fold or open ${title}`, title: 'Fold or open this section',
    onclick() { foldSec(sec, !sec.classList.contains('folded')); } }, h('span.sec-chev', { 'aria-hidden': 'true' }));
  head.append(b);
  if (store.get('folds', {})[foldKey(sec)]) { sec.classList.add('folded'); b.setAttribute('aria-expanded', 'false'); }
}

function favButton(kind, id, name) {
  const key = 'favs';
  const isFav = () => (store.get(key, []).includes(`${kind}:${id}`));
  const b = h('button.fav', { type: 'button', 'aria-pressed': String(isFav()), 'aria-label': `Favourite ${name}`, onclick() {
    const favs = store.get(key, []);
    const k = `${kind}:${id}`;
    const on = !favs.includes(k);
    store.set(key, on ? [...favs, k] : favs.filter(x => x !== k));
    b.setAttribute('aria-pressed', String(on));
    toast(on ? `${name} added to favourites` : `${name} removed from favourites`);
  } }, svgStar());
  return b;
}
function svgStar() {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', 'M12 2.6l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.5l-5.9 3.1 1.2-6.5L2.5 9.5l6.6-.9z');
  s.append(p); return s;
}

/* =========================================================
   Home
   ========================================================= */
export async function homeView() {
  const favs = store.get('favs', []);
  const recent = store.get('recent', []);
  // the few items shown here are read from their own small files, not the 11,684-item index
  const want = [...(cfg().featured?.items || []), ...(favs.length ? favs : recent).filter(k => k.startsWith('item:')).map(k => k.slice(5))];
  const [{ listed: units }, found] = await Promise.all([unitIndex(), Promise.all([...new Set(want)].map(k => load(`data/items/${k}.json`).then(d => d && { ...d, id: k })))]); // each unit once (Brave Shift forms are on their unit's page)
  const byKey = new Map(found.filter(Boolean).map(d => [d.id, d]));
  const off = O.isOffline();
  const featured = (cfg().featured?.items || []).map(k => byKey.get(k)).filter(Boolean);
  const st = cfg().status;

  const hero = h('section.home-hero',
    cfg().logo ? h('h1.home-logo', img(cfg().logo.hero, cfg().name, { w: cfg().logo.heroSize[0], h: cfg().logo.heroSize[1], eager: true, priority: 'high' }), h('span.sr', `${cfg().name} Companion`)) : null,
    h('p.eyebrow', `${cfg().short} companion · data as of ${fmt.date(cfg().dataAsOf)}`), // the version and build are on the About page
    cfg().logo ? null : h('h1.home-title', cfg().name),
    searchBox('home'),
    h('p.try', 'Try ', ...['eithne', 'azure pearl', 'magic attacker', 'clash of wills'].map((q, i) =>
      [i ? ' ' : '', h('a.try-chip', { href: `#/search?q=${encodeURIComponent(q)}` }, q)])));

  // the Offline side shows the fan project's own status instead of the closed-servers notice
  const status = off ? O.statusBlock() : st && st.state === 'archived' ? h('aside.status', { role: 'note' },
    h('p.status-h', h('span.status-dot', { 'aria-hidden': 'true' }), st.headline),
    h('p', st.detail),
    h('p.status-servers', st.servers.map(s => h('span.pill', { 'data-tone': 'red' }, `${s.name} · closed ${fmt.date(s.ended)}`)))) : null;

  const start = h('div.start',
    h('h2.sh', h('span.gem', { 'aria-hidden': 'true' }), h('span.sh-t', 'Start here')),
    h('div.start-row', units.slice(0, 4).map(unitTile), featured.map(itemTile)));

  const mine = (favs.length || recent.length) ? h('div.start',
    h('h2.sh', h('span.gem', { 'aria-hidden': 'true' }), h('span.sh-t', favs.length ? 'Your favourites' : 'Recently viewed')),
    h('div.start-row', (favs.length ? favs : recent).map(k => {
      const [kind, id] = k.split(':');
      const u = kind === 'unit' ? units.find(x => x.id === id) : null;
      const it = kind === 'item' ? byKey.get(id) : null;
      return u ? unitTile(u) : it ? itemTile(it) : null;
    }))) : null;

  return h('div.page.home', hero, status, mine, start); // the pages are in the side bar (bottom bar on phones), not repeated here
}

let comboN = 0;
export function combo(input, list, { fill, onEnter, delay = 100 }) {
  const id = list.id ||= `sg-${++comboN}`;
  Object.entries({ role: 'combobox', 'aria-autocomplete': 'list', 'aria-expanded': 'false', 'aria-controls': id }).forEach(([k, v]) => input.setAttribute(k, v));
  list.setAttribute('role', 'listbox');
  let opts = [], act = -1, t, seq = 0;
  const vv = window.visualViewport;
  const fit = () => {
    if (list.hidden) return;
    const r = input.getBoundingClientRect(), bottom = vv ? vv.offsetTop + vv.height : innerHeight;
    list.style.setProperty('--sg-top', `${Math.round(r.bottom + 6)}px`);
    list.style.maxHeight = `${Math.max(150, Math.min(560, Math.floor(bottom - r.bottom - 18)))}px`;
  };
  const mark = i => {
    opts[act]?.classList.remove('act');
    act = i;
    const o = opts[act];
    if (o) { o.classList.add('act'); input.setAttribute('aria-activedescendant', o.id); o.scrollIntoView({ block: 'nearest' }); }
    else input.removeAttribute('aria-activedescendant');
  };
  const close = () => { if (list.hidden) return; list.hidden = true; input.setAttribute('aria-expanded', 'false'); mark(-1); };
  const open = () => { list.hidden = false; input.setAttribute('aria-expanded', 'true'); fit(); };
  const run = async () => {
    const n = ++seq, q = input.value.trim();
    const nodes = q ? await fill(q) : [];
    if (n !== seq) return; // a later keystroke already answered
    list.replaceChildren(...nodes);
    list.scrollTop = 0;
    opts = [...list.querySelectorAll('[role=option]')];
    opts.forEach((o, i) => (o.id ||= `${id}-o${i}`));
    act = -1; input.removeAttribute('aria-activedescendant');
    if (opts.length && document.activeElement === input) open(); else close();
  };
  input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(run, delay); });
  input.addEventListener('focus', () => { if (opts.length && input.value.trim()) open(); });
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!opts.length) return;
      e.preventDefault();
      if (list.hidden) open();
      const d = e.key === 'ArrowDown' ? 1 : -1;
      mark(act < 0 ? (d > 0 ? 0 : opts.length - 1) : (act + d + opts.length) % opts.length);
    } else if (e.key === 'Enter') {
      if (act >= 0 && !list.hidden) { e.preventDefault(); opts[act].click(); close(); }
      else if (onEnter) { e.preventDefault(); close(); onEnter(input.value); }
    } else if (e.key === 'Escape' && !list.hidden) { e.preventDefault(); close(); }
  });
  // a mouse press on the list keeps the focus in the box (a touch moves no focus until it is a tap)
  list.addEventListener('mousedown', e => e.preventDefault());
  list.addEventListener('click', e => { if (e.target.closest('[role=option]')) setTimeout(close); });
  // page-wide listeners go away with the box (a page's own box is made again on every visit)
  let seen = false; // made before it is put on the page: only a box that was on the page and left it lets go
  const ac = new AbortController(), live = fn => e => { if (input.isConnected) { seen = true; fn(e); } else if (seen) ac.abort(); };
  const on = { signal: ac.signal };
  document.addEventListener('pointerdown', live(e => { if (!list.hidden && !list.contains(e.target) && e.target !== input) close(); }), on);
  addEventListener('hashchange', live(close), on);
  addEventListener('resize', live(fit), on);
  vv?.addEventListener('resize', live(fit), on);
  vv?.addEventListener('scroll', live(fit), on);
  return { close, refresh: run };
}

const PLURAL = { Unit: 'Units', 'Vision Card': 'Vision Cards', Esper: 'Espers', Guide: 'Handbook guides', Item: 'Items', Banner: 'Banners', Event: 'Events', Quest: 'Quests' };
const SG_CAP = { Unit: 40 }; // per kind in the suggestions; every unit of a name family fits (Rain has 21), the rest 8 each

/* ---------- search box (home + header) ---------- */
export function searchBox(where, value = '') {
  const input = h('input.search-in', { type: 'search', placeholder: 'Search units, items, vision cards, espers, events', 'aria-label': 'Search', enterkeyhint: 'search', autocomplete: 'off' });
  input.value = value;
  const list = h('div.suggest', { hidden: true, 'aria-label': 'Suggestions' });
  const go = q => { if (q.trim()) { location.hash = `#/search?q=${encodeURIComponent(q.trim())}`; input.blur(); } };
  combo(input, list, {
    onEnter: go,
    async fill(q) {
      const res = search(await searchEntries(), q);
      if (!res.length) return [h('p.sg-none', 'Nothing matched. ', h('span.dim', 'Small typos are fine.'))];
      // kinds in the order of their best result (search ranks units first on a tie), each with its count
      const groups = new Map();
      res.forEach(r => (groups.get(r.entry.type) || groups.set(r.entry.type, []).get(r.entry.type)).push(r));
      let gi = 0;
      return [...[...groups].map(([type, all]) => {
        const hid = `${list.id}-g${gi++}`, shown = all.slice(0, SG_CAP[type] || 8);
        return h('div.sg-g', { role: 'group', 'aria-labelledby': hid },
          h('div.sg-h', { id: hid }, PLURAL[type] || type, h('span.count', all.length)),
          shown.map(r => h('a.sg-o', { href: r.entry.route, role: 'option' },
            r.entry.icon ? img(r.entry.icon, '', { w: 28, h: 28 }) : h('span.sg-ph'),
            h('span.sg-n', nm(r.entry.name), r.entry.category ? h('span.sg-d', r.entry.category) : null))));
      }), h('a.sg-all', { href: `#/search?q=${encodeURIComponent(q)}`, role: 'option' }, `See all ${res.length} result${res.length === 1 ? '' : 's'}`)];
    },
  });
  // a narrow box (the header on a phone in portrait) says just "Search", so the word is never cut off
  const LONG = input.placeholder;
  new ResizeObserver(([e]) => { const w = e.contentRect.width; if (w) input.placeholder = w < 230 ? tr('Search') : LONG; }).observe(input);
  return h('div.search', { 'data-where': where }, input, list);
}

let entriesP;
// data/search.json (tools/ffbe-search.mjs); built here from the six indexes only when that file is missing
export function searchEntries() {
  return (entriesP ??= load('data/search.json')
    .then(p => p || Promise.all(['units', 'items', 'summons-index', 'events-index', 'visioncards', 'espers'].map(f => load(`data/${f}.json`)))
      .then(([ui, ii, bi, ev, vi, ei]) => packEntries({ ui, ii, bi, ev, vi, ei })))
    .then(p => unpackEntries(p, cfg().currency.premium.icon)));
}

export async function searchView(q) {
  const res = search(await searchEntries(), q);
  const typo = res.find(r => r.readAs);
  const groups = {};
  res.forEach(r => (groups[r.entry.type] ??= []).push(r));
  return h('div.page',
    h('h1.page-title', 'Search'),
    searchBox('page', q),
    h('p.status-line', { role: 'status' }, `${res.length} result${res.length === 1 ? '' : 's'} for "${q}"`,
      typo ? h('span.dim', ` (read as "${typo.readAs}")`) : null),
    // a link per kind on top; each kind shows its first 24 and the rest on request (2026-12-17: "ra" has 1,461)
    res.length > 1 && Object.keys(groups).length > 1 ? h('nav.sg-jump', { 'aria-label': 'Kinds' }, Object.entries(groups).map(([type, list]) =>
      h('a.try-chip', { href: `#sg-${type.replace(/\s/g, '-')}`, onclick(e) { e.preventDefault(); document.getElementById(`sg-${type.replace(/\s/g, '-')}`)?.scrollIntoView({ block: 'start' }); } },
        `${PLURAL[type] || type} ${list.length}`))) : null,
    res.length ? Object.entries(groups).map(([type, list]) => {
      const row = r => h('li', h('a.row', { href: r.entry.route },
        r.entry.icon ? img(r.entry.icon, '', { w: 40, h: 40 }) : h('span.row-ph'),
        h('span.row-t', nm(r.entry.name), r.entry.category ? h('span.sg-d', r.entry.category) : null), h('span.kind', type)));
      const ul = h('ul.rowlist', list.slice(0, 24).map(row));
      const more = list.length > 24 ? h('button.btn.sm.sg-more', { type: 'button', onclick() { ul.append(...list.slice(24).map(row)); more.remove(); } }, `Show all ${list.length}`) : null;
      return h('div.sgroup', { id: `sg-${type.replace(/\s/g, '-')}` }, h('h2.ghead', PLURAL[type] || type, h('span.count', list.length)), ul, more);
    })
      : h('div.empty', h('p', 'Nothing matched.'), h('p.dim', 'Search covers the names of units, vision cards, espers, items, events, quests and banners, nicknames, Japanese names, Limit Bursts, roles, elements and tags. Small typos are fine.'),
        h('p', h('a.btn.sm', { href: '#/units' }, 'Browse units'), ' ', h('a.btn.sm', { href: '#/items' }, 'Browse items'))));
}

/* =========================================================
   Unit page
   ========================================================= */
export async function unitView(id) {
  const [u, banners, events, itemIdx, gen] = await Promise.all([load(`data/curated-units/${id}.json`), load('data/banners.json'), load('data/events.json'), load('data/items.json'), load(`data/units/${id}.json`)]);
  if (!u) return notFound('unit');
  remember(`unit:${id}`);
  const items = itemIdx ? itemIdx.rows : {};
  const s = cfg().summon;
  const mainGet = u.howToGet.find(g => g.method === 'summon' && g.banner);
  const banner = mainGet && banners?.[mainGet.banner];
  const p = (mainGet?.rate || 0) / 100;
  const pMulti = odds.atLeastOne(p, s.multi.pulls);

  /* hero */
  const hero = h('header.hero', { style: { '--el': `var(--el-${u.element})` } },
    h('div.hero-stage', h('div.hero-glow', { 'aria-hidden': 'true' }),
      animatedSprite(gen?.anim, img(u.sprite, `${u.name} sprite`, { cls: 'sprite', w: u.spriteSize[0], h: u.spriteSize[1], eager: true, priority: 'high' }), u.name,
        { idle: gen?.forms?.at(-1)?.idle, battle: gen?.forms?.at(-1)?.battle })),
    h('div.hero-info',
      h('p.eyebrow', `Unit #${u.number[0]} · ${u.origin}`),
      h('h1.name', u.name),
      h('p.title', u.title),
      h('div.chips.static',
        h('span.chip.on', rarityMark(u.rarity), h('span.arrow', { 'aria-hidden': 'true' }, '→'), rarityMark(u.maxRarity)),
        h('span.chip.on', img(u.roleIcon, '', { w: 24, h: 18 }), u.role),
        h('span.chip.on.els', { title: 'Elements she can imbue and imperil' }, u.elements.map(e => img(element(e).icon, element(e).label, { w: 20, h: 20 }))),
        h('span.chip.on', `${u.gender} · ${u.race}`)),
      h('p.summary', u.summary),
      boxButton('unit', { id, name: u.name, icon: u.icon || null, rarity: u.rarity, maxRarity: u.maxRarity })),
    h('figure.vc', img(u.art.src, u.art.caption, { w: u.art.w, h: u.art.h }), h('figcaption', u.art.caption)),
    favButton('unit', id, u.name));

  /* quick answers: the questions this site exists for */
  const answers = banner ? h('div.answers', { role: 'list' },
    quick('Banner', h('a', { href: `#/banner/${mainGet.banner}` }, banner.name), banner.nameInferred ? 'name not recorded in game data' : null),
    quick('Opened', fmt.date(banner.opened), banner.server),
    quick('Rate per pull', h('b.big', fmt.pct(p)), 'featured NV'),
    quick(`One ${s.multi.label}`, h('b.big', `≈${fmt.pct(pMulti)}`), `${fmt.num(s.multi.cost)} ${cfg().currency.premium.name}`),
    quick('Time-limited', u.limited ? 'Yes' : 'No', u.limited ? 'gone after the banner' : 'stayed in the summon pool')) : null;

  /* how to get */
  const getRows = u.howToGet.map(g => {
    const b = g.banner && banners?.[g.banner];
    const ev = g.event && events?.[g.event];
    return h('li.get', h('div.get-head', mtag(g.method), g.inferred ? inferred() : null),
      b ? h('a.get-art', { href: `#/banner/${g.banner}` }, img(b.art, `${b.name} art`, { w: 640, h: 240 })) : null,
      h('div.get-body',
        b ? h('a.get-t', { href: `#/banner/${g.banner}` }, b.name) : null,
        b ? h('p.get-m', `${b.server} · opened ${fmt.date(b.opened)} · ${b.closes ? 'closed ' + fmt.date(b.closes) : 'end date not recorded'}`) : null,
        h('p.get-x', g.text),
        g.rate ? h('div.pills', pill(`${fmt.pct(g.rate / 100)} per pull`, 'gold'), pill(`≈${fmt.pct(odds.atLeastOne(g.rate / 100, 10))} in 10 pulls`, 'steel'),
          pill(`≈${fmt.pct(odds.atLeastOne(g.rate / 100, s.multi.pulls))} per ${s.multi.label}`, 'steel')) : null,
        ev ? h('p.get-m', h('a', { href: `#/event/${g.event}` }, ev.name)) : null,
        g.basis ? h('p.basis', g.basis) : null));
  });
  const enemyRows = (u.enemy || []).map(e => {
    const ev = e.event && events?.[e.event];
    return h('li.get', h('div.get-head', mtag('enemy')),
      ev?.art ? h('span.get-art', img(ev.art, '', { w: 640, h: 240 })) : null,
      h('div.get-body', h('span.get-t', e.name), h('p.get-m', e.where),
        e.hp ? h('div.pills', pill(`Lv ${e.level}`, 'steel'), pill(`${fmt.num(e.hp)} HP`, 'red')) : null,
        h('p.basis', e.note)));
  });
  const howTo = section('get', 'How to get', 'nv',
    u.provenance ? stamp(u.provenance.text, u.provenance.read) : null,
    u.howToGetIntro ? why(u.howToGetIntro) : null,
    h('ul.gets', getRows),
    h('h3.sub', 'Fights as an enemy'),
    why('Where she appears as a boss. These fights never give the unit.'),
    h('ul.gets', enemyRows));

  /* odds */
  const oddsSec = p ? section('odds', 'Summon odds', 'gold',
    why(`At ${fmt.pct(p)} per pull on her banner, here is how likely you were to get her. Drag to try other pull counts.`),
    oddsCalc(p, u.name)) : null;

  /* awakening */
  const tot = {};
  let gil = 0;
  u.awakening.forEach(a => { gil += a.gil; a.needs.forEach(n => { const k = n.item || n.name; tot[k] = (tot[k] || 0) + n.n; }); });
  const need = n => {
    const it = n.item && items[n.item];
    const icon = it ? it[4] || n.icon : n.icon;
    const label = it ? it[0] : n.name;
    const inner = [icon ? img(icon, '', { w: 32, h: 32 }) : h('span.mat-ph', { 'aria-hidden': 'true' }), h('span.mat-n', `×${fmt.num(n.n)}`), h('span.mat-t', label)];
    return it ? h('a.mat.link', { href: `#/item/${n.item}` }, inner) : h('span.mat', inner);
  };
  const awaken = section('awaken', 'Awakening', 'cyan',
    why(u.awakeningNote),
    h('ol.steps', u.awakening.map(a => h('li.step',
      h('div.step-to', rarityMark(a.to.startsWith('EX') ? 'NV' : a.to), h('span', a.to)),
      h('div.mats', a.needs.map(need), h('span.mat', img(cfg().currency.soft.icon, '', { w: 26, h: 26 }), h('span.mat-n', fmt.compact(a.gil)), h('span.mat-t', cfg().currency.soft.name))),
      h('p.step-g', rich(a.gives))))),
    h('p.total', h('b', 'Everything, NV+ and EX3: '),
      Object.entries(tot).map(([k, v], i) => [i ? ', ' : '', h('b.num', fmt.num(v)), ` ${items[k] ? items[k][0] : k}`]), ', ', h('b.num', fmt.num(gil)), ` ${cfg().currency.soft.name}.`));

  /* kit */
  const ab = u.abilities.map(a => h('li.ab',
    img(a.icon, '', { w: 36, h: 36, cls: 'ab-ic' }),
    h('div.ab-body',
      h('p.ab-h', h('span.ab-n', a.name), h('span.pill', { 'data-tone': a.kind === 'Passive' ? 'green' : a.kind === 'Magic' ? 'violet' : 'blue' }, a.kind),
        a.tag ? h('span.pill', { 'data-tone': 'steel' }, a.tag) : null, a.mp ? h('span.dim', ` ${a.mp} MP`) : null),
      a.needs ? h('p.ab-need', `Needs: ${a.needs}`) : null,
      h('p.ab-t', rich(a.text)),
      a.chain ? hitTimeline(a.chain, u.chains[a.chain]) : null)));
  const kit = section('kit', 'Kit', 'violet',
    why('Her roles first, with the skill each comes from. Numbers are at max level.'),
    h('ul.roles', u.roles.map(r => h('li.role', h('b.num', r.value), ' ', r.label, h('span.role-src', r.from)))),
    h('div.lb', img(u.limitBurst.icon, '', { w: 30, h: 29 }),
      h('div', h('p.ab-h', h('span.ab-n', u.limitBurst.name), h('span.pill', { 'data-tone': 'gold' }, 'Limit Burst'), h('span.dim', ` ${u.limitBurst.cost} LB`)),
        h('ul.lb-l', u.limitBurst.levels.map(l => h('li', h('b', l.at), ' ', rich(l.text), l.chain ? hitTimeline(l.chain, u.chains[l.chain]) : null))))),
    h('div.lb', img(u.leader.icon, '', { w: 36, h: 36 }),
      h('div', h('p.ab-h', h('span.ab-n', u.leader.name), h('span.pill', { 'data-tone': 'nv' }, 'Leader skill')), h('p.ab-t', rich(u.leader.text)))),
    h('h3.sub', 'Key abilities'),
    h('ul.abs', fold(ab, 6, 'abilities')));

  const story = section('story', 'Story', 'steel',
    h('p.lore', u.story.lore),
    u.story.quotes.map(q => h('blockquote.quote', h('span.q-l', q.label), h('p', q.text))));

  /* sidebar: stats, resist, gear */
  const stats = statsBlock(u);
  const resist = section('resist', 'Resistances', 'steel',
    why('Base values. Passives and gear can raise them.'),
    h('div.res', [...cfg().elements, ...cfg().ailments].map(e => {
      const v = u.stats.resist[e.id] || 0;
      return h('div.res-c', { class: v ? '' : 'zero', title: `${e.label} ${v ? '+' + v : '0'}%` }, img(e.icon, e.label, { w: 24, h: 24 }), h('span', v ? `+${v}` : '–'));
    })));
  const gear = section('gear', 'Gear', 'green',
    h('div.eq', h('span.eq-l', 'Weapons'), u.gear.weapons.map(g => img(g.icon, g.label, { w: 26, h: 26 })),
      h('span.eq-l', 'Armour'), u.gear.armor.map(g => img(g.icon, g.label, { w: 26, h: 26 }))),
    h('p.dim', `Ability slots: ${Object.entries(u.gear.slots).map(([k, v]) => `${v} at ${k}`).join(', ')}.`),
    h('div.eq', u.gear.affinity.map(a => h('span.chip.on', img(a.icon, '', { w: 20, h: 20 }), a.label))),
    h('ul.ex', u.gear.exclusive.map(x => h('li.excard', x.icon ? img(x.icon, '', { w: 48, h: 48 }) : h('span.mat-ph.lg', { 'aria-hidden': 'true' }),
      h('div', h('p.ab-n', x.name), h('p.dim', x.kind), h('p.ab-t', rich(x.text)))))));

  const nav = [['get', 'How to get'], ['odds', 'Odds'], ['awaken', 'Awaken'], ['kit', 'Kit'], ['stats', 'Stats'], ['resist', 'Resist'], ['gear', 'Gear'], ['story', 'Story'], ['sources', 'Sources']];
  return h('div.page.entity', { style: { '--el': `var(--el-${u.element})` } },
    archiveNote(), hero, answers, jumpBar(nav),
    h('div.cols',
      h('div.col-main', howTo, oddsSec, awaken, kit),
      h('aside.col-side', stats, resist, gear)),
    h('div.cols-end', story, sourcesBlock(u.sources)));
}

function statsBlock(u) {
  const st = cfg().stats;
  const rowsS = u.stats.rows;
  const max = Object.fromEntries(st.map(k => [k, Math.max(...rowsS.map(r => r[k]))]));
  let pick = store.get('stats.form', rowsS.length - 1);
  if (!rowsS[pick]) pick = rowsS.length - 1;
  const list = h('ul.meters');
  const draw = () => {
    const r = rowsS[pick];
    list.replaceChildren(...st.map(k => h('li.mrow', { title: `${k} ${fmt.num(r[k])} at ${r.label} (+${u.stats.pots[k]} from pots)` },
      h('span.m-k', k), h('span.m-bar', h('span.m-fill', { style: { width: `${(r[k] / max[k]) * 100}%` } })),
      h('span.m-v', fmt.num(r[k]), h('small', ` +${u.stats.pots[k]}`)))));
  };
  const chips = edgeFade(h('div.chips.scroller', { role: 'group', 'aria-label': 'Form' }, rowsS.map((r, i) => h('button.chip', { type: 'button', 'aria-pressed': String(i === pick), onclick(e) {
    pick = i; store.set('stats.form', i);
    chips.querySelectorAll('.chip').forEach((c, j) => c.setAttribute('aria-pressed', String(j === i)));
    draw();
  } }, r.label))));
  draw();
  const table = h('table.tbl.stats', h('caption.sr', 'Stats for every form'),
    h('thead', h('tr', h('th', { scope: 'col' }, 'Form'), st.map(k => h('th', { scope: 'col' }, k)))),
    h('tbody', rowsS.map(r => h('tr', h('th', { scope: 'row' }, r.label), st.map(k => h('td', { class: r[k] === max[k] ? 'best' : '' }, fmt.num(r[k])))))));
  return section('stats', 'Stats', 'steel',
    why('Bars show each stat against this unit’s best form for that stat. Small figures are the pots on top.'),
    chips, list,
    h('details.tbl-wrap', h('summary', 'All forms as a table'), table, h('p.fine', u.stats.note)));
}

/* =========================================================
   Banner page
   ========================================================= */
export async function bannerView(id) {
  const [bi, ui] = await Promise.all([load('data/banners.json'), load('data/units.json')]);
  const b = bi?.[id];
  if (!b) return notFound('banner');
  const units = rows(ui);
  const model = cfg().summon.rateModel;
  const rates = bannerRates(b, model);
  const unitOf = f => (f.unit ? units.find(x => x.id === f.unit) : null);
  const nv = rates.find(r => r.featured.length);
  const first = b.featured.find(f => unitOf(f)) || b.featured[0];

  return h('div.page.entity',
    archiveNote(),
    h('header.bhero', img(b.art, b.artNote, { w: 640, h: 240, eager: true, priority: 'high' }),
      h('div.bhero-info',
        h('p.eyebrow', `${b.server} · ${b.type}`),
        h('h1.name.sm', b.name), b.nameInferred ? h('p.basis', inferred(), ' ', b.nameNote) : null,
        h('p.dim', `Opened ${fmt.date(b.opened)} · ${b.closes ? 'closed ' + fmt.date(b.closes) : b.closesNote}`),
        h('p.fine', b.artNote))),
    section('featured', 'Featured units', 'nv',
      h('ul.feat', b.featured.map(f => {
        const u = unitOf(f);
        const r = rates.find(x => x.rarity === f.rarity);
        const body = [img(u ? u.sprite : f.sprite, '', { cls: 'sprite sm', w: 87, h: 88 }), h('span.feat-n', u ? u.name : f.name),
          h('span.feat-m', rarityMark(f.rarity), ' ', u ? u.role : f.role), pill(`${fmt.pct(r.per)} per pull`, 'gold'),
          u ? null : h('span.dim.small', 'Not in this test dataset')];
        return h('li', u ? h('a.featcard', { href: `#/unit/${u.id}` }, body) : h('div.featcard', body));
      }))),
    section('rates', 'Rate table', 'gold',
      why(model.note),
      h('div.tbl-wrap', h('table.tbl.rates', h('caption.sr', 'Rates by crystal'),
        h('thead', h('tr', h('th', { scope: 'col' }, 'Crystal'), h('th', { scope: 'col' }, 'Each featured unit'), h('th', { scope: 'col' }, 'Off-banner'), h('th', { scope: 'col' }, 'Total'))),
        h('tbody', rates.map(r => h('tr',
          h('th', { scope: 'row' }, rarityMark(r.rarity), ' ', rarity(r.rarity).crystal),
          ...(!b.ratesKnown || b.ratesKnown.includes(r.rarity)
            ? [h('td', r.featured.length ? `${fmt.pct(r.per)} × ${r.featured.length}` : 'none'), h('td', fmt.pct(r.offBanner))]
            : [h('td.dim', 'not recorded'), h('td.dim', `≤ ${fmt.pct(r.total)}`)]),
          h('td.best', fmt.pct(r.total))))))),
      h('p.fine', `Rate model in force since ${fmt.date(model.since)}. Source: `, h('a', { href: model.source.url, target: '_blank', rel: 'noopener' }, model.source.label),
        '.', b.ratesNote ? ` ${b.ratesNote}` : '')),
    nv ? section('odds', `Odds for ${unitOf(first)?.name || first.name}`, 'gold', oddsCalc(nv.per, unitOf(first)?.name || first.name)) : null,
    section('evidence', 'Why we think this was the banner', 'cyan',
      h('ul.ev', b.evidence.map(e => h('li', e)))),
    section('sameday', 'Also opened that day', 'steel',
      h('ul.ev', b.sameDay.map(s => h('li', s.event ? h('a', { href: `#/event/${s.event}` }, s.label) : s.label)))),
    sourcesBlock(b.sources));
}

/* =========================================================
   Item page
   ========================================================= */
/* =========================================================
   About
   ========================================================= */
export async function aboutView() {
  const c = cfg();
  const ver = await appVersion();
  return h('div.page.about',
    h('h1.page-title', 'About this companion'),
    h('p.lede', `A fan-made reference for ${c.name}: where each unit was pulled, at what odds, and where every item came from. This is a fan project: it does not own the rights to any characters, art or names, which are reserved to SQUARE ENIX. Not affiliated with Square Enix or gumi.`),
    c.status?.state === 'archived' && !O.isOffline() ? section('status', c.status.headline, 'red', h('p.ab-t', c.status.detail), h('p.fine', `Source: ${c.status.source}.`)) : null,
    section('data', 'Where the data comes from', 'steel',
      h('ul.srcs', c.sources.map(s => h('li', h('a', { href: s.url, target: '_blank', rel: 'noopener' }, s.label), h('span.dim', ` · ${s.use}`)))),
      h('p.ab-t', 'Anything worked out rather than stated by a source carries an ', inferred(), ' label, and every page lists its sources with the date they were read.')),
    section('how', 'How the odds are worked out', 'gold',
      h('p.ab-t', `Chance of at least one copy in n pulls = 1 − (1 − p)ⁿ, where p is the unit's rate per pull. Pulls needed for a target chance q = ⌈ln(1 − q) ÷ ln(1 − p)⌉.`),
      h('p.ab-t', `Banner rates come from the published rate model: ${c.summon.rateModel.note}`)),
    section('template', 'Reusing this for another game', 'cyan',
      h('p.ab-t', 'The engine (app/) is game-agnostic. A game is one folder under games/: a game.json (name, rarities, elements, acquisition methods, rate model, currency, theme), a theme.css of colour and font tokens, and data/ files. Add the folder to games/index.json and open the site with ?game=<id>.')),
    await O.aboutSection(),
    creditsSection(),
    ver ? section('version', 'Version', 'steel', h('p.ab-t', h('b', `Version ${ver.version}`), ` · released ${fmt.date(ver.date)}`),
      h('p.fine', 'Every release on GitHub (Android app, web build, Docker image) carries this version.')) : null,
    section('privacy', 'Privacy', 'green',
      h('p.ab-t', 'No account, no ads, no trackers. Favourites, your box and your last pull count stay in this browser only.')));
}

// credits and rights (game.json "credits"): the same text as the README and NOTICE.md
function creditsSection() {
  const c = cfg().credits;
  if (!c) return null;
  return section('credits', 'Credits and rights', 'gold',
    c.notes.map(t => h('p.ab-t', t)),
    h('ul.srcs', c.thanks.map(x => h('li', x.url ? h('a', { href: x.url, target: '_blank', rel: 'noopener' }, x.label) : h('b', x.label), h('span.dim', ` · ${x.for}`)))),
    c.licence ? h('p.fine', c.licence) : null);
}

export function notFound(kind) {
  return h('div.page', h('div.empty', h('h1.page-title', `That ${kind || 'page'} isn't here`),
    h('p.dim', 'The link may be old, or this entry is not in the dataset yet.'),
    h('p', h('a.btn', { href: '#/units' }, 'Browse units'), ' ', h('a.btn', { href: '#/items' }, 'Browse items'))));
}

function remember(key) {
  const r = store.get('recent', []).filter(x => x !== key);
  store.set('recent', [key, ...r].slice(0, 12));
}

/* ---------- by effect: shared by the Items, Skills and Vision Cards pages (data and search: itemfx.js; from the other
   version of the companion, v1.1.2) ---------- */
const fxGroup = (X, g, label, hint) => (X ? { key: g, label, multi: true, hint, opts: () => { const l = X.tags.filter(t => t.g === g && t.count); return (g === 'fx' || g === 'cast' ? l.sort((x, y) => cmp(x.label, y.label)) : l).map(t => [t.label, t.label, null, t.count]); } } : null);
function fxHints(box, X, st, pick) {
  const s = X && st.q ? suggest(X, st.q).filter(t => !(st[t.g] || []).includes?.(t.label)) : [];
  box.hidden = !s.length;
  box.replaceChildren(...(s.length ? [h('span.ihints-l', 'Filter by effect:'), ...s.map(t => h('button.chip', { type: 'button', onclick() { st[t.g] = ONE.has(t.g) ? t.label : [...(st[t.g] || []), t.label]; st.q = ''; pick(); } }, `+ ${t.label}`, h('span.dim', ` ${fmt.num(t.count)}`)))] : []));
}
const fxLines = (X, key, ids, cls = 'span.itile-fx') => { const own = X?.by.get(key), l = own ? shownFx(X, own, ids).slice(0, 4) : []; return l.length ? h(cls, l.map(id => h('span', X.tags[id].label, ' ', h('b', amount(X.tags[id], own.get(id)))))) : null; };
/* what kind of hit an ability is: physical red, magic blue, hybrid green, a spell's school in place of "Magic", its elements */
const HIT = { Physical: ['red', 'Deals physical damage (from ATK)'], Magic: ['blue', 'Deals magic damage (from MAG)'], Hybrid: ['green', 'Deals hybrid damage: half physical, half magic'], Evoke: ['gold', 'Deals evoke damage (from MAG and SPR)'] };
const SCHOOL = { White: 'white', Black: 'black', Green: 'green', Blue: 'blue' };
export const typePill = (sk, tone) => (sk.school ? pill(`${sk.school} Magic`, SCHOOL[sk.school] || 'violet', { title: `${sk.school} magic spell` }) : pill(sk.type, tone));
export const hitTags = sk => [
  sk.atk && HIT[sk.atk] ? pill(`${sk.atk} damage`, HIT[sk.atk][0], { title: HIT[sk.atk][1] }) : null,
  ...(sk.el || []).map(e => pill(e, 'steel', { icon: G.cfg?.elements?.find(x => x.label === e || x.id === String(e).toLowerCase())?.icon, title: `${e} element` })),
];

/* ---------- filter sheet: a Filters button, a row of the active filters, and a sheet of folding groups ----------
   Cleaner than a wall of chips: the page shows only the search box, a Filters button with a count, and what is
   active (each removable). The sheet (bottom sheet on phones, side drawer on wide screens) lists the groups under a
   few headings; each group folds and says what it is set to, long groups get their own search box, and the footer
   button shows how many results the filters leave. Changes apply at once; only its buttons, Escape or Back close it.
   sections: [{ title, groups: [{ key, label, opts: () => [[value, text, icon?]], hint? }] }], or just a list of groups
   (one section with no heading, for lists with few filters). A group with `inline: true` is a must-pick choice (it
   can't be "Any"), shown as a menu in the page's bar (fs.menus) instead of in the sheet.
   st: the filter state (st[key] = value or null); onChange(key): re-filter; total(): how many results now;
   o.noun: what is counted ("units"). Returns { button, bar, menus, sync, open }. */
function filterSheet(sectionsIn, st, onChange, total, o = {}) {
  const sections = (sectionsIn[0]?.key ? [{ title: '', groups: sectionsIn }] : sectionsIn)
    .map(s => ({ ...s, groups: s.groups.filter(Boolean) }));
  const inline = sections.flatMap(s => s.groups).filter(g => g.inline);
  for (const s of sections) s.groups = s.groups.filter(g => !g.inline);
  const groups = sections.flatMap(s => s.groups);
  const noun = o.noun || 'results';
  // a group with `multi: true` takes several choices at once (st[key] is a list, each its own chip; the effect filters)
  const nameOf = (g, v) => (g.opts().find(x => x[0] === v) || [, v])[1];
  const chosen = g => { const v = st[g.key]; return g.multi ? (Array.isArray(v) ? v : []) : v == null || v === '' ? [] : [v]; };
  const textOf = g => { const l = chosen(g); return l.length ? l.map(v => nameOf(g, v)).join(', ') : null; };
  const activeCount = () => groups.reduce((n, g) => n + chosen(g).length, 0);
  const take = (g, v) => { st[g.key] = g.multi && chosen(g).length > 1 ? chosen(g).filter(x => x !== v) : null; changed(g.key); };
  const badge = h('span.fs-badge');
  const button = h('button.btn.sm.fs-btn', { type: 'button', 'aria-haspopup': 'dialog', onclick: () => open() },
    h('span.fs-ic', { 'aria-hidden': 'true' }), 'Filters', badge);
  const bar = h('div.fs-active', { 'aria-label': 'Active filters' });
  let dlg = null, foot = null, bodyEl = null;
  const openGroups = new Set(), findText = new Map(); // kept while the sheet redraws after each tap
  const changed = key => { onChange(key); sync(); };
  const clearAll = () => { for (const g of groups) st[g.key] = null; changed(null); };
  // must-pick choices as menus for the page's bar
  const menus = inline.map(g => {
    // an "All" choice has the value null: it is the empty option here
    const sel = h('select.sel.fs-menu', { 'aria-label': g.label, onchange(e) { st[g.key] = e.target.value || null; changed(g.key); } },
      g.opts().map(([v, t]) => h('option', { value: v ?? '' }, t)));
    sel.value = st[g.key] ?? '';
    return sel;
  });
  function sync() {
    const n = activeCount();
    badge.textContent = n ? String(n) : '';
    badge.hidden = !n;
    button.setAttribute('aria-label', n ? `Filters, ${n} on` : 'Filters');
    // (replaceChildren prints null as text, so the optional Clear all is added only when it exists)
    bar.replaceChildren(...groups.flatMap(g => chosen(g).map(v => h('button.chip.fs-on', { type: 'button', 'aria-label': `Remove ${g.label}: ${nameOf(g, v)}`, onclick() { take(g, v); } },
      h('span.fs-on-l', g.label), nameOf(g, v), h('span.fs-x', { 'aria-hidden': 'true' }, '×')))),
      ...(n > 1 ? [h('button.linkbtn', { type: 'button', onclick: clearAll }, 'Clear all')] : []));
    bar.hidden = !n;
    if (dlg?.open) drawSheet();
  }
  const groupEl = g => {
    const opts = g.opts();
    if (!opts.length) return null;
    const cur = st[g.key], txt = textOf(g);
    const isOpen = openGroups.has(g.key);
    const find = opts.length > 16 ? h('input.search-in.local.fs-find', { type: 'search', placeholder: `Find ${g.label.toLowerCase()}`, 'aria-label': `Find ${g.label}`, autocomplete: 'off', value: findText.get(g.key) || '' }) : null;
    const chips = h('div.fg-chips');
    const drawChips = () => {
      if (find) findText.set(g.key, find.value);
      const q = (find?.value || '').trim().toLowerCase();
      const on = v => chosen(g).includes(v);
      chips.replaceChildren(...opts.filter(([v, t]) => !q || String(t).toLowerCase().includes(q) || on(v)).map(([v, t, ic, n]) => h('button.chip', { type: 'button', 'aria-pressed': String(on(v)), onclick() {
        if (g.multi) st[g.key] = on(v) ? (chosen(g).length > 1 ? chosen(g).filter(x => x !== v) : null) : [...chosen(g), v];
        else st[g.key] = cur === v ? null : v;
        changed(g.key);
      } }, ic ? img(ic, '', { w: 20, h: 20 }) : null, t, n != null ? h('span.dim', ` ${fmt.num(n)}`) : null)));
      if (!chips.children.length) chips.append(h('p.dim.small', 'Nothing matches.'));
    };
    find?.addEventListener('input', drawChips);
    drawChips();
    const d = h('details.fs-g', { open: isOpen || null, 'data-set': txt != null ? '1' : null },
      h('summary', h('span.fs-g-l', g.label), h('span.fs-g-v', txt ?? 'Any')),
      h('div.fs-g-b', g.hint ? h('p.dim.small', g.hint) : null, find, chips));
    d.addEventListener('toggle', () => { d.open ? openGroups.add(g.key) : openGroups.delete(g.key); });
    return d;
  };
  function drawSheet() {
    const keepScroll = bodyEl.scrollTop;
    bodyEl.replaceChildren(...sections.map(s => {
      const els = s.groups.map(groupEl).filter(Boolean);
      return els.length ? h('section.fs-sec', s.title ? h('h3.fs-sec-t', s.title) : null, els) : null;
    }).filter(Boolean));
    bodyEl.scrollTop = keepScroll;
    const n = total();
    foot.replaceChildren(
      h('button.btn.sm', { type: 'button', disabled: !activeCount() || null, onclick: clearAll }, 'Clear all'),
      h('button.btn.sm.gold', { type: 'button', onclick() { dlg.close(); } }, n ? `Show ${fmt.num(n)} ${noun}` : `No ${noun} match`));
  }
  function open() {
    // groups that are set start open, so what is on is visible at once
    for (const g of groups) if (textOf(g) != null) openGroups.add(g.key);
    bodyEl = h('div.fs-body');
    foot = h('div.fs-foot');
    dlg = h('dialog.fsheet', { 'aria-labelledby': 'fs-title' },
      h('div.fs-head', h('h2.fs-title#fs-title', 'Filters'), h('button.fs-close', { type: 'button', 'aria-label': 'Close filters', onclick() { dlg.close(); } }, '×')),
      bodyEl, foot);
    dlg.addEventListener('close', () => { dlg.remove(); dlg = null; button.focus(); });
    document.body.append(dlg);
    drawSheet();
    dlg.showModal();
  }
  sync();
  return { button, bar, menus, sync, open };
}

/* ---------- "How to get" cards: one look on every page (units, items, vision cards, espers; both sides) ----------
   A label plate saying what kind of source it is (Summon, Shop, Event, Reward…) with server or limit pills, the picture
   (a banner; else a plate with the currency, unit or item icon and a name), the name linking to its page, one line of
   details, the numbers as pills, and an optional note. Cards sit in .gets lists, grouped under small headings. */
function getCard({ tag, tone = 'steel', badges = [], href, art, title, meta, pills = [], note, extra, side }) {
  return h('li.get',
    h('div.get-head', h('span.mtag', { 'data-tone': tone }, h('span', tag)), ...badges.filter(Boolean)),
    art ? (href ? h('a.get-art', { href, 'aria-hidden': 'true', tabindex: '-1' }, art) : h('div.get-art', art)) : null,
    h('div.get-body',
      href ? h('a.get-t', { href }, title) : h('span.get-t', title),
      meta ? h('p.get-m', meta) : null,
      pills.filter(Boolean).length ? h('div.pills', pills.filter(Boolean)) : null,
      note ? h('p.basis', note) : null,
      extra || null),
    // an action beside the text ("How to earn"): its own column on wide item pages, under the text elsewhere
    side ? h('div.get-side', side) : null);
}
// the picture when there is no banner: an icon and a name on the card's plate
const plateArt = (icon, label) => h('span.ban.ban-ph.curplate', icon || null, h('span.bp-s', { title: label }, label));
// two sections side by side (How to get beside What it is for, owner 2026-12-11) only when their natural widths fit the
// row, allowing them to give up 12% between them; otherwise one under the other. CSS can't compare two boxes' natural
// widths, so this measures them whenever the pair changes size (fonts loading, a resize), in the next frame: a shared
// ResizeObserver, no work on scroll. Each check measures from the unpaired state, so the answer is stable.
const PAIRABLE = '.sec:has(> .htg-cards):not(:has(> :not(.sh, .why, .htg-cards)))';
let pairObs;
function fitPair(el) {
  const w = el.clientWidth;
  if (!w || !el.isConnected) return;
  const secs = [...el.children];
  el.classList.remove('paired');
  if (secs.length < 2 || !matchMedia('(min-width: 760px)').matches || !secs.every(s => s.matches(PAIRABLE))) return;
  const natural = secs.map(s => {
    const was = [s.style.width, s.style.maxWidth];
    s.style.maxWidth = 'none'; s.style.width = 'max-content';
    const x = s.getBoundingClientRect().width;
    [s.style.width, s.style.maxWidth] = was;
    return x;
  });
  el.classList.toggle('paired', natural.reduce((a, b) => a + b, 12) <= w * 1.12);
}
function secPair(...secs) {
  const el = h('div.sec-pair', secs);
  (pairObs ??= new ResizeObserver(es => es.forEach(e => {
    const t = e.target;
    if (!t.dataset.queued) { t.dataset.queued = 1; requestAnimationFrame(() => { delete t.dataset.queued; fitPair(t); }); }
  }))).observe(el);
  return el;
}
// a group of cards under a small heading (the first group of a section may have none)
function getGroup(title, cards, n = 6, noun = 'more') {
  const list = (cards || []).filter(Boolean);
  return list.length ? h('div.htg-grp.htg-cards', title ? h('h3.sub.htg-h', title) : null, h('ul.gets', fold(list, n, noun))) : null;
}

export { section, why, pill, mtag, inferred, stamp, quick, fold, jumpBar, favButton, sourcesBlock, archiveNote, remember, unitTile, oddsCalc, statsBlock, filterSheet, fxGroup, fxHints, fxLines, getCard, plateArt, getGroup, secPair };
