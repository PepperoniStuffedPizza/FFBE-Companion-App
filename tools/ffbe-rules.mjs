// ffbe-rules.mjs: data/party-rules.json, which units a quest lets into the party (owner, 2026-12-17), from the game's own tables:
//   F_RULE_MST (the rules), F_MISSION_MST (the rule each quest has), F_UNIT_MST (each unit's series, game and categories)
//   in tools/cache/offline/text and packs; eo-update.mjs keeps every table there current.
//   rules: { id: { say, only?, need?, ban?, banVc?, nv?, nodup?, fixed?, friend? } }
//     only  one of these must fit every unit: { u: [unit ids] } { t: [games] } { c: [categories] } { r: base rarity }
//     need  [unit ids] that must be in the party, one list per demand     ban / banVc  unit and vision card ids kept out
//     nv 1  at least one Neo Vision unit   nodup 1  no two of the same unit   friend 1  the friend counts too   fixed 1  the game picks the party
//   units: { id: [game, categories at its top form, base rarity, { rarity: categories } where a lower star has others] }
//   areas: { area: [[mission id, name, rule id]] } for tools/ffbe-team.mjs
// Run after ffbe-offline.mjs, before ffbe-team.mjs.   node tools/ffbe-rules.mjs
// In this repo data/party-rules.json is kept as the other version of the companion built it: this script needs the offline
// app's text tables and packs (tools/cache/offline, tools/exvius-offline.json), which this repo's cache doesn't hold.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..'), DATA = path.join(ROOT, 'site', 'games', 'ffbe', 'data'), OFF = path.join(ROOT, 'tools', 'cache', 'offline'), TXT = path.join(OFF, 'text');
const nd = p => fs.readFileSync(p, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
const json = p => JSON.parse(fs.readFileSync(p, 'utf8'));
const text = (f, re) => new Map(nd(path.join(TXT, f)).map(r => [re.exec(r.key)?.[1], r.v?.[0]]).filter(x => x[0]));
const pin = json(path.join(ROOT, 'tools', 'exvius-offline.json'));

const ui = json(path.join(DATA, 'units.json')), at = k => ui.fields.indexOf(k);
const saveMap = json(path.join(DATA, 'save-map.json')).units || {}; // every game id -> the site's unit
const eo = new Set(fs.existsSync(path.join(DATA, 'offline', 'units.json')) ? Object.keys(json(path.join(DATA, 'offline', 'units.json')).rows || {}) : []);
const recs = nd(path.join(OFF, 'packs', pin.unitTable)), series = new Map(recs.map(r => [r['3HriTp6B'], r.woghJa61]));
const uidOf = id => {
  id = String(id);
  for (const x of [id, series.get(id)]) { if (!x) continue; if (saveMap[x]?.[0]) return saveMap[x][0]; if (ui.rows[x]) return x; if (eo.has(x)) return `eo-${x}`; }
  return null;
};
const nameOf = uid => ui.rows[uid]?.[at('name')] || uid;

/* ---------- units: game, categories, base rarity ---------- */
const units = {}, forms = new Map();
for (const r of recs) { const uid = uidOf(r['3HriTp6B']); if (!uid) continue; if (!forms.has(uid)) forms.set(uid, []); forms.get(uid).push(r); }
const catsOf = r => String(r.GPUkhv72 || '').split(',').filter(x => x && x !== '0').sort().join(',');
for (const [uid, l] of forms) {
  const rar = r => +r['9fW0TePj'] || 0;
  l.sort((a, b) => rar(a) - rar(b) || +a['3HriTp6B'] - +b['3HriTp6B']);
  const top = l.at(-1), all = [...new Set(l.filter(r => rar(r) === rar(top)).flatMap(r => catsOf(r).split(',')))].filter(Boolean).sort().join(',');
  const low = {};
  for (const r of l) if (rar(r) < rar(top) && catsOf(r) !== all) low[rar(r)] = catsOf(r);
  units[uid] = [top.taQ69cIx, all, rar(l[0]), ...(Object.keys(low).length ? [low] : [])];
}
const missing = Object.keys(ui.rows).filter(id => !units[id]);
// a unit the table doesn't have: the game of the other units of its series, and the categories they all have
{
  const by = new Map(), O = at('origin');
  for (const [id, u] of Object.entries(units)) { const o = ui.rows[id]?.[O]; if (o) (by.get(o) || by.set(o, []).get(o)).push(u); }
  for (const id of missing) { const l = by.get(ui.rows[id][O]); if (!l?.length) continue;
    const n = new Map(); for (const u of l) n.set(u[0], (n.get(u[0]) || 0) + 1);
    const t = [...n].sort((a, b) => b[1] - a[1])[0][0], of = l.filter(u => u[0] === t);
    units[id] = [t, of[0][1].split(',').filter(c => of.every(u => u[1].split(',').includes(c))).join(','), parseInt(ui.rows[id][at('rarity')], 10) || 7]; }
}

/* ---------- rules ---------- */
const catName = text('F_TEXT_UNIT_SUB_CATEGORY_NAME.ndjson', /_(\d+)$/), titleName = text('F_TEXT_GAME_TITLE_NAME.ndjson', /_(\d+)$/);
const CATS_MISSING = { 30011014: 'Fullmetal Alchemist' }; // a category the game's English list leaves out (rule 4098 names it)
const catLabel = c => catName.get(c) || CATS_MISSING[c] || `category ${c}`;
// a rule's units by name; a name that several different units share says which it means
const list = (l, w = 'and') => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} ${w} ${l.at(-1)}`);
const names = ids => list([...new Set(ids.map(nameOf))]);
const ORIG = /^100000[1-7]0\d$/; // the story's own Rain, Lasswell, Fina, Nichol, Lid, Sakura, Jake: many later versions share the name
const vcs = json(path.join(DATA, 'visioncards.json')).rows, vcEn = text('F_TEXT_VISION_CARD_NAME.ndjson', /_(\d+)$/); // (our list is still in Japanese when this step runs)
const vcName = v => { const n = vcs[v]?.[0], e = vcEn.get(v); return n && !/[\u3040-\u30ff\u3400-\u9fff]/.test(n) ? n : e || n || 'of that unit'; };
const rules = {}, items = {}, lost = [];
for (const r of nd(path.join(TXT, 'F_RULE_MST.ndjson'))) {
  const o = {}, say = [];
  for (const part of String(r.Pzn5h0Ga || '').split(',')) {
    const [t, a, ...v] = part.split(':');
    const ids = l => { const out = [...new Set(l.map(x => { const u = uidOf(x); if (!u) lost.push(`${r.Nd1B6ioG}: unit ${x}`); return u; }).filter(Boolean))]; return out; };
    if (t === '1001' && a === '1') (o.need ??= []).push(...ids(v).map(u => [u]));
    else if (t === '1001') o.only = { u: ids(v) };
    else if (t === '1002') o.ban = ids([a, ...v]);
    else if (t === '1003') o.only = { t: v };
    else if (t === '1021') o.only = { c: v };
    else if (t === '1013') o.only = { r: +v[0] };
    else if (t === '1015') o.only = { c: v.map(x => `2000000${x}`) }; // a role: its category has the same number
    else if (t === '1014') o.fixed = 1;
    else if (t === '1017') o.nv = 1;
    else if (t === '1018') o.nodup = 1;
    else if (t === '14001') o.ban = [...(o.ban || []), ...ids([a])];
    else if (t === '14002') o.banVc = [...(o.banVc || []), a];
  }
  if (!Object.keys(o).length) continue; // entry items, event points and challenge conditions: nothing about the party
  if (r['76rpk94Z'] === '10' || /同行者込み|including companion/i.test(r.G4L0YIB2 || '')) o.friend = 1;
  if (o.only?.u) {
    const orig = o.only.u.some(u => ORIG.test(u));
    say.push(`Only these units can join: ${names(o.only.u)}${orig && o.only.u.length < 12 ? ` (the original version${o.only.u.length > 1 ? 's' : ''} only)` : ''}.`);
  }
  if (o.only?.t) say.push(`Only units from ${list(o.only.t.map(t => titleName.get(t) || t), 'or')} can join.`);
  if (o.only?.c) say.push(`Only units in the ${list(o.only.c.map(catLabel), 'or')} categor${o.only.c.length > 1 ? 'ies' : 'y'} can join.`);
  if (o.only?.r) say.push(`Only units that start at ${o.only.r}★ can join (awakened is fine).`);
  if (o.need) say.push(`${names(o.need.flat())} must be in the party${o.need.length === 1 && ORIG.test(o.need[0][0]) ? ' (the original version)' : ''}.`);
  if (o.ban) say.push(`${names(o.ban)} can't join.`);
  if (o.banVc) say.push(`The vision card ${list(o.banVc.map(vcName))} can't be equipped.`);
  if (o.nv) say.push('At least one Neo Vision unit must be in the party.');
  if (o.nodup) say.push('No two of the same unit, at any star.');
  if (o.fixed) say.push('The game sets the party for this quest.');
  if (o.friend) say.push('The friend must fit too.');
  rules[r.Nd1B6ioG] = { say: say.join(' '), ...o };
  // the same table says who a piece, or a bonus on it, is for (equipment and materia name rules 7xxx and 8xxx)
  if (o.only) items[r.Nd1B6ioG] = { who: o.only.u ? names(o.only.u) : o.only.t ? `${list(o.only.t.map(t => titleName.get(t) || t), 'or')} units` : o.only.c ? `${list(o.only.c.map(catLabel), 'or')} units` : `${o.only.r}★ starters`, ...o.only };
}

/* ---------- which quests have one ---------- */
const mName = text('F_TEXT_MISSION.ndjson', /NAME_(\d+)$/), dName = text('F_TEXT_DUNGEON_NAME.ndjson', /_(\d+)$/), aName = text('F_TEXT_AREA_NAME.ndjson', /_(\d+)$/);
const CJK = /[\u3040-\u30ff\u3400-\u9fff]/;
const areas = {}, areaNames = {}, used = new Set();
for (const m of nd(path.join(TXT, 'F_MISSION_MST.ndjson'))) {
  const id = m.Kn03YQLk, area = m.uv60hgDW;
  if (!rules[id] || rules[id].fixed) continue; // a party the game sets needs no picking
  used.add(id);
  const own = mName.get(m.qo3PECw6) || (CJK.test(m.G4L0YIB2) ? '' : m.G4L0YIB2), dun = dName.get(m.U9iHsau3) || '';
  (areas[area] ??= []).push([m.qo3PECw6, own && !CJK.test(own) ? own : dun || own, id]);
  if (aName.get(area)) areaNames[area] = aName.get(area);
}
for (const id of Object.keys(rules)) if (!used.has(id)) delete rules[id];
{ // only the item rules some piece names
  const named = new Set(), dir = path.join(DATA, 'items');
  for (const f of fs.readdirSync(dir)) if (/^[em]/.test(f)) for (const m of fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/"req":"r:([\d|]+)"|"requirements":\["RULE",\[?([\d,]+)/g)) for (const x of (m[1] || m[2]).split(/[|,]/)) named.add(x);
  const gone = [...named].filter(x => !items[x]); if (gone.length) console.log(`  item rules not in the table: ${gone.join(', ')}`);
  for (const id of Object.keys(items)) if (!named.has(id)) delete items[id];
}
// the categories and games the rules name, for the page
const cats = { ...Object.fromEntries(catName), ...CATS_MISSING };
const titles = {}; for (const r of Object.values(rules)) for (const t of r.only?.t || []) titles[t] = titleName.get(t) || t;
fs.writeFileSync(path.join(DATA, 'party-rules.json'), JSON.stringify({ about: 'Which units each quest allows, from the game\'s rule tables. Built by tools/ffbe-rules.mjs.', rules, items, cats, titles, areas, areaNames, units }));
const nM = Object.values(areas).reduce((n, l) => n + l.length, 0), lostUsed = lost.filter(x => used.has(x.split(':')[0]));
console.log(`party rules: ${Object.keys(rules).length} rules on ${nM} quests in ${Object.keys(areas).length} places; ${Object.keys(units).length} units tagged, ${missing.length} site units not in the table${missing.length ? ` (${missing.slice(0, 6).map(i => `${i} ${nameOf(i)}`).join(', ')})` : ''}; ${lostUsed.length} rule units unknown${lostUsed.length ? `: ${lostUsed.slice(0, 8).join('; ')}` : ''}`);
const cj = Object.entries(rules).filter(([, r]) => CJK.test(r.say) || /category \d/.test(r.say)); if (cj.length) console.log('  not worded:', cj.map(([i, r]) => `${i} ${r.say}`).join(' | ').slice(0, 900));
