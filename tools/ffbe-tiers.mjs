// ffbe-tiers.mjs: data/tiers.json for the Tier List page (#/tiers, site/app/tiers.js; owner, 2026-12-17: "score the units
// from their kits" and show the community lists too).
//   node tools/ffbe-tiers.mjs        run by build.mjs after "team" (it reads data/team-units.json)
//
// Kit score, per unit at its best form (its strongest row in team-units.json, which ffbe-team.mjs reads from the skill text):
//   Damage   the Team Builder's damage power (0-100: strongest skill, era and job), physical or magic, whichever is higher
//   Tank     cover level (the better of physical and magic, good credit for covering both) and mitigation
//   Healer   healing level, then raise and status cures
//   Support  its three best of buffs, breaks, imperils, imbues, mitigation, LB fill, dispels, MP and killers, and how many
//            of them it covers
// Levels are 0-3; a role from levels is 70% the levels and 30% the unit's era (later units carry bigger numbers, as the
// damage power already does). Overall = the best role + 35% of the second + 15% of the third (a unit that does several
// jobs is worth more: the community's S tier is mostly tanks that also heal or mitigate). Tiers by rank among every listed
// unit, ties to the newer unit:
// S top 5%, A the next 12%, B 23%, C 25%, D 20%, F the last 15%; each role view ranks the units that have that role.
// Community: tools/tier-community.json, matched to units by name (spelling slips fixed below; "(MORALE)" is the same unit).
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const DATA = path.join(ROOT, 'site', 'games', 'ffbe', 'data');
const read = p => JSON.parse(fs.readFileSync(p, 'utf8'));

const ui = read(path.join(DATA, 'units.json')), team = read(path.join(DATA, 'team-units.json'));
const F = team.families, at = f => F.indexOf(f), TF = team.fields;
const shift = ui.shiftOf || {}, copies = new Set(ui.copies || []);
const col = k => ui.fields.indexOf(k);
const listed = Object.entries(ui.rows).filter(([id]) => !shift[id] && !copies.has(id));

const T0 = Date.parse('2016-06-30'), T1 = Date.parse('2025-10-31');
const era = d => (d ? Math.max(0, Math.min(1, (Date.parse(d) - T0) / (T1 - T0))) : 0.5);
const fromLevels = (l, e) => (l > 0 ? Math.round(100 * (0.7 * l + 0.3 * e)) : 0);

const rows = {}, scores = [];
for (const [id, r] of listed) {
  const tr = team.rows[id];
  if (!tr?.length) continue;
  // the best of every form: each family's top level, the top damage power
  const lv = f => Math.max(...tr.map(x => +String(x[TF.indexOf('levels')])[at(f)] || 0));
  const dmg = Math.max(...tr.map(x => Math.max(x[TF.indexOf('powP')] || 0, x[TF.indexOf('powM')] || 0)));
  const e = era(r[col('released')] || r[col('releasedJp')]);
  const pt = lv('ptank'), mt = lv('mtank'), mi = lv('mitig');
  const tank = fromLevels((Math.max(pt, mt) * 0.55 + Math.min(pt, mt) * 0.3 + mi * 0.15) / 3, e);
  const rs = [lv('raise'), lv('status')].sort((a, b) => b - a);
  const heal = lv('heal') ? fromLevels((lv('heal') * 0.6 + rs[0] * 0.25 + rs[1] * 0.15) / 3, e) : 0;
  const sv = ['buffs', 'breaks', 'imperil', 'imbue', 'mitig', 'lb', 'dispel', 'mp', 'killers'].map(lv).sort((a, b) => b - a);
  const sup = fromLevels(0.7 * (sv[0] * 0.4 + sv[1] * 0.3 + sv[2] * 0.3) / 3 + 0.3 * sv.reduce((a, b) => a + b, 0) / 27, e);
  const roles = { Damage: dmg, Tank: tank, Healer: heal, Support: sup };
  const top = Object.entries(roles).sort((a, b) => b[1] - a[1]);
  const score = Math.round(top[0][1] + 0.35 * top[1][1] + 0.15 * top[2][1]);
  let gender = null;
  try { gender = read(path.join(DATA, 'units', `${id}.json`)).gender || null; } catch { /* no unit file */ }
  rows[id] = { score, role: top[0][0], dmg, tank, heal, sup, gender, e, gl: r[col('server')] === 'GL' };
  scores.push(score);
}

// tiers by rank: the share of units above each cut
const CUTS = [['S', 0.05], ['A', 0.17], ['B', 0.4], ['C', 0.65], ['D', 0.85], ['F', 1]];
// by rank: sort, ties to the newer unit, then cut at each share
// (among: 'all' units, or Global's only: the community lists rank Global's roster, which ended in October 2024)
const tierBy = (key, gl = false) => {
  const ids = Object.keys(rows).filter(id => rows[id][key] > 0 && (!gl || rows[id].gl)).sort((a, b) => rows[b][key] - rows[a][key] || rows[b].e - rows[a].e);
  const m = new Map(); ids.forEach((id, i) => m.set(id, CUTS.find(([, share]) => (i + 1) / ids.length <= share)[0]));
  return id => m.get(id) || '-';
};
const overall = tierBy('score'), overallGL = tierBy('score', true);
const rankOf = new Map(Object.keys(rows).sort((a, b) => rows[b].score - rows[a].score || rows[b].e - rows[a].e).map((id, i) => [id, i + 1]));
const roleTier = Object.fromEntries(['dmg', 'tank', 'heal', 'sup'].map(k => [k, tierBy(k)])), roleTierGL = Object.fromEntries(['dmg', 'tank', 'heal', 'sup'].map(k => [k, tierBy(k, true)]));

// community lists: names as their pages write them
const norm = s => String(s).toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/\(morale\)/g, '')
  .replace(/\bkatty\b/g, 'katy').replace(/\blaswell\b/g, 'lasswell').replace(/\bgladolius\b/g, 'gladiolus').replace(/\bclout\b/g, 'cloud')
  .replace(/[^a-z0-9]+/g, '');
const byName = new Map();
for (const [id, r] of listed) { const k = norm(r[col('name')]); (byName.get(k) || byName.set(k, []).get(k)).push(id); }
const pick = ids => { const gl = ids.filter(id => ui.rows[id][col('server')] === 'GL'); return gl.length === 1 ? gl[0] : ids.length === 1 ? ids[0] : null; };
const RANK = { S: 0, A: 1, B: 2, C: 3, D: 4, F: 5 };
const comm = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'tier-community.json'), 'utf8'));
const lists = [];
for (const l of comm.lists) {
  const got = new Map(), missed = new Set(), twice = new Set();
  for (const [t, names] of Object.entries(l.tiers)) for (const n of names) {
    const id = pick(byName.get(norm(n)) || []);
    if (!id) { missed.add(n); continue; }
    if (got.has(id) && got.get(id) !== t) twice.add(ui.rows[id][col('name')]);
    if (!got.has(id) || RANK[t] < RANK[got.get(id)]) got.set(id, t); // a unit in two tiers keeps its better one
  }
  for (const [id, t] of got) (rows[id] ??= { score: null }).comm = { ...(rows[id].comm || {}), [l.id]: t };
  lists.push({ id: l.id, name: l.name, url: l.url, date: l.date, note: l.note, matched: got.size, unmatched: [...missed], twice: [...twice] });
  console.log(`community ${l.name}: ${got.size} units matched, ${missed.size} names not matched, ${twice.size} units in two tiers`);
}

const out = {
  about: 'Tier list: a kit score per unit (tools/ffbe-tiers.mjs) and community lists. Rows: [score, tier, role, damage, tank, healer, support, role tiers "dmg tank heal sup", gender, community {list id: tier}, rank, tier among Global units, role tiers among Global units]',
  cuts: CUTS, lists,
  rows: Object.fromEntries(Object.entries(rows).map(([id, x]) => [id, [x.score, x.score == null ? null : overall(id), x.role || null, x.dmg ?? 0, x.tank ?? 0, x.heal ?? 0, x.sup ?? 0,
    ['dmg', 'tank', 'heal', 'sup'].map(k => (x[k] > 0 ? roleTier[k](id) : '-')).join(''), x.gender ?? null, x.comm || null, rankOf.get(id) ?? null,
    x.gl && x.score ? overallGL(id) : null, x.gl ? ['dmg', 'tank', 'heal', 'sup'].map(k => (x[k] > 0 ? roleTierGL[k](id) : '-')).join('') : null]])),
};
fs.writeFileSync(path.join(DATA, 'tiers.json'), JSON.stringify(out));
const count = {}; for (const r of Object.values(out.rows)) if (r[1]) count[r[1]] = (count[r[1]] || 0) + 1;
console.log('tiers: units scored', scores.length, JSON.stringify(count), '· roles', JSON.stringify(Object.values(rows).reduce((m, x) => (x.role && (m[x.role] = (m[x.role] || 0) + 1), m), {})));
