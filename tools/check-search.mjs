// check-search.mjs: searches that must keep giving the right results (2026-12-17). Read-only.
//   node tools/check-search.mjs          the fixed cases below, then every unit, vision card and esper by its own name,
//                                        and a sample of items, events, quests and banners
// Runs in tools/check.mjs and before a release. A failure names the search, what it expected and what came first.
import fs from 'node:fs';
import path from 'node:path';
import { search, unpackEntries, norm } from '../site/app/search-index.js';

const DATA = path.resolve(import.meta.dirname, '..', 'site', 'games', 'ffbe', 'data');
const entries = unpackEntries(JSON.parse(fs.readFileSync(path.join(DATA, 'search.json'), 'utf8')), '');
const ui = JSON.parse(fs.readFileSync(path.join(DATA, 'units.json'), 'utf8'));
const listed = new Set(entries.filter(e => e.type === 'Unit').map(e => e.id));
const unitName = id => ui.rows[id]?.[ui.fields.indexOf('name')];
const fails = [];
const top = (q, n) => search(entries, q).slice(0, n).map(r => r.entry);
const show = (q, n = 5) => top(q, n).map(e => `${e.type}: ${e.name}`).join(' | ');

/* ---------- fixed cases: what readers type ---------- */
// every listed unit whose name has the word, before any other kind
const family = (word, min) => {
  const want = [...listed].filter(id => new RegExp(`\\b${word}\\b`, 'i').test(unitName(id) || ''));
  const res = search(entries, word);
  const firstOther = res.findIndex(r => r.entry.type !== 'Unit');
  const ranks = want.map(id => res.findIndex(r => r.entry.id === id));
  const late = want.filter((id, i) => ranks[i] < 0 || (firstOther >= 0 && ranks[i] > firstOther));
  if (want.length < min) fails.push(`"${word}": only ${want.length} units have the name (expected ${min}+)`);
  if (late.length) fails.push(`"${word}": ${late.length} of ${want.length} units come after another kind or are missing: ${late.slice(0, 5).map(unitName).join(', ')}`);
};
family('rain', 20); family('lasswell', 15); family('fina', 20); family('sakura', 4);

const CASES = [
  // [search, name that must be in the first n, n, type]
  ['rain', 'Rain', 1, 'Unit'],
  ['lasswell', 'Lasswell', 1, 'Unit'],
  ['cg rain', 'Aldore King Rain', 3, 'Unit'],
  ['nv rain', 'Rain -Neo Vision-', 3, 'Unit'],
  ['sdf', 'Seabreeze Dark Fina', 3, 'Unit'],
  ['majin fina', 'Dark Fina', 3, 'Unit'],
  ['rian', 'Rain', 5, 'Unit'], // a typo still finds him
  ['レイン', 'Rain', 3, 'Unit'], // his Japanese name
  ['shining nova', 'Rain', 8, 'Unit'], // his Limit Burst
  ['excalibur', 'Excalibur', 3, null],
  ['bahamut', 'Bahamut', 3, 'Esper'],
  ['azure pearl', 'Azure Pearl', 3, null],
  ['sephiroth', 'A Battle between 1-C SOLDIERs', 1e9, 'Event'], // a boss finds its event (after his units and gear)
  ['xmas', 'Christmas Thief Xon', 12, 'Unit'], // a word that means the same (tools/unit-aliases.json words)
];
for (const [q, name, n, type] of CASES) {
  const hit = top(q, n).some(e => e.name === name && (!type || e.type === type));
  if (!hit) fails.push(`"${q}": expected ${type || 'any'} "${name}" in the first ${n}; got ${show(q)}`);
}
// noise that must stay out
for (const [q, bad] of [['rain', 'Kain'], ['rain', 'Ruin Explorer Nora']]) if (search(entries, q).some(r => r.entry.name === bad)) fails.push(`"${q}" brings "${bad}" (a close spelling while exact matches exist)`);

/* ---------- everything is found by its own name ---------- */
// within the first (entries with the same name + 3): same-named items and banners are fine side by side
const sameName = new Map();
for (const e of entries) { const k = norm(e.name); sameName.set(k, (sameName.get(k) || 0) + 1); }
let rnd = 7; const rand = () => (rnd = (rnd * 48271) % 2147483647) / 2147483647; // the same sample every run
const pick = entries.filter(e => ['Unit', 'Vision Card', 'Esper'].includes(e.type) || rand() < 0.03);
let missed = 0;
const t0 = Date.now();
for (const e of pick) {
  const k = norm(e.name);
  if (!k) continue;
  const lim = sameName.get(k) + 3;
  if (!top(e.name, lim).includes(e)) { if (++missed <= 15) fails.push(`own name: ${e.type} "${e.name}" is not in the first ${lim}; got ${show(e.name, 3)}`); }
}
if (missed > 15) fails.push(`own name: ${missed - 15} more`);
const ms = (Date.now() - t0) / pick.length;
if (ms > 60) fails.push(`one search takes ${ms.toFixed(0)} ms on average (limit 60)`);

// the Items page: searching by what an item does (site/app/itemfx.js, 2026-12-18). Each result is held against the item's own file
{
  const { readTags, matcher, norm: n2 } = await import('../site/app/itemfx.js'), J = f => JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8')), X = readTags(J('item-tags.json')), ix = J('items.json');
  const all = Object.entries(ix.rows).map(([key, r]) => ({ key, name: r[0], text: n2(`${r[0]} ${r[3]} ${r[2]}`), type: r[3] }));
  const find = q => { const t = matcher(X, q); return all.filter(r => t(r.key, r.text)); }, body = k => JSON.stringify(J(`items/${k}.json`));
  const all8 = /all elements/, fire = find('fire resistance');
  if (fire.length < 300) fails.push(`items "fire resistance": only ${fire.length}`);
  for (const r of fire.filter((_, i) => i % 9 === 0)) { const b = body(r.key); if (!/Fire/.test(b) && !all8.test(b)) fails.push(`items "fire resistance": ${r.name} has nothing about fire`); }
  const both = find('fire resistance water resistance'); if (!both.length || both.some(r => !fire.includes(r))) fails.push('items "fire resistance water resistance": not a part of "fire resistance"');
  const ls = find('light shield fire res'); if (!ls.length || ls.some(r => r.type !== 'Light Shield')) fails.push('items "light shield fire res": another type came through');
  for (const [q, name] of [['dual wield', 'Genji Glove'], ['genji glove', 'Genji Glove'], ['potion', 'Potion'], ['tdh', 'Mallet of Chronos'], ['dragon slayer', 'Astraeus Arm+'], ['fir', 'Fire Resistance +20%']]) if (!find(q).some(r => r.name === name)) fails.push(`items "${q}": no ${name}`);
  // one- and two-handed weapons, and the weapon boosts by the names players use (a reader, 2026-12-19: "double hand" found 18)
  const hands = k => J(`items/${k}.json`).equip?.twoHanded, weapons = all.filter(r => ix.rows[r.key][2] === 'Weapon'), two = weapons.filter(r => hands(r.key)), keys = l => new Set(l.map(r => r.key));
  for (const [qs, want] of [[['two-handed', '2h', 'double handed', 'dual handed'], two], [['one-handed', 'single hand', '1h'], weapons.filter(r => !hands(r.key))]]) for (const q of qs) { const got = keys(find(q)), miss = want.filter(r => !got.has(r.key)); if (!want.length || miss.length) fails.push(`items "${q}": ${miss.length} of ${want.length} weapons missing`); }
  const dh = keys(find('double hand')), tdh = find('tdh'); if (two.some(r => !dh.has(r.key)) || tdh.some(r => !dh.has(r.key))) fails.push('items "double hand": not every two-handed weapon and every True Doublehand boost');
  if (tdh.length !== find('true double hand').length || tdh.length < 400) fails.push(`items "tdh": ${tdh.length}`);
  for (const r of find('true dual wield atk')) if (!/equipment [^"]*ATK[^"]* when armed with two weapons/.test(body(r.key))) fails.push(`items "true dual wield atk": ${r.name} has no such boost`);
}

// the Vision Cards page, by effect (data/visioncard-tags.json): each result against the card's own text, both ways
{
  const { readTags, finder } = await import('../site/app/itemfx.js'), J = f => JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8')), X = readTags(J('visioncard-tags.json')), ids = Object.keys(J('visioncards.json').rows);
  const text = new Map(ids.map(id => [id, (J(`visioncards/${id}.json`).skills || []).flatMap(s => s.effects || [])]));
  for (const [q, re] of [['fire resistance', /^(?!.*(?:Decrease|Reduce)).*(?:\bfire\b.*resistance|resistance to [^%]*\bFire\b|all elements)/i], ['lb damage', /Increase LB damage/], ['tdw', /equipment .*(?:dual wielding|two weapons)/], ['tdh', /equipment .*(?:single wielding|armed with a single)/], ['dragon killer', /damage against[^(%]*dragon/i]]) {
    const F = finder(X, { q }, []), got = new Set(ids.filter(id => F.test(id, '')));
    const want = ids.filter(id => text.get(id).some(t => re.test(t) && !/ for \d+ turns?/.test(t))), miss = want.filter(id => !got.has(id)), extra = [...got].filter(id => !want.includes(id));
    if (!want.length || miss.length || extra.length) fails.push(`vision cards "${q}": ${got.size} found, ${want.length} have it; missing ${miss.slice(0, 4)}, extra ${extra.slice(0, 4)}`);
  }
}

// the Skills page (data/skills.json, data/skills/): everyone listed under a skill really has it, and nobody with it is left out
{
  const { readTags, matcher, norm: n2 } = await import('../site/app/itemfx.js'), { skillBucket } = await import('../site/app/skillkey.js'), J = f => JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8')), S = J('skills.json');
  const file = new Map(), versions = name => { const b = String(skillBucket(name)).padStart(3, '0'); if (!file.has(b)) file.set(b, J(`skills/${b}.json`)); return file.get(b)[name]; };
  const src = { u: id => (id.startsWith('eo-') ? `offline/units/${id.slice(3)}` : `units/${id}`), e: k => `items/${k}`, m: k => `items/${k}`, s: id => `espers/${id}`, v: id => `visioncards/${id}` };
  // the pictures: each element's everyday spells have that element's, and every picture named exists (Thundaga had Fira's, 2026-12-18)
  for (const [n, ic] of [['Thundaga', '20'], ['Firaga', '21'], ['Blizzaga', '22'], ['Waterga', '23'], ['Aeroga', '25'], ['Darkga', '26'], ['Curaja', '4'], ['Dual Wield', '72']]) { const r = S.rows.find(x => x[0] === n); if (r?.[2] !== ic) fails.push(`skill "${n}" has picture ${r?.[2]}, not ${ic}`); }
  { const art = new Set(fs.readdirSync(path.join(DATA, '..', 'assets', 'icons'))), gone = new Set(S.rows.map(r => r[2]).filter(x => x && !art.has(`cdn-${/^\d+$/.test(x) ? `ability_${x}` : x}.png`))); if (gone.size) fails.push(`skill pictures missing: ${[...gone].slice(0, 5).join(', ')}`); }
  // an enhancement step is part of its skill, not another skill: Thundaga is the spell and one unit's attack
  if (versions('Thundaga')?.length !== 2 || versions('Thundaga')[0].up?.length !== 3) fails.push('skill "Thundaga": its versions are wrong');
  let bad = 0; S.rows.forEach((r, i) => { if (i % 60) return; const vs = versions(r[0]); if (!vs) { if (bad++ < 5) fails.push(`skill "${r[0]}" has no detail`); return; }
    for (const v of vs) for (const [k, l] of Object.entries(v.by)) for (const [id] of l.slice(0, 3)) { const t = fs.readFileSync(path.join(DATA, `${src[k](id)}.json`), 'utf8'); if (!t.includes(JSON.stringify(r[0]).slice(1, -1)) && bad++ < 5) fails.push(`skill "${r[0]}": ${k} ${id} doesn't have it`); } });
  const units = fs.readdirSync(path.join(DATA, 'units')).filter((_, i) => i % 40 === 0), copies = new Set(J('units.json').copies || []); // the other way round
  for (const f of units) { const u = J(`units/${f}`); if (copies.has(u.id)) continue; for (const k of u.skills || []) if (k.effects?.length && !(versions(k.name) || []).some(v => v.by.u?.some(x => x[0] === u.id)) && bad++ < 5) fails.push(`skill "${k.name}": ${u.name} is left out`); }
  const X = readTags({ groups: S.groups, tags: S.tags, rows: Object.fromEntries(S.rows.map((r, i) => [i, r[3]]).filter(r => r[1])), names: {} }), find = q => { const t = matcher(X, q); return S.rows.filter((r, i) => t(String(i), n2(r[0]))).map(r => r[0]); };
  for (const [q, name] of [['dual wield', 'Dual Wield'], ['fire imperil', 'Firaga Blade'], ['curaja', 'Curaja'], ['reraise', null], ['dragon killer', 'Dragon Killer'], ['lb damage', null]]) { const l = find(q); if (!l.length || (name && S.rows.some(r => r[0] === name) && !l.includes(name) && q === name.toLowerCase())) fails.push(`skills "${q}": ${l.length} found${name ? `, no ${name}` : ''}`); }
}

const kinds = Object.entries(entries.reduce((o, e) => ((o[e.type] = (o[e.type] || 0) + 1), o), {})).map(([k, v]) => `${k} ${v}`).join(', ');
console.log(`search: ${entries.length} entries (${kinds}); ${CASES.length + 6} fixed cases, ${pick.length} names searched, ${ms.toFixed(1)} ms a search`);
if (fails.length) { console.log(`${fails.length} problem(s):\n  ${fails.join('\n  ')}`); process.exit(1); }
console.log('search: all good');
