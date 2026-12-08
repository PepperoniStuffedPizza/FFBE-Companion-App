// views.js: page builders. They read labels, rarities, methods and rates from
// game.json, so the same views serve any gacha game dropped into games/<id>/.
import { G, load, rows, h, img, rich, fmt, odds, bannerRates, store, toast, edgeFade, search, asset, appVersion, versionLabel } from './core.js';
import { itemIndex, itemIcon } from './items.js';
import * as O from './offline.js';
import { boxButton, readBox } from './box.js';
import { animatedSprite } from './units.js';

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

/* ---------- filter panel: labelled groups of wrapping chips, never a sideways slider ----------
   groups: [{ key, label, opts: () => [[value, text, icon?]], required? }]
   Long groups show their first `cap` options plus a "+N more" chip (the picked option always shows).
   Wide screens open the panel; phones fold it into one "Filters" row that names what is active. */
function filterPanel(groups, st, onChange, o = {}) {
  const cap = o.cap ?? 10;
  const open = new Set();
  const body = h('div.fp-body');
  const sum = h('span.fp-sum');
  const wide = matchMedia('(min-width: 760px)').matches;
  const el = h('details.fpanel', { open: wide || o.open || null }, h('summary.fp-head', h('span.fp-lab', 'Filters'), sum), body);
  const redraw = () => {
    const act = groups.filter(g => !g.required && st[g.key] != null && st[g.key] !== '');
    sum.textContent = act.length ? act.map(g => (g.opts().find(x => x[0] === st[g.key]) || [, st[g.key]])[1]).join(' · ') : 'none';
    body.replaceChildren(...groups.map(g => {
      const opts = g.opts();
      if (!opts.length) return null;
      const sel = st[g.key];
      const all = open.has(g.key) || opts.length <= cap + 2;
      const vis = all ? opts : opts.filter((x, i) => i < cap || x[0] === sel);
      return h('div.fgroup', { role: 'group', 'aria-label': g.label },
        h('span.fg-l', g.label),
        h('div.fg-chips',
          vis.map(([v, t, ic]) => h('button.chip', { type: 'button', 'aria-pressed': String(sel === v), onclick() {
            st[g.key] = sel === v && !g.required ? null : v; redraw(); onChange(g.key);
          } }, ic ? img(ic, '', { w: 20, h: 20 }) : null, t)),
          opts.length > cap + 2 ? h('button.chip.morechip', { type: 'button', 'aria-expanded': String(open.has(g.key)), onclick() {
            open.has(g.key) ? open.delete(g.key) : open.add(g.key); redraw();
          } }, open.has(g.key) ? 'Show fewer' : `+${opts.length - vis.length} more`) : null));
    }));
  };
  redraw();
  return { el, redraw };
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
function oddsCalc(p, who) {
  const s = cfg().summon, cur = cfg().currency.premium;
  const multi = s.multi;
  let n = store.get('calc.pulls', multi.pulls);
  const big = h('div.hero-num');
  const sub = h('p.calc-sub');
  const meterFill = h('div.meter-fill');
  const meter = h('div.meter', { role: 'meter', 'aria-valuemin': 0, 'aria-valuemax': 100 }, meterFill);
  const out = h('output.calc-n', { for: 'calc-range' });
  const range = h('input#calc-range', { type: 'range', min: 1, max: 400, value: n, 'aria-label': 'Number of pulls' });
  const draw = () => {
    const c = odds.atLeastOne(p, n);
    const multis = Math.ceil(n / multi.pulls);
    big.textContent = fmt.pct(c);
    out.textContent = `${n} ${s.pullNoun}${n === 1 ? '' : 's'}`;
    meterFill.style.width = `${c * 100}%`;
    meter.setAttribute('aria-valuenow', (c * 100).toFixed(1));
    meter.title = `${fmt.pct(c)} chance of at least one ${who} in ${n} pulls`;
    sub.replaceChildren(
      'Chance of at least one ', h('b', who), ` in ${n} pulls. Expected copies: `, h('b.num', (n * p).toFixed(2)),
      `. As ${multi.label}s that is ${multis} × ${fmt.num(multi.cost)} = `, h('b.num', fmt.num(multis * multi.cost)), ` ${cur.name}.`);
    store.set('calc.pulls', n);
  };
  range.addEventListener('input', () => { n = +range.value; draw(); });
  const step = d => h('button.btn.sm', { type: 'button', onclick() { n = Math.min(400, Math.max(1, n + d)); range.value = n; draw(); } },
    d > 0 ? `+${d}` : `${d}`);

  const goals = [0.25, 0.5, 0.75, 0.9, 0.95, 0.99];
  const table = h('table.tbl.goals', h('caption.sr', `Pulls needed for ${who} at ${fmt.pct(p)} per pull`),
    h('thead', h('tr', h('th', { scope: 'col' }, 'To reach'), h('th', { scope: 'col' }, 'Pulls'), h('th', { scope: 'col' }, multi.label + 's'), h('th', { scope: 'col' }, cur.name))),
    h('tbody', goals.map(q => {
      const pulls = odds.pullsFor(p, q), m = Math.ceil(pulls / multi.pulls);
      return h('tr', h('th', { scope: 'row' }, fmt.pct(q, 0)), h('td', fmt.num(pulls)), h('td', m), h('td', fmt.num(m * multi.cost)));
    })));
  draw();
  return h('div.calc',
    h('div.calc-top',
      h('div.calc-fig', big, h('span.calc-lab', 'chance in')),
      h('div.calc-ctl', out, range, h('div.calc-steps', step(-multi.pulls), step(-1), step(1), step(multi.pulls)))),
    meter, sub,
    h('details.goals-wrap', { open: true }, h('summary', 'Pulls needed for each chance'), table),
    h('p.fine', `Each pull is independent at ${fmt.pct(p)}. ${multi.note}${s.pityNote ? ' ' + s.pityNote : ''}`));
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
    mark(id); lockUntil = Date.now() + 1200;
    document.getElementById(id)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  } }, label));
  const bar = edgeFade(h('nav.jumpbar.scroller', { 'aria-label': 'On this page' }, links));
  let tries = 0;
  const start = () => {
    // the page is attached only after its data loads: wait for it before looking the sections up
    if (!bar.isConnected) { if (tries++ < 600) requestAnimationFrame(start); return; }
    const present = items.map(([id]) => document.getElementById(id)).filter(Boolean);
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
  const [ui, ii, bi, ev, sh, vi, ei] = await Promise.all([load('data/units.json'), load('data/items.json'), load('data/summons-index.json'), load('data/events-index.json'), load('data/shops.json'), load('data/visioncards.json'), load('data/espers.json')]);
  const nVc = Object.keys(vi?.rows || {}).length, nEs = Object.keys(ei?.rows || {}).length;
  const navIcon = r => cfg().nav.find(n => n.route === r)?.icon || null;
  const off = O.isOffline(), m = off ? await O.meta() : null;
  const boxN = Object.keys(readBox().units || {}).length; // this side's box
  const units = rows(ui), items = rows(ii);
  const featured = (cfg().featured?.items || []).map(k => items.find(x => x.id === k)).filter(Boolean);
  const nBanners = Object.values(bi?.rows || {}).filter(b => b[5]).length, nEvents = Object.keys(ev?.rows || {}).length, nShops = Object.keys(sh?.rows || {}).length;
  const st = cfg().status;
  const favs = store.get('favs', []);
  const recent = store.get('recent', []);

  const hero = h('section.home-hero',
    cfg().logo ? h('h1.home-logo', img(cfg().logo.hero, cfg().name, { w: cfg().logo.heroSize[0], h: cfg().logo.heroSize[1], eager: true, priority: 'high' }), h('span.sr', `${cfg().name} Companion`)) : null,
    h('p.eyebrow', `${cfg().short} companion · data as of ${fmt.date(cfg().dataAsOf)}`), // the version and build are on the About page
    cfg().logo ? null : h('h1.home-title', cfg().name),
    searchBox('home'),
    h('p.try', 'Try ', ...['eithne', 'azure perl', 'magic attacker', 'clash of wills'].map((q, i) =>
      [i ? ' ' : '', h('a.try-chip', { href: `#/search?q=${encodeURIComponent(q)}` }, q)])));

  // the Offline side shows the fan project's own status instead of the closed-servers notice
  const status = off ? O.statusBlock() : st && st.state === 'archived' ? h('aside.status', { role: 'note' },
    h('p.status-h', h('span.status-dot', { 'aria-hidden': 'true' }), st.headline),
    h('p', st.detail),
    h('p.status-servers', st.servers.map(s => h('span.pill', { 'data-tone': 'red' }, `${s.name} · closed ${fmt.date(s.ended)}`)))) : null;

  const tools = h('div.tools',
    toolCard('#/units', 'Units', `${fmt.num(units.length)} units, Global + Japan`, 'Where to pull each unit, the banner, its rate, and the odds over N pulls.', navIcon('units') || units[0]?.icon),
    off ? toolCard('#/account', 'Account', 'Your Exvius Offline save', 'Your parties on the game\'s own stands, story progress, events played and records. Import your save there; it also fills this side\'s My Box and Team Builder.', null)
      : toolCard('#/banners', 'Summon banners', `${fmt.num(nBanners)} featured summons`, 'Every unit release on Global and Japan, with its banner art, the rates of its era and the odds over N pulls.', navIcon('banners') || cfg().currency.premium.icon),
    off ? toolCard('#/banners', 'Offline summons', `${fmt.num(m?.counts?.banners || 0)} banners, always open`, 'The offline app\'s Summon menu: every banner with its exact pool and rates, and the odds over N draws.', navIcon('banners') || cfg().currency.premium.icon) : null,
    toolCard('#/items', 'Items', `${fmt.num(items.length)} items, equipment & materia`, 'Where to get each one: exchange shops and prices, quest rewards, crafting, published drop rates.', navIcon('items') || featured[0]?.icon),
    nVc ? toolCard('#/visioncards', 'Vision Cards', `${fmt.num(nVc)} cards`, 'Card art, stats and abilities by level, and every unit, shop and quest that gave each card.', navIcon('visioncards')) : null,
    nEs ? toolCard('#/espers', 'Espers', `${fmt.num(nEs)} espers`, 'Stats per rank, evocations, the full skill board and where to fight each one.', navIcon('espers')) : null,
    toolCard('#/expeditions', 'Expeditions', 'Ranks D to S', 'Every expedition: cost, time, party size, reward and the units or items that raise its bonus.', navIcon('expeditions')),
    toolCard('#/box', off ? 'My Box · Offline' : 'My Box', boxN ? `${fmt.num(boxN)} units in your box` : 'Track what you own', off ? 'Your Exvius Offline units, filled from your save or by hand. Kept apart from the Official box.' : 'List the units you have, each copy at its own rarity: 3★ to 7★, NV, NV+ and EX levels.', navIcon('box')),
    toolCard('#/events', 'Events', off ? `${fmt.num(m?.counts?.events || 0)} events, always open` : `${fmt.num(nEvents)} events, Global + Japan`, off ? 'Every event in the offline app\'s Vortex, grouped like its filter, linked to rewards and shops.' : 'Event banners with every reward, shop item, drop and published rate, linked to the items.', navIcon('events')),
    toolCard('#/shops', 'Shops', `${fmt.num(nShops)} exchange shops`, 'Every exchange shop by currency: full stock, prices, and the event it belonged to.', navIcon('shops')),
    toolCard('#/about', 'About', 'Sources and method', 'Sources, how the data was gathered, and how to reuse this for another game.', null));

  const start = h('div.start',
    h('h2.sh', h('span.gem', { 'aria-hidden': 'true' }), h('span.sh-t', 'Start here')),
    h('div.start-row', units.slice(0, 4).map(unitTile), featured.map(itemTile)));

  const mine = (favs.length || recent.length) ? h('div.start',
    h('h2.sh', h('span.gem', { 'aria-hidden': 'true' }), h('span.sh-t', favs.length ? 'Your favourites' : 'Recently viewed')),
    h('div.start-row', (favs.length ? favs : recent).map(k => {
      const [kind, id] = k.split(':');
      const u = kind === 'unit' ? units.find(x => x.id === id) : null;
      const it = kind === 'item' ? items.find(x => x.id === id) : null;
      return u ? unitTile(u) : it ? itemTile(it) : null;
    }))) : null;

  return h('div.page.home', hero, status, mine, start, tools);
}
function toolCard(href, title, count, text, icon) {
  return h('a.tool', { href },
    h('span.tool-ic', icon ? img(icon, '', { w: 40, h: 40 }) : h('span.tool-glyph', { 'aria-hidden': 'true' }, 'i')),
    h('span.tool-t', title), h('span.tool-n', count), h('span.tool-p', text));
}

/* ---------- search box (home + header) ---------- */
export function searchBox(where, value = '') {
  const input = h('input.search-in', { type: 'search', placeholder: 'Search units, items, vision cards, espers, events', 'aria-label': 'Search', enterkeyhint: 'search', autocomplete: 'off' });
  input.value = value;
  const list = h('ul.suggest', { role: 'listbox', hidden: true });
  let t;
  input.addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(async () => {
      const res = search(await searchEntries(), input.value).slice(0, 6);
      list.replaceChildren(...res.map(r => h('li', h('a', { href: r.entry.route, role: 'option' },
        r.entry.icon ? img(r.entry.icon, '', { w: 28, h: 28 }) : null, h('span', r.entry.name), h('span.kind', r.entry.type)))));
      list.hidden = !res.length || !input.value.trim();
    }, 100);
  });
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') { location.hash = `#/search?q=${encodeURIComponent(input.value)}`; input.blur(); list.hidden = true; }
    if (e.key === 'Escape') { list.hidden = true; }
  });
  input.addEventListener('blur', () => setTimeout(() => (list.hidden = true), 150));
  // a narrow box (the header on a phone in portrait) says just "Search", so the word is never cut off
  const LONG = input.placeholder;
  new ResizeObserver(([e]) => { const w = e.contentRect.width; if (w) input.placeholder = w < 230 ? 'Search' : LONG; }).observe(input);
  return h('div.search', { 'data-where': where }, input, list);
}

let entriesP;
export function searchEntries() {
  return (entriesP ??= Promise.all([load('data/units.json'), load('data/items.json'), load('data/summons-index.json'), load('data/events-index.json'), load('data/visioncards.json'), load('data/espers.json')])
    .then(([ui, ii, bi, ev, vi, ei]) => [
      ...rows(vi).map(v => ({ type: 'Vision Card', id: v.id, name: v.name, icon: v.icon, route: `#/vc/${v.id}`, words: ['vision card vc', v.acquisition, v.top, v.server === 'JP' ? 'jp japan' : 'global'] })),
      ...rows(ei).map(e => ({ type: 'Esper', id: e.id, name: e.name, icon: e.thumb, route: `#/esper/${e.id}`, words: ['esper', e.role, e.location] })),
      ...rows(ui).map(u => ({ type: 'Unit', id: u.id, name: u.name, icon: u.icon, route: `#/unit/${u.id}`,
        words: [u.role, u.rarity, u.maxRarity, u.origin, ...(u.elements || []), ...(u.tags || [])] })),
      ...rows(ii).map(i => ({ type: i.kind === 'equip' ? 'Equipment' : i.kind === 'materia' ? 'Materia' : 'Item', id: i.id, name: i.name, icon: i.icon, route: `#/item/${i.id}`, words: [i.category, i.type, i.server === 'JP' ? 'jp japan' : 'global'] })),
      ...rows(bi).filter(b => b.units).map(b => ({ type: 'Banner', id: b.id, name: b.name, icon: cfg().currency.premium.icon, route: `#/banner/${b.id}`,
        words: [b.server === 'JP' ? 'jp japan' : 'global', b.date.slice(0, 4), 'summon banner'] })),
      ...rows(ev).map(e => ({ type: 'Event', id: e.id, name: e.title, route: `#/event/${e.id}`, words: [e.type, e.server === 'JP' ? 'jp japan' : 'global', (e.start || '').slice(0, 4)] })),
    ]));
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
    res.length ? Object.entries(groups).map(([type, list]) => h('div.sgroup',
      h('h2.ghead', type, h('span.count', list.length)),
      h('ul.rowlist', list.map(r => h('li', h('a.row', { href: r.entry.route },
        r.entry.icon ? img(r.entry.icon, '', { w: 40, h: 40 }) : h('span.row-ph'), h('span.row-t', r.entry.name), h('span.kind', type)))))))
      : h('div.empty', h('p', 'Nothing matched.'), h('p.dim', 'Search covers unit, item, banner and event names, roles, elements and tags. Small typos are fine.'),
        h('p', h('a.btn.sm', { href: '#/units' }, 'Browse units'), ' ', h('a.btn.sm', { href: '#/items' }, 'Browse items'))));
}

/* =========================================================
   Lists
   ========================================================= */
export async function unitsView() {
  const units = rows(await load('data/units.json'));
  const state = store.get('units.filter', { el: null, role: null });
  const grid = h('div.grid');
  const count = h('p.status-line', { role: 'status' });
  const roles = [...new Set(units.map(u => u.role))];
  const chips = (list, key, label) => edgeFade(h('div.chips.scroller', { role: 'group', 'aria-label': label },
    list.map(([v, text, icon]) => h('button.chip', { type: 'button', 'aria-pressed': String(state[key] === v), onclick(e) {
      state[key] = state[key] === v ? null : v; store.set('units.filter', state);
      e.currentTarget.parentNode.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', String(c === e.currentTarget && state[key] === v)));
      draw();
    } }, icon ? img(icon, '', { w: 20, h: 20 }) : null, text))));
  const draw = () => {
    const shown = units.filter(u => (!state.el || u.elements.includes(state.el)) && (!state.role || u.role === state.role));
    count.textContent = `${shown.length} of ${units.length} unit${units.length === 1 ? '' : 's'}`;
    grid.replaceChildren(...(shown.length ? shown.map(unitTile) : [h('div.empty', h('p', 'No unit matches those filters.'),
      h('button.btn.sm', { type: 'button', onclick() { state.el = state.role = null; store.set('units.filter', state); location.reload(); } }, 'Clear filters'))]));
  };
  draw();
  return h('div.page',
    h('h1.page-title', 'Units'),
    why('Tap a unit for where to pull it, its banner and rate, and what it takes to awaken.'),
    h('div.filters', chips(cfg().elements.map(e => [e.id, e.label, e.icon]), 'el', 'Element'), chips(roles.map(r => [r, r]), 'role', 'Role')),
    count, grid);
}

export async function bannersView() {
  const bi = await load('data/banners.json');
  const ui = rows(await load('data/units.json'));
  return h('div.page',
    h('h1.page-title', 'Banners'),
    why('Featured summons with their units and the rate each one had.'),
    h('ul.rowlist.banners', Object.entries(bi || {}).map(([id, b]) => h('li', h('a.bcard', { href: `#/banner/${id}` },
      h('span.bcard-art', img(b.art, '', { w: 640, h: 240 })),
      h('span.bcard-body',
        h('span.bcard-t', b.name, b.nameInferred ? inferred(b.nameNote) : null),
        h('span.bcard-m', `${b.server} · opened ${fmt.date(b.opened)}`),
        h('span.bcard-u', b.featured.map(f => {
          const u = f.unit && ui.find(x => x.id === f.unit);
          return h('span.bu', img(u ? u.icon : f.icon, '', { w: 56, h: 38 }), u ? u.name : f.name);
        }))))))));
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

export { section, why, pill, mtag, inferred, stamp, quick, fold, jumpBar, favButton, sourcesBlock, archiveNote, remember, unitTile, oddsCalc, statsBlock, filterPanel };
