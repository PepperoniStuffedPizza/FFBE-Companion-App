// tiers.js: the Tier List (#/tiers; owner, 2026-12-17): every unit from S to F, by its kit score (tools/ffbe-tiers.mjs, read
// from its abilities) or by a community list, filtered like the Units list. Opened from a button on the Units page.
import { G, load, h, fmt, store, cmp, onInput } from './core.js';
import { unitIndex, uIcon, rarityChip, KIT_GROUPS } from './units.js';
import { why, filterSheet } from './views.js';
import { nm, both } from './i18n.js';

const TIERS = ['S', 'A', 'B', 'C', 'D', 'F'];
const ROLES = [['all', 'Overall'], ['dmg', 'Damage'], ['tank', 'Tank'], ['heal', 'Healer'], ['sup', 'Support']];
const RIDX = { dmg: 0, tank: 1, heal: 2, sup: 3 }, RCOL = { dmg: 3, tank: 4, heal: 5, sup: 6 };
const ROLE_WORD = { Damage: 'damage', Tank: 'tank', Healer: 'healer', Support: 'support' };

export async function tiersView(_, params) {
  const [{ listed }, T] = await Promise.all([unitIndex(), load('data/tiers.json')]);
  if (!T) return h('div.page', h('div.empty', h('p', 'The tier list is not built yet (tools/ffbe-tiers.mjs).')));
  const cfg = G.cfg;
  const elLabel = id => cfg.elements?.find(e => e.id === id)?.label || id, elIcon = v => cfg.elements?.find(e => e.label === v || e.id === v)?.icon;
  const units = listed.filter(u => T.rows[u.id]).map(u => ({ ...u, t: T.rows[u.id] }));
  const BLANK = { q: '', element: null, role: null, gender: null, origin: null, rarity: null, server: null, magic: null, cat: null, imbue: null, imperil: null, killer: null };
  const st = Object.assign({ src: 'kit', among: 'all', view: 'all', ...BLANK }, store.get('tiers.filter', {}));
  for (const k of Object.keys(BLANK)) if (params?.get?.(k)) st[k] = params.get(k);
  if (!['kit', ...T.lists.map(l => l.id)].includes(st.src)) st.src = 'kit';
  const save = () => store.set('tiers.filter', st);
  const hasKit = (u, g, v) => (g === 'element' ? (u.elements || []).includes(String(v).toLowerCase()) : u.kit.includes(`${g}|${v}`));

  // a unit's tier in the view on show
  const tierOf = u => {
    if (st.src !== 'kit') return u.t[9]?.[st.src] || null;
    const gl = st.among === 'gl';
    if (gl && u.server !== 'GL') return null;
    if (st.view === 'all') return gl ? u.t[11] : u.t[1];
    const ch = (gl ? u.t[12] : u.t[7])?.[RIDX[st.view]];
    return ch && ch !== '-' ? ch : null;
  };
  const scoreOf = u => (st.view === 'all' ? u.t[0] : u.t[RCOL[st.view]]);

  // filters, as on the Units list (the kit tags read from every ability)
  const cnt = (f) => { const m = new Map(); for (const u of units) for (const v of f(u)) if (v) m.set(v, (m.get(v) || 0) + 1); return [...m].sort((a, b) => b[1] - a[1] || cmp(a[0], b[0])).map(([v]) => v); };
  const kitVals = g => cnt(u => u.kit.filter(t => t.startsWith(`${g}|`)).map(t => t.slice(g.length + 1)));
  const ELS = (cfg.elements || []).map(e => e.id);
  const groups = [
    { title: 'Unit', groups: [
      { key: 'role', label: 'Role', opts: () => cnt(u => [u.role, ...(u.tags || [])]).map(r => [r, r]) },
      { key: 'gender', label: 'Gender', opts: () => [['Male', 'Male'], ['Female', 'Female'], ['Other', 'Other']] },
      { key: 'origin', label: 'Game', opts: () => cnt(u => [u.origin]).map(r => [r, r]) },
      { key: 'rarity', label: 'Base rarity', opts: () => cnt(u => [u.rarity]).filter(r => r !== '?').map(r => [r, r]) },
      { key: 'server', label: 'Server', opts: () => [['GL', 'Global'], ['JP', 'Japan only']] },
      { key: 'cat', label: 'Unit category', opts: () => kitVals('cat').map(v => [v, v]), hint: 'The game\'s own groups: leader skills and vision cards work for units of a category.' }] },
    { title: 'Kit', groups: [
      { key: 'element', label: 'Element', opts: () => ELS.filter(e => units.some(u => (u.elements || []).includes(e))).map(e => [elLabel(e), elLabel(e), elIcon(e)]), hint: 'The elements it deals damage with.' },
      { key: 'magic', label: 'Magic', opts: () => kitVals('magic').map(v => [v, v]) },
      { key: 'imbue', label: KIT_GROUPS.find(g => g[0] === 'imbue')[1], opts: () => kitVals('imbue').map(v => [v, v, elIcon(v)]) },
      { key: 'imperil', label: KIT_GROUPS.find(g => g[0] === 'imperil')[1], opts: () => kitVals('imperil').map(v => [v, v, elIcon(v)]) },
      { key: 'killer', label: 'Killer', opts: () => kitVals('killer').map(v => [v, v]) }] },
  ];
  const pass = u => (!st.role || u.role === st.role || (u.tags || []).includes(st.role)) && (!st.gender || u.t[8] === st.gender) && (!st.origin || u.origin === st.origin)
    && (!st.rarity || u.rarity === st.rarity) && (!st.server || u.server === st.server) && (!st.element || hasKit(u, 'element', st.element))
    && ['magic', 'cat', 'imbue', 'imperil', 'killer'].every(k => !st[k] || hasKit(u, k, st[k]))
    && (!st.q.trim() || both(u.name, u.origin, u.role).includes(st.q.trim().toLowerCase()));
  let shownN = 0;
  const fs = filterSheet(groups, st, () => { save(); draw(); }, () => shownN, { noun: 'units' });

  const board = h('div.tl-board'), count = h('p.status-line', { role: 'status' }), note = h('div');
  const card = u => {
    const comm = u.t[9] || {};
    const tip = [`${u.name}`, `Kit score ${u.t[0] ?? '–'} (rank ${u.t[10] ?? '–'} of ${fmt.num(Object.keys(T.rows).length)}), best as ${ROLE_WORD[u.t[2]] || '–'}`,
      `Damage ${u.t[3]} · Tank ${u.t[4]} · Healer ${u.t[5]} · Support ${u.t[6]}`,
      ...T.lists.map(l => (comm[l.id] ? `${l.name}: ${comm[l.id]}` : null)).filter(Boolean)].join('\n');
    return h('a.utile.tl-u', { href: `#/unit/${u.id}`, title: tip },
      uIcon(u, 56), h('span.utile-n', nm(u.name)),
      h('span.utile-m', rarityChip(u.rarity), u.server === 'JP' ? h('b.jp', ' JP') : null,
        st.src === 'kit' ? h('span.tl-sc', ` ${scoreOf(u)}`) : null,
        st.src === 'kit' ? T.lists.map(l => (comm[l.id] ? h('span.tl-c', { title: `${l.name}: ${comm[l.id]}` }, `${l.id === 'pg' ? 'PG' : 'GF'} ${comm[l.id]}`) : null)).slice(0, 1) : null));
  };
  const draw = () => {
    const shown = units.filter(pass);
    const by = new Map(TIERS.map(t => [t, []]));
    for (const u of shown) { const tr = tierOf(u); if (tr && by.has(tr)) by.get(tr).push(u); }
    for (const list of by.values()) list.sort((a, b) => (st.src === 'kit' ? scoreOf(b) - scoreOf(a) : (b.t[0] ?? 0) - (a.t[0] ?? 0)) || cmp(a.name, b.name));
    shownN = [...by.values()].reduce((n, l) => n + l.length, 0);
    const L = T.lists.find(l => l.id === st.src);
    count.replaceChildren(...[`${fmt.num(shownN)} units ranked`, L ? h('span.dim', ` · ${fmt.num(L.matched)} on ${L.name}'s list`) : st.among === 'gl' ? h('span.dim', ' · among Global units') : null].filter(Boolean));
    board.replaceChildren(...TIERS.map(t => {
      const list = by.get(t);
      const grid = h('div.ugrid.tl-grid'), CAP = 48;
      const put = n => { grid.replaceChildren(...list.slice(0, n).map(card)); if (list.length > n) grid.append(h('button.more-btn.tl-more', { type: 'button', onclick() { put(list.length); } }, `Show all ${fmt.num(list.length)}`)); };
      put(CAP);
      return h('section.tl-row', { 'data-t': t, 'aria-label': `Tier ${t}` },
        h('div.tl-t', h('b', t), h('span', fmt.num(list.length))),
        list.length ? grid : h('p.dim.tl-none', 'No unit here with these filters.'));
    }));
    note.replaceChildren(...[L ? h('div.tl-note', h('p', h('b', `${L.name}`), ` (last updated ${L.date}): `, L.note, ' ', h('a', { href: L.url, target: '_blank', rel: 'noopener' }, 'Their list'), '.'),
      h('p.dim.small', `Matched to ${fmt.num(L.matched)} units by name. A unit the list puts in two tiers shows its better one${L.twice.length ? ` (${L.twice.length} units)` : ''}. Units released after the list was written are not on it.${L.unmatched.length ? ` Names not matched: ${L.unmatched.join(', ')}.` : ''}`))
      : null].filter(Boolean));
    syncCtl();
  };

  // the controls: whose ranking, among which units, which role
  const ctl = h('div.tl-ctl');
  const chipRow = (label, opts, key, dis) => h('div.tl-cg', { role: 'group', 'aria-label': label }, h('span.tl-cl', label),
    opts.map(([v, t]) => h('button.chip', { type: 'button', disabled: dis || null, 'aria-pressed': String(st[key] === v), onclick() { st[key] = v; save(); draw(); } }, t)));
  const syncCtl = () => ctl.replaceChildren(...[
    chipRow('Ranking', [['kit', 'Kit score'], ...T.lists.map(l => [l.id, `${l.name} (${l.date.slice(0, 7)})`])], 'src'),
    st.src === 'kit' ? chipRow('Ranked among', [['all', 'All units'], ['gl', 'Global units']], 'among') : null,
    st.src === 'kit' ? chipRow('Role', ROLES, 'view') : null].filter(Boolean));

  const input = h('input.search-in.local', { type: 'search', placeholder: 'Name, game or role…', 'aria-label': 'Search the tier list', value: st.q, enterkeyhint: 'search' });
  onInput(input, () => { st.q = input.value; save(); draw(); });
  draw();
  return h('div.page.tlpage',
    h('h1.page-title', 'Tier List'),
    why('Every unit from S to F. The kit score is read from each unit\'s abilities at its best form: its damage, how well it tanks, heals and supports, and how many of those jobs it does. Later units carry bigger numbers, so "All units" puts Japan\'s newest units on top; "Global units" ranks Global\'s roster, as the community lists do. Tap a unit for its page; hold or hover for its scores.'),
    ctl,
    h('div.fbar.fs-bar', input, fs.button), fs.bar, count, note, board,
    h('details.tl-how', h('summary', 'How the kit score works'),
      h('div.bld-why',
        h('p', 'Each unit is read at its best form (its last awakening and EX), from the same role reading the Team Builder uses (tools/ffbe-team.mjs): a level from 0 to 3 for each job, read from the numbers in its abilities, and a damage power from 0 to 100 for its strongest attack, which already allows for when it was released.'),
        h('ul',
          h('li', h('b', 'Damage: '), 'its damage power, physical or magic, whichever is higher.'),
          h('li', h('b', 'Tank: '), 'its cover (more for covering both physical and magic) and mitigation.'),
          h('li', h('b', 'Healer: '), 'its healing, then raise and status cures.'),
          h('li', h('b', 'Support: '), 'its three best of buffs, breaks, imperils, imbues, mitigation, LB fill, dispels, MP and killers, and how many of them it has.')),
        h('p', 'A job read from levels is 70% the levels and 30% the unit\'s release date. The overall score is its best job plus 35% of its second and 15% of its third. Tiers go by rank: S is the top 5%, A the next 12%, B 23%, C 25%, D 20% and F the last 15%. Ties go to the newer unit.'),
        h('p.dim', 'It is a guide, not a verdict: it reads only what the ability text says, so a unit whose strength is a mechanic the text doesn\'t spell out (morale, chain bonuses, a counter) can rank lower than players rate it. That is where the community lists help.'))));
}
