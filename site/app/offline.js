// offline.js: the "Exvius Offline" view (fan project by Elvlin). A header toggle switches the whole
// site between the official archive and what the offline app actually serves.
// Data: data/offline/* (built by tools/ffbe-offline.mjs from a pinned commit of Elvlin/exvius-offline).
import { G, load, rows, h, img, fmt, odds, store, cmp, endless, onInput, banner } from './core.js';
import { section, why, pill, quick, fold, jumpBar, sourcesBlock, notFound, oddsCalc, filterSheet, getCard, plateArt, getGroup, secPair } from './views.js';
import { itemIcon, itemIndex } from './items.js';
import { summonArt, summonBanner, unitIndex, eoUnits } from './units.js';
import { bannerImg, artFor, eventArt, shopIndex, eventIndex, shopCards, evenPanels } from './events.js';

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
const MORE_ORDER = ['Event', 'Free unit', 'Shop', 'Trust Coin shop', 'Clash of Wills', 'Fortuna', 'Login reward', 'Login streak', 'Exploration', 'Treasure chest'];
const MORE_TONE = { Event: 'red', 'Free unit': 'green', Shop: 'gold', 'Trust Coin shop': 'gold', 'Clash of Wills': 'red', Fortuna: 'nv', 'Login reward': 'cyan', 'Login streak': 'cyan', Exploration: 'green', 'Treasure chest': 'violet' };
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
  // no banner and no picture of the item itself: the shop currency's icon when the item list has it by name, else the
  // game picture for the kind of source (game.json sourceIcons: a chest, the exploration Chocobo, the rewards scroll…)
  const iconByName = new Map(Object.values(items?.rows || {}).filter(r => r[4]).map(r => [String(r[0]).toLowerCase(), r[4]]));
  const curPic = name => { const ic = name && iconByName.get(String(name).toLowerCase()); return ic ? img(ic, '', { w: 48, h: 48, cls: 'ic' }) : null; };
  const kindPic = type => { const ic = G.cfg.sourceIcons?.[type]; return ic ? img(ic, '', { w: 48, h: 48, cls: 'ic' }) : null; };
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
      art: evArt ? bannerImg(evArt, '') : plateArt(curPic(m?.[2]) || kindPic(type) || subjectIcon?.cloneNode(true) || null, where), // (a copy: one element can sit in one card only)
      title: where, meta: String(detail || '').replace(/ · limit -1$/, '') || null, // -1: no limit
      pills: [n > 1 ? pill(`×${fmt.num(n)}`, 'gold') : null] }));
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
  onInput(input, () => { st.q = input.value; save(); apply(); });
  apply();
  return h('div.page',
    h('h1.page-title', 'Summon banners · Exvius Offline'),
    why('What the offline app\'s Summon menu offers: pick a season like the dropdown at the top of Summon, then a tab. Every banner is always open. Rates are the offline app\'s own tables.'),
    h('div.fbar.fs-bar', input, fp.button, ...fp.menus), fp.bar, count, grid, sentinel);
}

/* what pulls on a banner really cost, for the odds panel (views.js oddsCalc) and the quick answers: every banner takes one
   currency (Lapis, a ticket or coin, Friend Points) or is free; a step-up's steps have their own prices and pulls */
let costPageP = null; // item name -> [its page, its picture]
const costPages = () => (costPageP ??= Promise.all([load('data/offline/eo-items.json'), load('data/items.json')]).then(([eo, items]) => {
  const m = new Map();
  for (const [k, r] of Object.entries(items?.rows || {})) if (!m.has(r[0])) m.set(r[0], [k, r[4]]);
  for (const [k, r] of Object.entries(eo?.rows || {})) if (!m.has(r[0])) m.set(r[0], [k, r[2]]);
  return m;
}));
const price = label => { // "400 × Raid Coin", "5,000 Lapis", "Free"
  const m = /^([\d,]+) (× )?(.+)$/.exec(label);
  return m ? { n: +m[1].replace(/,/g, ''), item: !!m[2], name: m[3] } : { n: 0, item: false, name: null };
};
async function costPlan(b) {
  const pages = await costPages(), steps = b.steps || [];
  // one round: the steps in order, or the summon itself (the 10+1 where there is a single pull too)
  const round = (steps.length ? steps : [b.costs[b.costs.length - 1]]).map(s => ({ ...price(s.label), draws: s.draws || 1 }));
  const rounds = (steps.length ? b.lapLimit : b.purchaseLimit) || Infinity, draws = round.reduce((a, s) => a + s.draws, 0), total = round.reduce((a, s) => a + s.n, 0);
  const pay = round.find(s => s.name) || null; // null: free
  const page = pay?.item ? pages.get(pay.name) : null;
  const pic = () => (page?.[1] ? img(page[1], '', { w: 18, h: 18, cls: 'ic cost-ic' }) : null);
  const spent = n => { // the purchases that cover n pulls
    const full = Math.min(Math.floor(n / draws), rounds); let uses = full * round.length, left = n - full * draws, sum = full * total;
    for (const s of round) { if (left <= 0) break; left -= s.draws; uses++; sum += s.n; }
    return { uses, sum };
  };
  const money = sum => (!sum ? ['Free'] : pay.item ? [h('b.num', fmt.num(sum)), ' × ', page ? h('a.costlink', { href: `#/item/${page[0]}` }, pic(), pay.name) : pay.name] : [h('b.num', fmt.num(sum)), ` ${pay.name}`]);
  const d1 = round[0].draws, multi = !steps.length && pay && !pay.item && d1 === 11, one = !steps.length;
  const wait = b.dailyLimit ? [b.dailyLimit, 'day'] : b.weeklyLimit ? [b.weeklyLimit, 'week'] : null;
  const many = (n, w) => `${fmt.num(n)} ${w}${n === 1 ? '' : 's'}`;
  const say = n => {
    const { uses, sum } = spent(n);
    if (steps.length) { const lap = Math.floor((uses - 1) / round.length), st = (uses - 1) % round.length + 1;
      return [lap ? `That is ${many(lap, 'round')} of the step-up and step${st > 2 ? `s 1 to ${st}` : st === 2 ? 's 1 and 2' : ' 1'} of the next: ` : `That is step${st > 2 ? `s 1 to ${st}` : st === 2 ? 's 1 and 2' : ' 1'}: `, ...money(sum), '.']; }
    if (wait) return [`${sum ? '' : 'Free, '}${many(uses, 'summon')}, which takes ${many(Math.ceil(uses / wait[0]), wait[1])}`, ...(sum ? [': ', ...money(sum)] : []), '.'];
    if (d1 === 1) return sum ? ['That costs ', ...money(sum), '.'] : ['Free.'];
    if (multi) return [`As 10+1 multis that is ${fmt.num(uses)} × ${fmt.num(round[0].n)} = `, ...money(sum), '.'];
    return [`That is ${many(uses, 'summon')} of ${d1} pulls: `, ...money(sum), '.'];
  };
  const max = rounds * draws, S = round.length * rounds;
  const plan = { max, jump: d1 > 1 ? (steps.length ? 11 : d1) : 10, once: S === 1,
    uses: steps.length ? 'Steps' : wait ? (wait[1] === 'day' ? 'Days' : 'Weeks') : d1 === 1 ? null : multi ? '10+1 multis' : 'Summons',
    head: !pay ? null : pay.item ? [pic(), pay.name.length <= 14 ? pay.name : 'Cost'] : pay.name,
    at(n) { const { uses, sum } = spent(n); return { n: fmt.num(wait ? Math.ceil(uses / wait[0]) : uses), cost: sum ? fmt.num(sum) : 'Free', say: say(n) }; },
    text(n) { const { sum } = spent(n); return !sum ? 'Free' : pay.item ? `${fmt.num(sum)} × ${pay.name}` : `${fmt.num(sum)} ${pay.name}`; } };
  // a summon that ends early: a row per step (or purchase, or round) instead of the pulls each chance needs
  plan.stagesFor = p => {
    if (!Number.isFinite(max) || p >= 1 || odds.pullsFor(p, .5) <= max) return plan;
    const rows = [];
    if (steps.length) { let k = 0; round.forEach((s, x) => { k += s.draws; rows.push([`Step ${x + 1}`, k]); }); for (let r = 2; r <= rounds; r++) rows.push([`Round ${r}`, r * draws]); }
    else for (let r = 1; r <= rounds; r++) rows.push([String(r), r * draws]);
    const keep = rows.length <= 9 ? rows : rows.filter((_, x) => x < round.length && steps.length || x === rows.length - 1 || (x - (steps.length ? round.length - 1 : 0)) % Math.ceil(rows.length / 6) === 0);
    return { ...plan, stages: keep, stageHead: steps.length ? 'After' : 'Summons' };
  };
  plan.note = ["The rates are the offline app's own.",
    steps.length && rounds < Infinity ? `The step-up can be done ${rounds === 1 ? 'once' : rounds === 2 ? 'twice' : `${rounds} times`}: ${fmt.num(max)} pulls in all.` : null,
    one && rounds < Infinity ? `This summon can be done ${rounds === 1 ? 'once' : rounds === 2 ? 'twice' : `${rounds} times`}: ${many(max, 'pull')} in all.` : null,
    wait ? `It can be done ${wait[0] === 1 ? 'once' : `${wait[0]} times`} a ${wait[1]}.` : null].filter(Boolean).join(' ');
  return plan;
}
export async function bannerView(id) {
  const [b, m, artMap, costPage] = await Promise.all([load(`data/offline/banners/${id}.json`), meta(), summonArt(), costPages()]);
  if (!b) return notFound('banner');
  // what a pull costs, linked to that item's page with its picture ("400 × Glasya Labolas Raid Coin")
  const costChip = c => { const mm = String(c.label).match(/^([\d,]+)\s*×\s*(.+)$/); const pg = mm && costPage.get(mm[2]); const text = `${c.label}${c.draws > 1 ? ` · ${c.draws} draws` : ''}`;
    return pg ? h('a.pill.costpill', { 'data-tone': 'gold', href: `#/item/${pg[0]}` }, pg[1] ? img(pg[1], '', { w: 18, h: 18, cls: 'ic' }) : null, text) : pill(text, 'gold'); };
  if (!b.art && artMap[`eo-${id}`]) b.art = artMap[`eo-${id}`].art;
  const units = b.pool.filter(r => r.t === 'u');
  const byRar = {};
  const rarRank = k => (k === 'NV' ? 100 : k === 'Material units' ? -1 : k === 'Items' ? -2 : parseInt(k) || 0); // NV first, then 7★ down
  // material units in a box pool (Trust Moogles, Metal Minituars) come without a rarity
  for (const r of b.pool) { const k = r.t !== 'u' ? 'Items' : r.rarity == null ? 'Material units' : r.rarity === 7 ? 'NV' : `${r.rarity}★`; byRar[k] = (byRar[k] || 0) + r.chance; }
  const st = { q: '' };
  const list = h('ul.xlist.pool');
  const count = h('p.status-line', { role: 'status' });
  const draw = () => {
    const q = st.q.trim().toLowerCase();
    const shown = b.pool.filter(r => !q || r.name.toLowerCase().includes(q));
    count.textContent = `${fmt.num(shown.length)} of ${fmt.num(b.pool.length)} in the pool`;
    list.replaceChildren(...shown.slice(0, 300).map(r => h('li.xrow',
      r.t === 'u'
        ? (r.uid ? h('a.ilink', { href: `#/unit/${r.uid}` }, r.icon ? img(r.icon, '', { w: 42, h: 28, cls: 'uic' }) : h('span.ph-ic', { 'data-tone': 'nv', 'aria-hidden': 'true' }), h('span', r.name)) : h('span.ilink.dead', r.icon ? img(r.icon, '', { w: 42, h: 28, cls: 'uic' }) : null, h('span', r.name)))
        : (r.key ? h('a.ilink', { href: `#/item/${r.key}` }, itemIcon(r, 28), h('span', r.name)) : h('span.ilink.dead', r.icon ? img(r.icon, '', { w: 28, h: 28, cls: 'ic' }) : null, h('span', r.name))), // a key item with no page still shows its picture
      h('span.xprice', r.count > 1 ? `×${fmt.num(r.count)} · ` : '', r.rarity ? h('span.rar', r.rarity === 7 ? 'NV' : `${r.rarity}★`) : null, ' ', h('b.num', pct(r.chance))))));
    if (shown.length > 300) list.append(h('li.fine', `Showing 300 of ${fmt.num(shown.length)}. Search to find a specific unit.`));
  };
  const input = h('input.search-in.local', { type: 'search', placeholder: 'Find a unit in this pool', 'aria-label': 'Filter the pool' });
  onInput(input, () => { st.q = input.value; draw(); }, 100);
  draw();
  const top = units[0], plan = top ? (await costPlan(b)).stagesFor(top.chance) : null;
  return h('div.page.entity.even',
    h('header.bhero.ev',
      b.art ? banner(b.art, `${b.name} art`, { eager: true }) : h('div.unitstage', units.slice(0, 4).map(u => (u.icon ? img(u.icon, '', { w: 84, h: 57, cls: 'uic' }) : null))),
      h('div.bhero-info',
        h('p.eyebrow', `Exvius Offline · ${b.tab} · ${b.groups.map(g => groupLabel(m, g)).join(', ')}`),
        h('h1.name.sm', b.name),
        h('div.chips.static', b.steps.length ? pill(`Step-up, ${b.steps.length} steps`, 'gold') : b.costs.map(costChip), b.steps.length && b.lapLimit ? pill(b.lapLimit === 1 ? 'one round' : `${b.lapLimit} rounds`, 'steel') : null,
          b.dailyLimit ? pill(`${b.dailyLimit} per day`, 'steel') : null, b.weeklyLimit ? pill(`${b.weeklyLimit} per week`, 'steel') : null, b.purchaseLimit ? pill(`limit ${b.purchaseLimit}`, 'steel') : null),
        b.release ? h('p.dim', `${b.release > '2025-10-31' ? 'Added to the offline app' : 'Original release'} ${fmt.date(b.release)}. Always open in the offline app.`) : h('p.dim', 'Always open in the offline app.'),
        b.rateNotice ? h('p.basis', b.rateNotice) : null)),
    h('div.answers.compact', { role: 'list' },
      quick('Pool size', h('b.big', fmt.num(b.pool.length)), b.mixed ? 'units and items' : 'units'),
      ...Object.entries(byRar).sort((a, c) => rarRank(c[0]) - rarRank(a[0])).slice(0, 4).map(([k, v]) => quick(`${k} total`, h('b.big', pct(v)), 'per draw'))),
    b.steps.length ? section('steps', 'Step-up', 'nv', h('ol.steps', b.steps.map(s => h('li.step', h('div.step-to', h('span', `Step ${s.step}`)),
      h('div.mats', pill(s.label, 'gold'), pill(`${s.draws} draws`, 'steel'), s.guarantee ? pill(`Guaranteed ${s.guarantee}`, 'nv') : null))))) : null,
    top ? section('odds', `Odds for ${top.name}`, 'gold', why('The most likely unit on this banner. Open any unit for its own best banner.'), oddsCalc(top.chance, top.name, { plan })) : null,
    section('pool', 'Drop rates', 'cyan',
      why('Exactly what the offline app\'s Drop Rates screen shows: each reward\'s chance per draw. Guaranteed slots and step bonuses are listed above.'),
      h('div.fbar.in', input), count, list),
    b.notes ? section('notes', 'Notes from the project', 'steel', h('p.ab-t', b.notes.replace(/\*\*/g, '').replace(/`/g, '').slice(0, 900))) : null,
    sourcesBlock([{ label: `Exvius Offline ${m.appVersion} (commit ${m.commit.slice(0, 7)}), summon/full/${b.id}.json`, url: `${m.repo}/blob/${m.commit}/source/server/summon/full/${b.id}.json` }],
      'From the fan project Exvius Offline by Elvlin. Its rates are the offline app\'s own and can differ from the original game.'));
}

/* ---------- unit page: how to get it in the offline app (its banners, then the other ways), all as cards ---------- */
// ways: [[type, where, detail]] for a unit the offline app's own lists don't cover (its own event units)
export async function unitSection(uid, name, ways) {
  const [map, list, artMap, us, ui] = await Promise.all([load('data/offline/unit-banners.json'), bannerIndex(), summonArt(), load('data/offline/unit-sources.json'), unitIndex()]);
  const mine = map?.[uid] || [];
  const other = ways || us?.[uid] || [];
  const icon = ui.byId.get(uid)?.icon;
  const otherCards = other.length ? await moreCards(other, icon ? img(icon, '', { w: 84, h: 57, cls: 'uic' }) : null) : [];
  const story = (await offlineReach()).story.has(uid);
  const bRow = id => list.find(b => b.id === id);
  if (!mine.length) return h('div', section('eo-get', 'How to get', 'violet',
    why(other.length ? `${name} is not in any summon pool the offline app serves; it is given out these ways.` : story ? `${name} comes from the story or an event. The offline app keeps every quest, and every event stays open in its Vortex.` : `No source in the offline app is recorded for ${name}: it is not in any summon pool, free claim, shop or reward list.`),
    getGroup(null, otherCards, 6, 'ways')));
  const best = mine[0], bestFile = await load(`data/offline/banners/${best[0]}.json`);
  return h('div',
    section('eo-get', 'How to get', 'violet',
      why(`Every banner in the offline app whose pool includes ${name}, best chance first (all always open in its Summon menu)${otherCards.length ? ', then the other ways it is given out' : ''}. Tap a card for its page.`),
      getGroup(otherCards.length ? 'Summons' : null, mine.map(([bid, p]) => summonCard(bRow(bid), bid, p, artMap)), 4, 'banners'),
      getGroup('Other ways', otherCards, 6, 'ways')),
    section('eo-odds', 'Odds', 'gold', why(`On its best banner in the offline app (${bRow(best[0])?.name || best[0]}).`), oddsCalc(best[1], name, bestFile ? { plan: (await costPlan(bestFile)).stagesFor(best[1]) } : {})));
}

/* ---------- item page: the offline app's own sources, as groups for the item's "How to get" section ---------- */
export async function itemGroups(key, name, me) {
  const [src, m, list, artMap] = await Promise.all([load('data/offline/item-sources.json'), meta(), bannerIndex(), summonArt()]);
  const s = src?.[key] || {};
  const icon = me?.icon ? itemIcon(me, 48) : null;
  const lapis = G.cfg.currency?.premium?.icon;
  // its own shops: a title in English (some offline shop labels are Japanese), the currency they take, no fake limits
  const CJK = /[぀-ヿ㐀-鿿]/;
  // each links to the offline app's own shop page (#/shop/eo-<slug>), not the currency's item page
  const shopSlug = n => String(n).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const shopCardsOut = await shopCards((s.shops || []).map(x => ({ shop: x.currency, shopName: x.shop, currencyName: x.currencyName, currencyIcon: x.currencyIcon, currencyPage: x.currencyPage,
    title: x.shop && !CJK.test(x.shop) ? x.shop : null, price: x.price, amount: x.count, limit: x.limit, resetMonths: x.resetMonths,
    href: x.shop ? `#/shop/eo-${shopSlug(x.shop)}` : null, plateLabel: x.currencyName && !CJK.test(x.currencyName) ? x.currencyName : null })));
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
    count.textContent = `${fmt.num(shown.length)} events${st.group ? ' in ' + (GROUP_LABEL[st.group] || st.group) : ''} · all always available`;
    if (!shown.length) grid.append(h('div.empty', h('p', 'No event matches these filters.')));
  };
  const more = () => {
    const next = shown.slice(drawn, drawn + 24);
    drawn += next.length;
    grid.append(...next.map(e => {
      const o = e.key ? ev.get(e.key) : null;
      // an event without a wiki page opens its offline page (Vortex banner and rewards)
      return h('a.ecard', { href: e.key ? `#/event/${e.key}` : `#/event/eo-${e.area}` },
        bannerImg(e.key ? artFor(e.key, o?.banner) : e.art || null, '', false, e.name, GROUP_LABEL[e.group] || e.group),
        h('span.ecard-b', h('span.ecard-t', e.name),
          h('span.ecard-m', [GROUP_LABEL[e.group] || e.group, e.release ? `first ran ${fmt.date(e.release, true)}` : null].filter(Boolean).join(' · ')),
          h('span.ecard-p', openPill(e), o?.items ? pill(`${o.items} items`, 'gold') : e.items ? pill(`${e.items.length} items`, 'gold') : null)));
    }));
  };
  const recheck = endless(sentinel, () => drawn < shown.length && (more(), true));
  const fp = filterSheet([
    { key: 'group', label: 'Vortex filter', opts: () => d.groups.map(g => [g, GROUP_LABEL[g] || g]) },
  ], st, () => { save(); apply(); }, () => shown.length, { noun: 'events' });
  const input = h('input.search-in.local', { type: 'search', placeholder: 'Filter events by name', 'aria-label': 'Filter events' });
  input.value = st.q;
  onInput(input, () => { st.q = input.value; save(); apply(); });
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
  return e ? pill(`Exvius Offline: always open · ${GROUP_LABEL[e.group] || e.group}`, 'violet') : pill('Not in the Exvius Offline Vortex', 'steel');
}

// "Always open", or for a time-limited event (archive "ends") its last day, then "Ended" once that day has passed
const openPill = (e, group) => {
  const tail = group ? ` · ${group}` : '';
  if (!e.ends) return pill(`Always open${tail}`, 'violet');
  const over = new Date(`${e.ends}T23:59:59`) < new Date();
  return pill(`${over ? 'Ended' : 'Open until'} ${fmt.date(e.ends)}${tail}`, over ? 'steel' : 'gold');
};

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
export async function unitQuick(uid, ways) {
  const [map, list, us, artMap] = await Promise.all([load('data/offline/unit-banners.json'), bannerIndex(), load('data/offline/unit-sources.json'), summonArt()]);
  const mine = map?.[uid] || [], other = ways || us?.[uid] || [];
  const best = mine[0], b = best && list.find(x => x.id === best[0]);
  // what 11 pulls (or all the banner allows) cost on it
  const bf = b && await load(`data/offline/banners/${best[0]}.json`), plan = bf ? await costPlan(bf) : null, pulls = Math.min(11, plan?.max || 11);
  // the first box shows the picture of what it names (owner, 2026-12-11): the banner's, or for a unit in no pool the
  // event that gives it
  const pic = (label, href, name, extra, art) => h('div.qa.qa-pic', { class: art ? null : 'nopic' },
    art ? h(href ? 'a.qa-art' : 'span.qa-art', href ? { href, 'aria-hidden': 'true', tabindex: '-1' } : {}, art) : null,
    h('div.qa-b', h('span.qa-l', label), h('span.qa-v', href ? h('a', { href }, name) : name), extra ? h('span.qa-x', extra) : null));
  if (b) return h('div.answers', { role: 'list' },
    pic('Best offline banner', `#/banner/eo-${best[0]}`, b.name, `${b.tab} · always open`, summonBanner(b.art || artMap[`eo-${b.id}`]?.art, b.icons.split('|'))),
    quick('Chance per draw', h('b.big', pct(best[1])), 'on that banner'),
    quick(pulls === 1 ? 'Its one draw' : `Per ${pulls} draws`, h('b.big', `≈${fmt.pct(odds.atLeastOne(best[1], pulls))}`), plan ? plan.text(pulls) : b.cost || null),
    quick('Offline banners', h('b.big', String(mine.length)), 'that include it'));
  const card = other.length ? (await moreCards(other))[0] : null, t = card?.querySelector('.get-t'), art = card?.querySelector('.get-art')?.firstElementChild;
  return h('div.answers', { role: 'list' },
    card ? pic('How to get it', t.getAttribute('href'), t.textContent, card.querySelector('.mtag').textContent, art && !art.matches('.curplate') ? art : null) : quick('How to get it', 'Not in any offline pool', 'no Offline source recorded'),
    quick('Ways to get it', h('b.big', String(other.length)), [...new Set(other.map(o => o[0]))].join(' · ') || 'none recorded'),
    quick('Offline banners', h('b.big', '0'), 'that include it'));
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
      h('div.chips.static', openPill(e, group), e.collab ? pill(e.collab, 'gold') : null),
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
  const detail = e.detail ? eoSections(await eoDetail(e.area)) : [];
  const panels = evenPanels([detail,
    detail.length && !any ? null : section('rewards', 'Rewards', 'gold',
      why(any ? 'What the offline app records this event giving. Tap a card for its page.' : 'The offline app records no item or unit rewards for this event beyond its quests\' usual drops.'),
      getGroup(unitCards.length ? 'Items' : null, itemCards, 12, 'items'),
      getGroup('Units', unitCards, 6, 'units')),
    section('sources', 'Where this data comes from', 'steel',
      h('p.ab-t', `Exvius Offline ${m?.appVersion || ''} (event_archive.json and its reward tables). Banner from the offline app's own Vortex art.`),
      e.source ? h('p.hero-acts', h('a.btn.sm.extbtn', { href: e.source, target: '_blank', rel: 'noopener' }, 'Event page the offline app used', h('span.ext', { 'aria-hidden': 'true' }, '↗'))) : null)]);
  return h('div.page.entity.even', hero,
    detail.length ? jumpBar(panels.order([...detail.map(s => [s.id, { 'eo-raid': 'Raid', 'eo-battles': 'Battles', 'eo-score': 'Score rewards' }[s.id]]), any ? ['rewards', 'Rewards'] : null, ['sources', 'Sources']].filter(Boolean))) : null,
    panels.rows);
}

/* ---------- Exvius Offline event detail: battles, raid rules and score rewards (tools/eo-detail.mjs) ---------- */
// a reward as a link to its page, with its picture: item, recipe (its crafted item), unit, offline-only unit, vision card
// the offline archive's event groups, as the filter and cards name them
const GROUP_LABEL = { standard: 'Permanent', permanent: 'Permanent', season1: 'Season 1', season2: 'Season 2', season3: 'Season 3', season4: 'Season 4', collaborations: 'Collab', other: 'Other events' };
// where a reward or shop offer links: its item, unit (or offline-only unit) or vision card page
const eoHref = x => (x.k === 'i' || x.k === 'r' || (x.k === 'x' && x.id) ? `#/item/${x.id}` : x.k === 'u' ? `#/unit/${x.id}` : x.k === 'eu' ? `#/unit/eo-${x.id}` : x.k === 'v' ? `#/vc/${x.id}` : null);
function eoReward(x) {
  const pic = x.k === 'l' ? img(G.cfg.currency.premium.icon, '', { w: 24, h: 24 }) : x.icon
    ? img(x.icon, '', x.k === 'u' ? { w: 42, h: 28 } : x.k === 'v' ? { w: 21, h: 28, cls: 'ic' } : { w: 24, h: 24, cls: 'ic' }) : null;
  const text = h('span', x.name, x.n > 1 ? h('b.num', ` ×${fmt.num(x.n)}`) : '', x.pct != null ? h('span.dim', ` ${x.pct}%`) : '');
  const href = eoHref(x); // x with an id: an offline-only item's page (eo-…)
  return href ? h('a.ilink.rw', { href }, pic, text) : h('span.ilink.rw', pic, text);
}
const eoDetail = area => load(`data/offline/events/${area}.json`);

/* ---------- an Exvius Offline permanent shop (Obnixus Drop Exchange, EX Coin Shop …): #/shop/eo-<slug> ----------
   built by tools/eo-detail.mjs from the offline app's permanent_shops; laid out like the event exchange shelf */
const EO_KIND = { u: 'Units', eu: 'Units', v: 'Vision cards', r: 'Recipes', i: 'Items', x: 'Items', l: 'Items', g: 'Items' };
export async function eoShopView(slug) {
  const [d, m, idx] = await Promise.all([load(`data/offline/shops/${slug}.json`), meta(), itemIndex()]);
  if (!d) return notFound('shop');
  const cur = d.currency, curRow = cur?.id ? idx.byKey.get(cur.id) : null;
  const curIcon = n => (curRow ? itemIcon(curRow, n) : cur?.icon ? img(cur.icon, '', { w: n, h: n, cls: 'ic' }) : null);
  const kindOf = x => (x.k === 'i' && /^e/.test(x.id || '') ? 'Equipment' : x.k === 'i' && /^m/.test(x.id || '') ? 'Materia' : EO_KIND[x.k] || 'Items');
  const order = ['Units', 'Vision cards', 'Equipment', 'Materia', 'Recipes', 'Items'];
  const cats = order.map(k => [k, d.products.filter(x => kindOf(x) === k)]).filter(([, l]) => l.length);
  const href = eoHref;
  const pic = x => (x.k === 'l' ? img(G.cfg.currency.premium.icon, '', { w: 48, h: 48, cls: 'ic' }) : x.k === 'i' || x.k === 'r' ? itemIcon(idx.byKey.get(x.id) || { icon: x.icon }, 48)
    : x.icon ? img(x.icon, '', x.k === 'u' ? { w: 72, h: 48, cls: 'uic' } : x.k === 'v' ? { w: 36, h: 48, cls: 'ic vcic' } : { w: 48, h: 48, cls: 'ic' }) : null);
  const tile = x => h(href(x) ? 'a.xtile' : 'span.xtile', href(x) ? { href: href(x) } : {},
    h('span.xtile-ic', pic(x), x.n > 1 ? h('b.xtile-q', `×${fmt.num(x.n)}`) : null),
    h('span.xtile-n', x.name),
    h('span.xtile-m', [kindOf(x).replace(/s$/, ''), x.limit ? `Limit ${fmt.num(x.limit)}` : null].filter(Boolean).join(' · ')),
    h('span.xtile-p', curIcon(18), h('b.num', fmt.num(x.price))));
  let at = 0;
  const grid = h('div.xshelf');
  const tabs = h('div.box-tabs.xtabs', { role: 'tablist', 'aria-label': 'Shop categories' });
  const draw = () => {
    tabs.replaceChildren(...cats.map(([k, l], i) => h('button.box-tab', { type: 'button', role: 'tab', 'aria-selected': String(i === at), onclick() { at = i; draw(); } }, h('b', k), h('span', fmt.num(l.length)))));
    grid.replaceChildren(...fold((cats[at]?.[1] || []).map(tile), 12, 'items'));
  };
  draw();
  const cheapest = [...d.products].sort((a, b) => a.price - b.price)[0];
  const strip = cur ? h('div.xcur', curIcon(40),
    h('div.xcur-t',
      h('p.xcur-l', 'Shop currency'),
      cur.id ? h('a.xcur-n', { href: `#/item/${cur.id}` }, cur.name) : h('b.xcur-n', cur.name),
      h('p.xcur-d', `A permanent shop in the Exvius Offline app. Each price is per purchase${cur.name ? ` in ${cur.name}` : ''}, and Limit is how many times you can buy it${d.resetMonths ? ` (the limits reset every ${d.resetMonths} months)` : ''}.`))) : null;
  return h('div.page.entity',
    h('header.bhero.ev', h('div.shop-ic', curIcon(96)),
      h('div.bhero-info',
        h('p.eyebrow', 'Exchange shop · Exvius Offline'),
        h('h1.name.sm', d.name),
        cur?.id ? h('p', h('a.ilink', { href: `#/item/${cur.id}` }, curIcon(28), h('span', `How to earn ${cur.name}`))) : null)),
    h('div.answers.compact', { role: 'list' },
      quick('Offers', h('b.big', fmt.num(d.products.length)), cats.map(([k]) => k).join(', ')),
      cheapest ? quick('Cheapest', h('b.big', fmt.num(cheapest.price)), cheapest.name) : null),
    section('stock', 'Stock and prices', 'gold', strip, cats.length > 1 ? tabs : null, grid),
    sourcesBlock([{ label: `Exvius Offline ${m?.appVersion || ''} by Elvlin: permanent shops`, url: m?.repo || 'https://github.com/Elvlin/exvius-offline' }],
      'Shop stock and prices come from the offline app\'s own shop table (permanent_shops). They can differ from the original game.'));
}
/* ---------- an item only Exvius Offline has: #/item/eo-<i|k|e|m><id> (tools/eo-items.mjs) ----------
   Its picture and description, every place the offline app gives it (event battles and score rewards, shops, summon
   pools) and what it pays for (shops paid in it, summons that cost it), on the shared How to get cards. */
export async function eoItemView(key) {
  const [d, m, list, artMap, evs] = await Promise.all([load(`data/offline/items/eo-${key}.json`), meta(), bannerIndex(), summonArt(), eventIndex()]);
  if (!d) return notFound('item');
  const pic = (n, icon = d.icon) => (icon ? img(icon, '', { w: n, h: n, cls: 'ic' }) : h('span.ph-ic', { 'data-tone': 'steel', style: { width: `${n}px`, height: `${n}px` }, 'aria-hidden': 'true' }));
  const lapis = G.cfg.currency?.premium?.icon;
  const curPic = (c, n) => (c?.icon === 'lapis' ? (lapis ? img(lapis, '', { w: n, h: n, cls: 'ic' }) : null) : c?.icon ? img(c.icon, '', { w: n, h: n, cls: 'ic' }) : null);
  const evById = new Map(evs.map(e => [e.id, e]));
  const bannerOf = id => list.find(x => x.id === String(id));
  // events: one card each, its rewards of this item listed under it (the Farplane raid gives the coin at 48 marks)
  const byArea = new Map();
  for (const g of d.get.events) { if (!byArea.has(g.area)) byArea.set(g.area, { ...g, lines: [] }); byArea.get(g.area).lines.push(g); }
  const eventCards = [...byArea.values()].map(e => {
    const ev = e.eventKey ? evById.get(e.eventKey) : null;
    const art = e.art || (ev && artFor(ev.id, ev.banner));
    const total = e.lines.reduce((a, x) => a + x.n, 0);
    return getCard({ tag: 'Event', tone: 'red', href: e.eventKey ? `#/event/${e.eventKey}` : `#/event/eo-${e.area}`,
      art: art ? bannerImg(art, '') : plateArt(pic(48), e.event), title: e.event,
      meta: e.lines.length > 1 ? `${e.lines.length} rewards` : e.lines[0].how,
      pills: [pill(`×${fmt.num(total)} in all`, 'gold')],
      extra: e.lines.length > 1 ? h('ul.eo-how', fold(e.lines.map(x => h('li', x.how, x.n > 1 ? h('b.num', ` ×${fmt.num(x.n)}`) : null)), 4, 'rewards')) : null });
  });
  const shopCardsGet = d.get.shops.map(s => getCard({ tag: 'Shop', tone: 'gold', href: `#/shop/eo-${s.slug}`,
    art: plateArt(curPic(s.currency, 48), s.currency?.name || s.shop), title: s.shop,
    pills: [h('span.pill.costpill', { 'data-tone': 'gold' }, curPic(s.currency, 18), h('b', fmt.num(s.price)), ` ${s.currency?.name || ''}`),
      s.n > 1 ? pill(`gives ×${fmt.num(s.n)}`, 'steel') : null, s.limit ? pill(`limit ${fmt.num(s.limit)}`, 'steel') : null],
    side: s.currency?.page ? h('a.btn.ghost.xs.get-earn', { href: `#/item/${s.currency.page}`, title: `How to earn ${s.currency.name}` }, curPic(s.currency, 18), h('span', 'How to earn')) : null }));
  const summonGet = d.get.banners.map(b => summonCard(bannerOf(b.id), b.id, b.chance, artMap, b.n));
  // what it pays for
  const useShops = d.use.shops.map(s => getCard({ tag: 'Shop', tone: 'gold', href: `#/shop/eo-${s.slug}`, art: plateArt(pic(48), d.name), title: s.shop,
    meta: `A shop paid in ${d.name}: ${fmt.num(s.offers)} offers` }));
  const useBanners = d.use.banners.map(b => { const row = bannerOf(b.id);
    return getCard({ tag: 'Summon', tone: 'violet', href: `#/banner/eo-${b.id}`, title: b.name,
      art: row ? summonBanner(row.art || artMap[`eo-${b.id}`]?.art, row.icons.split('|')) : b.art ? bannerImg(b.art, '') : null,
      pills: [h('span.pill.costpill', { 'data-tone': 'gold' }, pic(18), h('b', fmt.num(b.n)), ` per ${b.draws > 1 ? `${b.draws} draws` : 'summon'}`)] }); });
  // units only the offline app has that give it as their trust (TMR) or super trust (STMR) reward: one card per unit
  const unitRows = (d.get.units || []).filter((x, i, a) => a.findIndex(y => y.unit === x.unit && y.how === x.how) === i);
  const eoList = unitRows.length ? await eoUnits() : [];
  const uIcon = uid => eoList.find(r => r.formIds.split('|').includes(String(uid)))?.icon || null;
  const unitGet = unitRows.map(x => getCard({ tag: x.how, tone: 'green', href: `#/unit/eo-${x.uid}`,
    art: plateArt(uIcon(x.uid) ? img(uIcon(x.uid), '', { w: 42, h: 28, cls: 'uic' }) : null, x.unit), title: x.unit,
    meta: x.how === 'Trust reward' ? 'Given when this unit reaches 100% trust (TMR)' : 'This unit\'s super trust reward (STMR)' }));
  const gets = [getGroup('Events', eventCards, 6, 'events'), getGroup('Shops', shopCardsGet, 6, 'shops'), getGroup('Summons', summonGet, 4, 'banners'), getGroup('Units', unitGet, 6, 'units')].filter(Boolean);
  const uses = [getGroup('Summons it pays for', useBanners, 6, 'banners'), getGroup('Shops paid in it', useShops, 6, 'shops')].filter(Boolean);
  const nGet = d.get.events.length + d.get.shops.length + d.get.banners.length + unitRows.length;
  return h('div.page.entity.item-page',
    h('header.hero.item', { 'data-tone': 'steel' },
      h('div.hero-stage.item', h('div.hero-glow', { 'aria-hidden': 'true' }), d.icon ? img(d.icon, d.name, { cls: 'item-ic', w: 69, h: 69, eager: true }) : pic(96)),
      h('div.hero-info',
        h('p.eyebrow', `${(d.kind || 'item').replace(/^./, c => c.toUpperCase())}${d.offlineOnly ? ' · Exvius Offline only' : ''}`),
        h('h1.name', d.name),
        d.offlineOnly ? h('div.chips.static', pill('Only in Exvius Offline', 'violet', { title: 'An item the offline app added; the original game data has no record of it' })) : null,
        d.descLong || d.desc ? h('blockquote.desc', d.descLong || d.desc) : null)),
    h('div.answers.compact', { role: 'list' },
      quick('Ways to get', h('b.big', fmt.num(nGet)), [byArea.size ? `${byArea.size} event${byArea.size > 1 ? 's' : ''}` : null, d.get.shops.length ? `${d.get.shops.length} shop${d.get.shops.length > 1 ? 's' : ''}` : null, unitRows.length ? `${unitRows.length} unit${unitRows.length > 1 ? 's' : ''}` : null, d.get.banners.length ? `${d.get.banners.length} summon${d.get.banners.length > 1 ? 's' : ''}` : null].filter(Boolean).join(' · ') || 'none recorded'),
      uses.length ? quick('Used for', h('b.big', fmt.num(d.use.shops.length + d.use.banners.length)), [d.use.banners.length ? `${d.use.banners.length} summon${d.use.banners.length > 1 ? 's' : ''}` : null, d.use.shops.length ? `${d.use.shops.length} shop${d.use.shops.length > 1 ? 's' : ''}` : null].filter(Boolean).join(' · ')) : null),
    jumpBar([['get', 'How to get'], uses.length ? ['usage', 'Use'] : null, ['sources', 'Sources']].filter(Boolean)),
    // How to get and What it is for share a row when both nearly fit at their natural widths (views.js secPair)
    secPair(section('get', 'How to get', 'nv', why(d.get.events.some(e => e.original) ? `Where ${d.name} was given: the original game's event battles (from the FFBE Wiki) and the Exvius Offline app.` : `Everywhere the Exvius Offline app gives ${d.name}.`), gets.length ? gets : h('p.ab-t', `No source of ${d.name} is recorded in the offline app's files.`)),
      uses.length ? section('usage', 'What it is for', 'cyan', why(`What ${d.name} pays for in the offline app. Tap one for its page.`), uses) : null),
    sourcesBlock([{ label: `Exvius Offline ${m?.appVersion || ''} by Elvlin`, url: m?.repo || 'https://github.com/Elvlin/exvius-offline' }],
      'Name, description and every source from the offline app\'s own tables (item text, event, shop and summon records). The picture is the game\'s icon for it, or for its kind where the offline app drew a new one.'));
}
// raid HP runs to the hundreds of billions: 15B, 180B, 6.5M
const bigNum = n => (n >= 1e9 ? `${+(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : fmt.num(n));
// the sections of an event's detail. On an official event page (onWiki) they sit next to the wiki's battles from the
// original game, so their titles say which is which (owner, 2026-12-10: "Offline battles" and "Battles" were confusing)
function eoSections(d, { onWiki = false, ids = 'eo' } = {}) {
  if (!d) return []; // the detail file failed to load: the page shows the rest instead of stopping (found 2026-12-11)
  const T = t => (onWiki ? `${t} in the Exvius Offline app` : t);
  const raid = d.raid, names = Object.fromEntries(d.battles.map(b => [b.id, b.name || 'the battle before']));
  const battle = b => h('article.evbattle',
    h('header.evb-h', h('h3.evb-n', b.name || d.name),
      h('span.evb-tags', b.diff ? pill(`Difficulty ${fmt.num(b.diff)}`, 'gold') : null, raid?.points?.[b.id] ? pill(`${fmt.num(raid.points[b.id])} points`, 'cyan') : null)),
    h('p.small', [b.energy ? `${b.energy} energy` : null, b.waves ? `${b.waves} battle${b.waves > 1 ? 's' : ''}` : null, b.gil ? `${fmt.num(b.gil)} gil` : null, b.exp ? `${fmt.num(b.exp)} unit EXP` : null].filter(Boolean).join(' · ') || null),
    raid?.after?.[b.id] ? h('p.small.dim', `Opens after you clear ${names[raid.after[b.id]] || 'the battle before'}.`) : null,
    b.bosses.length ? h('p.small', h('span.dim', b.bosses.some(x => x.boss) ? 'Boss: ' : 'Enemies: '),
      b.bosses.map((x, i) => [i ? ', ' : '', h('b', x.name), x.level > 1 ? ` Lv ${x.level}` : '', x.hp ? h('span.dim', ` · ${bigNum(x.hp)} HP`) : ''])) : null,
    (() => {
      const rows = [
        raid?.eligible?.[b.id]?.length ? h('li.evm-note', h('span.evm-t', 'Party needed (one of)'), h('span.evm-r', raid.eligible[b.id].map(eoReward))) : null,
        ...b.challenges.map(([t, r]) => h('li', h('span.evm-t', t), h('span.evm-r', r.length ? r.map(eoReward) : h('span.dim', 'no reward listed')))),
        raid?.drops?.[b.id]?.length ? h('li.evm-note', h('span.evm-t', 'Clear drops'), h('span.evm-r', raid.drops[b.id].map(eoReward))) : null].filter(Boolean);
      return rows.length ? h('ol.evmiss', rows) : null;
    })());
  const out = [];
  if (raid) out.push(section(`${ids}-raid`, T('Raid rules'), 'violet',
    why('How the offline app scores this raid. Each battle you clear adds its points; the score milestones below pay out as your total grows.'),
    h('ul.eo-rules',
      raid.ends ? h('li', `Open until ${fmt.date(raid.ends)}.`) : h('li', 'Always open in the Vortex.'),
      Object.keys(raid.points).length ? h('li', 'Points per clear: ', Object.entries(raid.points).map(([m, p], i) => [i ? ', ' : '', h('b', names[m] || m), ` ${fmt.num(p)}`]), raid.levelBonus ? ` (+${raid.levelBonus}% for each level of the battle).` : '.') : null,
      raid.coin?.name ? h('li', 'Raid coin: ', eoReward({ ...raid.coin, n: 1 }), raid.coin.perCoin ? ` (1 coin for every ${fmt.num(raid.coin.perCoin)} points)` : '') : null)));
  if (d.battles.length) out.push(section(`${ids}-battles`, T('Battles'), 'gold',
    why(onWiki ? 'How the Exvius Offline app runs this event today, from its own files: each battle, its bosses and the rewards for its challenges. Its rewards can differ from the original game\'s, which are under "Battles in the original game".'
      : 'From the offline app\'s own mission and challenge tables: each battle, its bosses and the rewards for its challenges.'),
    fold(d.battles.map(battle), 6, 'battles')));
  if (raid?.milestones?.length) out.push(section(`${ids}-score`, T('Score rewards'), 'cyan',
    why('Given once, when your total raid score reaches each mark (some need a later battle cleared first).'),
    h('ol.evmiss.eo-score', raid.milestones.map(m => h('li', h('span.evm-t', h('b', `${fmt.num(m.points)} points`), m.after && names[m.after] ? h('span.dim', ` · after ${names[m.after]}`) : null),
      h('span.evm-r', m.rewards.length ? m.rewards.map(eoReward) : h('span.dim', m.label || 'no reward listed')))))));
  return out;
}
// an official event page, on the Exvius Offline side: what the offline app records for the same event
export async function eventSections(key) {
  const list = await load('data/offline/events.json');
  const e = list?.events.find(x => x.key === key && x.detail);
  if (!e) return { secs: [], nav: [] };
  const d = await eoDetail(e.area);
  if (!d) return { secs: [], nav: [] };
  const secs = eoSections(d, { onWiki: true, ids: 'eo' });
  const label = { 'eo-raid': 'Raid rules', 'eo-battles': 'In Exvius Offline', 'eo-score': 'Score rewards' };
  return { secs, nav: secs.map(s => [s.id, label[s.id] || 'Exvius Offline']) };
}

// the Units list on the Exvius Offline side: the units only the offline app has, above the rest
export async function offlineOnlyUnits() {
  const list = await eoUnits();
  if (!list.length) return null;
  return h('section.eo-only', { 'aria-label': 'Units only in Exvius Offline' },
    h('h2.sub', `Only in Exvius Offline (${list.length})`),
    h('div.eo-only-row', list.map(u => h('a.itile', { href: `#/unit/${u.id}`, 'data-tone': 'violet' },
      u.icon ? img(u.icon, '', { w: 42, h: 28, cls: 'uic' }) : h('span.ph-ic', { 'data-tone': 'violet', 'aria-hidden': 'true' }), h('span.itile-n', u.name), h('span.itile-m', `${u.rarity} · added by the fan project`)))));
}
