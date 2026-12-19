// partyrules.js: who may join the party for a quest (owner, 2026-12-17). The rules are the game's own (data/party-rules.json,
// tools/ffbe-rules.mjs): "only Rain, Lasswell, Fina...", "only FFVII units", "★3 starters", "no two of the same unit", and the
// units and vision cards Dark Visions Abyss bars. Plain functions once loaded; the Team Builder asks them everywhere a unit is chosen.
import { load } from './core.js';

let P;
export const rulesData = () => (P ??= load('data/party-rules.json'));
export const ruleOf = (D, id) => (id && D?.rules?.[id]) || null;

// rank: the star the member is at (7 for Neo Vision), for the units whose categories grow with their stars
const catsAt = (D, id, rank) => { const u = D.units[id]; if (!u) return []; const low = u[3] && rank && u[3][rank]; return (low != null ? low : u[1]).split(','); };
// null when the unit may join, else why not (a few words)
export function barred(D, rule, id, rank) {
  if (!rule) return null;
  if (rule.ban?.includes(id)) return 'Barred from this quest';
  const o = rule.only; if (!o) return null;
  const u = D.units[id];
  if (o.u) return o.u.includes(id) ? null : 'Not one of the units allowed';
  if (!u) return 'Not known if it may join';
  if (o.t) return o.t.includes(u[0]) ? null : `Not from ${o.t.map(t => D.titles[t] || t).join(' or ')}`;
  if (o.c) { const mine = catsAt(D, id, rank); return o.c.some(c => mine.includes(c)) ? null : `Not in ${o.c.map(c => D.cats[c] || c).join(' or ')}`; }
  if (o.r) return u[2] === o.r ? null : `Doesn't start at ${o.r}★`;
  return null;
}
export const rankIn = tier => { const t = String(tier || ''); return t.startsWith('NV') ? 7 : parseInt(t, 10) || 0; };
// what is wrong with a party: [{ m: the member or null, t: the reason }]
export function problems(D, rule, slots, friend) {
  if (!rule) return [];
  const ms = slots.filter(Boolean), out = [];
  for (const m of ms) { const t = barred(D, rule, m.id, rankIn(m.tier)); if (t) out.push({ m, t }); }
  if (friend && rule.friend) { const t = barred(D, rule, friend.id, rankIn(friend.tier)); if (t) out.push({ m: friend, t: `${t} (the friend counts here)` }); }
  for (const need of rule.need || []) if (ms.length && !ms.some(m => need.includes(m.id))) out.push({ m: null, t: 'A unit this quest asks for is missing', need });
  if (rule.nodup) { const seen = new Set(); for (const m of ms) { if (seen.has(m.key)) out.push({ m, t: 'The same unit twice' }); seen.add(m.key); } }
  if (rule.nv && ms.length && !ms.some(m => /^NV/.test(m.tier))) out.push({ m: null, t: 'It needs at least one Neo Vision unit' });
  return out;
}

/* ---------- who a piece of gear, or one bonus on it, is for (gear.json, gear-fx.json and an item's grants name it the same way) ----------
   "" everyone, "u:<unit id>|..." those units, "g:1" / "g:2" men / women, "r:<rule>|..." a group in the game's rule table */
// true, false, or null when the data can't say (4 rules are in no table we have)
export function reqOk(D, req, u) {
  if (!req) return true;
  const v = req.slice(2).split('|');
  if (req[0] === 'u') { const ids = new Set(v); return ids.has(u.id) || (u.forms || []).some(f => ids.has(f.id)) || ids.has(u.shift); }
  if (req[0] === 'g') return u.gender === (v[0] === '1' ? 'Male' : 'Female');
  if (req[0] !== 'r' || !D) return null;
  let unknown = false;
  const me = D.units[u.id], cats = me ? me[1].split(',') : [];
  for (const id of v) { const r = D.items?.[id]; if (!r) { unknown = true; continue; }
    if (r.u?.includes(u.id) || (me && (r.t?.includes(me[0]) || r.c?.some(c => cats.includes(c)) || (r.r && me[2] === r.r)))) return true; }
  return unknown || !me ? null : false;
}
// in words: "FFXV units", "Cloud, Tifa and 3 more"; nameOf(unit id) -> its name or null
export function reqSay(D, req, nameOf, all = false) { // all: every name, however many
  if (!req) return '';
  const v = req.slice(2).split('|');
  if (req[0] === 'g') return v[0] === '1' ? 'men' : 'women';
  if (req[0] === 'r') return v.map(id => D?.items?.[id]?.who || 'a group the data doesn\'t name').join(' or ');
  const n = [...new Set(v.map(nameOf).filter(Boolean))];
  return !n.length ? 'units the companion doesn\'t know' : n.length > 6 && !all ? `${n.slice(0, 5).join(', ')} and ${n.length - 5} more` : n.length > 1 ? `${n.slice(0, -1).join(', ')} and ${n.at(-1)}` : n[0];
}
