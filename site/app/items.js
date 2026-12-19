// items.js: the item / equipment / materia browser and the generic item page.
// Data comes from tools/ffbe-items.mjs (index: data/items.json, detail: data/items/<key>.json).
// Hand-written pages (data/curated/*.json) are merged in by the build and drawn on top.
import { G, load, rows, h, img, rich, fmt, odds, store, cmp, endless, onInput } from './core.js';
import { section, why, pill, typePill, hitTags, mtag, stamp, quick, fold, jumpBar, favButton, sourcesBlock, archiveNote, notFound, remember, unitTile, filterSheet, fxGroup, fxHints, fxLines, getCard, plateArt, getGroup } from './views.js';
import { readTags, finder, knownTicks, strength, norm } from './itemfx.js';
import { vcCount, DH_HINT } from './visioncards.js';
import { nm, both } from './i18n.js';
import { skillHref } from './skillkey.js';
import { rulesData, reqSay } from './partyrules.js';
import { eventArt, eventIndex, shopIndex, bannerImg, shopCards, eventCards, artFor } from './events.js';
import * as O from './offline.js';

const cfg = () => G.cfg;
const KIND_LABEL = { item: 'Items', equip: 'Equipment', materia: 'Materia', currency: 'Shop currencies' };
const CAT_TONE = {
  'Summon ticket': 'nv', 'Coin & token': 'gold', Ticket: 'gold', Key: 'cyan', 'Awakening material': 'violet', 'Crafting material': 'green',
  Consumable: 'red', Weapon: 'red', Armor: 'blue', Accessory: 'cyan', Materia: 'green', Other: 'steel',
};

let indexP;
export function itemIndex() {
  return (indexP ??= load('data/items.json').then(ix => {
    const list = rows(ix);
    const byKey = new Map(list.map(r => [r.key = r.id, r]));
    return { list, byKey, built: ix?.built };
  }));
}

/* ---------- icons: the game's own art, or a tinted crystal when the wiki had none ---------- */
export function itemIcon(r, size = 40) {
  if (r?.icon) return img(r.icon, '', { w: size, h: size, cls: 'ic' });
  return h('span.ph-ic', { 'data-tone': CAT_TONE[r?.category] || 'steel', style: { width: `${size}px`, height: `${size}px` }, 'aria-hidden': 'true' });
}
function itemLink(r, fallbackName, extra) {
  if (!r) return h('span.ilink.dead', h('span.ph-ic', { 'data-tone': 'steel', 'aria-hidden': 'true' }), h('span', fallbackName), extra || null);
  return h('a.ilink', { href: `#/item/${r.key}` }, itemIcon(r, 28), h('span', r.name), extra || null);
}
// a recipe with no book record of its own: its name beside the game's recipe-book icon for the kind of thing it crafts
// (game.json recipeIcons), not a blank placeholder
const ARMOR = /Shield|Armor|Hat|Helm|Robe|Cloth/;
function recipeBook(d, name) {
  const ic = cfg().recipeIcons || {};
  const kind = d.kind === 'materia' ? 'materia' : d.kind !== 'equip' ? 'item' : d.type === 'Accessory' ? 'accessory' : ARMOR.test(d.type || '') ? 'armor' : 'weapon';
  return h('span.ilink.dead', ic[kind] ? img(ic[kind], '', { w: 28, h: 28, cls: 'ic' }) : h('span.ph-ic', { 'data-tone': 'steel', 'aria-hidden': 'true' }), h('span', nm(name)));
}
const serverPill = s => (s === 'JP' ? pill('JP only', 'red', { title: 'Only released on the Japanese server' }) : null);

/* =========================================================
   Browser: ~12k entries, filtered client-side, drawn in batches
   ========================================================= */
const texts = new WeakMap(); // each item's name and type, normalised once rather than on every keystroke
const textOf = r => { let t = texts.get(r); if (!t) texts.set(r, t = norm(both(r.name, r.type, r.category))); return t; };
let tagsP;
const itemTags = () => (tagsP ??= load('data/item-tags.json').then(T => (T ? readTags(T) : null)));
const FX_GROUPS = ['elres', 'ailres', 'killer', 'stat', 'gearstat', 'hand', 'el', 'fx', 'cast'];
const isKind = (r, k) => !k || r.kind === k || (k === 'gear' && (r.kind === 'equip' || r.kind === 'materia')); // 'gear': all a unit can wear
export async function itemsView() {
  const [{ list }, X] = await Promise.all([itemIndex(), itemTags()]);
  const off = O.isOffline(), reach = off ? await O.offlineReach() : null;
  const st = Object.assign({ kind: null, cat: null, type: null, server: null, has: null, eo: null, q: '', sort: 'auto' }, store.get('items.filter', {}));
  if (!['auto', 'name', 'cat'].includes(st.sort)) st.sort = 'auto';
  knownTicks(X, st, FX_GROUPS);
  const EO = { yes: 'Offline shop, summon or reward', no: 'No offline-only source' };
  const grid = h('div.igrid');
  const count = h('p.status-line', { role: 'status' });
  const sentinel = h('div.sentinel', { 'aria-hidden': 'true' });
  let shown = [], drawn = 0, showIds = [];
  const BATCH = 96;

  const save = () => store.set('items.filter', st);
  const HAS = { x: 'Exchangeable', c: 'Shop currency', v: 'From events', r: 'Known drop rate', q: 'Quest reward', k: 'Craftable', t: 'Trust reward', w: 'Wiki sources' };

  const apply = () => {
    const F = finder(X, st, FX_GROUPS), hits = new Map(); // the effects ticked (an item must have every one) and the search
    shown = list.filter(r => {
      if (!isKind(r, st.kind) || (st.cat && r.category !== st.cat) || (st.type && r.type !== st.type) || (st.server && r.server !== st.server) || (st.has && !r.flags.includes(st.has))) return false;
      if (off && st.eo && reach.items.has(r.key) !== (st.eo === 'yes')) return false;
      if (!F.on) return true;
      const m = F.test(r.key, textOf(r)); if (m) hits.set(r, m);
      return !!m;
    });
    const gl = (a, b) => (a.server === b.server ? 0 : a.server === 'GL' ? -1 : 1); // Global entries first: they have English names
    const byFx = [...hits.values()].some(m => m.ids.length);
    showIds = r => hits.get(r)?.ids || [];
    if (st.sort === 'auto' && byFx) { // a name that has the words first, then the strongest effect
      const w = new Map(shown.map(r => [r, [hits.get(r)?.name ? 1 : 0, strength(X, r.key, showIds(r))]]));
      shown.sort((a, b) => w.get(b)[0] - w.get(a)[0] || w.get(b)[1] - w.get(a)[1] || gl(a, b) || cmp(a.name, b.name));
    } else shown.sort(st.sort === 'cat' ? (a, b) => gl(a, b) || cmp(a.category, b.category) || cmp(a.name, b.name) : (a, b) => gl(a, b) || cmp(a.name, b.name));
    const was = grid.offsetHeight; grid.replaceChildren();
    drawn = 0;
    more();
    while (drawn < shown.length && grid.offsetHeight < was && drawn < BATCH * 4) more(); // as tall as before in one step: no jump (2026-12-18)
    recheck(); drawTabs(); fxHints(hints, X, st, picked); drawCards(byFx);
    // what is on shows as removable chips under the bar (filterSheet), so the count line just counts
    count.replaceChildren(...[`${fmt.num(shown.length)} of ${fmt.num(list.length)}`, st.q ? h('span.dim', ` · matching "${st.q}"`) : null, byFx && st.sort === 'auto' ? h('span.dim', ' · strongest effect first') : null].filter(Boolean));
    if (!shown.length) grid.append(h('div.empty', h('p', 'Nothing matches these filters.'), h('p.dim', 'Clear a filter or try a shorter search.')));
  };
  const more = () => {
    const next = shown.slice(drawn, drawn + BATCH);
    drawn += next.length;
    grid.append(...next.map(r => {
      return h('a.itile', { href: `#/item/${r.key}`, 'data-tone': CAT_TONE[r.category] || 'steel' },
        itemIcon(r, 44),
        h('span.itile-n', nm(r.name)),
        h('span.itile-m', r.kind === 'equip' || r.type === 'Unique materia' ? r.type : r.category, r.server === 'JP' ? h('b.jp', ' JP') : null, off && reach.items.has(r.key) ? h('b.eo', ' EO') : null),
        fxLines(X, r.key, showIds(r)));
    }));
  };
  const recheck = endless(sentinel, () => drawn < shown.length && (more(), true));

  /* ---------- buttons: the kinds, then the categories of the chosen kind (owner, 2026-12-18) ---------- */
  const counts = key => list.reduce((m, r) => (m[r[key]] = (m[r[key]] || 0) + 1, m), {});
  const kindCounts = counts('kind'), catCounts = counts('category'), KIND_IC = cfg().kindIcons || {};
  const CAT_WORD = { Weapon: 'Weapons', Accessory: 'Accessories', Consumable: 'Consumables', 'Summon ticket': 'Summon tickets', 'Coin & token': 'Coins & tokens', Ticket: 'Other tickets', Key: 'Keys', 'Awakening material': 'Awakening materials', 'Crafting material': 'Crafting materials' };
  const catsFor = kind => [...new Set(list.filter(r => isKind(r, kind)).map(r => r.category))].sort((x, y) => catCounts[y] - catCounts[x]);
  const typesFor = () => [...new Set(list.filter(r => r.kind === 'equip' && (!st.cat || r.category === st.cat)).map(r => r.type))].sort();
  const tabs = h('div.itabs', { role: 'group', 'aria-label': 'Kind' }), subs = h('div.fg-chips.isubs', { role: 'group', 'aria-label': 'Category' }), hints = h('div.ihints');
  const pickKind = k => { st.kind = k; st.cat = null; st.type = null; save(); apply(); fp.sync(); };
  const drawTabs = () => {
    tabs.replaceChildren(...[[null, 'All', list.length, null], ['gear', 'Equippable', (kindCounts.equip || 0) + (kindCounts.materia || 0), null], ...Object.entries(KIND_LABEL).filter(([k]) => kindCounts[k]).map(([k, l]) => [k, l, kindCounts[k], KIND_IC[k]])].map(([k, l, n, pic]) =>
      h('button.itab', { type: 'button', 'aria-pressed': String((st.kind || null) === k), onclick() { pickKind(k); } }, pic ? img(pic, '', { w: 28, h: 28 }) : null, h('b', l), h('span', fmt.num(n)))));
    const cats = st.kind ? catsFor(st.kind) : [];
    subs.hidden = cats.length < 2;
    subs.replaceChildren(...(cats.length < 2 ? [] : [[null, 'All'], ...cats.map(c => [c, CAT_WORD[c] || c])].map(([c, l]) => h('button.chip', { type: 'button', 'aria-pressed': String((st.cat || null) === c), onclick() { st.cat = c; if (st.type && !typesFor().includes(st.type)) st.type = null; save(); apply(); fp.sync(); } }, l))));
  };
  const picked = () => { input.value = st.q; save(); apply(); fp.sync(); };
  // vision cards are worn too, but have their own page: how many do the same (a reader's request, 2026-12-19)
  const cards = h('p.vc-also', { hidden: true }); let cardsRun = 0;
  const drawCards = async byFx => {
    const run = ++cardsRun, n = byFx && (!st.kind || st.kind === 'gear') ? await vcCount(st) : 0;
    if (run !== cardsRun) return;
    cards.hidden = !n;
    cards.replaceChildren(...(n ? [h('a', { href: '#/visioncards', onclick() { store.set('vc.filter', { q: st.q, ...Object.fromEntries(FX_GROUPS.map(g => [g, st[g] || null])) }); } }, `${fmt.num(n)} vision card${n === 1 ? ' does' : 's do'} this too ›`)] : []));
  };

  const fp = filterSheet([
    { title: 'What it does', groups: [
    fxGroup(X, 'elres', 'Element resistance', 'Tick several to find pieces that have all of them.'),
    fxGroup(X, 'gearstat', 'Doublehand & dual wield', DH_HINT), fxGroup(X, 'ailres', 'Status resistance'), fxGroup(X, 'killer', 'Killers', 'More damage to one kind of enemy.'), fxGroup(X, 'stat', 'Stat bonus'),
    fxGroup(X, 'el', 'Weapon element'), fxGroup(X, 'fx', 'Passive effects'), fxGroup(X, 'cast', 'Abilities it gives')] },
    { title: 'Item', groups: [X ? { key: 'hand', label: 'One- or two-handed', hint: 'How many hands the weapon takes.', opts: () => X.tags.filter(t => t.g === 'hand' && t.count).map(t => [t.label, t.label, null, t.count]) } : null, { key: 'type', label: 'Equipment type', opts: () => (!st.kind || st.kind === 'equip' || st.kind === 'gear' ? typesFor().map(t => [t, t]) : []) }] },
    { title: 'Where it comes from', groups: [
    { key: 'server', label: 'Server', opts: () => [['GL', 'Global'], ['JP', 'JP only']] },
    { key: 'has', label: 'Has', opts: () => Object.entries(HAS) },
    off ? { key: 'eo', label: 'In Exvius Offline', opts: () => Object.entries(EO) } : null] },
  ], st, () => { save(); apply(); }, () => shown.length, { noun: 'items' });

  const input = h('input.search-in.local', { type: 'search', placeholder: 'Name, type or effect: fire resistance, two-handed sword, true dual wield…', 'aria-label': 'Search items by name, type or effect', value: st.q, enterkeyhint: 'search' });
  input.value = st.q;
  onInput(input, () => { st.q = input.value; save(); apply(); });
  input.addEventListener('keydown', e => { if (e.key === 'Enter') input.blur(); });
  const sort = h('select.sel', { 'aria-label': 'Sort', onchange(e) { st.sort = e.target.value; save(); apply(); } },
    h('option', { value: 'auto' }, 'Best match'), h('option', { value: 'name' }, 'Name A–Z'), h('option', { value: 'cat' }, 'Category'));
  sort.value = st.sort;

  apply();

  return h('div.page',
    h('h1.page-title', 'Items, equipment & materia'),
    why(off ? 'Every item, with how to get it in Exvius Offline. EO marks items with an offline shop, summon or reward. Search by name, or by what an item does.' : 'Every item in the Global and Japanese game data, with where to get it. Search by name, or by what an item does.'),
    tabs, subs,
    h('div.fbar.fs-bar', input, fp.button, sort),
    hints, fp.bar, count, cards, grid, sentinel,
    h('p.fine', 'From the aEnigmatic/ffbe (Global) and ffbe-jp (Japan) datamines plus the FFBE Wiki. Effects are read from each item\'s own text, with the amounts added up.'));
}

/* =========================================================
   Item page
   ========================================================= */
export async function itemView(key) {
  const [d, idx, events, ui, RU] = await Promise.all([load(`data/items/${key}.json`), itemIndex(), load('data/events.json'), load('data/units.json'), rulesData()]);
  if (!d) return notFound('item');
  remember(`item:${key}`);
  const R = k => (k ? idx.byKey.get(k) : null);
  const me = R(key);
  const off = O.isOffline();
  // Offline mode shows only how to get it in Exvius Offline
  const g = off ? await O.offlineGet(d.get || {}) : d.get || {}, u = d.use || {};
  const unitsIdx = rows(ui), unitName = id => { const r = ui.rows[id] || ui.rows[String(id).slice(0, -2) + '05'] || ui.rows[String(id).slice(0, -2) + '07']; return r ? r[ui.fields.indexOf('name')] : null; };
  // who may wear it: "u:<unit ids>", "g:1|2" (men / women) or "r:<rule>" (a group in the game's rule table), in words
  const rq = d.equip?.requirements || d.materia?.requirements, wearer = rq ? reqSay(RU, `${rq[0] === 'UNIT_ID' ? 'u' : rq[0] === 'SEX' ? 'g' : 'r'}:${[].concat(rq[1]).join('|')}`, unitName) : '';
  // vision cards an exchange offers: their own picture and page
  const vcIdx = (d.use?.exchangesFor || []).some(x => x.type === 'VISIONCARD') ? rows(await load('data/visioncards.json')) : [];
  // a Japan-only name that is our own translation reads "English (日本語)": the title shows the English, the line under it
  // the Japanese and where the English came from (tools/item-extras.mjs)
  const ownAt = d.jpName ? String(d.name).lastIndexOf(` (${d.jpName})`) : -1;
  const title = ownAt > 0 ? d.name.slice(0, ownAt) : d.name;
  const enFrom = ownAt > 0 ? 'our own translation' : 'English from Exvius Offline';

  /* hero */
  const hero = h('header.hero.item', { 'data-tone': CAT_TONE[d.category] || 'steel' },
    h('div.hero-stage.item', h('div.hero-glow', { 'aria-hidden': 'true' }), me?.icon ? img(me.icon, d.name, { cls: 'item-ic', w: 69, h: 69, eager: true }) : itemIcon(me, 96)),
    h('div.hero-info',
      h('p.eyebrow', [d.category, d.type && d.type !== d.category ? d.type : null, d.equip?.rarity ? `${d.equip.rarity}★` : null].filter(Boolean).join(' · ')),
      h('h1.name', title),
      d.jpName ? h('p.dim', 'Japanese name: ', h('span', { lang: 'ja' }, d.jpName), ` · ${enFrom}`) : null,
      d.nameJp && d.nameJp !== d.jpName ? h('p.dim', { lang: 'ja' }, d.nameJp) : null,
      h('div.chips.static', serverPill(d.server), d.equip?.twoHanded ? pill('Two-handed', 'steel') : null,
        d.materia?.unique ? pill('Unique', 'steel') : null, d.priceSell ? pill(`Sells for ${fmt.num(d.priceSell)} Gil`, 'steel', { icon: cfg().currency.soft.icon }) : null),
      d.desc ? h('blockquote.desc', d.desc) : null,
      d.effects?.length ? h('ul.effects', d.effects.map(e => h('li', rich(e)))) : null,
      // what each granted skill does (the line above only names it)
      d.grants?.length ? h('div.grants', d.grants.map(g => h('div.grant',
        h('p.ab-h', h('a.ab-n.sk-link', { href: skillHref(g.name), title: 'Who else has this skill' }, g.name), typePill(g, g.type === 'Passive' ? 'steel' : g.type === 'Magic' ? 'violet' : 'cyan'), ...hitTags(g), g.mp ? h('span.dim', ` · ${g.mp} MP`) : null,
          g.from === 'wiki' ? h('span.inf', { title: 'The game data has no English text for this effect: the wording is from the wiki' }, 'Wiki text') : null),
        g.req ? (t => (/ and \d+ more$/.test(t) ? h('details.only', h('summary', h('b', 'Only for: '), t), h('p', reqSay(RU, g.req, unitName, true))) : h('p.only', h('b', 'Only for: '), t)))(reqSay(RU, g.req, unitName)) : null,
        g.effects.length ? h('ul.effects', g.effects.map(e => h('li', rich(e)))) : h('p.dim', 'Its effect text is not in the game data or on the wiki.')))) : null,
      d.equip ? equipStats(d.equip, wearer) : null,
      d.server === 'JP' ? h('p.fine', d.jpName ? 'Japan-only entry: the Japanese game never gave it an English name.' : 'Japan-only entry: the datamine has no English name, so it is shown as in the game.') : null),
    favButton('item', key, d.name));

  /* quick answers */
  const cheapest = [...(g.exchange || [])].sort((a, b) => a.price - b.price)[0];
  const answers = h('div.answers', { role: 'list' },
    quick('Ways to get', h('b.big', String(countWays(g))), waysLine(g)),
    cheapest ? quick('Cheapest exchange', h('b.big', fmt.num(cheapest.price)), `${cheapest.shopName}${cheapest.amount > 1 ? ` · ×${cheapest.amount}` : ''}`) : null,
    g.rates?.length ? quick('Best published rate', h('b.big', `${Math.max(...g.rates.map(r => r.pct))}%`), g.rates.find(r => r.pct === Math.max(...g.rates.map(x => x.pct)))?.page) : quick('Drop rate', 'Not published', 'FFBE never showed most drop rates'),
    u.exchangesFor?.length ? quick('Exchanges for', h('b.big', fmt.num(u.exchangesFor.length)), 'things in its shop') : null,
    u.awakenTotal ? quick('Used to awaken', h('b.big', fmt.num(u.awakenTotal)), 'unit steps') : null);

  const secs = [];
  /* How to get: one section on both sides, in groups, with the same cards as unit pages (2026-12-08: the item pages
     had nine separate source sections, and the Offline side a plain list titled "In Exvius Offline") */
  const parts = [];
  await eventArt(); // series banners for events without their own
  if (off) parts.push(...await O.itemGroups(key, d.name, me));
  if (d.curated && !off) {
    // a hand-written source links to a page only when that page exists: an event page, or (a shop source) the shop
    // of the currency it costs
    const [evRows, shopRows, alias] = await Promise.all([eventIndex(), shopIndex(), load('data/event-alias.json')]);
    // event pages also open from their older keys (event-alias.json: cow-centaur, wov-rosfield...)
    const links = { ev: new Set([...evRows.map(e => e.id), ...Object.keys(alias || {})]), shop: new Map(shopRows.map(x => [String(x.name).toLowerCase(), x.id])) };
    secs.push(...curatedSections(d.curated, events, unitsIdx, links));
  }
  if (g.exchange?.length) {
    const shops = new Map((await shopIndex()).map(s => [s.id, s]));
    const sorted = [...g.exchange].sort((a, b) => (a.server === b.server ? cmp(shops.get(b.shop)?.start || '', shops.get(a.shop)?.start || '') || a.price - b.price : a.server === 'GL' ? -1 : 1));
    parts.push(getGroup('Exchange shops', await shopCards(sorted.map(x => ({ shop: x.shop, shopName: x.shopName, price: x.price, amount: x.amount, server: x.server }))), 6, 'shops'));
  }
  if (g.events?.length) parts.push(getGroup(`Events (${fmt.num(g.eventTotal || g.events.length)})`, eventCards(g.events), 6, 'events'));
  if (g.rates?.length) parts.push(h('div.htg-grp', h('h3.sub.htg-h', 'Published drop rates'),
    why('Rates the game listed in an event\'s reward table. Each row is one draw or chest; "in 10" is the chance of at least one over 10 tries.'),
    h('div.tbl-wrap', h('table.tbl.ratetbl', h('caption.sr', 'Published rates'),
      h('thead', h('tr', h('th', { scope: 'col' }, 'Where'), h('th', { scope: 'col' }, 'Amount'), h('th', { scope: 'col' }, 'Rate'), h('th', { scope: 'col' }, 'In 10'))),
      h('tbody', g.rates.map(r => h('tr',
        h('th', { scope: 'row' }, h('span.rt-p', r.page), r.section || r.context ? h('span.rt-c', [r.section, r.context].filter(Boolean).join(' · ')) : null),
        h('td', `×${fmt.num(r.amount)}`), h('td.best', `${r.pct}%`), h('td', fmt.pct(odds.atLeastOne(r.pct / 100, 10))))))))));
  if (g.missions?.length) parts.push(h('div.htg-grp', h('h3.sub.htg-h', `Quest rewards (${fmt.num(g.missionTotal || g.missions.length)})`),
    why(`${off ? 'The offline app keeps every quest. ' : ''}Fixed rewards for clearing a quest or one of its missions, Global quests first.${g.missionTotal > g.missions.length ? ` Showing ${g.missions.length} of ${fmt.num(g.missionTotal)} (${fmt.num(g.missionTotalGl ?? 0)} on Global).` : ''}`),
    h('ul.qlist', fold(g.missions.map(m => h('li.qrow',
      h('span.q-t', m.quest, m.server === 'JP' ? pill('JP', 'red') : null),
      h('span.q-w', m.where),
      h('span.q-h', m.how, m.cost ? h('span.dim', ` · ${m.cost}`) : null),
      h('b.q-n', `×${fmt.num(m.n)}`))), 10, 'quest rewards'))));
  if (g.recipes?.length) parts.push(h('div.htg-grp', h('h3.sub.htg-h', 'Crafting'),
    g.recipes.map(r => h('div.recipe',
      h('p.ab-h', r.book && R(r.book) ? itemLink(R(r.book), r.bookName) : recipeBook(d, r.bookName), r.count > 1 ? pill(`makes ×${r.count}`, 'violet') : null, r.time ? h('span.dim', ` ${fmtTime(r.time)}`) : null),
      h('div.mats', r.mats.map(m => itemLink(R(m.key), m.name, h('b.mat-n', ` ×${fmt.num(m.n)}`)))),
      r.from ? h('p.dim', `Recipe from: ${r.from}`) : null))));
  // trust rewards: the unit that gives it, with its picture, linked to its page
  if (g.trust?.length) parts.push(getGroup('Trust rewards', g.trust.map(t => {
    const own = unitsIdx.find(x => x.id === String(t.uid));
    return getCard({ tag: 'Trust reward', tone: 'green', href: own ? `#/unit/${own.id}` : null, title: t.unit,
      art: plateArt(own?.icon ? img(own.icon, '', { w: 84, h: 57, cls: 'uic' }) : null, t.unit),
      meta: t.kind === 'STMR' ? 'Super trust reward: max its super trust' : 'Trust reward: max its trust (TMR)',
      badges: [own ? pill(own.server === 'JP' ? 'Japan' : 'Global', own.server === 'JP' ? 'red' : 'blue') : null] });
  }), 6, 'units'));
  // a unit fragment: turning a spare copy of its unit into fragments (amounts from the wiki). Exvius Offline has the same
  // fragment conversion menu: on that side the card also says where the offline app gives the unit itself
  if (g.convert?.length) {
    const c0 = g.convert[0], own = unitsIdx.find(x => x.id === String(c0.uid)), pearl = R('i293000100');
    let eoNote = null;
    if (off) {
      const [us, ub] = await Promise.all([load('data/offline/unit-sources.json'), load('data/offline/unit-banners.json')]);
      const where = [...new Set((us?.[c0.uid] || []).map(r => r[1]).filter(Boolean))], nb = (ub?.[c0.uid] || []).length;
      eoNote = where.length || nb ? `Exvius Offline gives ${c0.unit}: ${[...where.slice(0, 3), where.length > 3 ? `${where.length - 3} more` : null, nb ? `${nb} summon${nb > 1 ? 's' : ''}` : null].filter(Boolean).join(' · ')}. Tap the unit for each one.` : `Exvius Offline records no way to get ${c0.unit} itself.`;
    }
    parts.push(getGroup('Fragment conversion', [getCard({ tag: 'Convert a copy', tone: 'violet', href: own ? `#/unit/${own.id}` : null, title: c0.unit,
      art: plateArt(own?.icon ? img(own.icon, '', { w: 84, h: 57, cls: 'uic' }) : null, c0.unit),
      meta: g.convert.map(c => `${g.convert.length > 1 ? `${c.copy} copy: ` : 'A spare copy: '}${c.n} fragments and ${c.pearls} ${pearl?.name || 'Transcension Pearl'}${c.pearls > 1 ? 's' : ''}`).join(' · '),
      note: eoNote,
      badges: [own ? pill(own.server === 'JP' ? 'Japan' : 'Global', own.server === 'JP' ? 'red' : 'blue') : null] })], 6, 'units'));
  }
  const wikiGroups = (g.wiki || []).filter(x => !(g.convert?.length && /^Fragment Conversion$/i.test(x.group)));
  if (wikiGroups.length) parts.push(h('div.htg-grp', h('h3.sub.htg-h', 'Other sources (wiki)'),
    stamp('FFBE Wiki "How to obtain" · drop rates not published by the game', '2026-11-30'),
    wikiGroups.map(grp => h('div.wgrp', h('h4.wsub', grp.group),
      grp.lines.length ? h('ul.wl', fold(grp.lines.map(l => h('li', l)), 10, 'places')) : null,
      grp.table ? h('div.tbl-wrap', h('table.tbl.wtbl', grp.table.head ? h('thead', h('tr', grp.table.head.map(c => h('th', { scope: 'col' }, c)))) : null,
        h('tbody', grp.table.rows.map(r => h('tr', r.map(c => h('td', c))))))) : null))));
  const partsIn = parts.filter(Boolean);
  secs.push(section('how', 'How to get', 'nv',
    partsIn.length ? [why(off ? `Everywhere the offline app gives ${title}: its own summons, shops, bundles and rewards first, then the shops, events, quests and crafting it keeps from the original game.` : `Every recorded way to get ${title}: exchange shops, events, published rates, quests, crafting and trust rewards, then the wiki's notes. Tap a card for its page.`), partsIn]
      : h('p.ab-t', off ? `No source in the offline app is recorded for ${title}.` : 'No source is recorded for this entry in the datamine or the wiki. It may have come from a bundle, a login reward, or content that was never released on this server.')));

  /* used for */
  const uses = [];
  // an offer without an item page: a recipe shows the item it crafts, a unit or vision card its own icon (tools/item-extras.mjs)
  const buyLink = x => {
    if (x.key) return itemLink(R(x.key), x.name);
    if (x.type === 'RECIPE' && x.crafts) return h('a.ilink', { href: `#/item/${x.crafts}` }, itemIcon(R(x.crafts), 28), h('span.xt', 'Recipe'), h('span', x.name));
    if (x.type === 'LAPIS') return h('span.ilink.dead', img(G.cfg.currency.premium.icon, '', { w: 28, h: 28, cls: 'ic' }), h('span', x.name));
    const un = x.type !== 'UNIT' ? null : (x.id && (unitsIdx.find(y => y.id === x.id) || unitsIdx.find(y => y.id.slice(0, -2) === x.id.slice(0, -2))))
      || unitsIdx.find(y => y.name?.toLowerCase() === (x.name || '').toLowerCase()) || null;
    if (un) return h('a.ilink', { href: `#/unit/${un.id}` }, un.icon ? img(un.icon, '', { w: 42, h: 28, cls: 'uic' }) : null, h('span', x.name));
    const vc = x.type !== 'VISIONCARD' ? null : vcIdx.find(y => y.id === x.id) || vcIdx.find(y => y.name?.toLowerCase() === (x.name || '').toLowerCase()) || null;
    if (vc) return h('a.ilink', { href: `#/vc/${vc.id}` }, vc.icon ? img(vc.icon, '', { w: 21, h: 28, cls: 'ic vcic' }) : null, h('span', x.name));
    // last: the wiki icon of a key item or a material unit with no record of its own
    if (x.icon) return h('span.ilink.dead', img(x.icon, '', { w: 28, h: 28, cls: 'ic' }), h('span', x.name));
    return h('span.ilink.dead', h('span.xt', x.type === 'UNIT' ? 'Unit' : x.type === 'VISIONCARD' ? 'Vision Card' : x.type.toLowerCase()), h('span', x.name));
  };
  // a ticket is redeemed on summon banners, not in a shop: on the Exvius Offline side, the offline banners whose cost is
  // this item; on the official side, the wiki's own "Usage" lines
  if (off) {
    const [usesIdx, bIdx] = await Promise.all([load('data/offline/item-uses.json'), load('data/offline/banners-index.json')]);
    const banners = usesIdx?.[key] || [];
    const bArt = id => bIdx?.rows?.[id]?.[bIdx.fields.indexOf('art')] || null;
    if (banners.length) uses.push(section('usage', `Where to use it (${banners.length})`, 'cyan',
      why('The Exvius Offline summon banners that take it. Tap one for its pool and rates.'),
      h('ul.xlist', fold(banners.map(([id, name, n]) => h('li.xrow', h('a.ilink', { href: `#/banner/eo-${id}` }, bArt(id) ? img(bArt(id), '', { w: 86, h: 32, cls: 'bthumb' }) : null, h('span', name)), h('span.xprice', h('b.num', `×${fmt.num(n)}`), ' per summon'))), 10, 'banners'))));
  } else if (d.usage?.length) uses.push(section('usage', 'What it is for', 'cyan',
    h('ul.wl', d.usage.map(l => h('li', l))), h('p.dim.small', 'From the item\'s wiki page.')));
  if (u.exchangesFor?.length) uses.push(section('buys', `What it buys (${u.exchangesFor.length})`, 'gold',
    h('p.why', 'This is a shop currency. Everything its shop offered, cheapest first. ', h('a', { href: `#/shop/${key}` }, 'Open the shop page')),
    h('ul.xlist', fold([...u.exchangesFor].sort((a, b) => (a.server === b.server ? a.price - b.price : a.server === 'GL' ? -1 : 1)).map(x => h('li.xrow',
      buyLink(x),
      h('span.xprice', h('b.num', fmt.num(x.price)), x.amount > 1 ? ` · ×${fmt.num(x.amount)}` : ''), x.server === 'JP' ? pill('JP', 'red') : null)), 15, 'offers'))));
  if (u.awaken?.length) uses.push(section('awaken', 'Awakening', 'violet',
    why(`Units that need it to awaken. ${u.awakenTotal > u.awaken.length ? `Showing ${u.awaken.length} of ${fmt.num(u.awakenTotal)}.` : ''}`),
    h('ul.qlist', fold(u.awaken.map(a => { const own = unitsIdx.find(x => x.id === String(a.uid)); return h('li.qrow', h('span.q-t', own ? h('a', { href: `#/unit/${own.id}` }, a.unit) : a.unit), h('span.q-h', a.from), h('b.q-n', `×${fmt.num(a.n)}`)); }), 10, 'units'))));
  if (u.craftInto?.length) uses.push(section('crafts', `Crafting material for (${u.craftTotal})`, 'green',
    h('div.mats', fold(u.craftInto.map(c => itemLink(R(c.key), c.name, h('b.mat-n', ` ×${c.n}`))), 24, 'recipes'))));

  const nav = [['how', 'How to get'], ['usage', 'Use'], ['buys', 'Buys'], ['awaken', 'Awaken'], ['crafts', 'Used in'], ['sources', 'Sources']]
    .filter(([id]) => [...secs, ...uses].some(s => s.id === id) || id === 'sources');
  if (d.curated && !off) nav.unshift(['get', 'Events']);
  return h('div.page.entity.item-page',
    archiveNote(), hero, answers, jumpBar(nav),
    h('div.cols',
      h('div.col-main', secs),
      h('aside.col-side', uses.length ? uses : section('use', 'Used for', 'steel', h('p.dim', 'Nothing in the data uses it as a material or currency.')))),
    h('div.cols-end', sourcesBlock(d.sources, 'Exact numbers come from the game data. The wiki adds places such as chests and monster drops, without rates.')));
}

function countWays(g) {
  return (g.exchange?.length || 0) + (g.eventTotal || 0) + (g.missionTotal || 0) + (g.recipes?.length || 0) + (g.trust?.length || 0) + (g.convert?.length ? 1 : 0) + (g.rates?.length || 0) + (g.wiki?.reduce((s, x) => s + x.lines.length + (x.table?.rows.length || 0), 0) || 0);
}
function waysLine(g) {
  return [g.exchange?.length && `${g.exchange.length} shop${g.exchange.length > 1 ? 's' : ''}`, g.missionTotal && `${fmt.num(g.missionTotal)} quest reward${g.missionTotal > 1 ? 's' : ''}`,
    g.eventTotal && `${fmt.num(g.eventTotal)} event${g.eventTotal > 1 ? 's' : ''}`, g.recipes?.length && 'craftable', g.trust?.length && 'trust reward', g.convert?.length && 'fragment conversion', g.wiki?.length && 'wiki places'].filter(Boolean).join(' · ') || 'none recorded';
}
function fmtTime(s) {
  if (s >= 3600) return `${Math.round(s / 360) / 10} h`;
  if (s >= 60) return `${Math.round(s / 60)} min`;
  return `${s} s`;
}
function equipStats(e, wearer) {
  const st = e.stats || {};
  const main = ['HP', 'MP', 'ATK', 'DEF', 'MAG', 'SPR'].filter(k => st[k]);
  const extra = [];
  const pairs = (o, label) => o && Object.entries(o).forEach(([k, v]) => extra.push(`${label} ${k} ${v}%`));
  pairs(st.element_resist, 'Resist'); pairs(st.status_resist, 'Resist'); pairs(st.status_inflict, 'Inflict');
  if (st.element_inflict) extra.push(`Element: ${[].concat(st.element_inflict).join(', ')}`);
  if (e.variance) extra.push(`Damage range ${Math.round(e.variance[0] * 100)}%–${Math.round(e.variance[1] * 100)}%`);
  if (e.accuracy) extra.push(`Accuracy +${e.accuracy}%`);
  if (e.requirements) extra.push(`Can only be worn by: ${wearer}`);
  return h('div.estats', main.map(k => h('span.es', h('span.es-k', k), h('b', `+${st[k]}`))), extra.length ? h('p.dim', extra.join(' · ')) : null);
}

/* ---------- the hand-written overlay (event rewards with running totals) ---------- */
function curatedSections(it, events, units, links = { ev: new Set(), shop: new Map() }) {
  const per = it.uses?.[0]?.n || 1;
  const src = (it.howToGet || []).map(g => ({ ...g, ev: g.event ? events?.[g.event] : null, total: g.times ? g.amount * g.times : null }));
  const dated = [...src].sort((a, b) => ((a.ev?.start || '9999') < (b.ev?.start || '9999') ? -1 : 1));
  let running = 0;
  dated.forEach(g => { if (g.total && g.ev?.start) { running += g.total; g.running = running; } });
  const known = src.reduce((s, g) => s + (g.total || 0), 0);
  const hrefOf = g => (g.event && links.ev.has(g.event) ? `#/event/${g.event}`
    : g.method === 'shop' && g.cost && links.shop.has(String(g.cost.currency).toLowerCase()) ? `#/shop/${links.shop.get(String(g.cost.currency).toLowerCase())}` : null);
  const row = g => h('li.get',
    h('div.get-head', mtag(g.method), g.listedOnly ? h('span.inf', 'Amount not recorded') : null),
    // the same picture rules as every other card: the event's banner (or its series'), else the cost currency on a plate
    g.event ? h(hrefOf(g) ? 'a.get-art' : 'span.get-art', hrefOf(g) ? { href: hrefOf(g), 'aria-hidden': 'true', tabindex: '-1' } : {}, bannerImg(g.ev?.art || artFor(g.event, null), '', false, g.ev?.name || g.label))
      : g.cost?.icon ? h('span.get-art', plateArt(img(g.cost.icon, '', { w: 48, h: 48, cls: 'ic' }), g.label)) : null,
    h('div.get-body',
      hrefOf(g) ? h('a.get-t', { href: hrefOf(g) }, g.ev?.name || g.label) : h('span.get-t', g.ev?.name || g.label),
      g.ev ? h('p.get-m', [g.ev.kind, g.ev.server, g.ev.start ? `${fmt.date(g.ev.start, true)}${g.ev.end ? ' – ' + fmt.date(g.ev.end, true) : ''}` : null].filter(Boolean).join(' · ')) : null,
      h('div.pills',
        g.amount ? pill(g.times ? `×${fmt.num(g.amount)} · ${g.times} time${g.times > 1 ? 's' : ''}` : `×${fmt.num(g.amount)} each`, 'gold') : null,
        g.total ? pill(`= ${fmt.num(g.total)}`, 'cyan') : null,
        g.total && it.uses?.[0]?.short ? pill(`${(g.total / per).toFixed(g.total % per ? 1 : 0)} × ${it.uses[0].short}`, 'steel') : null,
        g.cost ? pill(`${fmt.num(g.cost.n)} ${g.cost.currency}`, 'steel', { icon: g.cost.icon }) : null,
        g.method === 'shop' && g.limit == null && g.cost ? pill('No limit', 'green') : null),
      h('p.get-x', rich(g.text)),
      g.running ? h('p.running', 'Running total by then: ', h('b.num', fmt.num(g.running))) : null));
  const out = [section('get', 'Event rewards, by date', 'nv',
    it.provenance ? stamp(it.provenance.text, it.provenance.read) : null,
    why(`Hand-checked event and ranking rewards (these aren't in the quest data). Recorded total: ${fmt.num(known)}${it.uses?.[0]?.short ? `, about ${Math.floor(known / per)} × ${it.uses[0].short}` : ''}. Unlimited shops and unrecorded amounts are left out of the running total.`),
    h('ul.gets', dated.map(row)))];
  if (it.uses?.length) out.push(section('nvplus', 'What it does', 'cyan',
    it.uses.map(x => h('div.use', h('p.ab-h', h('span.ab-n', x.label), pill(`×${x.n}`, 'gold')), h('p.ab-t', rich(x.text)))),
    it.usedBy ? [h('h3.sub', 'Units with a page here'), h('div.start-row', it.usedBy.units.map(id => units.find(x => x.id === id)).filter(Boolean).map(unitTile))] : null));
  if (it.jpNote) out.push(section('jp', it.jpNote.title, 'red', h('p.ab-t', it.jpNote.text)));
  return out;
}
