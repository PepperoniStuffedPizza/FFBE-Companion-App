// expeditions.js: every expedition in the Global game data, by rank: cost, time, party size, reward and bonuses.
// Data: data/expeditions.json (built by tools/ffbe-extras.mjs).
import { load, h, fmt, store } from './core.js';
import { why, pill, filterSheet } from './views.js';
import { itemIcon } from './items.js';

const RANKS = ['S', 'A', 'B', 'C', 'D'];
const time = x => (x.hours ? `${fmt.num(x.hours)} h` : `${x.seconds} s`);

export async function expeditionsView() {
  const d = await load('data/expeditions.json');
  if (!d) return h('div.page', h('div.empty', h('p', 'Expedition data is not built yet.')));
  const st = Object.assign({ rank: null, reward: null, q: '' }, store.get('ex.filter', {}));
  const list = h('div.exlist'), count = h('p.status-line', { role: 'status' });
  const save = () => store.set('ex.filter', st);
  const TYPES = { UNIT: 'Unit', ITEM: 'Item', KEYITEM: 'Key item', RECIPE: 'Recipe' };
  let nShown = 0; // for the filter sheet's "Show N expeditions"
  const apply = () => {
    const q = st.q.trim().toLowerCase();
    const shown = d.list.filter(x => (!st.rank || x.rank === st.rank) && (!st.reward || x.reward.type === st.reward) && (!q || x.name.toLowerCase().includes(q) || (x.reward.name || '').toLowerCase().includes(q)));
    count.textContent = `${fmt.num(shown.length)} of ${fmt.num(d.list.length)} expeditions`;
    nShown = shown.length;
    list.replaceChildren(...RANKS.filter(r => shown.some(x => x.rank === r)).map(r => h('section.exrank',
      h('h2.ghead', `Rank ${r}`, h('span.count', shown.filter(x => x.rank === r).length)),
      h('ul.rowlist', shown.filter(x => x.rank === r).map(x => h('li.exrow',
        h('span.exr', { 'data-r': x.rank }, x.rank),
        h('div.ex-b',
          h('p.ex-t', x.name),
          h('p.get-m', [`${fmt.num(x.cost)} cost`, time(x), `${x.units} unit${x.units > 1 ? 's' : ''}`, x.relics ? `${x.relics} relic${x.relics > 1 ? 's' : ''}` : null, x.required ? `needs ${x.required}` : null].filter(Boolean).join(' · ')),
          h('div.pills',
            x.unitBonus ? pill(`+${x.unitBonus.bonus}% with ${x.unitBonus.value} units`, 'cyan') : null,
            x.statBonus.length ? pill(`Stat bonus: ${x.statBonus.join('/')}`, 'steel') : null,
            x.itemBonus.map(b => pill(`+${b.bonus}% with ${b.n} ${b.name}`, 'violet', { icon: b.icon })))),
        h('div.ex-rw',
          x.reward.item ? h('a.ilink', { href: `#/item/${x.reward.item}` }, itemIcon({ icon: x.reward.icon }, 28), h('span', x.reward.name))
            : x.reward.unit ? h('a.ilink', { href: `#/unit/${x.reward.unit}` }, h('span', x.reward.name)) : h('span.ilink.dead', h('span.xt', TYPES[x.reward.type] || x.reward.type), h('span', x.reward.name)),
          x.reward.n > 1 ? h('b.num', ` ×${fmt.num(x.reward.n)}`) : null)))))));
    if (!shown.length) list.append(h('div.empty', h('p', 'No expedition matches these filters.')));
  };
  const fp = filterSheet([
    { key: 'rank', label: 'Rank', opts: () => RANKS.map(r => [r, `Rank ${r}`]) },
    { key: 'reward', label: 'Reward', opts: () => Object.entries(TYPES) },
  ], st, () => { save(); apply(); }, () => nShown, { noun: 'expeditions' });
  const input = h('input.search-in.local', { type: 'search', placeholder: 'Filter by name or reward', 'aria-label': 'Filter expeditions' });
  input.value = st.q;
  let t;
  input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { st.q = input.value; save(); apply(); }, 120); });
  apply();
  return h('div.page',
    h('h1.page-title', 'Expeditions'),
    why('Every expedition in the Global game data, by rank: what it costs, how long it takes, how many units it needs, its listed reward, and which units, items or stats raise its success bonus.'),
    h('div.fbar.fs-bar', input, fp.button), fp.bar, count, list,
    h('p.fine', 'From the aEnigmatic/ffbe datamine (expeditions.json).'));
}
