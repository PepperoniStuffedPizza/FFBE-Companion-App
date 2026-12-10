// team.js: the Team Builder (#/team). Five slots plus a friend's unit, what the party covers (roles in words,
// damage, elements, killers, stats, weak spots), an event's bosses and what to bring against them, recommended
// types and units, and an auto-pick from My Box.
// Data: data/team-units.json, data/team/<id>.json, data/team-events.json, data/team-events/<key>.json
// (tools/<game>-team.mjs). Words, roles and goals come from game.json "team"; nothing here reads skill text.
// The address carries the whole team (u=, fr=, ev=, d=, goal=, pool=), so a link reopens it.
// Two filters narrow who can be picked: units marked as reserves in My Box (nr=0 lets them back in), and, when
// building for an event, units that were not out yet on its start date on its server (od=0 turns that off).
import { G, load, rows, h, img, fmt, store, toast, search, cmp, STATS } from './core.js';
import { section, why, pill, jumpBar } from './views.js';
import { readBox, bestForm, setReserve } from './box.js';
import { unitIndex, standStage } from './units.js';
import { eventArt, artFor, bannerImg } from './events.js';
import { readAccount } from './save.js';
import { scoped } from './offline.js';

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
  return (dataP ??= Promise.all([load('data/team-units.json'), unitIndex()]).then(([tu, ui]) => {
    if (!tu) return null;
    const FAM = tu.families;
    const kv = s => Object.fromEntries((s || '').split(',').filter(Boolean).map(x => { const [k, v] = x.split(':'); return [k, +v]; }));
    const list = s => (s || '').split(',').filter(Boolean);
    const decode = r => {
      const [tiers, levels, powP, powM, els, imp, imb, kil, own, ails, stats, elsP, elsM, resEl] = r;
      const lv = {};
      FAM.forEach((f, i) => (lv[f] = +levels[i] || 0));
      return { tiers: tiers.split(' '), lv, powP, powM, els: list(els), imp: kv(imp), imb: list(imb), kil: kv(kil), own: list(own), ails: list(ails), stats: stats || null, elsP: list(elsP), elsM: list(elsM), resEl: kv(resEl) };
    };
    const cache = new Map();
    const profiles = id => {
      if (!cache.has(id)) cache.set(id, tu.rows[id] ? tu.rows[id].map(decode) : null);
      return cache.get(id);
    };
    // the best five of each stat in the game, for the stat bars
    const best5 = STATS.map((s, i) => Object.keys(tu.rows).map(id => { const p = profiles(id); return p[p.length - 1].stats?.[i] || 0; }).sort((a, b) => b - a).slice(0, 6).reduce((a, b) => a + b, 0));
    return { tu, ui, profiles, best5, shift: new Set(tu.shift || []), est: tu.est || {} };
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
const tierLabel = t => (!t || t === 'all' ? '' : t.startsWith('NV') ? (t === 'NV0' ? 'NV' : `NV EX${t[2]}`) : `${t}★`);
function member(D, id, tier, o = {}) {
  const u = D.ui.byId.get(id), profs = D.profiles(id);
  if (!u || !profs) return null;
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
// ctx: { weak: Set, resist: Set, races: [], bonus: Map(id -> pct), clear: Map(id -> how many clears used it) }
function ctxOf(needs, ev) {
  const weak = new Set(needs.filter(n => n.k === 'el').map(n => n.el));
  const resist = new Set(needs.filter(n => n.k === 'avoid').map(n => n.el));
  const races = needs.filter(n => n.k === 'race').flatMap(n => n.races);
  const bonus = new Map();
  for (const b of ev?.bonus || []) for (const id of b.ids) bonus.set(id, Math.max(bonus.get(id) || 0, b.pct));
  // units in the wiki's clear videos (party or friend), and half a clear for each unit the strategy notes name
  const clear = new Map();
  for (const cl of ev?.clears || []) for (const x of [...cl.units, ...(cl.friend ? [cl.friend] : [])]) for (const id of x.ids) clear.set(id, (clear.get(id) || 0) + 1);
  for (const id of ev?.strategyUnits || []) clear.set(id, (clear.get(id) || 0) + 0.5);
  return { weak, resist, races, bonus, clear };
}
function dmgOf(m, c) {
  const f = els => (!els.length ? 1 : els.some(e => c.weak.has(e)) ? 1.2 : c.resist.size && els.every(e => c.resist.has(e)) ? 0.6 : 1);
  const k = m.p.own.some(r => c.races.includes(r)) ? 1.1 : 1;
  return Math.max(m.p.powP * f(m.p.elsP), m.p.powM * f(m.p.elsM)) * k;
}
// one need against the party: s in 0..1, and who answers it
function meet(n, ms, c) {
  if (n.k === 'fam') {
    const prov = ms.filter(m => (m.p.lv[n.fam] || 0) > 0).sort((a, b) => b.p.lv[n.fam] - a.p.lv[n.fam]);
    const top = prov.length ? prov[0].p.lv[n.fam] : 0, min = n.min || 2;
    let s = top >= min ? 0.85 + 0.15 * (min >= 3 ? 1 : (top - min) / (3 - min)) : 0.85 * (top / min);
    if (n.ails && top) {
      const have = new Set(ms.flatMap(m => m.p.ails));
      if (!n.ails.every(a => have.has(a))) s *= 0.6;
    }
    return { s, by: prov, level: top, extra: top >= min && prov.length > 1 && prov[1].p.lv[n.fam] >= min - 1 ? 0.05 : 0 };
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
    const d = ms.map(m => [m, dmgOf(m, c)]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
    // the top three hitters (the friend is usually one): 100 power each would be full marks
    const v = ((d[0]?.[1] || 0) + 0.75 * (d[1]?.[1] || 0) + 0.5 * (d[2]?.[1] || 0)) / (2.25 * 100);
    return { s: Math.min(1, v), by: d.slice(0, 3).map(([m]) => m) };
  }
  if (n.k === 'avoid') {
    const by = ms.filter(m => m.pow >= 40 && m.p.els.length && m.p.els.every(e => e === n.el || c.resist.has(e)));
    return { s: by.length ? -Math.min(1, by.length * 0.5) : 0, by };
  }
  return { s: 0, by: [] };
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
function autoPick(slots, friend, pool, all, needs, c, fillFriend) {
  const team = slots.map(s => (s && s.pin ? s : null));
  let fr = friend && friend.pin ? friend : null;
  const party = () => [...team.filter(Boolean), ...(fr ? [fr] : [])];
  const used = (i) => new Set(team.filter((m, j) => m && j !== i).map(m => m.key));
  const free = team.map((m, i) => (m ? null : i)).filter(i => i !== null);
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
    // the party leader (a slot, 0-4), whose leader skill the party gets; null = the first member with a leader skill
    lead: /^[0-9]$/.test(pick('ld') || '') ? +pick('ld') : null,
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
    const o = { u: st.slots.map(enc).join(','), fr: enc(st.friend), ev: st.ev || '', d: st.d ?? '', goal: st.goal, pool: st.pool, ff: st.fillFriend ? '' : '0', nr: st.noRes ? '' : '0', od: st.byDate ? '' : '0', ld: st.lead ?? '' };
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
  const allPool = () => (allPoolC ??= Object.keys(D.tu.rows).filter(id => !D.ui.shiftOf?.[id]).map(id => member(D, id)).filter(Boolean));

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
  // a friend's unit is never one of your reserves; units come back at the best form out by the cutoff
  const narrow = (pool, friend = false, res = reserves(), cut = cutoff()) => pool.filter(m => friend || !st.noRes || !res.has(m.id)).map(m => dated(m, cut)).filter(Boolean);
  const leftOutWhy = () => [st.noRes && reserves().size ? 'your reserves' : null, cutoff() ? `units not out by ${fmt.date(cutoff().date, true)}` : null].filter(Boolean);

  const goalOf = () => T.goals.find(g => g.id === st.goal) || null;
  const noGoal = () => !EV && !goalOf();
  const needsNow = () => (EV ? EV.groups[st.d ?? EV.groups.length - 1]?.needs || [] : goalOf()?.needs || []);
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

  async function loadEvent() {
    EV = st.ev ? await load(`data/team-events/${st.ev}.json`) : null;
    if (st.ev && !EV) { st.ev = null; toast('That event has no boss data.'); }
    if (EV && (st.d == null || !EV.groups[st.d])) st.d = Math.max(0, EV.groups.length - 1);
    if (EV) await evIndex(); // its start date and server, for the date filter
  }

  function draw() {
    save();
    const needs = needsNow(), c = ctxOf(needs, EV), ms = party();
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
    const types = typesOf(m.p);
    // the unit on its form's stand, as on the Account party: its idle animation, or (the Idle | Attack switch above the
    // party) its basic attack played once, then its battle-ready stance. The icon shows until the unit's
    // file has loaded.
    const stage = h('span.tslot-stage', img(m.u.icon, '', { w: 56, h: 38, cls: 'uic' }));
    load(`data/units/${m.id}.json`).then(u => {
      if (!u) return;
      const want = !m.tier || m.tier === 'all' ? null : String(m.tier).startsWith('NV') ? 'NV' : `${m.tier}★`;
      const f = (u.forms || []).find(x => x.label === want) || (u.forms || []).at(-1);
      stage.replaceChildren(standStage(u, f, f?.label || want || u.rarity, { sw: 100, attack: store.get('team.motion', 'idle') === 'attack' }));
    });
    const tier = D.shift.has(m.id) ? 'shift' : String(m.tier || '').startsWith('NV') ? 'nv' : 'star';
    return h('button.tslot', { type: 'button', 'data-type': types[0] || '', 'data-tier': tier, 'aria-label': `${isF ? 'Friend' : `Slot ${i + 1}`}: ${m.name} ${tierLabel(m.tier)}. Change or remove.`, onclick: () => openSlot(i) },
      h('span.tslot-n', label), m.pin ? h('span.tslot-pin', { title: 'Kept by auto-pick' }, 'Kept') : null,
      stage,
      h('span.tslot-name', m.name),
      h('span.tslot-form', tierLabel(m.tier), !isF && !m.owned ? h('span.notmine', ' · not in box') : null,
        !isF && m.owned && isRes(m) ? h('span.notmine', ' · reserve') : null, !outBy(m) ? h('span.notmine', ' · not out yet') : null),
      h('span.tslot-types', types.map(typePill)));
  }
  function drawFloor() {
    floorEl.classList.toggle('nobase', !store.get('unit.base', true)); // the same Base setting as the unit page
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
        h('button.btn.gold', { type: 'button', onclick: runAuto, disabled: noGoal() || null, title: noGoal() ? 'Pick a goal or an event first' : null }, 'Auto-pick'),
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
        reserves().size ? null : h('p.small.dim', 'Mark reserves in My Box (tap a unit) or here (tap a slot).')),
      saveParties.length ? h('div.fgroup', { role: 'group', 'aria-label': 'Your parties in the game' }, h('span.fg-l', 'Your parties in the game'),
        h('div.fg-chips', acct.parties.map((p, i) => (p.members.some(m => m?.uid) ? h('button.chip', { type: 'button', 'aria-pressed': String(isSaveParty(i)), title: p.active ? 'The party in use when the save was made' : null, onclick() {
          const keep = st.slots.slice();
          loadSaveParty(i); draw();
          undoToast(`${p.name} loaded`, () => { st.slots = keep; draw(); });
        } }, p.name, p.active ? ' ★' : '') : null)))) : null,
      h('p.fine', 'Auto-pick keeps any unit you marked ', h('b', 'Keep'), ' (tap a slot) and fills the rest. ', st.pool === 'all' ? 'Every unit: a plan for units you do not own yet.' : 'Your box: each unit at its best copy.'));
  }
  function runAuto() {
    if (noGoal()) { toast('Pick a goal or an event first: auto-pick needs something to build for.'); return; }
    const full = st.pool === 'all' ? allPool() : boxPool();
    if (!full.length) { toast('Your box is empty: add units in My Box, or auto-pick from Every unit.'); return; }
    const res = reserves(), cut = cutoff();
    const pool = narrow(full, false, res, cut);
    if (!pool.length) { toast(`Every unit to pick from is left out (${leftOutWhy().join(' and ')}). Turn a Leave out switch off.`); return; }
    const needs = needsNow(), c = ctxOf(needs, EV);
    const before = { slots: st.slots.slice(), friend: st.friend };
    const r = autoPick(st.slots, st.friend, pool, narrow(allPool(), true, res, cut), needs, c, st.fillFriend);
    st.slots = r.team.map(m => (m ? { ...m, owned: !!readBox().units[m.id] } : null));
    st.friend = r.friend;
    draw();
    undoToast(`Picked ${st.slots.filter(Boolean).length} unit${st.slots.filter(Boolean).length === 1 ? "" : "s"}${st.friend && !before.friend ? ' and a friend' : ''}`, () => { st.slots = before.slots; st.friend = before.friend; draw(); });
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
      h('div.bd-foot.tsheet-foot',
        h('div.tsheet-acts',
          h('button.btn.sm', { type: 'button', onclick() { dlg.close(); openPicker(i); } }, 'Change'),
          h('button.btn.sm.ghost', { type: 'button', 'aria-pressed': String(!!m.pin), onclick() { m.pin = !m.pin; dlg.close(); draw(); } }, m.pin ? 'Kept: let auto-pick change it' : 'Keep for auto-pick'),
          h('button.btn.sm.ghost', { type: 'button', onclick() { setM(null); dlg.close(); draw(); } }, 'Remove'),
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
  // what one unit brings: each role at Light or better, with the effect line behind it
  async function bringsList(m) {
    const notes = await load(`data/team/${m.id}.json`) || {};
    const key = Object.keys(notes).find(k => k.split(' ').includes(m.tier));
    const why = key ? notes[key] : {};
    const fams = T.families.filter(f => (m.p.lv[f.id] || 0) > 0).sort((a, b) => m.p.lv[b.id] - m.p.lv[a.id]);
    if (!fams.length) return h('p.dim', 'No team role was read from its skills.');
    return h('ul.tbr', fams.map(f => h('li',
      h('span.tbr-h', famIcon(f), h('b', f.label), pips(m.p.lv[f.id])),
      why[f.id] ? h('span.tbr-w', why[f.id]) : null,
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
    const needs = needsNow(), c = ctxOf(needs, EV);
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
      if (type) pool = pool.filter(m => typesOf(m.p, 3).includes(type));
      const base = score(others(), needs, c);
      const taken = new Set(others().filter(m => !m.friend).map(m => m.key));
      let list;
      if (q.trim()) {
        const by = new Map(pool.map(m => [m.id, m]));
        list = search(pool.map(m => ({ id: m.id, name: m.name, words: [m.u.role, ...typesOf(m.p, 3)] })), q).map(r => by.get(r.entry.id));
      } else {
        list = pool.map(m => [m, score([...others(), isF ? { ...m, friend: true } : m], needs, c) - base]).sort((a, b) => b[1] - a[1] || b[0].pow - a[0].pow).map(([m]) => m);
      }
      countEl.textContent = (list.length ? `${fmt.num(list.length)} units${q.trim() ? '' : ', best fit for this party first'}` : '')
        + (gone ? `${list.length ? ' · ' : ''}${fmt.num(gone)} left out (${[!isF && st.noRes && res.size ? 'reserves' : null, cut ? `not out by ${fmt.date(cut.date, true)}` : null].filter(Boolean).join(', ')})` : '');
      put(listEl, ...(list.length ? list.slice(0, shown).map(m => {
        const dup = !isF && taken.has(m.key);
        const gain = score([...others(), isF ? { ...m, friend: true } : m], needs, c) - base;
        return h('li', h('button.tprow', { type: 'button', disabled: dup || null, onclick() {
          const nm = { ...m, friend: isF, owned: !!readBox().units[m.id], pin: false };
          if (isF) st.friend = nm; else st.slots[i] = nm;
          dlg.close(); draw();
        } },
        img(m.u.icon, '', { w: 56, h: 38, cls: 'uic' }),
        h('span.tp-t', h('b', m.name), h('span.dim', ` ${tierLabel(m.tier)}`), readBox().units[m.id] && tab === 'all' ? h('span.tp-mine', 'In box') : null,
          !isF && res.has(m.id) ? h('span.tp-res', 'Reserve') : null,
          h('span.tp-types', typesOf(m.p, 3).map(typePill), dup ? h('span.dim.small', ' Already in the party') : null)),
        h('span.tp-gain', { title: 'How much this unit adds to the fit' }, gain > 0.05 ? `+${Math.round((gain / Math.max(1, maxOf(needs))) * 100)}%` : '')));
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
        h('a.tev-ban', { href: `#/event/${EV.key}` }, bannerImg(artFor(EV.key, (evIdx || []).find(r => r.id === EV.key)?.banner), EV.title, false, EV.title)),
        h('div.tev-t', h('p.tev-name', EV.title), h('div.tev-acts', h('a.btn.sm', { href: `#/event/${EV.key}` }, 'Event page'),
          h('button.btn.sm.ghost', { type: 'button', onclick() { st.ev = null; EV = null; draw(); } }, 'Change event')))),
      EV.groups.length > 1 ? h('div.fgroup', { role: 'group', 'aria-label': 'Difficulty or stage' }, h('span.fg-l', 'Difficulty / stage'),
        h('div.fg-chips', EV.groups.map((x, j) => h('button.chip', { type: 'button', 'aria-pressed': String(j === st.d), onclick() { st.d = j; draw(); } }, x.label)))) : null,
      g.bosses.length ? h('div.tbosses', g.bosses.map(bossCard)) : h('p.dim', 'This event lists bonus units but no boss.'),
      h('h3.sub', 'What to bring'),
      bringRows(needs, c, ms),
      h('h3.sub', 'Recommended types'),
      typePlan(needs),
      h('h3.sub', 'Recommended units'),
      recUnits(needs, c),
      EV.bonus?.length ? [h('h3.sub', 'Event bonus units'), bonusList(EV.bonus)] : null,
      EV.clears?.length ? [h('h3.sub', `Clears by other players (${EV.clears.length})`), clearsList(EV.clears)] : null,
      EV.strategy?.length ? h('details.tstrat', h('summary', 'Strategy notes from the wiki'), h('ul.small', EV.strategy.map(t => h('li', { class: t.startsWith('· ') ? 'sub' : null }, t.replace(/^· /, '')))), strategyUnits()) : null,
      h('p.fine', 'Boss data from the event\'s wiki page. The wiki does not list every attack, and the game may have changed a fight later: treat this as a starting point.'));
  }
  async function drawEventPicker() {
    const idx = await evIndex();
    const input = h('input.search-in.local', { type: 'search', placeholder: `Search ${fmt.num(idx.length)} events with boss data`, 'aria-label': 'Search events', value: evQuery.q, autocomplete: 'off', enterkeyhint: 'search' });
    const list = h('ul.tevlist');
    const fill = () => {
      const q = input.value.trim();
      evQuery.q = q;
      const res = q ? search(idx.map(r => ({ id: r.id, name: r.title, words: [r.server, r.races, r.weak, r.labels] })), q).map(x => idx.find(r => r.id === x.entry.id)) : idx;
      put(list, ...res.slice(0, 12).map(r => h('li', h('button.tevrow', { type: 'button', async onclick() { st.ev = r.id; st.d = null; await loadEvent(); draw(); } },
        bannerImg(artFor(r.id, r.banner), '', false, r.title),
        h('span.tev-rt', h('b', r.title), h('span.dim.small', `${fmt.date(r.start, true)} · ${r.server === 'JP' ? 'Japan' : 'Global'} · ${r.bosses} boss${r.bosses === 1 ? '' : 'es'}${r.bonus ? ` · ${r.bonus} bonus units` : ''}`),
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
      a.n ? h('p.small', `${a.n} listed attacks`, dmgN ? `: ${a.phys} physical, ${a.mag} magic${a.hyb ? `, ${a.hyb} hybrid` : ''}` : '', a.fixed ? `, ${a.fixed} fixed` : '', a.aoe ? ` · ${a.aoe} hit the whole party` : '',
        a.ails.length ? ` · inflicts ${a.ails.map(x => (ailCfg(x).label || x).toLowerCase()).join(', ')}` : '', a.dispel ? ' · removes buffs' : '', a.death ? ' · can KO outright' : '')
        : h('p.small.dim', a.tips ? 'The wiki lists none of its attacks, but its tips say how it fights:' : 'The wiki lists none of its attacks.'),
      // attacks the wiki lists for the same boss elsewhere (another difficulty of this event, a rerun, the Japan page)
      a.from ? h('p.small.dim', ...(a.from[0] === EV.key ? [`Attacks as the wiki lists them for its ${a.from[2]} fight on this event.`]
        : ['Attacks from the wiki page of ', h('a', { href: `#/event/${a.from[0]}` }, a.from[1]), ', where the same boss appears.'])) : null,
      a.tips ? h('ul.small.tips', a.tips.lines.map(l => h('li', l))) : null,
      a.pattern?.length ? h('details.tatk', h('summary', 'How it fights'), h('ul.small', a.pattern.map(l => h('li', { class: l.startsWith('  ') ? 'ind' : null }, l.trim()))) ) : null,
      a.list?.length ? h('details.tatk', h('summary', `Attacks (${a.list.length})`),
        // one entry per attack (a five-column table broke words on phones): the name with its target, type and element, then the effect
        h('ul.tatk-l', a.list.map(([name, eff, tgt, type, el]) => h('li', h('b', name), [tgt, type, el].filter(Boolean).length ? h('span.tatk-tags', [tgt, type, el].filter(Boolean).join(' · ')) : null, eff ? h('p', eff) : null)))) : null);
  }
  const needLabel = n => (n.k === 'fam' ? fam(n.fam).label + (n.min >= 3 ? ' (Strong)' : '') : n.k === 'el' ? `${elCfg(n.el).label} damage` : n.k === 'race' ? `Killers vs ${n.races.join(', ')}` : n.k === 'dmg' ? 'Strong damage dealers' : n.k === 'bonus' ? 'Event bonus units' : n.k === 'avoid' ? `Avoid ${elCfg(n.el).label}-only hitters` : n.k === 'neutral' ? 'Non-elemental damage' : n.k === 'reflect' ? 'Damage that gets past reflect' : n.k === 'resel' ? `${elCfg(n.el).label} resistance` : n.k === 'clear' ? 'Units from players\' clears' : n.k);
  function bringRows(needs, c, ms) {
    const sorted = [...needs].sort((a, b) => b.w - a.w);
    // with the date limit on, a job no unit out by then has at all is said plainly (it isn't the party's fault)
    const cut = cutoff(), outAll = cut ? narrow(allPool(), true, new Set(), cut) : null;
    const noneYet = n => outAll && n.k === 'fam' && !outAll.some(m => (m.p.lv[n.fam] || 0) >= 1);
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
      else if (n.k === 'dmg' || n.k === 'el' || n.k === 'race' || n.k === 'neutral' || n.k === 'reflect') w.DPS += n.w;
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
        rank = m => ns.reduce((a, n) => a + n.w * Math.min(1.5, (m.p.lv[n.fam] || 0) / (n.min || 2)), 0) * 100 + m.pow * 0.2 + typesOf(m.p, 3).length;
      }
      const top = all.filter(m => rank(m) > 0 && (t === 'DPS' || typesOf(m.p, 3).includes(t))).map(m => [m, rank(m)]).sort((a, b) => b[1] - a[1]);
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
        n ? h('span.tcov-need', `asks ${LEVEL(n.min || 2)}`) : null,
        h('details.tcov-why', h('summary', { 'aria-label': `About ${f.label}` }, '?'), h('p.small', f.why)));
    });
    put(covEl, why('The best level anyone in the party reaches for each job, and who brings it. Core jobs are what most fights need; "asks" is what the goal or event wants.'),
      h('ul.tcovs', rowsL));
  }

  /* ---------- damage, elements, killers ---------- */
  function drawDamage(c, ms) {
    const hitters = ms.map(m => [m, dmgOf(m, c)]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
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
      why('Damage power is a rough 0–100 guide from each unit\'s strongest skill, its era and its job; gear, espers and chaining decide the real numbers. A boss weakness (×1.2) and own killers for its race (×1.1) multiply a hitter\'s bar, so it can pass 100.'),
      hitters.length ? h('ul.tbars', hitters.map(([m, v]) => h('li',
        h('span.tbar-n', m.name, m.friend ? h('span.dim', ' (friend)') : ''),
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
      if (n.k === 'fam' && n.ails && !n.ails.every(a => ms.some(m => m.p.ails.includes(a)))) out.push(`Nothing cures or blocks ${n.ails.filter(a => !ms.some(m => m.p.ails.includes(a))).join(', ')}.`);
    }
    const cut = cutoff(), late = ms.filter(m => !outBy(m, cut));
    if (late.length) out.push(`${late.map(m => (unitOut(m, cut) ? `${m.name}'s ${tierLabel(m.tier)} form` : m.name)).join(', ')} came out after this event started (${fmt.date(cut.date, true)}).`);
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
     data allows: a series by the unit's game, an element by the elements it deals (an estimate: the game's own
     element group isn't in the data), and groups such as Clash of Wills or The Gathering can't be checked. */
  const leaderOf = async m => {
    if (!m || !String(m.tier).startsWith('NV')) return null;
    const d = await load(`data/units/${m.id}.json`);
    return d?.leader?.effects?.length ? d.leader : null;
  };
  let leadN = 0;
  async function drawLeader() {
    const n = ++leadN;
    const members = st.slots.map((m, i) => (m ? { m, i } : null)).filter(Boolean);
    if (!members.length) { put(leadEl, h('p.dim', 'Add units to the party to choose a leader.')); return; }
    const skills = await Promise.all(members.map(x => leaderOf(x.m)));
    if (n !== leadN) return; // the party changed while loading
    const withSkill = members.filter((x, k) => skills[k]);
    const at = members.find(x => x.i === st.lead) || withSkill[0] || members[0];
    const L = skills[members.indexOf(at)];
    const ELS = G.cfg.elements || []; // (cfg() here is the Team Builder's own settings)
    const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    // does a party member belong to one target group? true / false / null (can't tell)
    const inGroup = (u, g) => {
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
          boosts.length ? h('p.fine', 'Checked from the data: a game series by the unit\'s game, an element by the elements it deals (an estimate), and "Can\'t tell" for groups the data doesn\'t list (Clash of Wills, The Gathering, CW roles…). Auto-pick and the fit score don\'t count leader skills yet.') : null]);
  }

  /* ---------- assemble ---------- */
  await loadEvent();
  if (EV) await evIndex();
  draw();
  const methods = T.method.map(t => h('li', t));
  return h('div.page.teampage',
    h('h1.page-title', 'Team Builder'),
    why('Five units plus a friend\'s. Add units yourself, or press Auto-pick to fill the party from your box. Pick an event to build for its bosses. Every level is read from the units\' own skills, so treat it as a guide.'),
    jumpBar([['t-party', 'Party'], ['t-lead', 'Leader'], ['t-event', 'Event'], ['t-cover', 'Coverage'], ['t-dmg', 'Damage'], ['t-stats', 'Stats'], ['t-weak', 'Weak spots'], ['t-why', 'Why each one'], ['t-how', 'How it works']]),
    section('t-party', 'Your party', 'gold', status, motionEl, floorEl, ctlEl),
    section('t-lead', 'Leader skill', 'gold', leadEl),
    section('t-event', 'Build for an event', 'red', evEl),
    section('t-cover', 'What the party covers', 'cyan', covEl),
    section('t-dmg', 'Damage and elements', 'nv', dmgEl),
    section('t-stats', 'Party stats', 'steel', statEl),
    section('t-weak', 'Weak spots', 'red', weakEl),
    section('t-why', 'Why each one is in', 'green', whyEl),
    section('t-how', 'How it works', 'steel', h('ul.thow', methods),
      h('p.fine', 'Idea from BF Revive\'s Team builder (bfrevive.net), adapted to FFBE: words instead of scores for each job, what to bring for a boss, and the reason each unit is in.')));
}
