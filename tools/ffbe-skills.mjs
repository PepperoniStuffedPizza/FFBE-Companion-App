// ffbe-skills.mjs: every skill in the game and who has it, for the Skills page (owner, 2026-12-18).
//   data/skills.json        { groups, tags (effect-tags.mjs), kinds, rows: [[name, kinds (letters), icon, "tags", [units, equipment, materia, espers, vision cards], versions, 1 when its amounts differ between versions or enhancement steps]] }
//   data/skills/<nn>.json   { name: [version] }, 128 files by a hash of the name (skillBucket in site/app/skillkey.js)
//     version: one exact set of effects, before enhancing. { k: kind letter, ic: icon, fx: [lines], mp, atk, school, el, up: [{ plus, fx, u: [ids] }] what enhancing makes of it, by: { u: [[id, star, level]], e / m: [[key, req]], s: [[id, star]], v: [[id, level]] } }
// A name with different effects (Triple Ability: 99 of them) is one skill with several versions.
// Run after the texts are final, with ffbe-itemtags.   node tools/ffbe-skills.mjs [-v]
import fs from 'node:fs';
import path from 'node:path';
import { tagger } from './effect-tags.mjs';
import { skillBucket, BUCKETS } from '../site/app/skillkey.js';

const ROOT = path.resolve(import.meta.dirname, '..'), DATA = path.join(ROOT, 'site', 'games', 'ffbe', 'data'), V = process.argv.includes('-v');
const json = p => JSON.parse(fs.readFileSync(path.join(DATA, p), 'utf8')), list = d => (fs.existsSync(path.join(DATA, d)) ? fs.readdirSync(path.join(DATA, d)).filter(f => f.endsWith('.json')).sort() : []);
const KINDS = { a: 'Ability', m: 'Magic', p: 'Passive', l: 'Limit Burst', d: 'Leader skill', t: 'Latent ability' };
const kindOf = t => ({ Active: 'a', Ability: 'a', ability: 'a', Magic: 'm', magic: 'm', Passive: 'p', passive: 'p' }[t] || 'a');

// name -> Map signature -> version. A version is one exact set of effects before enhancing; what enhancing makes of it hangs on it
const skills = new Map();
function add(name, k, rec, from, who) {
  name = String(name || '').trim(); const fx = (rec.effects || []).filter(Boolean);
  if (!name || (!fx.length && k !== 'l')) return null;
  if (!skills.has(name)) skills.set(name, new Map());
  const vs = skills.get(name), sig = fx.join('\n'); // the same effects are the same version, whatever the record calls its kind
  let v = vs.get(sig);
  if (!v) vs.set(sig, v = { k, fx, ks: {}, ics: {}, by: {}, up: new Map() });
  for (const f of ['mp', 'atk', 'school']) if (rec[f] && !v[f]) v[f] = rec[f];
  if (rec.el?.length && !v.el) v.el = rec.el;
  v.ks[k] = (v.ks[k] || 0) + 1; if (rec.ic) v.ics[rec.ic] = (v.ics[rec.ic] || 0) + 1;
  const l = (v.by[from] ??= []); if (who && !l.some(x => x[0] === who[0])) l.push(who);
  return v;
}
const ui = json('units.json'), copies = new Set(ui.copies || []);
const unit = (u, id) => {
  const star = r => { const s = String(r || ''); return /^NV/.test(s) ? s.replace('NV+', 'EX ') : s ? `${s}★` : ''; };
  const mine = new Map(); // this unit's version of each skill
  for (const s of u.skills || []) { const v = add(s.name, kindOf(s.type), s, 'u', [id, star(s.rarity), s.level || 0]); if (v) mine.set(s.name, v); }
  if (u.lb) add(u.lb.name, 'l', { ...u.lb, effects: u.lb.max?.length ? u.lb.max : u.lb.min }, 'u', [id, '', 0]);
  for (const e of u.enhancements || []) {
    // a skill the unit's own lists don't name, with no "was": the version with the same upgrade path, once every unit is read
    if (!mine.get(e.skill) && !e.was?.length) { orphans.push([e, id]); continue; }
    enhance(e, id, mine);
  }
  for (const l of u.latent || []) add(l.name, 't', l, 'u', [id, '', 0]);
  if (u.leader?.effects?.length) add(u.leader.name, 'd', u.leader, 'u', [id, '', 0]);
};
const orphans = [];
const upSig = st => `${st.plus}|${(st.effects || []).filter(Boolean).join('\n')}`;
function enhance(e, id, mine) {
  {
    const v = mine.get(e.skill) || add(e.skill, kindOf(e.type), { effects: e.was?.length ? e.was : e.steps?.[0]?.effects, ic: e.steps?.[0]?.ic }, 'u', [id, '', 0]);
    if (v) for (const st of e.steps || []) { const fx = (st.effects || []).filter(Boolean), sig = `${st.plus}|${fx.join('\n')}`; if (!fx.length) continue; if (!v.up.has(sig)) v.up.set(sig, { plus: st.plus, fx, u: new Set() }); v.up.get(sig).u.add(id); }
  }
}
for (const f of list('units')) { const id = f.slice(0, -5); if (!copies.has(id)) unit(json(`units/${f}`), id); }
for (const f of list('offline/units')) unit(json(`offline/units/${f}`), `eo-${f.slice(0, -5)}`);
for (const [e, id] of orphans) {
  const first = (e.steps || []).find(st => (st.effects || []).some(Boolean));
  const v = first && [...(skills.get(String(e.skill).trim())?.values() || [])].find(x => x.up.has(upSig(first)));
  if (v) { const l = (v.by.u ??= []); if (!l.some(x => x[0] === id)) l.push([id, '', 0]); enhance(e, id, new Map([[e.skill, v]])); } else enhance(e, id, new Map());
}
for (const f of list('items')) { if (!/^[em]/.test(f)) continue; const d = json(`items/${f}`); for (const g of d.grants || []) add(g.name, kindOf(g.type), g, f[0], [d.key, ...(g.req ? [g.req] : [])]); }
for (const f of list('espers')) { const d = json(`espers/${f}`); for (const n of d.board || []) if (n.skill) add(n.skill.name || n.label, kindOf(n.kind), { ...n.skill, ic: /ability-(\d+)\./.exec(n.skill.icon || '')?.[1] }, 's', [String(d.id), n.star || 1]); }
for (const f of list('visioncards')) { const d = json(`visioncards/${f}`); for (const s of d.skills || []) add(s.name, (s.effects || []).some(t => /cooldown|Cost: \d+ MP/.test(t)) ? 'a' : 'p', s, 'v', [String(d.id), s.level || 1]); }

/* the pictures: the game's own for each version (the record's icon), copied from the content-server dump where the site doesn't have it yet */
const ICONS = path.join(DATA, '..', 'assets', 'icons'), dump = ['x-gl', 'x-jp'].map(d => path.join(ROOT, 'tools', 'cache', 'cdn', d)), noArt = new Map();
const picture = ic => { // "20" -> its file in assets/icons, or null
  const f = /^\d+$/.test(ic) ? `ability_${ic}.png` : `${ic}.png`, to = path.join(ICONS, `cdn-${f}`);
  if (!fs.existsSync(to)) { const src = dump.map(d => path.join(d, f)).find(x => fs.existsSync(x)); if (!src) { noArt.set(ic, (noArt.get(ic) || 0) + 1); return null; } fs.copyFileSync(src, to); }
  return ic;
};
// where our records carry no icon: the game's icon for that skill name, kept from the other version of the companion's build
const NAMED = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'skill-icons.json'), 'utf8'));
const most = o => Object.entries(o).sort((x, y) => y[1] - x[1])[0]?.[0];
const nOf = v => Object.values(v.by).reduce((n, l) => n + l.length, 0);

/* tags, the index, and the detail files */
const T = tagger(), missed = new Map(), rows = [], buckets = Array.from({ length: BUCKETS }, () => ({}));
let versions = 0, holds = 0;
for (const [name, vs] of [...skills].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
  const all = [...vs.values()].sort((a, b) => nOf(b) - nOf(a)); // the one most have comes first
  for (const v of all) {
    v.k = most(v.ks); const ic = Object.entries(v.ics).sort((x, y) => y[1] - x[1]).map(x => picture(x[0])).find(Boolean) || (NAMED[name] && picture(NAMED[name])); if (ic) v.ic = ic;
    const up = [...v.up.values()].sort((x, y) => x.plus - y.plus || y.u.size - x.u.size).map(x => ({ plus: x.plus, fx: x.fx, u: [...x.u] }));
    delete v.ks; delete v.ics; delete v.up; if (up.length) v.up = up;
  }
  // the strongest version counts: the versions are read one by one and each tag keeps its best amount
  const best = new Map();
  for (const { v, fx } of all.flatMap(v => [{ v, fx: v.fx }, ...(v.up || []).map(x => ({ v, fx: x.fx }))])) {
    T.start(); const passive = v.k === 'p' || v.k === 'd' || v.k === 't';
    const vc = Object.keys(v.by).every(k => k === 'v');
    for (const t of fx) { if (!t) continue; if (!(vc ? T.vision(t, !passive) : passive ? T.passive(t) || T.active(t) : T.active(t) || T.passive(t))) { const k = t.replace(/\d+(\.\d+)?/g, 'N'), o = missed.get(k) || [0, t, name]; o[0]++; missed.set(k, o); } }
    for (const x of T.finish().split(' ').filter(Boolean)) { const id = parseInt(x, 10), n = parseFloat(x.split(':')[1]) || 0, c = /[*!]$/.exec(x)?.[0] || '', o = best.get(id); if (!o || n > o[0]) best.set(id, [n, c]); }
  }
  const who = k => new Set(all.flatMap(v => (v.by[k] || []).map(x => (k === 'u' ? ui.shiftOf?.[x[0]] || x[0] : x[0])))).size, // a Brave Shift form is its unit's other side
    counts = ['u', 'e', 'm', 's', 'v'].map(who);
  rows.push([name, [...new Set(all.map(v => v.k))].join(''), all.find(v => v.ic)?.ic || '', [...best].sort((a, b) => a[0] - b[0]).map(([id, [n, c]]) => `${id}${n ? `:${n}` : ''}${c}`).join(' '), counts, all.length, all.length > 1 || all.some(v => v.up) ? 1 : 0]);
  buckets[skillBucket(name)][name] = all; versions += all.length; holds += counts.reduce((a, b) => a + b, 0);
}
const dir = path.join(DATA, 'skills'); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
let big = 0; buckets.forEach((b, i) => { const t = JSON.stringify(b); big = Math.max(big, t.length); fs.writeFileSync(path.join(dir, `${String(i).padStart(3, '0')}.json`), t); });
const text = JSON.stringify({ about: 'Every skill and how many have it. Built by tools/ffbe-skills.mjs; who, in data/skills/.', groups: T.groups, tags: T.tags, kinds: KINDS, rows });
fs.writeFileSync(path.join(DATA, 'skills.json'), text);
const n = [...missed.values()].reduce((a, x) => a + x[0], 0);
console.log(`skills: ${rows.length} (${versions} versions), ${holds} holders; index ${(text.length / 1024).toFixed(0)} KB, largest detail file ${(big / 1024).toFixed(0)} KB; ${T.tags.length} tags, ${rows.filter(r => !r[3]).length} skills without one; ${n} effect lines (${missed.size} wordings) not tagged; icons: ${rows.filter(r => !r[2]).length} skills without, ${noArt.size} pictures not in the dump`);
if (V) for (const x of [...missed.values()].sort((a, b) => b[0] - a[0]).slice(0, 70)) console.log(x[0], x[2], '|', x[1].slice(0, 170));
