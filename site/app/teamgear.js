// teamgear.js: the Team Builder's Equipment section. For each unit in the party, a suggested set of equipment and
// materia (abilities) for the fight: weapons that hit the bosses' weak elements and never ones they resist, killers
// against their races, resistance to the elements and ailments they use, and the stats the unit's job needs.
// Picking units never looks at gear (team.js); this only suggests what to put on them.
// Data: data/team-gear.json (tools/ffbe-team.mjs gear): Global equipment and materia with their stats and passives.
// The unit's own passives (data/team-passives.json: killers, +% stats, doublehand, weapon-type bonuses, dual wield) are
// counted first, so gear shares the game's caps with them and builds on them.
// Effects with a condition (a type or item worn, a weapon's element, doublehand with a kind of weapon) count when the set
// meets it; low-HP boosts count a little. Jump damage counts for units that jump. Not counted: espers, gear enhancements, accuracy, and summons.
// A rough guide, like the rest of the builder.
import { G, load, h, fmt } from './core.js';
import { itemIcon } from './items.js';

const STAT = ['HP', 'MP', 'ATK', 'DEF', 'MAG', 'SPR'];
const ELS = () => G.cfg.elements;
const elLabel = id => ELS().find(e => e.id === id)?.label || id;
const ailLabel = id => G.cfg.ailments.find(a => a.id === id)?.label || (id[0].toUpperCase() + id.slice(1));

/* ---------- data ---------- */
let gearP;
export const famOf = (name, uniq) => {
  const n = name.replace(/\s*\++$/, '');
  return (uniq ? n.replace(/\s+(?:I{1,3}|IV|VI{0,3}|IX|X)$/, '') : n).toLowerCase();
};
export const gearData = () => (gearP ??= load('data/team-gear.json').then(d => {
  if (!d) return null;
  const F = k => d.fields.indexOf(k);
  const kv = s => Object.fromEntries((s || '').split(',').filter(Boolean).map(x => { const i = x.lastIndexOf(':'); return [x.slice(0, i), +x.slice(i + 1)]; }));
  return Object.entries(d.rows).map(([key, r]) => {
    const flags = r[F('flags')] || '';
    return { key, name: r[F('name')], type: r[F('type')], slot: r[F('slot')], icon: r[F('icon')], date: r[F('date')] || '', est: !!r[F('est')],
      st: r[F('stats')], els: r[F('els')] ? r[F('els')].split(',') : [], fx: kv(r[F('fx')]), who: r[F('who')] ? new Set(r[F('who')].split('|')) : null,
      two: flags.includes('2'), uniq: flags.includes('u'), dw: flags.includes('d'),
      // "Engulfing Light+" and "Engulfing Light++" are one ability at two steps: never both on one unit. A unique ("Not
      // stackable") materia's numbered levels are one line too: one of Adventurer, Adventurer II … V per unit, not V + IV + III
      // (reported 2026-12-14); a line that stacks (Ether Veiler I-V) keeps its numbers apart
      fam: famOf(r[F('name')], flags.includes('u')) };
  });
}));

// each form's own passives (data/team-passives.json): the set starts from them, so caps are shared and gear builds on them
const kvFx = s => Object.fromEntries((s || '').split(',').filter(Boolean).map(x => { const i = x.lastIndexOf(':'); return [x.slice(0, i), +x.slice(i + 1)]; }));
let pasP;
export const passivesData = () => (pasP ??= load('data/team-passives.json').then(d => d?.rows || {}));
export function passivesOf(P, id, tier) {
  const rows = P?.[id] || [];
  const r = rows.find(([ts]) => ts.split(' ').includes(tier)) || rows[rows.length - 1];
  return r ? kvFx(r[1]) : {};
}

/* ---------- the fight, as gear sees it ---------- */
// bosses: the current fight's bosses; c: the builder's context (res: element resistances, races, weak / resist sets)
export function fightOf(bosses = [], c = {}) {
  const els = {}, ails = new Set(), elW = {}, dmgW = [0, 0];
  let n = 0, phys = 0, mag = 0;
  for (const b of bosses) {
    const a = b.abil || {};
    n += a.n || 0; phys += (a.phys || 0) + (a.hyb || 0); mag += (a.mag || 0) + (a.hyb || 0);
    for (const [e, k] of Object.entries(a.els || {})) els[e] = (els[e] || 0) + k;
    for (const [e, [o, l]] of Object.entries(a.elW || {})) { const x = (elW[e] ??= [0, 0]); x[0] += o; x[1] += l; }
    if (a.dmgW) { dmgW[0] += a.dmgW[0]; dmgW[1] += a.dmgW[1]; }
    for (const x of a.ails || []) ails.add(x);
    if (a.death) ails.add('death');
  }
  const races = [...new Set([...bosses.flatMap(b => b.races || []), ...(c.races || [])])];
  return { any: bosses.length > 0, races, els, elW, dmgW, n: Math.max(1, n), phys: phys + mag ? phys / (phys + mag) : 0.5, ails: [...ails],
    res: c.res || null, weak: c.weak || new Set(), resist: c.resist || new Set() };
}

/* ---------- the unit's job, and the stats it wants ---------- */
export function roleOf(m) {
  const p = m.p, lv = p.lv;
  const dps = Math.max(lv.pdps || 0, lv.mdps || 0), tank = Math.max(lv.ptank || 0, lv.mtank || 0);
  if (dps >= 2 && m.pow >= 35 && dps >= Math.max(tank, lv.heal || 0)) {
    if (p.powP && p.powM && Math.min(p.powP, p.powM) >= 0.8 * Math.max(p.powP, p.powM)) return 'hybrid';
    return p.powP >= p.powM ? 'phys' : 'mag';
  }
  if (tank >= 2) return 'tank';
  if ((lv.heal || 0) >= 2) return 'heal';
  return 'support';
}
export const ROLE_WORDS = { phys: 'Physical damage', mag: 'Magic damage', hybrid: 'Physical and magic damage', tank: 'Tank', heal: 'Healer', support: 'Support' };
// how much each stat counts (on a log scale: doubling ATK for a hitter is worth 2 × ln 2, as damage grows with ATK²)
function weights(role, m, f) {
  if (role === 'phys') return { ATK: 2, HP: 0.15, DEF: 0.08, SPR: 0.08 };
  if (role === 'mag') return { MAG: 2, HP: 0.15, SPR: 0.1, DEF: 0.05 };
  if (role === 'hybrid') return { ATK: 1.2, MAG: 1.2, HP: 0.15, DEF: 0.05, SPR: 0.05 };
  if (role === 'tank') {
    const pt = (m.p.lv.ptank || 0) >= (m.p.lv.mtank || 0);
    return { HP: 0.8, DEF: 0.3 + (pt ? 0.6 : 0.2) + 0.4 * f.phys, SPR: 0.3 + (pt ? 0.2 : 0.6) + 0.4 * (1 - f.phys) };
  }
  if (role === 'heal') return { SPR: 1.2, MAG: 0.3, HP: 0.4, DEF: 0.15, MP: 0.05 };
  return { HP: 0.6, DEF: 0.4, SPR: 0.6, MP: 0.05 };
}

/* ---------- scoring one set ---------- */
// rest: sums over the set without the slot being tried; x: the item tried there; wpn: the weapons held with x in place
const sumOf = items => {
  const st = [0, 0, 0, 0, 0, 0], fx = {};
  for (const x of items) { for (let i = 0; i < 6; i++) st[i] += x.st[i] || 0; for (const k in x.fx) fx[k] = (fx[k] || 0) + x.fx[k]; }
  return { st, fx, its: items };
};
// effects that hold only when the set meets a condition ("c~<when>~<effect>", tools/ffbe-team.mjs gearEffects): wearing a type
// (T.Light Shield), an item (N.elven ring), a weapon element (E.fire), one weapon held one- or two-handed (1h / 2h); low: when
// HP is low (a quarter, at most +25%, for the score only). Uncollapsing Will's "HP +30% with a light shield" counts for a unit that
// wears one, and for nothing on one that can't (reported 2026-12-14)
const condList = fx => Object.entries(fx).filter(([k]) => k.startsWith('c~')).map(([k, v]) => { const j = k.indexOf('~', 2); return [k.slice(2, j), k.slice(j + 1), v]; });
const tests = new Map(), pasCx = new WeakMap();
const testOf = c => {
  let t = tests.get(c);
  if (!t) {
    const alts = c.split('|').map(a => (a === '1h' ? x => x.single && !x.two : a === '2h' ? x => x.single && x.two
      : a[0] === 'U' ? x => x.unit === a.slice(2) : a[0] === 'T' ? x => x.types.has(a.slice(2)) : a[0] === 'N' ? x => x.names.has(a.slice(2)) : a[0] === 'E' ? x => x.wels.has(a.slice(2)) : () => false));
    tests.set(c, (t = x => alts.some(f => f(x))));
  }
  return t;
};
// its: everything worn; wpn: the weapons held. Returns { on: effects that hold, low: the low-HP ones }
export function condFx(its, wpn, pas = {}, unit = '') {
  const ctx = { unit, types: new Set(its.map(y => y.type)), names: new Set(its.map(y => y.name.toLowerCase())), wels: new Set(wpn.flatMap(w => w.els || [])),
    single: wpn.length === 1, two: wpn.length === 1 && !!wpn[0].two };
  const on = {}, low = {};
  for (const l of [...its.map(y => (y.cx ??= condList(y.fx))), pasCx.get(pas) || (pasCx.set(pas, condList(pas)), pasCx.get(pas))]) {
    for (const [c, k, v] of l) { if (c === 'low') low[k] = (low[k] || 0) + v; else if (testOf(c)(ctx)) on[k] = (on[k] || 0) + v; }
  }
  return { on, low };
}
const elFactor = (e, f) => (f.res ? Math.min(2, Math.max(0.1, 1 - (f.res[e] || 0) / 100)) : f.weak.has(e) ? 1.25 : f.resist.has(e) ? 0.75 : 1);
// the part of the damage this unit takes that comes in element e: each attack by how often it comes and how hard it hits
// (fightOf's elW / dmgW). An attack on everybody hits this unit every time; one on a single unit lands on a tank (it covers
// and provokes), and on anyone else about one time in five. Bosses read without that fall back on how many attacks carry it
const ONE = { tank: 1 };
export function elShare(f, e, role) {
  const one = ONE[role] ?? 0.2, tot = (f.dmgW?.[0] || 0) * one + (f.dmgW?.[1] || 0);
  if (!tot || !f.elW) return (f.els[e] || 0) / f.n;
  const w = f.elW[e] || [0, 0];
  return Math.min(1, (w[0] * one + w[1]) / tot);
}
function evaluate(rest, x, wpn, shield, U) {
  const { m, f, role, w } = U;
  const { on, low } = condFx(x ? [...rest.its, x] : rest.its, wpn, U.pas, U.m.key);
  const fx = k => (rest.fx[k] || 0) + (x?.fx[k] || 0) + (U.pas[k] || 0) + (on[k] || 0); // the unit's own passives count toward every cap
  const single = wpn.length === 1, dual = wpn.length === 2;
  const base = m.p.stats || [4000, 200, 200, 200, 200, 200];
  const tot = {};
  let v = 0;
  for (let i = 0; i < 6; i++) {
    const s = STAT[i];
    if (!w[s]) continue;
    const pct = fx(`p${s}`); // a weapon-type boost counts once, even with two katanas (condFx)
    const dh = single ? Math.min(300, fx(`d${s}`) + (shield ? 0 : fx(`D${s}`))) : 0;
    const dw = dual ? Math.min(100, fx(`w${s}`)) : 0;
    const eq = rest.st[i] + (x?.st[i] || 0);
    const rest_ = eq * (1 + (dh + dw) / 100) + fx(`f${s}`);
    tot[s] = base[i] * (1 + Math.min(400, pct) / 100) + rest_;
    // a boost that waits for low HP may never come: a quarter of it, at most +25%
    const lo = low[`p${s}`] ? base[i] * (Math.min(400, pct + Math.min(100, low[`p${s}`]) / 4) - Math.min(400, pct)) / 100 : 0;
    v += w[s] * Math.log(Math.max(1, tot[s] + lo));
  }
  const hits = role === 'phys' || role === 'mag' || role === 'hybrid';
  if (hits && f.races.length) {
    const k = kind => f.races.reduce((a, r) => a + Math.min(300, fx(`k${kind}~${r}`)), 0) / f.races.length;
    v += (U.boost?.kill || 1) * (role === 'hybrid' ? 0.5 * (Math.log(1 + k('P') / 100) + Math.log(1 + k('M') / 100)) : Math.log(1 + k(role === 'phys' ? 'P' : 'M') / 100));
  }
  // a weapon's element joins every physical hit (several elements share out the boss's resistances)
  if (role === 'phys' || role === 'hybrid') {
    const els = [...new Set(wpn.flatMap(wp => wp.els))];
    if (els.length) v += (role === 'hybrid' ? 0.6 : 1) * 2 * Math.log(els.reduce((a, e) => a + elFactor(e, f), 0) / els.length);
  }
  if (!U.noRes) for (const e of Object.keys(f.els)) {
    const r = fx(`r~${e}`), sh = elShare(f, e, role);
    // a tank: 100% shuts the element out (a step worth reaching), and up to 150% is a buffer against the boss's imperil
    v += role === 'tank' ? sh * (0.6 * Math.min(100, r) / 100 + (r >= 100 ? 0.25 : 0) + 0.1 * Math.max(0, Math.min(150, r) - 100) / 50)
      : 0.4 * sh * Math.min(100, r) / 100 * (U.boost?.res?.[e] || 1);
  }
  // a tank keeps enough HP, DEF and SPR for the hits resistance doesn't stop (optimize: floor)
  if (U.floor) for (const s of ['HP', 'DEF', 'SPR']) if (U.floor[s] > 0 && tot[s] < U.floor[s]) v -= 40 * (1 - tot[s] / U.floor[s]) * (s === 'HP' ? 1 : s === 'DEF' ? f.phys : 1 - f.phys);
  for (const a of f.ails) v += 0.06 * Math.min(100, fx(`a~${a}`)) / 100 * (U.boost?.ail?.[a] || 1);
  v += Math.min(100, fx('evP')) / 100 * f.phys * (role === 'tank' ? 0.6 : 0.2) + Math.min(100, fx('evM')) / 100 * (1 - f.phys) * (role === 'tank' ? 0.4 : 0.15);
  const tgt = fx('tgt');
  v += role === 'tank' ? 0.002 * tgt : tgt > 0 ? -0.001 * tgt : -0.0005 * tgt;
  v += (role === 'support' ? 2 : 1) * (0.0004 * fx('lbf') + 0.001 * fx('lbt')) + 0.001 * Math.min(30, fx('mpr'));
  // the rest an item can bring: crits (physical hits), chains, MP cost, counters, guts, buffs it starts the battle with
  if (role === 'phys' || role === 'hybrid') v += (role === 'phys' ? 1 : 0.5) * Math.log(1 + 0.5 * Math.min(100, fx('crit')) / 100);
  // jump damage, for a unit that jumps (its own jump passives count toward the 800% cap first), weighed like a killer
  if (U.pas.jumps || U.pas.jmp) v += Math.log(1 + Math.min(800, fx('jmp')) / 100);
  if (hits) v += 0.001 * Math.min(100, fx('chm')) + 0.0005 * Math.min(100, fx('chs'));
  v += (role === 'heal' || role === 'support' ? 0.004 : 0.002) * Math.min(50, fx('mpc'));
  v += (role === 'tank' ? 0.002 : role === 'phys' ? 0.001 : 0) * Math.min(100, fx('ctr')) * f.phys;
  v += (role === 'tank' ? 0.001 : 0.0005) * Math.min(100, fx('guts'));
  const au = k => (fx(`au~${k}`) > 0 ? 1 : 0);
  v += (role === 'tank' ? 0.08 : 0.03) * (au('protect') * f.phys + au('shell') * (1 - f.phys)) + (role === 'tank' ? 0.05 : 0.03) * (U.boost?.regen || 1) * au('regen')
    + (role === 'mag' || role === 'heal' ? 0.06 : role === 'hybrid' ? 0.03 : 0) * au('faith') + (role === 'phys' ? 0.06 : role === 'hybrid' ? 0.03 : 0) * au('bravery');
  return { v, tot };
}

/* ---------- the set: right hand, left hand, head, body, two accessories, four materia ---------- */
export const SLOTS = [['R', 'Right hand'], ['L', 'Left hand'], ['Head', 'Head'], ['Body', 'Body'], ['A1', 'Accessory'], ['A2', 'Accessory'], ['M1', 'Materia'], ['M2', 'Materia'], ['M3', 'Materia'], ['M4', 'Materia']];
// items: every item allowed (date filter already applied); returns { set, alts, tot, v, role, dual }
// pas: the unit's own passives (passivesOf). o.have(key): copies there are of an item (Export to save, owned only);
// without it a stackable materia may fill every materia slot
const stacks = x => x.slot === 'Materia' && !x.uniq;
export function optimize(m, f, items, pas = {}, o = {}) {
  const can = new Set((m.u.kit || []).filter(k => k.startsWith('equip|')).map(k => k.slice(6)));
  const mine = items.filter(x => !x.who || x.who.has(m.key));
  const ofSlot = { weapon: mine.filter(x => x.slot === 'Weapon' && can.has(x.type)), shield: mine.filter(x => x.slot === 'Shield' && can.has(x.type)),
    Head: mine.filter(x => x.slot === 'Head' && can.has(x.type)), Body: mine.filter(x => x.slot === 'Body' && can.has(x.type)),
    acc: mine.filter(x => x.slot === 'Accessory'), mat: mine.filter(x => x.slot === 'Materia') };
  // o.role: the job to gear it for (the party plan, or the user's choice); o.boost: what the rest of the party needs more of
  const role = o.role || roleOf(m), w = { ...weights(role, m, f) };
  for (const [k, v] of Object.entries(o.boost?.w || {})) w[k] = (w[k] || 0) + v;
  const U = { m, f, role, w, pas, noRes: !!o.noRes, floor: o.floor || null, boost: o.boost || null };
  const innateDW = (m.u.kit || []).includes('trait|Dual Wield') || !!pas.dw;
  // mode: 'shield' (a shield or nothing in the left hand), 'free' (left hand kept empty: doublehand), 'dual' (two weapons)
  // grant: the item that lets a unit without the trait hold two weapons (kept in its slot for that try)
  const run = (mode, grant = null) => {
    const dualMode = mode === 'dual';
    const set = Object.fromEntries(SLOTS.map(([k]) => [k, null]));
    // dual wielding without the trait needs an item that grants it: keep the best one in place (tried below)
    const lockDW = dualMode && !innateDW;
    if (lockDW) { if (!grant) return null; set[grant.slot === 'Materia' ? 'M4' : 'A2'] = grant; }
    const locked = lockDW ? (set.M4 ? 'M4' : 'A2') : null;
    const candFor = k => (k === 'R' ? ofSlot.weapon.filter(x => !dualMode || !x.two) : k === 'L' ? (dualMode ? ofSlot.weapon.filter(x => !x.two) : ofSlot.shield)
      : k === 'Head' || k === 'Body' ? ofSlot[k] : k[0] === 'A' ? ofSlot.acc : ofSlot.mat);
    const alts = {};
    for (let pass = 0; pass < 3; pass++) {
      let changed = false;
      for (const [k] of SLOTS) {
        if (k === locked) continue;
        if (k === 'L' && (mode === 'free' || (!dualMode && set.R?.two))) { set.L = null; continue; }
        const others = SLOTS.map(([j]) => j).filter(j => j !== k).map(j => set[j]).filter(Boolean);
        const rest = sumOf(others);
        // one of each item (by name: the game has several items of one name) and of each ability step; two of one weapon is fine.
        // A materia that isn't unique stacks (two Ronso Guardians on one unit: reported 2026-12-14), up to the copies there are
        const usedKey = new Set(others.map(x => x.key)), usedFam = new Set(others.filter(x => x.slot !== 'Weapon' && !stacks(x)).map(x => x.fam));
        const usedN = key => others.filter(x => x.key === key).length;
        const holding = x => {
          const r = k === 'R' ? x : set.R, l = k === 'L' ? x : set.L;
          return { wpn: [r, l].filter(y => y && y.slot === 'Weapon'), shield: !!(l && l.slot === 'Shield') };
        };
        const scored = [];
        const none = holding(null);
        // an item goes in only when it helps: an empty slot (a free left hand for doublehand) is the bar to beat
        let best = { x: null, v: evaluate(rest, null, none.wpn, none.shield, U).v };
        for (const x of candFor(k)) {
          if (stacks(x) ? usedN(x.key) >= (o.have ? o.have(x.key) : 4) : usedKey.has(x.key) || (x.slot !== 'Weapon' && usedFam.has(x.fam))) continue;
          if (k === 'R' && x.two && set.L) { /* a two-handed weapon empties the left hand */ }
          const hd = holding(x);
          const restR = k === 'R' && x.two && set.L ? sumOf(others.filter(y => y !== set.L)) : rest;
          const v = evaluate(restR, x, x.two && k === 'R' ? [x] : hd.wpn, x.two && k === 'R' ? false : hd.shield, U).v;
          scored.push([x, v]);
          if (v > best.v + 1e-9) best = { x, v };
        }
        if (set[k] !== best.x) {
          set[k] = best.x; changed = true;
          if (k === 'R' && best.x?.two) set.L = null;
        }
        const seen = new Set([set[k]?.name]);
        alts[k] = scored.sort((a, b) => b[1] - a[1]).filter(([x]) => !seen.has(x.name) && seen.add(x.name)).slice(0, 2).map(([x, v]) => ({ x, d: v - best.v }));
      }
      if (!changed) break;
    }
    const all = SLOTS.map(([k]) => set[k]).filter(Boolean);
    const wpn = [set.R, set.L].filter(y => y && y.slot === 'Weapon');
    const r = evaluate(sumOf(all), null, wpn, !!(set.L && set.L.slot === 'Shield'), U);
    return { set, alts, ...r, role, dual: wpn.length === 2, locked };
  };
  // coordinate ascent can stick (a shield in place makes a "no shield" doublehand worthless): try each way to hold weapons
  // without the trait, each way to get dual wield is its own try: a plain Dual Wield materia, or an accessory that also has
  // stats of its own (Genji Glove), so the set never spends a materia slot on dual wield when an accessory already gives it
  const dualOk = ofSlot.weapon.some(x => !x.two);
  const grants = innateDW ? [null] : [...mine.filter(x => x.dw && x.slot === 'Materia').sort((a, b) => Object.keys(a.fx).length - Object.keys(b.fx).length).slice(0, 1),
    ...mine.filter(x => x.dw && x.slot === 'Accessory').map(x => [x, evaluate(sumOf([x]), null, [], false, U).v]).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([x]) => x)];
  const tries = [run('shield'), run('free'), ...(dualOk ? grants.map(g => run('dual', g)) : [])].filter(Boolean);
  const best = tries.reduce((a, b) => (b.v > a.v + 1e-6 ? b : a));
  // a tank goes for 100%+ on the bosses' elements only while it keeps enough to take their other hits: first the set built
  // with no resistance at all says how much HP, DEF and SPR the unit can reach; then the set that values resistance may give
  // up at most a tenth of HP, and of DEF / SPR as far as the bosses hit physically / magically (reported 2026-12-14)
  if (role !== 'tank' || o.noRes || o.floor || !Object.keys(f.els).length) return best;
  const plain = optimize(m, f, items, pas, { ...o, noRes: true }), base = plain.tot;
  const floor = { HP: 0.9 * (base.HP || 0), DEF: 0.9 * (base.DEF || 0), SPR: 0.9 * (base.SPR || 0) };
  // coordinate ascent can stick: the sets found with and without the floor, and without resistance, are scored alike
  const Uf = { ...U, floor }, score = r => {
    const all = SLOTS.map(([k]) => r.set[k]).filter(Boolean), wpn = [r.set.R, r.set.L].filter(y => y && y.slot === 'Weapon');
    return { ...r, ...evaluate(sumOf(all), null, wpn, !!(r.set.L && r.set.L.slot === 'Shield'), Uf), floor };
  };
  return [optimize(m, f, items, pas, { ...o, floor }), best, plain].map(score).reduce((a, b) => (b.v > a.v + 1e-6 ? b : a));
}

/* ---------- what an item brings, in words ---------- */
// U.set: { its, wpn } of the whole set, so effects with a condition show when the set meets it ("+30% HP with a light shield")
const whenWords = c => c.split('|').map(a => (a[0] === 'U' ? `on ${a.slice(2).replace(/\b\w/g, ch => ch.toUpperCase())}` : a === '1h' ? 'one one-handed weapon' : a === '2h' ? 'a two-handed weapon' : a[0] === 'T' ? `a ${a.slice(2).toLowerCase()}`
  : a[0] === 'E' ? `a ${elLabel(a.slice(2))} weapon` : a.slice(2).replace(/\b\w/g, ch => ch.toUpperCase()))).join(' or ');
export function reasons(x, U, f, wpn, max = 5) {
  const out = [];
  STAT.forEach((s, i) => { if (x.st[i] && U.w[s]) out.push(`${x.st[i] > 0 ? '+' : ''}${x.st[i]} ${s}`); });
  out.push(...fxWords(x.fx, U, f));
  if (U.set) {
    const its = x.slot === 'Passive' ? U.set.its : U.set.its.includes(x) ? U.set.its : [...U.set.its, x];
    const by = new Map();
    for (const [c, k, v] of x.slot === 'Passive' ? condList(x.fx) : (x.cx ??= condList(x.fx))) {
      const held = c === 'low' || condFx([...its.filter(y => y !== x), { type: '', name: '', fx: { [`c~${c}~${k}`]: v } }], U.set.wpn, {}, U.m.key).on[k];
      if (!held) continue;
      if (!by.has(c)) by.set(c, {});
      by.get(c)[k] = v;
    }
    for (const [c, fx] of by) for (const l of fxWords(fx, U, f)) out.push(`${l} ${c === 'low' ? 'when HP is low' : c[0] === 'U' ? `(${whenWords(c).replace(/^on /, '').replace(/\|/g, ', ')} only)` : `with ${whenWords(c)}`}`);
  }
  if (x.slot === 'Weapon' && x.els.length) {
    for (const e of x.els) {
      const r = f.res ? f.res[e] || 0 : f.weak.has(e) ? -50 : f.resist.has(e) ? 50 : 0;
      out.push(r < 0 ? `${elLabel(e)}: the boss takes ${-Math.round(r)}% more` : r > 0 ? `${elLabel(e)}: resisted ${Math.round(r)}%` : `${elLabel(e)} element`);
    }
  }
  if (x.dw) out.push('Lets it hold two weapons');
  return out.slice(0, max);
}
// what a set of effects brings, in words (only what this unit's job and this fight use)
function fxWords(fx, U, f) {
  const out = [];
  const w = U.w;
  for (const s of STAT) {
    if (!w[s]) continue;
    if (fx[`p${s}`]) out.push(`+${fx[`p${s}`]}% ${s}`);
    if (fx[`f${s}`]) out.push(`+${fx[`f${s}`]} ${s}`);
    if (fx[`d${s}`] || fx[`D${s}`]) out.push(`+${(fx[`d${s}`] || 0) + (fx[`D${s}`] || 0)}% equipment ${s} with one weapon`);
    if (fx[`w${s}`]) out.push(`+${fx[`w${s}`]}% equipment ${s} with two weapons`);
  }
  const hits = U.role !== 'tank' && U.role !== 'heal' && U.role !== 'support';
  if (hits) for (const r of f.races) {
    const kp = fx[`kP~${r}`] || 0, km = fx[`kM~${r}`] || 0, k = U.role === 'mag' ? km : U.role === 'phys' ? kp : Math.max(kp, km);
    if (k) out.push(`+${k}% vs ${r}`);
  }
  for (const e of Object.keys(f.els)) if (fx[`r~${e}`]) out.push(`${elLabel(e)} resistance ${fx[`r~${e}`]}%`);
  for (const a of f.ails) if (fx[`a~${a}`]) out.push(`${ailLabel(a)} resistance ${fx[`a~${a}`]}%`);
  if (fx.evP) out.push(`${fx.evP}% physical evade`);
  if (fx.evM) out.push(`${fx.evM}% magic evade`);
  if (fx.tgt) out.push(fx.tgt > 0 ? `Draws attacks (+${fx.tgt}%)` : `Avoids attacks (${fx.tgt}%)`);
  if (fx.lbf) out.push(`+${fx.lbf}% LB fill`);
  if (fx.lbt) out.push(`+${fx.lbt} LB per turn`);
  if (fx.mpr) out.push(`${fx.mpr}% MP per turn`);
  if (fx.crit && (U.role === 'phys' || U.role === 'hybrid')) out.push(`+${fx.crit}% critical hits`);
  if (fx.jmp && (U.pas.jumps || U.pas.jmp)) out.push(`+${fx.jmp}% jump damage`);
  if (fx.chm && hits) out.push(`+${fx.chm}% chain cap`);
  if (fx.chs && hits) out.push(`Chains build ${fx.chs}% faster`);
  if (fx.mpc) out.push(`${fx.mpc}% less MP used`);
  if (fx.ctr && (U.role === 'tank' || U.role === 'phys')) out.push(`${fx.ctr}% counter`);
  if (fx.guts) out.push(`${fx.guts}% chance to survive a fatal hit`);
  for (const b of ['protect', 'shell', 'regen', 'faith', 'bravery']) if (fx[`au~${b}`]) out.push(`Starts with ${b[0].toUpperCase()}${b.slice(1)}`);
  return out;
}

/* ---------- the section ---------- */
// party: the members; fight: fightOf(); cut: { date, jp } or null (the date limit); then draws each unit's set
// out by the cutoff? Item dates are Global dates: a Japan event compares them a year earlier (Japan ran about a year ahead)
export const gearOut = (x, cut) => !cut || !x.date || (cut.jp ? `${+x.date.slice(0, 4) - 1}${x.date.slice(4)}` : x.date) <= cut.date;
// P: the passives file (passivesData)
// plan: the party plan (partyPlan) by member key: { role, boost, prev (the first pass's set), roles (the jobs it can be geared
// for), pickRole(role) (the user's choice) }; without one, each unit is geared on its own
export function gearCards(party, fight, items, cut, P = {}, plan = {}) {
  const pool = items.filter(x => gearOut(x, cut));
  return party.map(m => {
    const pas = passivesOf(P, m.id, m.tier), pl = plan[m.key] || null, opt = pl ? { role: pl.role, boost: pl.boost } : {};
    const r = pl?.reuse || optimize(m, fight, pool, pas, opt); // reuse: the first pass's set, where the plan changes nothing
    const wpn = [r.set.R, r.set.L].filter(y => y && y.slot === 'Weapon'), its = SLOTS.map(([k]) => r.set[k]).filter(Boolean);
    const U = { m, f: fight, role: r.role, w: weights(r.role, m, fight), pas, set: { its, wpn } };
    const { on } = condFx(its, wpn, pas, m.key);
    const total = key => (pas[key] || 0) + (on[key] || 0) + its.reduce((s, x) => s + (x.fx[key] || 0), 0);
    const main = r.role === 'mag' ? 'MAG' : r.role === 'phys' ? 'ATK' : r.role === 'hybrid' ? 'ATK' : r.role === 'heal' ? 'SPR' : 'HP';
    const kill = fight.races.length && (r.role === 'phys' || r.role === 'mag' || r.role === 'hybrid')
      ? Math.round(fight.races.reduce((a, rc) => a + Math.min(300, total(`k${r.role === 'mag' ? 'M' : 'P'}~${rc}`)), 0) / fight.races.length) : 0;
    const res = Object.keys(fight.els).map(e => [e, Math.min(100, total(`r~${e}`))]).filter(([, v]) => v > 0);
    const own = reasons({ st: [0, 0, 0, 0, 0, 0], fx: pas, els: [], slot: 'Passive', dw: !!pas.dw }, U, fight, wpn, 14);
    const row = ([k, label]) => {
      const x = r.set[k];
      return h('tr', h('th', { scope: 'row' }, label, k === r.locked ? h('span.dim.small', ' (for dual wield)') : null),
        h('td', x ? h('a.ilink', { href: `#/item/${x.key}` }, itemIcon({ icon: x.icon, category: x.slot }, 28), h('span', x.name)) : h('span.dim', k === 'L' && wpn.length === 1 && !r.dual ? 'Empty (one weapon)' : 'Nothing better'),
          pl?.prev && (pl.prev[k]?.key || null) !== (x?.key || null) ? h('span.tg-adj', { title: pl.prev[k] ? `Was ${pl.prev[k].name} before the party was counted` : 'Empty before the party was counted' }, 'Adjusted for the party') : null,
          x ? h('p.tg-why', reasons(x, U, fight, wpn).join(' · ') || h('span.dim', 'Small all-round gain')) : null,
          r.alts[k]?.length ? h('p.tg-alt.dim', 'Also good: ', r.alts[k].map(a => a.x.name).join(', ')) : null),
        h('td.tg-date.dim', x?.date ? `${x.est ? '~' : ''}${fmt.date(x.date, true)}` : ''));
    };
    const card = h('details.tgear', h('summary', h('b', m.name), m.friend ? h('span.dim', ' (friend)') : null, h('span.tg-role', ` · ${ROLE_WORDS[r.role]}`),
      h('span.tg-sum.dim', ` · ${main} ${fmt.num(Math.round(r.tot[main] || 0))}${kill ? ` · +${kill}% vs ${fight.races.join(', ')}` : ''}${res.length ? ` · ${res.map(([e, v]) => `${elLabel(e)} ${v}%`).join(', ')}` : ''}${r.dual ? ' · two weapons' : ''}`)),
      pl?.roles?.length > 1 ? h('div.tg-roles', h('span.small.dim', 'Gear it as: '), h('div.fg-chips', { role: 'group', 'aria-label': `Gear ${m.name} as` }, pl.roles.map(x =>
        h('button.chip.sm', { type: 'button', 'aria-pressed': String(x === r.role), onclick: () => pl.pickRole?.(x) }, ROLE_WORDS[x], x === pl.suggested ? h('span.dim', ' (suggested)') : null)))) : null,
      pl?.why?.length ? h('p.tg-plan.small', h('span.dim', 'For the party: '), pl.why.join(' · ')) : null,
      h('p.tg-own.small', h('span.dim', 'Its own passives (counted first, so the gear adds to them up to the game\'s caps): '), own.length ? own.join(' · ') : 'none that change gear'),
      h('div.tbl-wrap', h('table.tbl.tg-tbl', h('caption.sr', `Suggested gear for ${m.name}`),
        h('thead', h('tr', h('th', { scope: 'col' }, 'Slot'), h('th', { scope: 'col' }, 'Suggested'), h('th', { scope: 'col' }, 'Out'))),
        h('tbody', SLOTS.map(row)))));
    // what the damage estimate needs: the stats with this gear and its passives, and the killers on each of the fight's races
    const V = variance(r.set);
    card.dmgIn = { m, role: r.role, tot: r.tot, wv: V.v, wpn: V.w ? `${V.w.two ? 'two-handed ' : ''}${V.w.type.toLowerCase()}` : null, kil: Object.fromEntries(fight.races.map(rc => [rc, [Math.min(300, total(`kP~${rc}`)), Math.min(300, total(`kM~${rc}`))]])) };
    // what the card suggests, for the copy button (gearList)
    card.r = r;
    card.gearSet = { name: m.name, friend: !!m.friend, items: SLOTS.map(([k]) => r.set[k]).filter(Boolean), set: r.set, id: m.id, opt };
    // what the party plan reads: its job, and its resistance to the fight's elements and ailments with this gear
    card.party = { m, role: r.role, set: r.set, res: Object.fromEntries(Object.keys(fight.els).map(e => [e, Math.min(100, total(`r~${e}`))])),
      ail: Object.fromEntries(fight.ails.map(a => [a, Math.min(100, total(`a~${a}`))])) };
    return card;
  });
}
// the whole party's suggested gear as plain text: equipment and materia, each with how many are needed and by whom
// (most needed first). A friend's unit brings its own gear, so it is left out of the counts.
export function gearList(cards, title = '') {
  const sets = cards.map(c => c.gearSet).filter(Boolean), mine = sets.filter(x => !x.friend);
  const group = mat => {
    const by = new Map();
    for (const x of mine) for (const it of x.items) {
      if ((it.slot === 'Materia') !== mat) continue;
      const e = by.get(it.name) || { n: 0, who: [] };
      e.n++; if (!e.who.includes(x.name)) e.who.push(x.name);
      by.set(it.name, e);
    }
    return [...by].sort((a, b) => b[1].n - a[1].n || a[0].localeCompare(b[0])).map(([k, e]) => `${e.n}x ${k} (${e.who.join(', ')})`);
  };
  const eq = group(false), ma = group(true);
  return [title ? `Suggested gear: ${title}` : 'Suggested gear',
    '', `Equipment (${eq.reduce((a, l) => a + parseInt(l), 0)})`, ...(eq.length ? eq : ['none']),
    '', `Materia (${ma.reduce((a, l) => a + parseInt(l), 0)})`, ...(ma.length ? ma : ['none']),
    ...(sets.length > mine.length ? ['', `Not counted: ${sets.filter(x => x.friend).map(x => x.name).join(', ')} (friend unit, brings its own gear)`] : [])].join('\n');
}

/* ---------- damage estimate (2026-12-20) ----------
   The game's damage formula as players documented it: physical (ATK² ÷ DEF) and magic (MAG² ÷ SPR), times the attack's
   multiplier (each unit's best attack per turn, casts counted: data/team-units.json raw), times (1 + killers), times the
   element (1 − the boss's resistance + the party's imperil), times the level factor (1 + level ÷ 100), times the average
   of the random spread (0.85–1). ATK and MAG are the suggested gear's totals plus the party's best buff on the unit's
   base stat; the boss's DEF and SPR are its own (Exvius Offline's tables) less the party's best break. Without them, a
   typical value for a boss of its HP, from the bosses that have them. A chain multiplies damage again (the game caps it
   at ×4): shown on its own, as it depends on timing. */
export const LEVEL_AT = { 1: 15, 2: 30, 3: 40, 4: 60, 5: 80, 6: 100, 7: 120 };
const levelOf = t => (String(t).startsWith('NV') ? (t === 'NV3' ? 130 : 120) : LEVEL_AT[parseInt(t, 10)] || 100);
// median ATK, DEF, MAG, SPR of the bosses with known stats, by HP
const TYPICAL = [[1e5, [110, 25, 85, 25]], [1e6, [265, 50, 220, 35]], [1e7, [430, 150, 360, 90]], [1e8, [550, 750, 530, 600]], [Infinity, [1300, 20000, 1350, 22000]]];
export const bossStats = b => (b?.st ? { st: b.st, exact: true } : { st: TYPICAL.find(([hp]) => (+b?.hp || 0) < hp)[1], exact: false });
// the raw column: ten numbers, then the skills behind the ATK and MAG buffs and the DEF and SPR breaks ("Rush +" when enhanced)
export const rawOf = m => { const s = String(m.p.raw || '').split('|'), v = s.map(Number); return { P: v[0] || 0, M: v[1] || 0, cast: v[2] || 1, bATK: v[3] || 0, bMAG: v[4] || 0, kDEF: v[5] || 0, kSPR: v[6] || 0, mit: v[7] || 0, mitP: v[8] || 0, mitM: v[9] || 0,
  sATK: s[10] || '', sMAG: s[11] || '', sDEF: s[12] || '', sSPR: s[13] || '' }; };
// which member's skill gives the best of one buff or break: "Primm's Rush" ("Rush +" reads "enhanced Rush")
const srcOf = (ins, R, k, s) => { let bi = -1; R.forEach((r, i) => { if (r[k] > 0 && (bi < 0 || r[k] > R[bi][k])) bi = i; }); const sk = R[bi]?.[s] || ''; return bi < 0 ? null : { who: ins[bi].m.name, sk: / \+$/.test(sk) ? `enhanced ${sk.slice(0, -2)}` : sk || 'skill' }; };
// what each stat's break does to a boss, from the wiki's text (0-100, 100 = immune; missing = breaks fully): "Immune to
// ATK/DEF/SPR Break. Vulnerable to MAG break.", "Resistant to MAG break (50%)", "Partial resistance to break abilities" (50)
export function breakResOf(other) {
  const out = {};
  for (const c of String(other || '').split(/\.\s|\s\/\s|;/)) {
    if (!/break/i.test(c)) continue;
    let st = (c.match(/\b(ATK|DEF|MAG|SPR)\b/gi) || []).map(x => x.toUpperCase());
    if (!st.length && /break abilities|stat breaks|all breaks/i.test(c)) st = ['ATK', 'DEF', 'MAG', 'SPR'];
    const pc = c.match(/(\d+)\s*%/);
    const v = /immune/i.test(c) ? 100 : /resist/i.test(c) ? Math.min(100, pc ? +pc[1] : 50) : /vulnerable|susceptible/i.test(c) ? 0 : null;
    if (v != null) for (const x of st) out[x] = v;
  }
  return out;
}
const brC = new WeakMap(), breakRes = b => { if (!b || typeof b !== 'object') return breakResOf(''); let r = brC.get(b); if (!r) brC.set(b, (r = breakResOf(b.other))); return r; };
// the break that lands: the party's best, capped at 95%, less what the boss resists
const landed = (p, res) => Math.min(95, p) * (1 - (res || 0) / 100);
// weapon variance (the wiki's Mechanics page): the average of the right-hand weapon's random range, which the game applies to
// physical and magic damage alike. One-handed weapons average 115%, two-handed 150% (155% for axes, hammers, guns, fists and
// instruments, 160% for bows); no weapon is 100%
const VAR2 = { Bow: 1.6, Axe: 1.55, Hammer: 1.55, Gun: 1.55, 'Fist Weapon': 1.55, Instrument: 1.55 };
export const variance = set => {
  const w = [set?.R, set?.L].find(x => x?.slot === 'Weapon');
  if (!w) return { v: 1, w: null };
  return { v: w.type === 'Bow' ? 1.6 : w.two ? VAR2[w.type] || 1.5 : 1.15, w };
};
export const CHAIN = 2.5; // a steady chain with a partner of the same family, on average (the game's cap is ×4)
// ins: [{ m, tot, kil }] (gear cards' dmgIn), boss: a fight's boss, elOf(m) -> [element or null, imperil %] for that member
export function damageEstimate(ins, boss, elOf) {
  const B = bossStats(boss), [, DEF, , SPR] = B.st, races = boss?.races || [];
  const R = ins.map(x => rawOf(x.m));
  const buffA = Math.max(0, ...R.map(r => r.bATK)), buffM = Math.max(0, ...R.map(r => r.bMAG));
  const BR = breakRes(boss), wantD = Math.min(95, Math.max(0, ...R.map(r => r.kDEF))), wantS = Math.min(95, Math.max(0, ...R.map(r => r.kSPR)));
  const brkD = landed(wantD, BR.DEF), brkS = landed(wantS, BR.SPR);
  const def = Math.max(1, DEF * (1 - brkD / 100)), spr = Math.max(1, SPR * (1 - brkS / 100));
  const fams = ins.map(x => (x.m.u.kit || []).filter(k => k.startsWith('chain|')));
  const rows = ins.map((x, i) => {
    const r = R[i], base = x.m.p.stats || [], [el, imp] = elOf(x.m), lvl = 1 + levelOf(x.m.tier) / 100;
    const resv = el && boss?.res ? boss.res[el] : 0, res = resv === 'null' ? 100 : +resv || 0;
    const elF = el ? Math.max(0, 1 - (res - (imp || 0)) / 100) : 1;
    const wv = x.wv || 1;
    const kil = k => (races.length ? races.reduce((a, rc) => a + (x.kil?.[rc]?.[k] || 0), 0) / races.length : 0);
    const opt = [];
    if (r.P) { const atk = (x.tot.ATK ?? base[2] ?? 0) + (base[2] || 0) * buffA / 100, k = kil(0); opt.push({ kind: 'P', stat: atk, def, mod: r.P, kill: k, per: (atk * atk / def) * r.P * (1 + k / 100) * elF * lvl * wv * 0.925 }); }
    if (r.M) { const mag = (x.tot.MAG ?? base[4] ?? 0) + (base[4] || 0) * buffM / 100, k = kil(1); opt.push({ kind: 'M', stat: mag, def: spr, mod: r.M, kill: k, per: (mag * mag / spr) * r.M * (1 + k / 100) * elF * lvl * wv * 0.925 }); }
    const best = opt.sort((a, b) => b.per - a.per)[0];
    const chain = fams[i].some(f => fams.some((g, j) => j !== i && R[j] && (R[j].P || R[j].M) && g.includes(f)));
    return best ? { m: x.m, ...best, el, elF, res, imp: imp || 0, lvl, wv, wpn: x.wpn || null, cast: r.cast, chain } : null;
  }).filter(Boolean).filter(r => r.per > 0).sort((a, b) => b.per - a.per);
  const total = rows.reduce((a, r) => a + r.per, 0), chained = rows.reduce((a, r) => a + r.per * (r.chain ? CHAIN : 1), 0);
  const hp = +boss?.hp || 0;
  return { rows, total, chained, hp, turns: hp && total ? Math.ceil(hp / total) : null, turnsChained: hp && chained ? Math.ceil(hp / chained) : null,
    exact: B.exact, def: DEF, spr: SPR, defNow: def, sprNow: spr, buffA, buffM, brkD, brkS, wantD, wantS, resD: BR.DEF || 0, resS: BR.SPR || 0,
    src: { ATK: srcOf(ins, R, 'bATK', 'sATK'), MAG: srcOf(ins, R, 'bMAG', 'sMAG'), DEF: srcOf(ins, R, 'kDEF', 'sDEF'), SPR: srcOf(ins, R, 'kSPR', 'sSPR') } };
}


/* ---------- the whole party's gear (2026-12-20) ----------
   The first pass gears each unit on its own. partyPlan reads that pass and the damage estimate, then says what each member
   should be geared for in a second pass:
   - a damage dealer whose share of the party's damage is small here (under a tenth, and under a quarter of the top hitter's)
     and that has another job at Solid or better (cover, healing, breaks, buffs, imperils…) is geared for that job instead;
     the user can pick any job the unit can do (userRoles), which always wins
   - an element the bosses hit everyone with (a tenth or more of the damage) that no member's skill resists for the party, and
     fewer than half the non-tanks resist from gear: their resistance to it counts three times as much
   - an ailment the bosses use that nobody cures or prevents: resistance to it counts five times as much
   - no Solid healer: more HP for everyone, and auto-Regen counts double
   - no Solid cover against bosses that hit single targets: the others want a little more DEF / SPR
   The friend's unit brings its own gear, so it gets no plan (its skills still count for the party). */
// a job's name inside a sentence: "Breaks" -> "breaks", but "DEF / SPR buffs" and "LB support" keep their capitals
export const lower = t => (/^[A-Z][a-z]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t);
const SUPPORT_FAMS = ['breaks', 'buffs', 'imperil', 'dispel', 'mitig', 'status', 'guard', 'elres', 'killers'];
const DMG = new Set(['phys', 'mag', 'hybrid']);
export function rolesFor(m) {
  const lv = m.p.lv, out = [];
  const base = roleOf(m);
  if (DMG.has(base)) out.push(base);
  else if (Math.max(lv.pdps || 0, lv.mdps || 0) >= 1 && m.pow >= 20) out.push(m.p.powP && m.p.powM && Math.min(m.p.powP, m.p.powM) >= 0.8 * Math.max(m.p.powP, m.p.powM) ? 'hybrid' : m.p.powP >= m.p.powM ? 'phys' : 'mag');
  if (Math.max(lv.ptank || 0, lv.mtank || 0) >= 2) out.push('tank');
  if ((lv.heal || 0) >= 2) out.push('heal');
  out.push('support');
  return [...new Set(out)];
}
// cards: the first pass (gearCards without a plan), est: damageEstimate on it (or null), userRoles: { member key: role }
// turn: { n: the mission's limit, turns: the party's now } when a turn-limit mission is ticked and the party falls short
export function partyPlan(cards, fight, est, userRoles = {}, turn = null) {
  const ins = cards.map(c => c.party).filter(Boolean), ms = ins.map(x => x.m);
  const plan = {}, notes = [];
  const lvMax = f => Math.max(0, ...ms.map(m => m.p.lv[f] || 0));
  const fam = Object.fromEntries((G.cfg.team?.families || []).map(x => [x.id, x.label]));
  for (const x of ins) {
    const m = x.m;
    if (m.friend) continue;
    const roles = rolesFor(m), base = x.role;
    let suggested = base, because = '';
    const row = est?.rows?.find(r => r.m === m);
    if (DMG.has(base) && est?.rows?.length >= 2 && est.total > 0) {
      const share = (row?.per || 0) / est.total, top = est.rows[0].per;
      if (share < 0.1 && (row?.per || 0) < top / 4) {
        const lv = m.p.lv, alt = [['tank', Math.max(lv.ptank || 0, lv.mtank || 0)], ['heal', lv.heal || 0], ['support', Math.max(0, ...SUPPORT_FAMS.map(f => lv[f] || 0))]]
          .filter(([r, l]) => l >= 2 && roles.includes(r)).sort((a, b) => b[1] - a[1])[0];
        if (alt) {
          suggested = alt[0];
          const brings = SUPPORT_FAMS.concat(['ptank', 'mtank', 'heal']).filter(f => (m.p.lv[f] || 0) >= 2).map(f => lower(fam[f] || f));
          because = `its damage is ${Math.round(share * 100)}% of the party's here${row && row.elF < 1 ? ` (the boss resists ${elLabel(row.el)})` : ''}, so it is geared for its ${brings.slice(0, 3).join(', ') || ROLE_WORDS[alt[0]].toLowerCase()} instead`;
        }
      }
    }
    // the other way round: a unit geared for support, cover or healing that deals the most of the party's damage here (a
    // third or more of it), and can be geared for damage, is geared for that
    if (!DMG.has(base) && est?.rows?.length >= 2 && est.total > 0 && row && row === est.rows[0] && row.per / est.total >= 0.35) {
      const d = roles.find(r => DMG.has(r));
      if (d) { suggested = d; because = 'it deals the most of the party\'s damage here'; }
    }
    const role = userRoles[m.key] && roles.includes(userRoles[m.key]) ? userRoles[m.key] : suggested;
    plan[m.key] = { role, suggested, roles, base, because: role === suggested ? because : '', boost: { res: {}, ail: {}, w: {} }, why: [], prev: x.set };
  }
  const mine = ins.filter(x => plan[x.m.key]);
  const roleNow = x => plan[x.m.key].role;
  // elements nobody's skills resist for the party
  for (const e of Object.keys(fight.els)) {
    if (elShare(fight, e, 'phys') < 0.1) continue;
    const skill = ms.find(m => (m.p.resEl?.[e] || 0) >= 50);
    if (skill) { notes.push(`${skill.name}'s skills give the party ${elLabel(e)} resistance.`); continue; }
    const non = mine.filter(x => roleNow(x) !== 'tank'), have = non.filter(x => (x.res[e] || 0) >= 50);
    if (non.length && have.length < Math.ceil(non.length / 2)) for (const x of non.filter(y => (y.res[e] || 0) < 50)) { plan[x.m.key].boost.res[e] = 3; plan[x.m.key].why.push(`${elLabel(e)} resistance counts more (no one's skills resist it for the party)`); }
  }
  // ailments nobody cures or prevents
  for (const a of fight.ails) {
    const by = ms.find(m => (m.p.ails || []).includes(a));
    if (by) continue;
    for (const x of mine.filter(y => (y.ail[a] || 0) < 100)) { plan[x.m.key].boost.ail[a] = 5; plan[x.m.key].why.push(`${ailLabel(a)} resistance counts more (no one cures or prevents it)`); }
  }
  if (fight.any && lvMax('heal') < 2) for (const x of mine) { const b = plan[x.m.key].boost; b.w.HP = (b.w.HP || 0) + (roleNow(x) === 'tank' ? 0.3 : 0.25); b.regen = 2; plan[x.m.key].why.push('more HP and auto-Regen (no strong healer)'); }
  if (fight.any && Math.max(lvMax('ptank'), lvMax('mtank')) < 2 && (fight.dmgW?.[0] || 0) > 0) for (const x of mine.filter(y => roleNow(y) !== 'tank')) {
    const b = plan[x.m.key].boost; b.w.DEF = (b.w.DEF || 0) + 0.15 * fight.phys; b.w.SPR = (b.w.SPR || 0) + 0.15 * (1 - fight.phys); plan[x.m.key].why.push('a little more DEF and SPR (no one covers the others)');
  }
  // a turn-limit mission the party misses: its damage dealers lean on damage (their main stat and killers count more)
  if (turn && turn.turns > turn.n) for (const x of mine.filter(y => DMG.has(roleNow(y)))) {
    const b = plan[x.m.key].boost, r = roleNow(x);
    if (r !== 'mag') b.w.ATK = (b.w.ATK || 0) + (r === 'hybrid' ? 0.4 : 0.6);
    if (r !== 'phys') b.w.MAG = (b.w.MAG || 0) + (r === 'hybrid' ? 0.4 : 0.6);
    b.kill = 1.5;
    plan[x.m.key].why.push(`more damage (the mission's ${turn.n} turns; about ${Number.isFinite(turn.turns) ? turn.turns : 'too many'} now)`);
  }
  return { plan, notes };
}
// whether a plan changes anything for a member (a role other than its own, or a boost)
export const planChanges = p => !!p && (p.role !== p.base || Object.keys(p.boost.res).length || Object.keys(p.boost.ail).length || Object.keys(p.boost.w).length || !!p.boost.regen || !!p.boost.kill);

/* ---------- a turn-limit mission ("Clear within 5 turns", 2026-12-21) ----------
   Only when such a mission is ticked. The turns the party needs: for each wave of the quest (an event's groups named
   "Wave …"; otherwise the fight chosen alone), its bosses' HP together over the damage a turn against its strongest
   boss, rounded up, added up. moreFor: how much more damage a turn the party needs to make the limit (1 = on track). */
// elOfFor(boss): the element lookup (damageEstimate's elOf) to use against that boss; k: a factor on the damage (TURN_K)
export function turnsFor(ins, waves, elOfFor, k = 1) {
  const per = waves.map(w => {
    const boss = w.bosses.reduce((a, b) => ((+b.hp || 0) > (+a?.hp || 0) ? b : a), null);
    const hp = w.bosses.reduce((a, b) => a + (+b.hp || 0), 0);
    const E = boss ? damageEstimate(ins, boss, elOfFor(boss)) : null;
    return { label: w.label, hp, total: (E?.total || 0) * k, chained: (E?.chained || 0) * k };
  });
  const count = (f, key = 'total') => per.reduce((a, w) => a + (w.hp ? (w[key] > 0 ? Math.ceil(w.hp / (w[key] * f)) : Infinity) : 0), 0);
  return { per, turns: count(1), chained: count(1, 'chained'), count };
}
export function moreFor(t, n) {
  if (t.turns <= n) return 1;
  if (!Number.isFinite(t.turns)) return Infinity;
  let lo = 1, hi = 2;
  while (t.count(hi) > n && hi < 1e7) hi *= 2;
  for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (t.count(mid) > n) lo = mid; else hi = mid; }
  return hi;
}
// the same count, fast, for auto-pick (thousands of parties): base stats with the party's best buff and break, the best
// element with the party's imperils, no gear, killers or chains (k scales it to what gear adds, TURN_K)
const rawC = new WeakMap(), rawP = m => { let r = rawC.get(m.p); if (!r) rawC.set(m.p, (r = rawOf(m))); return r; };
export function quickTurns(ms, waves, k = 1) {
  let bA = 0, bM = 0, kD = 0, kS = 0;
  const imp = {};
  for (const m of ms) {
    const r = rawP(m); bA = Math.max(bA, r.bATK); bM = Math.max(bM, r.bMAG); kD = Math.max(kD, r.kDEF); kS = Math.max(kS, r.kSPR);
    for (const [e, p] of Object.entries(m.p.imp || {})) imp[e] = Math.max(imp[e] || 0, +p || 0);
  }
  kD = Math.min(95, kD); kS = Math.min(95, kS);
  let turns = 0;
  for (const w of waves) {
    const boss = w.top ??= w.bosses.reduce((a, b) => ((+b.hp || 0) > (+a?.hp || 0) ? b : a), null);
    const hp = w.hp ??= w.bosses.reduce((a, b) => a + (+b.hp || 0), 0);
    if (!hp || !boss) continue;
    const BR = breakRes(boss), [, DEF, , SPR] = bossStats(boss).st, def = Math.max(1, DEF * (1 - landed(kD, BR.DEF) / 100)), spr = Math.max(1, SPR * (1 - landed(kS, BR.SPR) / 100));
    let tot = 0;
    for (const m of ms) {
      const r = rawP(m), base = m.p.stats || [], lvl = 1 + levelOf(m.tier) / 100;
      let elF = 1;
      for (const e of m.p.els || []) { const rv = boss.res?.[e], res = rv === 'null' ? 100 : +rv || 0; elF = Math.max(elF, 1 - (res - (imp[e] || 0)) / 100); }
      const atk = (base[2] || 0) * (1 + bA / 100), mag = (base[4] || 0) * (1 + bM / 100);
      tot += Math.max(r.P ? atk * atk / def * r.P : 0, r.M ? mag * mag / spr * r.M : 0) * elF * lvl * 0.925;
    }
    turns += tot > 0 ? Math.ceil(hp / (tot * k)) : Infinity;
  }
  return turns;
}
// the party's best element against a boss, with the party's own imperils: a quick stand-in for the page's element plan
export const quickElOf = (ms, boss) => {
  const imp = {};
  for (const m of ms) for (const [e, p] of Object.entries(m.p.imp || {})) imp[e] = Math.max(imp[e] || 0, +p || 0);
  return m => {
    let best = [null, 0], bf = 1;
    for (const e of m.p.els || []) {
      const rv = boss?.res?.[e], res = rv === 'null' ? 100 : +rv || 0, f = 1 - (res - (imp[e] || 0)) / 100;
      if (f > bf) { bf = f; best = [e, imp[e] || 0]; }
    }
    return best;
  };
};
