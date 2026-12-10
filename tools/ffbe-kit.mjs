// ffbe-kit.mjs: kit tags for every unit, so the Units list can find "blue mages", fire attackers, dual wielders...
//
// Reads the built unit files (site/games/ffbe/data/units/<id>.json: skills, limit bursts, enhancements, chain
// families, equipment types) and the datamines' magic affinity (tools/cache/datamine/{gl,jp}/units.json: each
// entry's [white, black, green, blue] magic levels) plus skills_magic.json (which school each spell belongs to).
//
// Writes:
//   data/units.json            'elements' (game.json ids of the elements it deals damage with) and 'kit' (numbers into the
//                              top-level 'kitTags' list: "group|value", e.g. "magic|Blue Magic" (the game's own wording: a magic type with a level), "trait|Dual Wield")
//   data/units/<id>.json       'kit': { magic: { White: 8, Blue: 5 }, elements, imbue, imperil, killers: [[race, %]],
//                              traits } for the unit page (a unit's kit includes its Brave Shift form's)
//   data/units.json 'shiftOf'  { Brave Shift form id: its unit's id }: lists leave those forms out, and their
//                              address opens the unit's page with the Normal / Brave Shift switch on Brave Shift
// Run after the units build and the team build's tags step (both rewrite units.json):
//   items -> units -> offline -> extras -> team -> jptext -> kit -> save -> search
// usage: node tools/ffbe-kit.mjs      (node:22-alpine, from the project folder)
import fs from 'node:fs';
import path from 'node:path';

const DATA = path.join('site', 'games', 'ffbe', 'data');
const DM = path.join('tools', 'cache', 'datamine');
const read = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const readOpt = f => (fs.existsSync(f) ? read(f) : {});

const ELEMENTS = ['Fire', 'Ice', 'Lightning', 'Water', 'Wind', 'Earth', 'Light', 'Dark'];
const SCHOOLS = ['White', 'Black', 'Green', 'Blue'];
const elementsIn = s => (/\ball elements\b/i.test(s) ? [...ELEMENTS] : ELEMENTS.filter(e => new RegExp(`\\b${e}\\b`, 'i').test(s)));

/* ---------- magic: affinity per entry, and spells the unit learns ---------- */
const dmUnits = { ...readOpt(path.join(DM, 'jp', 'units.json')), ...readOpt(path.join(DM, 'gl', 'units.json')) };
const spellSchool = new Map();
for (const f of [path.join(DM, 'jp', 'skills_magic.json'), path.join(DM, 'gl', 'skills_magic.json')]) {
  for (const [id, s] of Object.entries(readOpt(f))) if (SCHOOLS.includes(s.magic_type)) { spellSchool.set(id, s.magic_type); if (s.name) spellSchool.set('n:' + s.name, s.magic_type); }
}
// unit pages show Japan-only spells by their English names (tools/ffbe-jptext.mjs): know those names too
for (const [jp, en] of Object.entries(readOpt(path.join('tools', 'cache', 'offline', 'jp-en-names.json')))) { const t = spellSchool.get('n:' + jp); if (t && !spellSchool.has('n:' + en)) spellSchool.set('n:' + en, t); }
// every datamine entry id -> its unit, so forms (NV, Brave Shift) find their record too
const entryOwner = new Map();
for (const [uid, u] of Object.entries(dmUnits)) for (const eid of Object.keys(u.entries || {})) entryOwner.set(eid, uid);

function magicOf(id, u) {
  const lv = {};
  const rec = dmUnits[id] || dmUnits[entryOwner.get(id)];
  for (const e of Object.values(rec?.entries || {})) (e.magic_affinity || []).forEach((n, i) => { if (n > 0) lv[SCHOOLS[i]] = Math.max(lv[SCHOOLS[i]] || 0, n); });
  // spells it learns count too (a unit can learn a blue spell without a blue affinity level)
  const learnt = new Set();
  for (const s of rec?.skills || []) { const t = spellSchool.get(String(s.id)); if (t) learnt.add(t); }
  for (const s of u.skills || []) if (s.type === 'Magic') { const t = spellSchool.get('n:' + s.name); if (t) learnt.add(t); }
  for (const t of learnt) lv[t] ??= 0;
  return lv;
}

/* ---------- everything the unit's kit says, read line by line ---------- */
const TRAITS = [
  ['Dual Wield', /Enable unit to equip two\b/i],
  ['Triplecast', /Triple-cast|\b3-cast\b|cast 3 \w+ (?:magic )?spells|three times in one turn/i],
  ['Dualcast', /Dual-cast|\b2-cast\b|cast 2 \w+ (?:magic )?spells|twice in one turn/i],
  ['Evoker', /summon any esper|Esper summon damage|all summoning damage|\(Evoker\)|evoke damage/i],
  ['Provoke', /Increase chance of being targeted/i],
  ['Evasion', /Dodge \d+ (?:physical|magic)|Evade (?:physical|magic)/i],
  ['Counter', /chance to counter|chance of countering/i],
  ['Auto-Revive', /Auto-revive/i],
  ['Guts', /set HP to \d+%? upon fatal damage/i],
  // "Revive target from KO (100% HP)", "Revive all allies from KO (30% HP)"
  ['Raise', /^Revive [\w ]+ from KO/i],
  // a real cleanse, in battle: "Cure all status effects for all allies", or most ailments at once (not "after battle")
  ['Cleanse', /^Cure (?:all status effects|Poison, Blind, Sleep, Silence)(?!.*after battle)/i],
  ['Hybrid Attacker', /^(?:\[[^\]]*\]\s*)?Hybrid \w* ?damage/i],
];
const RACE = /damage against ([A-Za-z ,]+?) by (\d+)%/i;

function kitOf(id, u) {
  const lines = [];
  for (const s of u.skills || []) for (const e of s.effects || []) lines.push(String(e));
  for (const lb of [u.lb, ...Object.values(u.lbs || {})]) for (const e of lb?.max || []) lines.push(String(e));
  for (const en of u.enhancements || []) for (const st of en.steps || []) if (st.effects) lines.push(String(st.effects));
  const dmg = new Set(), imbue = new Set(), imperil = new Set(), killers = new Map(), traits = new Set();
  for (const raw of lines) {
    const l = raw.replace(/^\[[^\]]*\]\s*/, '');
    // damage: "Physical fire damage (...)", "Magic ice and wind damage (...)"
    const d = l.match(/^(?:Physical|Magic|Hybrid)\s+([a-z ,]+?)\s+damage\b/i);
    if (d) for (const e of elementsIn(d[1])) dmg.add(e);
    // imbue: "Add Fire element (100%) to physical attacks ..."
    if (/^Add .* element/i.test(l)) for (const e of elementsIn(l.split(/element/i)[0])) imbue.add(e);
    // imperil: "Reduce resistance to Light by 130% ..."
    const r = l.match(/^Reduce resistance to (.+?) by \d/i);
    if (r) for (const e of elementsIn(r[1])) imperil.add(e);
    // killers: "Increase physical and magic damage against Humans and Beasts by 200%"
    for (const part of l.split(/(?<=%)\s*(?:,|and)\s*/)) {
      const k = part.match(RACE);
      if (k) for (const race of k[1].split(/\s*(?:,|\band\b)\s*/).map(x => x.trim()).filter(x => /^[A-Z]/.test(x))) killers.set(race, Math.max(killers.get(race) || 0, +k[2]));
    }
    for (const [tag, re] of TRAITS) if (re.test(l)) traits.add(tag);
  }
  if (traits.has('Triplecast')) traits.delete('Dualcast');
  if (u.shift || u.shiftOf) traits.add('Brave Shift');
  return {
    magic: magicOf(id, u),
    elements: ELEMENTS.filter(e => dmg.has(e)),
    imbue: ELEMENTS.filter(e => imbue.has(e)),
    imperil: ELEMENTS.filter(e => imperil.has(e)),
    killers: [...killers].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
    traits: [...traits].sort(),
  };
}

/* ---------- write ---------- */
const idx = read(path.join(DATA, 'units.json'));
if (!idx.fields.includes('kit')) idx.fields.push('kit');
const at = k => idx.fields.indexOf(k);
const names = [], code = new Map();
const tagNo = t => { if (!code.has(t)) { code.set(t, names.length); names.push(t); } return code.get(t); };
const tally = new Map();
let n = 0, listed = 0;
// pass 1: every unit's own kit
const units = new Map();
for (const id of Object.keys(idx.rows)) {
  const f = path.join(DATA, 'units', id + '.json');
  if (fs.existsSync(f)) { const u = read(f); units.set(id, { f, u, own: kitOf(id, u) }); }
}
// Brave Shift forms are listed under their unit only (the site hides them from lists and opens their unit's page),
// so a unit's tags cover its Brave Shift side too (following the chain: Duran and Angela have base -> shift -> shift).
const mergeKit = (a, b) => ({
  magic: Object.fromEntries(SCHOOLS.filter(s => s in a.magic || s in b.magic).map(s => [s, Math.max(a.magic[s] || 0, b.magic[s] || 0)])),
  elements: ELEMENTS.filter(e => a.elements.includes(e) || b.elements.includes(e)),
  imbue: ELEMENTS.filter(e => a.imbue.includes(e) || b.imbue.includes(e)),
  imperil: ELEMENTS.filter(e => a.imperil.includes(e) || b.imperil.includes(e)),
  killers: [...[...a.killers, ...b.killers].reduce((m, [r, p]) => m.set(r, Math.max(m.get(r) || 0, p)), new Map())].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])),
  traits: [...new Set([...a.traits, ...b.traits])].sort(),
});
idx.shiftOf = {};
for (const [id, x] of units) if (x.u.shiftOf && units.has(x.u.shiftOf)) idx.shiftOf[id] = x.u.shiftOf;
for (const [id, x] of units) {
  let k = x.own, chain = [...(x.u.chain || [])], equip = [...(x.u.equip || [])];
  if (!idx.shiftOf[id]) {
    for (let s = x.u.shift, hops = 0; s && units.has(s) && hops < 3; s = units.get(s).u.shift, hops++) {
      const p = units.get(s);
      k = mergeKit(k, p.own);
      chain = [...new Set([...chain, ...(p.u.chain || [])])];
      equip = [...new Set([...equip, ...(p.u.equip || [])])];
    }
  }
  x.kit = k; x.chain = chain; x.equip = equip;
}
// pass 2: write
for (const [id, x] of units) {
  const { f, u, kit: k } = x;
  u.kit = k;
  fs.writeFileSync(f, JSON.stringify(u));
  const tags = [
    ...Object.keys(k.magic).map(s => `magic|${s} Magic`),
    ...k.traits.map(t => `trait|${t}`),
    ...k.imbue.map(e => `imbue|${e}`),
    ...k.imperil.map(e => `imperil|${e}`),
    ...k.killers.map(([r]) => `killer|${r}`),
    ...x.chain.map(c => `chain|${c}`),
    ...x.equip.map(e => `equip|${e}`),
  ];
  // counts are of the units the site lists (Brave Shift forms are not)
  if (!idx.shiftOf[id]) { listed++; for (const t of [...tags, ...k.elements.map(e => 'element|' + e)]) tally.set(t, (tally.get(t) || 0) + 1); }
  const row = idx.rows[id];
  row[at('elements')] = k.elements.map(e => e.toLowerCase()); // the index keeps game.json element ids (fire, ice…)
  row[at('kit')] = tags.map(tagNo);
  n++;
}
idx.kitTags = names;
fs.writeFileSync(path.join(DATA, 'units.json'), JSON.stringify(idx));
const show = g => [...tally].filter(([t]) => t.startsWith(g + '|')).sort((a, b) => b[1] - a[1]).map(([t, c]) => `${t.split('|')[1]} ${c}`).join(', ');
console.log(`kit: ${n} units (${listed} listed, ${Object.keys(idx.shiftOf).length} Brave Shift forms under their unit), ${names.length} distinct tags`);
for (const g of ['element', 'magic', 'trait', 'imbue', 'imperil', 'killer']) console.log(`  ${g}: ${show(g)}`);
console.log(`  chain families: ${new Set([...tally.keys()].filter(t => t.startsWith('chain|'))).size}, equipment types: ${new Set([...tally.keys()].filter(t => t.startsWith('equip|'))).size}`);
