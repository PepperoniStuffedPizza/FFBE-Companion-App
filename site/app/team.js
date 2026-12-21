// team.js: the Team Builder (#/team). Five slots plus a friend's unit, what the party covers (roles in words,
// damage, elements, killers, stats, weak spots), an event's bosses and what to bring against them, recommended
// types and units, and an auto-pick from My Box.
// Data: data/team-units.json, data/team/<id>.json, data/team-events.json, data/team-events/<key>.json
// (tools/<game>-team.mjs). Words, roles and goals come from game.json "team"; nothing here reads skill text.
// The address carries the whole team (u=, fr=, ev=, d=, goal=, pool=), so a link reopens it.
// Two filters narrow who can be picked: units marked as reserves in My Box (nr=0 lets them back in), and, when
// building for an event, units that were not out yet on its start date on its server (od=0 turns that off).
import { G, load, rows, h, img, fmt, store, toast, search, cmp, STATS, unitFile } from './core.js';
import { section, why, pill, jumpBar } from './views.js';
import { readBox, bestForm, setReserve } from './box.js';
import { unitIndex, standStage } from './units.js';
import { eventArt, artFor, bannerImg } from './events.js';
import { readAccount } from './save.js';
import { scoped, isOffline } from './offline.js';
import { gearData, gearCards, gearList, fightOf, passivesData, damageEstimate, CHAIN, partyPlan, planChanges, ROLE_WORDS, lower, turnsFor, moreFor, quickElOf, quickTurns } from './teamgear.js';
import { openExport } from './teamsave.js';
import { rulesData, ruleOf, barred, problems, rankIn } from './partyrules.js';

const cfg = () => G.cfg.team;
const fam = id => cfg().families.find(f => f.id === id) || { id, label: id, type: 'Support' };
const LEVEL = l => cfg().levels[l] || 'None';
const elCfg = id => G.cfg.elements.find(e => e.id === id) || { id, label: id };
const ailCfg = id => G.cfg.ailments.find(a => a.id === id) || { id, label: id };
const cap = s => String(s || '').replace(/^./, c => c.toUpperCase());
const TYPE_FAMS = { DPS: ['pdps', 'mdps'], Tank: ['ptank', 'mtank'], Healer: ['heal'], Mitigator: ['mitig', 'guard', 'elres'], Breaker: ['breaks', 'imperil'], Buffer: ['buffs'], Support: ['status', 'raise', 'dispel', 'killers', 'imbue', 'lb', 'mp'] };
const TYPES = Object.keys(TYPE_FAMS);

/* =========================================================
   Data: role profiles, decoded on first use
   ========================================================= */
let dataP;
function teamData() {
  // team-enh.json: units' profiles with fewer enhancements; save-map.json (only with an imported save): its copies' enhancements by name
  return (dataP ??= Promise.all([load('data/team-units.json'), unitIndex(), rulesData(), load('data/team-enh.json'), readAccount()?.owned?.length ? load('data/save-map.json') : null]).then(([tu, ui, PR, enh, smap]) => {
    if (!tu) return null;
    const FAM = tu.families;
    const list = s => (s || '').split(',').filter(Boolean);
    const decode = r => {
      const [tiers, levels, powP, powM, els, imp, imb, kil, own, ails, stats, elsP, elsM, resEl, nm, party, raw] = r;
      const lv = {};
      FAM.forEach((f, i) => (lv[f] = +levels[i] || 0));
      return { tiers: tiers.split(' '), lv, powP, powM, els: list(els), imp: kv(imp), imb: list(imb), kil: kv(kil), own: list(own), ails: list(ails), stats: stats || null, elsP: list(elsP), elsM: list(elsM), resEl: kv(resEl), nm: nm || '', sp: /(^|,)_S:1/.test(nm || ''), party: { ptank: +(party || '')[0] || 0, mtank: +(party || '')[1] || 0 }, raw: raw || '' };
    };
    const cache = new Map();
    const profiles = id => {
      if (!cache.has(id)) cache.set(id, tu.rows[id] ? tu.rows[id].map(decode) : null);
      return cache.get(id);
    };
    // the same unit with only some of its enhancements (vi: its place in team-enh.json's list)
    const profilesV = (id, vi) => {
      const k = `${id}#${vi}`, r = enh?.v?.[id]?.v?.[vi]?.[2];
      if (!r) return profiles(id);
      if (!cache.has(k)) cache.set(k, r.map(decode));
      return cache.get(k);
    };
    // which enhancements count for a unit: those out on Global by the event (D.enhCut, with "Only gear and enhancements
    // out by the event") and, for a copy from an imported save, those that copy has at their last step. The versions
    // are cumulative, so the last one allowed is the answer. Returns null for a unit whose enhancements change nothing.
    const acct = readAccount(), upOf = new Map((acct?.owned || []).filter(o => o.iid).map(o => [o.iid, o.up || []]));
    const copyUps = (id, copy) => {
      const c = copy?.iid ? copy : bestForm(readBox().units[id]);
      if (!smap || !c?.iid || !upOf.has(c.iid)) return null; // not from the save: can't tell
      const m = new Map();
      for (const [, nid] of upOf.get(c.iid)) { const x = smap.up?.[nid]; if (x) m.set(x[0], Math.max(m.get(x[0]) || 0, +x[1] || 0)); }
      return m;
    };
    const pick = (id, copy, friend = false) => {
      const E = enh?.v?.[id];
      if (!E) return null;
      const cut = D.enhCut, ups = friend ? null : copyUps(id, copy); // a friend's unit: theirs, not your copy
      const evG = cut ? (cut.jp ? `${+cut.date.slice(0, 4) + 1}${cut.date.slice(4)}` : cut.date) : null;
      const all = Object.keys(E.steps);
      const vs = [...E.v.map(([d, sk], i) => ({ i, d, s: sk ? sk.split('|') : [] })), { i: -1, d: E.undated.length ? null : E.v.at(-1)[0], s: all }];
      // the save names some enhancements only in Japanese: if this copy has one we can't read, a skill it doesn't name
      // may be that one, so it counts (can't tell); with every name read, a skill it doesn't name is one it doesn't have
      const unread = ups && [...ups.keys()].some(k => !(k in E.steps));
      const has = k => !ups || (ups.has(k) ? ups.get(k) >= E.steps[k] : unread);
      const ok = v => (!cut || (v.d === null ? evG > enh.through : !v.d || v.d <= evG)) && v.s.every(has);
      const v = [...vs].reverse().find(ok) || vs[0];
      // why each one left out is: the copy lacks it, it came after the event, or the copy's mix of enhancements has no
      // version of its own (the versions go by date), so the nearest smaller one stands in
      const dOf = k => vs.find(x => x.s.includes(k))?.d;
      const dateOk = k => { const d = dOf(k); return !cut || (d === null ? evG > enh.through : !d || d <= evG); };
      const left = all.filter(k => !v.s.includes(k)).map(k => ({ k, why: !has(k) ? (ups.get(k) ? `yours is +${ups.get(k)} of +${E.steps[k]}` : 'your copy doesn\'t have it')
        : !dateOk(k) ? (E.undated.includes(k) ? 'no Global date' : 'came later') : 'no version with just your copy\'s enhancements' }));
      return { vi: v.i, left, steps: E.steps, save: !!ups };
    };
    // the best five of each stat in the game, for the stat bars
    const best5 = STATS.map((s, i) => Object.keys(tu.rows).map(id => { const p = profiles(id); return p[p.length - 1].stats?.[i] || 0; }).sort((a, b) => b - a).slice(0, 6).reduce((a, b) => a + b, 0));
    const D = { tu, ui, PR, profiles, profilesV, pick, enhThrough: enh?.through || '', enhCut: null, best5, shift: new Set(tu.shift || []), est: tu.est || {} };
    return D;
  }));
}
// a box copy -> the profile tier it uses ('7', 'NV2', 'all')
function tierOf(copy, profs) {
  const all = profs.flatMap(p => p.tiers);
  if (all.includes('all')) return 'all';
  if (!copy) return all[all.length - 1];
  const t = copy.f === 'NV+' ? 'NV3' : copy.f === 'NV' ? `NV${copy.ex || 0}` : String(parseInt(copy.f, 10));
  return all.includes(t) ? t : all[all.length - 1];
}
const kv = s => Object.fromEntries((s || '').split(',').filter(Boolean).map(x => { const [k, v] = x.split(':'); return [k, +v]; }));
// the profile with its spells left out ("No magic" missions): the build stores only what changes (nm): lowered role
// levels, damage power (_P, _M) and element resistance (~el); _S = the form casts spells at all
const nmCache = new WeakMap();
function noMagic(p) {
  if (!p.nm) return p;
  if (nmCache.has(p)) return nmCache.get(p);
  const o = kv(p.nm), lv = { ...p.lv }, resEl = { ...p.resEl };
  for (const [k, v] of Object.entries(o)) {
    if (k in lv) lv[k] = v;
    else if (k[0] === '~') { if (v) resEl[k.slice(1)] = v; else delete resEl[k.slice(1)]; }
  }
  const q = { ...p, lv, resEl, nm: '', sp: false, powP: '_P' in o ? o._P : p.powP, powM: '_M' in o ? o._M : p.powM,
    imp: lv.imperil ? p.imp : {}, imb: lv.imbue ? p.imb : [] };
  nmCache.set(p, q);
  return q;
}
const mCache = new WeakMap();
// a member as it fights without spells (same object when nothing changes)
const nmView = m => {
  if (!m || !m.p.nm) return m;
  if (!mCache.has(m)) { const p = noMagic(m.p); mCache.set(m, { ...m, p, pow: Math.max(p.powP, p.powM) }); }
  return mCache.get(m);
};
const tierLabel = t => (!t || t === 'all' ? '' : t.startsWith('NV') ? (t === 'NV0' ? 'NV' : `NV EX${t[2]}`) : `${t}★`);
function member(D, id, tier, o = {}) {
  const u = D.ui.byId.get(id), pk = o.friend ? D.pick(id, null, true) : D.pick(id, o.copy);
  const profs = pk && pk.vi >= 0 ? D.profilesV(id, pk.vi) : D.profiles(id);
  if (!u || !profs) return null;
  if (pk?.left.length) o = { ...o, enh: pk }; else if (o.enh) o = { ...o, enh: null };
  const t = tier && profs.some(p => p.tiers.includes(tier)) ? tier : profs[profs.length - 1].tiers.slice(-1)[0];
  const p = profs.find(x => x.tiers.includes(t)) || profs[profs.length - 1];
  return { id, tier: t, u, p, name: u.name, key: u.name.toLowerCase(), pow: Math.max(p.powP, p.powM), ...o };
}
// the unit's job words: the types it does at Solid or better, strongest first
function typesOf(p, n = 2) {
  const sc = TYPES.map(t => [t, Math.max(...TYPE_FAMS[t].map(f => p.lv[f] || 0))]).filter(([, l]) => l >= 2);
  sc.sort((a, b) => b[1] - a[1] || TYPES.indexOf(a[0]) - TYPES.indexOf(b[0]));
  return sc.slice(0, n).map(([t]) => t);
}
// replaceChildren would print null as text and arrays as [object …]: flatten and drop empties first
const put = (el, ...kids) => el.replaceChildren(...kids.flat(Infinity).filter(k => k != null && k !== false));
const typePill = t => h('span.ttype', { 'data-tone': cfg().types[t]?.tone || 'steel' }, t);

/* =========================================================
   Scoring: how well a party meets a list of needs
   ========================================================= */
// ctx: { weak: Set, resist: Set, races: [], bonus: Map(id -> pct), clear: Map(id -> how many clears used it),
//        res: { el: resistance % } over the fight's bosses (null without any), noMag: a "No magic" mission is on,
//        five: set by the page when there is no friend, so only the five units fight }
function ctxOf(needs, ev, bosses = [], mis = []) {
  const weak = new Set(needs.filter(n => n.k === 'el').map(n => n.el));
  const resist = new Set(needs.filter(n => n.k === 'avoid').map(n => n.el));
  const races = needs.filter(n => n.k === 'race').flatMap(n => n.races);
  const bonus = new Map();
  for (const b of ev?.bonus || []) for (const id of b.ids) bonus.set(id, Math.max(bonus.get(id) || 0, b.pct));
  // units in the wiki's clear videos (party or friend), and half a clear for each unit the strategy notes name
  const clear = new Map();
  for (const cl of ev?.clears || []) for (const x of [...cl.units, ...(cl.friend ? [cl.friend] : [])]) for (const id of x.ids) clear.set(id, (clear.get(id) || 0) + 1);
  for (const id of ev?.strategyUnits || []) clear.set(id, (clear.get(id) || 0) + 0.5);
  // the bosses' own resistances, weighted by HP (a 2-billion-HP boss counts more than its adds); immune = 100%
  let res = null;
  const withRes = (bosses || []).filter(b => b.res && Object.keys(b.res).length);
  if (withRes.length) {
    res = {};
    const tot = withRes.reduce((a, b) => a + (b.hp || 1), 0);
    for (const b of withRes) for (const [e, v] of Object.entries(b.res)) res[e] = (res[e] || 0) + (v === 'null' ? 100 : +v || 0) * (b.hp || 1) / tot;
  }
  // the elements the bosses deal damage with, when their attacks were read (null: no fight, or no attacks to go by)
  const read = (bosses || []).filter(b => b.abil?.n);
  const els = read.length ? [...new Set(read.flatMap(b => Object.keys(b.abil.elW || b.abil.els || {})))] : null;
  // the elements an imperil helps with here: the bosses' weaknesses (the event's weak needs and negative resistances), or,
  // with none listed, every element they don't resist; null without a fight to go by
  const weakEls = [...new Set([...weak, ...(res ? Object.entries(res).filter(([, v]) => v < 0).map(([e]) => e) : [])])];
  const impEls = weakEls.length ? weakEls : res ? (G.cfg.elements || []).map(e => e.id).filter(e => (res[e] || 0) <= 0) : null;
  return { weak, resist, races, bonus, clear, res, els, impEls, noMag: mis.some(m => m.k === 'nomagic') };
}
// a member as it is for this fight (f = ctxOf's { els, impEls }): its Element resistance level counts only the elements the
// bosses hit with, and its Imperil only the elements they are weak to. Minfilia's 70% Flame Guard made her Solid at
// resistance in Trial of the Creator, whose boss deals Light damage only, and Emperor Adel's Wind imperil stood for his
// Imperil there, where Maxwell is weak to Dark (both reported 2026-12-14)
const elCache = new WeakMap();
// the skill behind a unit's imperil on element e (the strongest): an enhancement's last step reads "Name +"
export function impSkill(d, e) {
  if (!d) return null;
  const label = (G.cfg.elements || []).find(x => x.id === e)?.label || e, best = { p: 0, n: null };
  const look = (name, effects) => { for (const t of effects || []) { const m = String(t).match(/reduce resistance to ([a-z ,]+?) by (\d+)%[^.]*enem/i); if (m && m[1].toLowerCase().split(/,|\band\b/).map(x => x.trim()).includes(label.toLowerCase()) && +m[2] > best.p) Object.assign(best, { p: +m[2], n: name }); } };
  for (const s of d.skills || []) if (s.type !== 'Passive') look(s.name, s.effects);
  for (const x of d.enhancements || []) look(`${x.skill} +`, x.steps?.at(-1)?.effects);
  return best.n;
}
const elLv = r => (r >= 100 ? 3 : r >= 50 ? 2 : r > 0 ? 1 : 0), impLv = r => (r >= 125 ? 3 : r >= 75 ? 2 : r > 0 ? 1 : 0);
export function fightView(m, f) {
  const els = f?.els, imp = f?.impEls;
  if (!m || (!(els && m.p.lv.elres > 0) && !(imp && m.p.lv.imperil > 0))) return m;
  const k = `${els?.join(',')}|${imp?.join(',')}`, byF = elCache.get(m) || new Map();
  if (!byF.has(k)) {
    const lv = { ...m.p.lv };
    if (els && lv.elres > 0) lv.elres = Math.min(lv.elres, elLv(Math.max(0, ...els.map(e => m.p.resEl?.[e] || 0))));
    if (imp && lv.imperil > 0) lv.imperil = Math.min(lv.imperil, impLv(Math.max(0, ...imp.map(e => m.p.imp?.[e] || 0))));
    byF.set(k, lv.elres === m.p.lv.elres && lv.imperil === m.p.lv.imperil ? m : { ...m, p: { ...m.p, lv } });
    elCache.set(m, byF);
  }
  return byF.get(k);
}
// how much of a unit's damage lands: its best element against the bosses' resistances (weak -100% doubles it,
// resisted or immune keeps 30%: it may have other attacks); without listed resistances, weak / resisted needs
const elMult = (els, c) => (!els.length ? 1 : c.res ? Math.max(...els.map(e => Math.min(2, Math.max(0.3, 1 - (c.res[e] || 0) / 100))))
  : els.some(e => c.weak.has(e)) ? 1.2 : c.resist.size && els.every(e => c.resist.has(e)) ? 0.6 : 1);
function dmgOf(m, c) {
  if (c.noMag) m = nmView(m);
  const f = els => elMult(els, c);
  const k = m.p.own.some(r => c.races.includes(r)) ? 1.1 : 1;
  return Math.max(m.p.powP * f(m.p.elsP), m.p.powM * f(m.p.elsM)) * k;
}
// the party's damage as a team (reported 2026-12-14: aim for elemental synergy, weakness or not). Each hitter uses its best
// option: an element it deals, an element a party member imbues (physical hitters), or no element. An element's factor is
// 1 − the bosses' resistance (weak −100% doubles it; without listed resistances weak ×1.2, resisted ×0.6), raised by the
// party's best imperil on it (imperils don't stack: the strongest one; half of it, as it costs a turn and wears off),
// kept between 0.3 and 2.5. So hitters, an imperiler and an imbuer on one element score above a mix of elements.
// -> { rows: [[m, power, el | null]] strongest first, imp: { el: [%, who] }, imb: { el: who }, focus: el | null }
// a party's element plan in a few words: "Dark: 3 hitters · imperil 130% (Emperor Adel) · imbue (Rain)"
export function focusWords(pd, c) {
  const fo = pd.focus; if (!fo) return null;
  const n = pd.rows.filter(r => r[2] === fo).length;
  return [`${n} hitter${n === 1 ? '' : 's'}`, pd.imp[fo] ? `imperil ${pd.imp[fo][0]}% (${pd.imp[fo][1].name})` : 'no imperil',
    pd.imb[fo] ? `imbue (${pd.imb[fo].name})` : null, c.weak.has(fo) || (c.res?.[fo] || 0) < 0 ? 'boss weak' : null].filter(Boolean).join(' · ');
}
export function partyDmg(ms, c) {
  if (c.noMag) ms = ms.map(nmView);
  const imp = {}, imb = {};
  for (const m of ms) {
    for (const [e, v] of Object.entries(m.p.imp || {})) if (!imp[e] || v > imp[e][0]) imp[e] = [v, m];
    for (const e of m.p.imb || []) imb[e] ??= m;
  }
  const base = e => (c.res ? 1 - (c.res[e] || 0) / 100 : c.weak.has(e) ? 1.2 : c.resist.has(e) ? 0.6 : 1);
  const mult = e => (e ? Math.min(2.5, Math.max(0.3, base(e) + (imp[e] ? imp[e][0] / 200 : 0))) : 1);
  const rows = ms.map(m => {
    const k = m.p.own.some(r => c.races.includes(r)) ? 1.1 : 1;
    const opts = [];
    const add = (pow, els) => { if (!pow) return; if (!els.length) opts.push([pow, null]); for (const e of els) opts.push([pow * mult(e), e]); };
    add(m.p.powP, m.p.elsP); add(m.p.powM, m.p.elsM);
    if (m.p.powP) for (const e of Object.keys(imb)) opts.push([m.p.powP * mult(e), e]);
    const best = opts.sort((a, b) => b[0] - a[0])[0];
    return best ? [m, best[0] * k, best[1]] : [m, 0, null];
  }).filter(r => r[1] > 0).sort((a, b) => b[1] - a[1]);
  // the element the hitters do the most damage with
  const by = {};
  for (const [, v, e] of rows.slice(0, 5)) if (e) by[e] = (by[e] || 0) + v;
  const focus = Object.entries(by).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  return { rows, imp, imb, focus };
}
// one need against the party: s in 0..1, and who answers it
// a member's level at a job. n.party: the hits are party-wide, so only a cover for every ally at once counts
const lvOf = (m, n) => (n.party ? Math.min(m.p.lv[n.fam] || 0, m.p.party?.[n.fam] || 0) : m.p.lv[n.fam] || 0);
// how much the gear multiplies the party's damage a turn: the last estimate with gear over the same party without (drawEstimate),
// so auto-pick can count turns before any gear is worked out
let TURN_K = 10;
function meet(n, ms, c) {
  if (c.noMag) ms = ms.map(nmView);
  // a turn-limit mission: fully met when the party's damage (quick estimate, scaled by TURN_K) clears every wave within
  // the limit; short of it, by how many times over the limit on a log scale that never reaches 0 (twice the limit 0.77,
  // ten times 0.5, a hundred times 0.33): the estimate runs low for late fights, so a far-off party still sorts by damage
  if (n.k === 'turns') {
    if (!n.waves?.length || !ms.length) return { s: 0, by: [] };
    const t = quickTurns(ms, n.waves, TURN_K);
    return { s: t <= n.n ? 1 : Number.isFinite(t) ? 1 / (1 + Math.log10(t / n.n)) : 0, by: ms, turns: t };
  }
  // a unit's element resistance and imperil count only on the fight's elements, as the page shows them (fightView),
  // so the fit, the alternatives and auto-pick agree
  if (c.els || c.impEls) ms = ms.map(m => fightView(m, c.fv ??= { els: c.els, impEls: c.impEls }));
  if (n.k === 'has') {
    const ids = n.set ??= new Set(n.ids);
    const by = ms.filter(m => ids.has(m.id));
    return { s: by.length ? 1 : 0, by };
  }
  if (n.k === 'spell') {
    // a spell in its skills, or a magic school in its kit (spells it learns and casts from its magic list)
    const by = ms.filter(m => m.p.sp || (!c.noMag && m.u.kit?.some(k => k.startsWith('magic|'))));
    return { s: by.length ? 1 : 0, by };
  }
  if (n.k === 'fam') {
    const prov = ms.filter(m => lvOf(m, n) > 0).sort((a, b) => lvOf(b, n) - lvOf(a, n));
    const top = prov.length ? lvOf(prov[0], n) : 0, min = n.min || 2;
    let s = top >= min ? 0.85 + 0.15 * (min >= 3 ? 1 : (top - min) / (3 - min)) : 0.85 * (top / min);
    if (n.ails && top) {
      const have = new Set(ms.flatMap(m => m.p.ails));
      if (!n.ails.every(a => have.has(a))) s *= 0.6;
    }
    // a second unit with the role earns a small bonus only where the game adds them up or a backup helps (game.json
    // "stacks": healing, raise, cleanses, dispels, LB fill, MP). Mitigation, breaks, buffs, imperils, covers, DEF/SPR buffs,
    // element resistance, killers and imbues don't stack: only the strongest counts, so a second one is worth nothing.
    return { s, by: prov, level: top, extra: fam(n.fam).stacks && top >= min && prov.length > 1 && lvOf(prov[1], n) >= min - 1 ? 0.05 : 0 };
  }
  if (n.k === 'el') {
    const deal = ms.filter(m => (m.p.powP && m.p.elsP.includes(n.el)) || (m.p.powM && m.p.elsM.includes(n.el)));
    let s = deal.length ? Math.min(1, Math.max(...deal.map(m => m.pow)) / 70) : 0;
    const imb = ms.filter(m => m.p.imb.includes(n.el));
    if (imb.length && ms.some(m => m.p.powP >= 40)) s = Math.max(s, 0.75);
    const imp = ms.filter(m => m.p.imp[n.el]);
    if (imp.length) s = Math.min(1, s + 0.15);
    return { s, by: [...new Set([...deal, ...imb, ...imp])] };
  }
  if (n.k === 'race') {
    const party = ms.filter(m => n.races.some(r => m.p.kil[r]));
    const own = ms.filter(m => m.pow >= 40 && m.p.own.some(r => n.races.includes(r)));
    let s = party.length ? (Math.max(...party.flatMap(m => n.races.map(r => m.p.kil[r] || 0))) >= 50 ? 1 : 0.7) : 0;
    if (own.length) s = Math.max(s, 0.8);
    return { s, by: [...new Set([...party, ...own])] };
  }
  if (n.k === 'neutral') {
    // damage that lands on a boss resisting most elements: no element, or one it doesn't resist
    const ok = els => !els.length || els.some(e => !c.resist.has(e));
    const d = ms.map(m => [m, Math.max(ok(m.p.elsP) ? m.p.powP : 0, ok(m.p.elsM) ? m.p.powM : 0)]).filter(([, v]) => v >= 25).sort((a, b) => b[1] - a[1]);
    return { s: d.length ? Math.min(1, d[0][1] / 70) : 0, by: d.slice(0, 3).map(([m]) => m) };
  }
  if (n.k === 'reflect') {
    // physical attacks are never reflected; spells count when they ignore reflect
    const d = ms.map(m => [m, Math.max(m.p.powP, (m.p.lv.noreflect || 0) >= 2 ? m.p.powM * (m.p.lv.noreflect >= 3 ? 1 : 0.7) : 0)]).filter(([, v]) => v >= 25).sort((a, b) => b[1] - a[1]);
    return { s: d.length ? Math.min(1, d[0][1] / 70) : 0, by: d.slice(0, 3).map(([m]) => m) };
  }
  if (n.k === 'resel') {
    const by = ms.filter(m => m.p.resEl?.[n.el]).sort((a, b) => b.p.resEl[n.el] - a.p.resEl[n.el]);
    return { s: by.length ? Math.min(1, by[0].p.resEl[n.el] / 70) : 0, by };
  }
  if (n.k === 'clear') {
    const by = ms.filter(m => c.clear.has(m.id));
    return { s: Math.min(1, by.reduce((a, m) => a + Math.min(1, c.clear.get(m.id)), 0) / 3), by };
  }
  if (n.k === 'bonus') {
    const by = ms.filter(m => c.bonus.has(m.id));
    return { s: Math.min(1, by.reduce((a, m) => a + Math.min(200, c.bonus.get(m.id)), 0) / 400), by };
  }
  if (n.k === 'dmg') {
    const d = partyDmg(ms, c).rows;
    // the top three hitters (the friend is usually one), on a curve that keeps rising past 100 power each, so a party
    // lined up on one element (weakness, imperil, imbue) scores above a mix even when both hit hard
    const v0 = ((d[0]?.[1] || 0) + 0.75 * (d[1]?.[1] || 0) + 0.5 * (d[2]?.[1] || 0)) / (2.25 * 100), v = v0 <= 0.8 ? v0 : 0.8 + 0.2 * (1 - Math.exp(-2.5 * (v0 - 0.8)));
    // without a friend only these five fight (c.five): nobody else adds damage, so the fourth and fifth hitters'
    // damage still helps; a small bonus that steers auto-pick, not counted in the fit %
    const more = c.five ? ((d[3]?.[1] || 0) + (d[4]?.[1] || 0)) / 1000 : 0;
    return { s: v, by: d.slice(0, 3).map(([m]) => m), extra: more };
  }
  if (n.k === 'avoid') {
    const by = ms.filter(m => m.pow >= 40 && m.p.els.length && m.p.els.every(e => e === n.el || c.resist.has(e)));
    return { s: by.length ? -Math.min(1, by.length * 0.5) : 0, by };
  }
  return { s: 0, by: [] };
}
// the fight's needs with the chosen missions folded in: a turn limit wants more damage, "No KOs" more defence,
// "No items" healing and cleanses of its own, "Use a limit burst" an LB filler; "Use Waterga", "Use magic" and
// "Deal fire damage" become needs of their own. The party size and "only FFIX units" missions limit who is picked
// instead (slotCap, narrow); "No magic" scores every unit without its spells (ctx.noMag).
function withMissions(needs, mis) {
  if (!mis.length) return needs;
  let ns = needs.map(n => ({ ...n }));
  const why = m => `Mission: ${m.t}.`;
  const note = (n, m) => { n.why = n.why ? `${n.why} ${why(m)}` : why(m); };
  const bump = (test, f, m) => ns.forEach(n => { if (test(n)) { n.w = Math.round(n.w * f * 100) / 100; if (m && f > 1) note(n, m); } });
  const famIn = ids => n => n.k === 'fam' && ids.includes(n.fam);
  const want = (fid, w, m, min = 2) => { const n = ns.find(famIn([fid])); if (n) { n.w = Math.max(n.w, w); n.min = Math.max(n.min || 1, min); note(n, m); } else ns.push({ k: 'fam', fam: fid, min, w, why: why(m) }); };
  for (const m of mis) {
    // a turn limit: the party's damage against the quest's HP, counted in turns (meet 'turns'); the tightest one ticked
    if (m.k === 'turns') {
      const t = ns.find(n => n.k === 'turns');
      if (!t) ns.push({ k: 'turns', n: m.n, t: m.t, w: 10, why: why(m) }); else if (m.n < t.n) Object.assign(t, { n: m.n, t: m.t, why: why(m) });
    } else if (m.k === 'lb') want('lb', 2, m);
    else if (m.k === 'nolb') ns = ns.filter(n => !famIn(['lb'])(n));
    else if (m.k === 'noko') { bump(n => famIn(['mitig', 'heal', 'guard', 'ptank', 'mtank', 'elres'])(n) || n.k === 'resel', 1.3, m); bump(famIn(['raise']), 0.5); }
    else if (m.k === 'items') { want('heal', 2, m); bump(famIn(['status', 'raise', 'mp']), 1.3, m); }
    else if (m.k === 'spell') ns.push({ k: 'spell', w: 2, why: why(m) });
    else if (m.k === 'has') ns.push({ k: 'has', ids: m.ids, what: m.what, w: 3, why: why(m) });
    else if (m.k === 'deal') { const n = ns.find(x => x.k === 'el' && x.el === m.el); if (n) { n.w = Math.max(n.w, 2.5); note(n, m); } else ns.push({ k: 'el', el: m.el, w: 2.5, why: why(m) }); }
  }
  return ns;
}
// tie = the small bonus for a second provider: it steers auto-pick but is not shown in the fit %
function score(ms, needs, c, tie = true) {
  let got = 0;
  const seen = new Set();
  for (const n of needs) {
    const r = meet(n, ms, c);
    got += n.w * (r.s + (tie ? r.extra || 0 : 0));
  }
  // the game refuses two of the same unit: a duplicate name costs more than any role is worth
  for (const m of ms) { if (!m.friend && seen.has(m.key)) got -= 50; if (!m.friend) seen.add(m.key); }
  return got;
}
const maxOf = needs => needs.filter(n => n.k !== 'avoid').reduce((a, n) => a + n.w, 0);
const fitPct = (ms, needs, c) => Math.max(0, Math.min(100, Math.round((score(ms, needs, c, false) / Math.max(1, maxOf(needs))) * 100)));

/* ---------- auto-pick: greedy fill, then single swaps until none helps ---------- */
// most = how many of the five slots may be filled (a "Party of 4 or less" mission)
function autoPick(slots, friend, pool, all, needs, c, fillFriend, most = slots.length) {
  const team = slots.map(s => (s && s.pin ? s : null));
  let fr = friend && friend.pin ? friend : null;
  const party = () => [...team.filter(Boolean), ...(fr ? [fr] : [])];
  const used = (i) => new Set(team.filter((m, j) => m && j !== i).map(m => m.key));
  const free = team.map((m, i) => (m ? null : i)).filter(i => i !== null).slice(0, Math.max(0, most - team.filter(Boolean).length));
  const best = (i) => {
    const taken = used(i);
    let top = null, topV = -Infinity;
    for (const cand of pool) {
      if (taken.has(cand.key)) continue;
      team[i] = cand;
      const v = score(party(), needs, c);
      if (v > topV + 1e-9) { topV = v; top = cand; }
    }
    team[i] = top;
    return top;
  };
  for (const i of free) best(i);
  const improve = (passes) => {
    for (let p = 0; p < passes; p++) {
      let changed = false;
      for (const i of free) {
        const was = team[i], before = score(party(), needs, c);
        best(i);
        if (team[i] !== was && score(party(), needs, c) > before + 1e-9) changed = true; else team[i] = was;
      }
      if (!changed) break;
    }
  };
  improve(4);
  if (fillFriend && !fr) {
    let top = null, topV = -Infinity;
    for (const cand of all) {
      fr = { ...cand, friend: true };
      const v = score(party(), needs, c);
      if (v > topV + 1e-9) { topV = v; top = fr; }
    }
    fr = top;
    improve(2);
  }
  return { team, friend: fr };
}

/* =========================================================
   The page
   ========================================================= */
export async function teamView() {
  const [D] = await Promise.all([teamData(), eventArt()]);
  if (!D) return h('div.page', h('div.empty', h('h1.page-title', 'Team Builder'), h('p.dim', 'The team data has not been built yet (tools/ffbe-team.mjs build).')));
  const T = cfg();
  const box = readBox();
  const qs = new URLSearchParams(location.hash.split('?')[1] || '');
  const last = store.get(scoped('team.last'), {});
  const pick = k => (qs.has(k) ? qs.get(k) : last[k]);

  /* ---------- state ---------- */
  const parseM = (s, o) => { const [id, tier, pin] = String(s || '').split('~'); return id ? member(D, id, tier, { ...o, pin: pin === '1' }) : null; };
  const st = {
    slots: Array.from({ length: T.slots }, (_, i) => parseM((pick('u') || '').split(',')[i])),
    friend: parseM(pick('fr'), { friend: true }),
    ev: pick('ev') || null, d: pick('d') != null ? +pick('d') : null,
    // 'none' = no goal chosen (tap the chosen goal again to clear it)
    goal: pick('goal') === 'none' || T.goals.some(g => g.id === pick('goal')) ? pick('goal') : T.goals[0].id,
    pool: pick('pool') === 'all' ? 'all' : 'box',
    fillFriend: pick('ff') !== '0',
    noRes: pick('nr') !== '0', // leave out units marked as reserves
    byDate: pick('od') !== '0', // with an event: only units out by its start date
    gearDate: pick('gd') !== '0', // with an event: only equipment and materia out by its start date
    gearRole: {}, // the job each unit is geared for, when the user picked one (member key -> role)
    // the party leader (a slot, 0-4), whose leader skill the party gets; null = the first member with a leader skill
    lead: /^[0-9]$/.test(pick('ld') || '') ? +pick('ld') : null,
    // the event's missions to build for (indexes into its missions list)
    ms: new Set(String(pick('ms') || '').split('.').filter(x => /^\d+$/.test(x)).map(Number)),
    // "Another team": units set aside by earlier presses (name keys), and what they were set aside for
    skip: new Set(), skipF: new Set(), skipFor: '',
  };
  for (const m of st.slots) if (m) m.owned = !!box.units[m.id];
  // parties from an imported game save (Campaign page): each member at the form and EX level it has in the game
  const acct = readAccount();
  const saveParties = (acct?.parties || []).filter(p => p.members.some(m => m?.uid));
  const loadSaveParty = i => {
    const p = acct?.parties?.[i];
    if (!p) return false;
    const ms = p.members.map(m => {
      const profs = m?.uid ? D.profiles(m.uid) : null;
      return profs ? member(D, m.uid, tierOf(m, profs), { owned: true, copy: m }) : null;
    });
    st.slots = Array.from({ length: T.slots }, (_, k) => ms[k] || null);
    return true;
  };
  // a party chip lights up while the slots still hold exactly that party
  const isSaveParty = i => { const ids = (acct?.parties?.[i]?.members || []).map(m => m?.uid || ''); return st.slots.every((m, k) => (m?.id || '') === (ids[k] || '')); };
  const wantSave = store.get(scoped('team.fromSave'), null);
  if (wantSave != null) { store.set(scoped('team.fromSave'), null); if (!qs.has('u')) loadSaveParty(+wantSave); }
  let EV = null; // the chosen event's file
  const save = () => {
    const enc = m => (m ? `${m.id}~${m.tier}${m.pin ? '~1' : ''}` : '');
    const o = { u: st.slots.map(enc).join(','), fr: enc(st.friend), ev: st.ev || '', d: st.d ?? '', goal: st.goal, pool: st.pool, ff: st.fillFriend ? '' : '0', nr: st.noRes ? '' : '0', od: st.byDate ? '' : '0', ld: st.lead ?? '', gd: st.gearDate ? '' : '0', ms: EV && st.ms.size ? [...st.ms].sort((a, b) => a - b).join('.') : '' };
    const q = new URLSearchParams(Object.entries(o).filter(([, v]) => v !== '' && v != null));
    history.replaceState(null, '', `#/team${q.toString() ? `?${q}` : ''}`);
    store.set(scoped('team.last'), o);
  };

  /* ---------- the box as candidates: each unit at its best copy ---------- */
  const boxPool = () => Object.entries(readBox().units).map(([id, list]) => {
    const profs = D.profiles(id);
    return profs ? member(D, id, tierOf(bestForm(list), profs), { owned: true, copy: bestForm(list) }) : null;
  }).filter(Boolean);
  let allPoolC = null;
  // every unit once: Brave Shift forms are their unit's other side in battle, not a separate unit to pick
  const allPool = () => (allPoolC ??= Object.keys(D.tu.rows).filter(id => !D.ui.shiftOf?.[id] && !D.ui.copies?.has(id) && (isOffline() || !id.startsWith('eo-'))).map(id => member(D, id)).filter(Boolean));

  /* ---------- who may join: the rule of the quest chosen (partyrules.js; the game's own rule tables) ---------- */
  const fight = () => (EV ? EV.groups[st.d ?? EV.groups.length - 1] || null : null);
  const rule = () => ruleOf(D.PR, fight()?.rule);
  const bars = m => barred(D.PR, rule(), m.id, rankIn(m.tier)); // why a unit may not join, or null
  const allowed = l => (rule() ? l.filter(m => !bars(m)) : l);
  // why a member may not join this quest, or null (a friend only where the rule says the friend counts)
  const barredHere = (m, isF) => (isF && !rule()?.friend ? null : bars(m));
  const solo = () => !!fight()?.solo;

  /* ---------- who may be picked: reserves, and units out by the event's date ---------- */
  const reserves = () => new Set(Object.keys(readBox().reserve || {}));
  const evRow = () => (EV ? (evIdx || []).find(r => r.id === EV.key) : null);
  // the date limit: the chosen event's start, on its server (null when off or no event)
  const cutoff = () => { const r = st.byDate ? evRow() : null; return r?.start ? { date: String(r.start).slice(0, 10), jp: r.server === 'JP' } : null; };
  const releaseOf = (u, jp) => String((jp ? u.releasedJp || u.released : u.released) || '').slice(0, 10);
  // out by the cutoff? A unit with no recorded date at all counts as out (mostly story and reward units);
  // one dated only in Japan was not out yet for a Global event.
  // Forms came later than many units: on Global, 7★ from 29 Mar 2018 and Neo Vision from 20 Aug 2020 (the dates
  // tools/ffbe-team.mjs uses for the era of a form). Japan had them earlier, on dates the data does not hold.
  const FORM_GL = { '7': '2018-03-29', NV: '2020-08-20' };
  const formOut = (t, cut) => !cut || cut.jp || !(FORM_GL[String(t).startsWith('NV') ? 'NV' : t] > cut.date);
  // A Neo Vision entry carries the date its original unit came out (NV Jake: 2017), so it also waits for Neo Vision.
  // A unit with no recorded date (mostly event rewards) uses the build's estimate from its compendium number, on the
  // Global clock (a year later than Japan); with no estimate either, it counts as out.
  const estOut = (m, cut) => { const e = D.est[m.id]; if (!e) return true; return (cut.jp ? `${+e.slice(0, 4) - 1}${e.slice(4)}` : e) <= cut.date; };
  const unitOut = (m, cut) => !cut || ((m.u.rarity !== 'NV' || formOut('NV', cut))
    && (!m.u.released && !m.u.releasedJp ? estOut(m, cut) : !!releaseOf(m.u, cut.jp) && releaseOf(m.u, cut.jp) <= cut.date));
  const tiersOf = id => [...new Set(D.profiles(id).flatMap(p => p.tiers))];
  // some old units only have their NV form in the data: if none of its forms was out yet, the unit still counts
  const outBy = (m, cut = cutoff()) => unitOut(m, cut) && (formOut(m.tier, cut) || !tiersOf(m.id).some(t => formOut(t, cut)));
  // the unit as it could be held by the cutoff: its best form out by then (null if the unit was not out)
  const dated = (m, cut = cutoff()) => {
    if (!unitOut(m, cut)) return null;
    if (formOut(m.tier, cut)) return m;
    const all = tiersOf(m.id), t = all.filter(x => formOut(x, cut)).pop() || all[0];
    if (t === m.tier) return m;
    const { id, u, p, name, key, pow, tier, ...o } = m;
    return member(D, m.id, t, o);
  };
  const isRes = (m, res = reserves()) => !m.friend && res.has(m.id);
  // units excluded from the Team Builder (any unit, owned or not, by name so every version of it goes): auto-pick,
  // the picker, the friend slot, the alternatives and the recommendations all leave them out. Kept on this device.
  const excluded = () => store.get('team.exclude', {});
  const setExcluded = (m, on) => {
    const x = { ...excluded() };
    if (on) x[m.key] = m.name; else delete x[m.key];
    store.set('team.exclude', x);
  };
  // a friend's unit is never one of your reserves; units come back at the best form out by the cutoff
  // and with a "Clear with only FFIX category units" mission on, only units from that game (the friend too when the
  // mission says "Companion included")
  const narrow = (pool, friend = false, res = reserves(), cut = cutoff()) => {
    const only = misOn().find(m => m.k === 'only' && (!friend || m.co));
    const ex = excluded();
    return pool.filter(m => !ex[m.key] && (friend || !st.noRes || !res.has(m.id)) && (!only || m.u.origin === only.origin)).map(m => dated(m, cut)).filter(Boolean);
  };
  const leftOutWhy = () => [Object.keys(excluded()).length ? 'units you excluded' : null, st.noRes && reserves().size ? 'your reserves' : null, cutoff() ? `units not out by ${fmt.date(cutoff().date, true)}` : null].filter(Boolean);

  const goalOf = () => T.goals.find(g => g.id === st.goal) || null;
  const noGoal = () => !EV && !goalOf();
  const misOn = () => (EV?.missions ? [...st.ms].map(i => EV.missions[i]).filter(Boolean) : []);
  // the waves a turn limit counts: every group of an event whose groups are waves ("Wave 1", "Wave 2"…), else the fight chosen
  const turnWaves = () => {
    if (!EV) return [];
    const gs = EV.groups.length > 1 && EV.groups.every(g => /^wave\b/i.test(g.label || '')) ? EV.groups : [EV.groups[st.d ?? EV.groups.length - 1]];
    return gs.filter(g => g?.bosses?.length).map(g => ({ label: g.label, bosses: g.bosses }));
  };
  const needsNow = () => {
    const ns = EV ? withMissions(EV.groups[st.d ?? EV.groups.length - 1]?.needs || [], misOn()) : goalOf()?.needs || [];
    for (const n of ns) if (n.k === 'turns') n.waves = turnWaves();
    return ns;
  };
  const bossesNow = () => (EV ? EV.groups[st.d ?? EV.groups.length - 1]?.bosses || [] : []);
  // five: the friend slot is empty and won't be filled, so only the party's five units fight
  const ctxNow = needs => Object.assign(ctxOf(needs, EV, bossesNow(), misOn()), { five: !st.friend && !st.fillFriend });
  // how many of the five slots a "Party of N or less" mission allows (the friend counts when "Companion included")
  const slotCap = () => Math.min(T.slots, ...misOn().filter(m => m.k === 'max').map(m => m.n - (m.co && (st.friend || st.fillFriend) ? 1 : 0)));
  const party = () => [...st.slots.filter(Boolean), ...(st.friend ? [st.friend] : [])];

  /* ---------- page parts (each redrawn by draw()) ---------- */
  const status = h('div.tstatus', { role: 'status' });
  const floorEl = h('div.tfloor');
  // Idle | Attack: how the party's units move (remembered)
  const motionEl = h('div.fgroup.tmotion', { role: 'group', 'aria-label': 'Animation' }, h('span.fg-l', 'Animation'),
    h('div.fg-chips', [['idle', 'Idle'], ['attack', 'Attack']].map(([v, t]) => h('button.chip', { type: 'button', 'aria-pressed': String(store.get('team.motion', 'idle') === v), onclick() {
      store.set('team.motion', v);
      this.parentNode.querySelectorAll('.chip').forEach(b => b.setAttribute('aria-pressed', String(b === this)));
      drawFloor();
    } }, t))));
  const ctlEl = h('div.tctl');
  const evEl = h('div.tev');
  const covEl = h('div');
  const dmgEl = h('div');
  const statEl = h('div');
  const weakEl = h('div');
  const whyEl = h('div');
  const leadEl = h('div');
  const gearEl = h('div');
  const estEl = h('div.test'); // the damage estimate, at the foot of Damage and elements: it needs the suggested gear

  async function loadEvent() {
    EV = st.ev ? await load(`data/team-events/${st.ev}.json`) : null;
    if (st.ev && !EV) { st.ev = null; toast('That event has no boss data.'); }
    if (EV && (st.d == null || !EV.groups[st.d])) st.d = Math.max(0, EV.groups.length - 1);
    if (EV) await evIndex(); // its start date and server, for the date filter
  }

  // the fight's damage elements (ctxOf: els), kept from the last draw for the picker, swaps and job words
  let curEls = null, curFight = null;
  const fv = m => fightView(m, curFight);
  // enhancements out by the event (with "Only gear and enhancements out by the event"): when that changes, every member
  // is made again from the version of its profile with the enhancements that count (D.pick)
  let enhKey = null;
  function syncEnh() {
    const r = evRow(), cut = EV && st.gearDate && r?.start ? { date: String(r.start).slice(0, 10), jp: r.server === 'JP' } : null;
    const key = cut ? `${cut.date}|${cut.jp}` : '';
    if (key === enhKey) return;
    enhKey = key; D.enhCut = cut; allPoolC = null;
    const re = (m, f) => { if (!m) return m; const { id, u, p, name, key: k, pow, tier, ...o } = m; return member(D, id, tier, f ? { ...o, friend: true } : o) || m; };
    st.slots = st.slots.map(m => re(m)); st.friend = re(st.friend, true);
  }
  function draw() {
    syncEnh();
    save();
    const needs = needsNow(), c = ctxNow(needs);
    curEls = c.els; curFight = { els: c.els, impEls: c.impEls };
    const ms = (c.noMag ? party().map(nmView) : party()).map(fv);
    drawStatus(needs, c, ms);
    drawFloor(needs, c);
    drawCtl();
    drawEvent(needs, c, ms);
    drawCover(needs, c, ms);
    drawDamage(c, ms);
    drawStats(ms);
    drawWeak(needs, c, ms);
    drawWhy(needs, c, ms);
    drawLeader();
    drawGear(c);
  }

  function drawStatus(needs, c, ms) {
    const n = st.slots.filter(Boolean).length;
    const core = T.families.filter(f => f.core);
    const dps = ms.some(m => m.p.lv.pdps >= 2 || m.p.lv.mdps >= 2);
    const coreHave = core.filter(f => f.type !== 'DPS' && ms.some(m => (m.p.lv[f.id] || 0) >= 2)).length + (dps ? 1 : 0);
    const coreAll = core.filter(f => f.type !== 'DPS').length + 1;
    const fit = ms.length ? fitPct(ms, needs, c) : 0;
    const target = EV ? `${EV.title}${EV.groups.length > 1 ? ` (${EV.groups[st.d].label})` : ''}` : goalOf() ? `${goalOf().label} team` : null;
    put(status, 
      h('div.ts-fit', { style: { '--fit': `${target ? fit : 0}%` }, 'aria-hidden': 'true' }, h('b', ms.length && target ? `${fit}%` : '–')),
      h('div.ts-text',
        h('p.ts-main', n === T.slots ? 'Full party' : n ? `${n} of ${T.slots} slots filled` : 'Empty party', st.friend ? ' + friend' : '',
          ms.length ? ` · ${coreHave} of ${coreAll} core jobs at Solid or better` : ''),
        h('p.ts-sub', !target ? 'No goal chosen: pick one under Build for, or an event, to rate the party and use Auto-pick.'
          : ms.length ? ['Fit for ', h('b', target), ': ', h('b.num', `${fit}%`), ' of what it asks for.'] : ['Add units, or press ', h('b', 'Auto-pick'), ' to fill the party from your box.'])));
  }

  function slotCard(m, i) {
    const isF = i === 'f';
    const label = isF ? T.friend.label : String(i + 1);
    if (!m) return h('button.tslot.empty', { type: 'button', 'aria-label': isF ? 'Add a friend unit' : `Add a unit to slot ${i + 1}`, onclick: () => openPicker(i) },
      h('span.tslot-n', label), h('span.tslot-plus', { 'aria-hidden': 'true' }, '+'), h('span.tslot-add', isF ? 'Friend unit' : 'Add unit'));
    const types = typesOf(fv(m).p);
    // the unit on its form's stand, as on the Account party: its idle animation, or (the Idle | Attack switch above the
    // party) its basic attack played once, then its battle-ready stance. The icon shows until the unit's
    // file has loaded.
    const stage = h('span.tslot-stage', img(m.u.icon, '', { w: 56, h: 38, cls: 'uic' }));
    load(unitFile(m.id)).then(u => {
      if (!u) return;
      const want = !m.tier || m.tier === 'all' ? null : String(m.tier).startsWith('NV') ? 'NV' : `${m.tier}★`;
      const f = (u.forms || []).find(x => x.label === want) || (u.forms || []).at(-1);
      stage.replaceChildren(standStage(u, f, f?.label || want || u.rarity, { sw: 100, maxH: 124, attack: store.get('team.motion', 'idle') === 'attack' }));
    });
    const tier = D.shift.has(m.id) ? 'shift' : String(m.tier || '').startsWith('NV') ? 'nv' : 'star';
    return h('button.tslot', { type: 'button', 'data-type': types[0] || '', 'data-tier': tier, 'aria-label': `${isF ? 'Friend' : `Slot ${i + 1}`}: ${m.name} ${tierLabel(m.tier)}. Change or remove.`, onclick: () => openSlot(i) },
      h('span.tslot-n', label), m.pin ? h('span.tslot-pin', { title: 'Kept by auto-pick' }, 'Kept') : null,
      stage,
      h('span.tslot-name', m.name),
      h('span.tslot-form', tierLabel(m.tier),
        !isF && m.owned && isRes(m) ? h('span.notmine', ' · reserve') : null, !outBy(m) ? h('span.notmine', ' · not out yet') : null),
      h('span.tslot-types', types.map(typePill)),
      ...slotMore(m, isF));
  }
  // under the types (feedback 2026-12-13: the cards had an empty band): what the unit brings to this fight and how much
  // it adds to the fit (the "why each unit" list, in short), where it comes from, and its stats at this form (no gear),
  // the list at the card's foot so a row of cards lines up
  let floorCtx = null;
  function slotMore(m, isF) {
    const out = [];
    const f = floorCtx, k = f ? f.raw.indexOf(m) : -1;
    if (f && k >= 0 && f.needs.length) {
      const without = f.ms.filter((_, j) => j !== k);
      const adds = Math.round(((f.full - score(without, f.needs, f.c)) / f.mx) * 100);
      const bits = [];
      for (const n of f.sorted) {
        if (bits.length === 2) break;
        if (meet(n, f.ms, f.c).s - meet(n, without, f.c).s < 0.15) continue;
        if (n.k === 'dmg' && bits.some(x => / damage$/.test(x))) continue; // "Fire damage" already says it
        const b = n.k === 'fam' ? fam(n.fam).label : n.k === 'el' ? `${elCfg(n.el).label} damage` : n.k === 'race' ? `${n.races[0]} killer`
          : n.k === 'dmg' ? 'Damage' : n.k === 'neutral' ? 'Neutral damage' : n.k === 'reflect' ? 'Hits past reflect' : n.k === 'resel' ? `${elCfg(n.el).label} resist`
          : n.k === 'has' || n.k === 'spell' || n.k === 'deal' ? 'Mission' : n.k === 'turns' ? 'Turn limit' : null;
        if (b && !bits.includes(b)) bits.push(b);
      }
      out.push(h('span.tslot-brings', bits.length ? bits.join(' · ') : 'Backs up others'), h('span.tslot-fit', { 'data-low': adds > 0 ? null : '1' }, adds > 0 ? `+${adds}% fit` : 'adds little'));
    }
    const no = barredHere(m, isF);
    if (no) out.push(h('span.tslot-bar', { title: no }, 'Not allowed'));
    out.push(h('span.tslot-own', { 'data-src': isF ? 'friend' : m.owned ? 'box' : 'none' }, isF ? 'Friend' : m.owned ? 'In your box' : 'Not owned'));
    const sv = m.p.stats;
    if (sv) out.push(h('span.tslot-stl', STATS.map((s, i) => h('span.tslot-stv', h('span.tslot-stk', s), h('span.tslot-stn', (sv[i] || 0).toLocaleString('en'))))));
    return out;
  }
  function drawFloor(needs = needsNow(), c = ctxNow(needs)) {
    floorEl.classList.toggle('nobase', !store.get('unit.base', true)); // the same Base setting as the unit page
    const raw = party(), ms = c.noMag ? raw.map(nmView) : raw;
    floorCtx = { needs, c, raw, ms, full: score(ms, needs, c), mx: Math.max(1, maxOf(needs)), sorted: [...needs].sort((a, b) => b.w - a.w) };
    put(floorEl, ...st.slots.map((m, i) => slotCard(m, i)), slotCard(st.friend, 'f'));
  }

  function drawCtl() {
    const goalChips = h('div.fg-chips', T.goals.map(g => h('button.chip', { type: 'button', 'aria-pressed': String(!EV && st.goal === g.id), title: g.say, onclick() { st.goal = !EV && st.goal === g.id ? 'none' : g.id; if (EV) { st.ev = null; EV = null; } draw(); } }, g.label)));
    const poolChips = h('div.fg-chips', [['box', `My Box (${Object.keys(readBox().units).length})`], ['all', 'Every unit']].map(([v, t]) => h('button.chip', { type: 'button', 'aria-pressed': String(st.pool === v), onclick() { st.pool = v; draw(); } }, t)));
    const ff = h('label.tswitch', h('input', { type: 'checkbox', role: 'switch', checked: st.fillFriend || null, onchange(e) { st.fillFriend = e.target.checked; save(); } }), h('span', 'Fill the friend slot'));
    // bases under the party: one setting shared with the unit page's Base on / off button
    const bases = h('label.tswitch', h('input', { type: 'checkbox', role: 'switch', checked: store.get('unit.base', true) || null, onchange(e) { store.set('unit.base', e.target.checked); floorEl.classList.toggle('nobase', !e.target.checked); } }), h('span', 'Show bases'));
    put(ctlEl, 
      h('div.tctl-row',
        h('button.btn.gold', { type: 'button', onclick: () => runAuto(), disabled: noGoal() || null, title: noGoal() ? 'Pick a goal or an event first' : null }, 'Auto-pick'),
        h('button.btn.sm', { type: 'button', onclick: () => runAuto(true), disabled: noGoal() || !st.slots.some(m => m && !m.pin) || null,
          title: 'Set the units picked now aside (not the kept ones) and pick a different team. Press again for more; Auto-pick starts over.' }, 'Another team'),
        h('button.btn.sm.ghost', { type: 'button', onclick() {
          const keep = { slots: st.slots.slice(), friend: st.friend };
          st.slots = st.slots.map(() => null); st.friend = null; draw();
          undoToast('Party cleared', () => { st.slots = keep.slots; st.friend = keep.friend; draw(); });
        } }, 'Clear'), bases),
      h('div.fgroup', { role: 'group', 'aria-label': 'Build for' }, h('span.fg-l', EV ? 'Building for an event' : 'Build for'), EV ? h('p.small.dim', 'Pick a goal to leave the event.') : h('p.small.dim', 'Tap the chosen goal again to clear it.'), goalChips),
      h('div.fgroup', { role: 'group', 'aria-label': 'Auto-pick from' }, h('span.fg-l', 'Auto-pick from'), poolChips, ff),
      h('div.fgroup', { role: 'group', 'aria-label': 'Leave out' }, h('span.fg-l', 'Leave out'),
        h('label.tswitch', h('input', { type: 'checkbox', role: 'switch', checked: st.noRes || null, onchange(e) { st.noRes = e.target.checked; draw(); } }),
          h('span', `Units in my reserves (${fmt.num(reserves().size)})`)),
        EV ? h('label.tswitch', h('input', { type: 'checkbox', role: 'switch', checked: st.byDate || null, onchange(e) { st.byDate = e.target.checked; draw(); } }),
          h('span', evRow()?.start ? `Units not out by the event (${fmt.date(evRow().start, true)}, ${evRow().server === 'JP' ? 'Japan' : 'Global'})` : 'Units not out by the event')) : null,
        reserves().size ? null : h('p.small.dim', 'Mark reserves in My Box (tap a unit) or here (tap a slot).'),
        excludedList()),
      saveParties.length ? h('div.fgroup', { role: 'group', 'aria-label': 'Your parties in the game' }, h('span.fg-l', 'Your parties in the game'),
        h('div.fg-chips', acct.parties.map((p, i) => (p.members.some(m => m?.uid) ? h('button.chip', { type: 'button', 'aria-pressed': String(isSaveParty(i)), title: p.active ? 'The party in use when the save was made' : null, onclick() {
          const keep = st.slots.slice();
          loadSaveParty(i); draw();
          undoToast(`${p.name} loaded`, () => { st.slots = keep; draw(); });
        } }, p.name, p.active ? ' ★' : '') : null)))) : null,
      h('p.fine', 'Auto-pick keeps any unit you marked ', h('b', 'Keep'), ' (tap a slot) and fills the rest; ', h('b', 'Another team'), ' sets the units it picked aside and tries again. ', st.pool === 'all' ? 'Every unit: a plan for units you do not own yet.' : 'Your box: each unit at its best copy.'));
  }
  // what "Another team" sets units aside for: a new goal, event, stage, pool or missions starts over
  const skipKey = () => JSON.stringify([st.ev, st.d, st.goal, st.pool, [...st.ms].sort(), st.noRes, st.byDate]);
  // another = "Another team": set the current picks (not the kept ones) aside, and pick again from the rest
  // the units excluded so far: tap one to bring it back
  function excludedList() {
    const ex = Object.entries(excluded()).sort((a, b) => cmp(a[1], b[1]));
    if (!ex.length) return h('p.small.dim', 'To keep a unit out of every pick, tap it in a slot or the picker and choose Exclude.');
    return h('div.texcl', h('p.small', `Excluded units (${fmt.num(ex.length)}): never picked or recommended. Tap one to bring it back.`),
      h('div.fg-chips', ex.map(([k, name]) => h('button.chip.sm', { type: 'button', 'aria-label': `Bring back ${name}`, onclick() { setExcluded({ key: k }, false); draw(); toast(`${name} can be picked again`); } }, name, h('span', { 'aria-hidden': 'true' }, ' ✕'))),
        ex.length > 1 ? h('button.chip.sm', { type: 'button', onclick() { const keep = excluded(); store.set('team.exclude', {}); draw(); undoToast('Every excluded unit is back', () => { store.set('team.exclude', keep); draw(); }); } }, 'Bring all back') : null));
  }
  function runAuto(another = false) {
    if (noGoal()) { toast('Pick a goal or an event first: auto-pick needs something to build for.'); return; }
    const full = st.pool === 'all' ? allPool() : boxPool();
    if (!full.length) { toast('Your box is empty: add units in My Box, or auto-pick from Every unit.'); return; }
    const res = reserves(), cut = cutoff();
    const keep = { skip: new Set(st.skip), skipF: new Set(st.skipF), skipFor: st.skipFor };
    if (!another || st.skipFor !== skipKey()) { st.skip.clear(); st.skipF.clear(); }
    st.skipFor = skipKey();
    if (another) {
      for (const m of st.slots) if (m && !m.pin) st.skip.add(m.key);
      if (st.friend && !st.friend.pin) st.skipF.add(st.friend.key);
    }
    const pool = allowed(narrow(full, false, res, cut)).filter(m => !st.skip.has(m.key));
    if (!pool.length) {
      Object.assign(st, keep);
      toast(another ? 'Every unit to pick from has been in a team already: press Auto-pick to start over.' : `Every unit to pick from is left out (${leftOutWhy().join(' and ')}). Turn a Leave out switch off.`);
      return;
    }
    const needs = needsNow(), c = ctxNow(needs);
    const before = { slots: st.slots.slice(), friend: st.friend };
    const most = slotCap();
    const fPool = narrow(allPool(), true, res, cut).filter(m => !st.skipF.has(m.key));
    const r = autoPick(st.slots, solo() ? null : st.friend && !barredHere(st.friend, true) ? st.friend : null, pool, rule()?.friend ? allowed(fPool) : fPool, needs, c, st.fillFriend && !solo(), most);
    st.slots = r.team.map(m => (m ? { ...m, owned: !!readBox().units[m.id] } : null));
    st.friend = r.friend;
    draw();
    const n = st.slots.filter(Boolean).length;
    undoToast(`${another ? 'Another team: picked' : 'Picked'} ${n} unit${n === 1 ? '' : 's'}${st.friend && !before.friend ? ' and a friend' : ''}${most < T.slots ? ` (mission: ${most} slot${most === 1 ? '' : 's'})` : ''}${another ? ` · ${st.skip.size} set aside` : ''}`,
      () => { st.slots = before.slots; st.friend = before.friend; Object.assign(st, keep); draw(); });
  }
  function undoToast(msg, undo) {
    document.querySelectorAll('.toast.undo').forEach(t => t.remove());
    const t = h('div.toast.undo', { role: 'status' }, msg, h('button.linkbtn', { type: 'button', onclick() { undo(); t.remove(); } }, 'Undo'));
    document.body.append(t);
    requestAnimationFrame(() => t.classList.add('in'));
    setTimeout(() => { t.classList.remove('in'); setTimeout(() => t.remove(), 300); }, 5000);
  }

  /* ---------- the slot sheet: change, keep, remove, form ---------- */
  function openSlot(i) {
    const isF = i === 'f';
    const m = isF ? st.friend : st.slots[i];
    const setM = v => { if (isF) st.friend = v; else st.slots[i] = v; };
    const copies = readBox().units[m.id] || [];
    const profs = D.profiles(m.id);
    const tiers = [...new Set(profs.flatMap(p => p.tiers))];
    const brings = h('div.tsheet-brings', h('p.dim.small', 'Reading its skills…'));
    const dlg = h('dialog.boxdlg.tsheet', { 'aria-label': `${m.name}: ${isF ? 'friend unit' : `slot ${i + 1}`}` },
      h('div.bd-head', img(m.u.icon, '', { w: 56, h: 38, cls: 'uic' }), h('div', h('p.bd-t', m.name), h('p.dim.small', `${isF ? 'Friend unit' : `Slot ${i + 1}`} · ${tierLabel(m.tier) || m.u.rarity}${!isF ? (m.owned ? ' · in your box' : ' · not in your box') : ''}`))),
      tiers.length > 1 ? h('div.fgroup', { role: 'group', 'aria-label': 'Form' }, h('span.fg-l', isF ? 'Form' : copies.length ? 'Form (your copies are marked)' : 'Form'),
        h('div.fg-chips', tiers.map(t => {
          const mine = copies.some(c => tierOf(c, profs) === t);
          return h('button.chip.sm', { type: 'button', 'aria-pressed': String(t === m.tier), onclick() { setM({ ...member(D, m.id, t, { friend: isF, pin: m.pin }), owned: m.owned }); dlg.close(); draw(); } }, tierLabel(t), mine ? ' ★' : '');
        }))) : null,
      brings,
      altsFor(i, m, () => dlg.close()),
      h('div.bd-foot.tsheet-foot',
        h('div.tsheet-acts',
          h('button.btn.sm', { type: 'button', onclick() { dlg.close(); openPicker(i); } }, 'Change'),
          h('button.btn.sm.ghost', { type: 'button', 'aria-pressed': String(!!m.pin), onclick() { m.pin = !m.pin; dlg.close(); draw(); } }, m.pin ? 'Kept: let auto-pick change it' : 'Keep for auto-pick'),
          h('button.btn.sm.ghost', { type: 'button', onclick() { setM(null); dlg.close(); draw(); } }, 'Remove'),
          h('button.btn.sm.ghost', { type: 'button', title: 'Take it out of the party and never pick or recommend it (every version of it)', onclick() {
            const keep = { slots: st.slots.slice(), friend: st.friend };
            setExcluded(m, true);
            st.slots = st.slots.map(x => (x && x.key === m.key ? null : x));
            if (st.friend?.key === m.key) st.friend = null;
            dlg.close(); draw();
            undoToast(`${m.name} excluded: it won't be picked or recommended`, () => { setExcluded(m, false); st.slots = keep.slots; st.friend = keep.friend; draw(); });
          } }, 'Exclude'),
          !isF && copies.length ? h('button.btn.sm.ghost', { type: 'button', 'aria-pressed': String(isRes(m)), onclick() {
            const on = !isRes(m); setReserve(m.id, on); dlg.close(); draw();
            toast(on ? `${m.name} is in your reserves${st.noRes ? ': auto-pick and the picker leave it out' : ''}` : `${m.name} is out of your reserves`);
          } }, isRes(m) ? 'In reserves: take it out' : 'Move to reserves') : null),
        h('a.linkbtn', { href: `#/unit/${m.id}`, onclick() { dlg.close(); } }, 'Open unit page'),
        h('button.btn.sm', { type: 'button', onclick() { dlg.close(); } }, 'Close')));
    // only its buttons (and Escape / Back) close it, like every pop-up in the app
    dlg.addEventListener('close', () => dlg.remove());
    document.body.append(dlg);
    dlg.showModal();
    bringsList(m).then(n => put(brings, n));
  }
  // the closest swaps for a slot: the three units that fit this party best in its place, with what each adds or
  // loses against the needs ("+ Magic cover, − Water resistance") and the fit it would give; tap one to swap
  function altsFor(i, m, close) {
    if (noGoal()) return null;
    const isF = i === 'f';
    const needs = needsNow(), c = ctxNow(needs);
    const others = party().filter(x => x !== m);
    const own = Object.keys(readBox().units).length;
    const pool = isF ? narrow(allPool(), true) : narrow(st.pool === 'all' || !own ? allPool() : boxPool(), false);
    const taken = new Set(others.filter(x => !x.friend).map(x => x.key));
    // units Another team set aside stay out here too, as in auto-pick (reported 2026-12-12: a set-aside unit was
    // offered as the best swap, so the alternatives disagreed with the team auto-pick had just made)
    const aside = st.skipFor === skipKey() ? (isF ? st.skipF : st.skip) : new Set();
    const as = x => (isF ? { ...x, friend: true } : x);
    const top = pool.filter(x => x.id !== m.id && !aside.has(x.key) && (isF || !taken.has(x.key))).map(x => [x, score([...others, as(x)], needs, c)])
      .sort((a, b) => b[1] - a[1] || b[0].pow - a[0].pow).slice(0, 3).map(([x]) => x);
    if (!top.length) return null;
    const now = [...others, m], fit0 = fitPct(now, needs, c);
    const pd0 = partyDmg(now, c), fo0 = pd0.focus, fw0 = focusWords(pd0, c);
    const diff = x => {
      const then = [...others, as(x)], gain = [], lose = [];
      for (const n of needs) {
        if (n.k === 'avoid') continue;
        const d = meet(n, then, c).s - meet(n, now, c).s;
        if (d >= 0.25) gain.push([n.w * d, needLabel(n)]); else if (d <= -0.25) lose.push([-n.w * d, needLabel(n)]);
      }
      const pickTop = l => l.sort((a, b) => b[0] - a[0]).slice(0, 2).map(([, t]) => t);
      // the party's element re-planned with it in: its focus, and the imperil and imbue that go with it
      const pd = partyDmg(then, c);
      return { gain: pickTop(gain), lose: pickTop(lose), fit: fitPct(then, needs, c), pd };
    };
    return h('div.talts', h('p.fg-l', 'Closest alternatives'),
      aside.size ? h('p.dim.small', `Units set aside by Another team (${aside.size}) aren't offered. Press Auto-pick to start over with every unit.`) : null,
      h('ul.talts-l', top.map(x => {
        const d = diff(x), df = d.fit - fit0;
        return h('li', h('button.tprow', { type: 'button', onclick() {
          const nm = { ...x, friend: isF, owned: !!readBox().units[x.id], pin: false };
          if (isF) st.friend = nm; else st.slots[i] = nm;
          close(); draw();
        } },
        img(x.u.icon, '', { w: 56, h: 38, cls: 'uic' }),
        h('span.tp-t', h('b', x.name), h('span.dim', ` ${tierLabel(x.tier)}`), !isF && readBox().units[x.id] && st.pool === 'all' ? h('span.tp-mine', 'In box') : null,
          // its job, so a swap that changes the party's shape (a damage dealer for a support) shows at a glance
          h('span.talts-types', typesOf(fv(x).p).map(typePill)),
          h('span.talts-d.small', d.gain.map(t => h('span.talts-g', `+${t}`)), d.lose.map(t => h('span.talts-x', `−${t}`)), !d.gain.length && !d.lose.length ? h('span.dim', 'Covers the same needs') : null),
          // spelled out only where it changes the plan (another element, hitter count, imperil or imbue)
          !d.pd.focus ? null : d.pd.focus === fo0 && focusWords(d.pd, c) === fw0 ? h('span.talts-f.small', `Same ${elCfg(fo0).label} plan`)
            : h('span.talts-f.small', h('b', fo0 && fo0 !== d.pd.focus ? `${elCfg(fo0).label} → ${elCfg(d.pd.focus).label}: ` : `${elCfg(d.pd.focus).label}: `), focusWords(d.pd, c))),
        h('span.tp-gain', { title: 'The fit with this unit instead' }, `${d.fit}%`, df ? h('span.dim.small', ` ${df > 0 ? '+' : '−'}${Math.abs(df)}`) : null)));
      })));
  }
  // what one unit brings: each role at Light or better, with the effect line behind it
  async function bringsList(m0) {
    const m = fv(m0);
    const [notes0, ud] = await Promise.all([load(`data/team/${m.id}.json`), curFight?.impEls && m.p.lv.imperil > 0 ? load(unitFile(m.id)) : null]);
    const notes = notes0 || {};
    const key = Object.keys(notes).find(k => k.split(' ').includes(m.tier));
    const why = key ? notes[key] : {};
    const fams = T.families.filter(f => (m.p.lv[f.id] || 0) > 0).sort((a, b) => m.p.lv[b.id] - m.p.lv[a.id]);
    if (!fams.length) return h('p.dim', 'No team role was read from its skills.');
    return h('ul.tbr', fams.map(f => h('li',
      h('span.tbr-h', famIcon(f), h('b', f.label), pips(m.p.lv[f.id])),
      // in a fight, element resistance names the bosses' elements it covers, not its best buff for any element
      f.id === 'elres' && curEls ? h('span.tbr-w', `For this fight: ${curEls.filter(e => m.p.resEl?.[e]).map(e => `${elCfg(e).label} ${m.p.resEl[e]}%`).join(', ')}`)
        // imperil: the bosses' weak elements it imperils, with the skill (an enhanced one as "Dark Sword +")
        : f.id === 'imperil' && curFight?.impEls ? h('span.tbr-w', `For this fight: ${curFight.impEls.filter(e => m.p.imp?.[e]).map(e => `${elCfg(e).label} ${m.p.imp[e]}%${impSkill(ud, e) ? ` (${impSkill(ud, e)})` : ''}`).join(', ')}`)
        : why[f.id] ? h('span.tbr-w', why[f.id]) : null,
      f.id === 'pdps' || f.id === 'mdps' ? h('span.tbr-w.dim', `Damage power ${f.id === 'pdps' ? m.p.powP : m.p.powM} of 100 (a rough guide)${(f.id === 'pdps' ? m.p.elsP : m.p.elsM).length ? ` · ${(f.id === 'pdps' ? m.p.elsP : m.p.elsM).map(e => elCfg(e).label).join(', ')}` : ''}`) : null)),
    m.p.imb.length ? h('li', h('span.tbr-w', `Imbues: ${m.p.imb.map(e => elCfg(e).label).join(', ')}`)) : null,
    Object.keys(m.p.imp).length ? h('li', h('span.tbr-w', `Imperils: ${Object.entries(m.p.imp).map(([e, p]) => `${elCfg(e).label} ${p}%`).join(', ')}`)) : null,
    m.p.own.length ? h('li', h('span.tbr-w', `Own killers: ${m.p.own.join(', ')}`)) : null);
  }

  /* ---------- the unit picker ---------- */
  function openPicker(i) {
    const isF = i === 'f';
    let tab = isF ? 'all' : st.pool === 'all' && !Object.keys(readBox().units).length ? 'all' : Object.keys(readBox().units).length ? 'box' : 'all';
    let type = null, q = '', shown = 40;
    const needs = needsNow(), c = ctxNow(needs);
    const others = () => party().filter(m => m !== (isF ? st.friend : st.slots[i]));
    const listEl = h('ul.tpick'), countEl = h('p.status-line', { role: 'status' });
    const input = h('input.search-in.local', { type: 'search', placeholder: 'Search by name', 'aria-label': 'Search units', autocomplete: 'off', enterkeyhint: 'search' });
    const tabsEl = h('div.fg-chips'), typesEl = h('div.fg-chips');
    let t;
    input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { q = input.value; shown = 40; drawList(); }, 120); });
    const drawTabs = () => {
      put(tabsEl, ...[['box', `My Box (${Object.keys(readBox().units).length})`], ['all', 'Every unit']].map(([v, tx]) => h('button.chip', { type: 'button', 'aria-pressed': String(tab === v), onclick() { tab = v; shown = 40; drawTabs(); drawList(); } }, tx)));
      put(typesEl, ...TYPES.map(ty => h('button.chip.sm', { type: 'button', 'aria-pressed': String(type === ty), onclick() { type = type === ty ? null : ty; shown = 40; drawTabs(); drawList(); } }, ty)));
    };
    const drawList = () => {
      let pool = tab === 'box' ? boxPool() : allPool();
      const res = reserves(), cut = cutoff(), n0 = pool.length;
      pool = narrow(pool, isF, res, cut);
      const gone = n0 - pool.length;
      if (type) pool = pool.filter(m => typesOf(fv(m).p, 3).includes(type));
      const ruled = !q.trim() && (!isF || rule()?.friend) ? allowed(pool) : pool; // a search still finds the others, marked as not allowed
      const barN = pool.length - ruled.length; pool = ruled;
      const base = score(others(), needs, c);
      const taken = new Set(others().filter(m => !m.friend).map(m => m.key));
      let list;
      if (q.trim()) {
        const by = new Map(pool.map(m => [m.id, m]));
        list = search(pool.map(m => ({ id: m.id, name: m.name, words: [m.u.role, ...typesOf(fv(m).p, 3)] })), q).map(r => by.get(r.entry.id));
      } else {
        list = pool.map(m => [m, score([...others(), isF ? { ...m, friend: true } : m], needs, c) - base]).sort((a, b) => b[1] - a[1] || b[0].pow - a[0].pow).map(([m]) => m);
      }
      countEl.textContent = (list.length ? `${fmt.num(list.length)} units${q.trim() ? '' : ', best fit for this party first'}` : '')
        + (gone ? `${list.length ? ' · ' : ''}${fmt.num(gone)} left out (${[Object.keys(excluded()).length ? 'excluded' : null, !isF && st.noRes && res.size ? 'reserves' : null, cut ? `not out by ${fmt.date(cut.date, true)}` : null].filter(Boolean).join(', ')})` : '')
        + (barN ? ` · ${fmt.num(barN)} not allowed in this quest` : '');
      put(listEl, ...(list.length ? list.slice(0, shown).map(m => {
        const no = barredHere(m, isF), dup = !isF && taken.has(m.key);
        const gain = score([...others(), isF ? { ...m, friend: true } : m], needs, c) - base;
        return h('li.tpli', h('button.tprow', { type: 'button', disabled: dup || no ? true : null, title: no || null, onclick() {
          const nm = { ...m, friend: isF, owned: !!readBox().units[m.id], pin: false };
          if (isF) st.friend = nm; else st.slots[i] = nm;
          dlg.close(); draw();
        } },
        img(m.u.icon, '', { w: 56, h: 38, cls: 'uic' }),
        h('span.tp-t', h('b', m.name), h('span.dim', ` ${tierLabel(m.tier)}`), readBox().units[m.id] && tab === 'all' ? h('span.tp-mine', 'In box') : null,
          !isF && res.has(m.id) ? h('span.tp-res', 'Reserve') : null,
          h('span.tp-types', typesOf(fv(m).p, 3).map(typePill), dup ? h('span.dim.small', ' Already in the party') : null, no ? h('span.tp-no', no) : null)),
        h('span.tp-gain', { title: 'How much this unit adds to the fit' }, gain > 0.05 ? `+${Math.round((gain / Math.max(1, maxOf(needs))) * 100)}%` : '')),
        h('button.tp-ex', { type: 'button', title: `Exclude ${m.name}: never picked or recommended`, 'aria-label': `Exclude ${m.name}`, onclick() {
          setExcluded(m, true); drawList(); draw();
          undoToast(`${m.name} excluded`, () => { setExcluded(m, false); drawList(); draw(); });
        } }, '✕'));
      }) : [h('li.dim', tab === 'box' ? 'No unit in your box matches. Try Every unit, or add units in My Box.' : 'No unit matches.')]),
      list.length > shown ? h('li', h('button.more-btn', { type: 'button', onclick() { shown += 60; drawList(); } }, `Show more (${fmt.num(list.length - shown)} left)`)) : null);
    };
    const dlg = h('dialog.boxdlg.tpicker', { 'aria-label': isF ? 'Pick a friend unit' : `Pick a unit for slot ${i + 1}` },
      h('p.bd-t', isF ? 'Pick a friend unit' : `Pick a unit for slot ${i + 1}`),
      h('p.dim.small', isF ? T.friend.say : 'Sorted by how much each unit adds to this party.'),
      isF ? null : tabsEl, typesEl, h('div.search.boxadd', input), countEl, listEl,
      h('div.bd-foot', h('span'), h('button.btn.sm', { type: 'button', onclick() { dlg.close(); } }, 'Close')));
    dlg.addEventListener('close', () => dlg.remove());
    document.body.append(dlg);
    drawTabs(); drawList();
    dlg.showModal();
    input.focus();
  }

  /* ---------- the event: picker, bosses, what to bring, recommendations ---------- */
  let evIdx = null;
  const evQuery = { q: '' };
  async function evIndex() { return (evIdx ??= rows(await load('data/team-events.json')).sort((a, b) => cmp(String(b.start), String(a.start)))); }
  function drawEvent(needs, c, ms) {
    if (!EV) return drawEventPicker();
    const g = EV.groups[st.d];
    put(evEl, 
      h('div.tev-head',
        // q-<area>: a quest with a rule and no event page
        h(EV.key.startsWith('q-') ? 'span.tev-ban' : 'a.tev-ban', EV.key.startsWith('q-') ? {} : { href: `#/event/${EV.key}` }, bannerImg(artFor(EV.key, (evIdx || []).find(r => r.id === EV.key)?.banner), EV.title, false, EV.title)),
        h('div.tev-t', h('p.tev-name', EV.title), h('div.tev-acts', EV.key.startsWith('q-') ? null : h('a.btn.sm', { href: `#/event/${EV.key}` }, 'Event page'),
          h('button.btn.sm.ghost', { type: 'button', onclick() { st.ev = null; EV = null; st.ms.clear(); draw(); } }, 'Change event')))),
      EV.groups.length > 1 ? h('div.fgroup', { role: 'group', 'aria-label': 'Difficulty or stage' }, h('span.fg-l', 'Difficulty / stage'),
        h('div.fg-chips', EV.groups.map((x, j) => h('button.chip', { type: 'button', 'aria-pressed': String(j === st.d), onclick() { st.d = j; draw(); } }, x.label)))) : null,
      ruleBox(),
      g.bosses.length ? h('div.tbosses', g.bosses.map(bossCard)) : h('p.dim', EV.bonus?.length ? 'This event lists bonus units but no boss.' : g.rule || EV.key.startsWith('q-') ? 'No boss data for this quest: build for its rule on who can join.' : 'No boss data for this fight.'),
      EV.missions?.length ? [h('h3.sub', 'Missions'), missionList(ms, c)] : null,
      h('h3.sub', 'What to bring'),
      bringRows(needs, c, ms),
      h('h3.sub', 'Recommended types'),
      typePlan(needs),
      h('h3.sub', 'Recommended units'),
      recUnits(needs, c),
      EV.bonus?.length ? [h('h3.sub', 'Event bonus units'), bonusList(EV.bonus)] : null,
      EV.clears?.length ? [h('h3.sub', `Clears by other players (${EV.clears.length})`), clearsList(EV.clears)] : null,
      EV.strategy?.length ? h('details.tstrat', h('summary', 'Strategy notes from the wiki'), h('ul.small', EV.strategy.map(t => h('li', { class: t.startsWith('· ') ? 'sub' : null }, t.replace(/^· /, '')))), strategyUnits()) : null,
      h('p.fine', EV.key.startsWith('q-') ? 'Who can join comes from the game\'s own rule tables.' : EV.eo ? ['This event has no boss data on the FFBE Wiki. Boss data from the game\'s own tables as ', h('a', { href: 'https://github.com/Elvlin/exvius-offline', target: '_blank', rel: 'noopener' }, 'Exvius Offline'), ' keeps them (stats, resistances, race and skills, some of them rebuilt by its author from published stats): treat this as a starting point.']
        : 'Boss data from the event\'s wiki page. The wiki does not list every attack, and the game may have changed a fight later: treat this as a starting point.', g.rule ? ' Who can join comes from the game\'s own rule tables.' : ''));
  }
  // the quest's rule in words, with what the party breaks and (for a short list) the units themselves
  function ruleBox() {
    const r = rule();
    if (!r && !solo()) return null;
    const bad = problems(D.PR, r, st.slots, solo() ? null : st.friend);
    return h('div.trule', { 'data-bad': bad.length ? '1' : null, role: 'status' },
      h('p.trule-t', h('b', 'Party rule: '), r ? r.say : '', solo() ? `${r ? ' ' : ''}Its missions ask for no companion, so no friend is picked.` : ''),
      bad.length ? h('ul.trule-b', bad.map(x => h('li', x.m ? [h('b', x.m.name), `: ${x.t}`] : x.need ? `${x.need.map(id => D.ui.byId.get(id)?.name || id).join(' or ')} must be in the party` : x.t)))
        : st.slots.some(Boolean) && r ? h('p.trule-ok', '✓ Everyone in the party may join.') : null);
  }
  // the event's missions: tick the ones you are going for, and the needs, pool and slots follow
  function missionList(ms, c) {
    const own = st.slots.filter(Boolean), cap = slotCap();
    const state = m => {
      if (!st.ms.has(EV.missions.indexOf(m))) return null;
      if (m.k === 'max') { const n = own.length + (m.co && st.friend ? 1 : 0); return n > m.n ? ['gap', `${n} in the party`] : ['have', `Auto-pick fills ${cap} slot${cap === 1 ? '' : 's'}`]; }
      if (m.k === 'min') return ['have', 'Fine'];
      if (m.k === 'only') { const off = [...own, ...(m.co && st.friend ? [st.friend] : [])].filter(x => x.u.origin !== m.origin); return off.length ? ['gap', `Not from ${m.origin}: ${off.map(x => x.name).join(', ')}`] : ['have', `Only ${m.origin} units are picked`]; }
      if (m.k === 'has' || m.k === 'spell') { const r = meet(m.k === 'has' ? { k: 'has', ids: m.ids } : { k: 'spell' }, ms, c); return r.by.length ? ['have', r.by.map(x => x.name).join(', ')] : ['gap', ms.length ? 'Nobody in this party' : 'Needed']; }
      if (m.k === 'deal') { const r = meet({ k: 'el', el: m.el }, ms, c); return r.s > 0.3 ? ['have', r.by.map(x => x.name).join(', ')] : ['gap', ms.length ? 'Nobody in this party' : 'Needed']; }
      if (m.k === 'nomagic') return ['note', `Units are scored without their spells${m.school ? ' (the builder cannot tell spell schools apart, so all of them)' : ''}`];
      if (m.k === 'turns') { const t = lastTurn && lastTurn.n === m.n ? lastTurn : null; return !t ? ['note', 'Checked against the damage estimate once the gear is worked out'] : t.turns <= m.n ? ['have', `About ${t.turns} turn${t.turns === 1 ? '' : 's'} with the suggested gear`] : ['gap', Number.isFinite(t.turns) ? `About ${t.turns} turns with the suggested gear` : 'The party can\'t clear it: no damage the builder can read']; }
      if (m.k === 'noko' || m.k === 'items' || m.k === 'lb' || m.k === 'nolb') return ['note', 'Weighed into what to bring'];
      if (m.k === 'esper') return ['note', 'Any esper does: not checked'];
      return ['note', 'Not checked by the builder'];
    };
    const ul = h('ul.tmis', EV.missions.map((m, j) => {
      const on = st.ms.has(j), s2 = state(m);
      return h('li.tmis-r', { 'data-s': s2?.[0] || null },
        h('label.tswitch', h('input', { type: 'checkbox', role: 'switch', checked: on || null, onchange(e) { if (e.target.checked) st.ms.add(j); else st.ms.delete(j); draw(); } }),
          h('span', m.t)),
        m.b?.length && EV.missions.some(x => x.b?.join() !== m.b.join()) ? h('p.tmis-b.dim.small', `Battle${m.b.length > 1 ? 's' : ''}: ${m.b.join(', ')}`) : null,
        s2 ? h('p.tmis-s.small', s2[1]) : null);
    }));
    return h('div', ul, h('p.fine', 'Tick the missions you are going for: auto-pick, the fit and what to bring follow them. Party size and "only … units" limit who is picked; chain, esper and other missions are listed but not checked.'));
  }
  async function drawEventPicker() {
    const idx = await evIndex();
    const input = h('input.search-in.local', { type: 'search', placeholder: `Search ${fmt.num(idx.length)} events and quests`, 'aria-label': 'Search events', value: evQuery.q, autocomplete: 'off', enterkeyhint: 'search' });
    const list = h('ul.tevlist');
    const fill = () => {
      const q = input.value.trim();
      evQuery.q = q;
      const res = q ? search(idx.map(r => ({ id: r.id, name: r.title, words: [r.server, r.races, r.weak, r.labels] })), q).map(x => idx.find(r => r.id === x.entry.id)) : idx;
      put(list, ...res.slice(0, 12).map(r => h('li', h('button.tevrow', { type: 'button', async onclick() { st.ev = r.id; st.d = null; st.ms.clear(); await loadEvent(); draw(); } },
        bannerImg(artFor(r.id, r.banner), '', false, r.title),
        h('span.tev-rt', h('b', r.title), h('span.dim.small', [r.start ? fmt.date(r.start, true) : null, { JP: 'Japan', GL: 'Global', EO: 'Exvius Offline' }[r.server] || (r.id.startsWith('q-') ? 'Quest' : 'Global'), r.bosses ? `${r.bosses} boss${r.bosses === 1 ? '' : 'es'}` : null, r.bonus ? `${r.bonus} bonus units` : null].filter(Boolean).join(' · ')), r.rule ? h('span.tp-no', 'Only some units can join') : null,
          h('span.tev-els', (r.weak ? r.weak.split(',') : []).map(e => img(elCfg(e).icon, `Weak to ${elCfg(e).label}`, { w: 20, h: 20, cls: 'elic' })), r.races ? h('span.dim.small', ` ${r.races.replace(/,/g, ', ')}`) : null))))),
      res.length > 12 ? h('li.dim.small', `${fmt.num(res.length - 12)} more: search to narrow`) : null);
      if (!res.length) put(list, h('li.dim', 'No event matches.'));
    };
    let t;
    input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(fill, 120); });
    fill();
    put(evEl, why('Pick an event to see its bosses, what to bring, and the types and units that suit it. Auto-pick then builds for that fight.'), h('div.search.boxadd', input), list);
  }
  function resChip(e, v) {
    const weak = typeof v === 'number' && v < 0, immune = v === 'null' || v >= 100;
    return h('span.tres', { 'data-s': weak ? 'weak' : immune ? 'immune' : v > 0 ? 'resist' : 'zero', title: `${elCfg(e).label}: ${v === 'null' ? 'immune' : `${v > 0 ? '+' : ''}${v}%`}` },
      img(elCfg(e).icon, '', { w: 22, h: 22 }), h('span', v === 'null' ? 'Null' : `${v > 0 ? '+' : ''}${v}%`));
  }
  function bossCard(b) {
    const a = b.abil;
    const dmgN = a.phys + a.mag + a.hyb;
    const immune = Object.entries(b.ail).filter(([, v]) => v === 'null').map(([k]) => k);
    return h('article.tboss',
      h('div.tboss-h', h('b.tboss-n', b.name), b.race ? pill(b.race, 'violet') : null, b.level ? h('span.dim.small', `Lv ${b.level}`) : null, b.hp ? h('span.small', h('b.num', fmt.compact(b.hp)), ' HP') : null),
      Object.keys(b.res).length ? h('div.tres-row', Object.entries(b.res).sort((x, y) => (x[1] === 'null' ? 999 : x[1]) - (y[1] === 'null' ? 999 : y[1])).map(([e, v]) => resChip(e, v))) : h('p.small.dim', 'No element resistances listed.'),
      immune.length ? h('p.small', h('span.dim', 'Immune to '), immune.map(x => ailCfg(x).label).join(', ')) : null,
      b.other ? h('p.small.dim', b.other) : null,
      a.n ? h('p.small', `${a.n} ${a.eo ? 'skills' : 'listed attacks'}`, dmgN ? `: ${a.phys} physical, ${a.mag} magic${a.hyb ? `, ${a.hyb} hybrid` : ''}` : '', a.fixed ? `, ${a.fixed} fixed` : '', a.aoe ? ` · ${a.aoe} hit the whole party` : '',
        a.ails.length ? ` · inflicts ${a.ails.map(x => (ailCfg(x).label || x).toLowerCase()).join(', ')}` : '', a.dispel ? ' · removes buffs' : '', a.death ? ' · can KO outright' : '')
        : h('p.small.dim', a.tips ? 'The wiki lists none of its attacks, but its tips say how it fights:' : 'The wiki lists none of its attacks.'),
      // attacks the wiki lists for the same boss elsewhere (another difficulty of this event, a rerun, the Japan page)
      a.from ? h('p.small.dim', ...(a.from[0] === EV.key ? [`Attacks as the wiki lists them for its ${a.from[2]} fight on this event.`]
        : ['Attacks from the wiki page of ', h('a', { href: `#/event/${a.from[0]}` }, a.from[1]), ', where the same boss appears.'])) : null,
      a.tips ? h('ul.small.tips', a.tips.lines.map(l => h('li', l))) : null,
      // from the game's own tables (Exvius Offline): every skill it has, but not when it uses which
      a.eo ? h('p.small.dim', 'Its skills from the game data. The data doesn\'t say when it uses which, so each counts the same.') : null,
      a.pattern?.length ? h('details.tatk', h('summary', 'How it fights'), h('ul.small', a.pattern.map(l => h('li', { class: l.startsWith('  ') ? 'ind' : null }, l.trim()))) ) : null,
      a.list?.length ? h('details.tatk', h('summary', `Attacks (${a.list.length})`),
        // one entry per attack (a five-column table broke words on phones): the name with its target, type and element, then the effect
        h('ul.tatk-l', a.list.map(([name, eff, tgt, type, el]) => h('li', h('b', name), [tgt, type, el].filter(Boolean).length ? h('span.tatk-tags', [tgt, type, el].filter(Boolean).join(' · ')) : null, eff ? h('p', eff) : null)))) : null);
  }
  const needLabel = n => (n.k === 'fam' ? fam(n.fam).label + (n.party ? ' for the whole party' : '') + (n.min >= 3 ? ' (Strong)' : '') : n.k === 'el' ? `${elCfg(n.el).label} damage` : n.k === 'race' ? `Killers vs ${n.races.join(', ')}` : n.k === 'dmg' ? 'Strong damage dealers' : n.k === 'bonus' ? 'Event bonus units' : n.k === 'avoid' ? `Avoid ${elCfg(n.el).label}-only hitters` : n.k === 'neutral' ? 'Non-elemental damage' : n.k === 'reflect' ? 'Damage that gets past reflect' : n.k === 'resel' ? `${elCfg(n.el).label} resistance` : n.k === 'clear' ? 'Units from players\' clears' : n.k === 'has' ? `A unit with ${n.what}` : n.k === 'spell' ? 'A unit that casts magic' : n.k === 'turns' ? `Damage to clear within ${n.n} turns` : n.k);
  function bringRows(needs, c, ms) {
    const sorted = [...needs].sort((a, b) => b.w - a.w);
    // with the date limit on, a job no unit out by then has at all is said plainly (it isn't the party's fault)
    const cut = cutoff(), outAll = cut ? narrow(allPool(), true, new Set(), cut) : null;
    const noneYet = n => outAll && n.k === 'fam' && !outAll.some(m => lvOf(m, n) >= 1);
    return h('ul.tbring', sorted.map(n => {
      const r = meet(n, ms, c);
      const state = n.k === 'avoid' ? (r.by.length ? 'gap' : 'note') : !ms.length ? 'open' : r.s >= 0.99 ? 'have' : r.s > 0.3 ? 'part' : 'gap';
      const word = { have: 'Covered', part: 'Partly', gap: n.k === 'avoid' ? 'Check' : 'Missing', note: 'Fine', open: 'Needed' }[state];
      return h('li.tbring-r', { 'data-s': state },
        h('span.tbring-m', { 'aria-hidden': 'true' }),
        h('div', h('p.tbring-t', n.k === 'fam' ? famIcon(fam(n.fam)) : n.k === 'el' || n.k === 'avoid' || n.k === 'resel' ? img(elCfg(n.el).icon, '', { w: 20, h: 20, cls: 'elic' }) : null, h('b', needLabel(n)), h('span.tbring-w', word)),
          n.why ? h('p.tbring-why', n.why) : null,
          ms.length && r.by.length ? h('p.tbring-by', h('span.dim', n.k === 'avoid' ? 'Only hits resisted elements: ' : 'In this party: '), r.by.map(m => m.name).join(', ')) : null,
          noneYet(n) ? h('p.tbring-by.dim', `No unit out by ${fmt.date(cut.date, true)} had it yet.`)
            : ms.length && !r.by.length && n.k !== 'avoid' ? h('p.tbring-by.dim', 'Nobody in this party brings it.') : null));
    }));
  }
  // the types the needs call for: two damage dealers, then the three heaviest support jobs
  function typePlan(needs) {
    const w = Object.fromEntries(TYPES.map(t => [t, 0]));
    for (const n of needs) {
      if (n.k === 'fam') w[fam(n.fam).type] += n.w;
      else if (n.k === 'dmg' || n.k === 'el' || n.k === 'race' || n.k === 'neutral' || n.k === 'reflect' || n.k === 'turns') w.DPS += n.w;
      else if (n.k === 'resel') w.Mitigator += n.w;
    }
    const sup = TYPES.filter(t => t !== 'DPS').sort((a, b) => w[b] - w[a]).slice(0, 3);
    const els = needs.filter(n => n.k === 'el').map(n => elCfg(n.el).label);
    const races = needs.find(n => n.k === 'race')?.races || [];
    const plan = [...sup.map(t => [t, null]), ['DPS', els.length ? els.slice(0, 2).join(' or ') : null], ['DPS', races.length ? `${races[0]} killers help` : null]];
    return h('div',
      h('ol.tplan', plan.map(([t, note], j) => h('li', h('span.tplan-n', String(j + 1)), typePill(t), h('span.small', cfg().types[t]?.say || ''), note ? h('span.small.dim', ` · ${note}`) : null)),
        h('li', h('span.tplan-n', 'F'), typePill('DPS'), h('span.small', 'Friend: the strongest hitter you can borrow'))),
      h('p.fine', 'Many units do two jobs: a tank that mitigates or a healer that buffs frees a slot for more damage.'));
  }
  function recUnits(needs, c) {
    const cut = cutoff(), res = st.noRes ? reserves() : new Set();
    const all = narrow(allPool(), true, new Set(), cut);
    const own = new Set(Object.keys(readBox().units).filter(id => !res.has(id)));
    const groups = [];
    const weighed = t => needs.filter(n => n.k === 'fam' && fam(n.fam).type === t);
    for (const t of TYPES) {
      let rank;
      if (t === 'DPS') rank = m => dmgOf(m, c) + (c.races.length && m.p.own.some(r => c.races.includes(r)) ? 5 : 0);
      else {
        const ns = weighed(t);
        if (!ns.length || ns.reduce((a, n) => a + n.w, 0) < 1) continue;
        rank = m => ns.reduce((a, n) => a + n.w * Math.min(1.5, lvOf(m, n) / (n.min || 2)), 0) * 100 + m.pow * 0.2 + typesOf(fv(m).p, 3).length;
      }
      const top = all.filter(m => rank(m) > 0 && (t === 'DPS' || typesOf(fv(m).p, 3).includes(t))).map(m => [m, rank(m)]).sort((a, b) => b[1] - a[1]);
      if (!top.length) continue;
      const mine = top.filter(([m]) => own.has(m.id)).slice(0, 4);
      groups.push(h('div.trec',
        h('p.trec-h', typePill(t), h('span.small.dim', t === 'DPS' ? ' strongest for this fight' : ` for ${weighed(t).map(n => fam(n.fam).label.toLowerCase()).join(', ')}`)),
        h('div.trec-row', top.slice(0, 8).map(([m]) => recTile(m, own.has(m.id)))),
        mine.length ? h('p.small', h('span.dim', 'Best in your box: '), mine.map(([m]) => `${m.name} ${tierLabel(m.tier)}`.trim()).join(', ')) : h('p.small.dim', 'None of these in your box yet.')));
    }
    return h('div.trecs', groups, h('p.fine', `Ranked from every unit in the game${cut ? ` out by ${fmt.date(cut.date, true)}` : ''}, each at ${cut ? 'the best rarity it had by then' : 'its top form'} (shown under its name). Units in your box are marked${res.size ? '; your reserves are not counted as yours' : ''}.`));
  }
  // the tile shows the rarity the unit is ranked at: its top form, or with the date limit on, its best form out by the event
  function recTile(m, mine, cut = cutoff()) {
    const t = tierLabel(m.tier) || m.u.rarity || '', top = tierLabel(tiersOf(m.id).at(-1));
    const capped = cut && top && t !== top;
    return h('a.trec-u', { href: `#/unit/${m.id}`, title: `${m.name} ${t}${capped ? ` (best form out by ${fmt.date(cut.date, true)}; later ${top})` : ''}` },
      img(m.u.icon, '', { w: 56, h: 38, cls: 'uic' }), h('span.trec-n', m.name), t ? h('span.trec-t', { 'data-tier': m.tier }, t) : null, mine ? h('span.tp-mine', 'In box') : null);
  }
  // the wiki's clear videos: who used which units, with the friend and a link to the video
  function clearTile(x, own, friend) {
    const u = x.ids.map(id => D.ui.byId.get(id)).find(Boolean);
    const mine = x.ids.some(id => own.has(id)), res = st.noRes && x.ids.some(id => reserves().has(id));
    return h(u ? 'a.tcl-u' : 'span.tcl-u', { ...(u ? { href: `#/unit/${u.id}` } : {}), title: x.name + (friend ? ' (friend)' : '') },
      u ? img(u.icon, '', { w: 56, h: 38, cls: 'uic' }) : h('span.ph-ic', { 'aria-hidden': 'true' }), h('span.trec-n', x.name),
      friend ? h('span.tcl-f', 'Friend') : null, mine ? h('span.tp-mine', res ? 'Reserve' : 'In box') : null);
  }
  function clearsList(list) {
    const own = new Set(Object.keys(readBox().units));
    const shown = list.slice(0, 6);
    const row = cl => h('li.tcl',
      h('p.tcl-h', cl.label ? h('b', cl.label, ' · ') : null, h('span', cl.desc || 'Clear'), cl.user ? h('span.dim', ` · ${cl.user}`) : null,
        cl.url ? [' · ', h('a', { href: cl.url, target: '_blank', rel: 'noopener noreferrer' }, 'Video')] : null),
      h('div.tcl-row', cl.units.map(x => clearTile(x, own)), cl.friend ? clearTile(cl.friend, own, true) : null));
    const ul = h('ul.tcls', shown.map(row));
    const more = list.length > shown.length ? h('button.more-btn', { type: 'button', onclick() { ul.append(...list.slice(shown.length).map(row)); more.remove(); } }, `Show ${list.length - shown.length} more`) : null;
    return h('div', ul, more, h('p.fine', 'From the event\'s wiki page. Auto-pick gives a small bonus to units used in these clears (and named in the strategy notes); a unit in your box is marked.'));
  }
  function strategyUnits() {
    const own = new Set(Object.keys(readBox().units));
    const us = [...new Set(EV.strategyUnits || [])].map(id => D.ui.byId.get(id)).filter(Boolean);
    return us.length ? h('div', h('p.small.dim', 'Units the notes name:'), h('div.trec-row', us.slice(0, 24).map(u => h('a.trec-u', { href: `#/unit/${u.id}` }, img(u.icon, '', { w: 56, h: 38, cls: 'uic' }), h('span.trec-n', u.name), own.has(u.id) ? h('span.tp-mine', 'In box') : null)))) : null;
  }
  function bonusList(list) {
    const own = new Set(Object.keys(readBox().units));
    return h('div.trec-row', list.slice(0, 30).map(b => {
      const u = b.ids.map(id => D.ui.byId.get(id)).find(Boolean);
      const mine = b.ids.some(id => own.has(id));
      return h(u ? 'a.trec-u' : 'span.trec-u', u ? { href: `#/unit/${u.id}` } : {}, u ? img(u.icon, '', { w: 56, h: 38, cls: 'uic' }) : h('span.ph-ic', { 'aria-hidden': 'true' }), h('span.trec-n', b.name), h('span.tp-pct', `+${b.pct}%`), mine ? h('span.tp-mine', 'In box') : null);
    }));
  }

  /* ---------- coverage ---------- */
  function pips(l) { return h('span.tpips', { 'data-l': l, title: LEVEL(l) }, h('span.tpips-d', { 'aria-hidden': 'true' }, [1, 2, 3].map(x => h('i', { class: x <= l ? 'on' : null }))), h('span.tpips-w', LEVEL(l))); }
  function famIcon(f) { return f.icon ? img(f.icon, '', { w: 22, h: 22, cls: 'famic' }) : null; }
  function drawCover(needs, c, ms) {
    const need = Object.fromEntries(needs.filter(n => n.k === 'fam').map(n => [n.fam, n]));
    const rowsL = T.families.map(f => {
      const prov = ms.filter(m => (m.p.lv[f.id] || 0) > 0).sort((a, b) => b.p.lv[f.id] - a.p.lv[f.id]);
      const l = prov.length ? prov[0].p.lv[f.id] : 0;
      const n = need[f.id];
      const state = !n ? '' : l >= (n.min || 2) ? 'have' : l > 0 ? 'part' : 'gap';
      return h('li.tcov', { 'data-s': state, 'data-core': f.core ? '1' : null },
        h('span.tcov-f', famIcon(f), h('span.tcov-l', f.label), f.core ? h('span.tcov-core', 'core') : null),
        pips(l),
        h('span.tcov-by', prov.length ? prov.slice(0, 3).map(m => h('span.tcov-u', img(m.u.icon, '', { w: 28, h: 19, cls: 'uic' }), m.name, h('span.dim', ` ${LEVEL(m.p.lv[f.id])}`))) : h('span.dim', '—')),
        n ? h('span.tcov-need', `asks ${LEVEL(n.min || 2)}${n.party ? ', whole party' : ''}`) : null,
        h('details.tcov-why', h('summary', { 'aria-label': `About ${f.label}` }, '?'), h('p.small', f.why)));
    });
    put(covEl, why('The best level anyone in the party reaches for each job, and who brings it. Core jobs are what most fights need; "asks" is what the goal or event wants.'),
      h('ul.tcovs', rowsL));
  }

  /* ---------- damage, elements, killers ---------- */
  function drawDamage(c, ms) {
    const pd = partyDmg(ms, c), hitters = pd.rows;
    // the element the party is built around: its hitters, and the imperil and imbue on it
    const fo = pd.focus;
    const focusLine = fo ? h('p.tdmg-focus', h('b', `${elCfg(fo).label} focus: `), focusWords(pd, c)) : null;
    const elRow = G.cfg.elements.map(e => {
      const deal = ms.filter(m => m.p.els.includes(e.id)), imb = ms.some(m => m.p.imb.includes(e.id)), imp = Math.max(0, ...ms.map(m => m.p.imp[e.id] || 0));
      const st2 = c.weak.has(e.id) ? 'weak' : c.resist.has(e.id) ? 'resist' : '';
      return h('li.tel', { 'data-on': deal.length || imb || imp ? '1' : null, 'data-boss': st2 || null },
        // the icon beside one column of lines, however many there are (extra lines used to fall into the icon's column)
        img(e.icon, '', { w: 26, h: 26 }),
        h('span.tel-t', h('b', e.label),
          h('span.small', deal.length ? `${deal.length} hitter${deal.length > 1 ? 's' : ''}` : h('span.dim', 'no hitter')),
          imb ? h('span.small', 'imbue') : null, imp ? h('span.small', `imperil ${imp}%`) : null,
          st2 ? h('span.tel-boss', st2 === 'weak' ? 'Boss weak' : 'Boss resists') : null));
    });
    const races = [...new Set(ms.flatMap(m => [...Object.keys(m.p.kil), ...m.p.own]))];
    put(dmgEl, 
      why('Damage power is a rough 0–100 guide from each unit\'s strongest skill, its era and its job; gear, espers and chaining decide the real numbers. Each hitter uses its best element against the bosses\' resistances, with the party\'s imperil on it (half, as it costs a turn) and the elements party members imbue, and own killers for its race (×1.1), so a bar can pass 100. Hitters, an imperiler and an imbuer on one element score above a mix of elements.'),
      focusLine,
      hitters.length ? h('ul.tbars', hitters.map(([m, v, el]) => h('li',
        h('span.tbar-n', m.name, m.friend ? h('span.dim', ' (friend)') : '', el ? h('span.dim', ` · ${elCfg(el).label}`) : ''),
        h('span.tbar', { role: 'meter', 'aria-valuemin': 0, 'aria-valuemax': 120, 'aria-valuenow': Math.round(v), 'aria-label': `${m.name} damage power ${Math.round(v)}` }, h('span.tbar-f', { style: { width: `${Math.min(100, v)}%` } })),
        h('span.tbar-v', String(Math.round(v)))))) : h('p.dim', 'No damage dealer in the party yet.'),
      h('h3.sub', 'Elements'),
      h('ul.tels', elRow),
      h('h3.sub', 'Killers'),
      races.length ? h('p', races.map(r => pill(r, c.races.includes(r) ? 'green' : 'steel'))) : h('p.dim', 'No killer effects.'));
  }

  /* ---------- stats ---------- */
  function drawStats(ms) {
    const tot = STATS.map((s, i) => ms.reduce((a, m) => a + (m.p.stats?.[i] || 0), 0));
    const missing = ms.filter(m => !m.p.stats).length;
    put(statEl, 
      why('Base stats at each unit\'s form, added up for the party, against the six highest in the game. Gear, espers and vision cards add a lot on top.'),
      h('ul.tstats', STATS.map((s, i) => h('li', h('span.tst-k', s), h('span.tbar', h('span.tbar-f', { 'data-s': s, style: { width: `${Math.min(100, (tot[i] / Math.max(1, D.best5[i])) * 100)}%` } })), h('span.tst-v', fmt.num(tot[i]))))),
      missing ? h('p.fine', `${missing} unit${missing > 1 ? 's have' : ' has'} no stats in the data.`) : null);
  }

  /* ---------- weak spots ---------- */
  function drawWeak(needs, c, ms) {
    if (!ms.length) { put(weakEl, h('p.dim', 'Add units to see what the party lacks.')); return; }
    const out = [];
    for (const f of T.families.filter(x => x.core && x.type !== 'DPS')) if (!ms.some(m => (m.p.lv[f.id] || 0) >= 2)) out.push(f.gap);
    if (!ms.some(m => m.p.lv.pdps >= 2 || m.p.lv.mdps >= 2)) out.push('No strong damage dealer.');
    for (const n of needs) {
      const r = meet(n, ms, c);
      if (n.k === 'el' && r.s < 0.5) out.push(`Little ${elCfg(n.el).label.toLowerCase()} damage, which this boss is weak to.`);
      if (n.k === 'neutral' && r.s < 0.5) out.push('Little damage gets through: this boss resists most elements, so bring non-elemental hitters and weapons with no element.');
      if (n.k === 'reflect' && r.s < 0.5) out.push('Spells get reflected: bring physical hitters, or spells that ignore reflect.');
      if (n.k === 'resel' && !r.by.length) out.push(`Nothing resists ${elCfg(n.el).label.toLowerCase()}, which many of its attacks are.`);
      if (n.k === 'avoid' && r.by.length) out.push(`${r.by.map(m => m.name).join(', ')} only hit${r.by.length > 1 ? '' : 's'} with elements this boss resists.`);
      if (n.k === 'fam' && n.party && r.s < 0.8 && ms.some(m => (m.p.lv[n.fam] || 0) >= 2)) out.push(`Your ${n.fam === 'ptank' ? 'physical' : 'magic'} cover protects one ally at a time, and most of that damage hits the whole party.`);
      if (n.k === 'fam' && n.ails && !n.ails.every(a => ms.some(m => m.p.ails.includes(a)))) out.push(`Nothing cures or blocks ${n.ails.filter(a => !ms.some(m => m.p.ails.includes(a))).join(', ')}.`);
    }
    const cut = cutoff(), late = ms.filter(m => !outBy(m, cut));
    if (late.length) out.push(`${late.map(m => (unitOut(m, cut) ? `${m.name}'s ${tierLabel(m.tier)} form` : m.name)).join(', ')} came out after this event started (${fmt.date(cut.date, true)}).`);
    for (const x of problems(D.PR, rule(), st.slots, solo() ? null : st.friend)) out.push(x.m ? `${x.m.name} can't join this quest: ${x.t.toLowerCase()}.` : x.need ? `${x.need.map(id => D.ui.byId.get(id)?.name || id).join(' or ')} must be in the party.` : `${x.t}.`);
    const inRes = st.noRes ? st.slots.filter(m => m && m.owned && isRes(m)) : [];
    if (inRes.length) out.push(`${inRes.map(m => m.name).join(', ')} ${inRes.length > 1 ? 'are' : 'is'} in your reserves.`);
    const names = st.slots.filter(Boolean).map(m => m.key);
    if (new Set(names).size < names.length) out.push('The same unit is in two slots: the game allows one of each.');
    put(weakEl, out.length ? h('ul.tweak', [...new Set(out)].map(t => h('li', h('span.tweak-m', { 'aria-hidden': 'true' }, '!'), t))) : h('p', 'No clear weak spot for this party.'));
  }

  /* ---------- why each one is in ---------- */
  function drawWhy(needs, c, ms) {
    if (!ms.length) { put(whyEl, h('p.dim', 'Each unit\'s part in the party shows here.')); return; }
    const full = score(ms, needs, c), mx = Math.max(1, maxOf(needs));
    put(whyEl, h('ol.twhy', ms.map(m => {
      const without = ms.filter(x => x !== m);
      const adds = Math.round(((full - score(without, needs, c)) / mx) * 100);
      const bits = [];
      for (const n of [...needs].sort((a, b) => b.w - a.w)) {
        const r = meet(n, ms, c), r2 = meet(n, without, c);
        if (r.s - r2.s < 0.15) continue;
        if (n.k === 'fam') bits.push(`${fam(n.fam).label} (${LEVEL(m.p.lv[n.fam])})`);
        else if (n.k === 'el') bits.push(`${elCfg(n.el).label} damage`);
        else if (n.k === 'race') bits.push(`killers vs ${n.races.join(', ')}`);
        else if (n.k === 'dmg') bits.push(`damage (power ${Math.round(dmgOf(m, c))})`);
        else if (n.k === 'turns') bits.push(`damage toward the ${n.n}-turn limit`);
        else if (n.k === 'neutral') bits.push('non-elemental damage');
        else if (n.k === 'reflect') bits.push('damage past reflect');
        else if (n.k === 'resel') bits.push(`${elCfg(n.el).label.toLowerCase()} resistance ${m.p.resEl?.[n.el] || 0}%`);
      }
      if (c.bonus.has(m.id)) bits.push(`an event bonus of +${c.bonus.get(m.id)}%`);
      if (c.clear.get(m.id) >= 1) bits.push(`a place in ${Math.floor(c.clear.get(m.id))} of the wiki's clears`);
      return h('li.twhy-r',
        img(m.u.icon, '', { w: 56, h: 38, cls: 'uic' }),
        h('div', h('p.twhy-t', h('b', m.name), h('span.dim', ` ${tierLabel(m.tier)}${m.friend ? ' · friend' : ''}`), h('span.twhy-pts', adds > 0 ? `+${adds}% fit` : 'adds little')),
          h('p.small', bits.length ? `Brings ${bits.slice(0, 4).join(', ')}.` : adds > 0 ? 'Backs up jobs others already cover.' : 'Nothing another member does not already cover: a swap could help.'),
          h('p.tp-types', typesOf(m.p, 3).map(typePill))));
    })));
  }

  /* ---------- the leader skill (feedback 2026-12-08: it wasn't shown at all) ----------
     The unit set as party leader gives its leader skill to the party. Only NV forms have one in FFBE. Its lines say
     which allies it helps ("to all FFVIII allies", "to all Fire or FFBE allies"); each member is checked where the
     data allows: first by the game's own unit categories (units.json "cat|…", from upstream v1.1.0: Clash of Wills,
     The Gathering, CW roles…), else a series by the unit's game, an element by the elements it deals (an estimate). */
  const leaderOf = async m => {
    if (!m || !String(m.tier).startsWith('NV')) return null;
    const d = await load(unitFile(m.id));
    return d?.leader?.effects?.length ? d.leader : null;
  };
  let leadN = 0, leadM = null;
  async function drawLeader() {
    const n = ++leadN;
    const members = st.slots.map((m, i) => (m ? { m, i } : null)).filter(Boolean);
    if (!members.length) { put(leadEl, h('p.dim', 'Add units to the party to choose a leader.')); return; }
    const skills = await Promise.all(members.map(x => leaderOf(x.m)));
    if (n !== leadN) return; // the party changed while loading
    const withSkill = members.filter((x, k) => skills[k]);
    const at = members.find(x => x.i === st.lead) || withSkill[0] || members[0];
    leadM = at.m; // the save export marks this unit as the party leader
    const L = skills[members.indexOf(at)];
    const ELS = G.cfg.elements || []; // (cfg() here is the Team Builder's own settings)
    const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    // does a party member belong to one target group? true / false / null (can't tell)
    const inGroup = (u, g) => {
      // the game's own categories first (units.json kitTags "cat|…"): they are what a leader skill asks for
      D.cats ??= new Map([...(D.ui.cats || [])].map(c => [norm(c), c]));
      const cat = D.cats.get(norm(g)), mine = (u.kit || []).filter(t => t.startsWith('cat|'));
      if (cat && mine.length) return mine.includes(`cat|${cat}`);
      const el = ELS.find(e => e.label === g);
      if (el) return (u.elements || []).includes(el.id);
      const o = norm(u.origin), t = norm(g);
      const series = (D.series ??= new Set(D.ui.list.map(x => norm(x.origin)).filter(Boolean)));
      if (series.has(t) || [...series].some(s => s.length > 6 && (s.endsWith(t) || t.endsWith(s)))) return !!o && (o === t || (o.length > 6 && (o.endsWith(t) || t.endsWith(o))));
      return null;
    };
    const lines = (L?.effects || []).filter(e => !/^\[Requirement: Set as party leader\]$/.test(e));
    // the stat boosts each line gives, and to whom: "Increase ATK and MAG (500%) and DEF and SPR (200%) to all Fire allies"
    const boosts = lines.map(e => {
      const m = e.match(/^Increase (.+?) to all (.+?) allies/);
      if (!m) return null;
      const stats = [...m[1].matchAll(/((?:HP|MP|ATK|DEF|MAG|SPR)(?:(?:, | and | ?, and )(?:HP|MP|ATK|DEF|MAG|SPR))*) \((\d+)%\)/g)]
        .flatMap(([, s, p]) => s.split(/, | and |, and /).map(k => `${k.replace(/^and /, '')} +${p}%`));
      const any = !/ and /.test(m[2].replace(/, and /g, ', ')) || / or /.test(m[2]);
      const groups = m[2].split(/, or |, and |, | or | and /).map(s => s.trim()).filter(Boolean);
      return stats.length ? { text: e, stats, groups, any } : null;
    }).filter(Boolean);
    const who = (u, b) => {
      const r = b.groups.map(g => inGroup(u, g));
      if (b.any) return r.includes(true) ? true : r.includes(null) ? null : false;
      return r.includes(false) ? false : r.includes(null) ? null : true;
    };
    const verdict = v => (v === true ? h('b.tl-yes', 'Gets it') : v === false ? h('span.tl-no', 'No') : h('span.tl-may', { title: 'This group is not in the companion\'s data' }, 'Can\'t tell'));
    const rowsFor = [...members.map(x => x.m), ...(st.friend ? [st.friend] : [])];
    put(leadEl,
      h('p.ab-t', 'The unit you set as party leader gives its leader skill to the party (in FFBE only NV forms have one). Choose the leader:'),
      h('div.tl-pick', { role: 'radiogroup', 'aria-label': 'Party leader' }, members.map((x, k) => h('button.chip', { type: 'button', role: 'radio', 'aria-checked': String(x === at), 'aria-pressed': String(x === at),
        onclick() { st.lead = x.i; save(); drawLeader(); } }, img(x.m.u.icon, '', { w: 28, h: 19 }), x.m.name, skills[k] ? h('span.tl-star', { title: 'Has a leader skill' }, '★') : null))),
      !L ? h('p.dim', `${at.m.name}${String(at.m.tier).startsWith('NV') ? ' has no leader skill.' : ' has no leader skill at this form: only NV forms have one.'}${withSkill.length ? ' Members marked ★ have one.' : ''}`)
        : [h('div.tl-skill', h('p.ab-h', h('span.ab-n', L.name), h('span.pill', { 'data-tone': 'nv' }, 'Leader skill')), h('ul.effects', lines.map(e => h('li', e))),
            L.from === 'wiki' ? h('p.fine', 'Wording from the unit\'s wiki page: the game data has no English text for it.') : null),
          boosts.length ? h('div.tbl-wrap', h('table.tbl.tl-tbl', h('caption.sr', 'Who gets the leader skill'),
            h('thead', h('tr', h('th', { scope: 'col' }, 'Member'), ...boosts.map((b, k) => h('th', { scope: 'col', title: b.text }, boosts.length > 1 ? `Bonus ${k + 1}: ${b.stats.join(', ')}` : b.stats.join(', '))))),
            h('tbody', rowsFor.map(m => h('tr', h('th', { scope: 'row' }, m.name, m.friend ? h('span.dim', ' (friend)') : null), ...boosts.map(b => h('td', verdict(who(m.u, b))))))))) : h('p.dim.small', 'This leader skill doesn\'t raise stats, so there is no table.'),
          boosts.length ? h('p.fine', 'Checked from the data: the game\'s own unit categories (Clash of Wills, The Gathering, CW roles…), else a game series by the unit\'s game and an element by the elements it deals (an estimate); "Can\'t tell" for a unit the data gives no categories. Auto-pick and the fit score don\'t count leader skills yet.') : null]);
  }

  /* ---------- equipment and materia: a suggested set for each member (picking units never looks at gear) ---------- */
  let gearRun = 0;
  // the last turn-limit check with gear ({ n, turns, chained, per, more }), for the mission list
  let lastTurn = null;
  // a ticked turn-limit mission against these gear cards: the turns per wave, chained too, and how much more damage it needs;
  // also sets TURN_K (gear's share of the damage) for auto-pick from the same party with and without gear
  function turnCheck(cards, c) {
    const need = needsNow().find(n => n.k === 'turns');
    if (!need?.waves?.length) return null;
    const ins = cards.map(x => x.dmgIn).filter(Boolean);
    if (!ins.length) return null;
    const pd = partyDmg(party(), c);
    const elOf = m => { const r = pd.rows.find(x => x[0] === m); const el = r?.[2] || null; return [el, el && pd.imp[el] ? pd.imp[el][0] : 0]; };
    const t = turnsFor(ins, need.waves, () => elOf);
    // TURN_K: the factor that makes the quick count (no gear) give the turns this one gives with gear
    const qs = ins.map(x => x.m), q1 = quickTurns(qs, need.waves, 1);
    if (Number.isFinite(t.turns) && Number.isFinite(q1) && t.turns > 0) { let lo = 1, hi = 64; for (let i = 0; i < 20; i++) { const mid = Math.sqrt(lo * hi); if (quickTurns(qs, need.waves, mid) > t.turns) lo = mid; else hi = mid; } TURN_K = hi; }
    return { n: need.n, t: need.t, turns: t.turns, chained: t.chained, per: t.per, more: moreFor(t, need.n), waves: need.waves.length };
  }
  const gearCache = new Map();
  // the clipboard, with the old way for WebViews and pages that refuse it
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch {}
    const ta = h('textarea', { readonly: '', style: { position: 'fixed', top: '-1000px', opacity: '0' } });
    ta.value = text; document.body.append(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch {}
    ta.remove(); return ok;
  }
  // the damage estimate against one boss of the fight (teamgear.js damageEstimate): per turn, turns to kill, and why
  // the estimate against the boss chosen (the one with the most HP at first), or null with no boss
  function estOf(cards, c) {
    const bosses = EV ? bossesNow() : [];
    if (!bosses.length) return null;
    if (st.eb == null || !bosses[st.eb]) st.eb = bosses.reduce((bi, b, i) => ((+b.hp || 0) > (+bosses[bi].hp || 0) ? i : bi), 0);
    const boss = bosses[st.eb], pd = partyDmg(party(), c);
    const elOf = m => { const r = pd.rows.find(x => x[0] === m); const el = r?.[2] || null; return [el, el && pd.imp[el] ? pd.imp[el][0] : 0]; };
    return { E: damageEstimate(cards.map(x => x.dmgIn).filter(Boolean), boss, elOf), boss, bosses };
  }
  function drawEstimate(cards, c) {
    const got = estOf(cards, c);
    if (!got) { put(estEl); return; }
    const { E, boss, bosses } = got;
    const n = v => fmt.compact(Math.round(v));
    const pick = bosses.length > 1 ? h('div.fg-chips', { role: 'group', 'aria-label': 'Boss' }, bosses.map((b, i) => h('button.chip', { type: 'button', 'aria-pressed': String(i === st.eb), onclick() { st.eb = i; drawEstimate(cards, c); } }, b.name))) : null;
    const who = x => (x ? ` (${x.who}'s ${x.sk})` : '');
    // the break that lands, less what the boss resists; a boss immune to it says so, and whose skill does nothing here
    const brk = (v, now, k, p, want, res) => {
      if (want && res >= 100) return `${k} ${fmt.num(v)} (immune to ${k} break${E.src[k] ? `: ${E.src[k].who}'s ${E.src[k].sk} does nothing here` : ''})`;
      const q = Math.round(p);
      return `${k} ${fmt.num(v)}${q ? ` → ${fmt.num(Math.round(now))} after a${/^(8|11|18)/.test(String(q)) ? 'n' : ''} ${q}% break${who(E.src[k])}${res ? ` (${want}%, less its ${res}% break resistance)` : ''}` : ''}`;
    };
    const buffSay = () => {
      const a = E.src.ATK, m = E.src.MAG;
      if (E.buffA && E.buffM && a && m && a.who === m.who && a.sk === m.sk && E.buffA === E.buffM) return ` · party buff ATK and MAG +${E.buffA}%${who(a)}, on base stats`;
      return ` · party buff ${[E.buffA ? `ATK +${E.buffA}%${who(a)}` : '', E.buffM ? `MAG +${E.buffM}%${who(m)}` : ''].filter(Boolean).join(', ')}, on base stats`;
    };
    const anyChain = E.rows.some(r => r.chain);
    // a ticked turn-limit mission: on track, or how much more damage a turn it needs
    function turnLine() {
      const T = turnCheck(cards, c);
      if (!T) return null;
      const was = lastTurn?.turns;
      lastTurn = T;
      // the mission list shows it too: only the event block is drawn again (the whole page would start the gear over)
      if (was !== T.turns) queueMicrotask(() => { const nd = needsNow(), cc = ctxNow(nd); drawEvent(nd, cc, (cc.noMag ? party().map(nmView) : party()).map(fv)); });
      const fin = Number.isFinite(T.turns);
      return h('p.test-turn', { 'data-ok': T.turns <= T.n ? '1' : null }, h('b', `Mission "${T.t}": `),
        !fin ? 'no damage the builder can read, so it can\'t tell.' : [`about ${T.turns} turn${T.turns === 1 ? '' : 's'}`,
          T.waves > 1 ? ` (${T.per.map(w => `${w.label}: ${w.total > 0 ? Math.ceil(w.hp / w.total) : '–'}`).join(', ')})` : '',
          Number.isFinite(T.chained) && T.chained < T.turns ? `, about ${T.chained} chained` : '', '. ',
          T.turns <= T.n ? h('b', 'On track.') : [h('b', 'Short: '), `the party needs about ${T.more >= 10 ? Math.round(T.more) : T.more.toFixed(1)}× its damage a turn${Number.isFinite(T.chained) && T.chained <= T.n ? ' (or a steady chain)' : ''}.`],
          T.more >= 4 ? h('span.dim', ' The estimate leaves out Limit Bursts, espers, skills that boost damage as they stack, and chains past ×2.5, which late fights are built around, so a gap this big says more about what it can\'t count than about the party. Auto-pick and the gear still lean on damage to close it.') : null]);
    }
    // the enhancements left out for this party, and why (by the event's date, or what the save's copy has)
    function enhNote() {
      const ms = [...st.slots, st.friend].filter(m => m?.enh?.left?.length);
      if (!ms.length) return null;
      const cut = D.enhCut, say = { 'came later': `out after ${fmt.date(cut?.date || '', true)}`, 'no Global date': 'no Global date' };
      const n = ms.reduce((a, m) => a + m.enh.left.length, 0);
      return h('p.small.dim', `${n} enhancement${n === 1 ? '' : 's'} not counted: `, ms.map((m, i) => {
        const by = new Map();
        for (const x of m.enh.left) { const k = say[x.why] || x.why; if (!by.has(k)) by.set(k, []); by.get(k).push(x.k); }
        return [i ? '; ' : '', h('b', m.name), ' ', [...by].map(([k, l]) => `(${k}) ${l.join(', ')}`).join(' ')];
      }), '. ', ms.some(m => m.enh.left.some(x => x.why === 'no Global date')) ? `"No Global date": the wiki's lists of Global enhancements (to ${fmt.date(D.enhThrough, true)}) don't have it, so it came later or only in Japan. ` : '',
        cut ? 'Turn off "Only gear and enhancements out by the event" under Equipment to count them all.' : '');
    }
    put(estEl, h('h3.sub', 'Damage estimate'), pick,
      E.rows.length ? [
        h('p.test-sum', h('b', `About ${n(E.total)} a turn`), E.hp ? [` against ${boss.name}'s ${n(E.hp)} HP: `, h('b', `${E.turns} turn${E.turns === 1 ? '' : 's'}`), ' to win'] : ` against ${boss.name}`,
          anyChain ? [' · chained: about ', h('b', `${n(E.chained)} a turn`), E.hp ? `, ${E.turnsChained} turn${E.turnsChained === 1 ? '' : 's'}` : ''] : '', '.'),
        turnLine(),
        E.hp && E.total > E.hp * 20 ? h('p.small.dim', `That is over ${fmt.num(Math.floor(E.total / E.hp))} times its HP: this fight came before skills grew this strong, so any of these units wins it in one turn. (The game also caps a single hit at about 2.1 billion, so the very large figures would not show in full.)`) : null,
        h('p.small.dim', `${boss.name}: `, brk(E.def, E.defNow, 'DEF', E.brkD, E.wantD, E.resD), ' · ', brk(E.spr, E.sprNow, 'SPR', E.brkS, E.wantS, E.resS),
          E.exact ? ' (its own stats, from Exvius Offline\'s tables)' : ' (no stats for this boss: typical values for its HP, so treat the numbers as rough)',
          E.buffA || E.buffM ? buffSay() : ''),
        enhNote(),
        h('div.tbl-wrap', h('table.tbl.test-tbl', h('caption.sr', 'Damage per turn by unit'),
          h('thead', h('tr', ['Unit', 'Attack', 'A turn', 'How'].map(t => h('th', { scope: 'col' }, t)))),
          h('tbody', E.rows.map(r => h('tr', h('th', { scope: 'row' }, r.m.name),
            h('td', `${r.kind === 'P' ? 'Physical' : 'Magic'}${r.el ? ` · ${elCfg(r.el).label}` : ''}`),
            h('td.num', n(r.per), r.chain ? h('span.dim.small', ` (×${CHAIN} chained)`) : null),
            h('td.small', `${r.kind === 'P' ? 'ATK' : 'MAG'} ${fmt.num(Math.round(r.stat))}² ÷ ${r.kind === 'P' ? 'DEF' : 'SPR'} ${fmt.num(Math.round(r.def))} × ${r.mod}x${r.cast > 1 ? ` (${r.cast} casts)` : ''}`
              + `${r.kill ? ` × killers +${Math.round(r.kill)}%` : ''}${r.el ? ` × ${elCfg(r.el).label.toLowerCase()} ${r.elF.toFixed(2)}${r.imp ? ` (imperil ${r.imp}%)` : ''}` : ''} × level ${r.lvl.toFixed(2)}${r.wv !== 1 ? ` × weapon ${r.wv.toFixed(2)} (${r.wpn})` : ''}`)))))),
        h('p.fine', 'The game\'s damage formula as players documented it: ATK² ÷ DEF (MAG² ÷ SPR for magic), times the best attack a turn from the unit\'s skills (with its casts), its killers and the suggested gear\'s, the element against the boss\'s resistance with the party\'s imperil, the level factor, the right-hand weapon\'s average variance (115% one-handed, 150-160% two-handed) and the average random spread. Breaks follow the boss\'s break resistances from its wiki page. ',
          `A chain with a partner of the same chain family multiplies it again (the game caps it at ×4; ×${CHAIN} is a steady average). It leaves out Limit Bursts, turns spent on buffs, breaks and imperils, espers, and skills that grow over turns, so treat it as a guide.`),
      ] : h('p.dim', 'Nobody in the party has a damage skill the builder can read.'));
  }
  async function drawGear(c) {
    const run = ++gearRun, ms = party();
    const r = evRow();
    const cut = EV && st.gearDate && r?.start ? { date: String(r.start).slice(0, 10), jp: r.server === 'JP' } : null;
    const toggle = EV ? h('label.tswitch', h('input', { type: 'checkbox', role: 'switch', checked: st.gearDate || null, onchange(e) { st.gearDate = e.target.checked; draw(); } }),
      h('span', r?.start ? `Only gear and enhancements out by the event (${fmt.date(r.start, true)}, ${r.server === 'JP' ? 'Japan: Global dates less a year' : 'Global'})` : 'Only gear and enhancements out by the event')) : null;
    const intro = why(EV ? 'A suggested set of equipment and materia for each member against this fight: weapons of the elements the bosses are weak to (never ones they resist), killers for their races, resistance to the elements and ailments they use, and the stats each unit\'s job needs. Picking units ignores gear.'
      : 'A suggested set of equipment and materia for each member, for the stats its job needs. Pick an event to aim it at a fight (elements, killers, resistances).');
    if (!ms.length) { put(gearEl, intro, toggle, h('p.dim', 'Add units to the party to see gear for them.')); put(estEl); return; }
    if (EV) put(estEl, h('h3.sub', 'Damage estimate'), h('p.dim', 'Working out gear first…')); else put(estEl);
    put(gearEl, intro, toggle, h('p.dim', 'Working out gear…'));
    const [items, P] = await Promise.all([gearData(), passivesData()]);
    if (run !== gearRun) return;
    if (!items) { put(gearEl, intro, h('p.dim', 'The gear data has not been built yet (tools/ffbe-team.mjs gear).')); return; }
    await new Promise(res => setTimeout(res, 0)); // let the rest of the page paint first
    if (run !== gearRun) return;
    const fight = fightOf(EV ? bossesNow() : [], c);
    // one unit at a time, so the page stays responsive; a unit's set is kept until the fight, its form or the date limit changes
    const sig = `${EV?.key || st.goal}~${st.d}~${cut?.date || ''}`;
    const cards = [];
    for (const m of ms) {
      const k = `${m.id}~${m.tier}~${m.friend ? 'f' : ''}~${sig}`;
      if (!gearCache.has(k)) {
        if (gearCache.size > 60) gearCache.clear();
        gearCache.set(k, gearCards([m], fight, items, cut, P)[0]);
        put(gearEl, intro, toggle, cards, gearCache.get(k), h('p.dim', 'Working out gear…'));
        await new Promise(res => setTimeout(res, 0));
        if (run !== gearRun) return;
      }
      cards.push(gearCache.get(k));
    }
    const title = EV ? `${EV.title}${EV.groups.length > 1 ? ` (${EV.groups[st.d ?? EV.groups.length - 1]?.label})` : ''}` : goalOf() ? `${goalOf().label} team` : '';
    const copyBtn = cards.some(x => x.gearSet && !x.gearSet.friend) ? h('button.btn.sm.tg-copy', { type: 'button', onclick: async () => {
      const ok = await copyText(gearList(cards, title));
      toast(ok ? 'Gear list copied: equipment and materia with how many of each' : 'Could not copy: your browser blocked it');
    } }, 'Copy gear list') : null;
    // Exvius Offline side with a save imported: write this party and its gear into the save (teamsave.js)
    const exportBtn = readAccount() && cards.some(x => x.gearSet && !x.gearSet.friend) ? h('button.btn.sm.tg-copy', { type: 'button', onclick: () =>
      openExport({ party: ms, leadId: (leadM && ms.includes(leadM) ? leadM : ms.find(x => !x.friend))?.id, items, fight, P, cards }) }, 'Export to save…') : null;
    const fine = h('p.fine', 'From every Global item and materia', cut ? ` out by ${fmt.date(cut.date, true)}` : '', ' (dates marked ~ are estimated from the items around them). It does not know which items you own, ',
      'and it leaves out espers, gear enhancements and conditions other than the weapon held. The unit\'s own passives are counted first. Exclusive gear (a unit\'s own TMR or STMR) is only suggested for that unit. ',
      'Each unit is geared on its own first; then the party is counted (who covers, heals and resists what, and who deals the damage) and the sets are adjusted for what the party lacks.');
    drawEstimate(cards, c);
    put(gearEl, intro, toggle, h('div.tg-acts', copyBtn, exportBtn), cards, h('p.dim.small', 'Adjusting the gear for the whole party…'), fine);
    // the second pass: the party plan (teamgear.js partyPlan) from these sets and the estimate; units it changes are geared
    // again (one at a time, the page stays responsive), the rest keep their set and gain the job chips
    await new Promise(res => setTimeout(res, 0));
    if (run !== gearRun) return;
    const tc = turnCheck(cards, c);
    const { plan, notes } = partyPlan(cards, fight, estOf(cards, c)?.E || null, st.gearRole, tc ? { n: tc.n, turns: tc.turns } : null);
    const cards2 = [];
    for (let i = 0; i < ms.length; i++) {
      const m = ms[i], pl = plan[m.key];
      if (!pl) { cards2.push(cards[i]); continue; }
      pl.pickRole = role => { st.gearRole[m.key] = role; drawGear(c); };
      const k = `${m.id}~${m.tier}~${sig}~${JSON.stringify([pl.role, pl.boost])}`;
      if (!planChanges(pl)) pl.reuse = cards[i].r;
      if (pl.reuse) { cards2.push(gearCards([m], fight, items, cut, P, plan)[0]); continue; }
      if (!gearCache.has(k)) {
        gearCache.set(k, gearCards([m], fight, items, cut, P, plan)[0]);
        await new Promise(res => setTimeout(res, 0));
        if (run !== gearRun) return;
      }
      const card = gearCache.get(k);
      // a cached card was drawn with an older plan object: keep its set, draw it again with this one (the chips' callbacks)
      pl.reuse = card.r; cards2.push(gearCards([m], fight, items, cut, P, plan)[0]);
    }
    if (run !== gearRun) return;
    cards.splice(0, cards.length, ...cards2); // the copy and export buttons read the cards
    drawEstimate(cards2, c);
    put(gearEl, intro, toggle, partyNote(cards2, plan, notes, fight), h('div.tg-acts', copyBtn, exportBtn), cards2, fine);
  }
  // how the party works together: each member's job, what it brings for this fight, its share of the damage, and what the
  // gear does for the party's gaps
  function partyNote(cards, plan, notes, fight) {
    const E = estOf(cards, ctxNow(needsNow()))?.E, lines = [];
    const FAMS = ['ptank', 'mtank', 'heal', 'mitig', 'breaks', 'buffs', 'imperil', 'dispel', 'status', 'raise', 'elres', 'guard'];
    for (const x of cards.map(cd => cd.party).filter(Boolean)) {
      const m = x.m, pl = plan[m.key], row = E?.rows.find(r => r.m === m);
      const brings = FAMS.filter(f => (m.p.lv[f] || 0) >= 2).map(f => lower(fam(f).label));
      const share = row && E.total ? Math.round(100 * row.per / E.total) : null;
      lines.push(h('li', h('b', m.name), m.friend ? h('span.dim', ' (friend)') : null, ` · ${ROLE_WORDS[x.role]}`,
        pl && pl.role !== pl.base ? h('span.dim', ` (geared for this instead of ${ROLE_WORDS[pl.base].toLowerCase()}${pl.because ? `: ${pl.because}` : st.gearRole[m.key] ? ': your choice' : ''})`) : null,
        brings.length ? `: ${brings.slice(0, 4).join(', ')}` : '', share != null ? ` · ${share}% of the damage` : ''));
    }
    // the gaps the gear fills, and who now covers them
    const gaps = new Map();
    for (const [k, pl] of Object.entries(plan)) for (const w of pl.why) { if (!gaps.has(w)) gaps.set(w, []); gaps.get(w).push(cards.find(cd => cd.party?.m.key === k)?.party.m.name); }
    return h('div.tg-party', h('h3.sub', 'How the party works'), h('ul.tg-plist', lines),
      gaps.size ? h('p.small', h('span.dim', 'The gear makes up for: '), [...gaps].map(([w, who], i) => [i ? ' · ' : '', `${w}: ${who.filter(Boolean).join(', ')}`])) : null,
      notes.length ? h('p.small.dim', notes.join(' ')) : null);
  }

  /* ---------- assemble ---------- */
  await loadEvent();
  if (EV) await evIndex();
  draw();
  const methods = T.method.map(t => h('li', t));
  return h('div.page.teampage',
    h('h1.page-title', 'Team Builder'),
    why('Five units plus a friend\'s. Add units yourself, or press Auto-pick to fill the party from your box. Pick an event to build for its bosses. Every level is read from the units\' own skills, so treat it as a guide.'),
    jumpBar([['t-party', 'Party'], ['t-lead', 'Leader'], ['t-event', 'Event'], ['t-cover', 'Coverage'], ['t-dmg', 'Damage'], ['t-stats', 'Stats'], ['t-weak', 'Weak spots'], ['t-why', 'Why each one'], ['t-gear', 'Gear'], ['t-how', 'How it works']]),
    section('t-party', 'Your party', 'gold', status, motionEl, floorEl, ctlEl),
    section('t-lead', 'Leader skill', 'gold', leadEl),
    section('t-event', 'Build for an event', 'red', evEl),
    section('t-cover', 'What the party covers', 'cyan', covEl),
    section('t-dmg', 'Damage and elements', 'nv', dmgEl, estEl),
    section('t-stats', 'Party stats', 'steel', statEl),
    section('t-weak', 'Weak spots', 'red', weakEl),
    section('t-why', 'Why each one is in', 'green', whyEl),
    section('t-gear', 'Equipment and abilities', 'cyan', gearEl),
    section('t-how', 'How it works', 'steel', h('ul.thow', methods),
      h('p.fine', 'Idea from BF Revive\'s Team builder (bfrevive.net), adapted to FFBE: words instead of scores for each job, what to bring for a boss, and the reason each unit is in.')));
}
