// skills.js: every skill in the game and who has it (#/skills, #/skill/<name>; owner, 2026-12-18): units' abilities, magic,
// passives, Limit Bursts, latent abilities and leader skills, and what equipment, materia, espers and vision cards give.
// Data: data/skills.json (the list) and data/skills/<nn>.json (who), from tools/ffbe-skills.mjs. Searching and filtering by
// effect is the Items page's (itemfx.js).
import { G, load, rows, h, img, rich, fmt, store, cmp, endless, onInput } from './core.js';
import { why, pill, typePill, hitTags, fold, notFound, filterSheet, fxGroup, fxHints } from './views.js';
import { readTags, finder, knownTicks, shownFx, amount, strength, norm } from './itemfx.js';
import { skillBucket, skillHref } from './skillkey.js';
import { rulesData, reqSay } from './partyrules.js';
import { DH_HINT } from './visioncards.js';
import { nm, both } from './i18n.js';

const KIND = { a: ['Abilities', 'Ability', 'blue'], m: ['Magic', 'Magic', 'violet'], p: ['Passives', 'Passive', 'green'], l: ['Limit Bursts', 'Limit Burst', 'gold'], t: ['Latent', 'Latent ability', 'violet'], d: ['Leader skills', 'Leader skill', 'nv'] };
const WHO = [['u', 'Units', 'unit'], ['e', 'Equipment', 'piece of equipment'], ['m', 'Materia', 'materia'], ['s', 'Espers', 'esper'], ['v', 'Vision cards', 'vision card']];
const MANY = { unit: 'units', 'piece of equipment': 'pieces of equipment', materia: 'materia', esper: 'espers', 'vision card': 'vision cards' };
// the game's own picture of the skill ("20" or a file's name); none: its kind's
const icon = (n, k = '') => (n ? `assets/icons/cdn-${/^\d+$/.test(n) ? `ability_${n}` : n}.png` : k.includes('l') ? 'assets/img/lb.webp' : k.includes('m') ? 'assets/img/icon-magic-attacker.webp' : 'assets/img/ability-54.webp');
const whoLine = c => WHO.map(([, , w], i) => (c[i] ? `${fmt.num(c[i])} ${c[i] === 1 ? w : MANY[w]}` : null)).filter(Boolean).join(' · ');

let dataP;
const data = () => (dataP ??= load('data/skills.json').then(d => {
  if (!d) return null;
  const list = d.rows.map(([name, kinds, ic, , who, vs, range], i) => ({ key: String(i), name, kinds, ic, who, vs, range, total: who.reduce((a, b) => a + b, 0), text: norm(`${both(name)} ${[...kinds].map(k => d.kinds[k]).join(' ')}`) }));
  return { list, X: readTags({ groups: d.groups, tags: d.tags, rows: Object.fromEntries(d.rows.map((r, i) => [i, r[3]]).filter(r => r[1])), names: {} }), by: new Map(list.map(s => [s.name, s])) };
}));

const FX_GROUPS = ['cast', 'fx', 'elres', 'ailres', 'killer', 'stat', 'gearstat'];
export async function skillsView() {
  const D = await data();
  if (!D) return h('div.page', h('h1.page-title', 'Skills'), h('div.empty', h('p', 'The skill list has not been built yet (tools/ffbe-skills.mjs).')));
  const { list, X } = D, st = Object.assign({ kind: null, who: null, q: '', sort: 'auto' }, store.get('skills.filter', {}));
  const grid = h('div.skgrid'), count = h('p.status-line', { role: 'status' }), sentinel = h('div.sentinel', { 'aria-hidden': 'true' });
  const tabs = h('div.itabs', { role: 'group', 'aria-label': 'Kind' }), subs = h('div.fg-chips.isubs', { role: 'group', 'aria-label': 'Who has it' }), hints = h('div.ihints');
  let shown = [], drawn = 0, showIds = () => [];
  const save = () => store.set('skills.filter', st), BATCH = 80;
  knownTicks(X, st, FX_GROUPS);

  const apply = () => {
    const F = finder(X, st, FX_GROUPS), hits = new Map(), w = WHO.findIndex(x => x[0] === st.who), nq = norm(st.q);
    shown = list.filter(s => {
      if ((st.kind && !s.kinds.includes(st.kind)) || (w >= 0 && !s.who[w])) return false;
      if (!F.on) return true;
      const m = F.test(s.key, s.text); if (m) hits.set(s, m);
      return !!m;
    });
    const byFx = [...hits.values()].some(m => m.ids.length);
    showIds = s => hits.get(s)?.ids || [];
    if (st.sort === 'name') shown.sort((a, b) => cmp(a.name.replace(/^[^\p{L}\p{N}]+/u, ''), b.name.replace(/^[^\p{L}\p{N}]+/u, '')));
    else { // the name itself, names that start with it, names that have it; then the strongest effect; then the most widely held
      const rank = new Map(shown.map(s => { const n = norm(nm(s.name)); return [s, [!nq ? 0 : n === nq ? 3 : n.startsWith(nq) ? 2 : n.includes(nq) ? 1 : 0, byFx ? strength(X, s.key, showIds(s)) : 0]]; }));
      shown.sort((a, b) => rank.get(b)[0] - rank.get(a)[0] || (st.sort === 'most' ? 0 : rank.get(b)[1] - rank.get(a)[1]) || b.total - a.total || cmp(a.name, b.name));
    }
    const was = grid.offsetHeight; grid.replaceChildren(); drawn = 0; more();
    while (drawn < shown.length && grid.offsetHeight < was && drawn < BATCH * 4) more(); // as tall as before in one step: no jump (2026-12-18)
    recheck(); drawTabs(); fxHints(hints, X, st, () => { input.value = st.q; save(); apply(); fp.sync(); });
    count.replaceChildren(...[`${fmt.num(shown.length)} of ${fmt.num(list.length)} skills`, st.q ? h('span.dim', ` · matching "${st.q}"`) : null, st.sort === 'auto' ? h('span.dim', byFx ? ' · strongest effect first' : ' · most widely held first') : null].filter(Boolean));
    if (!shown.length) grid.append(h('div.empty', h('p', 'No skill matches.'), h('p.dim', 'Clear a filter or try a shorter search.')));
  };
  const more = () => {
    const next = shown.slice(drawn, drawn + BATCH); drawn += next.length;
    grid.append(...next.map(s => {
      const own = X.by.get(s.key), hit = own ? shownFx(X, own, showIds(s)) : [], ids = own ? [...new Set([...hit, ...shownFx(X, own, [...own.keys()])])].slice(0, 4) : [];
      return h('a.skc', { href: skillHref(s.name) }, img(icon(s.ic, s.kinds), '', { w: 40, h: 40, cls: 'ic' }),
        h('span.skc-t', h('b.skc-n', nm(s.name)), h('span.skc-k', [...s.kinds].map(k => pill(KIND[k][1], KIND[k][2])))),
        ids.length ? h('span.skc-fx', ids.map(id => h('span', { 'data-hit': hit.includes(id) ? '1' : null }, X.tags[id].label, ' ', h('b', (a => (a && s.range ? `up to ${a.replace(/^\+/, '')}` : a))(amount(X.tags[id], own.get(id))))))) : null,
        h('span.skc-w', whoLine(s.who), s.vs > 1 ? h('span.skc-v', ` · ${s.vs} versions`) : null));
    }));
  };
  const recheck = endless(sentinel, () => drawn < shown.length && (more(), true));

  const nKind = k => list.filter(s => s.kinds.includes(k)).length, kinds = Object.keys(KIND).map(k => [k, KIND[k][0], nKind(k)]);
  const drawTabs = () => {
    tabs.replaceChildren(...[[null, 'All', list.length], ...kinds].map(([k, l, n]) => h('button.itab', { type: 'button', 'aria-pressed': String((st.kind || null) === k), onclick() { st.kind = k; save(); apply(); } }, h('b', l), h('span', fmt.num(n)))));
    subs.replaceChildren(h('span.ihints-l', 'Who has it:'), ...[[null, 'Anyone'], ...WHO].map(([k, l]) => h('button.chip', { type: 'button', 'aria-pressed': String((st.who || null) === k), onclick() { st.who = k; save(); apply(); } }, l)));
  };
  const fp = filterSheet([{ title: 'What it does', groups: [fxGroup(X, 'cast', 'When used'), fxGroup(X, 'fx', 'Always on'), fxGroup(X, 'elres', 'Element resistance'), fxGroup(X, 'ailres', 'Status resistance'), fxGroup(X, 'killer', 'Killers'), fxGroup(X, 'stat', 'Stat bonus'), fxGroup(X, 'gearstat', 'Doublehand & dual wield', DH_HINT)] }],
    st, () => { save(); apply(); }, () => shown.length, { noun: 'skills' });
  const input = h('input.search-in.local', { type: 'search', placeholder: 'Name or effect: dual wield, fire imperil, cover, reraise…', 'aria-label': 'Search skills by name or effect', value: st.q, enterkeyhint: 'search' });
  onInput(input, () => { st.q = input.value; save(); apply(); });
  input.addEventListener('keydown', e => { if (e.key === 'Enter') input.blur(); });
  const sort = h('select.sel', { 'aria-label': 'Sort', onchange(e) { st.sort = e.target.value; save(); apply(); } }, h('option', { value: 'auto' }, 'Best match'), h('option', { value: 'most' }, 'Most widely held'), h('option', { value: 'name' }, 'Name A–Z'));
  sort.value = st.sort;
  apply();
  return h('div.page', h('h1.page-title', 'Skills'),
    why('Every ability, spell, passive and Limit Burst in the game, and who has it: units, equipment, materia, espers and vision cards. Search by name, or by what a skill does.'),
    tabs, subs, h('div.fbar.fs-bar', input, fp.button, sort), hints, fp.bar, count, grid, sentinel,
    h('p.fine', 'From the Global and Japan game data and the FFBE Wiki. "Up to" is the strongest version of a skill, or what enhancing can raise it to. "Versions": skills that share a name but do different things.'));
}

/* ---------- one skill ----------
   A name is not always one skill: "Thundaga" is a spell 130 units have, and a physical attack two others have. Each gets a box
   that says who has it, what it does (with the lines the usual one doesn't have marked), and what enhancing makes of it
   (owner, 2026-12-18: "Version 1 of 8" said nothing). */
const and = l => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`);
export async function skillView(name) {
  const file = await load(`data/skills/${String(skillBucket(name)).padStart(3, '0')}.json`), vs = file?.[name];
  if (!vs) return notFound('skill');
  const [D, ui, ii, es, vc, eu, RU] = await Promise.all([data(), load('data/units.json'), load('data/items.json'), load('data/espers.json'), load('data/visioncards.json'), load('data/offline/units-index.json'), rulesData()]);
  const me = D?.by.get(name), at = k => ui.fields.indexOf(k), unitName = id => { const b = String(id).slice(0, -2), r = ui.rows[id] || ui.rows[`${b}05`] || ui.rows[`${b}07`]; return r ? r[at('name')] : null; };
  const eo = new Map(rows(eu || { fields: [], rows: {} }).map(u => [`eo-${u.id}`, u]));
  const tile = (href, pic, label, sub) => ({ name: label, el: h('a.trec-u', { href, title: label }, pic ? img(pic, '', { w: 56, h: 38, cls: 'uic' }) : h('span.ph-ic', { 'aria-hidden': 'true' }), h('span.trec-n', label), sub?.length ? h('span.sk-sub', sub) : null) });
  const byName = l => l.filter(Boolean).sort((a, b) => cmp(a.name, b.name));
  const units = v => { // a Brave Shift form is its unit's other side: one tile, said so
    const by = new Map(), top = new Map();
    for (const st of v.up || []) for (const id of st.u) top.set(id, Math.max(top.get(id) || 0, st.plus));
    for (const [id, star, lv] of v.by.u || []) { const base = ui.shiftOf?.[id] || id, o = by.get(base) || { star, lv, own: false, up: 0 }; if (base === id) { o.own = true; o.star = star; o.lv = lv; } o.up = Math.max(o.up, top.get(id) || 0); by.set(base, o); }
    return byName([...by].map(([id, o]) => { const r = ui.rows[id], e = eo.get(id); if (!r && !e) return null;
      return tile(`#/unit/${id}`, r ? r[at('icon')] : e.icon, r ? r[at('name')] : e.name, [o.star ? h('span', `${o.star}${o.lv > 1 ? ` Lv ${o.lv}` : ''}`) : null, o.up ? h('span.sk-en', `up to +${o.up}`) : null, o.own ? null : h('span', 'Brave Shift')].filter(Boolean)); }));
  };
  const items = l => { // the same piece twice: the same bonus for two groups of units
    const by = new Map(); for (const [k, req] of l || []) (by.get(k) || by.set(k, []).get(k)).push(req);
    return byName([...by].map(([k, req]) => { const r = ii.rows[k]; return r ? tile(`#/item/${k}`, r[4], r[0], req[0] ? `Only for ${reqSay(RU, req[0], unitName)}` : r[3]) : null; }));
  };
  const groupsOf = v => [['Units', units(v)], ['Equipment', items(v.by.e)], ['Materia', items(v.by.m)],
    ['Espers', byName((v.by.s || []).map(([id, star]) => es.rows[id] && tile(`#/esper/${id}`, es.rows[id][2], es.rows[id][0], `On its board at ★${star}`)))],
    ['Vision cards', byName((v.by.v || []).map(([id, lv]) => vc.rows[id] && tile(`#/vc/${id}`, vc.rows[id][2], vc.rows[id][0], lv > 1 ? `At card level ${lv}` : '')))]].filter(g => g[1].length);
  const all = vs.map(v => ({ v, groups: groupsOf(v) })), many = all.length > 1;
  // whose version it is, in words
  const whose = ({ groups }) => { const names = [...new Set(groups.flatMap(g => g[1].map(t => t.name)))];
    return names.length <= 3 ? and(names) : and(groups.map(([t, l]) => `${fmt.num(l.length)} ${l.length === 1 ? { Units: 'unit', Equipment: 'piece of equipment', Materia: 'materia', Espers: 'esper', 'Vision cards': 'vision card' }[t] : t === 'Equipment' ? 'pieces of equipment' : t.toLowerCase()}`)); };
  const usual = new Set(vs[0].fx), usualIs = many && all[0].groups.reduce((n, g) => n + g[1].length, 0) > 1;
  const enhance = v => { // what each step makes of it: one table, the plain skill first
    const steps = v.up; if (!steps?.length) return null;
    const uniq = u => new Set(u.map(id => ui.shiftOf?.[id] || id)), row = (l, fx, n) => h('tr', h('th', { scope: 'row' }, l), h('td', fx.map(t => h('p', rich(t)))), h('td', n));
    // who can reach a step: the number opens the units under its row (owner, 2026-12-18)
    const trs = steps.flatMap(x => { const n = uniq(x.u), under = h('tr.sk-who', { hidden: true }, h('td', { colspan: '3' }));
      const btn = h('button.sk-whob', { type: 'button', 'aria-expanded': 'false', onclick() {
        const open = under.hidden; under.hidden = !open; btn.setAttribute('aria-expanded', String(open));
        if (open && !under.firstChild.firstChild) under.firstChild.append(h('div.trec-row.skw', byName([...uniq(x.u)].map(id => { const r = ui.rows[id], e = eo.get(id); return r || e ? tile(`#/unit/${id}`, r ? r[at('icon')] : e.icon, r ? r[at('name')] : e.name) : null; })).map(y => y.el)));
      } }, `${fmt.num(n.size)} unit${n.size === 1 ? '' : 's'}`);
      return [row(`+${x.plus}`, x.fx, btn), under]; });
    return [h('h3.sub', 'What enhancing does'), h('p.dim.small', 'Some units can enhance this skill with crysts and Gil. Each step replaces the one before. Tap a number to see which units can reach that step.'),
      h('div.tbl-wrap.sk-up', h('table.tbl.hb-tbl', h('thead', h('tr', h('th', { scope: 'col' }, 'Step'), h('th', { scope: 'col' }, 'What it does then'), h('th', { scope: 'col' }, 'Who can'))), h('tbody', row('Normal', v.fx, ''), ...trs)))];
  };
  const card = (x, i) => { const { v, groups } = x, tone = KIND[v.k][2], differs = many && usualIs && i > 0;
    return h('section.sec.skv', { 'data-tone': tone === 'blue' ? 'cyan' : tone },
      many ? h('h2.skv-t', i === 0 && usualIs ? 'The usual one' : 'A different skill with this name', h('span', `: ${whose(x)}`)) : null,
      h('p.ab-h', many ? img(icon(v.ic, v.k), '', { w: 28, h: 28 }) : null, v.k === 'm' ? typePill({ ...v, type: 'Magic' }, 'violet') : pill(KIND[v.k][1], KIND[v.k][2]), ...hitTags(v), v.mp ? h('span.dim', `${v.mp} MP`) : null),
      v.fx.length ? h('ul.effects', v.fx.map(t => h('li', { 'data-diff': differs && !usual.has(t) ? '1' : null }, rich(t)))) : h('p.dim', 'Its effect text is not in the game data.'),
      differs && v.fx.some(t => !usual.has(t)) && v.fx.some(t => usual.has(t)) ? h('p.dim.small', 'The marked lines are what the usual one doesn\'t have.') : null,
      enhance(v),
      h('h3.sub', many ? 'Who has this one' : 'Who has it'),
      groups[0]?.[0] === 'Units' && v.by.u.some(x => x[1]) ? h('p.dim.small', 'Under each unit: the star and level it learns this at', v.up ? ', and how far it can be enhanced.' : '.') : null,
      groups.map(([t, l]) => [groups.length > 1 ? h('p.skw-l', `${t} (${fmt.num(l.length)})`) : null, h('div.trec-row.skw', fold(l.map(y => y.el), 18, t.toLowerCase()))]));
  };
  const body = h('div'), STEP = 8;
  let shownN = STEP;
  const draw = q => {
    const nq = norm(q), list = all.map((x, i) => [x, i]).filter(([x]) => !nq || x.groups.some(g => g[1].some(t => norm(both(t.name)).includes(nq))));
    body.replaceChildren(...list.slice(0, nq ? 30 : shownN).map(([x, i]) => card({ ...x, groups: groupsOf(x.v) }, i)),
      ...(!list.length ? [h('p.dim', 'Nobody with that name has this skill.')] : !nq && list.length > shownN ? [h('button.more-btn', { type: 'button', onclick() { shownN += 24; draw(''); } }, `Show more (${fmt.num(list.length - shownN)} left)`)] : []));
  };
  // "which one does my unit have?"
  const find = all.length > 2 ? h('input.search-in.local.sk-find', { type: 'search', placeholder: 'Which one does my unit have? Type a name', 'aria-label': 'Find the version a unit or item has', autocomplete: 'off' }) : null;
  if (find) onInput(find, () => draw(find.value));
  draw('');
  return h('div.page',
    h('nav.hb-crumb', { 'aria-label': 'Skills' }, h('a', { href: '#/skills' }, 'Skills'), h('span', ' › '), h('span', nm(name))),
    h('header.hb-hero.sk-hero', img(icon(me?.ic ?? vs[0].ic, vs[0].k), '', { w: 56, h: 56, cls: 'ic' }), h('div', h('p.eyebrow', [...new Set(vs.map(v => KIND[v.k][1]))].join(' · ')), h('h1.name.sm', nm(name)), me ? h('p.hb-sum', 'On ', h('b', whoLine(me.who)), '.') : null)),
    many ? h('div.sk-note', h('p', h('b', `${fmt.num(all.length)} different skills share this name.`), ' Each box below is one of them: whose it is, what it does, and everyone who has that one.'), find) : null,
    body);
}
