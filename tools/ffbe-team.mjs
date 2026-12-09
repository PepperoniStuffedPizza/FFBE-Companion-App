// ffbe-team.mjs: data for the Team Builder (#/team).
//
//   node tools/ffbe-team.mjs art     copies the role icons (the game's own skill icons) from the content-server dump
//   node tools/ffbe-team.mjs build   data/team-units.json   one role profile per unit and form (index, loaded by the builder)
//                                    data/team/<id>.json     the effect line behind each role, per form ("why it is in")
//                                    data/team-events.json   events with boss data (index)
//                                    data/team-events/<key>.json  bosses, their attacks, the needs worked out from them, bonus units
//
// Run after ffbe-units.mjs build (it reads data/units/*.json) and ffbe-items.mjs events (tools/cache/wiki/events*.json).
// Nothing is fetched: every input is already cached. Roles are read from the skill text the units build wrote, so
// they are only as good as those words: the page says so and labels every level as a rough guide.
import fs from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const CACHE = path.join(ROOT, 'tools', 'cache');
const GAME = path.join(ROOT, 'site', 'games', 'ffbe');
const DATA = path.join(GAME, 'data');
const readJson = async p => JSON.parse(await fs.readFile(p, 'utf8'));
const writeJson = (p, o) => fs.writeFile(p, JSON.stringify(o));
const exists = p => fs.access(p).then(() => true, () => false);
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

const ELEMENTS = ['fire', 'ice', 'lightning', 'water', 'wind', 'earth', 'light', 'dark'];
const AILMENTS = ['poison', 'blind', 'sleep', 'silence', 'paralyze', 'confuse', 'disease', 'petrify'];
// the order of the level digits in team-units.json (game.json team.families gives each one its words)
// (new families go at the end, so older digits keep their place)
export const FAMILIES = ['pdps', 'mdps', 'ptank', 'mtank', 'mitig', 'heal', 'status', 'raise', 'breaks', 'buffs', 'imperil', 'killers', 'imbue', 'lb', 'mp',
  'dispel', 'guard', 'elres', 'noreflect'];
// killer races as the skill text names them, and the words boss infoboxes use for each
const RACES = {
  Beasts: /beast/i, Avians: /bird|avian/i, Aquatics: /aqua/i, Demons: /demon/i, Humans: /human/i, Machinas: /machin|mech/i,
  Dragons: /dragon/i, Fairies: /fair(y|ies)|spirit/i, Insects: /insect|bug/i, Stones: /stone|rock/i, Plants: /plant/i, Reapers: /reaper|undead/i,
};
const RACE_KEYS = Object.keys(RACES);

/* =========================================================
   art: role icons
   ========================================================= */
// family -> the game's icon for a representative skill (skills_*.json icon field):
// Cover, Sentinel, Wall, Curaja, Esuna, Raise, Full Break, Bravery, Imperil, Ultima, Cheer, Ether
const ROLE_ICONS = { ptank: 'ability_92.png', mtank: 'ability_43.png', mitig: 'ability_98.png', heal: 'ability_4.png', status: 'ability_3.png',
  raise: 'ability_1.png', breaks: 'ability_54.png', buffs: 'ability_77.png', imperil: 'ability_39.png', killers: 'ability_37.png', imbue: 'ability_63.png', mp: 'item_1003.png' };
async function art() {
  const out = path.join(GAME, 'assets', 'icons');
  for (const [fam, file] of Object.entries(ROLE_ICONS)) {
    const dest = path.join(out, `cdn-${file}`);
    if (await exists(dest)) { log('have', fam, file); continue; }
    const src = [path.join(CACHE, 'cdn', 'x-gl', file), path.join(CACHE, 'cdn', 'x-jp', file)];
    const from = (await Promise.all(src.map(exists))).findIndex(Boolean);
    if (from < 0) { log('MISSING', fam, file); continue; }
    await fs.copyFile(src[from], dest);
    log('copied', fam, file);
  }
}

/* =========================================================
   units: role profiles read from the skill text
   ========================================================= */
const num = s => Number(String(s).replace(/,/g, ''));
const lvl = (v, a, b, c) => (v >= c ? 3 : v >= b ? 2 : v >= a ? 1 : 0);
const elOf = w => ELEMENTS.find(e => new RegExp(`^${e}$`, 'i').test(w.trim()));
const statList = s => s.split(/,\s*|\s+and\s+/).map(x => x.trim().toUpperCase());
const AIL_WORD = { poison: /poison/i, blind: /blind/i, sleep: /sleep/i, silence: /silence/i, paralyze: /paraly/i, confuse: /confus/i, disease: /disease/i, petrify: /petrif|stone/i };
const ailsIn = s => AILMENTS.filter(a => AIL_WORD[a].test(s));
const racesIn = s => RACE_KEYS.filter(r => new RegExp(r, 'i').test(s));

// the total modifier of one damage line: "(2x * 2 = 4x, ATK)" -> 4, "(15x each, 60x total, ATK)" -> 60, "(110x, ATK)" -> 110
function modifier(par) {
  const eq = par.match(/=\s*([\d.]+)x/);
  if (eq) return +eq[1];
  const tot = par.match(/([\d.]+)x total/);
  if (tot) return +tot[1];
  const m = par.match(/([\d.]+)x/);
  return m ? +m[1] : 0;
}

// One unit at one form: walk its effect lines and score each family 0-3.
// Returns { lv: {fam: 0-3}, why: {fam: 'Skill: line'}, powP, powM, els, imp, imb, kil, own, ails, cast }
function profile(lines) {
  const best = {}; // fam -> [level, why]
  const set = (fam, level, why) => { if (level > 0 && (!best[fam] || level > best[fam][0])) best[fam] = [level, why]; };
  const imp = {}, imb = new Set(), kil = {}, own = new Set(), ails = new Set(), resEl = {};
  let noRefl = 0; // the strongest magic damage skill that ignores reflect
  let regen = null, healAll = null, cureAll = false, resAll = new Set(), cast = 1;
  const dmg = { P: [], M: [] }; // [skill, mod, els]
  const selfImbue = new Set();
  let mitPhys = 0, mitMag = 0;
  for (const { skill, line: raw } of lines) {
    const line = raw.replace(/^\t+/, '').trim();
    const why = `${skill}: ${line}`.slice(0, 160);
    let m;
    const party = /(to|for) all allies/i.test(line);
    // damage
    if ((m = line.match(/^(physical|magic|hybrid)\*?((?:\s+[a-z]+,?)*?)\s+damage \(([^)]*)\)/i)) && !/\bdrain\b/i.test(line)) {
      const els = m[2].split(/,|\band\b/).map(elOf).filter(Boolean);
      const mod = modifier(m[3]);
      const t = m[1].toLowerCase();
      if (t !== 'magic') dmg.P.push([skill, mod, els]);
      if (t !== 'physical') dmg.M.push([skill, mod, els]);
      if (t !== 'physical' && /ignore reflect/i.test(line) && mod > noRefl) { noRefl = mod; best.__noreflWhy = why; }
    } else if ((m = line.match(/^(\d+) (physical|magic) attacks \(([^)]*)\)/i))) {
      dmg[m[2][0].toUpperCase() === 'P' ? 'P' : 'M'].push([skill, modifier(m[3]), []]);
    }
    if ((m = line.match(/gain (\d)-cast/i)) || (m = line.match(/cast (\d) .*(spells|abilities|skills)/i))) cast = Math.max(cast, +m[1]);
    if (/dual ?cast|dualcast/i.test(line)) cast = Math.max(cast, 2);
    // healing
    if (party && (m = line.match(/restore ([\d,]+)(?: \(\+([\d.]+)x, Heal\))? HP( split over \d+ turns)?/i))) {
      const big = num(m[1]) >= 3000 || +(m[2] || 0) >= 6;
      if (m[3]) regen = why; else healAll = big ? [2, why] : (healAll && healAll[0] > 1 ? healAll : [1, why]);
    }
    if (party && /restore (\d+)% HP/i.test(line)) healAll = [2, why];
    // mitigation
    if (party && (m = line.match(/reduce damage taken (?:from (physical|magic) attacks taken |by (magic|physical) attacks )?by (\d+)%/i))) {
      const kind = (m[1] || m[2] || '').toLowerCase(), p = +m[3];
      if (!kind) set('mitig', lvl(p, 1, 30, 50), why);
      else { kind === 'physical' ? (mitPhys = Math.max(mitPhys, p)) : (mitMag = Math.max(mitMag, p)); set('mitig', Math.max(1, lvl(p, 1, 30, 50) - 1), why); }
    }
    if (party && (m = line.match(/grant a ([\d,]+) HP shield/i))) set('mitig', num(m[1]) >= 5000 ? 2 : 1, why);
    // cover and provoke
    if (/intercept (physical damage|attacks)/i.test(line) && !/female|male ally|one male|one female/i.test(line)) {
      const c = line.match(/^(\d+)% chance to intercept/i);
      set('ptank', c ? (+c[1] >= 50 ? 2 : 1) : 3, why);
    }
    if (/intercept (magical damage|magic attacks)/i.test(line)) {
      const c = line.match(/^(\d+)% chance to intercept/i);
      set('mtank', c ? (+c[1] >= 50 ? 2 : 1) : 3, why);
    }
    if (/intercept unknown damage/i.test(line)) { set('ptank', 2, why); set('mtank', 2, why); }
    if ((m = line.match(/^increase chance of being targeted by (\d+)%/i))) set('ptank', +m[1] >= 70 ? 2 : 1, why);
    // breaks
    if ((m = line.match(/^reduce ((?:ATK|DEF|MAG|SPR)(?:(?:,\s*|\s+and\s+)(?:ATK|DEF|MAG|SPR))*) by (\d+)%.*(enemy|enemies)/i))) {
      const p = +m[2], stats = statList(m[1]);
      if (stats.length) set('breaks', lvl(p, 1, 55, 75), why);
    }
    // party buffs
    if (party && (m = line.match(/^increase ((?:ATK|DEF|MAG|SPR)(?:(?:,\s*|\s+and\s+)(?:ATK|DEF|MAG|SPR))*) by (\d+)% for \d+ turns?/i))) {
      const stats = statList(m[1]);
      if (stats.includes('ATK') || stats.includes('MAG')) set('buffs', lvl(+m[2], 1, 100, 200), why);
      // DEF/SPR buffs: the older way to soften big hits (50% Solid, 100% Strong)
      if (stats.includes('DEF') || stats.includes('SPR')) set('guard', lvl(+m[2], 1, 50, 100) - (stats.includes('DEF') && stats.includes('SPR') ? 0 : 1), why);
    }
    // remove the enemy's buffs (its Protect, Shell, Bravery…)
    if (/^remove all buffs(?: and debuffs)? from (one enemy|all enemies)/i.test(line) || /^dispel(?:ga)? (?:one enemy|all enemies)/i.test(line)) set('dispel', /all enemies/i.test(line) ? 3 : 2, why);
    // element resistance for the party: 50% Solid, 100% Strong
    if (party && (m = line.match(/^increase resistance to ([a-z ,]+?) by (\d+)%/i))) {
      const els = m[1].split(/,|\band\b/).map(elOf).filter(Boolean), p = +m[2];
      for (const e of els) resEl[e] = Math.max(resEl[e] || 0, p);
      if (els.length) set('elres', lvl(p, 1, 50, 100), why);
    }
    // imperil
    if (/enem/i.test(line) && (m = line.match(/reduce resistance to ([a-z ,]+?) by (\d+)%/i))) {
      const els = m[1].split(/,|\band\b/).map(elOf).filter(Boolean), p = +m[2];
      for (const e of els) imp[e] = Math.max(imp[e] || 0, p);
      if (els.length) set('imperil', lvl(p, 1, 75, 125), why);
    }
    // killers: party (a buff) and own (a passive)
    if ((m = line.match(/^increase (?:physical and magic|physical|magic) damage against ([a-z ,]+?) by (\d+)%(.*)$/i))) {
      const rs = racesIn(m[1]), p = +m[2], tail = m[3];
      if (/all allies/i.test(tail)) { for (const r of rs) kil[r] = Math.max(kil[r] || 0, p); if (rs.length) set('killers', lvl(p, 1, 50, 100), why); }
      else if (!/one ally/i.test(tail)) for (const r of rs) own.add(r);
    }
    // imbue
    if ((m = line.match(/^add ([a-z]+) element.*to physical attacks.*?to (all allies|caster|one ally)/i))) {
      const e = elOf(m[1]);
      if (e && /all allies/i.test(m[2])) { imb.add(e); set('imbue', 2, why); }
      else if (e && /caster/i.test(m[2])) selfImbue.add(e);
    }
    // status care
    if (party && /cure all status/i.test(line)) { cureAll = true; set('status', 2, why); }
    if (party && /^cure /i.test(line) && !/all status/i.test(line)) { for (const a of ailsIn(line)) ails.add(a); set('status', 1, why); }
    if (party && /^remove .*(debuff|status)/i.test(line)) set('status', 1, why);
    if (/for all allies|to all allies/i.test(line) && (m = line.match(/^increase resistance to ([a-z ,]+?) by (\d+)%/i))) {
      const as = ailsIn(m[1]);
      if (as.length && +m[2] >= 100) { for (const a of as) resAll.add(a); set('status', as.length >= 5 ? 2 : 1, why); }
    }
    // raise
    if (/^(?:\d+% chance to )?revive all allies/i.test(line) || /^auto-revive.*all allies/i.test(line)) set('raise', 3, why);
    else if (/^auto-revive/i.test(line)) set('raise', 2, why);
    else if (/^(?:\d+% chance to )?revive (one ally|target)/i.test(line)) set('raise', 1, why);
    // LB and MP support
    if (party && (m = line.match(/increase lb gauge by ([\d.]+)(?:-([\d.]+))?/i))) set('lb', lvl(+(m[2] || m[1]), 0.1, 4, 8), why);
    if (party && /(limit burst|lb) (gauge )?fill rate/i.test(line)) set('lb', 2, why);
    if (party && (m = line.match(/restore (\d+)(?:%)?(?: \(\+[\d.]+x, Heal\))? MP/i))) set('mp', +m[1] >= 50 || /%/.test(line) ? 2 : 1, why);
  }
  // healing: one big heal or a heal plus a regen reach Solid; both big reach Strong
  if (healAll || regen) {
    const h = (healAll ? healAll[0] : 0) + (regen ? 1 : 0);
    set('heal', Math.min(3, h), healAll ? healAll[1] : regen);
  }
  if (cureAll && resAll.size >= 3) set('status', 3, best.status[1]);
  if (mitPhys && mitMag) set('mitig', lvl(Math.min(mitPhys, mitMag), 1, 30, 50), best.mitig?.[1] || '');
  if (cureAll) AILMENTS.forEach(a => ails.add(a));
  resAll.forEach(a => ails.add(a));
  // damage: the strongest skill of each kind, times the casts a turn
  const top = list => list.reduce((a, d) => (d[1] > a[1] ? d : a), ['', 0, []]);
  const tp = top(dmg.P), tm = top(dmg.M);
  // spells that ignore reflect: Strong when its best spell does, Solid when one of half its power does
  const nrWhy = best.__noreflWhy; delete best.__noreflWhy;
  if (noRefl && tm[1]) set('noreflect', noRefl >= tm[1] ? 3 : noRefl >= tm[1] * 0.5 ? 2 : 1, nrWhy);
  const mainEls = (list, t) => [...new Set(list.filter(d => t[1] && d[1] >= t[1] * 0.5).flatMap(d => d[2]))];
  const elsP = [...new Set([...mainEls(dmg.P, tp), ...(tp[1] ? selfImbue : [])])];
  const elsM = mainEls(dmg.M, tm);
  return {
    best,
    rawP: tp[1] * Math.min(cast, 3), rawM: tm[1] * Math.min(cast, 3),
    whyP: tp[1] ? `${tp[0]}: ${tp[1]}x${cast > 1 ? `, up to ${Math.min(cast, 3)} casts a turn` : ''}` : '',
    whyM: tm[1] ? `${tm[0]}: ${tm[1]}x${cast > 1 ? `, up to ${Math.min(cast, 3)} casts a turn` : ''}` : '',
    els: [...new Set([...elsP, ...elsM])], elsP, elsM, imp, imb: [...imb], kil, own: [...own], ails: [...ails], cast, resEl,
  };
}

// the forms a unit can be held at, as profile tiers: '3'..'7' and NV0..NV3 (NV EX level)
function tiersFor(base, max) {
  const n = s => parseInt(s, 10);
  if (base === 'NV') return ['NV0', 'NV1', 'NV2', 'NV3'];
  if (!n(base)) return ['all'];
  const nvMax = max === 'NV' || max === 'NV+'; // NV+ is the NV awakening (forms label it since 2026-12-06)
  const top = nvMax ? 7 : n(max) || n(base);
  const out = [];
  for (let r = n(base); r <= top; r++) out.push(String(r));
  return nvMax ? [...out, 'NV0', 'NV1', 'NV2', 'NV3'] : out;
}
function skillIn(s, tier) {
  if (tier === 'all') return true;
  const r = s.rarity;
  const nv = tier.startsWith('NV'), ex = nv ? +tier[2] : 0, rank = nv ? 7 : +tier;
  if (r == null || r === 0) return true;
  if (typeof r === 'number') return r <= rank;
  const m = String(r).match(/^NV\+(\d)$/);
  return m ? nv && +m[1] <= ex : true;
}
function linesFor(d, tier) {
  const out = [];
  const enh = new Map((d.enhancements || []).map(e => [e.skill, e.steps?.[e.steps.length - 1]?.effects || []]));
  const push = (skill, list) => { for (const e of list || []) for (const line of String(e).split(/\n/)) if (line.trim()) out.push({ skill, line }); };
  for (const s of d.skills || []) {
    if (!skillIn(s, tier)) continue;
    // a skill with enhancements counts at its last step (+2 or +3): most players had them
    push(enh.has(s.name) ? `${s.name} +` : s.name, enh.has(s.name) ? enh.get(s.name) : s.effects);
  }
  if (d.lb) push(`LB ${d.lb.name}`, d.lb.max);
  return out;
}
const statsFor = (d, tier) => {
  const st = d.stats || [];
  if (!st.length) return null;
  const want = tier.startsWith('NV') ? 'NV' : tier === 'all' ? st[st.length - 1].label : `${tier}★`;
  const s = [...st].reverse().find(x => x.label === want) || (tier.startsWith('NV') ? st[st.length - 1] : null);
  return s ? ['HP', 'MP', 'ATK', 'DEF', 'MAG', 'SPR'].map(k => s[k] || 0) : null;
};

async function buildUnits() {
  const ground = await readJson(path.join(CACHE, 'unit-ground.json')).catch(() => ({}));
  const idx = await readJson(path.join(DATA, 'units.json'));
  const ids = Object.keys(idx.rows);
  const F = idx.fields, at = k => F.indexOf(k);
  const all = [];
  for (const id of ids) {
    const p = path.join(DATA, 'units', `${id}.json`);
    if (!(await exists(p))) continue;
    const d = await readJson(p);
    const r = idx.rows[id];
    const tiers = tiersFor(r[at('rarity')], r[at('maxRarity')]);
    const forms = [];
    for (const t of tiers) {
      const pr = profile(linesFor(d, t));
      pr.stats = statsFor(d, t);
      forms.push([t, pr]);
    }
    // release date on a Global clock: Japan ran about a year ahead, so a Japan-only date is moved forward a year
    const gl = r[at('released')], jp = r[at('releasedJp')];
    const date = gl || (jp ? `${+jp.slice(0, 4) + 1}${jp.slice(4)}` : '');
    all.push({ id, name: d.name, forms, role: String(r[at('role')] || ''), date, anim: d.anim || '', shift: !!d.shiftOf, number: +d.number || 0 });
  }
  // Units with no recorded release date (mostly event rewards) get an estimate for the Team Builder's date filter:
  // compendium numbers follow release order, so the date of the nearest dated unit by number (within 40), else
  // the date of another unit with the same name. The estimate is on the Global clock, like u.date.
  const datedByNum = all.filter(u => u.date && u.number).sort((a, b) => a.number - b.number);
  const est = {};
  for (const u of all.filter(x => !x.date && x.number)) {
    let bestU = null;
    for (const v of datedByNum) { const dd = Math.abs(v.number - u.number); if (dd <= 40 && (!bestU || dd < Math.abs(bestU.number - u.number))) bestU = v; }
    if (bestU) est[u.id] = bestU.date;
  }
  for (const u of all.filter(x => !x.date && !est[x.id])) {
    const sib = all.filter(v => v !== u && v.name === u.name).map(v => v.date || est[v.id]).filter(Boolean).sort()[0];
    if (sib) est[u.id] = sib;
  }
  // damage power (0-100), a rough guide in three parts:
  //   45% the percentile of the strongest damage skill x casts a turn, among every unit's top form, per damage kind
  //   40% the percentile of the release date (power crept up: a 2023 NV out-hits a 2017 7★ with the same modifier)
  //   15 points when the wiki's own role says this is the unit's job (Physical / Magic Attacker, Mage)
  // Chain boosts and stacking skill modifiers are not read, so finishers and chainers are counted alike.
  const pct = key => {
    const vals = all.map(u => u.forms[u.forms.length - 1][1][key]).filter(v => v > 0).sort((a, b) => a - b);
    return v => (v > 0 ? (vals.filter(x => x <= v).length / vals.length) * 100 : 0);
  };
  const dates = all.map(u => u.date).filter(Boolean).sort();
  const datePct = d => (d ? (dates.filter(x => x <= d).length / dates.length) * 100 : 35);
  const modP = pct('rawP'), modM = pct('rawM');
  // a form can't be older than its rarity: NV arrived on 20 Aug 2020, 7★ on 29 Mar 2018 (Global)
  const eraOf = (u, t) => Math.max(datePct(u.date), t.startsWith('NV') ? datePct('2020-08-20') : t === '7' ? datePct('2018-03-29') : 0);
  const power = (u, t, raw, modPct, kind) => {
    if (!raw) return 0;
    const job = kind === 'P' ? /physical attacker|^attacker$/i.test(u.role) : /magic attacker|mage/i.test(u.role);
    return Math.max(1, Math.min(100, Math.round(0.45 * modPct(raw) + 0.4 * eraOf(u, t) + (job ? 15 : 0))));
  };
  const rows = {};
  let files = 0;
  await fs.mkdir(path.join(DATA, 'team'), { recursive: true });
  for (const u of all) {
    const groups = new Map(); // a profile's text -> tiers that share it
    const notes = {};
    for (const [t, pr] of u.forms) {
      const powP = power(u, t, pr.rawP, modP, 'P'), powM = power(u, t, pr.rawM, modM, 'M');
      const lv = { ...Object.fromEntries(Object.entries(pr.best).map(([f, [l]]) => [f, l])),
        pdps: lvl(powP, 1, 55, 80), mdps: lvl(powM, 1, 55, 80) };
      const row = [FAMILIES.map(f => lv[f] || 0).join(''), powP, powM, pr.els.join(','), Object.entries(pr.imp).map(([e, p]) => `${e}:${p}`).join(','),
        pr.imb.join(','), Object.entries(pr.kil).map(([r, p]) => `${r}:${p}`).join(','), pr.own.join(','), pr.ails.join(','), pr.stats || 0, pr.elsP.join(','), pr.elsM.join(','), Object.entries(pr.resEl).map(([e, p]) => `${e}:${p}`).join(',')];
      const key = JSON.stringify(row);
      if (!groups.has(key)) groups.set(key, { tiers: [], row });
      groups.get(key).tiers.push(t);
      const why = Object.fromEntries(Object.entries(pr.best).map(([f, [, w]]) => [f, w]));
      if (pr.whyP) why.pdps = pr.whyP;
      if (pr.whyM) why.mdps = pr.whyM;
      notes[t] = why;
    }
    rows[u.id] = [...groups.values()].map(g => [g.tiers.join(' '), ...g.row]);
    // notes: one copy per distinct text, the tiers that share it listed together
    const nGroups = new Map();
    for (const [t, w] of Object.entries(notes)) { const k = JSON.stringify(w); if (!nGroups.has(k)) nGroups.set(k, { tiers: [], w }); nGroups.get(k).tiers.push(t); }
    await writeJson(path.join(DATA, 'team', `${u.id}.json`), Object.fromEntries([...nGroups.values()].map(g => [g.tiers.join(' '), g.w])));
    files++;
  }
  const out = {
    about: 'Role profiles read from each unit\'s skill text by tools/ffbe-team.mjs. A row per group of forms that share a profile.',
    families: FAMILIES,
    fields: ['tiers', 'levels', 'powP', 'powM', 'els', 'imperil', 'imbue', 'killers', 'ownKillers', 'ailments', 'stats', 'elsP', 'elsM', 'resEl'],
    rows,
    anim: Object.fromEntries(all.filter(u => u.anim).map(u => [u.id, u.anim.replace(/^assets\/units\/anim\//, '')])),
    // the share of each animation's height that is empty under its solid pixels (tools/ffbe-ground.py): the
    // party floor drops each sprite by it so the unit stands on its base
    // (without tools/cache/unit-ground.json, the values already in team-units.json are kept)
    foot: Object.keys(ground).length
      ? Object.fromEntries(all.map(u => [u.id, ground[u.anim.replace(/^assets\/units\//, '')]]).filter(([, g]) => g).map(([id, [f, ht]]) => [id, +(f / ht).toFixed(4)]))
      : ((await readJson(path.join(DATA, 'team-units.json')).catch(() => null))?.foot || {}),
    shift: all.filter(u => u.shift).map(u => u.id), // Brave Shift forms (their base glows violet)
    est, // estimated Global release date of units with none recorded (for the date filter)
  };
  await writeJson(path.join(DATA, 'team-units.json'), out);
  // a quick read of the spread, so a bad pattern shows up in the log
  const count = Object.fromEntries(FAMILIES.map(f => [f, [0, 0, 0, 0]]));
  for (const list of Object.values(rows)) { const top = list[list.length - 1][1]; FAMILIES.forEach((f, i) => count[f][+top[i]]++); }
  log(`units: ${Object.keys(rows).length} profiles, ${files} note files`);
  for (const f of FAMILIES) log(`  ${f.padEnd(8)} none ${count[f][0]}  light ${count[f][1]}  solid ${count[f][2]}  strong ${count[f][3]}`);
}

/* =========================================================
   events: bosses from the wiki's {{Boss Infobox}} and {{mstable}} templates
   ========================================================= */
// every top-level {{Name ...}} template, with where it starts and ends
function templates(text, name) {
  const out = [];
  const re = new RegExp(`\\{\\{\\s*${name}\\b`, 'gi');
  let m;
  while ((m = re.exec(text))) {
    let d = 0, j = m.index;
    for (; j < text.length - 1; j++) {
      if (text[j] === '{' && text[j + 1] === '{') { d++; j++; }
      else if (text[j] === '}' && text[j + 1] === '}') { d--; j++; if (!d) break; }
    }
    out.push({ start: m.index, end: j + 1, body: text.slice(m.index, j + 1) });
    re.lastIndex = j + 1;
  }
  return out;
}
function fields(body) {
  const inner = body.replace(/^\{\{[^|\n]*/, '').replace(/\}\}$/, '').replace(/<!--[\s\S]*?-->/g, '');
  const out = {};
  // split on "|key =" at the start of a line (values can hold nested {{...|...}})
  const parts = inner.split(/\n\s*\|\s*([a-z0-9 _-]+?)\s*=/i);
  for (let i = 1; i < parts.length; i += 2) out[parts[i].trim().toLowerCase()] = parts[i + 1].trim();
  return out;
}
export function cleanWiki(s) {
  return String(s || '')
    .replace(/<br\s*\/?>/gi, ' / ')
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
    .replace(/\{\{icon\|([^|}]+)[^}]*\}\}/gi, '$1')
    .replace(/\{\{(?:Item|Currency|Lapis|Unit|Sprite)\|([^|}]+)[^}]*\}\}/gi, '$1')
    .replace(/\{\{[^{}]*\}\}/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/'''?/g, '')
    .replace(/^:Category:/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}
const resNum = v => {
  const s = String(v || '').trim();
  if (!s) return null;
  if (/^null$/i.test(s)) return 'null';
  const m = s.match(/[-+]?\d+/);
  return m ? +m[0] : null;
};
// the heading a template sits under: "Boss Info (LGD)" -> "LGD", "Stage 1: Brachiosaur" stays
// (headings of a boss's own attack lists, such as "Regular attacks", are not fight names: a second boss box under
// "Wave 2" with no heading of its own belongs to Wave 2)
const NOT_A_FIGHT = /^(abilities|abilities and ai|ai|attacks?|conditional attacks?|regular attacks?|preemptive( strike| attacks?)?|strategy|tips|notes?|passive abilities|counters?)$/i;
function headingBefore(text, pos) {
  const hs = [...text.slice(0, pos).matchAll(/^(=+)\s*([^=\n]+?)\s*\1\s*$/gm)].filter(h => !NOT_A_FIGHT.test(cleanWiki(h[2])));
  if (!hs.length) return '';
  const t = cleanWiki(hs[hs.length - 1][2]);
  return t.replace(/^Boss (?:Info|Guide)\s*/i, '').replace(/^\((.*)\)$/, '$1').trim() || t;
}

// A boss's attacks, whichever way the page writes them, as { name, effect, target, atk, element }:
//   {{mstable}} templates; a wikitable with Name / Effect / Target / ATK columns; or bullet lines
//   "* '''Gatling Gun''': Magic damage (2.2x) to all enemies." (from the bullets the kind, element and target are read)
const EL_RE = ELEMENTS.join('|');
function bulletAbility(name, eff) {
  const atk = /\bhybrid\b/i.test(eff) ? 'Hybrid' : /physical (?:[a-z ,]*?)?damage/i.test(eff) && !/magic damage/i.test(eff) ? 'Physical' : /magic(?:al)? (?:[a-z ,]*?)?damage/i.test(eff) ? 'Magic' : /fixed damage/i.test(eff) ? 'Fixed' : '';
  const em = eff.match(new RegExp(`((?:${EL_RE})(?:\\s*(?:,|and|/)\\s*(?:${EL_RE}))*)\\s+(?:physical|magic|magical|hybrid)`, 'i'));
  const target = /to self\b|to caster\b/i.test(eff) ? 'Self' : /\b(?:one|an) ally\b|all allies|other enem/i.test(eff) ? 'Ally' : /all (?:enemies|units)|whole party/i.test(eff) ? 'AoE' : /one (?:enemy|unit)|random (?:enem|unit)|single/i.test(eff) ? 'ST' : '';
  return { name, effect: eff, target, atk, element: em ? em[1] : '' };
}
function abilitiesIn(region) {
  const out = templates(region, 'mstable').map(t => { const f = fields(t.body); return { name: f.name, effect: f.effect, target: f.target, atk: f.atk || f.dmg, element: f.element }; });
  // wikitables with Name and Effect columns (rows with no name are the page's empty placeholders)
  for (const tb of region.matchAll(/\{\|[^\n]*\n([\s\S]*?)\n\|\}/g)) {
    const head = (tb[1].match(/^!(.*)$/m)?.[1] || '').split(/!!/).map(h => cleanWiki(h.replace(/^[^|]*\|(?!\|)/, '')).toLowerCase());
    const col = k => head.findIndex(h => h === k || h.startsWith(k));
    if (col('name') < 0 || col('effect') < 0) continue;
    for (const row of tb[1].split(/\n\|-[^\n]*/).slice(1)) {
      const cells = row.split('\n').filter(l => l.startsWith('|')).flatMap(l => l.slice(1).split('||')).map(c => c.trim());
      const c = k => (col(k) >= 0 ? cells[col(k)] || '' : '');
      if (!cleanWiki(c('name'))) continue;
      out.push({ name: c('name'), effect: c('effect'), target: c('target'), atk: c('atk') || c('dmg'), element: c('element') });
    }
  }
  // "* '''Name''': effect" or "* '''Name:''' effect"
  if (!out.length) for (const m of region.matchAll(/^\*\s*'''([^'\n]+?)(?::\s*'''|'''\s*:)\s*(.+)$/gm)) out.push(bulletAbility(m[1].trim(), cleanWiki(m[2])));
  return out;
}

// How often a boss uses each attack, from its "Preemptive strike", "Conditional attacks" and "Regular attacks"
// lists: { freq: { 'briny cannonade': 0.5, … } uses per turn (roughly), normal: hits per turn of its normal attack, has }.
//   "Every turn" 1 (0.5 when it readies on one turn and fires the next), "Every N turns" 1/N, "(Chance to use)" halves,
//   HP thresholds, "When X dies" and the preemptive strike count as one-offs (0.15); an attack in the regular list 0.5.
//   "Up to N attacks per turn" with "Normal attack" in the regular list is N normal attacks (physical, one target each).
function patternsIn(region) {
  const freq = {}, put = (n, f) => { const k = cleanWiki(n).toLowerCase(); if (k && !/^readies\b|^end turn/.test(k)) freq[k] = Math.min(1, (freq[k] || 0) + f); };
  let sec = '', normal = 0, has = false;
  for (const line of region.split('\n')) {
    const hm = line.match(/^=+\s*([^=]+?)\s*=+\s*$/);
    if (hm) { const t = cleanWiki(hm[1]).toLowerCase(); sec = /preemptive/.test(t) ? 'pre' : /conditional/.test(t) ? 'cond' : /regular/.test(t) ? 'reg' : ''; continue; }
    if (!sec || !/^\*/.test(line)) continue;
    const names = [...line.matchAll(/'''([^'\n]+?)'''/g)].map(m => m[1].replace(/[:.,]\s*$/, ''));
    const l = cleanWiki(line).toLowerCase();
    if (sec === 'reg') {
      const up = l.match(/up to (\d+) attacks? per turn/);
      if (up && !normal) normal = -(+up[1]); // the count, confirmed by a "Normal attack" line
      if (names.some(n => /^normal attack$/i.test(n))) normal = Math.abs(normal) || 1;
      for (const n of names) if (!/^normal attack$/i.test(n)) { put(n, 0.5); has = true; }
      continue;
    }
    if (!names.length) continue;
    has = true;
    let f;
    if (sec === 'pre') f = 0.15;
    else if (/every turn/.test(l)) f = /readies/.test(l) && /next turn/.test(l) ? 0.5 : 1;
    else if (l.match(/every (\d+) turns/)) f = 1 / +l.match(/every (\d+) turns/)[1];
    else f = 0.15; // thresholds, "when … dies", counters and the rest: now and then
    if (/chance/.test(l)) f /= 2;
    for (const n of names) put(n, f);
  }
  return { freq, normal: Math.max(0, normal), has };
}
function bossOf(box, abilities, pat = { freq: {}, normal: 0, has: false }) {
  const f = fields(box);
  const res = {};
  for (const e of ELEMENTS) { const v = resNum(f[e]); if (v !== null) res[e] = v; }
  const ail = {};
  for (const a of AILMENTS) { const v = resNum(f[a]); if (v !== null) ail[a] = v; }
  const raceText = cleanWiki(f.race);
  const other = cleanWiki(f['other-res']);
  // buff: the biggest DEF/SPR/ATK/MAG buff it gives itself or another boss (that buff removal can take off);
  // reflect: attacks that reflect spells; magST: magic hits on one target (a magic cover tank takes those)
  const a = { phys: 0, mag: 0, hyb: 0, fixed: 0, aoe: 0, st: 0, magST: 0, els: {}, elsAoe: {}, ails: [], breaks: [], dispel: 0, death: 0, buff: 0, buffStats: [], reflect: 0, n: abilities.length, list: [] };
  // use: the same split weighted by how often each attack comes (from patternsIn; 1 each when the page gives no pattern),
  // with its normal attacks as physical hits on one target; top: the single-target hits that come most often
  const use = { physST: 0, physAoe: 0, magST: 0, magAoe: 0, normal: pat.normal, top: [] };
  const buffStats = new Set();
  const ails = new Set(), breaks = new Set();
  for (const ab of abilities) {
    const af = ab;
    const eff = cleanWiki(af.effect);
    const kind = cleanWiki(af.atk || af.dmg).toLowerCase();
    const tgt = cleanWiki(af.target).toLowerCase();
    if (/fixed|% ?hp damage|max hp/i.test(eff) || /fixed/.test(kind)) a.fixed++;
    else if (/hybrid/.test(kind)) a.hyb++;
    else if (/physical/.test(kind)) a.phys++;
    else if (/magic/.test(kind)) a.mag++;
    const dmgHit = /physical|magic|hybrid|fixed/.test(kind) || /damage/i.test(eff);
    const toAllies = /\bally\b|allies|self|caster|field/.test(tgt) && !/aoe|\bst\b/.test(tgt);
    if (!toAllies) { if (/aoe|all/.test(tgt)) a.aoe++; else if (/st|one|single|random/.test(tgt)) a.st++; }
    if (/magic/.test(kind) && /\bst\b|one|single|random/.test(tgt) && !/aoe/.test(tgt)) a.magST++;
    if (dmgHit) for (const e of ELEMENTS) if (new RegExp(e, 'i').test(cleanWiki(af.element))) { a.els[e] = (a.els[e] || 0) + 1; if (/aoe|all/.test(tgt)) a.elsAoe[e] = (a.elsAoe[e] || 0) + 1; }
    // its own buffs (or another boss's): "Increase DEF/SPR (999%) for 99 turns to caster", unless they can't be removed
    const bm = eff.match(/increase ((?:atk|def|mag|spr)(?:\s*(?:\/|,|and)\s*(?:atk|def|mag|spr))*)[^.]*?(?:\((\d+)%\)|by (\d+)%)/i);
    if (bm && (toAllies || /to (?:caster|self|one ally|all allies)/i.test(eff)) && !/cannot be (?:removed|dispelled)|can't be (?:removed|dispelled)/i.test(eff)) {
      const pc = +(bm[2] || bm[3]);
      if (pc > a.buff) a.buff = pc;
      bm[1].split(/\s*(?:\/|,|and)\s*/).forEach(x => buffStats.add(x.toUpperCase()));
    }
    if (/reflect (?:all )?(?:spells|magic)/i.test(eff)) a.reflect++;
    if (/inflict|chance to/i.test(eff)) for (const x of ailsIn(eff)) ails.add(x);
    for (const x of ['charm', 'stop', 'berserk']) if (new RegExp(x, 'i').test(eff) && /inflict|chance/i.test(eff)) ails.add(x);
    const br = eff.match(/(?:decrease|reduce) ((?:ATK|DEF|MAG|SPR)(?:(?:\/|,\s*|\s+and\s+)(?:ATK|DEF|MAG|SPR))*)/i);
    if (br && !/resistance/i.test(eff.slice(br.index, br.index + 40))) br[1].split(/\/|,\s*|\s+and\s+/).forEach(s => breaks.add(s.toUpperCase()));
    if (/remove (all )?buffs|dispel/i.test(eff)) a.dispel++;
    if (/instant (ko|death)|\bdeath\b|\bdoom\b/i.test(eff)) a.death++;
    const kindOf = /hybrid/.test(kind) ? 'hyb' : /physical/.test(kind) ? 'phys' : /magic/.test(kind) ? 'mag' : '';
    if (kindOf && !toAllies) {
      // the target from its column, else from the effect text; an attack with neither is left out of the split
      const f = pat.has ? (pat.freq[cleanWiki(af.name).toLowerCase()] ?? 0.2) : 1;
      const aoeHit = tgt ? /aoe|all/.test(tgt) : /\baoe\b|all (?:enemies|units)|whole party/i.test(eff);
      const stHit = !aoeHit && (tgt ? /\bst\b|one|single|random/.test(tgt) : /single|one (?:enemy|unit)|random (?:enem|unit)/i.test(eff));
      if (aoeHit || stHit) {
        if (kindOf !== 'mag') use[aoeHit ? 'physAoe' : 'physST'] += f;
        if (kindOf !== 'phys') use[aoeHit ? 'magAoe' : 'magST'] += f;
        if (stHit && pat.has && f >= 0.3) use.top.push([cleanWiki(af.name), kindOf, Math.round(f * 100) / 100]);
      }
    }
    if (a.list.length < 24) a.list.push([cleanWiki(af.name), eff.slice(0, 200), tgt.toUpperCase(), cleanWiki(af.atk || af.dmg), cleanWiki(af.element)]);
  }
  a.ails = [...ails];
  a.breaks = [...breaks];
  a.buffStats = [...buffStats];
  if (pat.normal) use.physST += 1; // a turn of normal attacks
  for (const k of ['physST', 'physAoe', 'magST', 'magAoe']) use[k] = Math.round(use[k] * 100) / 100;
  a.use = use;
  return {
    name: cleanWiki(f.name) || 'Boss', race: raceText, races: RACE_KEYS.filter(r => RACES[r].test(raceText)), level: cleanWiki(f.level),
    hp: num(String(f.hp || '').replace(/[^\d]/g, '')) || null, res, ail, other,
    breakImmune: /immune to (all )?(stat )?breaks?|immune to (atk|def|mag|spr)/i.test(other) && !/vulnerable/i.test(other),
    abil: a,
  };
}

// The needs a boss group asks of a team. Weights are what the auto-pick works with; min is the level a family should reach.
function needsFor(bosses, bonus, hasClears = false) {
  const N = [];
  const add = (n) => { const o = N.find(x => x.k === n.k && x.fam === n.fam && x.el === n.el); if (o) { o.w = Math.max(o.w, n.w); o.min = Math.max(o.min || 0, n.min || 0); if (n.why && !o.why.includes(n.why)) o.why += ` ${n.why}`; } else N.push(n); };
  const main = bosses[bosses.length - 1];
  const names = [...new Set(bosses.map(b => b.name))];
  const who = names.length > 2 ? 'The bosses' : names.join(' and ');
  // elements: weak (< 0) and resisted (>= 50)
  const weak = {}, resist = {};
  for (const b of bosses) for (const [e, v] of Object.entries(b.res)) {
    if (v === 'null' || v >= 50) resist[e] = Math.max(resist[e] || 0, v === 'null' ? 100 : v);
    else if (v < 0) weak[e] = Math.min(weak[e] || 0, v);
  }
  for (const [e, v] of Object.entries(weak).sort((a, b) => a[1] - b[1]).slice(0, 4))
    add({ k: 'el', el: e, w: 2 + (v <= -100 ? 1 : 0), why: `${who} take${names.length > 1 ? '' : 's'} ${-v}% more ${e} damage.` });
  // (an element one boss is weak to and another resists is left to the weakness; when it resists most elements,
  // the one "non-elemental damage" need below says it instead of a row per element)
  if (Object.keys(resist).length < 4) for (const [e, v] of Object.entries(resist).filter(([e]) => !weak[e])) add({ k: 'avoid', el: e, w: 1.5, why: `${who} resist${names.length > 1 ? '' : 's'} ${e} (${v >= 100 ? 'immune or absorbs' : `${v}%`}).` });
  if (Object.keys(weak).length) add({ k: 'fam', fam: 'imperil', min: 1, w: 1, why: 'Imperil makes the weakness bigger.' });
  // resists most elements: damage with no element (or one it doesn't resist) is what lands
  if (Object.keys(resist).length >= 4) add({ k: 'neutral', w: 2, why: `${who} resist${names.length > 1 ? '' : 's'} ${Object.keys(resist).length} of the 8 elements: bring non-elemental damage and weapons with no element.` });
  // race
  const races = [...new Set(bosses.flatMap(b => b.races))];
  const raceWords = [...new Set(bosses.map(b => b.race).filter(Boolean))].join(' / ');
  if (races.length) add({ k: 'race', races, w: 1.5, why: `Race: ${raceWords}. Killers against ${races.join(' and ')} hit harder.` });
  // how they attack
  const t = bosses.reduce((s, b) => { for (const k of ['phys', 'mag', 'hyb', 'fixed', 'aoe', 'st', 'magST', 'dispel', 'death', 'reflect', 'n']) s[k] = (s[k] || 0) + (b.abil[k] || 0); return s; }, {});
  const dmgN = t.phys + t.mag + t.hyb;
  // how often: the attack split weighted by use (see patternsIn), so an attack it fires every other turn counts for
  // more than three it uses once at an HP threshold
  const u = bosses.reduce((s, b) => { const x = b.abil.use || {}; for (const k of ['physST', 'physAoe', 'magST', 'magAoe']) s[k] += x[k] || 0; s.normal = Math.max(s.normal, x.normal || 0); s.top.push(...(x.top || [])); return s; }, { physST: 0, physAoe: 0, magST: 0, magAoe: 0, normal: 0, top: [] });
  const uAll = u.physST + u.physAoe + u.magST + u.magAoe, uMag = u.magST + u.magAoe, uPhys = u.physST + u.physAoe;
  const often = f => (f >= 1 ? 'every turn' : f >= 0.5 ? 'every other turn' : `about every ${Math.round(1 / f)} turns`);
  const topOf = k => u.top.filter(x => (k === 'mag' ? x[1] !== 'phys' : x[1] !== 'mag')).sort((x, y) => y[2] - x[2]).slice(0, 2).map(x => `${x[0]} (${often(x[2])})`);
  if (t.n || u.normal) {
    // a cover tank takes the hits on one target: weigh it by how much of the damage comes that way
    if (t.phys + t.hyb || u.normal) {
      const stShare = u.physST / Math.max(0.01, uAll);
      const bits = [t.phys + t.hyb ? `${t.phys + t.hyb} of its ${dmgN} damage attacks are physical` : '', u.normal ? `up to ${u.normal} normal attacks a turn (physical, one target each)` : '', topOf('phys').length ? `on one target: ${topOf('phys').join(', ')}` : ''].filter(Boolean);
      add({ k: 'fam', fam: 'ptank', min: 2, w: 2 + (uPhys / Math.max(0.01, uAll) >= 0.6 || stShare >= 0.5 ? 1 : 0), why: `${bits.join('; ')}: a physical cover tank takes those.`.replace(/^./, c => c.toUpperCase()) });
    }
    // a magic cover tank only takes magic hits on one target: when its magic is mostly party-wide, cover matters less
    if (t.mag + t.hyb) {
      // full weight when magic is a good share of the damage and enough of it lands on one target, or when a
      // single-target spell comes at least every other turn by the page's attack pattern
      const top = topOf('mag'), stMag = u.magST / Math.max(0.01, uMag);
      const big = u.top.some(x => x[1] !== 'phys' && x[2] >= 0.5);
      const w = (uMag / Math.max(0.01, uAll) >= 0.4 && stMag >= 0.3) || big ? 2 : 0.8;
      add({ k: 'fam', fam: 'mtank', min: 2, w, why: top.length ? `Magic on one target comes often: ${top.join(', ')}. A magic cover tank takes it${t.mag - t.magST > 0 ? `; the ${t.mag - t.magST} party-wide spells it can't` : ''}.`
        : `${t.mag + t.hyb} of its ${dmgN} damage attacks are magic${t.mag && !t.magST ? ', all of them party-wide: cover can\'t take those' : t.magST < t.mag ? `, ${t.mag - t.magST} of them party-wide` : ''}.` });
    }
    if (t.aoe) {
      add({ k: 'fam', fam: 'mitig', min: 2, w: 2 + (t.aoe >= 4 ? 0.5 : 0), why: `${t.aoe} attacks hit the whole party: cover cannot take those, mitigation can.` });
      add({ k: 'fam', fam: 'heal', min: 2, w: 2, why: 'Party-wide hits need a party heal.' });
      add({ k: 'fam', fam: 'guard', min: 2, w: t.aoe >= 4 ? 1.5 : 1, why: `Party DEF/SPR buffs soften ${(t.mag || 0) >= (t.phys || 0) ? 'magic' : 'physical'} hits on the whole party.` });
    }
    // its elemental attacks: the party can resist them
    const elHits = {};
    for (const b of bosses) for (const [e, n] of Object.entries(b.abil.els || {})) elHits[e] = (elHits[e] || 0) + n + (b.abil.elsAoe?.[e] || 0);
    for (const [e, n] of Object.entries(elHits).sort((x, y) => y[1] - x[1]).slice(0, 2))
      add({ k: 'resel', el: e, w: n >= 3 ? 2 : 1.5, why: `${n >= 3 ? 'Several' : 'Some'} of its attacks are ${e}: a party ${e} resistance buff lowers them.` });
    if (t.reflect) add({ k: 'reflect', w: 2, why: `${bosses.filter(b => b.abil.reflect).map(b => b.name).filter((x, i, l) => l.indexOf(x) === i).join(' and ')} reflect${bosses.filter(b => b.abil.reflect).length > 1 ? '' : 's'} spells: hit with physical attacks, or spells that ignore reflect.` });
    if (t.fixed) add({ k: 'fam', fam: 'heal', min: 3, w: 2.5, why: `${t.fixed} attacks deal fixed or % HP damage, which mitigation does not lower.` });
    if (t.dispel) add({ k: 'fam', fam: 'buffs', min: 2, w: 2, why: 'It removes buffs: bring a buffer who can put them back.' });
    if (t.death) add({ k: 'fam', fam: 'raise', min: 2, w: 2, why: 'It can KO outright: bring a raise or auto-revive.' });
  } else {
    add({ k: 'fam', fam: 'ptank', min: 2, w: 2, why: 'Its attacks are not listed on the wiki: a cover tank is the safe pick.' });
    add({ k: 'fam', fam: 'mitig', min: 2, w: 1.5, why: '' });
    add({ k: 'fam', fam: 'heal', min: 2, w: 1.5, why: '' });
  }
  // buffs it gives itself or the other boss, that can be taken off
  const buffers = bosses.filter(b => b.abil.buff >= 50);
  if (buffers.length) {
    const top = Math.max(...buffers.map(b => b.abil.buff)), stats = [...new Set(buffers.flatMap(b => b.abil.buffStats))].join('/');
    add({ k: 'fam', fam: 'dispel', min: 2, w: top >= 300 ? 3 : 2, why: `${[...new Set(buffers.map(b => b.name))].join(' and ')} buff${buffers.length > 1 ? '' : 's'} ${stats} by up to ${top}%: remove the enemy's buffs.` });
  }
  const ails = [...new Set(bosses.flatMap(b => b.abil.ails))];
  const brk = [...new Set(bosses.flatMap(b => b.abil.breaks))];
  if (ails.length) add({ k: 'fam', fam: 'status', min: 2, w: 2, ails, why: `It inflicts ${ails.join(', ')}.` });
  if (brk.length) add({ k: 'fam', fam: 'status', min: 1, w: 1.5, why: `It lowers your ${brk.join('/')}: a debuff cleanse helps.` });
  // its HP decides how much the damage side matters
  const hp = Math.max(...bosses.map(b => b.hp || 0));
  const big = hp >= 10e6;
  const immune = bosses.every(b => b.breakImmune);
  add({ k: 'fam', fam: 'breaks', min: 2, w: immune ? 0.3 : big ? 2.5 : 1.5, why: immune ? `${who} ${names.length > 1 ? 'are' : 'is'} immune to breaks.` : big ? `${main.name} has ${hp.toLocaleString('en-US')} HP: breaks raise every hit.` : 'Breaks lower its damage and raise yours.' });
  add({ k: 'fam', fam: 'buffs', min: 2, w: big ? 2.5 : 1.5, why: big ? 'A long fight: ATK/MAG buffs pay back every turn.' : '' });
  add({ k: 'fam', fam: 'raise', min: 1, w: 0.6, why: '' });
  add({ k: 'fam', fam: 'lb', min: 1, w: 0.5, why: '' });
  add({ k: 'dmg', w: big ? 3 : 2, why: big ? 'High HP: two strong damage dealers.' : 'Damage dealers finish the fight.' });
  if (bonus.length) add({ k: 'bonus', w: 2, why: 'Event bonus units earn more points or rewards.' });
  if (hasClears) add({ k: 'clear', w: 1.5, why: 'Units other players cleared it with (the wiki\'s videos), or that its strategy notes name.' });
  for (const n of N) if (!n.why) delete n.why;
  return N;
}

// a unit name on the wiki -> its ids (all forms with that name; "NV" picks the NV ones)
function unitIds(name, byName, nv = false) {
  let ids = byName.get(name.trim().toLowerCase()) || [];
  if (nv) { const v = ids.filter(x => x.nv); if (v.length) ids = v; } else { const non = ids.filter(x => !x.nvOnly); if (non.length) ids = non; }
  return ids.map(x => x.id);
}
// The "Videos" tables: | user | description | units ("[[A]] x2, [[B]], Friend: [[C]]") | [url YouTube]
function clearsIn(text, title, byName) {
  const out = [];
  const v = text.search(/^==\s*Videos?\s*==\s*$/m);
  if (v < 0) return out;
  const end = text.slice(v + 5).search(/^==[^=]/m);
  const sec = text.slice(v, end >= 0 ? v + 5 + end : text.length);
  for (const tb of sec.matchAll(/\{\|[^\n]*\n([\s\S]*?)\n\|\}/g)) {
    const head = (tb[1].match(/^!(.*)$/m)?.[1] || '').split(/!!/).map(h => cleanWiki(h.replace(/^[^|]*\|(?!\|)/, '')).toLowerCase());
    const ui = head.findIndex(h => h.startsWith('unit')), di = head.findIndex(h => h.startsWith('desc')), li = head.findIndex(h => h.startsWith('link') || h.startsWith('video')), ni = head.findIndex(h => h.startsWith('user'));
    if (ui < 0) continue;
    const label = headingBefore(text, tb.index + v).replace(new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[-–:]?\\s*`, 'i'), '').replace(/^Videos?$/i, '');
    for (const row of tb[1].split(/\n\|-[^\n]*/).slice(1)) {
      const cells = row.split('\n').filter(l => l.startsWith('|')).flatMap(l => l.slice(1).split('||')).map(c => c.trim());
      const uc = cells[ui] || '';
      if (!/\[\[/.test(uc)) continue;
      const [party, friend] = uc.split(/friend\s*:/i);
      const names = s => [...String(s || '').matchAll(/\[\[([^\]|#]+)(?:\|[^\]]*)?\]\]\s*(?:\(?\s*(NV)\b)?/gi)].map(m => ({ name: m[1].trim(), ids: unitIds(m[1], byName, !!m[2]) }));
      const url = (cells[li >= 0 ? li : cells.length - 1] || '').match(/\[(https?:\/\/[^\s\]]+)/)?.[1] || null;
      const c = { units: names(party) };
      if (!c.units.length) continue;
      const fr = names(friend)[0];
      if (fr) c.friend = fr;
      if (label) c.label = label;
      if (ni >= 0 && cleanWiki(cells[ni])) c.user = cleanWiki(cells[ni]).slice(0, 40);
      const desc = cleanWiki(cells[di] || '').replace(/^\|+\s*/, '').replace(/\s*\|\s*/g, ' · ');
      if (di >= 0 && desc) c.desc = desc.slice(0, 120);
      if (url && /^https:\/\/(www\.)?(youtube\.com|youtu\.be)\//.test(url)) c.url = url;
      out.push(c);
      if (out.length >= 40) return out;
    }
  }
  return out;
}
// The "Strategy" section: its bullet lines (cleaned), and the units it links to
function strategyIn(text, byName) {
  const m = text.match(/^(=+)\s*Strateg(?:y|ies)\s*\1\s*$/m);
  if (!m) return { lines: [], units: [] };
  const rest = text.slice(m.index + m[0].length);
  const stop = rest.search(new RegExp(`^={2,${m[1].length}}[^=]`, 'm'));
  const sec = stop >= 0 ? rest.slice(0, stop) : rest;
  const lines = sec.split('\n').filter(l => /^\*/.test(l)).map(l => ({ d: l.match(/^\*+/)[0].length, t: cleanWiki(l.replace(/^\*+\s*/, '')).replace(/'''?/g, '') })).filter(x => x.t).slice(0, 16).map(x => (x.d > 1 ? '· ' : '') + x.t.slice(0, 300));
  const units = [...new Set([...sec.matchAll(/\[\[([^\]|#]+)(?:\|[^\]]*)?\]\]/g)].flatMap(x => unitIds(x[1], byName)))];
  return { lines, units };
}

// "Unit Bonus" tables: names in one row, +N% under each in the next
function bonusUnits(text, byName) {
  const out = [];
  const re = /\{\|[^\n]*\n![^\n]*Unit Bonus[\s\S]*?\n\|\}/g;
  let m;
  while ((m = re.exec(text))) {
    const rows = m[0].split(/\n\|-[^\n]*/);
    let names = null;
    for (const r of rows) {
      const cells = r.split(/\n\|\s?/).slice(1).map(c => c.trim());
      if (cells.some(c => /\{\{Sprite\|/i.test(c))) names = cells.map(c => { const n = c.match(/\[\[([^\]|]+)/); return n ? { name: n[1].trim(), nv: /Rarity\|NV/i.test(c) } : null; });
      else if (names && cells.some(c => /\+\d+%/.test(c))) {
        cells.forEach((c, i) => {
          const p = c.match(/\+(\d+)%/);
          const n = names[i];
          if (!p || !n) return;
          let ids = byName.get(n.name.toLowerCase()) || [];
          if (n.nv) { const nv = ids.filter(x => x.nv); if (nv.length) ids = nv; } else { const non = ids.filter(x => !x.nvOnly); if (non.length) ids = non; }
          if (!out.some(o => o.name === n.name && o.nv === n.nv)) out.push({ name: n.name, nv: n.nv || undefined, pct: +p[1], ids: ids.map(x => x.id) });
        });
        names = null;
      }
    }
  }
  return out;
}

async function buildEvents() {
  const [ix, wikiGl, wikiJp, uidx] = await Promise.all([readJson(path.join(DATA, 'events-index.json')), readJson(path.join(CACHE, 'wiki', 'events.json')),
    readJson(path.join(CACHE, 'wiki', 'events-jp.json')).catch(() => ({})), readJson(path.join(DATA, 'units.json'))]);
  const byName = new Map();
  const at = k => uidx.fields.indexOf(k);
  for (const [id, r] of Object.entries(uidx.rows)) {
    const k = String(r[at('name')]).toLowerCase();
    if (!byName.has(k)) byName.set(k, []);
    byName.get(k).push({ id, nv: r[at('rarity')] === 'NV' || String(r[at('maxRarity')]).startsWith('NV'), nvOnly: r[at('rarity')] === 'NV' });
  }
  await fs.mkdir(path.join(DATA, 'team-events'), { recursive: true });
  const rows = {};
  let bossN = 0, abilN = 0, bonusN = 0, clearN = 0;
  for (const [key, r] of Object.entries(ix.rows)) {
    const ev = await readJson(path.join(DATA, 'events', `${key}.json`)).catch(() => null);
    const title = ev?.wikiTitle || r[0];
    const text = wikiGl[title] || wikiJp[title];
    if (!text) continue;
    const boxes = templates(text, 'Boss Infobox');
    const bonus = bonusUnits(text, byName);
    if (!boxes.length && !bonus.length) continue;
    // a box owns the {{mstable}} rows between it and the next box (or the next level-2 heading)
    const groups = [];
    boxes.forEach((b, i) => {
      const next = i + 1 < boxes.length ? boxes[i + 1].start : text.length;
      // the region ends at the next level-2 heading that isn't the boss's own "== Abilities ==", or at Strategy / Tips / Videos
      const h2m = [...text.slice(b.end).matchAll(/\n(=+)\s*([^=\n]+?)\s*\1\s*(?=\n)/g)].find(h => (h[1].length === 2 && !NOT_A_FIGHT.test(cleanWiki(h[2])) || /^(strategy|tips|notes|videos|references)$/i.test(cleanWiki(h[2]))));
      const stop = Math.min(next, h2m ? b.end + h2m.index : text.length);
      const abil = abilitiesIn(text.slice(b.end, stop));
      const boss = bossOf(b.body, abil, patternsIn(text.slice(b.end, stop)));
      const label = headingBefore(text, b.start) || 'Boss';
      let g = groups.find(x => x.label === label);
      if (!g) groups.push(g = { label, bosses: [] });
      g.bosses.push(boss);
      bossN++; abilN += abil.length;
    });
    const clears = clearsIn(text, title, byName), strategy = strategyIn(text, byName);
    for (const g of groups) g.needs = needsFor(g.bosses, bonus, clears.length + strategy.units.length > 0);
    if (bonus.length) bonusN++;
    if (clears.length) clearN++;
    await writeJson(path.join(DATA, 'team-events', `${key}.json`), { key, title: r[0], wiki: title, groups, bonus,
      ...(clears.length ? { clears } : {}), ...(strategy.lines.length ? { strategy: strategy.lines } : {}), ...(strategy.units.length ? { strategyUnits: strategy.units } : {}) });
    const races = [...new Set(groups.flatMap(g => g.bosses.flatMap(b => b.races)))];
    const weak = [...new Set(groups.flatMap(g => g.bosses.flatMap(b => Object.entries(b.res).filter(([, v]) => typeof v === 'number' && v < 0).map(([e]) => e))))];
    rows[key] = [r[0], r[1], r[3], r[5], groups.length, groups.reduce((n, g) => n + g.bosses.length, 0), bonus.length, weak.join(','), races.join(','), groups.map(g => g.label).join('|')];
  }
  await writeJson(path.join(DATA, 'team-events.json'), {
    about: 'Events whose wiki page has boss infoboxes or a Unit Bonus table, read by tools/ffbe-team.mjs.',
    fields: ['title', 'server', 'start', 'banner', 'groups', 'bosses', 'bonus', 'weak', 'races', 'labels'], rows,
  });
  log(`events: ${Object.keys(rows).length} with boss data, ${bossN} bosses, ${abilN} boss attacks, ${bonusN} with bonus units, ${clearN} with clears`);
}

/* =========================================================
   tags: write the jobs read from the skills back into the unit data
   ========================================================= */
// The wiki's role icons are thin: 149 Japan-only units have none, and 904 units carry only one role. This keeps the
// wiki's roles (the first stays the primary role) and adds each job the unit's top form does at Solid or better,
// in the wiki's own words. A unit with no Solid job takes its Light jobs; a unit with no skill data at all takes
// one role from its stats. Each tag records where it came from, so the unit page can say so.
// The wiki roles are kept in units/<id>.json `wikiRoles`, so running this again never merges twice.
const JOB_TAGS = [
  ['pdps', 'Physical Attacker'], ['mdps', 'Magic Attacker'], ['ptank', 'Physical Tank'], ['mtank', 'Magic Tank'],
  ['heal', 'Healer'], ['mitig', 'Mitigator'], ['breaks', 'Breaker'], ['imperil', 'Debuffer'], ['buffs', 'Buffer'],
  ['status', 'Support'], ['raise', 'Support'], ['lb', 'Support'], ['mp', 'Support'], ['killers', 'Support'], ['imbue', 'Support'],
];
async function buildTags() {
  const idx = await readJson(path.join(DATA, 'units.json'));
  const tu = await readJson(path.join(DATA, 'team-units.json'));
  const at = k => idx.fields.indexOf(k);
  const count = { wikiOnly: 0, skills: 0, light: 0, stats: 0, none: 0 };
  const empty = []; // units with no wiki role, no skills and no stats: filled from their other versions below
  for (const id of Object.keys(idx.rows)) {
    const file = path.join(DATA, 'units', `${id}.json`);
    if (!(await exists(file))) continue;
    const d = await readJson(file);
    d.wikiRoles ??= [...(d.roles || [])];
    const wiki = d.wikiRoles;
    const list = tu.rows[id];
    const top = list ? list[list.length - 1] : null;
    const lv = f => (top ? +top[1][FAMILIES.indexOf(f)] || 0 : 0);
    const pick = min => {
      const best = new Map();
      // breaks and imperil sit in almost every damage dealer's kit: as tags they need Strong (75% breaks), and
      // Debuffer also needs imperil on 3 or more elements (a hitter imperiling its own element is not a debuffer)
      const impEls = top ? String(top[5] || '').split(',').filter(Boolean).length : 0;
      for (const [f, tag] of JOB_TAGS) {
        const need = min >= 2 && (f === 'breaks' || f === 'imperil') ? 3 : min;
        if (f === 'imperil' && impEls < 3) continue;
        if (lv(f) >= need && lv(f) > (best.get(tag) || 0)) best.set(tag, lv(f));
      }
      return [...best].sort((a, b) => b[1] - a[1]).map(([tag, l]) => ({ tag, level: l }));
    };
    let jobs = pick(2), from = 'skills';
    if (!jobs.length) { jobs = pick(1).slice(0, 2); from = 'skills-light'; }
    if (!jobs.length && !wiki.length && top?.[10]) {
      const [, , atk, def, mag, spr] = top[10];
      jobs = [{ tag: atk >= mag ? (def + spr > (atk + mag) * 1.3 ? 'Physical Tank' : 'Physical Attacker') : 'Magic Attacker', level: 0 }];
      from = 'stats';
    }
    // a generic wiki "Attacker" or "Mage" adds nothing once the skills say which kind of attacker
    const has = t => jobs.some(j => j.tag === t);
    // ...so the specific kind takes the generic word's place (and keeps it primary when it was)
    const kind = has('Physical Attacker') ? 'Physical Attacker' : has('Magic Attacker') ? 'Magic Attacker' : null;
    const keepWiki = [...new Set(wiki.map(r => (r === 'Attacker' && kind ? kind : r)))];
    const tags = [...keepWiki.map(t => ({ tag: t, from: t === kind && !wiki.includes(t) ? 'wiki+skills' : 'wiki' }))];
    for (const j of jobs) if (!tags.some(t => t.tag === j.tag)) tags.push({ tag: j.tag, from, level: j.level });
    if (!tags.length) { count.none++; empty.push([id, d]); continue; }
    count[!jobs.length ? 'wikiOnly' : from === 'skills' ? 'skills' : from === 'stats' ? 'stats' : 'light']++;
    d.roles = tags.map(t => t.tag);
    d.roleSources = tags;
    await writeJson(file, d);
    idx.rows[id][at('role')] = d.roles[0];
    idx.rows[id][at('tags')] = d.roles.slice(1);
  }
  // the same unit's other versions (same name): their most common primary role and tag
  for (const [id, d] of empty) {
    const sib = Object.entries(idx.rows).filter(([o, r]) => o !== id && r[at('name')] === d.name && r[at('role')]);
    const tally = new Map();
    for (const [, r] of sib) for (const t of [r[at('role')], ...r[at('tags')]]) tally.set(t, (tally.get(t) || 0) + 1);
    const tags = [...tally].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([tag]) => ({ tag, from: 'other-version' }));
    if (!tags.length) continue;
    d.roles = tags.map(t => t.tag);
    d.roleSources = tags;
    await writeJson(path.join(DATA, 'units', `${id}.json`), d);
    idx.rows[id][at('role')] = d.roles[0];
    idx.rows[id][at('tags')] = d.roles.slice(1);
    count.none--; count.sibling = (count.sibling || 0) + 1;
  }
  await writeJson(path.join(DATA, 'units.json'), idx);
  if (count.sibling) log(`tags: ${count.sibling} units with no data borrowed their other versions' tags`);
  for (const [id, d] of empty) if (!idx.rows[id][at('role')]) log(`  no tag possible: ${id} ${d.name} (no skills, no stats, no other version)`);
  const noTag = Object.values(idx.rows).filter(r => !r[at('role')]).length;
  log(`tags: ${count.skills} units with Solid jobs from skills, ${count.light} with Light jobs only, ${count.stats} from stats, ${count.wikiOnly} wiki only, ${noTag} still without a role`);
}

const step = process.argv[2];
if (step === 'art') await art();
else if (step === 'build') { await buildUnits(); await buildTags(); await buildEvents(); }
else if (step === 'tags') await buildTags();
else if (step === 'units') { await buildUnits(); await buildTags(); }
else if (step === 'events') await buildEvents();
else console.log('usage: node tools/ffbe-team.mjs art | build | units | events');
