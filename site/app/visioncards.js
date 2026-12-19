// visioncards.js: every Vision Card (Global + Japan) with its art, stats, abilities and where it came from.
// Data: data/visioncards.json + data/visioncards/<id>.json (built by tools/ffbe-extras.mjs), and data/visioncard-tags.json,
// what each card does (tools/ffbe-itemtags.mjs; searching by it: itemfx.js).
import { load, rows, h, img, rich, fmt, store, cmp, STATS, onInput } from './core.js';
import { section, why, pill, quick, fold, jumpBar, sourcesBlock, archiveNote, notFound, remember, filterSheet, fxGroup, fxHints, fxLines, getCard, plateArt, getGroup } from './views.js';
import { shopCards } from './events.js';
import { nm, both, LANG } from './i18n.js';
import { boxButton } from './box.js';
import { readTags, finder, knownTicks, strength, norm } from './itemfx.js';

let idxP;
export const vcIndex = () => (idxP ??= load('data/visioncards.json').then(ix => rows(ix)));
const KINDS = { summon: 'Summon pools', shop: 'Exchange shops', quest: 'Quest rewards', awaken: 'Unit awakening' };
const srvPill = s => pill(s === 'JP' ? 'Japan' : 'Global', s === 'JP' ? 'red' : 'blue');

export function vcArt(r, w = 96, eager) {
  return r?.icon ? img(r.icon, '', { w, h: Math.round(w * 4 / 3), cls: 'vcart', eager })
    : h('span.vcart.vc-ph', { style: { width: `${w}px`, height: `${Math.round(w * 4 / 3)}px` }, 'aria-hidden': 'true' }, h('span', 'VC'));
}

/* =========================================================
   Browser
   ========================================================= */
const FX_GROUPS = ['elres', 'gearstat', 'ailres', 'killer', 'stat', 'fx', 'cast'];
export const DH_HINT = 'True Doublehand: more from your equipment while the unit holds one weapon. True Dual Wield: the same with two weapons.';
let tagsP;
const vcTags = () => (tagsP ??= load('data/visioncard-tags.json').then(T => (T ? readTags(T) : null)));
const texts = new WeakMap(), textOf = v => { let t = texts.get(v); if (!t) texts.set(v, t = norm(both(v.name))); return t; };
// how many cards do what is ticked and typed on the Items page (its weapon filters have no card: 0)
export async function vcCount(st) {
  const [list, X] = await Promise.all([vcIndex(), vcTags()]); if (!X) return 0;
  for (const k of ['hand', 'el', 'type', 'cat']) if (st[k]?.length) return 0;
  if (FX_GROUPS.some(g => (st[g] || []).some?.(l => !X.find(g, l)?.count))) return 0;
  const F = finder(X, st, FX_GROUPS); return F.on ? list.filter(v => F.test(v.id, textOf(v))?.ids.length).length : 0;
}
export async function vcsView() {
  const [list, X] = await Promise.all([vcIndex(), vcTags()]);
  const st = Object.assign({ server: null, kind: null, stat: null, unit: null, q: '', sort: 'auto' }, store.get('vc.filter', {}));
  if (!['auto', 'new', 'name'].includes(st.sort)) st.sort = 'auto';
  knownTicks(X, st, FX_GROUPS);
  const grid = h('div.vcgrid'), count = h('p.status-line', { role: 'status' }), hints = h('div.ihints');
  const save = () => store.set('vc.filter', st);
  let nShown = 0; // for the filter sheet's "Show N vision cards"
  const newest = (a, b) => (a.server === b.server ? 0 : a.server === 'GL' ? -1 : 1) || Number(b.id) - Number(a.id);
  const apply = () => {
    const F = finder(X, st, FX_GROUPS), hits = new Map();
    const shown = list.filter(v => {
      if ((st.server && v.server !== st.server) || (st.kind && !v.kinds.split(',').includes(st.kind)) || (st.stat && !v.top.split(' ').some(x => x.startsWith(`${st.stat}+`)))) return false;
      if (st.unit && (!!v.units || /awaken|unit/i.test(v.acquisition)) !== (st.unit === 'yes')) return false;
      if (!F.on) return true;
      const m = F.test(v.id, textOf(v)); if (m) hits.set(v, m);
      return !!m;
    });
    const ids = v => hits.get(v)?.ids || [], byFx = st.sort === 'auto' && shown.some(v => ids(v).length);
    if (byFx) { const w = new Map(shown.map(v => [v, [hits.get(v)?.name ? 1 : 0, strength(X, v.id, ids(v))]])); shown.sort((a, b) => w.get(b)[0] - w.get(a)[0] || w.get(b)[1] - w.get(a)[1] || newest(a, b)); }
    else shown.sort(st.sort === 'name' ? (a, b) => cmp(a.name, b.name) : newest);
    count.replaceChildren(...[`${fmt.num(shown.length)} of ${fmt.num(list.length)} vision cards`, st.q ? h('span.dim', ` · matching "${st.q}"`) : null, byFx ? h('span.dim', ' · strongest effect first') : null].filter(Boolean));
    nShown = shown.length;
    grid.replaceChildren(...(shown.length ? shown.map(v => h('a.vctile', { href: `#/vc/${v.id}` },
      vcArt(v, 120),
      h('span.vct-n', nm(v.name)),
      h('span.vct-m', v.top || 'No stat bonus', v.server === 'JP' ? h('b.jp', ' JP') : null),
      fxLines(X, v.id, ids(v), 'span.itile-fx.vct-fx'))) : [h('div.empty', h('p', 'No vision card matches these filters.'), h('p.dim', 'Clear a filter or try a shorter search.'))]));
    fxHints(hints, X, st, () => { input.value = st.q; save(); apply(); fp.sync(); });
  };
  const fp = filterSheet([
    { title: 'What it does', groups: [
      fxGroup(X, 'elres', 'Element resistance', 'Tick several to find cards that have all of them.'), fxGroup(X, 'gearstat', 'Doublehand & dual wield', DH_HINT), fxGroup(X, 'ailres', 'Status resistance'),
      fxGroup(X, 'killer', 'Killers', 'More damage to one kind of enemy.'), fxGroup(X, 'stat', 'Stat bonus'), fxGroup(X, 'fx', 'Passive effects'), fxGroup(X, 'cast', 'Abilities it gives')] },
    { title: 'Card', groups: [
      { key: 'stat', label: 'Main stat', opts: () => STATS.map(s => [s, s]) },
      { key: 'unit', label: 'Unit card', opts: () => [['yes', 'Tied to a unit'], ['no', 'General']] }] },
    { title: 'Where it comes from', groups: [
      { key: 'server', label: 'Server', opts: () => [['GL', 'Global'], ['JP', 'Japan only']] },
      { key: 'kind', label: 'Where from', opts: () => Object.entries(KINDS) }] },
  ], st, () => { save(); apply(); }, () => nShown, { noun: 'vision cards' });
  const input = h('input.search-in.local', { type: 'search', placeholder: 'Name or effect: fire resistance, LB damage, true dual wield…', 'aria-label': 'Search vision cards by name or effect', enterkeyhint: 'search' });
  input.value = st.q;
  onInput(input, () => { st.q = input.value; save(); apply(); });
  input.addEventListener('keydown', e => { if (e.key === 'Enter') input.blur(); });
  const sort = h('select.sel', { 'aria-label': 'Sort', onchange(e) { st.sort = e.target.value; save(); apply(); } }, h('option', { value: 'auto' }, 'Best match'), h('option', { value: 'new' }, 'Newest first'), h('option', { value: 'name' }, 'Name A–Z'));
  sort.value = st.sort;
  apply();
  return h('div.page',
    h('h1.page-title', 'Vision Cards'),
    why('Every vision card in the Global and Japanese game data. Search by name, or by what a card does. Open one for its stats and abilities at each level, and every recorded way to get it.'),
    h('div.fbar.fs-bar', input, fp.button, sort), hints, fp.bar, count, grid,
    h('p.fine', 'Amounts are at the card\'s highest level. Art, ability text and how-to-obtain notes from the FFBE Wiki; stats, levels and sources from the aEnigmatic datamines.'));
}

/* =========================================================
   Vision card page
   ========================================================= */
export async function vcView(id) {
  const d = await load(`data/visioncards/${id}.json`);
  if (!d) return notFound('vision card');
  remember(`vc:${id}`);
  const shops = d.get.filter(g => g.kind === 'shop'), quests = d.get.filter(g => g.kind === 'quest'), awaken = d.get.filter(g => g.kind === 'awaken');
  const lvMax = d.skills.reduce((m, s) => Math.max(m, s.level), 0);

  const hero = h('header.hero.vch',
    h('div.vch-art', vcArt(d, 192, true)),
    h('div.hero-info',
      h('p.eyebrow', ['Vision Card', d.acquisition, d.maxLevel ? `max level ${d.maxLevel}` : null].filter(Boolean).join(' · ')),
      h('h1.name.sm', d.name),
      d.nameJp ? h('p.dim', { lang: 'ja' }, d.nameJp) : null,
      h('div.chips.static', srvPill(d.server), d.stats.map(s => pill(`${s.k} +${s.max}`, 'gold'))),
      d.desc ? h('p.desc', d.desc) : null,
      d.music ? h('p.dim.small', `Music: ${d.music}`) : null,
      boxButton('vc', d)));

  const answers = h('div.answers', { role: 'list' },
    quick('Max stats', d.stats.length ? d.stats.map(s => `${s.k}+${s.max}`).join(' ') : 'None', d.maxLevel ? `at level ${d.maxLevel}` : null),
    quick('Abilities', h('b.big', String(d.skills.length)), lvMax ? `last at level ${lvMax}` : null),
    quick('Ways to get', h('b.big', String(d.get.length + d.how.length)), [shops.length ? `${shops.length} shop${shops.length > 1 ? 's' : ''}` : null, quests.length ? `${quests.length} quest${quests.length > 1 ? 's' : ''}` : null, awaken.length ? 'awakening' : null].filter(Boolean).join(', ') || 'see below'));

  const stats = d.stats.length ? section('stats', 'Stats', 'gold',
    why('What the card adds to the unit that equips it, at level 1 and at its max level.'),
    h('div.tbl-wrap', h('table.tbl', h('caption.sr', 'Stats by level'),
      h('thead', h('tr', h('th', { scope: 'col' }, 'Stat'), h('th', { scope: 'col' }, 'Level 1'), h('th', { scope: 'col' }, d.maxLevel ? `Level ${d.maxLevel}` : 'Max'))),
      h('tbody', d.stats.map(s => h('tr', h('th', { scope: 'row' }, s.k), h('td', `+${s.min}`), h('td.best', `+${s.max}`))))))) : null;

  const abilities = section('abilities', 'Abilities', 'violet',
    why('Each ability unlocks at the level shown. Lines in brackets only work when the unit meets that requirement.'),
    d.skills.length ? h('ol.vcsk', d.skills.map(s => h('li.vcsk-i',
      h('span.vcsk-lv', h('small', 'Lv'), String(s.level)),
      h('div', h('p.ab-n', nm(s.name)), h('ul.effects', s.effects.map(e => {
        const m = e.match(/^\[([^\]]+)\]\s*(.*)$/);
        return h('li', m ? [h('span.req', m[1]), ' ', rich(m[2])] : rich(e));
      })))))) : h('p.dim', 'This card has no abilities.'));

  // How to get, as on unit and item pages: unit awakenings (the unit's picture, linked to it), shops (their banner or
  // currency, linked to the shop), then quest rewards and the wiki's notes
  const awakenCards = awaken.map(g => getCard({ tag: 'Unit awakening', tone: 'nv', href: g.uid ? `#/unit/${g.uid}` : null, title: g.unit,
    art: plateArt(g.icon ? img(g.icon, '', { w: 84, h: 57, cls: 'uic' }) : null, g.unit),
    badges: [pill(g.server === 'JP' ? 'Japan' : 'Global', g.server === 'JP' ? 'red' : 'blue')],
    meta: `Awakening it to EX${g.step} gives the card${g.n > 1 ? ` ×${g.n}` : ''}` }));
  const shopCardsOut = await shopCards(shops.filter(g => g.shop).map(g => ({ shop: g.shop, shopName: g.shopName, price: g.price, amount: g.amount, server: g.server })));
  const anyWay = awakenCards.length || shopCardsOut.length || quests.length || d.how.length;
  const how = section('get', 'How to get', 'nv',
    why('From the game data first (unit awakenings, exchange shops, quests), then the wiki\'s notes, which cover summon pools and bundles. Tap a card for its page.'),
    getGroup('Unit awakenings', awakenCards, 6, 'units'),
    getGroup('Shops', shopCardsOut, 6, 'shops'),
    quests.length ? h('div.htg-grp', h('h3.sub.htg-h', `Quest rewards (${quests.length})`), h('ul.qlist', fold(quests.map(q => h('li.qrow', h('span.q-t', q.quest || 'Quest', q.server === 'JP' ? h('b.jp', ' JP') : null), h('span.q-w', q.where), h('span.q-n', `×${q.n}`))), 8, 'quests'))) : null,
    d.how.length ? h('div.htg-grp', h('h3.sub.htg-h', 'Wiki notes'), h('ul.wl', d.how.map(l => h('li', l)))) : null,
    !anyWay ? h('p.dim', 'No source is recorded for this card.') : null);

  const units = d.units.length ? section('units', 'Made for', 'cyan',
    why('The unit this card belongs to: awakening it gives the card.'),
    h('ul.names', d.units.map(u => h('li', u.uid ? h('a', { href: `#/unit/${u.uid}` }, u.name) : u.name)))) : null;

  const nav = [['get', 'How to get'], d.stats.length ? ['stats', 'Stats'] : null, ['abilities', 'Abilities'], d.units.length ? ['units', 'Unit'] : null, ['sources', 'Sources']].filter(Boolean);
  return h('div.page.entity',
    archiveNote(), hero, answers, jumpBar(nav),
    h('div.cols', h('div.col-main', how, abilities), h('aside.col-side', stats, units)),
    h('div.cols-end', sourcesBlock(d.sources, 'Stats, levels, shops, quests and awakening rewards come from the game data; art, ability wording and notes from the wiki.')));
}
