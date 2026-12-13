// events.js: event banners (Global + Japan) and exchange shops, both linked to the items they give.
// Data: data/events-index.json + data/events/<key>.json, data/shops.json (built by tools/ffbe-items.mjs).
import { G, load, rows, h, img, fmt, store, cmp, endless, banner } from './core.js';
import { section, why, pill, quick, fold, jumpBar, sourcesBlock, archiveNote, notFound, filterSheet, getCard, plateArt } from './views.js';
import { itemIndex, itemIcon } from './items.js';
import * as O from './offline.js';

export const KIND = {
  shop: { label: 'Event shop', tone: 'gold', why: 'Traded for the event currency. The price is per purchase.' },
  rates: { label: 'Published rates', tone: 'nv', why: 'Rates the event listed. "In 10" is the chance of at least one over 10 tries.' },
  reward: { label: 'Rewards', tone: 'cyan', why: 'Fixed rewards: points, ranks, missions, logins and clears.' },
  drop: { label: 'Drops', tone: 'red', why: 'Dropped or stolen in the event\'s quests. The event did not publish drop rates.' },
  chest: { label: 'Treasure', tone: 'green', why: 'Found in the event map\'s chests and collection points.' },
};
const ORDER = ['shop', 'rates', 'reward', 'drop', 'chest'];
const serverLabel = s => (s === 'JP' ? 'Japan' : 'Global');

let evIdxP, shopIdxP;
export const eventIndex = () => (evIdxP ??= load('data/events-index.json').then(ix => rows(ix)));
// series art for events whose own page had no banner (data/event-art.json, built by ffbe-extras)
let evArtP;
let EVART = {};
// loaded on first use (after the game folder is known), then kept for synchronous lookups
export const eventArt = () => (evArtP ??= load('data/event-art.json').then(m => (EVART = m || {})));
// an event's banner: its own, else its series' banner (flagged so the card can say so)
export const artFor = (key, own) => own || EVART[key]?.art || null;
const seriesPill = (key, own) => (own || !EVART[key] ? null
  : EVART[key].game ? pill('In-game list banner', 'steel', { title: `From ${EVART[key].from}` })
    : pill('Series banner', 'steel', { title: `${EVART[key].series}: borrowed from another event in the series` }));
export const shopIndex = () => (shopIdxP ??= load('data/shops.json').then(ix => rows(ix)));

// the event's own banner, or a title plate in the game's menu style when the wiki kept no art
export function bannerImg(src, alt, eager, title, sub) {
  if (src) return banner(src, alt, { eager });
  return h('span.ban.ban-ph', { 'aria-hidden': 'true' }, title ? h('span.bp-t', title) : null, sub ? h('span.bp-s', sub) : null);
}
/* ---------- "How to get" cards for shops and events, shared by unit, item and vision card pages (both sides) ----------
   Shops: the shop's event banner (or the event's, or a plate with its currency), linked to the shop page (or the
   currency's item page when the shop has no page), the price with the currency icon, and a link to earn the currency.
   list: [{ shop: currency key, shopName?, price, amount?, server?, limit?, resetMonths?, tag?, title? }] */
const CJK_RE = /[぀-ヿ㐀-鿿]/;
export async function shopCards(list) {
  const [shops, evs, idx] = await Promise.all([shopIndex(), eventIndex(), itemIndex(), eventArt()]);
  const S = new Map(shops.map(s => [s.id, s])), E = new Map(evs.map(e => [e.id, e]));
  return (list || []).map(x => {
    const s = S.get(x.shop), ev = s?.event ? E.get(s.event) : null, cur = idx.byKey.get(x.shop);
    // an English currency name: the item's, else the shop's, else the label the source gave
    // (with no currency key, a recorded currency name beats the shop's: the Fragments shop is paid in Lapis)
    const curName = [cur?.name, s?.name, ...(x.shop ? [x.shopName, x.currencyName] : [x.currencyName, x.shopName])].find(n => n && !CJK_RE.test(n)) || cur?.name || x.shopName || 'currency';
    // a real shop name ("EX Coin Shop", "Fragment Select Exchange") is kept; a currency name gets " shop" added
    const title = x.title || (/(shop|exchange)$/i.test(x.shopName || '') && !CJK_RE.test(x.shopName) ? x.shopName : `${curName} shop`);
    const href = x.href || (s ? `#/shop/${x.shop}` : cur ? `#/item/${x.shop}` : null);
    const curIcon = n => itemIcon(cur || { icon: s?.icon || x.currencyIcon, category: 'Coin & token' }, n);
    // the plate beside the picture names the currency ("Obnixus Drop"), the card's title the shop ("Obnixus Drop Exchange")
    const art = s?.banner ? bannerImg(s.banner, '') : ev && artFor(ev.id, ev.banner) ? bannerImg(artFor(ev.id, ev.banner), '') : plateArt(curIcon(48), x.plateLabel || curName);
    const unlimited = !x.limit || x.limit >= 1e6;
    return getCard({ tag: x.tag || 'Shop', tone: 'gold', href, art, title,
      badges: [x.server ? pill(serverLabel(x.server), x.server === 'JP' ? 'red' : 'blue') : null],
      meta: [ev ? ev.title : s ? 'Not tied to a single event' : null, ev?.start ? fmt.date(ev.start, true) : null].filter(Boolean).join(' · ') || null,
      // (an offline shop can record a price without its currency: say so rather than guess)
      pills: [!x.shop && !x.currencyName ? pill(`${fmt.num(x.price)} · currency not recorded`, 'steel') : h('span.pill.costpill', { 'data-tone': 'gold' }, curIcon(18), h('b', fmt.num(x.price)), ` ${curName}`),
        (x.amount || x.count) > 1 ? pill(`gives ×${fmt.num(x.amount || x.count)}`, 'steel') : null,
        x.limit && !unlimited ? pill(`limit ${fmt.num(x.limit)}${x.resetMonths ? ` per ${x.resetMonths} mo` : ''}`, 'steel') : null],
      // the price pill already names the currency, so the button says only "How to earn" (owner, 2026-12-10: the long label
      // made the card feel cluttered); the full name stays in its tooltip and screen-reader label
      side: cur || x.currencyPage ? h('a.btn.ghost.xs.get-earn', { href: `#/item/${cur ? x.shop : x.currencyPage}`, title: `How to earn ${curName}`, 'aria-label': `How to earn ${curName}` }, curIcon(18), h('span', 'How to earn')) : null });
  });
}
// events that gave or sold an item (an item's g.events), as cards linked to the event page
export function eventCards(events) {
  return (events || []).map(e => getCard({ tag: KIND[e.kind]?.label || 'Event', tone: KIND[e.kind]?.tone || 'nv', href: `#/event/${e.ev}`,
    art: bannerImg(artFor(e.ev, e.banner), '', false, e.title), title: e.title,
    badges: [e.server ? pill(serverLabel(e.server), e.server === 'JP' ? 'red' : 'blue') : null],
    meta: e.start ? fmt.date(e.start, true) : null,
    pills: [e.n > 1 ? pill(`×${fmt.num(e.n)}`, 'gold') : null, e.price ? pill(`${fmt.num(e.price.n)} ${e.price.name}`, 'steel') : null, e.pct != null ? pill(`${e.pct}%`, 'nv') : null],
    note: e.ctx || null }));
}
function dateRange(a, b) {
  if (!a) return 'Dates not recorded';
  return b ? `${fmt.date(a, true)} – ${fmt.date(b, true)}` : fmt.date(a, true);
}

/* =========================================================
   Event browser
   ========================================================= */
export async function eventsView() {
  const [list] = await Promise.all([eventIndex(), eventArt()]);
  const st = Object.assign({ server: null, type: null, year: null, has: null, q: '' }, store.get('events.filter', {}));
  const grid = h('div.egrid'), sentinel = h('div.sentinel', { 'aria-hidden': 'true' }), count = h('p.status-line', { role: 'status' });
  let shown = [], drawn = 0;
  const save = () => store.set('events.filter', st);
  const typeCounts = list.reduce((m, e) => (e.type && (m[e.type] = (m[e.type] || 0) + 1), m), {});
  const types = Object.entries(typeCounts).sort((a, b) => b[1] - a[1]).map(([t]) => t);
  const years = [...new Set(list.map(e => e.start.slice(0, 4)).filter(Boolean))].sort().reverse();

  const apply = () => {
    const q = st.q.trim().toLowerCase();
    shown = list.filter(e => (!st.server || e.servers.split(',').includes(st.server)) && (!st.type || e.type === st.type)
      && (!st.year || e.start.startsWith(st.year)) && (!st.has || e.kinds.split(',').includes(st.has)) && (!q || e.title.toLowerCase().includes(q)))
      .sort((a, b) => cmp(b.start || '0', a.start || '0') || cmp(a.title, b.title));
    grid.replaceChildren(); drawn = 0; more(); recheck();
    count.replaceChildren(...[`${fmt.num(shown.length)} of ${fmt.num(list.length)} events`, st.q ? h('span.dim', ` · matching "${st.q}"`) : null].filter(Boolean));
    if (!shown.length) grid.append(h('div.empty', h('p', 'No event matches these filters.')));
  };
  const more = () => {
    const next = shown.slice(drawn, drawn + 24);
    drawn += next.length;
    grid.append(...next.map(e => h('a.ecard', { href: `#/event/${e.id}` },
      bannerImg(artFor(e.id, e.banner), '', false, e.title, e.type),
      h('span.ecard-b',
        h('span.ecard-t', e.title),
        h('span.ecard-m', [e.type, dateRange(e.start, e.end)].filter(Boolean).join(' · ')),
        h('span.ecard-p', e.servers.split(',').map(s => pill(serverLabel(s), s === 'JP' ? 'red' : 'blue')), e.items ? pill(`${e.items} items`, 'gold') : null, seriesPill(e.id, e.banner))))));
  };
  const recheck = endless(sentinel, () => drawn < shown.length && (more(), true));

  const fp = filterSheet([
    { key: 'server', label: 'Server', opts: () => [['GL', 'Global'], ['JP', 'Japan']] },
    { key: 'has', label: 'Has', opts: () => ORDER.map(k => [k, KIND[k].label]) },
    { key: 'year', label: 'Year', opts: () => years.map(y => [y, y]) },
    { key: 'type', label: 'Type', opts: () => types.map(t => [t, `${t} ${typeCounts[t]}`]) },
  ], st, () => { save(); apply(); }, () => shown.length, { noun: 'events' });
  const input = h('input.search-in.local', { type: 'search', placeholder: 'Filter events by name', 'aria-label': 'Filter events', enterkeyhint: 'search' });
  input.value = st.q;
  let t;
  input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { st.q = input.value; save(); apply(); }, 120); });
  input.addEventListener('keydown', e => { if (e.key === 'Enter') input.blur(); });
  apply();
  return h('div.page',
    h('h1.page-title', 'Events'),
    why('Every event the wiki recorded on Global and Japan, newest first. Open one for its rewards, shop stock, drops and published rates; every item links to its own page.'),
    h('div.fbar.fs-bar', input, fp.button), fp.bar, count, grid, sentinel);
}

/* =========================================================
   Event page
   ========================================================= */
export async function eventView(key) {
  const alias = (await load('data/event-alias.json')) || {};
  const k = alias[key] || key;
  const [ev, bat, te] = await Promise.all([load(`data/events/${k}.json`), load(`data/battles/${k}.json`), load(`data/team-events/${k}.json`), eventArt()]);
  if (!ev) return notFound('event');
  const byKind = Object.fromEntries(ORDER.map(x => [x, ev.sections.filter(s => s.kind === x)]));
  const total = new Set(ev.sections.flatMap(s => s.rows.map(r => r.key))).size;
  const rowsOf = kind => byKind[kind].reduce((n, s) => n + s.rows.length, 0);

  const hero = h('header.bhero.ev',
    bannerImg(artFor(ev.key, ev.banner), `${ev.title} banner`, true, ev.title, ev.type),
    h('div.bhero-info',
      h('p.eyebrow', [ev.type, ev.origin].filter(Boolean).join(' · ')),
      h('h1.name.sm', ev.title),
      h('div.chips.static', ev.servers.map(s => pill(`${serverLabel(s)}${ev.dates?.[s] ? ' · ' + fmt.date(ev.dates[s], true) : ''}`, s === 'JP' ? 'red' : 'blue')), O.isOffline() ? await O.eventChip(ev.key) : null),
      h('p.dim', ev.server === 'JP' ? 'Japan event period: ' : 'Event period: ', dateRange(ev.start, ev.end)),
      ev.related ? h('p.dim', `Related: ${ev.related}`) : null,
      ev.shops?.length ? h('div.shoplinks', h('span.dim', 'Shop currency: '), ev.shops.map(s => h('a.ilink', { href: `#/shop/${s.key}` }, itemIcon(s, 28), h('span', s.name)))) : null,
      h('p', h('a', { href: ev.url, target: '_blank', rel: 'noopener' }, 'Open the wiki page'))));

  const answers = h('div.answers', { role: 'list' },
    quick('Items in this event', h('b.big', fmt.num(total)), `${ev.sections.length} lists`),
    ...ORDER.filter(x => rowsOf(x)).slice(0, 4).map(x => quick(KIND[x].label, h('b.big', fmt.num(rowsOf(x))), 'entries')));

  const row = r => h('li.xrow.evrow',
    h('a.ilink', { href: `#/item/${r.key}` }, itemIcon(r, 28), h('span', r.name), r.server === 'JP' ? h('b.jp', ' JP') : null),
    h('span.xprice',
      r.n > 1 ? h('b.num', `×${fmt.num(r.n)}`) : null,
      r.price ? h('span.price', ' for ', h('b.num', fmt.num(r.price.n)), ` ${r.price.name}`) : null,
      r.pct != null ? h('span.pct', ` ${r.pct}%`) : null),
    r.ctx ? h('span.evctx', r.ctx) : null);

  const secs = [];
  for (const kind of ORDER) byKind[kind].forEach((sec, i) => {
    secs.push(section(i ? `k-${kind}-${i}` : `k-${kind}`, sec.name, KIND[kind].tone,
      h('p.why', h('span.ktag', { 'data-tone': KIND[kind].tone }, KIND[kind].label), ' ', KIND[kind].why),
      h('ul.xlist', fold(sec.rows.map(row), 15, 'entries'))));
  });
  const nav = ORDER.filter(x => byKind[x].length).map(x => [`k-${x}`, KIND[x].label]);
  // the fight itself, from the same wiki page (tools/ffbe-team.mjs: data/battles, data/team-events)
  // on the Exvius Offline side: the offline app's own battles, raid rules and score rewards for the same event
  const eo = O.isOffline() ? await O.eventSections(k) : { secs: [], nav: [] };
  const fights = fightSections(k, bat, te, eo.secs.length > 0);
  return h('div.page.entity',
    archiveNote(), hero, answers,
    secs.length || fights.nav.length || eo.nav.length ? jumpBar([...eo.nav, ...fights.nav, ...nav, ['sources', 'Sources']]) : null,
    eo.secs,
    fights.secs,
    secs.length ? h('div.evsecs', secs) : section('none', 'Items', 'steel', h('p.ab-t', 'The wiki page for this event lists no items in a form we can read (often a story event whose rewards are on separate quest pages).')),
    sourcesBlock([{ label: `FFBE Wiki: ${ev.wikiTitle}`, url: ev.url, read: bat || te ? '2026-12-09' : '2026-11-30' }, { label: 'FFBE Wiki: Update Schedule (dates)', url: 'https://exvius.fandom.com/wiki/Update_Schedule', read: '2026-11-30' }],
      'Event items, prices and rates, battles, missions, bosses, strategy and clear teams are read from the wiki page. Dates come from the page or the Update Schedule.'));
}

// Battles (energy, waves, missions and their rewards), bosses (with a link to build a team for them), the wiki's
// strategy, and the teams players cleared it with. Each part only when the page has it.
function fightSections(key, bat, te, besideEo = false) {
  const el = id => G.cfg.elements.find(e => e.id === id) || { id, label: id };
  const reward = ([name, n, kind, id, icon, rar]) => {
    const pic = kind === 'l' ? img(G.cfg.currency.premium.icon, '', { w: 24, h: 24 }) : icon ? img(icon, '', kind === 'u' ? { w: 42, h: 28 } : { w: 24, h: 24, cls: 'ic' }) : null;
    const text = h('span', rar ? `${rar}★ ` : '', name, n > 1 ? h('b.num', ` ×${fmt.num(n)}`) : '');
    return kind === 'i' || kind === 'u' ? h('a.ilink.rw', { href: `#/${kind === 'i' ? 'item' : 'unit'}/${id}` }, pic, text) : h('span.ilink.rw', pic, text);
  };
  const battle = b => h('article.evbattle',
    b.label ? h('h3.sub', b.label) : null,
    h('p.small', [b.energy && `${b.energy} energy`, b.waves && `${b.waves} battle${b.waves > 1 ? 's' : ''}`, b.gil && `${fmt.num(b.gil)} gil`, b.exp && `${fmt.num(b.exp)} unit EXP`, b.rank && `${fmt.num(b.rank)} rank EXP`].filter(Boolean).join(' · ')),
    b.boss ? h('p.small', h('span.dim', 'Boss: '), b.boss) : null,
    b.missions.length ? h('ol.evmiss', b.missions.map(([t, r]) => h('li', h('span.evm-t', t), h('span.evm-r', r.length ? r.map(reward) : h('span.dim', 'no reward listed'))))) : null,
    b.clear.length ? h('p.small', h('span.dim', 'Clear bonus: '), b.clear.map(reward)) : null);
  const els = (res, weak) => Object.entries(res).filter(([, v]) => (weak ? typeof v === 'number' && v < 0 : v === 'null' || v >= 50)).map(([e]) => img(el(e).icon, `${weak ? 'Weak to' : 'Resists'} ${el(e).label}`, { w: 20, h: 20, cls: 'elic' }));
  const boss = b => h('li.evboss', h('b', b.name), b.race ? [' ', pill(b.race, 'violet')] : null, b.hp ? h('span.small', ' ', h('b.num', fmt.compact(b.hp)), ' HP') : null,
    els(b.res, true).length ? h('span.small', ' · weak ', els(b.res, true)) : null, els(b.res, false).length ? h('span.small', ' · resists ', els(b.res, false)) : null,
    b.abil.n ? h('span.small.dim', ` · ${b.abil.n} attacks listed`) : null);
  const secs = [], nav = [];
  const add = (id, title, label, tone, ...kids) => { secs.push(section(id, title, tone, ...kids)); nav.push([id, label]); };
  if (bat?.battles.length) add('ev-battles', besideEo ? 'Battles in the original game' : 'Battles and missions', besideEo ? 'Original battles' : 'Battles', 'gold', fold(bat.battles.map(battle), 4, 'battles'));
  if (te?.groups.length) add('ev-bosses', 'Bosses', 'Bosses', 'red', te.groups.map(g => [te.groups.length > 1 ? h('h3.sub', g.label) : null, h('ul.evbosses', g.bosses.map(boss))]),
    h('p', h('a.btn.sm.gold', { href: `#/team?ev=${key}` }, 'Build a team for this event'), ' ', h('span.small.dim', 'attacks, how it fights and what to bring are in the Team Builder')));
  if (bat?.strategy.length) add('ev-strategy', 'Strategy (from the wiki)', 'Strategy', 'cyan', h('ul.evstrat', bat.strategy.map(l => h('li', { class: l.startsWith('  ') ? 'ind' : null }, l.trim()))));
  if (bat?.teams.length) add('ev-teams', 'Clear teams (from the wiki)', 'Clear teams', 'green', why('Parties players cleared it with, from the wiki page\'s video table.'),
    h('ul.evteams', fold(bat.teams.map(([who, what, units]) => h('li', h('span.evteam-u', units.map(([name, id, icon, friend]) => {
      const pic = icon ? img(icon, name, { w: 42, h: 28 }) : h('span', name);
      return h(id ? 'a.evtu' : 'span.evtu', { href: id ? `#/unit/${id}` : null, title: friend ? `${name} (friend)` : name, class: friend ? 'friend' : null }, pic);
    })), h('span.small', what || 'Clear', who ? h('span.dim', ` · ${who}`) : null))), 6, 'teams')));
  return { secs, nav };
}

/* =========================================================
   Shop browser
   ========================================================= */
const TYPE_LABEL = { UNIT: 'Units', ITEM: 'Items', EQUIP: 'Equipment', MATERIA: 'Materia', VISIONCARD: 'Vision Cards', RECIPE: 'Recipes', LAPIS: 'Lapis', KEYITEM: 'Key items' };
export async function shopsView() {
  const list = await shopIndex();
  const st = Object.assign({ kind: null, server: null, type: null, q: '' }, store.get('shops.filter', {}));
  let nShown = 0; // for the filter sheet's "Show N shops"
  const grid = h('div.sgrid'), count = h('p.status-line', { role: 'status' });
  const save = () => store.set('shops.filter', st);
  const apply = () => {
    const q = st.q.trim().toLowerCase();
    const shown = list.filter(s => (!st.kind || (st.kind === 'event' ? s.event : !s.event)) && (!st.server || s.server === st.server)
      && (!st.type || s.types.split(',').includes(st.type)) && (!q || s.name.toLowerCase().includes(q)))
      .sort((a, b) => (a.server === b.server ? 0 : a.server === 'GL' ? -1 : 1) || cmp(b.start || '', a.start || '') || b.offers - a.offers);
    count.replaceChildren(`${fmt.num(shown.length)} of ${fmt.num(list.length)} shops`);
    nShown = shown.length;
    grid.replaceChildren(...shown.slice(0, 400).map(s => h('a.scard', { href: `#/shop/${s.id}` },
      s.banner ? bannerImg(s.banner, '') : h('span.scard-ic', itemIcon(s, 56)),
      h('span.scard-b',
        h('span.scard-t', s.banner ? itemIcon(s, 28) : null, h('span', s.name)),
        h('span.ecard-m', `${fmt.num(s.offers)} offers · ${s.types.split(',').map(t => TYPE_LABEL[t] || t).join(', ')}`),
        s.server === 'JP' ? pill('Japan', 'red') : null))));
    if (shown.length > 400) grid.append(h('p.fine', `Showing 400 of ${fmt.num(shown.length)}. Filter or search to narrow it down.`));
    if (!shown.length) grid.append(h('div.empty', h('p', 'No shop matches these filters.')));
  };
  const types = [...new Set(list.flatMap(s => s.types.split(',')).filter(Boolean))];
  const fp = filterSheet([
    { key: 'kind', label: 'Kind', opts: () => [['event', 'Event shops'], ['other', 'Permanent & summon coins']] },
    { key: 'server', label: 'Server', opts: () => [['GL', 'Global'], ['JP', 'Japan']] },
    { key: 'type', label: 'Sells', opts: () => types.map(t => [t, TYPE_LABEL[t] || t]) },
  ], st, () => { save(); apply(); }, () => nShown, { noun: 'shops' });
  const input = h('input.search-in.local', { type: 'search', placeholder: 'Filter shops by currency', 'aria-label': 'Filter shops', enterkeyhint: 'search' });
  input.value = st.q;
  let t;
  input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { st.q = input.value; save(); apply(); }, 120); });
  apply();
  return h('div.page',
    h('h1.page-title', 'Shops'),
    why('Every exchange shop in the game data, named by the currency it takes. Event shops show their event banner. Open one for its full stock and prices.'),
    O.isOffline() ? await O.bundlesSection() : null,
    h('div.fbar.fs-bar', input, fp.button), fp.bar, count, grid);
}

/* =========================================================
   Shop page
   ========================================================= */
export async function shopView(key) {
  const [d, idx, shops, vci, ui] = await Promise.all([load(`data/items/${key}.json`), itemIndex(), shopIndex(), load('data/visioncards.json'), load('data/units.json')]);
  // vision cards and units in a shop link to their own pages (matched by name)
  const byName = (ix, ni = 0) => new Map(Object.entries(ix?.rows || {}).map(([id, r]) => [String(r[ni]).toLowerCase(), [id, r]]));
  const vcN = byName(vci), unN = byName(ui);
  const otherLink = x => {
    const n = (x.name || '').toLowerCase();
    if (x.type === 'VISIONCARD' && vcN.has(n)) { const [id, r] = vcN.get(n); return h('a.ilink', { href: `#/vc/${id}` }, r[2] ? img(r[2], '', { w: 21, h: 28, cls: 'ic vcic' }) : h('span.xt', 'VC'), h('span', x.name)); }
    if (x.type === 'UNIT' && unN.has(n)) { const [id, r] = unN.get(n); return h('a.ilink', { href: `#/unit/${id}` }, r[7] ? img(r[7], '', { w: 42, h: 28, cls: 'uic' }) : h('span.xt', 'Unit'), h('span', x.name)); }
    return null;
  };
  if (!d || !d.use?.exchangesFor?.length) return notFound('shop');
  const s = shops.find(x => x.id === key);
  const ev = s?.event ? await load(`data/events/${s.event}.json`) : null;
  const R = k => (k ? idx.byKey.get(k) : null);
  const offers = d.use.exchangesFor;
  const st = { type: null, q: '' };
  const list = h('ul.xlist');
  const count = h('p.status-line', { role: 'status' });
  const draw = () => {
    const q = st.q.trim().toLowerCase();
    const shown = offers.filter(x => (!st.type || x.type === st.type) && (!q || (x.name || '').toLowerCase().includes(q)))
      .sort((a, b) => (a.server === b.server ? a.price - b.price : a.server === 'GL' ? -1 : 1));
    count.textContent = `${fmt.num(shown.length)} of ${fmt.num(offers.length)} offers`;
    list.replaceChildren(...shown.map(x => h('li.xrow',
      x.key ? h('a.ilink', { href: `#/item/${x.key}` }, itemIcon(R(x.key), 28), h('span', x.name)) : otherLink(x) || h('span.ilink.dead', h('span.xt', TYPE_LABEL[x.type] || x.type), h('span', x.name)),
      h('span.xprice', x.amount > 1 ? h('span', `×${fmt.num(x.amount)} for `) : null, h('b.num', fmt.num(x.price)), x.server === 'JP' ? pill('JP', 'red') : null))));
  };
  const types = [...new Set(offers.map(x => x.type))];
  const chipRow = h('div.chips.static', { role: 'group', 'aria-label': 'Offer type' });
  const chips = () => chipRow.replaceChildren(...types.map(t => h('button.chip', { type: 'button', 'aria-pressed': String(st.type === t), onclick() { st.type = st.type === t ? null : t; chips(); draw(); } },
    `${TYPE_LABEL[t] || t} ${offers.filter(x => x.type === t).length}`)));
  const input = h('input.search-in.local', { type: 'search', placeholder: 'Filter this shop', 'aria-label': 'Filter offers' });
  let t;
  input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { st.q = input.value; draw(); }, 100); });
  chips(); draw();

  const g = d.get || {};
  const earn = [
    g.missionTotal ? `${fmt.num(g.missionTotal)} quest rewards` : null,
    g.eventTotal ? `${fmt.num(g.eventTotal)} events` : null,
    g.exchange?.length ? `${g.exchange.length} other shops` : null,
    g.wiki?.length ? 'wiki-listed places' : null,
  ].filter(Boolean);
  const cheapest = [...offers].sort((a, b) => a.price - b.price)[0];
  return h('div.page.entity',
    archiveNote(),
    h('header.bhero.ev', ev?.banner ? bannerImg(ev.banner, `${ev.title} banner`, true) : h('div.shop-ic', itemIcon(R(key), 96)),
      h('div.bhero-info',
        h('p.eyebrow', `Exchange shop · ${d.server === 'JP' ? 'Japan' : 'Global'}`),
        h('h1.name.sm', `${d.name} shop`),
        ev ? h('p', 'Event: ', h('a', { href: `#/event/${ev.key}` }, ev.title), h('span.dim', ` · ${dateRange(ev.start, ev.end)}`)) : h('p.dim', 'Not tied to a single event.'),
        h('p', h('a.ilink', { href: `#/item/${key}` }, itemIcon(R(key), 28), h('span', `How to earn ${d.name}`)), earn.length ? h('span.dim', ` · ${earn.join(' · ')}`) : null))),
    h('div.answers', { role: 'list' },
      quick('Offers', h('b.big', fmt.num(offers.length)), types.map(x => TYPE_LABEL[x] || x).join(', ')),
      cheapest ? quick('Cheapest', h('b.big', fmt.num(cheapest.price)), cheapest.name) : null,
      ev ? quick('Event', ev.type || 'Event', dateRange(ev.start, ev.end)) : null),
    section('stock', 'Stock and prices', 'gold',
      why(`Everything this shop offered for ${d.name}, cheapest first. Tap an entry for its own page.`),
      h('div.fbar.in', input), chipRow, count, list),
    sourcesBlock(d.sources, 'Shop stock and prices come from the game data (currency_exchange).'));
}

/* ---------- the item page's "Events" section ---------- */

/* ---------- an event page's panels in even rows ----------
   Each panel used to take its own width (a lone battle 43% of the page, the wiki's lists half, the sources 86%), which left
   ragged edges and holes (owner, 2026-12-12). Now a row is either one panel over the whole page, or two columns of about
   the same height: two panels, or a tall one beside two small ones. The order stays, except that a partner moves up to its
   row. Phones: one column. */
export function evenPanels(list) {
  const all = list.flat(Infinity).filter(Boolean);
  const n = (el, sel) => el.querySelectorAll(sel).length, len = el => el.textContent.length;
  // a panel's likely height at half width, or 0 when it needs the whole page
  const half = el => {
    const id = el.id, more = 50 * n(el, '.more-btn');
    if (/-battles$/.test(id)) return n(el, '.evbattle') === 1 ? 130 + 53 * n(el, '.evmiss > li') : 0;
    if (id === 'ev-bosses') { const w = n(el, '.evwave'), b = n(el, '.evboss'); return b <= 6 ? 100 + w * (w > 1 ? 62 : 24) + 66 * b : 0; }
    if (id === 'ev-strategy') { // by the lines its notes take
      if (len(el) >= 700) return 0;
      return [...el.querySelectorAll('li')].reduce((s, li) => s + 7 + 23 * Math.ceil((len(li) - [...li.querySelectorAll('li')].reduce((k, x) => k + len(x), 0)) / 66), 60);
    }
    if (id === 'eo-raid') return len(el) < 700 ? 70 + len(el) / 3 : 0;
    if (id === 'ev-teams') return 90 + 42 * n(el, '.evteams > li:not([hidden])') + more;
    if (id === 'ev-rewards') return n(el, '.xrow') <= 10 ? 110 + 45 * n(el, '.xrow') : 0;
    return id.startsWith('k-') && id !== 'k-shop' && id !== 'k-points' ? 90 + 45 * n(el, '.xrow:not([hidden])') + 28 * n(el, '.xrow:not([hidden]) .evctx') + more : 0;
  };
  const H = new Map(all.map(el => [el, half(el)])), used = new Set(), starts = new Map();
  const close = (x, y) => Math.abs(x - y) <= 110 || Math.max(x, y) / Math.min(x, y) <= 1.25;
  const row = (...cols) => { for (const el of cols.flat()) used.add(el); starts.set(cols.flat().sort((x, y) => all.indexOf(x) - all.indexOf(y))[0], cols); };
  const battles = all.filter(el => /-battles$/.test(el.id) && H.get(el));
  if (battles.length === 2) row([battles[0]], [battles[1]]); // the offline app's battle beside the original's
  for (const a of all) {
    if (!H.get(a) || used.has(a)) continue;
    const rest = all.filter(x => x !== a && H.get(x) && !used.has(x)), ha = H.get(a);
    const b = rest.find(x => close(ha, H.get(x)));
    if (b) { row([a], [b]); continue; }
    trio: for (const x of rest) for (const y of rest) {
      if (x === y) continue;
      if (all.indexOf(x) < all.indexOf(y) && close(ha, H.get(x) + H.get(y) + 12)) { row([a], [x, y]); break trio; }
      if (close(H.get(x), ha + H.get(y) + 12)) { row([a, y], [x]); break trio; }
    }
  }
  const rows = [], col = els => (els.length > 1 ? h('div.evstack', els) : els[0]);
  for (const el of all) {
    if (starts.has(el)) rows.push(h('div.ban-row', starts.get(el).map(col)));
    else if (!used.has(el)) { el.classList.add('wide'); rows.push(el); }
  }
  const at = new Map(rows.flatMap(r => (r.matches('.ban-row') ? [...r.querySelectorAll('.sec')] : [r])).map((el, i) => [el.id, i]));
  return { rows, order: nav => [...nav].sort((a, b) => (at.get(a[0]) ?? 99) - (at.get(b[0]) ?? 99)) };
}
