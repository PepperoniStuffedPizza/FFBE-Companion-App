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
  await test('no page errors', () => assert.deepEqual(errs, []));
  await b.close();
}

await fs.rm(path.dirname(tmp), { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
