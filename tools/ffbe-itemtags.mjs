// ffbe-itemtags.mjs: data/item-tags.json, what every item, equipment and materia does as short tags with amounts, for the
// search and the filters of the Items page (owner, 2026-12-18: "search for fire resistance"), and data/visioncard-tags.json, the
// same for the vision cards at their last level (owner, 2026-12-19).
//   groups: [[id, label]]   tags: [[group, label, unit, other words people type]]
//   rows: { key: "tag:amount tag tag:amount*" } (* = only under a condition, ! = only for some units)   names: { key: "ability|passive names it grants" }
// Read from data/items/*.json and data/visioncards/*.json; run after the texts are final (jptext, tidy-text).   node tools/ffbe-itemtags.mjs [-v]
import fs from 'node:fs';
import path from 'node:path';
import { tagger } from './effect-tags.mjs';

const DATA = path.resolve(import.meta.dirname, '..', 'site', 'games', 'ffbe', 'data'), V = process.argv.includes('-v');
const T = tagger(), { tags, groups, E, fx, ail, cap, passive, active } = T;
const rows = {}, names = {}, missed = new Map();
const miss = (t, key) => { const k = t.replace(/\d+(\.\d+)?/g, 'N'); const o = missed.get(k) || [0, t, key]; o[0]++; missed.set(k, o); };
for (const f of fs.readdirSync(path.join(DATA, 'items')).sort()) {
  const d = JSON.parse(fs.readFileSync(path.join(DATA, 'items', f), 'utf8'));
  T.start();
  /* the piece itself */
  const st = d.equip?.stats || {};
  for (const [e, v] of Object.entries(st.element_resist || {})) E('elres', `${cap(e)} resistance`, +v);
  for (const [a, v] of Object.entries(st.status_resist || {})) E('ailres', `${ail(cap(a))} resistance`, +v);
  for (const e of [].concat(st.element_inflict || [])) E('el', `${cap(e)} element`);
  for (const [a, v] of Object.entries(st.status_inflict || {})) fx(`Inflicts ${ail(cap(a)).toLowerCase()}`, +v, '%', `${ail(cap(a))} on hit`);
  if (d.equip?.slot === 'Weapon' || d.category === 'Weapon') E('hand', d.equip.twoHanded ? 'Two-handed weapon' : 'One-handed weapon');
  const worn = d.kind === 'equip' || d.kind === 'materia';
  for (const t of d.effects || []) if (!(worn ? passive(t) || active(t) : active(t) || /^Grant|^No effect/.test(t))) miss(t, d.key);
  for (const g of d.grants || []) { T.onlySome(g.req && String(g.req)); for (const t of g.effects || []) if (!(g.type === 'Passive' ? passive(t) || active(t) : active(t) || passive(t))) miss(t, d.key); } T.onlySome('');
  const gn = [...new Set((d.grants || []).map(g => g.name).filter(n => n && n !== d.name))]; if (gn.length) names[d.key] = gn.join('|');
  const r = T.finish();
  if (r) rows[d.key] = r;
}
const text = JSON.stringify({ about: 'What items do, as tags with amounts. Built by tools/ffbe-itemtags.mjs.', groups, tags, rows, names });
fs.writeFileSync(path.join(DATA, 'item-tags.json'), text);
/* the vision cards: every ability, as at the card's last level */
{
  const T = tagger(), rows = {}, names = {}; let n = 0;
  for (const f of fs.readdirSync(path.join(DATA, 'visioncards')).sort()) {
    const d = JSON.parse(fs.readFileSync(path.join(DATA, 'visioncards', f), 'utf8')); T.start();
    for (const s of d.skills || []) { const act = (s.effects || []).some(t => /cooldown|Cost: \d+ MP/.test(t)); for (const t of s.effects || []) if (!T.vision(t, act)) { miss(t, `vc ${d.id}`); n++; } }
    const r = T.finish(); if (r) rows[d.id] = r;
    const sn = [...new Set((d.skills || []).map(s => s.name).filter(x => x && x !== d.name))]; if (sn.length) names[d.id] = sn.join('|');
  }
  fs.writeFileSync(path.join(DATA, 'visioncard-tags.json'), JSON.stringify({ about: 'What vision cards do, as tags with amounts. Built by tools/ffbe-itemtags.mjs.', groups: T.groups, tags: T.tags, rows, names }));
  console.log(`vision card tags: on ${Object.keys(rows).length} cards; ${n} effect lines not tagged`);
}
const n = [...missed.values()].reduce((a, x) => a + x[0], 0);
console.log(`item tags: ${tags.length} tags on ${Object.keys(rows).length} items, ${(text.length / 1024).toFixed(0)} KB; ${n} effect lines (${missed.size} wordings) not tagged`);
if (V) { for (const x of [...missed.values()].sort((a, b) => b[0] - a[0]).slice(0, 60)) console.log(x[0], x[2], x[1].slice(0, 170)); const c = new Map(); for (const r of Object.values(rows)) for (const t of r.split(' ')) { const id = parseInt(t, 10); c.set(id, (c.get(id) || 0) + 1); } console.log(tags.map((t, i) => `${t[0]}:${t[1]}=${c.get(i) || 0}`).join(' | ')); }
