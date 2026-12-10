// offline.js: the "Exvius Offline" view (fan project by Elvlin). A header toggle switches the whole
// site between the official archive and what the offline app actually serves.
// Data: data/offline/* (built by tools/ffbe-offline.mjs from a pinned commit of Elvlin/exvius-offline).
import { G, load, rows, h, img, fmt, odds, store, cmp, endless } from './core.js';
import { section, why, pill, quick, fold, sourcesBlock, notFound, oddsCalc, filterSheet, getCard, plateArt, getGroup } from './views.js';
import { itemIcon, itemIndex } from './items.js';
import { summonArt, summonBanner, unitIndex } from './units.js';
import { bannerImg, artFor, eventArt, shopIndex, eventIndex, shopCards } from './events.js';

/* ---------- mode ---------- */
export const isOffline = () => store.get('source', 'official') === 'offline';
export function setMode(m) {
  store.set('source', m);
  document.documentElement.dataset.mode = m;
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}
export const meta = () => load('data/offline/meta.json');
// The two sides keep their own things: My Box, teams and the imported save are stored per mode.
export const scoped = k => (isOffline() ? `offline.${k}` : k);

// which units and items Exvius Offline gives out (summon pools, or any other offline source)
let reachP;
// story and event units come with the quests and events, which the offline app keeps ("story")
const STORY_RE = /story|event|reward|quartz|trial|quest/i;
export const offlineReach = () => (reachP ??= Promise.all([...['unit-banners', 'unit-sources', 'item-sources'].map(f => load(`data/offline/${f}.json`)), unitIndex()])
  .then(([ub, us, is, ui]) => ({ pool: new Set(Object.keys(ub || {})), other: new Set(Object.keys(us || {})), items: new Set(Object.keys(is || {})),
    story: new Set(ui.list.filter(u => STORY_RE.test(u.acquisition || '')).map(u => u.id)) })));

// the fan project's own status (game.json "offline.status"), shown instead of the official archive notice
export function offlineStatus() { return G.cfg.offline?.status || null; }
export function statusBlock() {
  const st = offlineStatus();
  if (!st) return null;
  const active = st.state === 'active';
  return h('aside.status', { role: 'note', 'data-state': active ? 'active' : 'ended' },
    h('p.status-h', h('span.status-dot', { 'aria-hidden': 'true' }), st.headline),
    (active ? st.detail : st.endedDetail || st.detail) ? h('p', active ? st.detail : st.endedDetail || st.detail) : null,
    h('p.status-servers', h('span.pill', { 'data-tone': active ? 'green' : 'steel' }, active ? 'Exvius Offline · active' : 'Exvius Offline · no longer updated'),
      st.repo ? h('a.linkbtn', { href: st.repo, target: '_blank', rel: 'noopener' }, 'Project page') : null));
}
// An item's original sources cut down to what exists in Exvius Offline: events (and their shops and published
// rates) only when the Vortex archive serves that event; quests, crafting, trust rewards and map finds always.
export async function offlineGet(g) {
  const [d, shops] = await Promise.all([load('data/offline/events.json'), shopIndex()]);
  const keys = new Set((d?.events || []).map(e => e.key).filter(Boolean));
  const names = new Set((d?.events || []).map(e => String(e.name || '').toLowerCase()));
  const shopEv = new Map(shops.map(x => [x.id, x.event || null]));
  const events = (g.events || []).filter(e => keys.has(e.ev));
  return { ...g,
    exchange: (g.exchange || []).filter(x => { const ev = shopEv.get(x.shop); return !ev || keys.has(ev); }),
    events, eventTotal: events.length,
    rates: (g.rates || []).filter(r => names.has(String(r.page || '').toLowerCase())) };
}
// the kinds of non-summon offline sources, in the order a reader wants them
const MORE_ORDER = ['Free unit', 'Shop', 'Trust Coin shop', 'Clash of Wills', 'Fortuna', 'Login reward', 'Login streak', 'Exploration', 'Treasure chest'];
const MORE_TONE = { 'Free unit': 'green', Shop: 'gold', 'Trust Coin shop': 'gold', 'Clash of Wills': 'red', Fortuna: 'nv', 'Login reward': 'cyan', 'Login streak': 'cyan', Exploration: 'green', 'Treasure chest': 'violet' };
/* ---------- the offline app's own sources as "How to get" cards (unit and item pages) ----------
   rows: [type, where, detail, n] from unit-sources / item `more`. Shops become shop cards (linked to the shop page of
   the currency they take, with its picture); the rest get a plate with the unit's or item's own icon, and a link to
   the event when "where" names one. */
const SHOP_TYPES = new Set(['Shop', 'Trust Coin shop']);
async function moreCards(list, subjectIcon) {
  const [shops, evs, items, eoEv] = await Promise.all([shopIndex(), eventIndex(), load('data/items.json'), load('data/offline/events.json')]);
  const shopByName = new Map(shops.map(s => [String(s.name).toLowerCase(), s.id]));
  // a currency the original game had no shop for (an offline-app shop) still has an item page: link that instead
  for (const [k, r] of Object.entries(items?.rows || {})) if (!shopByName.has(String(r[0]).toLowerCase())) shopByName.set(String(r[0]).toLowerCase(), k);
  const evByTitle = new Map(evs.map(e => [String(e.title).toLowerCase(), e]));
  // events only the offline app has (no wiki page) have an offline page of their own (#/event/eo-<area>)
  const eoByName = new Map((eoEv?.events || []).filter(e => !e.key).map(e => [String(e.name).toLowerCase(), e]));
  const sorted = [...list].sort((a, b) => MORE_ORDER.indexOf(a[0]) - MORE_ORDER.indexOf(b[0]));
  const out = [];
  for (const [type, where, detail, n] of sorted) {
    // "3,000 Obnixus Drop (Inferno)": a price in a currency that has a shop page here
    const m = SHOP_TYPES.has(type) ? String(detail || '').match(/^([\d,]+)\s+(.+)$/) : null;
    const s = m ? shopByName.get(m[2].toLowerCase()) : null;
    if (s) { out.push(...await shopCards([{ shop: s, title: where, price: +m[1].replace(/,/g, ''), amount: n, tag: type }])); continue; }
    const ev = evByTitle.get(String(where).toLowerCase()), eo = ev ? null : eoByName.get(String(where).toLowerCase());
    const evArt = ev ? artFor(ev.id, ev.banner) : eo?.art;
    out.push(getCard({ tag: type, tone: MORE_TONE[type] || 'steel', href: ev ? `#/event/${ev.id}` : eo ? `#/event/eo-${eo.area}` : null,
      art: evArt ? bannerImg(evArt, '') : plateArt(subjectIcon || null, where),
      title: where, meta: detail || null, pills: [n > 1 ? pill(`×${fmt.num(n)}`, 'gold') : null] }));
  }
  return out;
}
// an offline summon banner as a card: its art, the chance per draw and over 11 draws
function summonCard(b, bid, p, artMap, n) {
  return getCard({ tag: 'Summon', tone: 'violet', href: `#/banner/eo-${bid}`, title: b?.name || `Banner ${bid}`,
    art: b ? summonBanner(b.art || artMap[`eo-${bid}`]?.art, b.icons.split('|')) : null,
    badges: [b ? pill(b.tab, 'steel') : null],
    meta: [b?.cost, b?.release ? `original release ${fmt.date(b.release, true)}` : null].filter(Boolean).join(' · ') || null,
    pills: [n > 1 ? pill(`×${fmt.num(n)}`, 'gold') : null, pill(`${pct(p)} per draw`, 'gold'), pill(`≈${fmt.pct(odds.atLeastOne(p, 11))} per 11 draws`, 'steel')] });
}

export function modeToggle() {
  const btn = (m, label, short) => h('button.mode-btn', { type: 'button', 'aria-pressed': String((m === 'offline') === isOffline()), onclick() {
    if ((m === 'offline') === isOffline()) return;
    setMode(m);
    wrap.querySelectorAll('.mode-btn').forEach(b => b.setAttribute('aria-pressed', String(b === this)));
  } }, h('span.mode-l', label), h('span.mode-s', short));
  const wrap = h('div.mode', { role: 'group', 'aria-label': 'Data source' },
    btn('official', 'Official', 'Official'), btn('offline', 'Exvius Offline', 'Offline'));
  document.documentElement.dataset.mode = isOffline() ? 'offline' : 'official';
  return wrap;
}

// the strip under the header while the fan project's data is showing
export async function modeStrip() {
  if (!isOffline()) return null;
  const m = await meta();
  if (!m) return h('p.mode-strip', 'Exvius Offline data is not built yet. Run tools/ffbe-offline.mjs.');
  return h('p.mode-strip', h('b', 'Exvius Offline '), `${m.appVersion} · data r${m.dataRevision} · fan project by ${m.author}. Not official. `,
    h('a', { href: '#/about' }, 'What changes'));
}

const pct = p => (p >= 0.0995 ? `${(p * 100).toFixed(1)}%` : p >= 0.00995 ? `${(p * 100).toFixed(2)}%` : `${(p * 100).toFixed(3)}%`);
let bIdxP;
const bannerIndex = () => (bIdxP ??= load('data/offline/banners-index.json').then(ix => rows(ix)));
const groupLabel = (m, id) => m?.groups.find(g => g.id === id)?.label || (id === 'other' ? 'Other' : id);

/* =========================================================
   Offline banners: the Summon menu, grouped as the app groups it
   ========================================================= */
export async function bannersView() {
  const [list, m, artMap] = await Promise.all([bannerIndex(), meta(), summonArt()]);
  if (!list?.length) return h('div.page', h('div.empty', h('p', 'Exvius Offline data is not built yet.')));
  const st = Object.assign({ group: 'standard', tab: null, q: '' }, store.get('eo.banners', {}));
  const grid = h('div.egrid'), sentinel = h('div.sentinel', { 'aria-hidden': 'true' }), count = h('p.status-line', { role: 'status' });
  let shown = [], drawn = 0;
  const save = () => store.set('eo.banners', st);
  const apply = () => {
    const q = st.q.trim().toLowerCase();
    shown = list.filter(b => (!st.group || b.groups.split(',').includes(st.group)) && (!st.tab || b.tab === st.tab) && (!q || b.name.toLowerCase().includes(q)))
      .sort((a, b) => cmp(b.release || '', a.release || '') || cmp(a.name, b.name));
    grid.replaceChildren(); drawn = 0; more(); recheck();
    count.textContent = `${fmt.num(shown.length)} banners in ${st.group ? groupLabel(m, st.group) : 'every group'}${st.tab ? ' · ' + st.tab : ''}`;
    if (!shown.length) grid.append(h('div.empty', h('p', 'No banner here.')));
  };
  const more = () => {
    const next = shown.slice(drawn, drawn + 24);
    drawn += next.length;
    grid.append(...next.map(b => h('a.ecard', { href: `#/banner/eo-${b.id}` },
      summonBanner(b.art || artMap[`eo-${b.id}`]?.art, b.icons.split('|'), b.tab, { names: b.name }),
      h('span.ecard-b', h('span.ecard-t', b.name),
        h('span.ecard-m', [b.tab, b.release ? fmt.date(b.release, true) : null, b.cost].filter(Boolean).join(' · ')),
        h('span.ecard-p', pill('Exvius Offline', 'violet'), pill(`${fmt.num(b.size)} in pool`, 'steel'))))));
  };
  const recheck = endless(sentinel, () => drawn < shown.length && (more(), true));
  const groups = [...(m?.groups || []).map(g => [g.id, `${g.label} ${g.count}`]), [null, 'All']];
  // the season works like the offline app's dropdown, so it is a menu in the bar, not a filter in the sheet
  const fp = filterSheet([
    { key: 'group', label: 'Season', inline: true, opts: () => groups },
    { key: 'tab', label: 'Tab', opts: () => [['Rare Summon', 'Rare Summon'], ['Standard Summon', 'Standard Summon'], ['Limited Time', 'Limited Time']] },
  ], st, () => { save(); apply(); }, () => shown.length, { noun: 'banners' });
  const input = h('input.search-in.local', { type: 'search', placeholder: 'Find a banner or unit', 'aria-label': 'Filter banners', enterkeyhint: 'search' });
  input.value = st.q;
  let t;
  input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { st.q = input.value; save(); apply(); }, 120); });
  apply();
  return h('div.page',
    h('h1.page-title', 'Summon banners · Exvius Offline'),
    why('What the offline app\'s Summon menu offers: pick a season like the dropdown at the top of Summon, then a tab. Every banner is always open. Rates are the offline app\'s own tables.'),
    h('div.fbar.fs-bar', input, fp.button, ...fp.menus), fp.bar, count, grid, sentinel);
}

export async function bannerView(id) {
  const [b, m, artMap] = await Promise.all([load(`data/offline/banners/${id}.json`), meta(), summonArt()]);
  if (!b) return notFound('banner');
  if (!b.art && artMap[`eo-${id}`]) b.art = artMap[`eo-${id}`].art;
  const units = b.pool.filter(r => r.t === 'u');
  const byRar = {};
  const rarRank = k => (k === 'NV' ? 100 : k === 'Material units' ? -1 : k === 'Items' ? -2 : parseInt(k) || 0); // NV first, then 7★ down
  // material units in a box pool (Trust Moogles, Metal Minituars) come without a rarity
  for (const r of b.pool) { const k = r.t !== 'u' ? 'Items' : r.rarity == null ? 'Material units' : r.rarity === 7 ? 'NV' : `${r.rarity}★`; byRar[k] = (byRar[k] || 0) + r.chance; }
  const st = { q: '' };
  const list = h('ul.xlist');
  const count = h('p.status-line', { role: 'status' });
  const draw = () => {
    const q = st.q.trim().toLowerCase();
    const shown = b.pool.filter(r => !q || r.name.toLowerCase().includes(q));
    count.textContent = `${fmt.num(shown.length)} of ${fmt.num(b.pool.length)} in the pool`;
    list.replaceChildren(...shown.slice(0, 300).map(r => h('li.xrow',
      r.t === 'u'
        ? (r.uid ? h('a.ilink', { href: `#/unit/${r.uid}` }, r.icon ? img(r.icon, '', { w: 42, h: 28, cls: 'uic' }) : h('span.ph-ic', { 'data-tone': 'nv', 'aria-hidden': 'true' }), h('span', r.name)) : h('span.ilink.dead', h('span', r.name)))
        : (r.key ? h('a.ilink', { href: `#/item/${r.key}` }, itemIcon(r, 28), h('span', r.name)) : h('span.ilink.dead', h('span', r.name))),
      h('span.xprice', r.count > 1 ? `×${fmt.num(r.count)} · ` : '', r.rarity ? h('span.rar', r.rarity === 7 ? 'NV' : `${r.rarity}★`) : null, ' ', h('b.num', pct(r.chance))))));
    if (shown.length > 300) list.append(h('li.fine', `Showing 300 of ${fmt.num(shown.length)}. Search to find a specific unit.`));
  };
  const input = h('input.search-in.local', { type: 'search', placeholder: 'Find a unit in this pool', 'aria-label': 'Filter the pool' });
  let t;
  input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { st.q = input.value; draw(); }, 100); });
  draw();
  const top = units[0];
  return h('div.page.entity',
    h('header.bhero.ev',
      b.art ? img(b.art, `${b.name} art`, { w: 640, h: 240, cls: 'ban', eager: true }) : h('div.unitstage', units.slice(0, 4).map(u => (u.icon ? img(u.icon, '', { w: 84, h: 57, cls: 'uic' }) : null))),
      h('div.bhero-info',
        h('p.eyebrow', `Exvius Offline · ${b.tab} · ${b.groups.map(g => groupLabel(m, g)).join(', ')}`),
        h('h1.name.sm', b.name),
        h('div.chips.static', b.costs.map(c => pill(`${c.label}${c.draws > 1 ? ` · ${c.draws} draws` : ''}`, 'gold')),
          b.dailyLimit ? pill(`${b.dailyLimit} per day`, 'steel') : null, b.weeklyLimit ? pill(`${b.weeklyLimit} per week`, 'steel') : null, b.purchaseLimit ? pill(`limit ${b.purchaseLimit}`, 'steel') : null),
        b.release ? h('p.dim', `Original release ${fmt.date(b.release)}. Always open in the offline app.`) : h('p.dim', 'Always open in the offline app.'),
        b.rateNotice ? h('p.basis', b.rateNotice) : null)),
    h('div.answers', { role: 'list' },
      quick('Pool size', h('b.big', fmt.num(b.pool.length)), b.mixed ? 'units and items' : 'units'),
      ...Object.entries(byRar).sort((a, c) => rarRank(c[0]) - rarRank(a[0])).slice(0, 4).map(([k, v]) => quick(`${k} total`, h('b.big', pct(v)), 'per draw'))),
    b.steps.length ? section('steps', 'Step-up', 'nv', h('ol.steps', b.steps.map(s => h('li.step', h('div.step-to', h('span', `Step ${s.step}`)),
      h('div.mats', pill(s.label, 'gold'), pill(`${s.draws} draws`, 'steel'), s.guarantee ? pill(`Guaranteed ${s.guarantee}`, 'nv') : null))))) : null,
    top ? section('odds', `Odds for ${top.name}`, 'gold', why('The most likely unit on this banner. Open any unit for its own best banner.'), oddsCalc(top.chance, top.name)) : null,
    section('pool', 'Drop rates', 'cyan',
      why('Exactly what the offline app\'s Drop Rates screen shows: each reward\'s chance per draw. Guaranteed slots and step bonuses are listed above.'),
      h('div.fbar.in', input), count, list),
    b.notes ? section('notes', 'Notes from the project', 'steel', h('p.ab-t', b.notes.replace(/\*\*/g, '').replace(/`/g, '').slice(0, 900))) : null,
    sourcesBlock([{ label: `Exvius Offline ${m.appVersion} (commit ${m.commit.slice(0, 7)}), summon/full/${b.id}.json`, url: `${m.repo}/blob/${m.commit}/source/server/summon/full/${b.id}.json` }],
      'From the fan project Exvius Offline by Elvlin. Its rates are the offline app\'s own and can differ from the original game.'));
}

/* ---------- unit page: how to get it in the offline app (its banners, then the other ways), all as cards ---------- */
export async function unitSection(uid, name) {
  const [map, list, artMap, us, ui] = await Promise.all([load('data/offline/unit-banners.json'), bannerIndex(), summonArt(), load('data/offline/unit-sources.json'), unitIndex()]);
  const mine = map?.[uid] || [];
  const other = us?.[uid] || [];
  const icon = ui.byId.get(uid)?.icon;
  const otherCards = other.length ? await moreCards(other, icon ? img(icon, '', { w: 84, h: 57, cls: 'uic' }) : null) : [];
  const story = (await offlineReach()).story.has(uid);
  const bRow = id => list.find(b => b.id === id);
  if (!mine.length) return h('div', section('eo-get', 'How to get', 'violet',
    why(other.length ? `${name} is not in any summon pool the offline app serves; it is given out these ways.` : story ? `${name} comes from the story or an event. The offline app keeps every quest, and every event stays open in its Vortex.` : `No source in the offline app is recorded for ${name}: it is not in any summon pool, free claim, shop or reward list.`),
    getGroup(null, otherCards, 6, 'ways')));
  const best = mine[0];
  return h('div',
    section('eo-get', 'How to get', 'violet',
      why(`Every banner in the offline app whose pool includes ${name}, best chance first (all always open in its Summon menu)${otherCards.length ? ', then the other ways it is given out' : ''}. Tap a card for its page.`),
      getGroup(otherCards.length ? 'Summons' : null, mine.map(([bid, p]) => summonCard(bRow(bid), bid, p, artMap)), 4, 'banners'),
      getGroup('Other ways', otherCards, 6, 'ways')),
    section('eo-odds', 'Odds', 'gold', why(`On its best banner in the offline app (${bRow(best[0])?.name || best[0]}).`), oddsCalc(best[1], name)));
}

/* ---------- item page: the offline app's own sources, as groups for the item's "How to get" section ---------- */
export async function itemGroups(key, name, me) {
  const [src, m, list, artMap] = await Promise.all([load('data/offline/item-sources.json'), meta(), bannerIndex(), summonArt()]);
  const s = src?.[key] || {};
  const icon = me?.icon ? itemIcon(me, 48) : null;
  const lapis = G.cfg.currency?.premium?.icon;
  // its own shops: a title in English (some offline shop labels are Japanese), the currency they take, no fake limits
  const CJK = /[぀-ヿ㐀-鿿]/;
  const shopCardsOut = await shopCards((s.shops || []).map(x => ({ shop: x.currency, shopName: x.shop, currencyName: x.currencyName,
    title: x.shop && !CJK.test(x.shop) ? x.shop : null, price: x.price, amount: x.count, limit: x.limit, resetMonths: x.resetMonths })));
  const bundleCards = (s.bundles || []).map(x => getCard({ tag: 'Bundle', tone: 'violet', href: '#/shops', title: x.bundle,
    art: plateArt(lapis ? img(lapis, '', { w: 48, h: 48, cls: 'ic' }) : null, x.bundle),
    meta: 'A former cash bundle: the offline app sells it for Lapis (Shops page)',
    pills: [h('span.pill.costpill', { 'data-tone': 'gold' }, lapis ? img(lapis, '', { w: 18, h: 18, cls: 'ic' }) : null, h('b', fmt.num(x.price)), ` ${x.currency}`),
      x.count > 1 ? pill(`×${fmt.num(x.count)} in the bundle`, 'steel') : null, x.limit ? pill(String(x.limit), 'steel') : null] }));
  const summonCards = (s.banners || []).map(([bid, p, n]) => summonCard(list.find(x => x.id === bid), bid, p, artMap, n));
  const otherCards = s.more?.length ? await moreCards(s.more, icon) : [];
  const groups = [getGroup('Summons', summonCards, 4, 'banners'), getGroup('Shops', shopCardsOut, 6, 'shops'), getGroup('Bundles', bundleCards, 4, 'bundles'), getGroup('Other ways', otherCards, 6, 'ways')].filter(Boolean);
  if (groups.length) groups.push(h('p.fine', `Exvius Offline ${m?.appVersion || ''}: former cash bundles cost Lapis; quest Lapis can be farmed by replaying stages.`));
  return groups;
}

/* =========================================================
   Offline events: the Vortex filter
   ========================================================= */
export async function eventsView() {
  const [d, m, evIdx] = await Promise.all([load('data/offline/events.json'), meta(), load('data/events-index.json'), eventArt()]);
  if (!d) return h('div.page', h('div.empty', h('p', 'Exvius Offline data is not built yet.')));
  const LABEL = { standard: 'Permanent', permanent: 'Permanent', season1: 'Season 1', season2: 'Season 2', season3: 'Season 3', season4: 'Season 4', collaborations: 'Collab', other: 'Other events' };
  const ev = new Map(rows(evIdx).map(e => [e.id, e])); // our event pages carry the banner art
  const st = Object.assign({ group: null, q: '' }, store.get('eo.events', {}));
  delete st.art; // the old banner-art filter (removed)
  const grid = h('div.egrid'), sentinel = h('div.sentinel', { 'aria-hidden': 'true' }), count = h('p.status-line', { role: 'status' });
  let shown = [], drawn = 0;
  const save = () => store.set('eo.events', st);
  const apply = () => {
    const q = st.q.trim().toLowerCase();
    shown = d.events.filter(e => (!st.group || e.group === st.group) && (!q || (e.name || '').toLowerCase().includes(q)))
      .sort((a, b) => cmp(b.release || '', a.release || ''));
    grid.replaceChildren(); drawn = 0; more(); recheck();
    count.textContent = `${fmt.num(shown.length)} events${st.group ? ' in ' + (LABEL[st.group] || st.group) : ''} · all always available`;
    if (!shown.length) grid.append(h('div.empty', h('p', 'No event matches these filters.')));
  };
  const more = () => {
    const next = shown.slice(drawn, drawn + 24);
    drawn += next.length;
    grid.append(...next.map(e => {
      const o = e.key ? ev.get(e.key) : null;
      // an event without a wiki page opens its offline page (Vortex banner and rewards)
      return h('a.ecard', { href: e.key ? `#/event/${e.key}` : `#/event/eo-${e.area}` },
        bannerImg(e.key ? artFor(e.key, o?.banner) : e.art || null, '', false, e.name, LABEL[e.group] || e.group),
        h('span.ecard-b', h('span.ecard-t', e.name),
          h('span.ecard-m', [LABEL[e.group] || e.group, e.release ? `first ran ${fmt.date(e.release, true)}` : null].filter(Boolean).join(' · ')),
          h('span.ecard-p', pill('Always open', 'violet'), o?.items ? pill(`${o.items} items`, 'gold') : e.items ? pill(`${e.items.length} items`, 'gold') : null)));
    }));
  };
  const recheck = endless(sentinel, () => drawn < shown.length && (more(), true));
  const fp = filterSheet([
    { key: 'group', label: 'Vortex filter', opts: () => d.groups.map(g => [g, LABEL[g] || g]) },
  ], st, () => { save(); apply(); }, () => shown.length, { noun: 'events' });
  const input = h('input.search-in.local', { type: 'search', placeholder: 'Filter events by name', 'aria-label': 'Filter events' });
  input.value = st.q;
  let t;
  input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { st.q = input.value; save(); apply(); }, 120); });
  apply();
  return h('div.page',
    h('h1.page-title', 'Events · Exvius Offline'),
    why(`The ${fmt.num(d.events.length)} events in the offline app's Vortex, grouped like its Filter. Every one is always available; tap one for its page and rewards.`),
    h('div.fbar.fs-bar', input, fp.button), fp.bar, count, grid, sentinel,
    h('p.fine', `From Exvius Offline ${m?.appVersion || ''} (event_archive.json). Banners from the FFBE Wiki event pages, and for events the wiki doesn't have, the offline app's own Vortex art.`));
}
export async function eventChip(key) {
  const d = await load('data/offline/events.json');
  const e = d?.events.find(x => x.key === key);
  const LABEL = { standard: 'Permanent', permanent: 'Permanent', season1: 'Season 1', season2: 'Season 2', season3: 'Season 3', season4: 'Season 4', collaborations: 'Collab', other: 'Other events' };
  return e ? pill(`Exvius Offline: always open · ${LABEL[e.group] || e.group}`, 'violet') : pill('Not in the Exvius Offline Vortex', 'steel');
}

/* ---------- shops page: the offline Lapis bundles ---------- */
export async function bundlesSection() {
  const b = await load('data/offline/bundles.json');
  if (!b?.length) return null;
  return section('bundles', `Bundles in Exvius Offline (${b.length})`, 'violet',
    why('Former cash bundles are bought with Lapis at the original 120-Lapis-per-$0.99 rate, rounded up and never below the Lapis they contain.'),
    h('ul.xlist', fold(b.map(x => h('li.xrow', h('span.ilink.dead', h('span', x.name)),
      h('span.xprice', h('b.num', fmt.num(x.price)), ` ${x.currency}`, x.usd ? h('span.dim', ` (was $${x.usd})`) : null, x.limit ? h('span.dim', ` · ${x.limit}`) : null))), 10, 'bundles')));
}

/* ---------- about / home ---------- */
export async function aboutSection() {
  const m = await meta();
  if (!m) return null;
  return section('offline', 'Exvius Offline (fan project)', 'violet',
    h('p.ab-t', h('b', 'Exvius Offline'), ` by ${m.author} lets you play FFBE offline on Android. The toggle at the top switches this companion to what that app serves: its summon menu, pools and rates, shops, bundles, rewards and Vortex events, plus a separate My Box, Team Builder and the Campaign page for your own offline save.`),
    statusBlock(),
    h('ul.wl', m.rules.map(r => h('li', r))),
    h('p.fine', `Data from ${m.appVersion}, data revision ${m.dataRevision} (${m.dataVersion}), commit ${m.commit.slice(0, 7)} of `, h('a', { href: m.repo, target: '_blank', rel: 'noopener' }, m.repo.replace('https://', '')),
      '. Exvius Offline data and files are used from the FFBE Offline repo. Exvius Offline is an unofficial fan project, not affiliated with SQUARE ENIX or gumi.'));
}

/* ---------- quick answers on a unit page in offline mode ---------- */
export async function unitQuick(uid) {
  const [map, list, us] = await Promise.all([load('data/offline/unit-banners.json'), bannerIndex(), load('data/offline/unit-sources.json')]);
  const mine = map?.[uid] || [];
  const other = us?.[uid] || [];
  const best = mine[0];
  const b = best && list.find(x => x.id === best[0]);
  return h('div.answers', { role: 'list' },
    quick('Best offline banner', b ? h('a', { href: `#/banner/eo-${best[0]}` }, b.name) : 'Not in any offline pool', b ? `${b.tab} · always open` : other.length ? [...new Set(other.map(o => o[0]))].join(' · ') : 'no Offline source recorded'),
    quick('Chance per draw', best ? h('b.big', pct(best[1])) : '–', 'on that banner'),
    quick('Per 11 draws', best ? h('b.big', `≈${fmt.pct(odds.atLeastOne(best[1], 11))}`) : '–', b?.cost || null),
    quick('Offline banners', h('b.big', String(mine.length)), 'that include it'));
}

/* ---------- an offline event with no page of ours (#/event/eo-<area>): its Vortex banner, details and rewards ---------- */
const EO_LABEL = { standard: 'Permanent', permanent: 'Permanent', season1: 'Season 1', season2: 'Season 2', season3: 'Season 3', season4: 'Season 4', collaborations: 'Collab', other: 'Other events' };
export async function eoEventView(area) {
  const [d, ii, ui, m] = await Promise.all([load('data/offline/events.json'), itemIndex(), unitIndex(), meta()]);
  const e = d?.events.find(x => x.area === area);
  if (!e) return notFound('event');
  if (e.key) { location.replace(`#/event/${e.key}`); return h('div.page'); } // it has a full page: go there
  const group = EO_LABEL[e.group] || e.group;
  const hero = h('header.bhero.ev',
    bannerImg(e.art || null, `${e.name} banner`, true, e.name, e.kind || group),
    h('div.bhero-info',
      h('p.eyebrow', ['Exvius Offline', e.kind].filter(Boolean).join(' · ')),
      h('h1.name.sm', e.name),
      h('div.chips.static', pill(`Always open · ${group}`, 'violet'), e.collab ? pill(e.collab, 'gold') : null),
      e.release ? h('p.dim', `First ran ${fmt.date(e.release, true)}`) : null,
      h('p.dim', 'In the offline app\'s Vortex. The original event has no page on the FFBE Wiki under this name, so this page is built from the offline app\'s own records.')));
  const itemCards = (e.items || []).map(([k, type, n]) => {
    const it = ii.byKey.get(k);
    return getCard({ tag: type, tone: MORE_TONE[type] || 'gold', href: `#/item/${k}`, title: it?.name || k,
      art: plateArt(it ? itemIcon(it, 48) : null, it?.name || k), pills: [n > 1 ? pill(`×${fmt.num(n)}`, 'gold') : null] });
  });
  const unitCards = (e.units || []).map(([u, type]) => {
    const r = ui.byId.get(u);
    return getCard({ tag: type, tone: MORE_TONE[type] || 'nv', href: `#/unit/${u}`, title: r?.name || u,
      art: plateArt(r?.icon ? img(r.icon, '', { w: 84, h: 57, cls: 'uic' }) : null, r?.name || u) });
  });
  const any = itemCards.length || unitCards.length;
  return h('div.page.entity', hero,
    section('rewards', 'Rewards', 'gold',
      why(any ? 'What the offline app records this event giving. Tap a card for its page.' : 'The offline app records no item or unit rewards for this event beyond its quests\' usual drops.'),
      getGroup(unitCards.length ? 'Items' : null, itemCards, 12, 'items'),
      getGroup('Units', unitCards, 6, 'units')),
    section('sources', 'Where this data comes from', 'steel',
      h('p.ab-t', `Exvius Offline ${m?.appVersion || ''} (event_archive.json and its reward tables). Banner from the offline app's own Vortex art.`),
      e.source ? h('p', h('a', { href: e.source, target: '_blank', rel: 'noopener' }, 'The original event page the offline app used')) : null));
}
