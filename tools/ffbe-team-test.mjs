#!/usr/bin/env node
// Team Builder checks: node tools/ffbe-team-test.mjs [--browser]
//  1. mock units and bosses with known answers, run through the real scoring code of site/app/team.js
//     (its scoring part, everything before "The page", loaded with stubs for the browser modules)
//  2. the built data: missions read from the wiki and the no-magic profiles of every unit form
//  3. with --browser (needs the site on http://localhost:8765, e.g. cd site && python3 -m http.server 8765):
//     the page itself: closest alternatives show the fit you get, Another team never repeats a unit, missions apply
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'site/games/ffbe/data');
let pass = 0, fail = 0;
const test = async (name, fn) => {
  try { await fn(); pass++; console.log(`  ok   ${name}`); } catch (e) { fail++; console.log(`  FAIL ${name}\n       ${String(e.message).split('\n').join('\n       ')}`); }
};
const near = (a, b, msg, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${msg}: got ${a}, want ${b}`);

/* ---------- 1. the scoring code with mock data ---------- */
const src = await fs.readFile(path.join(ROOT, 'site/app/team.js'), 'utf8');
const cut = src.indexOf('/* =========================================================\n   The page');
assert.ok(cut > 0, 'team.js: "The page" marker not found');
const game = JSON.parse(await fs.readFile(path.join(ROOT, 'site/games/ffbe/game.json'), 'utf8'));
const stub = `const G = { cfg: ${JSON.stringify({ team: game.team, elements: game.elements, ailments: game.ailments })} };
const STATS = [], load = async () => null, rows = x => x, h = () => null, img = () => null, fmt = {}, store = { get() {}, set() {} },
  toast = () => {}, search = () => [], cmp = () => 0, section = () => null, why = () => null, pill = () => null, jumpBar = () => null,
  readBox = () => ({ units: {} }), bestForm = () => null, setReserve = () => {}, unitIndex = async () => null, standStage = () => null,
  eventArt = async () => null, artFor = () => null, bannerImg = () => null, readAccount = () => null, scoped = k => k,
  quickTurns = (...a) => globalThis.__quickTurns(...a); // teamgear.js's, set once that module is loaded (gear tests)
`;
const body = src.slice(0, cut).replace(/^import .*$/gm, '');
const tmp = path.join(await fs.mkdtemp(path.join(os.tmpdir(), 'teamtest-')), 'score.mjs');
await fs.writeFile(tmp, `${stub}${body}\nexport { ctxOf, dmgOf, elMult, meet, score, fitPct, autoPick, withMissions, noMagic, nmView, kv };\n`);
const T = await import(pathToFileURL(tmp));

let nid = 0;
// a mock unit: power, damage elements, role levels, what it loses without spells, kit tags, origin
const mk = (name, o = {}) => {
  const lv = Object.fromEntries(game.team.families.map(f => [f.id, 0]));
  Object.assign(lv, o.lv || {});
  const p = { tiers: ['7'], lv, powP: o.powP || 0, powM: o.powM || 0, els: [...(o.elsP || []), ...(o.elsM || [])], imp: o.imp || {}, imb: o.imb || [], kil: {}, own: [],
    ails: [], stats: null, elsP: o.elsP || [], elsM: o.elsM || [], resEl: o.resEl || {}, nm: o.nm || '', sp: /(^|,)_S:1/.test(o.nm || '') };
  return { id: o.id || String(++nid), tier: '7', name, key: name.toLowerCase(), p, pow: Math.max(p.powP, p.powM), u: { name, origin: o.origin || 'FFBE', kit: o.kit || [] } };
};
const boss = (res, hp = 1e9) => ({ name: 'Boss', res, hp });

console.log('1. Scoring with mock units');
const fire = mk('Fire Knight', { powP: 60, elsP: ['fire'] });
const ice = mk('Ice Knight', { powP: 60, elsP: ['ice'] });
const plain = mk('Plain Knight', { powP: 60 });
const dark = mk('Dark Knight', { powP: 60, elsP: ['dark'] });
const multi = mk('Spellblade', { powM: 60, elsM: ['ice', 'fire', 'dark'] });

await test('damage: 100% weak element doubles, 50% resisted halves, no element is unchanged', () => {
  const c = T.ctxOf([], null, [boss({ fire: -100, ice: 50, dark: 'null' })]);
  near(T.dmgOf(fire, c), 120, 'fire vs -100%');
  near(T.dmgOf(ice, c), 30, 'ice vs +50%');
  near(T.dmgOf(plain, c), 60, 'no element');
});
await test('damage: an immune or 120%-resisted element keeps the 30% floor, never negative', () => {
  const c = T.ctxOf([], null, [boss({ dark: 'null', ice: 120 })]);
  near(T.dmgOf(dark, c), 18, 'dark vs null');
  near(T.dmgOf(ice, c), 18, 'ice vs +120%');
});
await test('damage: a unit with several elements uses its best one', () => {
  const c = T.ctxOf([], null, [boss({ fire: -100, ice: 50, dark: 'null' })]);
  near(T.dmgOf(multi, c), 120, 'best of ice / fire / dark');
});
await test('damage: bosses are weighted by HP (900M weak to fire, 100M resisting fire 100%)', () => {
  const c = T.ctxOf([], null, [boss({ fire: -100 }, 9e8), boss({ fire: 100 }, 1e8)]);
  near(c.res.fire, -80, 'weighted fire resistance');
  near(T.dmgOf(fire, c), 108, 'fire damage');
});
await test('damage: a boss with no listed resistances falls back to the weak / avoid needs', () => {
  const c = T.ctxOf([{ k: 'el', el: 'fire', w: 3 }], null, [boss({})]);
  assert.equal(c.res, null);
  near(T.dmgOf(fire, c), 72, 'weak fallback (x1.2)');
  near(T.dmgOf(ice, c), 60, 'neutral fallback');
});
await test('auto-pick: against a fire-weak, ice-resistant boss the fire hitter beats a stronger ice hitter', () => {
  const bigIce = mk('Big Ice', { powP: 80, elsP: ['ice'] });
  const needs = [{ k: 'dmg', w: 3 }];
  const c = T.ctxOf(needs, null, [boss({ fire: -100, ice: 50 })]);
  const r = T.autoPick([null], null, [bigIce, fire], [], needs, c, false);
  assert.equal(r.team[0].name, 'Fire Knight');
});

console.log('   missions');
const base = [{ k: 'dmg', w: 2 }, { k: 'fam', fam: 'lb', min: 1, w: 0.5 }, { k: 'fam', fam: 'raise', min: 1, w: 0.8 }, { k: 'fam', fam: 'mitig', min: 2, w: 2 }, { k: 'fam', fam: 'breaks', min: 2, w: 2 }];
await test('no mission ticked: the needs are left exactly as they are', () => assert.equal(T.withMissions(base, []), base));
await test('turn limit: one "turns" need with the tightest limit ticked, the other needs and the original list untouched', () => {
  const ns = T.withMissions(base, [{ k: 'turns', n: 8, t: 'Clear within 8 turns' }, { k: 'turns', n: 5, t: 'Clear within 5 turns' }]);
  const t = ns.filter(n => n.k === 'turns');
  assert.equal(t.length, 1); assert.equal(t[0].n, 5); assert.match(t[0].why, /Mission: Clear within 5 turns/);
  near(ns.find(n => n.k === 'dmg').w, 2, 'dmg'); near(ns.find(n => n.fam === 'breaks').w, 2, 'breaks');
  assert.equal(base.length, 5, 'original list');
});
await test('No KOs: mitigation x1.3, raise halved', () => {
  const ns = T.withMissions(base, [{ k: 'noko', t: 'No KO' }]);
  near(ns.find(n => n.fam === 'mitig').w, 2.6, 'mitig');
  near(ns.find(n => n.fam === 'raise').w, 0.4, 'raise');
});
await test('limit bursts: "Use a limit burst" raises the LB need, "No limit bursts" removes it', () => {
  near(T.withMissions(base, [{ k: 'lb', n: 1, t: 'Use a limit burst' }]).find(n => n.fam === 'lb').w, 2, 'lb');
  assert.equal(T.withMissions(base, [{ k: 'nolb', t: 'No limit bursts' }]).some(n => n.fam === 'lb'), false);
});
await test('No items: adds a Solid healing need when the fight had none', () => {
  const h = T.withMissions(base, [{ k: 'items', t: 'No items' }]).find(n => n.fam === 'heal');
  assert.ok(h && h.w === 2 && h.min === 2, JSON.stringify(h));
});
await test('Deal fire damage / Use Waterga / Use magic: each becomes a need', () => {
  const ns = T.withMissions(base, [{ k: 'deal', el: 'fire', t: 'Deal fire damage' }, { k: 'has', ids: ['77'], what: 'Waterga', t: 'Use Waterga' }, { k: 'spell', t: 'Use magic' }]);
  assert.ok(ns.some(n => n.k === 'el' && n.el === 'fire'));
  assert.ok(ns.some(n => n.k === 'has' && n.what === 'Waterga'));
  assert.ok(ns.some(n => n.k === 'spell'));
});
await test('"Use Waterga" is met only by a unit that has it', () => {
  const caster = mk('Caster', { id: '77' }), c = T.ctxOf([], null);
  assert.equal(T.meet({ k: 'has', ids: ['77'] }, [fire, caster], c).s, 1);
  assert.equal(T.meet({ k: 'has', ids: ['77'] }, [fire, ice], c).s, 0);
});
await test('"Use magic": a unit with spells or a magic school counts, a pure fighter does not', () => {
  const c = T.ctxOf([], null);
  assert.equal(T.meet({ k: 'spell' }, [fire], c).s, 0);
  assert.equal(T.meet({ k: 'spell' }, [mk('Mage', { nm: '_S:1' })], c).s, 1);
  assert.equal(T.meet({ k: 'spell' }, [mk('Learner', { kit: ['magic|Black'] })], c).s, 1);
});
await test('damage as a team: hitters, an imperiler and an imbuer on one element beat a mix, weakness or not', () => {
  const needs = [{ k: 'dmg', w: 3 }], c = T.ctxOf(needs, null, [{ res: { fire: 0 }, hp: 1 }]);
  const fireA = mk('Fire A', { powP: 80, elsP: ['fire'] }), fireB = mk('Fire B', { powP: 80, elsP: ['fire'] }), windC = mk('Wind C', { powP: 80, elsP: ['wind'] });
  const impF = mk('Fire Imperil', { imp: { fire: 130 } }), impW = mk('Ice Imperil', { imp: { ice: 130 } });
  const aligned = T.meet(needs[0], [fireA, fireB, impF], c).s, mixed = T.meet(needs[0], [fireA, windC, impW], c).s;
  assert.ok(aligned > mixed + 0.05, `aligned ${aligned} vs mixed ${mixed}`);
  const pd = T.partyDmg([fireA, fireB, impF], c);
  assert.equal(T.focusWords(pd, c), '2 hitters · imperil 130% (Fire Imperil)', 'the plan an alternative shows');
  assert.equal(T.focusWords(T.partyDmg([impF], c), c), null, 'no hitter, no plan');
  assert.equal(pd.focus, 'fire'); near(pd.rows[0][1], 80 * (1 + 130 / 200), 'imperil counts half');
  // an imbue lets a physical hitter take the element; a resisted element is left for a better one
  const neutral = mk('Neutral', { powP: 80 }), imbF = mk('Fire Imbuer', { imb: ['fire'], imp: { fire: 100 } });
  const r = T.partyDmg([neutral, imbF], c).rows[0]; assert.equal(r[2], 'fire'); near(r[1], 80 * 1.5);
  const cr = T.ctxOf(needs, null, [{ res: { fire: 100 }, hp: 1 }]);
  assert.equal(T.partyDmg([neutral, mk('Fire Imbuer 2', { imb: ['fire'] })], cr).rows[0][2], null, 'took a resisted imbue over no element');
  // the weakness still counts on top
  const cw = T.ctxOf([{ k: 'el', el: 'fire' }], null, [{ res: { fire: -50 }, hp: 1 }]);
  near(T.partyDmg([fireA], cw).rows[0][1], 80 * 1.5);
});
await test('no friend (only five fight): a fourth and fifth hitter still count in auto-pick, not in the fit %', () => {
  const needs = [{ k: 'dmg', w: 3 }];
  const big = [1, 2, 3].map(i => mk(`Big ${i}`, { powP: 100 }));
  const small = mk('Small Hitter', { powP: 40 }), idle = mk('Idle', {});
  const c5 = Object.assign(T.ctxOf(needs, null), { five: true }), c6 = T.ctxOf(needs, null);
  assert.ok(T.meet(needs[0], [...big, idle], c6).s > 0.85, 'three 100s are near full marks'); // a curve past 0.8 (partyDmg)
  near(T.score([...big, small], needs, c5) - T.score([...big, idle], needs, c5), 3 * 0.04, 'the fourth hitter adds a little');
  near(T.score([...big, small], needs, c6), T.score([...big, idle], needs, c6), 'with a friend coming it adds nothing');
  assert.equal(T.fitPct([...big, small], needs, c5), T.fitPct([...big, idle], needs, c5), 'fit % unchanged');
  const r = T.autoPick([null, null, null, null], null, [idle, ...big, small], [], needs, c5, false);
  assert.ok(r.team.some(m => m.name === 'Small Hitter'), r.team.map(m => m.name).join(', '));
});
await test('roles that don\'t stack: a second mitigator earns nothing, a second healer still earns the backup bonus', () => {
  const c = T.ctxOf([], null);
  const mit = [{ k: 'fam', fam: 'mitig', min: 2, w: 2 }], heal = [{ k: 'fam', fam: 'heal', min: 2, w: 2 }];
  const a = mk('Mitigator A', { lv: { mitig: 3 } }), b = mk('Mitigator B', { lv: { mitig: 3 } }), h1 = mk('Healer A', { lv: { heal: 3 } }), h2 = mk('Healer B', { lv: { heal: 3 } });
  near(T.score([a, b], mit, c) - T.score([a], mit, c), 0, 'second mitigator');
  near(T.score([h1, h2], heal, c) - T.score([h1], heal, c), 0.1, 'second healer (0.05 x weight 2)');
  assert.equal(T.fitPct([h1, h2], heal, c), T.fitPct([h1], heal, c), 'the bonus is never in the fit %');
});
await test('Party of 4 or less: auto-pick fills at most 4 slots, a kept unit included', () => {
  const pool = Array.from({ length: 8 }, (_, i) => mk(`U${i}`, { powP: 40 + i }));
  const r = T.autoPick([null, null, null, null, null], null, pool, [], [{ k: 'dmg', w: 3 }], T.ctxOf([], null), false, 4);
  assert.equal(r.team.filter(Boolean).length, 4);
  const kept = { ...mk('Kept'), pin: true };
  const r2 = T.autoPick([kept, null, null, null, null], null, pool, [], [{ k: 'dmg', w: 3 }], T.ctxOf([], null), false, 4);
  assert.equal(r2.team.filter(Boolean).length, 4);
  assert.equal(r2.team[0].name, 'Kept');
});
await test('No magic: a mage loses its spell damage and water resistance, a fighter is unchanged', () => {
  const mage = mk('Mage', { powM: 90, elsM: ['fire'], lv: { mdps: 3, elres: 2 }, resEl: { water: 50, fire: 30 }, nm: '_S:1,mdps:0,_M:0,~water:0' });
  const v = T.nmView(mage);
  assert.equal(v.p.powM, 0); assert.equal(v.p.lv.mdps, 0); assert.equal(v.pow, 0);
  assert.deepEqual(v.p.resEl, { fire: 30 });
  assert.equal(T.nmView(v), v, 'viewing twice changes nothing');
  assert.equal(T.nmView(fire), fire, 'no spells: same unit');
  assert.equal(mage.p.powM, 90, 'the original unit is untouched');
});
await test('No magic: auto-pick then prefers the fighter over the stronger mage', () => {
  const mage = mk('Mage', { powM: 90, nm: '_S:1,mdps:0,_M:0' });
  const needs = [{ k: 'dmg', w: 3 }];
  assert.equal(T.autoPick([null], null, [mage, plain], [], needs, T.ctxOf(needs, null), false).team[0].name, 'Mage');
  const c = T.ctxOf(needs, null, [], [{ k: 'nomagic', t: 'No magic' }]);
  assert.equal(c.noMag, true);
  assert.equal(T.autoPick([null], null, [mage, plain], [], needs, c, false).team[0].name, 'Plain Knight');
});

await test('cover for the whole party: only a cover for all allies counts when most hits are party-wide', () => {
  const one = mk('One-ally Tank', { lv: { ptank: 3 } }), all = mk('Party Tank', { lv: { ptank: 2 } });
  one.p.party = { ptank: 0, mtank: 0 }; all.p.party = { ptank: 2, mtank: 0 };
  const c = T.ctxOf([], null);
  const wide = { k: 'fam', fam: 'ptank', min: 2, w: 3, party: 1 }, single = { k: 'fam', fam: 'ptank', min: 2, w: 3 };
  assert.equal(T.meet(wide, [one], c).s, 0, 'a one-ally cover does not take party-wide hits');
  assert.ok(T.meet(wide, [all], c).s >= 0.85, 'a cover for all allies does');
  assert.ok(T.meet(single, [one], c).s > T.meet(single, [all], c).s, 'on one target the stronger cover still wins');
});
await test('stop and charm: a need for them is met only by a unit that covers them', () => {
  const cleanser = mk('Cleanser', { lv: { status: 2 } }), guard = mk('Stop Guard', { lv: { status: 1 } });
  guard.p.ails = ['stop', 'charm'];
  const n = { k: 'fam', fam: 'status', min: 2, w: 2, ails: ['stop'] }, c = T.ctxOf([], null);
  assert.ok(T.meet(n, [cleanser, guard], c).s > T.meet(n, [cleanser], c).s, 'the stop guard adds to the cleanser');
});

/* ---------- 1a. the boss reader (tools/ffbe-team.mjs) ---------- */
console.log('   boss attacks');
const W = await import(pathToFileURL(path.join(ROOT, 'tools/ffbe-team.mjs')));
await test('boss reader: {{ms|Name}} keeps the attack name, and usage() weighs attacks by how often they come', () => {
  assert.equal(W.cleanWiki('Every 2 turns: {{ms|Crushing Blow}}'), 'Every 2 turns: Crushing Blow');
  const abil = [
    { name: 'Crushing Blow', effect: 'Physical damage (5x) to one enemy', target: 'ST', atk: 'Physical', element: '' },
    { name: 'Meteor Rain', effect: 'Magic damage (3x) to all enemies', target: 'AoE', atk: 'Magic', element: '' },
    { name: 'Doom Strike', effect: 'Physical damage (4x) to one enemy, ignores cover', target: 'ST', atk: 'Physical', element: '' },
  ];
  const u = W.usage(abil, ['Every 2 turns: Crushing Blow', 'Every 5 turns: Meteor Rain', 'Below 30% HP: Doom Strike']);
  assert.equal(u.order, true, 'the order was read');
  near(u.P.one, 2.5, 'Crushing Blow: half the turns x 5', 1e-9);
  near(u.M.all, 3.6, 'Meteor Rain: a fifth of the turns x 3 x 6 allies', 1e-9);
  near(u.P.open, 2, 'Doom Strike ignores cover: below 30% HP is taken as half the turns x 4', 1e-9);
  const none = W.usage(abil, []);
  assert.equal(none.order, false, 'no order: each attack counts once');
});

/* ---------- 1b. the gear suggestions with mock items ---------- */
console.log('   gear');
const gsrc = (await fs.readFile(path.join(ROOT, 'site/app/teamgear.js'), 'utf8')).replace(/^import .*$/gm, '');
const gtmp = path.join(path.dirname(tmp), 'gear.mjs');
await fs.writeFile(gtmp, `const G = { cfg: ${JSON.stringify({ elements: game.elements, ailments: game.ailments })} };
const load = async () => null, h = () => null, fmt = { num: String, date: String }, itemIcon = () => null;
${gsrc}`);
const Gr = await import(pathToFileURL(gtmp));
let gid = 0;
// a mock item: slot, type, stats [HP, MP, ATK, DEF, MAG, SPR], effects, elements, date, flags
const gi = (name, slot, type, o = {}) => ({ key: `g${++gid}`, name, slot, type, icon: '', date: o.date || '2018-01-01', est: false, st: o.st || [0, 0, 0, 0, 0, 0],
  els: o.els || [], fx: o.fx || {}, who: o.who ? new Set(o.who) : null, two: !!o.two, uniq: !!o.uniq, dw: !!o.dw, fam: Gr.famOf(name, !!o.uniq) });
const hitter = (o = {}) => { const m = mk(o.name || 'Swordsman', { powP: 80, lv: { pdps: 3 }, kit: ['equip|Sword', 'equip|Katana', 'equip|Light Shield', 'equip|Hat', 'equip|Light Armor', ...(o.kit || [])] }); m.p.stats = [5000, 200, 300, 150, 100, 150]; return m; };
const fightW = (res, extra = {}) => Gr.fightOf([{ races: extra.races || [], res, abil: { n: 4, phys: 3, mag: 1, els: extra.els || {}, ails: extra.ails || [] } }], { res, races: extra.races || [] });
const pick = (m, f, items) => Gr.optimize(m, f, items).set;

await test('gear: a fire weapon beats a stronger ice one against a boss weak to fire and resisting ice', () => {
  const f = fightW({ fire: -100, ice: 50 });
  const set = pick(hitter(), f, [gi('Ice Brand', 'Weapon', 'Sword', { st: [0, 0, 160, 0, 0, 0], els: ['ice'] }), gi('Flametongue', 'Weapon', 'Sword', { st: [0, 0, 120, 0, 0, 0], els: ['fire'] })]);
  assert.equal(set.R?.name, 'Flametongue');
});
await test('gear: a weapon of an element the boss is immune to loses to a weaker plain one', () => {
  const f = fightW({ dark: 'null' }); f.res = { dark: 100 };
  const set = pick(hitter(), f, [gi('Dark Blade', 'Weapon', 'Sword', { st: [0, 0, 200, 0, 0, 0], els: ['dark'] }), gi('Iron Sword', 'Weapon', 'Sword', { st: [0, 0, 90, 0, 0, 0] })]);
  assert.equal(set.R?.name, 'Iron Sword');
});
await test('gear: killers for the boss race win materia slots, killers for other races do not', () => {
  const f = fightW({}, { races: ['Humans'] });
  const set = pick(hitter(), f, [gi('Man-Eater', 'Materia', 'Materia', { fx: { 'kP~Humans': 75 } }), gi('Dragon Killer', 'Materia', 'Materia', { fx: { 'kP~Dragons': 75 } }), gi('Sword', 'Weapon', 'Sword', { st: [0, 0, 100, 0, 0, 0] })]);
  const mats = ['M1', 'M2', 'M3', 'M4'].map(k => set[k]?.name).filter(Boolean);
  assert.ok(mats.includes('Man-Eater'), mats.join(', '));
  assert.ok(!mats.includes('Dragon Killer'), 'chose a killer for the wrong race');
});
await test('element resistance in a fight counts only the bosses\' elements (a Fire guard is worth nothing against a Light-only boss)', () => {
  const fire = mk('Fire Guard', { lv: { elres: 2 }, resEl: { fire: 70 } }), all = mk('All Guards', { lv: { elres: 2 }, resEl: { fire: 70, light: 70 } });
  const light = [{ abil: { n: 3, els: { light: 2 }, elW: { light: [0, 2] }, dmgW: [1, 2] } }];
  const c = T.ctxOf([], null, light);
  assert.deepEqual(c.els, ['light']);
  assert.equal(T.fightView(fire, c).p.lv.elres, 0, 'Fire guard counted against Light');
  assert.equal(T.fightView(all, c).p.lv.elres, 2, 'Light guard not counted');
  assert.equal(T.fightView(fire, { els: ['fire'] }).p.lv.elres, 2);
  assert.equal(T.fightView(fire, T.ctxOf([], null, [])), fire, 'no fight: unchanged');
  assert.equal(T.fightView(fire, T.ctxOf([], null, [{ abil: { n: 0 } }])), fire, 'bosses with no attacks read: unchanged');
  assert.equal(T.fightView(mk('Wall', { lv: { elres: 3 }, resEl: { light: 100 } }), { els: ['light'] }).p.lv.elres, 3);
});
await test('imperil in a fight counts only the bosses\' weak elements (Emperor Adel vs Maxwell: Dark, not Wind or Light)', () => {
  const adel = mk('Emperor Adel', { lv: { imperil: 3 }, imp: { wind: 130, dark: 130, light: 130 } }), wind = mk('Wind Only', { lv: { imperil: 3 }, imp: { wind: 130 } });
  const c = T.ctxOf([{ k: 'el', el: 'dark' }], null, [{ res: { light: 200, dark: -100 }, hp: 1, abil: { n: 1, els: { light: 1 } } }]);
  assert.deepEqual(c.impEls, ['dark']);
  assert.equal(T.fightView(adel, c).p.lv.imperil, 3); assert.equal(T.fightView(wind, c).p.lv.imperil, 0, 'Wind imperil counted against a Dark weakness');
  // no weakness listed: every element the bosses don't resist
  const n = T.ctxOf([], null, [{ res: { light: 100, fire: 50 }, hp: 1, abil: { n: 1 } }]);
  assert.ok(n.impEls.includes('wind') && !n.impEls.includes('light') && !n.impEls.includes('fire'));
  assert.equal(T.fightView(wind, n).p.lv.imperil, 3);
  assert.equal(T.ctxOf([], null, []).impEls, null); assert.equal(T.fightView(wind, T.ctxOf([], null, [])), wind, 'no fight: unchanged');
  // a 70% imperil on the weak element is Light, as the build rates it
  assert.equal(T.fightView(mk('Weak', { lv: { imperil: 3 }, imp: { dark: 70, wind: 150 } }), c).p.lv.imperil, 1);
  // the score reads it the same way (the fit, the alternatives and auto-pick agree with the page)
  const need = { k: 'fam', fam: 'imperil', min: 1, w: 1 };
  assert.equal(T.meet(need, [wind], c).s, 0, 'a Wind-only imperiler meets a Dark-weak fight\'s imperil need');
  assert.equal(T.meet(need, [adel], c).s, 1);
});
// the offline app's game tables, written in the wiki's words (tools/ffbe-eo-bosses.mjs)
const EOB = await import(pathToFileURL(path.join(ROOT, 'tools/ffbe-eo-bosses.mjs')));
const sk = (name, kind, els, area, target, code, params) => ({ G4L0YIB2: name, Isb1GDe2: kind, Jn6BbR2P: els, oPD4yL58: area, a4hXTIm0: target, '2kq0BpnD': code, Ha9G5sCS: params });
await test('Exvius Offline skills: the game\'s effect codes come out as the wiki writes them', () => {
  // checked against the wiki: Infernal Flames, Paralyzing Pain, Vital Evanescence, Placid Mind, Tentacle Jab, Draw Slash
  let w = EOB.skillWords(sk('Infernal Flames', '2', '1,0,0,0,0,0,0,0', '2@2', '1@1', '15@33', '0,0,0,0,0,150@-70,0,0,0,0,0,0,0,1,3'));
  assert.equal(w.effect, 'Fire magic damage (1.5x) to all enemies. Reduce fire resistance (70%) for 3 turns to all enemies.');
  assert.deepEqual([w.target, w.atk, w.element], ['AOE', 'Magic', 'Fire']);
  w = EOB.skillWords(sk('Paralyzing Pain', '1', '0,0,0,0,0,0,0,0', '1@1', '1@1', '1@6', '0,0,0,0,0,0,600,0@0,0,0,0,100,0,0,0,1'));
  assert.equal(w.effect, 'Physical damage (6x) to one enemy. Inflict paralyze (100%) on one enemy.'); assert.equal(w.target, 'ST');
  w = EOB.skillWords(sk('Vital Evanescence', '4', '0,0,0,0,0,0,0,0', '2', '1', '24', '-25,-25,-25,-25,3,1'));
  assert.equal(w.effect, 'Decrease ATK/DEF/MAG/SPR (25%) for 3 turns to all enemies.'); assert.equal(w.atk, '');
  w = EOB.skillWords(sk('Placid Mind', '4', '0,0,0,0,0,0,0,0', '0', '3', '3', '10,10,10,10,999,1,1'));
  assert.equal(w.effect, 'Increase ATK/DEF/MAG/SPR (10%) for 999 turns to caster (can not be removed).'); assert.equal(w.target, 'SELF');
  assert.equal(EOB.skillWords(sk('Tentacle Jab', '1', '0,0,0,0,0,0,0,0', '1', '1', '9', '50,50,100')).effect, '50% HP damage to one enemy.');
  // no attack type: the wiki's "Physical*", read as fixed (neither cover nor mitigation by type)
  w = EOB.skillWords(sk('Draw Slash', '4', '0,0,0,0,0,0,0,0', '2@2', '1@1', '1@35', '0,0,0,0,0,0,100@50'));
  assert.equal(w.effect, 'Physical* damage (1x) to all enemies. Inflict death (50%) on all enemies.'); assert.equal(w.atk, 'Fixed');
  assert.equal(EOB.skillWords(sk('Nihility', '4', '0,0,0,0,0,0,0,0', '2', '1', '59', 'none')).effect, 'Remove all buffs from all enemies.');
  assert.equal(EOB.skillWords(sk('Message', '4', '0,0,0,0,0,0,0,0', '0', '3', '138', '0')), null, 'an effect the builder has no use for');
  // read by the same code as a wiki boss box: the needs follow
  const b = W.bossOf({ name: 'Test', hp: '1000000', wind: '200', poison: 'null' }, [EOB.skillWords(sk('Gale', '1', '0,0,0,0,1,0,0,0', '2', '1', '1', '0,0,0,0,0,0,300'))], []);
  assert.deepEqual(b.abil.els, { wind: 1 }); assert.equal(b.abil.aoe, 1); assert.equal(b.res.wind, 200); assert.deepEqual(b.abil.elW, { wind: [0, 3] });
});
await test('Exvius Offline events in the Team Builder: Abyss Hole - Floor 55 (no wiki page) has its boss and needs', async () => {
  const ix = JSON.parse(await fs.readFile(path.join(ROOT, 'site/games/ffbe/data/team-events.json'), 'utf8'));
  const eo = Object.keys(ix.rows).filter(k => k.startsWith('eo-'));
  assert.ok(eo.length > 100, `${eo.length} offline events`); assert.equal(ix.rows['eo-772'][1], 'EO');
  const d = JSON.parse(await fs.readFile(path.join(ROOT, 'site/games/ffbe/data/team-events/eo-772.json'), 'utf8'));
  const a = d.groups[0].bosses[0];
  assert.equal(a.name, 'Arlan Weld'); assert.equal(a.hp, 10000000); assert.deepEqual(a.st, [400, 100, 370, 130], 'its own ATK, DEF, MAG, SPR'); assert.equal(a.res.wind, 200); assert.equal(a.abil.eo, 1);
  assert.ok(a.abil.n >= 10 && a.abil.dispel && a.abil.ails.includes('stop'));
  assert.ok(d.groups[0].needs.some(n => n.k === 'avoid' && n.el === 'wind') && d.groups[0].needs.some(n => n.fam === 'mitig'));
  assert.ok(d.missions.some(m => m.k === 'lb' && m.n === 4), 'Use 4 or more limit bursts');
  // a wiki event with boss data is never one of these: an eo- event has no wiki page, or one with no boss data
  const off = JSON.parse(await fs.readFile(path.join(ROOT, 'site/games/ffbe/data/offline/events.json'), 'utf8')).events;
  for (const k of eo) { const key = off.find(e => `eo-${e.area}` === k)?.key; assert.ok(!key || !ix.rows[key], `${k} is also the wiki event ${key}`); }
  assert.ok(eo.length > 400, `${eo.length} offline events (every one the wiki has no boss data for)`);
});
await test('party rules: the game\'s own rules reach the Team Builder (only FFVII units, ★3 starters, Dark Visions bans)', async () => {
  const prtmp = path.join(path.dirname(tmp), 'partyrules.mjs');
  await fs.writeFile(prtmp, `const load = async () => null;\n${(await fs.readFile(path.join(ROOT, 'site/app/partyrules.js'), 'utf8')).replace(/^import .*$/gm, '')}`);
  const { barred, problems, ruleOf } = await import(pathToFileURL(prtmp));
  const PR = JSON.parse(await fs.readFile(path.join(ROOT, 'site/games/ffbe/data/party-rules.json'), 'utf8'));
  const ix = JSON.parse(await fs.readFile(path.join(ROOT, 'site/games/ffbe/data/team-events.json'), 'utf8'));
  assert.equal(ix.fields[10], 'rule');
  const q = Object.keys(ix.rows).filter(k => k.startsWith('q-'));
  assert.ok(q.length >= 60, `${q.length} quests with a rule`);
  for (const k of q) { const d = JSON.parse(await fs.readFile(path.join(ROOT, `site/games/ffbe/data/team-events/${k}.json`), 'utf8')); assert.ok(d.groups.length && d.groups.every(g => PR.rules[g.rule]), `${k}: every fight has a known rule`); }
  // every rule a fight names is in the table, and the rule column says so
  let n = 0;
  for (const [k, r] of Object.entries(ix.rows)) { if (!r[10]) continue; const d = JSON.parse(await fs.readFile(path.join(ROOT, `site/games/ffbe/data/team-events/${k}.json`), 'utf8')); assert.ok(d.groups.some(g => PR.rules[g.rule]), k); n++; }
  assert.ok(n > 100, `${n} events and quests with a rule`);
  // Dark Visions Abyss: a unit it bars can't join, and says why
  const [id, rule] = Object.entries(PR.rules).find(([, r]) => r.ban?.length && r.banVc?.length);
  assert.ok(barred(PR, rule, rule.ban[0], 7)); assert.equal(barred(PR, rule, '100000102', 5), null);
  // no two of the same unit
  const nd = Object.values(PR.rules).find(r => r.nodup);
  if (nd) assert.ok(problems(PR, nd, [{ id: 'a', key: 'x' }, { id: 'b', key: 'x' }]).some(x => /twice/.test(x.t)));
  assert.equal(ruleOf(PR, id), rule);
});
await test('item pages: English names for Japan-only items, who gear is for, fragment conversion (tools/item-extras.mjs)', async () => {
  const it = k => fs.readFile(path.join(ROOT, `site/games/ffbe/data/items/${k}.json`), 'utf8').then(JSON.parse);
  const knife = await it('e301005400'), ix = JSON.parse(await fs.readFile(path.join(ROOT, 'site/games/ffbe/data/items.json'), 'utf8'));
  assert.equal(knife.name, 'Family Chicken Knife'); assert.equal(knife.jpName, 'ファミチキンナイフ'); assert.equal(ix.rows.e301005400[0], 'Family Chicken Knife');
  assert.deepEqual(knife.effects, ["Grant 'Family Chicken Knife' passive"], 'the effect line names the skill in English too');
  const armor = await it('e1100000831');
  assert.ok(armor.grants.some(g => g.req?.startsWith('u:')) && armor.grants.some(g => g.req?.startsWith('r:')), 'skills say who they are for');
  const frag = await it('i250000010');
  assert.deepEqual(frag.get.convert[0], { uid: '207002007', unit: 'Cloud (FFVII REMAKE)', copy: 'NV', n: 50, pearls: 1 });
  // a second apply changes nothing
  const before = JSON.stringify(knife);
  const { execFileSync } = await import('node:child_process');
  execFileSync(process.execPath, [path.join(ROOT, 'tools/item-extras.mjs'), 'apply']);
  assert.equal(JSON.stringify(await it('e301005400')), before);
});
await test('gear: a tank takes resistance to the element the boss hits with', () => {
  const tank = mk('Knight', { powP: 20, lv: { ptank: 3 }, kit: ['equip|Hat'] }); tank.p.stats = [6000, 200, 150, 300, 100, 250];
  const f = fightW({}, { els: { fire: 3 } });
  const set = pick(tank, f, [gi('Flame Ring', 'Accessory', 'Accessory', { fx: { 'r~fire': 50 } }), gi('Frost Ring', 'Accessory', 'Accessory', { fx: { 'r~ice': 50 } }), gi('Cap', 'Head', 'Hat')]);
  assert.ok([set.A1?.name, set.A2?.name].includes('Flame Ring'));
  assert.ok(![set.A1?.name, set.A2?.name].includes('Frost Ring'), 'took a resistance the fight does not need');
});
await test('gear: only items the unit can equip, and exclusive gear only on its own unit', () => {
  const f = fightW({});
  const items = [gi('Big Axe', 'Weapon', 'Axe', { st: [0, 0, 500, 0, 0, 0] }), gi('Someone Else\'s Sword', 'Weapon', 'Sword', { st: [0, 0, 400, 0, 0, 0], who: ['cecil'] }), gi('Own Sword', 'Weapon', 'Sword', { st: [0, 0, 150, 0, 0, 0], who: ['swordsman'] }), gi('Plain Sword', 'Weapon', 'Sword', { st: [0, 0, 100, 0, 0, 0] })];
  assert.equal(pick(hitter(), f, items).R?.name, 'Own Sword');
});
await test('gear: a two-handed weapon leaves the left hand empty', () => {
  const set = pick(hitter(), fightW({}), [gi('Masamune', 'Weapon', 'Katana', { st: [0, 0, 250, 0, 0, 0], two: true }), gi('Buckler', 'Shield', 'Light Shield', { st: [0, 0, 0, 20, 0, 0] })]);
  assert.equal(set.R?.name, 'Masamune'); assert.equal(set.L, null);
});
await test('gear: two weapons only with Dual Wield (the trait, or an item that grants it)', () => {
  const swords = [gi('Sword A', 'Weapon', 'Sword', { st: [0, 0, 150, 0, 0, 0] }), gi('Sword B', 'Weapon', 'Sword', { st: [0, 0, 140, 0, 0, 0] })];
  const no = Gr.optimize(hitter(), fightW({}), swords);
  assert.equal(no.dual, false, 'dual wields without the ability');
  const viaTrait = Gr.optimize(hitter({ kit: ['trait|Dual Wield'] }), fightW({}), swords);
  assert.equal(viaTrait.dual, true, 'trait not used');
  const viaItem = Gr.optimize(hitter(), fightW({}), [...swords, gi('Dual Wield', 'Materia', 'Materia', { dw: true })]);
  assert.equal(viaItem.dual, true, 'Dual Wield materia not used');
  assert.ok(['M1', 'M2', 'M3', 'M4'].some(k => viaItem.set[k]?.name === 'Dual Wield'));
});
await test('gear: no materia slot is spent on Dual Wield when an accessory that grants it is worn', () => {
  const items = [gi('Sword A', 'Weapon', 'Sword', { st: [0, 0, 150, 0, 0, 0] }), gi('Sword B', 'Weapon', 'Sword', { st: [0, 0, 140, 0, 0, 0] }),
    gi('Dual Wield', 'Materia', 'Materia', { dw: true }), gi('Genji Glove', 'Accessory', 'Accessory', { st: [0, 0, 40, 0, 0, 0], fx: { pATK: 40 }, dw: true }),
    ...[1, 2, 3, 4].map(i => gi(`Power ${i}`, 'Materia', 'Materia', { fx: { pATK: 20 } }))];
  const r = Gr.optimize(hitter(), fightW({}), items);
  const names = Object.values(r.set).filter(Boolean).map(x => x.name);
  assert.ok(r.dual && names.includes('Genji Glove'), names.join(', '));
  assert.ok(!names.includes('Dual Wield'), `wasted a slot: ${names.join(', ')}`);
});
await test('gear: doublehand materia wins with one weapon and no shield when it says "no shield"', () => {
  const set = pick(hitter(), fightW({}), [gi('Sword', 'Weapon', 'Sword', { st: [0, 0, 200, 0, 0, 0] }), gi('Buckler', 'Shield', 'Light Shield', { st: [0, 0, 5, 30, 0, 0] }),
    gi('True Doublehand', 'Materia', 'Materia', { fx: { DATK: 100 } })]);
  assert.ok(['M1', 'M2', 'M3', 'M4'].some(k => set[k]?.name === 'True Doublehand'));
  assert.equal(set.L, null, 'kept the shield and lost the doublehand bonus');
});
await test('gear: a "with a katana" bonus counts once, even with two katanas, and pulls a katana into the hands', () => {
  const m = hitter({ kit: ['trait|Dual Wield'] });
  const items = [gi('Katana A', 'Weapon', 'Katana', { st: [0, 0, 100, 0, 0, 0] }), gi('Katana B', 'Weapon', 'Katana', { st: [0, 0, 100, 0, 0, 0] }), gi('Sword C', 'Weapon', 'Sword', { st: [0, 0, 110, 0, 0, 0] }),
    gi('Bushido', 'Materia', 'Materia', { fx: { 'c~T.Katana~pATK': 100 }, uniq: true })];
  const r = Gr.optimize(m, fightW({}), items);
  assert.ok([r.set.R?.type, r.set.L?.type].includes('Katana'), 'no katana held');
  near(r.tot.ATK, 300 * 2 + r.set.R.st[2] + r.set.L.st[2], 'ATK = base x (1 + 100% once) + the two weapons');
  near(r.tot.ATK, 810, 'the best pair is a katana and the stronger sword');
});
await test('gear: one level of a "Not stackable" line per unit (Adventurer V, not V + IV + III); a line that stacks keeps its levels', () => {
  const adv = ['Adventurer III', 'Adventurer IV', 'Adventurer V'].map((n, i) => gi(n, 'Materia', 'Materia', { fx: { pATK: 20 + 10 * i, pDEF: 20 + 10 * i }, uniq: true }));
  const set = pick(hitter(), fightW({}), adv);
  assert.deepEqual(['M1', 'M2', 'M3', 'M4'].map(k => set[k]?.name).filter(Boolean), ['Adventurer V']);
  const veil = ['Ether Veiler I', 'Ether Veiler II'].map((n, i) => gi(n, 'Materia', 'Materia', { fx: { pATK: 10 + 5 * i } }));
  assert.equal(['M1', 'M2', 'M3', 'M4'].map(k => Gr.optimize(hitter(), fightW({}), veil, {}, { have: () => 1 }).set[k]).filter(Boolean).length, 2, 'a stackable line lost a level');
  assert.equal(Gr.famOf('Samantha Soul IV', true), Gr.famOf('Samantha Soul I', true));
  assert.notEqual(Gr.famOf('Ether Veiler V', false), Gr.famOf('Ether Veiler I', false));
});
await test('gear data: a line with two boosts counts both ("HP by 40% and DEF and SPR by 20%": Wandering Warrior)', async () => {
  const { splitBoosts } = await import(pathToFileURL(path.join(ROOT, 'tools/ffbe-team.mjs')));
  assert.deepEqual(splitBoosts('Increase HP by 40% and DEF and SPR by 20%'), ['Increase HP by 40%', 'Increase DEF and SPR by 20%']);
  assert.deepEqual(splitBoosts('Increase ATK by 200% and DEF, SPR, HP and MP by 60%'), ['Increase ATK by 200%', 'Increase DEF, SPR, HP and MP by 60%']);
  assert.deepEqual(splitBoosts('Increase MP by 3000 and MAG by 1000'), ['Increase MP by 3000', 'Increase MAG by 1000']);
  assert.deepEqual(splitBoosts('Increase SPR by 40%'), ['Increase SPR by 40%']);
  const g = JSON.parse(await fs.readFile(path.join(ROOT, 'site/games/ffbe/data/team-gear.json'), 'utf8')), F = k => g.fields.indexOf(k);
  const ww = Object.values(g.rows).find(r => r[F('name')] === 'Wandering Warrior');
  assert.equal(ww[F('fx')], 'pHP:40,pDEF:20,pSPR:20,a~paralyze:100');
  assert.ok(ww[F('flags')].includes('u'), 'Wandering Warrior is Not stackable');
});
await test('gear: a stackable materia can go on a unit more than once (Ronso Guardian), up to the copies owned; a unique one once', () => {
  const ronso = gi('Ronso Guardian', 'Materia', 'Materia', { fx: { pATK: 30, pHP: 30, pMAG: 30 } });
  const mats = s => ['M1', 'M2', 'M3', 'M4'].map(k => s[k]?.name).filter(Boolean);
  assert.equal(mats(pick(hitter(), fightW({}), [ronso])).filter(n => n === 'Ronso Guardian').length, 4, 'stackable: every slot');
  assert.equal(mats(Gr.optimize(hitter(), fightW({}), [ronso], {}, { have: () => 2 }).set).length, 2, 'owned only: no more than the 2 copies');
  const uniq = gi('Brave Heart', 'Materia', 'Materia', { fx: { pATK: 30 }, uniq: true });
  assert.equal(mats(pick(hitter(), fightW({}), [uniq])).length, 1, 'unique: once');
});
await test('gear: an ability and its + step are never both on one unit', () => {
  const set = pick(hitter(), fightW({}), [gi('Power+', 'Materia', 'Materia', { fx: { pATK: 30 }, uniq: true }), gi('Power++', 'Materia', 'Materia', { fx: { pATK: 40 }, uniq: true })]);
  const mats = ['M1', 'M2', 'M3', 'M4'].map(k => set[k]?.name).filter(Boolean);
  assert.deepEqual(mats, ['Power++']);
});
await test('own passives: a unit already at the 300% killer cap takes no killer materia (without them it would)', () => {
  const f = fightW({}, { races: ['Humans'] });
  const items = [gi('Man-Eater', 'Materia', 'Materia', { fx: { 'kP~Humans': 75 } }), gi('Sword', 'Weapon', 'Sword', { st: [0, 0, 100, 0, 0, 0] })];
  const mats = r => ['M1', 'M2', 'M3', 'M4'].map(k => r.set[k]?.name).filter(Boolean);
  assert.ok(mats(Gr.optimize(hitter(), f, items)).includes('Man-Eater'), 'no killer even without passives');
  assert.ok(!mats(Gr.optimize(hitter(), f, items, { 'kP~Humans': 300 })).includes('Man-Eater'), 'took a killer past the cap');
});
await test('gear: a bonus that asks for a light shield counts only with one worn, and is worth nothing to a unit that can\'t wear one (Uncollapsing Will)', () => {
  const knight = kit => { const m = mk('Knight', { powP: 80, lv: { pdps: 3 }, kit }); m.p.stats = [4000, 200, 300, 200, 200, 200]; return m; };
  const items = [gi('Sword', 'Weapon', 'Sword', { st: [0, 0, 100, 0, 0, 0] }), gi('Buckler', 'Shield', 'Light Shield', { st: [0, 0, 0, 10, 0, 0] }),
    gi('Will', 'Materia', 'Materia', { fx: { 'c~T.Sword~pATK': 40, 'c~T.Light Shield~pHP': 30 } }), gi('Plain', 'Materia', 'Materia', { fx: { pATK: 40, pHP: 10 } })];
  const { on } = Gr.condFx([items[0], items[1], items[2]], [items[0]]);
  assert.deepEqual(on, { pATK: 40, pHP: 30 });
  assert.deepEqual(Gr.condFx([items[0], items[2]], [items[0]]).on, { pATK: 40 }, 'counted the shield bonus with no shield');
  assert.deepEqual(Gr.condFx([items[2]], []).on, {}, 'counted the sword bonus with no sword');
  // a unit that can hold a sword and a light shield takes Will; one that can't wear a shield finds Plain worth more
  const r1 = Gr.optimize(knight(['equip|Sword', 'equip|Light Shield']), fightW({}), items.slice(0, 3)), r2 = Gr.optimize(knight(['equip|Sword']), fightW({}), items.slice(0, 3));
  assert.equal(r1.set.L?.name, 'Buckler'); assert.ok(Object.values(r1.set).some(x => x?.name === 'Will'));
  near(r1.tot.HP, 4000 * (1 + 4 * 0.3), 'HP +30% with the shield, for each Will (it stacks)');
  near(r2.tot.HP, 4000, 'HP bonus counted with no shield');
});
await test('own passives: a unit with its own katana bonus is handed a katana over a slightly stronger sword', () => {
  const items = [gi('Katana', 'Weapon', 'Katana', { st: [0, 0, 100, 0, 0, 0] }), gi('Sword', 'Weapon', 'Sword', { st: [0, 0, 120, 0, 0, 0] })];
  assert.equal(Gr.optimize(hitter(), fightW({}), items).set.R?.name, 'Sword');
  assert.equal(Gr.optimize(hitter(), fightW({}), items, { 'c~T.Katana~pATK': 100 }).set.R?.name, 'Katana');
});
await test('own passives: a unit that can dual wield on its own spends no slot on Dual Wield', () => {
  const items = [gi('Sword A', 'Weapon', 'Sword', { st: [0, 0, 150, 0, 0, 0] }), gi('Sword B', 'Weapon', 'Sword', { st: [0, 0, 140, 0, 0, 0] }), gi('Dual Wield', 'Materia', 'Materia', { dw: true })];
  const r = Gr.optimize(hitter(), fightW({}), items, { dw: 1 });
  assert.ok(r.dual, 'not dual wielding');
  assert.ok(!Object.values(r.set).some(x => x?.name === 'Dual Wield'), 'wasted a slot on Dual Wield');
});
await test('own passives: doublehand from the unit and the gear share the 300% cap', () => {
  const m = hitter();
  const items = [gi('Sword', 'Weapon', 'Sword', { st: [0, 0, 100, 0, 0, 0] }), gi('Doublehand', 'Materia', 'Materia', { fx: { dATK: 100 } })];
  const r = Gr.optimize(m, fightW({}), items, { DATK: 250 });
  near(r.tot.ATK, 300 + 100 * (1 + 300 / 100), 'ATK = base + weapon x (1 + 300% capped)');
});
await test('own passives: +% stats from the unit count once, with the gear, up to +400%', () => {
  const r = Gr.optimize(hitter(), fightW({}), [gi('Power', 'Materia', 'Materia', { fx: { pATK: 100 } })], { pATK: 350 });
  near(r.tot.ATK, 300 * (1 + 400 / 100), 'ATK = base x (1 + 400% capped)');
});
await test('gear: the date limit (a Japan event compares Global dates a year earlier)', () => {
  const x = gi('New Sword', 'Weapon', 'Sword', { date: '2019-05-01' });
  assert.equal(Gr.gearOut(x, { date: '2019-04-30', jp: false }), false);
  assert.equal(Gr.gearOut(x, { date: '2019-05-01', jp: false }), true);
  assert.equal(Gr.gearOut(x, { date: '2018-06-01', jp: true }), true);
  assert.equal(Gr.gearOut(x, null), true);
});
await test('party plan: a weak hitter with breaks is geared for support, gaps (element, ailment, no healer, no cover) boost the rest, your pick wins', () => {
  const top = mk('Star Hitter', { powP: 90, lv: { pdps: 3 } }), weak = mk('Breaker', { powP: 50, lv: { pdps: 2, breaks: 3 } }), tank = mk('Wall', { powP: 10, lv: { ptank: 3 } });
  const f = Gr.fightOf([{ races: [], abil: { n: 4, phys: 3, mag: 1, els: { fire: 2 }, elW: { fire: [1, 1] }, dmgW: [1, 1], ails: ['stop'] } }], {});
  const card = m => ({ party: { m, role: Gr.roleOf(m), res: { fire: 0 }, ail: { stop: 0 }, set: {} } });
  const est = { rows: [{ m: top, per: 1000, elF: 1 }, { m: weak, per: 20, elF: 0.5, el: 'fire' }], total: 1020 };
  const { plan } = Gr.partyPlan([card(top), card(weak), card(tank)], f, est);
  assert.equal(plan[weak.key].base, 'phys'); assert.equal(plan[weak.key].role, 'support'); assert.match(plan[weak.key].because, /2% of the party's/);
  assert.equal(plan[top.key].role, 'phys', 'the top hitter stays');
  assert.ok(plan[weak.key].roles.includes('phys') && plan[weak.key].roles.includes('support'));
  assert.equal(plan[top.key].boost.res.fire, 3, 'fire: no skill resists it for the party');
  assert.equal(plan[tank.key].boost.res.fire, undefined, 'the tank has its own rule for resistance');
  assert.equal(plan[top.key].boost.ail.stop, 5, 'stop: nobody cures or prevents it');
  assert.ok(plan[top.key].boost.w.HP > 0 && plan[top.key].boost.regen === 2, 'no healer: more HP and Regen');
  assert.equal(plan[top.key].boost.w.DEF, undefined, 'a tank covers: no extra DEF');
  // a skill that resists fire for the party, a healer that cures stop: no boosts for those
  const healer = mk('Healer', { lv: { heal: 3 } }); healer.p.ails = ['stop']; healer.p.resEl = { fire: 50 };
  const q = Gr.partyPlan([card(top), card(healer), card(tank)], f, null).plan;
  assert.ok(!q[top.key].boost.res.fire && !q[top.key].boost.ail.stop && !q[top.key].boost.w.HP);
  assert.equal(Gr.planChanges(q[top.key]), false);
  // a turn limit it falls short of: the damage dealers lean on damage and killers; on track, nothing changes
  const tp = Gr.partyPlan([card(top), card(healer), card(tank)], f, null, {}, { n: 5, turns: 12 }).plan[top.key];
  assert.equal(tp.boost.kill, 1.5); assert.ok((tp.boost.w.ATK || 0) > 0 || (tp.boost.w.MAG || 0) > 0);
  assert.ok(tp.why.some(w => /the mission's 5 turns; about 12 now/.test(w)), tp.why.join('; ')); assert.ok(Gr.planChanges(tp));
  assert.ok(!Gr.partyPlan([card(top), card(healer), card(tank)], f, null, {}, { n: 5, turns: 4 }).plan[top.key].boost.kill);
  // your pick wins over the suggestion
  assert.equal(Gr.partyPlan([card(top), card(weak), card(tank)], f, est, { [weak.key]: 'phys' }).plan[weak.key].role, 'phys');
  // the plan reaches the optimizer: geared as a tank, HP and DEF count more than ATK
  const items = [gi('Big Sword', 'Weapon', 'Sword', { st: [0, 0, 150, 0, 0, 0] }), gi('Heavy Sword', 'Weapon', 'Sword', { st: [1500, 0, 20, 60, 0, 0] })];
  const h1 = hitter({ name: 'Swapper' });
  assert.equal(pick(h1, fightW({}), items).R?.name, 'Big Sword');
  assert.equal(Gr.optimize(h1, fightW({}), items, {}, { role: 'tank' }).set.R?.name, 'Heavy Sword');
});
globalThis.__quickTurns = Gr.quickTurns;
await test('turn limit: turns per wave, how much more damage it needs, and the score leaning on damage however far off', () => {
  const unit = (name, raw, stats) => { const m = mk(name); m.tier = '7'; m.p.stats = stats; m.p.raw = raw; return m; };
  const a = unit('Hitter', '10|0|1|0|0|0|0|0|0|0', [0, 0, 100, 0, 0, 0]);
  // 100² ÷ 100 × 10 × 2.2 (level 120) × 0.925 = 2035 a turn
  const waves = [{ label: 'Wave 1', bosses: [{ name: 'A', hp: 10000, st: [1, 100, 1, 100] }] }, { label: 'Wave 2', bosses: [{ name: 'B', hp: 5000, st: [1, 100, 1, 100] }, { name: 'C', hp: 5000, st: [1, 100, 1, 100] }] }];
  const t = Gr.turnsFor([{ m: a, tot: {}, kil: {} }], waves, () => () => [null, 0]);
  near(t.per[0].total, 2035, 'a turn', 1e-6); assert.equal(t.turns, 5 + 5, 'ceil(10000 / 2035) each wave');
  assert.equal(Gr.moreFor(t, 10), 1, 'on track');
  const more = Gr.moreFor(t, 4); assert.ok(t.count(more) <= 4 && t.count(more * 0.98) > 4, `more ${more}`);
  assert.equal(Gr.quickTurns([a], JSON.parse(JSON.stringify(waves))), 10, 'the quick count agrees without gear');
  // the need: 1 on track, shrinking but never 0 when short, more damage always scores higher
  const n = { k: 'turns', n: 1, waves }, c = T.ctxOf([], null, []);
  assert.equal(T.meet({ ...n, n: 10 }, [a], c).s, 1);
  const weak = unit('Weak', '1|0|1|0|0|0|0|0|0|0', [0, 0, 100, 0, 0, 0]), s1 = T.meet(n, [a], c).s, s2 = T.meet(n, [weak], c).s;
  assert.ok(s1 < 1 && s2 > 0 && s2 < s1, `${s1} > ${s2} > 0`);
});
await test('damage estimate: the formula on a mock party (breaks, buffs, killers, element, imperil, level, chain)', () => {
  const unit = (name, raw, stats, kit = []) => { const m = mk(name, { kit }); m.tier = '7'; m.p.stats = stats; m.p.raw = raw; return m; };
  // a physical hitter: 10x a turn over 2 casts, breaks DEF by 50%; a mage: 4x, buffs MAG by 100%
  const a = unit('Hitter', '10|0|2|0|0|50|0|0|0|0', [0, 0, 200, 0, 0, 0], ['chain|CW']), b = unit('Mage', '0|4|1|0|100|0|0|0|0|0', [0, 0, 0, 0, 100, 0], ['chain|CW']);
  const ins = [{ m: a, tot: { ATK: 300 }, kil: { Beasts: [50, 0] } }, { m: b, tot: { MAG: 400 }, kil: {} }];
  const boss = { name: 'Test', hp: 1e6, races: ['Beasts'], res: { fire: 50 }, st: [100, 200, 100, 100] };
  const E = Gr.damageEstimate(ins, boss, m => (m === a ? ['fire', 100] : [null, 0]));
  assert.equal(E.exact, true); assert.equal(E.defNow, 100); assert.equal(E.sprNow, 100); assert.equal(E.buffM, 100);
  const P = E.rows.find(r => r.m === a), M = E.rows.find(r => r.m === b);
  // 300² ÷ 100 × 10 × 1.5 (killer) × 1.5 (fire: 50% resisted, 100% imperil) × 2.2 (level 120) × 0.925
  near(P.per, 900 * 10 * 1.5 * 1.5 * 2.2 * 0.925, 'physical', 1e-6);
  // MAG 400 + 100% of its base 100 = 500: 500² ÷ 100 × 4 × 2.2 × 0.925
  near(M.per, 2500 * 4 * 2.2 * 0.925, 'magic', 1e-6);
  assert.ok(P.chain && M.chain, 'same chain family: both chain');
  near(E.chained, E.total * Gr.CHAIN, 'chained total', 1e-6);
  assert.equal(E.turns, Math.ceil(1e6 / E.total));
  // no stats: typical values for its HP
  assert.equal(Gr.damageEstimate(ins, { name: 'X', hp: 5e6 }, () => [null, 0]).exact, false);
});

await test('breaks a boss resists: read from its wiki text per stat, and the estimate breaks only what lands', () => {
  const t = Gr.breakResOf('Immune to Gravity and Death. Immune to ATK/DEF/SPR Break. Vulnerable to MAG break.');
  assert.deepEqual(t, { ATK: 100, DEF: 100, SPR: 100, MAG: 0 });
  assert.deepEqual(Gr.breakResOf('Resistant to MAG break (50%) / Vulnerable to ATK/DEF break'), { MAG: 50, ATK: 0, DEF: 0 });
  assert.deepEqual(Gr.breakResOf('Partial resistance to break abilities'), { ATK: 50, DEF: 50, MAG: 50, SPR: 50 });
  assert.deepEqual(Gr.breakResOf('80% ATK/DEF/MAG/SPR break resistance'), { ATK: 80, DEF: 80, MAG: 80, SPR: 80 });
  assert.deepEqual(Gr.breakResOf(''), {});
  const unit = (name, raw, stats) => { const m = mk(name); m.tier = '7'; m.p.stats = stats; m.p.raw = raw; return m; };
  const mage = unit('Breaker', '0|10|1|0|0|0|85|0|0|0||||Subdue', [0, 0, 0, 0, 100, 0]), ins = [{ m: mage, tot: { MAG: 100 }, kil: {} }];
  const boss = o => ({ name: 'B', hp: 1e6, st: [1, 100, 1, 100], other: o });
  const imm = Gr.damageEstimate(ins, boss('Immune to ATK/DEF/SPR Break. Vulnerable to MAG break.'), () => [null, 0]);
  assert.equal(imm.sprNow, 100); assert.equal(imm.brkS, 0); assert.equal(imm.wantS, 85); assert.equal(imm.resS, 100);
  const half = Gr.damageEstimate(ins, boss('Resistant to SPR break (50%)'), () => [null, 0]);
  near(half.brkS, 42.5, 'half the break'); near(half.sprNow, 57.5, 'SPR after half the break');
  near(Gr.damageEstimate(ins, boss('Vulnerable to ATK/DEF/MAG/SPR break'), () => [null, 0]).sprNow, 15, 'full break');
  // the quick count follows: immune takes about 85% / 15% ≈ 5.7 times the turns
  const w = o => [{ label: 'W', bosses: [{ ...boss(o), hp: 1e7 }] }];
  assert.ok(Gr.quickTurns([mage], w('Immune to DEF/SPR break')) > 5 * Gr.quickTurns([mage], w('')));
});

await test('weapon variance: the right-hand weapon\'s average (115% one-handed, 150-160% two-handed, none 100%) in the estimate', () => {
  const W1 = (type, two = false) => ({ slot: 'Weapon', type, two });
  assert.equal(Gr.variance({}).v, 1);
  assert.equal(Gr.variance({ R: W1('Sword') }).v, 1.15);
  assert.equal(Gr.variance({ R: W1('Great Sword', true) }).v, 1.5);
  assert.equal(Gr.variance({ R: W1('Axe', true) }).v, 1.55);
  assert.equal(Gr.variance({ R: W1('Bow', true) }).v, 1.6);
  assert.equal(Gr.variance({ R: W1('Dagger'), L: W1('Great Sword', true) }).v, 1.15, 'dual wield: the right hand\'s');
  assert.equal(Gr.variance({ R: null, L: W1('Rod') }).v, 1.15);
  const m = mk('Hitter'); m.tier = '7'; m.p.stats = [0, 0, 100, 0, 0, 0]; m.p.raw = '10|0|1|0|0|0|0|0|0|0';
  const boss = { name: 'B', hp: 1e6, st: [1, 100, 1, 100] };
  const a = Gr.damageEstimate([{ m, tot: { ATK: 100 }, kil: {} }], boss, () => [null, 0]).rows[0];
  const b = Gr.damageEstimate([{ m, tot: { ATK: 100 }, kil: {}, wv: 1.5, wpn: 'two-handed great sword' }], boss, () => [null, 0]).rows[0];
  near(b.per, a.per * 1.5, 'x1.5'); assert.equal(b.wpn, 'two-handed great sword');
});

await test('"Clear in N turns or more" is a minimum, not a turn limit', () => {
  const ms = W.missionsOf({ battles: [{ label: '', missions: [['Clear in 11 turns or more'], ['Clear within 5 turns']] }] }, { school: {}, origins: new Map() });
  assert.equal(ms[0].k, 'other'); assert.equal(ms[1].k, 'turns'); assert.equal(ms[1].n, 5);
});

/* ---------- 2. the built data ---------- */
console.log('2. Built data');
const units = JSON.parse(await fs.readFile(path.join(DATA, 'units.json'), 'utf8'));
const tu = JSON.parse(await fs.readFile(path.join(DATA, 'team-units.json'), 'utf8'));
const evDir = path.join(DATA, 'team-events');
const events = await Promise.all((await fs.readdir(evDir)).filter(f => f.endsWith('.json')).map(async f => [f, JSON.parse(await fs.readFile(path.join(evDir, f), 'utf8'))]));
const missions = events.flatMap(([f, e]) => (e.missions || []).map(m => ({ ...m, f })));
const KIND_TEXT = { max: /^party of \d+ or less/i, min: /^party of \d+ or more/i, turns: /turns?/i, lb: /limit burst/i, nolb: /limit burst/i, noko: /k\.?o/i,
  items: /items?/i, nomagic: /^no .*magic/i, spell: /^use magic/i, deal: /^deal \w+ damage/i, only: /^clear with only/i, esper: /esper/i, chain: /chain/i };
await test('break resistances: the app and the tool read every boss\'s text the same way, and "immune" means every stat', () => {
  // the tool reads it the same way, on every boss in the data
  for (const [, e] of events) for (const g of e.groups) for (const bs of g.bosses) {
    assert.deepEqual(Gr.breakResOf(bs.other), W.breakResOf(bs.other), bs.other);
    assert.equal(bs.breakImmune, W.BREAK_STATS.every(k => (W.breakResOf(bs.other)[k] || 0) >= 100), `${e.key}: ${bs.name}`);
  }
});
await test('no "turns or more" mission is read as a turn limit', () => {
  const bad = missions.filter(m => m.k === 'turns' && /\bturns? or (more|longer)\b|\bat least \d+ turns?/i.test(m.t));
  assert.deepEqual(bad.map(m => `${m.f}: ${m.t}`), []);
});
await test('damage data: every unit carries its raw attack column; most bosses, wiki ones too, have their own stats', () => {
  const ri = tu.fields.indexOf('raw');
  assert.equal(ri, tu.fields.length - 1, 'raw is the last column');
  const rows = Object.values(tu.rows).flat();
  assert.ok(rows.length && rows.every(r => typeof r[ri] === 'string' && r[ri].split('|').length === 14), 'raw: ten numbers and four skill names');
  const bs = events.flatMap(([f, e]) => (e.groups || []).flatMap(g => (g.bosses || []).map(b => ({ f, b }))));
  const st = bs.filter(x => Array.isArray(x.b.st) && x.b.st.length === 4 && x.b.st.every(v => v > 0));
  const wiki = st.filter(x => !/^(eo|q)-/.test(x.f));
  assert.ok(st.length > 2000 && wiki.length > 500, `${st.length} bosses with stats, ${wiki.length} on wiki events`);
});
await test('enhancement dates: the wiki batches, and Primm without the enhancements Global never listed (Rush +40%, not +250%)', async () => {
  const aw = JSON.parse(await fs.readFile(path.join(ROOT, 'tools/awaken-dates.json'), 'utf8'));
  assert.ok(aw.rows.length > 1000 && aw.through === '2021-02-25', `${aw.rows.length} rows through ${aw.through}`);
  assert.ok(aw.rows.some(r => r[0] === '2017-08-17' && r[1] === 'Primm' && r[2] === 'Haunting Guard'));
  assert.ok(!aw.rows.some(r => /=|:/.test(r[1])), 'no template junk as a unit');
  const enh = JSON.parse(await fs.readFile(path.join(DATA, 'team-enh.json'), 'utf8'));
  const P = enh.v['304000204'];
  assert.ok(P.undated.includes('Rush') && P.steps.Rush === 2);
  const raw = rows => rows.find(r => r[0].split(' ').includes('6'))[tu.fields.length - 1];
  const [none, aug] = P.v;
  assert.equal(none[0], ''); assert.equal(aug[0], '2017-08-17'); assert.ok(aug[1].split('|').includes('Haunting Guard') && !aug[1].includes('Rush'));
  assert.equal(raw(none[2]).split('|')[3], '40', 'without enhancements: Rush +40%');
  assert.equal(raw(tu.rows['304000204']).split('|')[3], '250', 'full: Rush +2, +250%');
  assert.equal(raw(tu.rows['304000204']).split('|')[10], 'Rush +', 'the buff names its skill');
});
await test(`every mission's kind matches its text (${missions.length} missions in ${events.filter(([, e]) => e.missions?.length).length} events)`, () => {
  const bad = missions.filter(m => KIND_TEXT[m.k] && !KIND_TEXT[m.k].test(m.t));
  assert.equal(bad.length, 0, bad.slice(0, 5).map(m => `${m.f}: ${m.k} <- "${m.t}"`).join('\n'));
});
await test('numbers read right: "Party of 4 or less" -> 4, "Clear within 5 turns" -> 5, Companion included', () => {
  const bad = missions.filter(m => (m.k === 'max' || m.k === 'min' || m.k === 'turns') && !m.t.includes(String(m.n)))
    .concat(missions.filter(m => (m.k === 'max' || m.k === 'only') && m.co !== /companion included/i.test(m.t)));
  assert.equal(bad.length, 0, bad.slice(0, 5).map(m => `${m.f}: ${JSON.stringify(m)}`).join('\n'));
});
await test('"Deal <element> damage" carries that element', () => {
  const bad = missions.filter(m => m.k === 'deal' && !m.t.toLowerCase().includes(m.el));
  assert.equal(bad.length, 0, bad.slice(0, 5).map(m => m.t).join('\n'));
});
await test('"Clear with only <game> units": the game is a unit origin and named in the text', () => {
  const oi = units.fields.indexOf('origin'), origins = new Set(Object.values(units.rows).map(r => r[oi]));
  const bad = missions.filter(m => m.k === 'only' && (!origins.has(m.origin) || !m.t.includes(m.origin)));
  assert.equal(bad.length, 0, bad.slice(0, 5).map(m => m.t).join('\n'));
});
const unitFile = new Map();
const readUnit = async id => { if (!unitFile.has(id)) unitFile.set(id, JSON.parse(await fs.readFile(path.join(DATA, 'units', `${id}.json`), 'utf8').catch(() => 'null'))); return unitFile.get(id); };
await test('"Use <ability>": every unit it names has that ability or limit burst', async () => {
  const bad = [];
  let n = 0;
  for (const m of missions.filter(x => x.k === 'has' && !/ magic$/.test(x.what))) {
    for (const id of m.ids) {
      n++;
      const d = await readUnit(id);
      const names = [...(d?.skills || []).map(x => x.name), ...(Array.isArray(d?.lbs) ? d.lbs : Object.values(d?.lbs || {})).map(x => x?.name), d?.lb?.name].filter(Boolean).map(x => String(x).toLowerCase());
      if (!names.includes(m.what.toLowerCase())) bad.push(`${m.f}: ${id} has no ${m.what}`);
    }
  }
  assert.equal(bad.length, 0, bad.slice(0, 5).join('\n'));
  console.log(`       (${n} unit links checked)`);
});
await test('"Use <school> magic": every unit it names has that magic school', async () => {
  const bad = [];
  for (const m of missions.filter(x => x.k === 'has' && / magic$/.test(x.what))) {
    const school = m.what.replace(/ magic$/, '');
    for (const id of m.ids) if (!((await readUnit(id))?.kit?.magic?.[school] > 0)) bad.push(`${m.f}: ${id} has no ${school} magic`);
  }
  assert.equal(bad.length, 0, bad.slice(0, 5).join('\n'));
});
await test('units have their magic schools (the v1.0.16-1.0.17 data loss stays fixed)', () => {
  const ki = units.fields.indexOf('kit'), tags = units.kitTags || [];
  const magic = new Set(tags.map((t, i) => (t.startsWith('magic|') ? i : -1)).filter(i => i >= 0));
  const n = Object.values(units.rows).filter(r => (r[ki] || []).some(i => magic.has(i))).length;
  assert.ok(magic.size >= 4 && n > 900, `${magic.size} magic tags, ${n} units with one`);
});
const gear = JSON.parse(await fs.readFile(path.join(DATA, 'team-gear.json'), 'utf8'));
await test(`gear data: every item is dated on or after Global's launch (${Object.keys(gear.rows).length} items)`, () => {
  const di = gear.fields.indexOf('date'), bad = Object.entries(gear.rows).filter(([, r]) => !r[di] || r[di] < '2016-06-29');
  assert.equal(bad.length, 0, bad.slice(0, 5).map(([k, r]) => `${k} ${r[0]} ${r[di]}`).join('\n'));
});
await test('gear data: a trust reward is never dated before its unit came out', async () => {
  const di = gear.fields.indexOf('date'), ri = units.fields.indexOf('released'), bad = [];
  for (const [k, r] of Object.entries(gear.rows)) {
    const it = JSON.parse(await fs.readFile(path.join(DATA, 'items', `${k}.json`), 'utf8'));
    for (const t of it.get?.trust || []) { const rel = String(units.rows[t.uid]?.[ri] || ''); if (rel >= '2016-06-29' && r[di] < rel.slice(0, 10)) bad.push(`${r[0]} ${r[di]} < ${t.unit} ${rel}`); }
  }
  assert.equal(bad.length, 0, bad.slice(0, 5).join('\n'));
});
await test('gear data: exclusive gear names real units, slots and two-handed flags are sane', () => {
  const F = k => gear.fields.indexOf(k), names = new Set(Object.values(units.rows).map(r => String(r[units.fields.indexOf('name')]).toLowerCase()));
  const slots = new Set(['Weapon', 'Shield', 'Head', 'Body', 'Accessory', 'Materia']);
  const bad = Object.entries(gear.rows).filter(([, r]) => !slots.has(r[F('slot')]) || (r[F('who')] && r[F('who')].split('|').some(n => !names.has(n))) || (r[F('flags')].includes('2') && r[F('slot')] !== 'Weapon'));
  assert.equal(bad.length, 0, bad.slice(0, 5).map(([k, r]) => `${k} ${r[0]}`).join('\n'));
});
await test('unit passives: read for each form (Supreme Deva Akstar: Human killers, katana bonus, doublehand)', async () => {
  const P = JSON.parse(await fs.readFile(path.join(DATA, 'team-passives.json'), 'utf8')).rows;
  const fx = Gr.passivesOf(P, '100027427', 'NV3');
  assert.ok(fx['kP~Humans'] >= 125 && fx['c~T.Katana~pATK'] >= 50 && fx.DATK > 0, JSON.stringify(fx));
  assert.ok(Object.keys(P).length > 1500, `${Object.keys(P).length} units with passives`);
});
await test('gear: a unit that jumps is handed jump boosters; one that doesn\'t never is (Kain, Freya)', async () => {
  const items = [gi('Spear', 'Weapon', 'Sword', { st: [0, 0, 100, 0, 0, 0] }), gi('Dragoon Lore', 'Materia', 'Materia', { fx: { jmp: 200 } }), gi('Brawn', 'Materia', 'Materia', { fx: { pATK: 10 }, uniq: true })];
  const mats = r => ['M1', 'M2', 'M3', 'M4'].map(k => r.set[k]?.name).filter(Boolean);
  assert.ok(mats(Gr.optimize(hitter(), fightW({}), items, { jumps: 1 })).includes('Dragoon Lore'), 'jumper got no jump booster');
  assert.ok(!mats(Gr.optimize(hitter(), fightW({}), items, {})).includes('Dragoon Lore'), 'non-jumper got a jump booster');
  const P = JSON.parse(await fs.readFile(path.join(DATA, 'team-passives.json'), 'utf8')).rows;
  const units = JSON.parse(await fs.readFile(path.join(DATA, 'units.json'), 'utf8')), N = units.fields.indexOf('name');
  for (const n of ['Kain', 'Freya']) {
    const id = Object.keys(units.rows).find(k => units.rows[k][N] === n);
    assert.ok(P[id]?.some(r => /(^|,)jumps:1/.test(r[1])), `${n} not marked as a jumper`);
  }
  const F = k => gear.fields.indexOf(k);
  assert.ok(Object.values(gear.rows).filter(r => /(^|,)jmp:/.test(r[F('fx')])).length > 50, 'jump boosters not read');
});
await test('gear: Dearest Memories\' +1000 ATK counts for Richt only (its text says "for Richt only"); the rest counts for anyone', () => {
  const F = k => gear.fields.indexOf(k), row = Object.values(gear.rows).find(r => r[0] === 'Dearest Memories');
  assert.match(row[F('fx')], /c~U\.richt~fATK:1000/); assert.doesNotMatch(row[F('fx')], /(^|,)fATK:/); assert.match(row[F('fx')], /(^|,)pATK:100/);
  const it = { type: 'Materia', name: 'Dearest Memories', fx: { pATK: 100, 'c~U.richt~fATK': 1000 } };
  assert.deepEqual(Gr.condFx([it], [], {}, 'richt').on, { fATK: 1000 });
  assert.deepEqual(Gr.condFx([it], [], {}, 'kain').on, {});
  const sw = gi('Sword', 'Weapon', 'Sword', { st: [0, 0, 100, 0, 0, 0] }), dm = gi('Dearest Memories', 'Materia', 'Materia', { fx: { 'c~U.richt~fATK': 1000 }, uniq: true });
  const richt = hitter({ name: 'Richt' }), other = hitter();
  near(Gr.optimize(richt, fightW({}), [sw, dm]).tot.ATK - Gr.optimize(other, fightW({}), [sw, dm]).tot.ATK, 1000, 'Richt gets +1000 ATK, others none');
});
await test('gear: elemental resistance weighs each element by the damage it brings: party-wide and harder attacks count more', () => {
  // a Fire attack on everybody (3x, every turn) and an Ice attack on one unit (5x, every turn), and a non-elemental poke
  const f = Gr.fightOf([{ races: [], abil: { n: 3, phys: 0, mag: 3, els: { fire: 1, ice: 1 }, elW: { fire: [0, 3], ice: [5, 0] }, dmgW: [7, 3], ails: [] } }]);
  near(Gr.elShare(f, 'fire', 'phys'), 3 / (7 * 0.2 + 3), 'fire share for a hitter'); near(Gr.elShare(f, 'ice', 'phys'), 1 / 4.4, 'ice share for a hitter');
  assert.ok(Gr.elShare(f, 'fire', 'phys') > Gr.elShare(f, 'ice', 'phys'), 'the party-wide attack should count more for a non-tank');
  near(Gr.elShare(f, 'ice', 'tank'), 0.5, 'a tank takes the single-target Ice hit: 5 of 10');
  // harder hits count more: the same two attacks, Fire twice as strong
  const g = Gr.fightOf([{ races: [], abil: { n: 2, els: { fire: 1, ice: 1 }, elW: { fire: [0, 4], ice: [0, 2] }, dmgW: [0, 6], ails: [] } }]);
  near(Gr.elShare(g, 'fire', 'heal'), 2 / 3); near(Gr.elShare(g, 'ice', 'heal'), 1 / 3);
  // a hitter picks the Fire ring over the Ice ring here
  const rings = [gi('Fire Ring', 'Accessory', 'Accessory', { fx: { 'r~fire': 50 } }), gi('Ice Ring', 'Accessory', 'Accessory', { fx: { 'r~ice': 50 } })];
  const r = Gr.optimize(hitter(), f, rings);
  assert.equal([r.set.A1?.name, r.set.A2?.name].filter(Boolean)[0], 'Fire Ring');
  // old data with no damage weights: the share of attacks, as before
  near(Gr.elShare(fightW({}, { els: { fire: 2 } }), 'fire', 'tank'), 2 / 4);
});
await test('boss data: every boss read with attacks has damage weights by element (elW) and in all (dmgW)', async () => {
  const dir = path.join(DATA, 'team-events'); let n = 0, bad = [];
  for (const fn of (await fs.readdir(dir)).slice(0, 200)) {
    const d = JSON.parse(await fs.readFile(path.join(dir, fn), 'utf8'));
    for (const b of (d.groups || []).flatMap(g => g.bosses || [])) {
      if (!b.abil?.n) continue; n++;
      if (!b.abil.elW || !Array.isArray(b.abil.dmgW)) bad.push(`${fn} ${b.name}`);
      for (const [e, w] of Object.entries(b.abil.elW || {})) if (w[0] > b.abil.dmgW[0] + 1e-6 || w[1] > b.abil.dmgW[1] + 1e-6) bad.push(`${fn} ${b.name} ${e} over the total`);
    }
  }
  assert.ok(n > 50, `${n} bosses`); assert.equal(bad.length, 0, bad.slice(0, 5).join('\n'));
});
await test('gear: a tank reaches 100% on the boss\'s element when it can keep its HP and DEF, and won\'t trade them away for it', () => {
  const tank = () => { const t = mk('Knight', { powP: 20, lv: { ptank: 3 }, kit: ['equip|Hat', 'equip|Heavy Armor'] }); t.p.stats = [6000, 200, 150, 300, 100, 250]; return t; };
  // every boss attack is a physical Fire hit on the whole party
  const f = Gr.fightOf([{ races: [], abil: { n: 2, phys: 2, mag: 0, els: { fire: 2 }, elW: { fire: [0, 4] }, dmgW: [3, 4], ails: [] } }]);
  // cheap resistance: two 50% Fire rings next to a small HP ring: it takes both and gets to 100%
  const cheap = [gi('Fire Ring', 'Accessory', 'Accessory', { fx: { 'r~fire': 50 } }), gi('Fire Band', 'Accessory', 'Accessory', { fx: { 'r~fire': 50 } }), gi('HP Ring', 'Accessory', 'Accessory', { fx: { pHP: 5 } })];
  const r1 = Gr.optimize(tank(), f, cheap);
  assert.deepEqual([r1.set.A1?.name, r1.set.A2?.name].sort(), ['Fire Band', 'Fire Ring'], 'did not go for 100% Fire');
  assert.ok(r1.floor && r1.tot.HP >= r1.floor.HP - 1e-6, 'fell below its HP floor');
  // costly resistance: the only Fire gear is armor that gives up a third of its HP and DEF: it keeps the HP and DEF armor
  const costly = [gi('Flame Mail', 'Body', 'Heavy Armor', { fx: { 'r~fire': 100 } }), gi('Fortress', 'Body', 'Heavy Armor', { st: [0, 0, 0, 150, 0, 0], fx: { pHP: 40 } })];
  const r2 = Gr.optimize(tank(), f, costly);
  assert.equal(r2.set.Body?.name, 'Fortress', 'gave up its HP and DEF for resistance');
  // and when the trade is small (a little DEF), the resistance wins
  const small = [gi('Flame Mail', 'Body', 'Heavy Armor', { st: [0, 0, 0, 140, 0, 0], fx: { 'r~fire': 100 } }), gi('Fortress', 'Body', 'Heavy Armor', { st: [0, 0, 0, 150, 0, 0] })];
  assert.equal(Gr.optimize(tank(), f, small).set.Body?.name, 'Flame Mail', 'skipped 100% Fire for 10 DEF');
});
await test('gear data: conditions read off item lines (types, named sets, weapon elements, doublehand kinds, low HP)', async () => {
  const T = await import('./ffbe-team.mjs');
  assert.deepEqual(T.gearEffects(['Increase HP by 30% when equipped with a light shield']), { 'c~T.Light Shield~pHP': 30 });
  assert.deepEqual(T.gearEffects(['Increase SPR by 20% when equipped with Elven Ring, Elven Ring+ or Elven Ring++']), { 'c~N.elven ring|N.elven ring+|N.elven ring++~pSPR': 20 });
  assert.deepEqual(T.gearEffects(['Increase ATK by 30% when armed with a lightning weapon']), { 'c~E.lightning~pATK': 30 });
  assert.deepEqual(T.gearEffects(['Increase equipment ATK (50%) when armed with a single two-handed weapon']), { 'c~2h~dATK': 50 });
  assert.deepEqual(T.gearEffects(['Increase equipment ATK by 100% when armed with a single katana, spear or mace']), { 'c~T.Katana|T.Spear|T.Mace~dATK': 100 });
  assert.deepEqual(T.gearEffects(['Increase DEF by 30% when HP drops below 30% (max 1x)']), { 'c~low~pDEF': 30 });
  assert.deepEqual(T.gearEffects(['Gain Protect (Auto) at the start of a battle, on brave-shift or when revived', 'Increase LB gauge by 1.5 per turn', 'Increase resistance to Confusion by 50%']),
    { 'au~protect': 1, lbt: 1.5, 'a~confuse': 50 });
  const F = k => gear.fields.indexOf(k), by = n => Object.values(gear.rows).find(r => r[0] === n);
  assert.match(by('Uncollapsing Will')[F('fx')], /c~T\.Light Shield~pHP:30/);
  assert.equal(by('Uncollapsing Will')[F('flags')], '', 'Uncollapsing Will stacks');
  // a two-handed doublehand bonus holds with a two-handed weapon, not a one-handed one
  const two = { type: 'Great Sword', name: 'gs', two: true, els: [], fx: {} }, one = { type: 'Sword', name: 's', els: [], fx: {} }, mat = { type: 'Materia', name: 'm', fx: { 'c~2h~dATK': 50 } };
  assert.deepEqual(Gr.condFx([two, mat], [two]).on, { dATK: 50 }); assert.deepEqual(Gr.condFx([one, mat], [one]).on, {});
});
await test('gear data: effects read right on known items (Ribbon, Genji Glove, Engulfing Light++)', () => {
  const F = k => gear.fields.indexOf(k), by = n => Object.values(gear.rows).find(r => r[0] === n);
  assert.match(by('Ribbon')[F('fx')], /a~poison:100.*a~confuse:100/);
  assert.match(by('Genji Glove')[F('fx')], /pATK:40/); assert.ok(by('Genji Glove')[F('flags')].includes('d'));
  assert.match(by('Engulfing Light++')[F('fx')], /c~T.Rod~pMAG:150/); assert.match(by('Engulfing Light++')[F('fx')], /dMAG:150/);
});
await test('no-magic profiles only ever lower a form (levels, power, resistances)', () => {
  const fi = tu.fields.indexOf('noMagic'), FAM = tu.families, bad = [];
  let withSpells = 0;
  for (const [id, forms] of Object.entries(tu.rows)) for (const r of forms) {
    const nm = T.kv(r[fi]);
    if (nm._S) withSpells++;
    const res = T.kv(r[tu.fields.indexOf('resEl')]);
    for (const [k, v] of Object.entries(nm)) {
      const was = k === '_P' ? r[2] : k === '_M' ? r[3] : k[0] === '~' ? res[k.slice(1)] || 0 : FAM.includes(k) ? +r[1][FAM.indexOf(k)] : null;
      if (k !== '_S' && (was == null || v > was)) bad.push(`${id}: ${k} ${was} -> ${v}`);
    }
  }
  assert.equal(bad.length, 0, bad.slice(0, 5).join('\n'));
  assert.ok(withSpells > 1000, `${withSpells} forms with spells`);
});

/* ---------- 2b. the save export (teamsave.js, games/ffbe/save.js) on a made-up Exvius Offline save ---------- */
console.log('   save export');
const SV = await import(pathToFileURL(path.join(ROOT, 'site/games/ffbe/save.js')));
const xsrc = (await fs.readFile(path.join(ROOT, 'site/app/teamsave.js'), 'utf8')).replace(/^import .*$/gm, '');
const xtmp = path.join(path.dirname(tmp), 'teamsave.mjs');
await fs.writeFile(xtmp, `import { optimize, passivesOf } from ${JSON.stringify(pathToFileURL(gtmp).href)};
const load = async () => null, h = () => null, fmt = {}, toast = () => {}, adapter = async () => null, unzip = async () => null, sha256 = async () => '';
const CRC_T = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = b => { let c = 0xffffffff; for (const x of b) c = CRC_T[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
${xsrc}`);
const X = await import(pathToFileURL(xtmp));
const crypto = await import('node:crypto'), zlib = await import('node:zlib');
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const saveMap = JSON.parse(await fs.readFile(path.join(DATA, 'save-map.json'), 'utf8'));
const eo = JSON.parse(await fs.readFile(path.join(DATA, 'eo-items.json'), 'utf8')), known = { equip: new Set(eo.equip), materia: new Set(eo.materia) };
// the real gear list, the way gearData() reads it
const gF = k => gear.fields.indexOf(k), gkv = s => Object.fromEntries((s || '').split(',').filter(Boolean).map(x => { const i = x.lastIndexOf(':'); return [x.slice(0, i), +x.slice(i + 1)]; }));
const allItems = Object.entries(gear.rows).map(([key, r]) => ({ key, name: r[gF('name')], type: r[gF('type')], slot: r[gF('slot')], st: r[gF('stats')], els: r[gF('els')] ? r[gF('els')].split(',') : [], fx: gkv(r[gF('fx')]),
  who: r[gF('who')] ? new Set(r[gF('who')].split('|')) : null, two: (r[gF('flags')] || '').includes('2'), uniq: (r[gF('flags')] || '').includes('u'), dw: (r[gF('flags')] || '').includes('d'), fam: r[gF('name')].replace(/\s*\++$/, '').toLowerCase(), date: r[gF('date')] || '' }));
const byKey = new Map(allItems.map(x => [x.key, x]));
// real units as the Team Builder holds them
const uF = k => units.fields.indexOf(k), lst = s => (s || '').split(',').filter(Boolean);
const realMember = name => {
  const [id, row] = Object.entries(units.rows).find(([, r]) => r[uF('name')] === name);
  const r = tu.rows[id].at(-1), [tiers, levels, powP, powM, els, imp, imb, kil, own, ails, stats, elsP, elsM, resEl] = r, lv = {};
  tu.families.forEach((f, i) => (lv[f] = +levels[i] || 0));
  const p = { tiers: tiers.split(' '), lv, powP, powM, els: lst(els), imp: T.kv(imp), imb: lst(imb), kil: T.kv(kil), own: lst(own), ails: lst(ails), stats, elsP: lst(elsP), elsM: lst(elsM), resEl: T.kv(resEl), nm: '', sp: false };
  return { id, tier: p.tiers.at(-1), p, name, key: name.toLowerCase(), pow: Math.max(powP, powM), u: { name, kit: (row[uF('kit')] || []).map(i => units.kitTags[i]) } };
};
const PARTY = ['Determined Crimson Blade Rain', 'Light that Weaves Bonds Fina', 'Imperial Shield Wilhelm', 'A Shield to Protect Friends Daisy', 'Journey Seeker Bartz'].map(realMember);
const formId = uid => Object.entries(saveMap.units).filter(([, [u]]) => u === uid).map(([f]) => f).sort().pop();
let iidN = 1796188352325;
const row = (m, slots = 4) => ({ instance_id: String(iidN++), master_id: formId(m.id), level: 120, exp: 0, total_exp: 0, lb_level: 40, equipment: {}, materia: Array(slots).fill('0') });
const outsider = realMember('Folka');
const roster = [row(PARTY[0]), row(PARTY[1]), row(PARTY[2], 3), row(PARTY[3]), row(outsider)];
const ribbon = allItems.find(x => x.name === 'Ribbon').key.slice(1);
roster[4].equipment = { 1: '0', 2: '0', 3: '0', 4: '0', 5: ribbon, 6: '0' };
// a legacy copy: worn by a party unit but missing from inventory.equipment (it must survive the swap)
const legacy = allItems.find(x => x.name === 'Bronze Knife').key.slice(1);
roster[0].equipment = { 1: legacy, 2: '0', 3: '0', 4: '0', 5: '0', 6: '0' };
let sd = 7; const rr = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
const ownedItems = allItems.filter(() => rr() < 0.25);
const invEq = ownedItems.filter(x => x.slot !== 'Materia' && x.key.slice(1) !== ribbon && x.key.slice(1) !== legacy).map(x => ({ item_id: +x.key.slice(1), count: 1 + Math.floor(rr() * 2) }));
invEq.push({ item_id: +ribbon, count: 1 });
const invM = ownedItems.filter(x => x.slot === 'Materia').map(x => ({ item_type: 22, item_id: +x.key.slice(1), count: 1 + Math.floor(rr() * 2) }));
const save0 = { version: 2, meta: { client_build: 'test' }, identity: { handle_name: 'Rain' }, rank: { level: 250 }, currencies: { gil: 1, lapis_free: 0, lapis_paid: 0 },
  inventory: { items: [{ item_type: 23, item_id: 180, count: 10 }, ...invM], carry_items: [], equipment: invEq },
  party: { active_deck: 0, decks: Array.from({ length: 10 }, (_, i) => ({ id: i, name: `Party ${i + 1}`, members: i ? [] : [{ member_type: 0, disp_order: 0, instance_id: roster[4].instance_id }] })) },
  progress: { cleared_missions: [], cleared_challenges: {} }, roster, counts: { unit: roster.length, storage: 0 }, beasts: [], beast_decks: {} };
const CLIENTF = ['client/gamedata.xml', 'client/Cocos2dxPrefsFile.xml', 'client/auth.xml', 'client/LKCBK.dat'];
const clientBytes = Object.fromEntries(CLIENTF.map((k, i) => [k, crypto.randomBytes(200 + 100 * i)]));
// the original export, as Exvius Offline writes it (deflated entries)
const deflated = (name, b) => { const d = zlib.deflateRawSync(b); return { name, method: 8, crc: X.zipBytes.length >= 0 ? (b => { let c = 0xffffffff; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; } return (c ^ 0xffffffff) >>> 0; })(b) : 0, csize: d.length, usize: b.length, data: new Uint8Array(d) }; };
const campBytes0 = Buffer.from(JSON.stringify(save0));
const man0 = { game: 'exvius.offline', format: 'exvius-save-1', source_slot: 'Main', profile_name: 'Main', exported_at: '2026-12-12T00:00:00+0000',
  entries: Object.fromEntries([['campaign.json', campBytes0], ...CLIENTF.map(k => [k, clientBytes[k]])].map(([k, b]) => [k, { length: b.length, sha256: sha(b) }])) };
const zip0 = X.zipBytes([deflated('manifest.json', Buffer.from(JSON.stringify(man0))), deflated('campaign.json', campBytes0), ...CLIENTF.map(k => deflated(k, clientBytes[k]))]);
const unz = buf => { const out = new Map(), b = Buffer.from(buf); let e = b.length - 22; while (b.readUInt32LE(e) !== 0x06054b50) e--; let p = b.readUInt32LE(e + 16);
  for (let i = 0; i < b.readUInt16LE(e + 10); i++) { const m = b.readUInt16LE(p + 10), cs = b.readUInt32LE(p + 20), nl = b.readUInt16LE(p + 28), xl = b.readUInt16LE(p + 30), cl = b.readUInt16LE(p + 32), lo = b.readUInt32LE(p + 42);
    const name = b.subarray(p + 46, p + 46 + nl).toString(), ds = lo + 30 + b.readUInt16LE(lo + 26) + b.readUInt16LE(lo + 28), raw = b.subarray(ds, ds + cs);
    out.set(name, m === 8 ? zlib.inflateRawSync(raw) : Buffer.from(raw)); p += 46 + nl + xl + cl; } return out; };
// the export, end to end, with the page's own steps (openExport without the dialog)
const evX = events.find(([f]) => f.startsWith('the-ambitious-engineer'))[1], gX = evX.groups.at(-1), cX = T.ctxOf(gX.needs, evX, gX.bosses);
const fightX = Gr.fightOf(gX.bosses, cX), PX = JSON.parse(await fs.readFile(path.join(DATA, 'team-passives.json'), 'utf8')).rows;
const runExport = (addMissing, partyIn = [...PARTY, { ...realMember('Folka'), friend: true }]) => {
  const raw = X.rawEntries(zip0.buffer.slice(zip0.byteOffset, zip0.byteOffset + zip0.byteLength));
  const view = SV.exportView(save0, saveMap), { members, skipped } = X.matchCopies(partyIn, view.copies);
  const stock = SV.freeStock(save0, members.map(x => x.copy.iid));
  const shown = new Map(partyIn.filter(m => !m.friend).map(m => [m.id, Gr.optimize(m, fightX, allItems, Gr.passivesOf(PX, m.id, m.tier)).set]));
  const plan = X.planGear({ members, items: allItems, fight: fightX, P: PX, stock, known, addMissing, shown });
  const next = SV.writeParty(save0, { deck: 3, lead: 1, members: plan.members.map(x => ({ iid: x.copy.iid, set: Object.fromEntries(Object.entries(x.set).map(([k, v]) => [k, v.key])) })), add: plan.add });
  const camp = Buffer.from(JSON.stringify(next));
  const man = { ...man0, entries: { ...man0.entries, 'campaign.json': { length: camp.length, sha256: sha(camp) } } };
  const zip = X.zipBytes([deflated('manifest.json', Buffer.from(JSON.stringify(man))), deflated('campaign.json', camp), ...raw]);
  return { plan, skipped, next, zip, files: unz(zip), issues: SV.checkState(next, save0, known), shown };
};
const own0 = () => { const m = new Map(); for (const e of save0.inventory.equipment) m.set(`e${e.item_id}`, e.count); for (const e of save0.inventory.items) if (e.item_type === 22) m.set(`m${e.item_id}`, e.count); return m; };
const wornAll = s => { const m = new Map(); for (const r of s.roster) for (const id of [...Object.values(r.equipment), ...r.materia]) if (id !== '0') { const k = (byKey.get(`e${id}`) ? 'e' : 'm') + id; m.set(k, (m.get(k) || 0) + 1); } return m; };
if (process.env.SAVE_ZIP) await fs.writeFile(process.env.SAVE_ZIP, zip0); // the made-up save, to try by hand
const A = runExport(false), B = runExport(true);
await test('save export: every equipment and materia id the app knows is in Exvius Offline\'s own data', () => {
  const miss = allItems.filter(x => !(x.slot === 'Materia' ? known.materia : known.equip).has(x.key.slice(1)));
  assert.ok(eo.equip.length > 4000 && eo.materia.length > 1500, `${eo.equip.length} / ${eo.materia.length}`);
  assert.equal(miss.length, 0, miss.slice(0, 5).map(x => x.name).join(', '));
});
await test('save export: the zip passes Exvius Offline\'s import checks (only its six names, sizes and SHA-256 match the manifest)', () => {
  for (const R of [A, B]) {
    assert.deepEqual([...R.files.keys()].sort(), ['campaign.json', 'manifest.json', ...CLIENTF].sort());
    const man = JSON.parse(R.files.get('manifest.json'));
    assert.ok(man.game === 'exvius.offline' && man.format === 'exvius-save-1');
    for (const k of ['campaign.json', ...CLIENTF]) assert.ok(R.files.get(k).length === man.entries[k].length && sha(R.files.get(k)) === man.entries[k].sha256, k);
  }
});
await test('save export: the client files come back byte for byte (copied packed, never unpacked)', () => { for (const k of CLIENTF) assert.equal(sha(A.files.get(k)), sha(clientBytes[k]), k); });
await test('save export: the app\'s own save reader verifies the new zip and shows the party in slot 4', async () => {
  const acc = await SV.parse(new Map([['campaign.json', new Uint8Array(A.files.get('campaign.json'))], ['manifest.json', new Uint8Array(A.files.get('manifest.json'))]]), saveMap, { sha256: async b => sha(Buffer.from(b)) });
  const p = acc.parties.find(x => x.name === 'Party 4');
  assert.deepEqual(p.members.filter(Boolean).map(m => m.uid), PARTY.slice(0, 4).map(m => m.id));
});
await test('save export: Exvius Offline\'s save rules hold (slots 1-6, known ids, decks, leader, counts), owned only and adding', () => {
  assert.deepEqual(A.issues, []); assert.deepEqual(B.issues, []);
  const d = A.next.party.decks.find(x => x.id === 3);
  assert.deepEqual(d.members.map(m => [m.disp_order, m.member_type]), [[0, 1], [1, 0], [2, 1], [3, 1]], 'leader (member_type 0, as the game writes it) is the second unit, the rest 1');
});
await test('save export: owned only never wears more copies than the save owns, and adds nothing', () => {
  assert.deepEqual(A.plan.add, {});
  const own = own0(); own.set(`e${legacy}`, 1);
  const over = [...wornAll(A.next)].filter(([k, n]) => n > (own.get(k) || 0));
  assert.equal(over.length, 0, over.map(([k, n]) => `${byKey.get(k)?.name} ${n}/${own.get(k) || 0}`).join('; '));
  assert.deepEqual(A.next.inventory.items, [...save0.inventory.items], 'materia list unchanged');
});
await test('save export: the outsider keeps its only Ribbon; a copy worn only on a unit is kept in the item list when swapped off', () => {
  assert.equal(A.next.roster[4].equipment['5'], ribbon);
  for (const r of A.next.roster.slice(0, 4)) assert.ok(!Object.values(r.equipment).includes(ribbon));
  assert.equal(A.next.inventory.equipment.find(e => String(e.item_id) === legacy)?.count, 1);
});
await test('save export: units not in the save and the friend are left out and named; a 3-slot copy gets 3 materia', () => {
  assert.deepEqual(A.skipped.map(x => x.name), ['Journey Seeker Bartz', 'Folka']);
  assert.equal(A.next.roster[2].materia.length, 3);
  for (const r of A.next.roster.slice(0, 4)) assert.ok(r.equipment['1'] !== '0' && r.materia.some(x => x !== '0'), 'a unit got no weapon or materia');
});
await test('save export: a copy awakened from a form with no slots (its save list is []) gets its form\'s materia slots, as the game shows them', async () => {
  const s0 = JSON.parse(JSON.stringify(save0)), view = SV.exportView(s0, saveMap), { members } = X.matchCopies([PARTY[0]], view.copies);
  const r = s0.roster.find(x => String(x.instance_id) === members[0].copy.iid); r.materia = [];
  members[0].copy.slots = 0; // what the save's list says
  const unitOf = async id => JSON.parse(await fs.readFile(path.join(DATA, 'units', `${id}.json`), 'utf8'));
  await X.formSlots(members, unitOf);
  const form = (await unitOf(members[0].copy.uid)).forms.find(f => f.label === members[0].copy.f);
  assert.equal(members[0].copy.slots, form.slots, 'slots not taken from the form'); assert.ok(form.slots >= 4);
  const plan = X.planGear({ members, items: allItems, fight: fightX, P: PX, stock: SV.freeStock(s0, members.map(x => x.copy.iid)), known, addMissing: false });
  const next = SV.writeParty(s0, { deck: 3, lead: 0, members: plan.members.map(x => ({ iid: x.copy.iid, slots: x.copy.slots, set: Object.fromEntries(Object.entries(x.set).map(([k, v]) => [k, v.key])) })), add: {} });
  const mat = next.roster.find(x => String(x.instance_id) === members[0].copy.iid).materia;
  assert.equal(mat.length, 4, 'materia list not as long as the form\'s slots'); assert.ok(mat.some(x => x !== '0'), 'no materia worn');
  assert.deepEqual(SV.checkState(next, s0, known), []);
  // never shorter than the save's list, and a list without a slot count from the page is kept as long as it is
  const keep = SV.writeParty(save0, { deck: 3, lead: 0, members: [{ iid: members[0].copy.iid, slots: 1, set: {} }], add: {} });
  assert.equal(keep.roster.find(x => String(x.instance_id) === members[0].copy.iid).materia.length, save0.roster.find(x => String(x.instance_id) === members[0].copy.iid).materia.length);
});
await test('save export: adding wears the sets the cards show, adds exactly the missing copies, and only known ids', () => {
  for (const x of B.plan.members) for (const [k, it] of Object.entries(B.shown.get(x.m.id))) if (it && (!k.startsWith('M') || ['M1', 'M2', 'M3', 'M4'].indexOf(k) < x.copy.slots)) assert.equal(x.set[k]?.key, it.key, `${x.m.name} ${k}`);
  const own = own0(), need = wornAll(B.next);
  for (const r of save0.roster.slice(4)) for (const id of Object.values(r.equipment)) if (id !== '0') need.set(`e${id}`, need.get(`e${id}`));
  for (const [k, n] of Object.entries(B.plan.add)) { assert.ok((k[0] === 'e' ? known.equip : known.materia).has(k.slice(1)), k); assert.ok(n > 0); }
  const after = new Map(); for (const e of B.next.inventory.equipment) after.set(`e${e.item_id}`, e.count); for (const e of B.next.inventory.items) if (e.item_type === 22) after.set(`m${e.item_id}`, e.count);
  for (const [k, n] of Object.entries(B.plan.add)) assert.equal(after.get(k), (own.get(k) || (k === `e${legacy}` ? 1 : 0)) + n, `${byKey.get(k)?.name}`);
  assert.ok(Object.keys(B.plan.add).length > 0, 'nothing was added (the test save owns too much)');
});
await test('save export: an edited campaign.json is refused by the reader; a zip with another file in it is refused', async () => {
  const bad = Buffer.from(A.files.get('campaign.json')); bad[bad.length - 2] = 0x20;
  await assert.rejects(SV.parse(new Map([['campaign.json', new Uint8Array(bad)], ['manifest.json', new Uint8Array(A.files.get('manifest.json'))]]), saveMap, { sha256: async b => sha(Buffer.from(b)) }));
  const extra = X.zipBytes([deflated('manifest.json', Buffer.from('{}')), deflated('evil.txt', Buffer.from('x'))]);
  assert.throws(() => X.rawEntries(extra.buffer.slice(extra.byteOffset, extra.byteOffset + extra.byteLength)), /never does/);
});
await test('save export: client files follow the manifest (a file it marks null is absent, as real exports do; anything else is refused)', () => {
  const raw = X.rawEntries(zip0.buffer.slice(zip0.byteOffset, zip0.byteOffset + zip0.byteLength));
  const noPrefs = raw.filter(r => r.name !== 'client/Cocos2dxPrefsFile.xml'), manNull = { entries: { ...man0.entries, 'client/Cocos2dxPrefsFile.xml': null } };
  X.clientMatches(raw, man0); X.clientMatches(noPrefs, manNull);
  assert.throws(() => X.clientMatches(noPrefs, man0), /doesn't match/, 'listed but missing');
  assert.throws(() => X.clientMatches(raw, manNull), /doesn't match/, 'marked null but present');
  const short = raw.map(r => (r.name === 'client/auth.xml' ? { ...r, usize: r.usize + 1 } : r));
  assert.throws(() => X.clientMatches(short, man0), /doesn't match/, 'wrong size');
});
await test('save export: checkState catches an unknown item, a sixth member and a worn copy nobody owns', () => {
  const s = structuredClone(A.next);
  s.roster[0].equipment['3'] = '999999999';
  s.party.decks[3].members.push(...Array.from({ length: 2 }, (_, i) => ({ member_type: 0, disp_order: 4 + i, instance_id: s.roster[4].instance_id })));
  s.roster[1].materia[0] = [...known.materia].find(id => !s.inventory.items.some(e => String(e.item_id) === id));
  const issues = SV.checkState(s, save0, known).join(' | ');
  assert.match(issues, /999999999 is not in Exvius Offline's data/); assert.match(issues, /6 members/); assert.match(issues, /worn by 1, owned 0/);
});

/* ---------- 3. the page ---------- */
if (process.argv.includes('--browser')) {
  console.log('3. The page (http://localhost:8765)');
  const { chromium } = createRequire(import.meta.url)('playwright'); // the pre-installed Playwright (found through NODE_PATH)
  const ver = JSON.parse(await fs.readFile(path.join(ROOT, 'site/changelog.json'), 'utf8'))[0].version;
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 412, height: 2000 } });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(v => { localStorage['ffbe:seenVersion'] = v; }, ver);
  const go = async q => { await p.goto(`http://localhost:8765/#/team?pool=all&u=,,,,&fr=&${q}`); await p.reload(); await p.waitForSelector('.tbring-r'); await p.waitForTimeout(500); };
  const names = async () => (await p.locator('.tslot-name').allInnerTexts());
  const fit = async () => +(await p.locator('.ts-fit b').innerText()).replace('%', '');
  const auto = async (label = /^Auto-pick$/) => { await p.locator('button', { hasText: label }).click(); await p.waitForTimeout(1500); };
  const EVS = ['the-ambitious-engineer-and-the-darkening-cloud', 'vs-knight-of-ruin-sterne', 'dark-symphony', 'eggstinction', 'chronicle-battle-gilgamesh'];

  await test('closest alternatives: the fit each one shows is the fit you get after tapping it (5 events x 3 slots)', async () => {
    const bad = [];
    for (const ev of EVS) {
      await go(`ev=${ev}`); await auto();
      for (const slot of [0, 2, 'f']) {
        await (slot === 'f' ? p.locator('.tslot').last() : p.locator('.tslot').nth(slot)).click();
        await p.waitForSelector('.talts li');
        const row = p.locator('.talts li').first(), shown = +(await row.locator('.tp-gain').innerText()).match(/\d+/)[0], who = await row.locator('.tp-t > b').innerText();
        await row.locator('button').click(); await p.waitForTimeout(300);
        const got = await fit(), now = await names();
        if (got !== shown || !now.includes(who)) bad.push(`${ev} slot ${slot}: ${who} showed ${shown}%, got ${got}%${now.includes(who) ? '' : ' (not swapped in)'}`);
      }
    }
    assert.equal(bad.length, 0, bad.join('\n'));
  });
  await test('Another team: 4 presses, no party unit is picked twice, a kept unit stays, Undo goes back', async () => {
    await go(`ev=${EVS[0]}`); await auto();
    await p.locator('.tslot').first().click(); await p.locator('button', { hasText: 'Keep for auto-pick' }).click(); await p.waitForTimeout(300);
    const kept = (await names())[0], seen = new Set((await names()).slice(1, 5));
    let last;
    for (let k = 0; k < 4; k++) {
      last = await names();
      await auto('Another team');
      const now = await names();
      assert.equal(now[0], kept, 'kept unit moved');
      for (const n of now.slice(1, 5)) { assert.ok(!seen.has(n), `${n} picked again on press ${k + 1}`); seen.add(n); }
    }
    // the closest alternatives keep the set-aside units out too, and say so; each shows its job
    const cur = await names();
    await p.locator('.tslot').nth(2).click(); await p.waitForSelector('.talts li');
    const alts = await p.locator('.talts li .tp-t > b').allInnerTexts();
    const back = alts.filter(n => seen.has(n) && !cur.includes(n));
    assert.equal(back.length, 0, `set-aside units offered: ${back.join(', ')}`);
    assert.match(await p.locator('.talts').innerText(), /set aside by Another team/);
    assert.ok(await p.locator('.talts li .talts-types .ttype').count() > 0, 'no job pills');
    await p.locator('dialog.tsheet button', { hasText: 'Close' }).click();
    await p.locator('.toast.undo button').click(); await p.waitForTimeout(300);
    assert.deepEqual(await names(), last, 'Undo');
  });
  await test('missions on the page: Party of 4 fills 4 slots, only FFXIII picks FFXIII units, saved in the address', async () => {
    await go('ev=vs-knight-of-ruin-sterne');
    await p.locator('.tmis-r:has-text("Party of 4") input').check(); await p.waitForTimeout(300); await auto();
    assert.equal((await p.locator('.tslot:not(.empty)').count()) - 1, 4, 'own slots filled');
    assert.match(p.url(), /ms=\d/);
    await go('ev=beasts-hemmed-in-stone');
    await p.locator('.tmis-r:has-text("only") input').check(); await p.waitForTimeout(300); await auto();
    const origins = await p.evaluate(async () => {
      const ix = await (await fetch('games/ffbe/data/units.json')).json(), oi = ix.fields.indexOf('origin'), ni = ix.fields.indexOf('name');
      const byName = new Map(Object.values(ix.rows).map(r => [r[ni], r[oi]]));
      return [...document.querySelectorAll('.tslot-name')].map(x => byName.get(x.textContent));
    });
    assert.ok(origins.length === 6 && origins.every(o => o === 'FFXIII'), origins.join(', '));
  });
  await test('Exclude: the unit leaves the party and is never picked, offered or recommended until brought back', async () => {
    await p.evaluate(() => localStorage.removeItem('ffbe:team.exclude'));
    await go(`ev=${EVS[0]}`); await auto();
    const first = (await names())[0];
    await p.locator('.tslot').first().click(); await p.locator('dialog button', { hasText: /^Exclude$/ }).click(); await p.waitForTimeout(300);
    assert.ok(!(await names()).includes(first), 'still in the party');
    for (let k = 0; k < 3; k++) { await auto(k ? 'Another team' : /^Auto-pick$/); assert.ok(!(await names()).includes(first), `picked again (press ${k + 1})`); }
    await p.locator('.tslot').nth(1).click(); await p.waitForSelector('.talts li');
    assert.ok(!(await p.locator('.talts li .tp-t > b').allInnerTexts()).includes(first), 'offered as an alternative');
    await p.locator('dialog button', { hasText: /^Close$/ }).click();
    assert.ok(!(await p.locator('.trecs .trec-n').allInnerTexts()).includes(first), 'still recommended');
    // the picker: search for it, it is gone; exclude a second unit from the picker's ✕
    await p.locator('.tslot').nth(1).click(); await p.locator('dialog button', { hasText: /^Change$/ }).click();
    await p.locator('dialog .search-in').fill(first); await p.waitForTimeout(400);
    assert.ok(!(await p.locator('dialog .tprow b').allInnerTexts()).includes(first), 'in the picker');
    await p.locator('dialog .search-in').fill(''); await p.waitForTimeout(400);
    const second = await p.locator('dialog .tprow b').first().innerText();
    await p.locator('dialog .tp-ex').first().click(); await p.waitForTimeout(300);
    assert.ok(!(await p.locator('dialog .tprow b').allInnerTexts()).includes(second), 'picker ✕ did not exclude');
    await p.locator('dialog button', { hasText: /^Close$/ }).click();
    assert.deepEqual((await p.locator('.texcl .chip').allInnerTexts()).map(t => t.replace(/\s*✕/, '')).sort(), [first, second, 'Bring all back'].sort());
    // kept after a reload, and the chip brings it back
    await p.reload(); await p.waitForSelector('.texcl');
    await p.locator('.texcl .chip', { hasText: 'Bring all back' }).click(); await p.waitForTimeout(300);
    assert.equal(await p.locator('.texcl .chip').count(), 0);
    assert.deepEqual(await p.evaluate(() => JSON.parse(localStorage['ffbe:team.exclude'] || '{}')), {});
  });
  await test('Equipment section: a set for every member, all out by the event with the date switch on, newer gear with it off', async () => {
    await go('ev=the-ambitious-engineer-and-the-darkening-cloud&d=1'); await auto();
    await p.waitForSelector('.tgear');
    assert.equal(await p.locator('.tgear').count(), await p.locator('.tslot:not(.empty)').count());
    const dates = async () => { for (const d of await p.locator('.tgear').all()) await d.evaluate(e => { e.open = true; }); return (await p.locator('.tg-date').allInnerTexts()).filter(Boolean).map(t => new Date(t.replace('~', '')).toISOString().slice(0, 10)); };
    const on = await dates();
    assert.ok(on.length > 20 && on.every(d => d <= '2017-07-14'), `latest ${on.sort().pop()}`);
    await p.locator('#t-gear input[role=switch]').uncheck(); await p.waitForTimeout(1500);
    const off = await dates();
    assert.ok(off.some(d => d > '2017-07-14'), 'nothing newer with the limit off');
    assert.match(p.url(), /gd=0/);
    assert.ok((await p.locator('.tg-own').count()) > 0 && (await p.locator('.tg-own').first().innerText()).includes('own passives'), 'own passives line missing');
  });
  await test('Copy gear list: equipment and materia with counts that add up to what the cards suggest', async () => {
    await p.locator('#t-gear input[role=switch]').check(); await p.waitForTimeout(1500);
    await p.evaluate(() => { window.__copied = null; navigator.clipboard.writeText = async t => { window.__copied = t; }; });
    await p.locator('.tg-copy').click();
    const txt = await p.evaluate(() => window.__copied);
    assert.ok(txt && /^Suggested gear: /.test(txt) && txt.includes('\nEquipment (') && txt.includes('\nMateria ('), String(txt).slice(0, 200));
    const n = re => +txt.match(re)[1];
    const sum = part => txt.split(part)[1].split('\n\n')[0].split('\n').slice(1).reduce((a, l) => a + (parseInt(l) || 0), 0);
    assert.equal(sum('\nEquipment ('), n(/Equipment \((\d+)\)/));
    assert.equal(sum('\nMateria ('), n(/Materia \((\d+)\)/));
    const own = await p.locator('.tgear').evaluateAll(els => els.filter(e => !e.gearSet.friend).reduce((a, e) => a + e.gearSet.items.length, 0));
    assert.equal(n(/Equipment \((\d+)\)/) + n(/Materia \((\d+)\)/), own, 'counts match the cards (friend left out)');
    await p.waitForSelector('.toast');
  });
  await test('Export to save (Exvius Offline side): import a save, export the party, the zip carries it (owned only, then adding)', async () => {
    const zpath = path.join(path.dirname(tmp), 'Main-2026-12-12.zip');
    await fs.writeFile(zpath, zip0);
    await p.evaluate(() => { localStorage['ffbe:source'] = '"offline"'; });
    await p.goto('http://localhost:8765/#/account?tab=save'); await p.reload();
    await p.locator('input[type=file]:not([webkitdirectory])').first().setInputFiles(zpath);
    await p.waitForFunction(() => !!localStorage['ffbe:offline.account'], null, { timeout: 30000 });
    await p.goto('http://localhost:8765/#/team?pool=box&od=0&u=,,,,&fr=&ev=the-ambitious-engineer-and-the-darkening-cloud'); await p.reload();
    await p.waitForSelector('.tbring-r'); await p.waitForTimeout(500); await auto();
    await p.waitForSelector('#t-gear .tg-acts button:has-text("Export to save")', { state: 'attached', timeout: 60000 });
    await p.locator('#t-gear button', { hasText: 'Export to save' }).click();
    await p.locator('dialog.texport input[type=file]').setInputFiles(zpath);
    await p.waitForSelector('.tx-unit', { timeout: 30000 });
    const inSave = await p.locator('.tslot').evaluateAll(els => els.slice(0, 5).filter(e => !e.classList.contains('empty')).map(e => e.querySelector('.tslot-name').textContent)); // the friend is the sixth
    assert.equal(await p.locator('.tx-unit').count(), inSave.length, 'every party unit is in the save');
    assert.match(await p.locator('dialog.texport').innerText(), /Left out: .*friend unit/);
    assert.equal(await p.locator('.tx-added').count(), 0, 'owned only adds nothing');
    const save = async () => { const [d] = await Promise.all([p.waitForEvent('download'), p.locator('dialog.texport button', { hasText: 'Save the new save zip' }).click()]); return unz(await fs.readFile(await d.path())); };
    const a = await save();
    await p.locator('dialog.texport input[role=switch]').check();
    await p.waitForSelector('.tx-add');
    const b = await save();
    for (const f of [a, b]) {
      const man = JSON.parse(f.get('manifest.json')), camp = JSON.parse(f.get('campaign.json'));
      assert.equal(sha(f.get('campaign.json')), man.entries['campaign.json'].sha256);
      for (const k of CLIENTF) assert.equal(sha(f.get(k)), sha(clientBytes[k]), k);
      assert.deepEqual(SV.checkState(camp, save0, known), []);
      const deck = camp.party.decks.find(d => d.members.length === inSave.length && d.id !== 0);
      assert.ok(deck, 'no party slot holds the exported party');
      assert.equal(deck.members.filter(m => m.member_type === 0).length, 1, 'exactly one leader (member_type 0)');
    }
    assert.deepEqual(JSON.parse(a.get('campaign.json')).inventory.items, save0.inventory.items, 'owned only changed the materia list');
    assert.ok((await p.locator('.tx-added').count()) > 0, 'adding added nothing');
    await p.locator('dialog.texport button', { hasText: 'Close' }).click();
    await p.evaluate(() => { localStorage['ffbe:source'] = '"official"'; });
  });
  await test('Export to save with Christmas Thief Xon (a unit only Exvius Offline has): his copy goes into the party slot', async () => {
    // the made-up save again, with Xon in its roster (save-map: his game ids -> eo-820990407)
    const xon = { ...row({ id: 'eo-820990407' }), master_id: formId('eo-820990407') };
    assert.ok(xon.master_id, 'save-map has no game id for Xon');
    const save1 = { ...save0, roster: [...save0.roster, xon], counts: { ...save0.counts, unit: save0.roster.length + 1 } };
    const camp1 = Buffer.from(JSON.stringify(save1));
    const man1 = { ...man0, entries: { ...man0.entries, 'campaign.json': { length: camp1.length, sha256: sha(camp1) } } };
    const zpath = path.join(path.dirname(tmp), 'Main-xon.zip');
    await fs.writeFile(zpath, X.zipBytes([deflated('manifest.json', Buffer.from(JSON.stringify(man1))), deflated('campaign.json', camp1), ...CLIENTF.map(k => deflated(k, clientBytes[k]))]));
    await p.evaluate(() => { localStorage['ffbe:source'] = '"offline"'; });
    await p.goto('http://localhost:8765/#/account?tab=save'); await p.reload();
    await p.evaluate(() => { delete localStorage['ffbe:offline.account']; });
    await p.locator('input[type=file]:not([webkitdirectory])').first().setInputFiles(zpath);
    await p.waitForFunction(() => !!localStorage['ffbe:offline.account'], null, { timeout: 30000 });
    await p.goto('http://localhost:8765/#/team?pool=box&od=0&u=eo-820990407,,,,&fr=&ev=the-ambitious-engineer-and-the-darkening-cloud'); await p.reload();
    await p.waitForSelector('.tbring-r'); await p.waitForTimeout(800);
    assert.equal(await p.locator('.tslot-name').first().textContent(), 'Christmas Thief Xon');
    assert.equal(await p.locator('.tslot-own').first().textContent(), 'In your box');
    await p.waitForSelector('#t-gear .tg-acts button:has-text("Export to save")', { state: 'attached', timeout: 60000 });
    await p.locator('#t-gear button', { hasText: 'Export to save' }).click();
    await p.locator('dialog.texport input[type=file]').setInputFiles(zpath);
    await p.waitForSelector('.tx-unit', { timeout: 30000 });
    assert.match(await p.locator('.tx-unit').first().innerText(), /Christmas Thief Xon/);
    const [d] = await Promise.all([p.waitForEvent('download'), p.locator('dialog.texport button', { hasText: 'Save the new save zip' }).click()]);
    const f = unz(await fs.readFile(await d.path())), camp = JSON.parse(f.get('campaign.json'));
    assert.equal(sha(f.get('campaign.json')), JSON.parse(f.get('manifest.json')).entries['campaign.json'].sha256);
    assert.deepEqual(SV.checkState(camp, save1, known), []);
    assert.ok(camp.party.decks.some(dk => dk.id !== 0 && dk.members.some(m => m.instance_id === xon.instance_id)), 'no party slot holds Xon');
    await p.locator('dialog.texport button', { hasText: 'Close' }).click();
    await p.evaluate(() => { localStorage['ffbe:source'] = '"official"'; });
  });
  await test('enhancements on the page: by the event date (Primm\'s Rush +40% at a 2017 event), all with the switch off, and a save copy\'s own', async () => {
    const est = async q => { await p.goto(`http://localhost:8765/#/team?u=304000204~6,,,,&fr=&ev=eo-772${q}`); await p.reload(); await p.waitForSelector('.test-sum', { timeout: 60000 }); return p.locator('.test').innerText(); };
    let t = await est('');
    assert.match(t, /party buff ATK and MAG \+40% \(Primm's Rush\)/); assert.match(t, /Primm \(no Global date\) [^;]*Rush/); assert.match(t, /\(out after 24 Jul 2017\) Haunting Guard/);
    t = await est('&gd=0');
    assert.match(t, /\+250% \(Primm's enhanced Rush\)/); assert.doesNotMatch(t, /not counted/);
    // a save whose Primm has only Molotov +2: Rush counts without its enhancements, and the note says why
    const inst = '1796188399999', camp = { ...save0, roster: [{ instance_id: inst, master_id: '304000206', level: 100, exp: 0, total_exp: 0, lb_level: 20, equipment: {}, materia: ['0', '0', '0', '0'] }],
      party: { active_deck: 0, decks: [{ id: 0, name: 'Party 1', members: [{ member_type: 0, disp_order: 0, instance_id: inst }] }] }, counts: { unit: 1, storage: 0 }, exvius_sublimation: { skills: { [inst]: { 709628: '709629' } } } };
    const cb = Buffer.from(JSON.stringify(camp));
    const man = { ...man0, entries: { ...man0.entries, 'campaign.json': { length: cb.length, sha256: sha(cb) } } };
    const zpath = path.join(path.dirname(tmp), 'Primm-2026-12-20.zip');
    await fs.writeFile(zpath, X.zipBytes([deflated('manifest.json', Buffer.from(JSON.stringify(man))), deflated('campaign.json', cb), ...CLIENTF.map(k => deflated(k, clientBytes[k]))]));
    await p.evaluate(() => { localStorage['ffbe:source'] = '"offline"'; });
    await p.goto('http://localhost:8765/#/account?tab=save'); await p.reload();
    await p.locator('input[type=file]:not([webkitdirectory])').first().setInputFiles(zpath);
    await p.waitForFunction(() => /304000204/.test(localStorage['ffbe:offline.account'] || ''), null, { timeout: 30000 });
    t = await est('&gd=0');
    assert.match(t, /Rush \(your copy doesn't have it\)|your copy doesn't have it\) [^;]*Rush/, t.slice(0, 600)); assert.match(t, /party buff ATK and MAG \+40%/);
    await p.evaluate(() => { localStorage['ffbe:source'] = '"official"'; });
  });
  await test('whole-party gear: the party note, job chips that re-gear a unit, and sections that fold and open from their tab', async () => {
    await p.goto('http://localhost:8765/#/team?u=304000204~6,212001004~6,212000103~6,204000304~6,100006105~6&fr=&ev=eo-772&gd=0'); await p.reload();
    await p.waitForSelector('.tg-party', { timeout: 90000 });
    const note = await p.locator('.tg-party').innerText();
    assert.match(note, /Primm · Magic damage \(geared for this instead of support: it deals the most/);
    const primm = p.locator('details.tgear').filter({ hasText: 'Primm' }).first();
    await primm.evaluate(e => (e.open = true));
    assert.ok(await primm.locator('.tg-adj').count() > 0, 'pieces marked as adjusted for the party');
    await primm.locator('.tg-roles button', { hasText: 'Support' }).click();
    await p.waitForFunction(() => /Primm · Support/.test(document.querySelector('.tg-party')?.innerText || ''), null, { timeout: 60000 });
    assert.match(await p.locator('.tg-party').innerText(), /Primm · Support/);
    // folding
    assert.ok(await p.locator('#t-cover .sec-fold').count() === 1);
    await p.locator('#t-cover .sec-fold').click();
    assert.ok(await p.locator('#t-cover').evaluate(e => e.classList.contains('folded') && e.offsetHeight < 80));
    await p.reload(); await p.waitForSelector('#t-cover .sec-fold');
    assert.ok(await p.locator('#t-cover').evaluate(e => e.classList.contains('folded')), 'remembered');
    await p.locator('a.jump[data-id="t-cover"]').click();
    assert.ok(await p.locator('#t-cover').evaluate(e => !e.classList.contains('folded')), 'its tab opens it');
  });
  await test('turn-limit mission on the page: the check under the estimate, the mission list, and auto-pick leaning on damage', async () => {
    const run = async ms => {
      await p.goto(`http://localhost:8765/#/team?u=,,,,&fr=&ev=city-of-daemons${ms}&gd=0&pool=all`); await p.reload();
      await p.waitForSelector('.tbring-r'); await p.waitForTimeout(300); await auto();
      await p.waitForSelector('.tg-party', { timeout: 90000 });
    };
    await run('&ms=3');
    await p.waitForSelector('.test-turn', { timeout: 60000 });
    const t = await p.locator('.test-turn').innerText();
    assert.match(t, /Mission "Clear within 5 turns total": about \d+ turns \(Wave 1: \d+, Wave 2: \d+\)/);
    const withMis = +t.match(/about (\d+) turns/)[1];
    await p.waitForFunction(() => /turns with the suggested gear/.test(document.querySelector('.tmis')?.innerText || ''), null, { timeout: 30000 });
    await run('&ms=');
    assert.equal(await p.locator('.test-turn').count(), 0, 'no mission ticked: no check');
    // the same party without the mission, counted against the same limit
    await p.locator('.tmis-r').nth(3).locator('input').check(); await p.waitForSelector('.test-turn', { timeout: 90000 });
    const without = +(await p.locator('.test-turn').innerText()).match(/about (\d+) turns/)[1];
    assert.ok(withMis < without, `auto-pick with the mission: ${withMis} turns, without: ${without}`);
  });
  await test('party cards: what each unit brings, its fit, where it comes from and its six stats; no unit reaches past its card', async () => {
    await go(`ev=${EVS[2]}`); await auto();
    const r = await p.evaluate(() => [...document.querySelectorAll('.tslot:not(.empty)')].map(s => {
      const top = Math.min(...[...s.querySelectorAll('.tslot-stage img')].map(i => i.getBoundingClientRect()).filter(x => x.height).map(x => x.top));
      return { brings: !!s.querySelector('.tslot-brings')?.textContent, fit: /fit|little/.test(s.querySelector('.tslot-fit')?.textContent || ''), own: !!s.querySelector('.tslot-own')?.textContent,
        stats: s.querySelectorAll('.tslot-stv').length, inside: !Number.isFinite(top) || top >= s.getBoundingClientRect().top, h: s.getBoundingClientRect().height };
    }));
    assert.ok(r.length >= 5, 'cards: ' + r.length);
    for (const c of r) assert.ok(c.brings && c.fit && c.own && c.stats === 6 && c.inside, JSON.stringify(c));
    assert.ok(Math.max(...r.map(c => c.h)) < 400, 'card height ' + Math.max(...r.map(c => c.h)));
  });
  await test('phone tab bar: one row along the bottom (its tabs sit in .nav-in, which carries the layout)', async () => {
    const r = await p.evaluate(() => {
      const nav = document.querySelector('nav.nav'), tabs = [...nav.querySelectorAll('.nav-in > a, .nav-in > button')].filter(x => x.offsetParent);
      return { h: nav.getBoundingClientRect().height, n: tabs.length, tops: new Set(tabs.map(x => Math.round(x.getBoundingClientRect().top))).size };
    });
    assert.ok(r.n >= 5 && r.tops === 1 && r.h < 100, JSON.stringify(r));
  });
  await test('no page errors', () => assert.deepEqual(errs, []));
  await b.close();
}

await fs.rm(path.dirname(tmp), { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
