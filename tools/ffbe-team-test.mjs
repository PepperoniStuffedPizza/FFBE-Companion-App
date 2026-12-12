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
  eventArt = async () => null, artFor = () => null, bannerImg = () => null, readAccount = () => null, scoped = k => k;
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
await test('turn limit: damage and breaks x1.5, defence unchanged, the original list untouched', () => {
  const ns = T.withMissions(base, [{ k: 'turns', n: 5, t: 'Clear within 5 turns' }]);
  near(ns.find(n => n.k === 'dmg').w, 3, 'dmg');
  near(ns.find(n => n.fam === 'breaks').w, 3, 'breaks');
  near(ns.find(n => n.fam === 'mitig').w, 2, 'mitig');
  near(base[0].w, 2, 'original dmg weight');
  assert.match(ns.find(n => n.k === 'dmg').why, /Mission: Clear within 5 turns/);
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
await test('no friend (only five fight): a fourth and fifth hitter still count in auto-pick, not in the fit %', () => {
  const needs = [{ k: 'dmg', w: 3 }];
  const big = [1, 2, 3].map(i => mk(`Big ${i}`, { powP: 100 }));
  const small = mk('Small Hitter', { powP: 40 }), idle = mk('Idle', {});
  const c5 = Object.assign(T.ctxOf(needs, null), { five: true }), c6 = T.ctxOf(needs, null);
  assert.equal(T.meet(needs[0], [...big, idle], c6).s, 1, 'three 100s are full marks');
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
  els: o.els || [], fx: o.fx || {}, who: o.who ? new Set(o.who) : null, two: !!o.two, uniq: !!o.uniq, dw: !!o.dw, fam: name.replace(/\s*\++$/, '').toLowerCase() });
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
    gi('Bushido', 'Materia', 'Materia', { fx: { 't~Katana~ATK': 100 } })];
  const r = Gr.optimize(m, fightW({}), items);
  assert.ok([r.set.R?.type, r.set.L?.type].includes('Katana'), 'no katana held');
  near(r.tot.ATK, 300 * 2 + r.set.R.st[2] + r.set.L.st[2], 'ATK = base x (1 + 100% once) + the two weapons');
  near(r.tot.ATK, 810, 'the best pair is a katana and the stronger sword');
});
await test('gear: an ability and its + step are never both on one unit', () => {
  const set = pick(hitter(), fightW({}), [gi('Power+', 'Materia', 'Materia', { fx: { pATK: 30 } }), gi('Power++', 'Materia', 'Materia', { fx: { pATK: 40 } })]);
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
await test('own passives: a unit with its own katana bonus is handed a katana over a slightly stronger sword', () => {
  const items = [gi('Katana', 'Weapon', 'Katana', { st: [0, 0, 100, 0, 0, 0] }), gi('Sword', 'Weapon', 'Sword', { st: [0, 0, 120, 0, 0, 0] })];
  assert.equal(Gr.optimize(hitter(), fightW({}), items).set.R?.name, 'Sword');
  assert.equal(Gr.optimize(hitter(), fightW({}), items, { 't~Katana~ATK': 100 }).set.R?.name, 'Katana');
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

/* ---------- 2. the built data ---------- */
console.log('2. Built data');
const units = JSON.parse(await fs.readFile(path.join(DATA, 'units.json'), 'utf8'));
const tu = JSON.parse(await fs.readFile(path.join(DATA, 'team-units.json'), 'utf8'));
const evDir = path.join(DATA, 'team-events');
const events = await Promise.all((await fs.readdir(evDir)).filter(f => f.endsWith('.json')).map(async f => [f, JSON.parse(await fs.readFile(path.join(evDir, f), 'utf8'))]));
const missions = events.flatMap(([f, e]) => (e.missions || []).map(m => ({ ...m, f })));
const KIND_TEXT = { max: /^party of \d+ or less/i, min: /^party of \d+ or more/i, turns: /turns?/i, lb: /limit burst/i, nolb: /limit burst/i, noko: /k\.?o/i,
  items: /items?/i, nomagic: /^no .*magic/i, spell: /^use magic/i, deal: /^deal \w+ damage/i, only: /^clear with only/i, esper: /esper/i, chain: /chain/i };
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
  assert.ok(fx['kP~Humans'] >= 125 && fx['t~Katana~ATK'] >= 50 && fx.DATK > 0, JSON.stringify(fx));
  assert.ok(Object.keys(P).length > 1500, `${Object.keys(P).length} units with passives`);
});
await test('gear data: effects read right on known items (Ribbon, Genji Glove, Engulfing Light++)', () => {
  const F = k => gear.fields.indexOf(k), by = n => Object.values(gear.rows).find(r => r[0] === n);
  assert.match(by('Ribbon')[F('fx')], /a~poison:100.*a~confuse:100/);
  assert.match(by('Genji Glove')[F('fx')], /pATK:40/); assert.ok(by('Genji Glove')[F('flags')].includes('d'));
  assert.match(by('Engulfing Light++')[F('fx')], /t~Rod~MAG:150/); assert.match(by('Engulfing Light++')[F('fx')], /dMAG:150/);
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
        const row = p.locator('.talts li').first(), shown = +(await row.locator('.tp-gain').innerText()).match(/\d+/)[0], who = await row.locator('b').innerText();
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
    assert.ok(!(await p.locator('.talts li b').allInnerTexts()).includes(first), 'offered as an alternative');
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
  await test('no page errors', () => assert.deepEqual(errs, []));
  await b.close();
}

await fs.rm(path.dirname(tmp), { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
