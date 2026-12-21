// ffbe-team.mjs: data for the Team Builder (#/team).
//
//   node tools/ffbe-team.mjs art     copies the role icons (the game's own skill icons) from the content-server dump
//   node tools/ffbe-team.mjs build   data/team-units.json   one role profile per unit and form (index, loaded by the builder)
//                                    data/team/<id>.json     the effect line behind each role, per form ("why it is in")
//                                    data/team-events.json   events with boss data (index)
//                                    data/team-events/<key>.json  bosses, their attacks, the needs worked out from them, bonus units
//                                    data/battles/<key>.json  each event's battles, missions and rewards, strategy, clear teams
//   node tools/ffbe-team.mjs gear    data/team-gear.json     Global equipment and materia for the Equipment section (also part of build)
//   node tools/ffbe-team.mjs wiki    fetches today's event pages from the FFBE Wiki (tools/cache/wiki/team-events-wiki.json);
//                                    then "events" (or "build") reads them in place of the older build cache
//
// Run after ffbe-units.mjs build (it reads data/units/*.json) and ffbe-items.mjs events (tools/cache/wiki/events*.json).
// Only the "wiki" step fetches; every other input is already cached. Roles are read from the skill text the units build wrote, so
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
export const TE_ABOUT = 'Events whose wiki page has boss infoboxes or a Unit Bonus table, read by tools/ffbe-team.mjs; eo-<area>: the other Exvius Offline events, from the offline app\'s game tables (tools/ffbe-eo-bosses.mjs); q-<area>: other quests with a party rule. rule: 1 when a fight has one (data/party-rules.json).';
export const TE_FIELDS = ['title', 'server', 'start', 'banner', 'groups', 'bosses', 'bonus', 'weak', 'races', 'labels', 'rule'];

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
  const selfImbue = new Set(), cover = { P: 0, M: 0 }; // cover: the level of a cover for every ally at once (it also takes party-wide hits)
  let mitPhys = 0, mitMag = 0;
  const pctTop = { ATK: 0, MAG: 0, DEF: 0, SPR: 0, mitAll: 0 }, srcTop = {}; // the strongest party buff and enemy break, in %, and its skill, for the damage estimate
  const topPct = (st, p, skill) => { if (p > pctTop[st]) { pctTop[st] = p; srcTop[st] = String(skill).replace(/\|/g, '/'); } };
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
      if (!kind) { set('mitig', lvl(p, 1, 30, 50), why); pctTop.mitAll = Math.max(pctTop.mitAll, p); }
      else { kind === 'physical' ? (mitPhys = Math.max(mitPhys, p)) : (mitMag = Math.max(mitMag, p)); set('mitig', Math.max(1, lvl(p, 1, 30, 50) - 1), why); }
    }
    if (party && (m = line.match(/grant a ([\d,]+) HP shield/i))) set('mitig', num(m[1]) >= 5000 ? 2 : 1, why);
    // cover and provoke
    if (/intercept (physical damage|attacks)/i.test(line) && !/female|male ally|one male|one female/i.test(line)) {
      const c = line.match(/(\d+)% chance to intercept/i);
      if (/to (all )?allies/i.test(line)) cover.P = Math.max(cover.P, c ? (+c[1] >= 50 ? 2 : 1) : 3);
      set('ptank', c ? (+c[1] >= 50 ? 2 : 1) : 3, why);
    }
    if (/intercept (magical damage|magic attacks)/i.test(line)) {
      const c = line.match(/(\d+)% chance to intercept/i);
      if (/to (all )?allies/i.test(line)) cover.M = Math.max(cover.M, c ? (+c[1] >= 50 ? 2 : 1) : 3);
      set('mtank', c ? (+c[1] >= 50 ? 2 : 1) : 3, why);
    }
    if (/intercept unknown damage/i.test(line)) { set('ptank', 2, why); set('mtank', 2, why); if (/to (all )?allies/i.test(line)) { cover.P = Math.max(cover.P, 2); cover.M = Math.max(cover.M, 2); } }
    if ((m = line.match(/^increase chance of being targeted by (\d+)%/i))) set('ptank', +m[1] >= 70 ? 2 : 1, why);
    // breaks
    if ((m = line.match(/^reduce ((?:ATK|DEF|MAG|SPR)(?:(?:,\s*|\s+and\s+)(?:ATK|DEF|MAG|SPR))*) by (\d+)%.*(enemy|enemies)/i))) {
      const p = +m[2], stats = statList(m[1]);
      if (stats.length) set('breaks', lvl(p, 1, 55, 75), why);
      for (const st of stats) if (st === 'DEF' || st === 'SPR') topPct(st, p, skill);
    }
    // party buffs
    if (party && (m = line.match(/^increase ((?:ATK|DEF|MAG|SPR)(?:(?:,\s*|\s+and\s+)(?:ATK|DEF|MAG|SPR))*) by (\d+)% for \d+ turns?/i))) {
      const stats = statList(m[1]);
      if (stats.includes('ATK') || stats.includes('MAG')) set('buffs', lvl(+m[2], 1, 100, 200), why);
      for (const st of stats) if (st === 'ATK' || st === 'MAG') topPct(st, +m[2], skill);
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
    // stop, charm and berserk are worded on their own, and "all status ailments" does not include them: before this no
    // unit was credited with them, so the fights that inflict them could never be covered
    if (party && (m = line.match(/^increase (stop|charm|berserk) resistance by (\d+)%/i)) && +m[2] >= 100) { ails.add(m[1].toLowerCase()); set('status', 1, why); }
    if (/from all allies/i.test(line) && /^remove .*debuff/i.test(line)) for (const a of ['stop', 'charm', 'berserk']) if (new RegExp(`\\b${a}\\b`, 'i').test(line)) { ails.add(a); set('status', 1, why); }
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
    els: [...new Set([...elsP, ...elsM])], elsP, elsM, imp, imb: [...imb], kil, own: [...own], ails: [...ails], cast, resEl, party: `${cover.P}${cover.M}`,
    // for the damage estimate: the best attack's multiplier per turn (casts counted), and the party buff, break and
    // mitigation in %: "rawP|rawM|cast|ATK buff|MAG buff|DEF break|SPR break|mitigation all|physical|magic", then the skills of the
    // buffs and breaks ("Rush +" for an enhanced one)
    raw: [+(tp[1] * Math.min(cast, 3)).toFixed(2), +(tm[1] * Math.min(cast, 3)).toFixed(2), Math.min(cast, 3), pctTop.ATK, pctTop.MAG, pctTop.DEF, pctTop.SPR, pctTop.mitAll, mitPhys, mitMag, srcTop.ATK || '', srcTop.MAG || '', srcTop.DEF || '', srcTop.SPR || ''].join('|'),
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
// noMagic: leave out spells (skills of type Magic), for missions such as "No magic"
// allow: the enhanced skills to count at their last step (a Set of names); null = all of them
function linesFor(d, tier, noMagic = false, allow = null) {
  const out = [];
  const enh = new Map((d.enhancements || []).filter(e => !allow || allow.has(e.skill)).map(e => [e.skill, e.steps?.[e.steps.length - 1]?.effects || []]));
  const push = (skill, list) => { for (const e of list || []) for (const line of String(e).split(/\n/)) if (line.trim()) out.push({ skill, line }); };
  for (const s of d.skills || []) {
    if (!skillIn(s, tier) || (noMagic && s.type === 'Magic')) continue;
    // a skill with enhancements counts at its last step (+2 or +3): most players had them
    push(enh.has(s.name) ? `${s.name} +` : s.name, enh.has(s.name) ? enh.get(s.name) : s.effects);
  }
  if (d.lb) push(`LB ${d.lb.name}`, d.lb.max);
  return out;
}
// the form's own passives, read like an item's (gearEffects): what the Equipment section starts from, so its suggestions
// share the caps with them (killers, +% stats, doublehand) and lean on them (a katana for a unit with a katana passive).
// Enhanced passives count at their last step, like the rest of the builder; "dw:1" = the form can hold two weapons.
function passiveFx(d, tier) {
  const enh = new Map((d.enhancements || []).map(e => [e.skill, e.steps?.[e.steps.length - 1]?.effects || []]));
  const lines = [];
  for (const s of d.skills || []) {
    if (s.type !== 'Passive' || !skillIn(s, tier)) continue;
    for (const e of (enh.has(s.name) ? enh.get(s.name) : s.effects) || []) lines.push(...String(e).split(/\n/).map(x => x.trim()).filter(Boolean));
  }
  const fx = gearEffects(lines);
  if (lines.some(l => /equip two one-handed weapons|^dual wield/i.test(l))) fx.dw = 1;
  // "jumps:1" = the form has a jump (Jump, Dragon Dive, Thunder Jump…): gear that boosts jump damage is worth something to it
  if ((d.skills || []).some(s => s.type !== 'Passive' && skillIn(s, tier) && (s.effects || []).some(e => /jump delay/i.test(e) || (/jump/i.test(s.name) && /after an? .*delay/i.test(e))))) fx.jumps = 1;
  return Object.entries(fx).map(([k, v]) => `${k}:${v}`).join(',');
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
  // the units only Exvius Offline has (data/offline/units), under their eo- id: rated like the rest, offered on that side only.
  // They came with its v0.2.6 update (10 Dec 2026), which stands in as their release date.
  const eoDir = path.join(DATA, 'offline', 'units'), eo = [];
  for (const f of await fs.readdir(eoDir).catch(() => [])) { const d = await readJson(path.join(eoDir, f)); if (!d.shiftOf) eo.push(d); }
  for (const id of [...ids, ...eo.map(d => d.id)]) {
    const p = path.join(DATA, 'units', `${id}.json`), own = eo.find(d => d.id === id);
    if (!own && !(await exists(p))) continue;
    const d = own || await readJson(p);
    const r = own ? F.map(k => ({ rarity: d.rarity, maxRarity: d.maxRarity, role: d.roles?.[0] || '', released: '2026-12-10' })[k] ?? '') : idx.rows[id];
    const tiers = tiersFor(r[at('rarity')], r[at('maxRarity')]);
    const formsAt = allow => tiers.map(t => {
      const pr = profile(linesFor(d, t, false, allow));
      pr.stats = statsFor(d, t);
      pr.spells = (d.skills || []).some(s => skillIn(s, t) && s.type === 'Magic');
      if (pr.spells) pr.noMag = profile(linesFor(d, t, true, allow));
      return [t, pr];
    });
    const forms = [];
    for (const t of tiers) {
      const pr = profile(linesFor(d, t));
      pr.stats = statsFor(d, t);
      // the same unit with its spells left out (a "No magic" mission), kept only where it differs
      pr.spells = (d.skills || []).some(s => skillIn(s, t) && s.type === 'Magic');
      if (pr.spells) pr.noMag = profile(linesFor(d, t, true));
      pr.passive = passiveFx(d, t);
      forms.push([t, pr]);
    }
    // release date on a Global clock: Japan ran about a year ahead, so a Japan-only date is moved forward a year
    const gl = r[at('released')], jp = r[at('releasedJp')];
    const date = gl || (jp ? `${+jp.slice(0, 4) + 1}${jp.slice(4)}` : '');
    // enhancements by when they came out on Global (the wiki's awakening batches): a profile without any, then one
    // per batch date with those out by then. A Global unit's enhancement the wiki doesn't list has no date (it may have
    // come after its last batch, or only in Japan); a Japan-only unit's come with it (its own date).
    const enhs = (d.enhancements || []).map(e => e.skill).filter(Boolean);
    let vars = null;
    if (enhs.length && !own) {
      const when = new Map(enhs.map(k => [k, awakenDate(d.name, k) || (gl ? null : date || null)]));
      const dates = [...new Set([...when.values()].filter(Boolean))].sort();
      vars = { all: enhs, steps: Object.fromEntries((d.enhancements || []).map(e => [e.skill, e.steps?.length || 1])), undated: enhs.filter(k => !when.get(k)),
        list: [['', [], formsAt(new Set())], ...dates.map(dt => { const a = enhs.filter(k => when.get(k) && when.get(k) <= dt); return [dt, a, formsAt(new Set(a))]; })] };
    }
    all.push({ id, name: d.name, forms, vars, role: String(r[at('role')] || ''), date, anim: d.anim || '', shift: !!d.shiftOf, number: +d.number || 0 });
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
    const vals = all.filter(u => !u.id.startsWith('eo-')).map(u => u.forms[u.forms.length - 1][1][key]).filter(v => v > 0).sort((a, b) => a - b);
    return v => (v > 0 ? (vals.filter(x => x <= v).length / vals.length) * 100 : 0);
  };
  const dates = all.filter(u => !u.id.startsWith('eo-')).map(u => u.date).filter(Boolean).sort();
  const datePct = d => (d ? (dates.filter(x => x <= d).length / dates.length) * 100 : 35);
  const modP = pct('rawP'), modM = pct('rawM');
  // a form can't be older than its rarity: NV arrived on 20 Aug 2020, 7★ on 29 Mar 2018 (Global)
  const eraOf = (u, t) => Math.max(datePct(u.date), t.startsWith('NV') ? datePct('2020-08-20') : t === '7' ? datePct('2018-03-29') : 0);
  const power = (u, t, raw, modPct, kind) => {
    if (!raw) return 0;
    const job = kind === 'P' ? /physical attacker|^attacker$/i.test(u.role) : /magic attacker|mage/i.test(u.role);
    return Math.max(1, Math.min(100, Math.round(0.45 * modPct(raw) + 0.4 * eraOf(u, t) + (job ? 15 : 0))));
  };
  const rows = {}, passiveRows = {};
  let files = 0;
  await fs.mkdir(path.join(DATA, 'team'), { recursive: true });
  const enhOut = {};
  for (const u of all) {
    // the same rows for a version of the unit with fewer enhancements (no notes or passives)
    const rowsOf = forms => {
      const g = new Map();
      for (const [t, pr] of forms) {
        const powP = power(u, t, pr.rawP, modP, 'P'), powM = power(u, t, pr.rawM, modM, 'M');
        const lv = { ...Object.fromEntries(Object.entries(pr.best).map(([f, [l]]) => [f, l])), pdps: lvl(powP, 1, 55, 80), mdps: lvl(powM, 1, 55, 80) };
        const row = [FAMILIES.map(f => lv[f] || 0).join(''), powP, powM, pr.els.join(','), Object.entries(pr.imp).map(([e, p]) => `${e}:${p}`).join(','),
          pr.imb.join(','), Object.entries(pr.kil).map(([r, p]) => `${r}:${p}`).join(','), pr.own.join(','), pr.ails.join(','), pr.stats || 0, pr.elsP.join(','), pr.elsM.join(','), Object.entries(pr.resEl).map(([e, p]) => `${e}:${p}`).join(',')];
        let nm = '';
        if (pr.spells) {
          const q = pr.noMag, qP = power(u, t, q.rawP, modP, 'P'), qM = power(u, t, q.rawM, modM, 'M');
          const qlv = { ...Object.fromEntries(Object.entries(q.best).map(([f, [l]]) => [f, l])), pdps: lvl(qP, 1, 55, 80), mdps: lvl(qM, 1, 55, 80) };
          const diff = FAMILIES.filter(f => (qlv[f] || 0) < (lv[f] || 0)).map(f => `${f}:${qlv[f] || 0}`);
          const resDiff = Object.entries(pr.resEl).filter(([e, v]) => (q.resEl[e] || 0) < v).map(([e]) => `~${e}:${q.resEl[e] || 0}`);
          nm = ['_S:1', ...diff, ...(qP < powP ? [`_P:${qP}`] : []), ...(qM < powM ? [`_M:${qM}`] : []), ...resDiff].join(',');
        }
        row.push(nm, pr.party, pr.raw);
        const key = JSON.stringify(row);
        if (!g.has(key)) g.set(key, { tiers: [], row });
        g.get(key).tiers.push(t);
      }
      return [...g.values()].map(x => [x.tiers.join(' '), ...x.row]);
    };
    const groups = new Map(); // a profile's text -> tiers that share it
    const pas = {}; // tier -> the form's own passives (team-passives.json)
    const notes = {};
    for (const [t, pr] of u.forms) {
      const powP = power(u, t, pr.rawP, modP, 'P'), powM = power(u, t, pr.rawM, modM, 'M');
      const lv = { ...Object.fromEntries(Object.entries(pr.best).map(([f, [l]]) => [f, l])),
        pdps: lvl(powP, 1, 55, 80), mdps: lvl(powM, 1, 55, 80) };
      const row = [FAMILIES.map(f => lv[f] || 0).join(''), powP, powM, pr.els.join(','), Object.entries(pr.imp).map(([e, p]) => `${e}:${p}`).join(','),
        pr.imb.join(','), Object.entries(pr.kil).map(([r, p]) => `${r}:${p}`).join(','), pr.own.join(','), pr.ails.join(','), pr.stats || 0, pr.elsP.join(','), pr.elsM.join(','), Object.entries(pr.resEl).map(([e, p]) => `${e}:${p}`).join(',')];
      // nm: "_S:1" when the form has spells, then what changes without them: lower job levels ("heal:1") and damage
      // power ("_P:40,_M:0"); empty for a form with no spells
      let nm = '';
      if (pr.spells) {
        const q = pr.noMag, qP = power(u, t, q.rawP, modP, 'P'), qM = power(u, t, q.rawM, modM, 'M');
        const qlv = { ...Object.fromEntries(Object.entries(q.best).map(([f, [l]]) => [f, l])), pdps: lvl(qP, 1, 55, 80), mdps: lvl(qM, 1, 55, 80) };
        const diff = FAMILIES.filter(f => (qlv[f] || 0) < (lv[f] || 0)).map(f => `${f}:${qlv[f] || 0}`);
        const resDiff = Object.entries(pr.resEl).filter(([e, v]) => (q.resEl[e] || 0) < v).map(([e]) => `~${e}:${q.resEl[e] || 0}`); // element resistance from spells ("~water:0")
        nm = ['_S:1', ...diff, ...(qP < powP ? [`_P:${qP}`] : []), ...(qM < powM ? [`_M:${qM}`] : []), ...resDiff].join(',');
      }
      row.push(nm, pr.party, pr.raw);
      (pas[t] ??= pr.passive);
      const key = JSON.stringify(row);
      if (!groups.has(key)) groups.set(key, { tiers: [], row });
      groups.get(key).tiers.push(t);
      const why = Object.fromEntries(Object.entries(pr.best).map(([f, [, w]]) => [f, w]));
      if (pr.whyP) why.pdps = pr.whyP;
      if (pr.whyM) why.mdps = pr.whyM;
      notes[t] = why;
    }
    rows[u.id] = [...groups.values()].map(g => [g.tiers.join(' '), ...g.row]);
    if (u.vars) {
      const full = JSON.stringify(rows[u.id]);
      // each version's rows, or 0 where they are the full unit's (its enhancements change nothing the builder reads)
      const list = u.vars.list.map(([dt, a, forms]) => { const rr = rowsOf(forms); return [dt, a.join('|'), JSON.stringify(rr) === full ? 0 : rr]; });
      if (list.some(x => x[2])) enhOut[u.id] = { steps: u.vars.steps, undated: u.vars.undated, v: list };
    }
    // passives in a file of their own, only the Equipment section loads it: tiers that share a text listed together
    const pg = new Map();
    for (const [t, fx] of Object.entries(pas)) { if (!pg.has(fx)) pg.set(fx, []); pg.get(fx).push(t); }
    if ([...pg.keys()].some(Boolean)) passiveRows[u.id] = [...pg.entries()].map(([fx, ts]) => [ts.join(' '), fx]);
    // notes: one copy per distinct text, the tiers that share it listed together
    const nGroups = new Map();
    for (const [t, w] of Object.entries(notes)) { const k = JSON.stringify(w); if (!nGroups.has(k)) nGroups.set(k, { tiers: [], w }); nGroups.get(k).tiers.push(t); }
    await writeJson(path.join(DATA, 'team', `${u.id}.json`), Object.fromEntries([...nGroups.values()].map(g => [g.tiers.join(' '), g.w])));
    files++;
  }
  const out = {
    about: 'Role profiles read from each unit\'s skill text by tools/ffbe-team.mjs. A row per group of forms that share a profile.',
    families: FAMILIES,
    fields: ['tiers', 'levels', 'powP', 'powM', 'els', 'imperil', 'imbue', 'killers', 'ownKillers', 'ailments', 'stats', 'elsP', 'elsM', 'resEl', 'noMagic', 'party', 'raw'],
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
  await writeJson(path.join(DATA, 'team-enh.json'), {
    about: 'Units whose enhancements change their Team Builder profile: the same rows (team-units.json fields) without any enhancement, then with only those out on Global by each date (the wiki\'s ability awakening batches). v: [date, skills counted (|), rows or 0 = the full rows]. steps: each enhancement\'s last step; undated: enhancements the wiki lists no Global date for.',
    through: AW.through, v: enhOut });
  log(`units: ${Object.keys(enhOut).length} with enhancement versions (${Object.values(enhOut).filter(x => x.undated.length).length} with an enhancement the wiki gives no Global date)`);
  await writeJson(path.join(DATA, 'team-passives.json'), { about: 'Each form\'s own passives, read like item passives (tools/ffbe-team.mjs gearEffects), for the Team Builder\'s Equipment section: [tiers, effects].', rows: passiveRows });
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
// wiki status icons that say something the effect text doesn't
const ICON_WORD = { nocover: ' Ignores cover · ', noprovoke: ' Ignores provoke · ', dot: ' Over time · ', mpdrain: ' MP drain · ', escape: ' Escape · ' };
export function cleanWiki(s) {
  return String(s || '')
    .replace(/<br\s*\/?>/gi, ' / ')
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
    .replace(/\[https?:\/\/\S+\s+([^\]]+)\]/g, '$1').replace(/\[https?:\/\/[^\]\s]+\]/g, '') // external links: their text
    .replace(/\{\{icon\|([^|}]+)[^}]*\}\}/gi, (m, x) => ICON_WORD[x.trim().toLowerCase()] ?? '') // element / ailment icons repeat the text
    .replace(/\{\{(?:Item|Currency|Lapis|Unit|Sprite)\|([^|}]+)[^}]*\}\}/gi, '$1')
    .replace(/\{\{ms\|([^{}|]*)[^{}]*\}\}/gi, '$1') // an attack's name in the attack order (dropped before: the order lost those names)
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
// The fight a boss box belongs to, named by the heading above it: "Boss Info (LGD)" -> "LGD", "Wave 2", "Stage 1: ...".
// Walking back from the box it skips a boss's own sub-headings (Abilities, Conditional / Regular attacks, Strategy...),
// which belong to the boss before it, and a heading that only names the boss, whose parent heading names the fight.
// (Before 2026-12-09 the nearest heading won, so Famfrit, the second boss of "Wave 2", got a fight called "Regular attacks".)
const SUB_H = /abilit|attacks?\b|strike|conditional|regular|pre-?emptive|counter|passive|strateg|\btips?\b|\bnotes?\b|pattern|rotation|\bskills\b|\bmoves?\b|trivia|mechanic|behavio|videos?\b|drops?\b|rewards?\b/i;
function groupLabel(text, pos, bossNames) {
  const hs = [...text.slice(0, pos).matchAll(/^(=+)\s*([^=\n]+?)\s*\1\s*$/gm)].map(m => ({ lv: m[1].length, t: cleanWiki(m[2]) }));
  let maxLv = 99;
  for (let i = hs.length - 1; i >= 0; i--) {
    const { lv, t } = hs[i];
    if (lv > maxLv || !t) continue;
    if (SUB_H.test(t) && !/^boss/i.test(t)) continue;
    if (bossNames.has(t.toLowerCase())) { maxLv = lv - 1; continue; }
    // bosses fought together: "Wave 2: Malboro Queen" + "Wave 2: Mini Malboro", "Skeleton (Wave 2)" + "Psychomancer (Wave 2)" -> "Wave 2"
    const bare = x => x.toLowerCase().replace(/\s*\(.*$/, '').trim(); // "Mini Malboro (Top/Bottom)" ~ "Mini Malboro (Top)"
    const isBoss = x => [...bossNames].some(nm => x.toLowerCase().startsWith(nm) || bare(x) === bare(nm));
    const w1 = t.match(/^((?:wave|phase|round|battle)\s*\d+)\s*[:\-–]\s*(.+)$/i), w2 = t.match(/^(.+?)\s*\(((?:wave|phase|round|battle)\s*\d+)\)$/i);
    if (w1 && isBoss(w1[2])) return w1[1];
    if (w2 && isBoss(w2[1])) return w2[2];
    return t.replace(/^Boss (?:Info|Guide)\s*[:\-–]?\s*/i, '').replace(/^\((.*)\)$/, '$1').trim() || t;
  }
  return '';
}

// The attacks under a boss, whatever the page's format: {{mstable}} rows, a filled wikitable (Name / Effect / Target /
// ATK / DMG / Element), or bullets ("* '''Name''': effect", "* '''Name''' - effect", "* Name: effect") under an
// Abilities heading. Bullets under Preemptive / Conditional / Regular attack headings are how the boss fights: kept as
// its pattern. Returns { list: [{ name, effect, target, atk, element }], pattern: [lines] }.
const EFFECT = /damage|increase|decrease|reduce|inflict|restore|heal|remove|dispel|reflect|imperil|grant|instant|\bko\b|death|drain|absorb|barrier|summon|charge|read(y|ies)|transform|immun|nullif|break|stop|charm|berserk|cast/i;
const PATTERN_H = /conditional|regular|pre-?emptive|counter|turn|pattern|behavio|rotation|trigger|threshold|ai\b/i;
const OTHER_H = /strateg|\btips?\b|\bnotes?\b|trivia|videos?|gallery|drops?|rewards?|missions?|loot/i;
const atkOf = e => (/hybrid/i.test(e) ? 'Hybrid' : /physical/i.test(e) ? 'Physical' : /magic(al)? damage|magic \(/i.test(e) ? 'Magic' : /fixed/i.test(e) ? 'Fixed' : '');
const tgtOf = e => (/all (enemies|units)|whole party|entire party/i.test(e) ? 'AoE' : /(one|an|a random|random|single) (enemy|target|unit)|random enemies/i.test(e) ? 'ST' : '');
const elsOf = e => ELEMENTS.filter(x => new RegExp(`\\b${x}\\b[^.;]*?damage`, 'i').test(e)).map(x => x[0].toUpperCase() + x.slice(1)).join(', ');
function abilitiesIn(seg) {
  const list = templates(seg, 'mstable').map(t => { const f = fields(t.body); return { name: f.name, effect: f.effect, target: f.target, atk: f.atk || f.dmg, element: f.element }; });
  for (const m of seg.matchAll(/\{\|[^\n]*\n!([^\n]*\bName\b[^\n]*)\n([\s\S]*?)\n\|\}/g)) {
    const cols = m[1].split('!!').map(c => cleanWiki(c.replace(/^[^|]*\|(?!\|)/, '')).toLowerCase());
    for (const row of m[2].split(/\n\|-[^\n]*/)) {
      if (/\{\{\s*mstable/i.test(row)) continue;
      const cells = row.split(/\n\||\|\|/).slice(1).map(c => c.trim());
      const get = k => cells[cols.findIndex(c => c.startsWith(k))] || '';
      if (cleanWiki(get('name')) && cleanWiki(get('effect'))) list.push({ name: get('name'), effect: get('effect'), target: get('target'), atk: get('atk') || get('dmg'), element: get('element') });
    }
  }
  const pattern = [];
  let zone = list.length ? 'other' : 'maybe';
  let under = 0; // 1 under a heading that says when ("Preemptive strike", "Below 50% HP"): it becomes a line above its attacks
  let turns = null, col = -1; // a rotation written as a table: one column per turn
  const add = (depth, t) => { if (t && pattern.length < 48) pattern.push('  '.repeat(Math.max(0, depth)) + t); };
  for (const line of seg.split('\n')) {
    const hd = line.match(/^(=+)\s*([^=]+?)\s*\1\s*$/) || line.match(/^'''([^']+?):?'''\s*:?\s*$/);
    if (hd) {
      const t = hd[2] || hd[1]; zone = OTHER_H.test(t) ? 'other' : PATTERN_H.test(t) ? 'pattern' : /abilit|attacks?|skills|moves/i.test(t) ? 'abil' : 'other';
      under = 0; turns = null;
      if (zone === 'pattern' && /pre-?emptive|counter|\d+ ?%|threshold|phase/i.test(t)) { add(0, `${cleanWiki(t).replace(/:$/, '')}:`); under = 1; }
      continue;
    }
    if (zone === 'pattern') {
      if (/^\{\|/.test(line)) { turns = null; col = -1; continue; }
      if (/^!/.test(line) && /!!/.test(line)) { turns = line.slice(1).split('!!').map(x => cleanWiki(x)); continue; }
      if (/^\|\}/.test(line)) { turns = null; continue; }
      if (turns && /^\|\|?\s*$/.test(line)) { col++; if (turns[col]) add(1 + under, `Turn ${turns[col]}:`); continue; }
    }
    const b = line.match(/^(\*+)\s*(.+)$/);
    if (!b || zone === 'other') continue;
    const text = b[2].trim();
    if (zone === 'pattern') { add(b[1].length - 1 + under + (turns ? 2 : 0), cleanWiki(text)); continue; }
    if (b[1].length > 1) continue;
    const m = text.match(/^(?:'''(.+?)'''|\[\[(?:[^\]|]*\|)?([^\]]+)\]\]|([^:'\n[]{2,60}?))\s*(?::|\s[-–—]\s|[-–—](?=\s))\s*(.+)$/);
    const name = m && cleanWiki(m[1] || m[2] || m[3]);
    if (m && EFFECT.test(m[4]) && name && !/^(up to|acts?|attacks?|every|when|if|first|turn|on |at |below|above|after|before|\d)/i.test(name)) {
      const e = cleanWiki(m[4]);
      list.push({ name, effect: e, target: tgtOf(e), atk: atkOf(e), element: elsOf(e) });
    } else if (zone === 'abil' && pattern.length < 16) pattern.push(cleanWiki(text)); // "Attacks up to 3 times per turn"
  }
  return { list, pattern };
}

// When the wiki lists no attacks for a boss, its page's Tips / Strategy bullets often still say how it fights
// ("All of Kyros' damage attacks are physical", "counter ... will remove all buffs"). Those sentences are kept as hints,
// with what they say, so the builder can still plan; the page shows them as the wiki's tips.
const TIP = {
  phys: /physical (damage|attacks?|hits?)|(damage|attacks?)[^.]{0,30}\bphysical\b/i, mag: /magic(al)? (damage|attacks?|hits?)|(damage|attacks?)[^.]{0,30}\bmagic(al)?\b/i,
  aoe: /\b(aoe|all (units|enemies|allies|party members)|whole party|party-wide)\b/i, dispel: /remov\w* (all )?(of your |your )?buffs|dispel/i,
  death: /instant (ko|death)|\bdoom\b|one-?shot|\bko\b|\bkills? (all|the (whole )?party|everyone)/i, fixed: /fixed damage|% ?(of )?(max )?hp damage/i,
  breaks: /(decrease|reduce|lower|break)s?\s+(your |the party'?s? )?(atk|def|mag|spr)/i,
};
function tipsOf(text) {
  const lines = [];
  for (const sec of text.split(/^(?==+[^=\n]+=+\s*$)/m)) {
    if (!/^=+\s*[^=\n]*(tips|strateg|notes|guide)[^=\n]*=+/i.test(sec)) continue;
    for (const m of sec.matchAll(/^\*+\s*(.+)$/gm)) {
      const t = cleanWiki(m[1]);
      if (t.length > 20 && !/testimonial|bonus enem|golden bomb|escape\b|drops \d|currency|reddit|youtube|video/i.test(t)
        && (Object.values(TIP).some(re => re.test(t)) || (/inflict|status ailment/i.test(t) && ailsIn(t).length))) lines.push(t.slice(0, 240));
    }
  }
  if (!lines.length) return null;
  const all = lines.join(' ');
  const has = Object.fromEntries(Object.entries(TIP).map(([k, re]) => [k, re.test(all) ? 1 : 0]));
  return { lines: lines.slice(0, 8), ...has, ails: /all status ailments?/i.test(all) ? [...AILMENTS] : /inflict|status ailment/i.test(all) ? ailsIn(all) : [] };
}

/* ---------- how often each attack is used ----------
   From the wiki's attack order: "Every 5 turns", "60% HP threshold (Max 1/battle)", "Follows a repeating five turn rotation",
   "Uses 2 of the following", "50% chance", "3x Name", "Up to 8 attacks per turn", "Normal attack". Each attack gets the times
   it comes in a turn; times how hard it hits and how many units it hits (6 for the whole party), that is what the party takes
   from it. A rough estimate, for choosing between kinds of defence only: real damage depends on the boss's stats.
   -> { P: { one, all, open }, M: {...}, order: was there an order to read, top: [names], normal: [fewest, most] a turn }
      one / all: damage a turn aimed at one unit / at everybody; open: the part that ignores cover (not in one or all) */
const WORD = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, other: 2 };
const numw = s => (s == null ? 0 : +s || WORD[String(s).toLowerCase()] || 0);
const FIGHT = 10; // turns a fight is taken to last, for what happens once
const NOCOVER = /ignores? cover|(can ?not|can't|can’t) be covered/i;
export function usage(abilities, pattern) {
  const names = [...new Set(abilities.map(a => cleanWiki(a.name)).filter(n => n.length > 2))].sort((a, b) => b.length - a.length);
  const uses = new Map(), acts = [];
  let normal = 0, rot = 0;
  const kids = new Map(pattern.map((l, i) => { const d = l.search(/\S/); let n = 0; for (let j = i + 1; j < pattern.length && pattern[j].search(/\S/) > d; j++) if (pattern[j].search(/\S/) === d + 2) n++; return [i, n]; }));
  const stack = []; // [depth, times a turn its lines are used]
  pattern.forEach((l, i) => {
    const d = l.search(/\S/), t = l.trim();
    while (stack.length && stack[stack.length - 1][0] >= d) stack.pop();
    let r = stack.length ? stack[stack.length - 1][1] : 1, m;
    if ((m = t.match(/repeating (\w+)[ -]turn/i))) { rot = numw(m[1]); }
    else if (/^turns? [\d(]/i.test(t) && rot) r /= rot;
    else if (/^(under|below) \d+% ?hp/i.test(t)) r *= .5;
    else if (/^counter/i.test(t)) r *= .5;
    else if (/threshold|(at|reaching) \d+% ?hp|^\d+% ?(hp)?:?$|once\/battle|max \d+\/battle|once per battle/i.test(t)) r /= FIGHT;
    else if (/pre-?emptive|^first turn|^on turns? \d+:?$|start of (the )?battle/i.test(t)) r /= FIGHT;
    else if ((m = t.match(/^on turns? (\d+),\s*(\d+)/i))) r /= Math.max(1, +m[2] - +m[1]) * (rot ? 1 / rot : 1);
    else if ((m = t.match(/every (\d+|other|second|third|fourth|fifth|sixth|seventh|two|three|four|five|six|seven|eight)(?:st|nd|rd|th)?(?:\s*-\s*\d+)?\w* turns?/i))) r /= Math.max(1, numw(m[1]));
    else if (/^(when|once|after) .{2,60}\b(dies|die|dead|defeated|killed|destroyed)\b/i.test(t)) r /= FIGHT;
    else if (/^(when|if|once|after|while|otherwise)\b/i.test(t)) r *= .4;
    if (/\bis (still )?(alive|dead|defeated)\b/i.test(t)) r *= .5; // one of two states of the fight
    if (/readies|charges|prepares/i.test(t) && /next turn/i.test(t)) r *= .5; // a turn to ready it, a turn to use it
    if ((m = t.match(/(\d+)% chance/i)) && +m[1] < 100) r *= +m[1] / 100; else if (/chance to use|may use/i.test(t)) r *= .5;
    let forKids = r;
    if ((m = t.match(/uses? (\d+|one|two|three|four|five|six) of the following/i))) forKids = r * numw(m[1]) / Math.max(1, kids.get(i));
    else if (/uses? one of|randomly uses|one of the following/i.test(t)) forKids = r / Math.max(1, kids.get(i));
    else if ((m = t.match(/(\w+) casts? of/i)) && numw(m[1])) forKids = r * numw(m[1]);
    stack.push([d, forKids]);
    if ((m = t.match(/(?:up to |attacks? )?(\d+)(?:\s*(?:-|to)\s*(\d+))? (?:normal |regular )?(?:attacks?|actions?)[^.]{0,14}(?:per|a|each|every) turn/i)) || (m = t.match(/(?:attacks?|acts?) (?:up to )?(\d+)(?:\s*(?:-|to)\s*(\d+))? times (?:per|a|each|every) turn/i))) { acts.push(+(m[2] || m[1])); return; }
    if (/^(can|will) only use|^note\b/i.test(t)) return; // an explanation, not an attack
    if (/normal attacks?|regular attacks?|auto-?attacks?/i.test(t)) normal = Math.max(normal, r);
    let rest = t;
    for (const n of names) {
      const at = rest.toLowerCase().indexOf(n.toLowerCase());
      if (at < 0) continue;
      const before = rest.slice(0, at).match(/(\d+) ?x\s*$/i), after = rest.slice(at + n.length).match(/^\s*x ?(\d+)/i);
      uses.set(n, (uses.get(n) || 0) + r * (before ? +before[1] : after ? +after[1] : 1));
      rest = rest.slice(0, at) + ' '.repeat(n.length) + rest.slice(at + n.length);
    }
  });
  const most = Math.max(1, ...acts);
  for (const [n, v] of uses) uses.set(n, Math.min(v, acts.length ? most : 6));
  const order = [...uses.values()].reduce((a, v) => a + v, 0) > 0 || (normal > 0 && acts.length > 0);
  const out = { P: { one: 0, all: 0, open: 0 }, M: { one: 0, all: 0, open: 0 }, order, top: [], normal: null, rate: {} };
  const by = new Map();
  const put = (k, where, v, name) => { out[k][where] += v; const id = k + where + name; by.set(id, { k, where, name, v: (by.get(id)?.v || 0) + v }); };
  const twice = n => abilities.filter(a => cleanWiki(a.name) === n && /damage/i.test(a.effect)).length || 1; // one name, two strengths (before and after a change)
  let cast = 0;
  for (const a of abilities) {
    const name = cleanWiki(a.name), eff = cleanWiki(a.effect), kind = cleanWiki(a.atk || a.dmg).toLowerCase();
    const n = (order ? uses.get(name) ?? .1 : 1) / twice(name);
    out.rate[name] = n;
    cast += order ? uses.get(name) ?? 0 : 0;
    const type = /hybrid/.test(kind) ? ['P', 'M'] : /physical/.test(kind) ? ['P'] : /magic/.test(kind) ? ['M'] : [];
    if (!type.length || !/damage/i.test(eff)) continue;
    const mods = [...eff.matchAll(/damage \(([\d.]+)x/gi)].map(x => +x[1]), mod = Math.min(40, mods.length ? mods.reduce((x, y) => x + y, 0) : 2);
    const all = /aoe|all/i.test(cleanWiki(a.target)), v = n * mod * (all ? 6 : 1) / type.length;
    for (const k of type) put(k, NOCOVER.test(eff) ? 'open' : all ? 'all' : 'one', v, name);
  }
  if (normal && (acts.length || order)) {
    const lo = acts.length ? Math.min(...acts) : 2, hi = acts.length ? Math.max(...acts) : 2;
    const v = Math.max(0, ((lo + hi) / 2) * .7 - Math.min(cast, 3)) * Math.min(1, normal); // "up to": about two thirds of them; its other attacks use some
    if (v > 0) { put('P', 'one', v, 'normal attacks'); out.normal = acts.length ? [lo, hi] : null; }
  }
  for (const k of ['P', 'M']) for (const w of ['one', 'all', 'open']) out[k][w] = +out[k][w].toFixed(2);
  out.top = [...by.values()].sort((a, b) => b.v - a.v).slice(0, 8).map(x => [x.k, x.where, x.name, +x.v.toFixed(2)]);
  return out;
}
// box: the wiki's Boss Infobox text, or its fields already read (name, race, level, hp, each element and ailment, other-res),
// as tools/ffbe-eo-bosses.mjs gives them from the offline app's game tables
export function bossOf(box, abilities, pattern = [], form = '') {
  const f = typeof box === 'string' ? fields(box) : box;
  const res = {};
  for (const e of ELEMENTS) { const v = resNum(f[e]); if (v !== null) res[e] = v; }
  const ail = {};
  for (const a of AILMENTS) { const v = resNum(f[a]); if (v !== null) ail[a] = v; }
  const raceText = cleanWiki(f.race);
  const other = cleanWiki(f['other-res']);
  // buff: the biggest DEF/SPR/ATK/MAG buff it gives itself or another boss (that buff removal can take off);
  // reflect: attacks that reflect spells; magST: magic hits on one target (a magic cover tank takes those)
  const a = { phys: 0, mag: 0, hyb: 0, fixed: 0, aoe: 0, st: 0, magST: 0, els: {}, elsAoe: {}, ails: [], breaks: [], dispel: 0, death: 0, nocover: 0, buff: 0, buffStats: [], reflect: 0, n: abilities.length, list: [], pattern };
  const buffStats = new Set();
  const ails = new Set(), breaks = new Set();
  for (const af of abilities) {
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
    if (/ignores (cover|provoke)/i.test(eff)) a.nocover++;
    if (/instant (ko|death)|\bdeath\b|\bdoom\b/i.test(eff)) a.death++;
    if (a.list.length < 24) a.list.push([cleanWiki(af.name), eff.slice(0, 200), tgt.toUpperCase(), cleanWiki(af.atk || af.dmg), cleanWiki(af.element)]);
  }
  a.ails = [...ails];
  a.breaks = [...breaks];
  a.buffStats = [...buffStats];
  a.use = usage(abilities, pattern);
  // how much of what the boss deals comes in each element, for the gear's elemental resistance: each damaging attack counts
  // by how often it comes (use.rate) times how hard it hits (its damage multipliers, 2 when none is given), apart for attacks
  // on one unit and on everybody: elW.fire = [one, all], dmgW = the same over every damaging attack (reported 2026-12-14)
  a.elW = {}; a.dmgW = [0, 0];
  for (const af of abilities) {
    const eff = cleanWiki(af.effect), kind = cleanWiki(af.atk || af.dmg).toLowerCase(), tgt = cleanWiki(af.target).toLowerCase();
    if (!(/physical|magic|hybrid|fixed/.test(kind) || /damage/i.test(eff)) || (/\bally\b|allies|self|caster|field/.test(tgt) && !/aoe|\bst\b/.test(tgt))) continue;
    const mods = [...eff.matchAll(/damage \(([\d.]+)x/gi)].map(x => +x[1]), mod = Math.min(40, mods.length ? mods.reduce((x, y) => x + y, 0) : 2);
    const v = (a.use.rate[cleanWiki(af.name)] ?? 1) * mod, w = /aoe|all/.test(tgt) ? 1 : 0;
    a.dmgW[w] += v;
    for (const e of ELEMENTS) if (new RegExp(e, 'i').test(cleanWiki(af.element))) (a.elW[e] ??= [0, 0])[w] += v;
  }
  for (const e in a.elW) a.elW[e] = a.elW[e].map(x => +x.toFixed(2));
  a.dmgW = a.dmgW.map(x => +x.toFixed(2));
  delete a.use.rate;
  return {
    name: (cleanWiki(f.name) || 'Boss') + (form ? ` (${form})` : ''), race: raceText, races: RACE_KEYS.filter(r => RACES[r].test(raceText)), level: cleanWiki(f.level),
    hp: num(String(f.hp || '').replace(/[^\d]/g, '')) || null, res, ail, other,
    // immune to every stat's break ("Immune to ATK/DEF/SPR Break. Vulnerable to MAG break." is not: before 2026-12-21 a
    // "Vulnerable" anywhere in the text read as no immunity at all)
    breakImmune: BREAK_STATS.every(k => breakResOf(other)[k] >= 100),
    abil: a,
  };
}

// each stat's break resistance from the wiki's text (0-100, 100 = immune; missing = breaks fully). The app reads the same text
// with the same rules (breakResOf in site/app/teamgear.js; the tests check they agree)
export const BREAK_STATS = ['ATK', 'DEF', 'MAG', 'SPR'];
export function breakResOf(other) {
  const out = {};
  for (const c of String(other || '').split(/\.\s|\s\/\s|;/)) {
    if (!/break/i.test(c)) continue;
    let st = (c.match(/\b(ATK|DEF|MAG|SPR)\b/gi) || []).map(x => x.toUpperCase());
    if (!st.length && /break abilities|stat breaks|all breaks/i.test(c)) st = [...BREAK_STATS];
    const pc = c.match(/(\d+)\s*%/);
    const v = /immune/i.test(c) ? 100 : /resist/i.test(c) ? Math.min(100, pc ? +pc[1] : 50) : /vulnerable|susceptible/i.test(c) ? 0 : null;
    if (v != null) for (const x of st) out[x] = v;
  }
  return out;
}

// The needs a boss group asks of a team. Weights are what the auto-pick works with; min is the level a family should reach.
export function needsFor(bosses, bonus, hasClears = false) {
  const N = [];
  const add = (n) => { const o = N.find(x => x.k === n.k && x.fam === n.fam && x.el === n.el); if (o) { o.w = Math.max(o.w, n.w); o.min = Math.max(o.min || 0, n.min || 0); if (n.why && !o.why.includes(n.why)) o.why += ` ${n.why}`; } else N.push(n); };
  const main = bosses[bosses.length - 1];
  const names = [...new Set(bosses.map(b => b.name))];
  const who = names.length > 2 ? 'The bosses' : names.join(' and ');
  // elements: weak (< 0) and resisted (>= 50), each said of the bosses it is true for. An element one boss is weak to
  // and another resists stays a weakness (with the other named), instead of both "use fire" and "avoid fire".
  const weak = {}, resist = {};
  const say = l => (l.length > 2 ? 'The bosses' : l.join(' and ')), verb = (l, one, many) => (l.length > 1 ? many : one);
  for (const b of bosses) for (const [e, v] of Object.entries(b.res)) {
    const nm = b.name.replace(/ \(.*\)$/, '');
    if (v === 'null' || v >= 50) { const r = (resist[e] ??= { v: 0, who: [] }); r.v = Math.max(r.v, v === 'null' ? 100 : v); if (!r.who.includes(nm)) r.who.push(nm); }
    else if (v < 0) { const w = (weak[e] ??= { v: 0, who: [] }); w.v = Math.min(w.v, v); if (!w.who.includes(nm)) w.who.push(nm); }
  }
  for (const [e, { v, who: l }] of Object.entries(weak).sort((x, y) => x[1].v - y[1].v).slice(0, 4))
    add({ k: 'el', el: e, w: 2 + (v <= -100 ? 1 : 0), why: `${say(l)} ${verb(l, 'takes', 'take')} ${-v}% more ${e} damage.${resist[e] ? ` (${say(resist[e].who)} ${verb(resist[e].who, 'resists', 'resist')} it.)` : ''}` });
  // (when they resist most elements, the one "non-elemental damage" need below says it instead of a row per element)
  if (Object.keys(resist).length < 4) for (const [e, { v, who: l }] of Object.entries(resist)) if (!weak[e])
    add({ k: 'avoid', el: e, w: 1.5, why: `${say(l)} ${verb(l, 'resists', 'resist')} ${e} (${v >= 100 ? 'immune or absorbs' : `${v}%`}).` });
  if (Object.keys(weak).length) add({ k: 'fam', fam: 'imperil', min: 1, w: 1, why: 'Imperil makes the weakness bigger.' });
  // resists most elements: damage with no element (or one it doesn't resist) is what lands
  if (Object.keys(resist).length >= 4) add({ k: 'neutral', w: 2, why: `${who} resist${names.length > 1 ? '' : 's'} ${Object.keys(resist).length} of the 8 elements: bring non-elemental damage and weapons with no element.` });
  // race
  const races = [...new Set(bosses.flatMap(b => b.races))];
  const raceWords = [...new Set(bosses.map(b => b.race).filter(Boolean))].join(' / ');
  if (races.length) add({ k: 'race', races, w: 1.5, why: `Race: ${raceWords}. Killers against ${races.join(' and ')} hit harder.` });
  // how they attack
  const sig = b => JSON.stringify(b.abil.list);
  const t = bosses.filter((b, i) => !b.abil.n || bosses.findIndex(x => sig(x) === sig(b)) === i).reduce((s, b) => { for (const k of ['phys', 'mag', 'hyb', 'fixed', 'aoe', 'st', 'magST', 'dispel', 'death', 'nocover', 'reflect', 'n']) s[k] = (s[k] || 0) + (b.abil[k] || 0); return s; }, {});
  const dmgN = t.phys + t.mag + t.hyb;
  if (t.n) {
    // what the party takes a turn, from how often and how hard each attack comes (usage): the bigger share asks for its cover.
    // A cover for every ally takes party-wide hits too, unless the attack ignores cover (the wiki: "bring an AoE magic cover tank")
    const us = bosses.filter(b => b.abil.n && b.abil.use).map(b => b.abil.use), sum = (k, w) => us.reduce((a, u) => a + u[k][w], 0);
    const total = ['P', 'M'].reduce((a, k) => a + sum(k, 'one') + sum(k, 'all') + sum(k, 'open'), 0) || 1, read = us.some(u => u.order);
    const normal = us.map(u => u.normal).filter(Boolean).sort((a, b) => b[1] - a[1])[0];
    for (const [k, fam, word] of [['P', 'ptank', 'physical'], ['M', 'mtank', 'magic']]) {
      const one = sum(k, 'one'), all = sum(k, 'all'), share = (one + all) / total, w = share >= 0.6 ? 3 : share >= 0.35 ? 2.5 : share >= 0.15 ? 1.5 : share >= 0.05 ? 0.8 : 0;
      if (!w) continue;
      const wide = all > one, from = [...new Set(us.flatMap(u => u.top).filter(x => x[0] === k && x[1] === (wide ? 'all' : 'one')).sort((a, b) => b[3] - a[3]).map(x => (x[2] === 'normal attacks' && normal ? `normal attacks, up to ${normal[1]} a turn` : x[2])))].slice(0, 2);
      const much = share >= 0.95 ? 'Nearly all' : `About ${Math.max(5, Math.round(share * 20) * 5)}%`;
      add({ k: 'fam', fam, min: 2, w, ...(wide ? { party: 1 } : {}), why: `${much} of the damage is ${word}${read ? ', going by its attack order' : ', going by its listed attacks'}${from.length ? ` (${from.join(', ')})` : ''}${wide ? ', most of it on the whole party: a cover for all allies takes those hits too.' : `, mostly on one unit at a time: a ${k === 'P' ? 'cover or provoke tank' : 'magic cover tank'} takes it.`}` });
    }
    if (t.aoe) {
      add({ k: 'fam', fam: 'mitig', min: 2, w: 2 + (t.aoe >= 4 ? 0.5 : 0), why: `${t.aoe} ${t.aoe === 1 ? 'attack hits' : 'attacks hit'} the whole party: mitigation lowers ${t.aoe === 1 ? 'it' : 'them'} for everyone.` });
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
    if (t.nocover) add({ k: 'fam', fam: 'mitig', min: 2, w: 2, why: `${t.nocover} of its attacks ignore cover or provoke: mitigation and healing have to take them.` });
    if (t.death) add({ k: 'fam', fam: 'raise', min: 2, w: 2, why: 'It can KO outright: bring a raise or auto-revive.' });
  } else {
    const tip = bosses.map(b => b.abil.tips).find(Boolean);
    if (tip?.phys) add({ k: 'fam', fam: 'ptank', min: 2, w: 2.5, why: 'The wiki\'s tips say it hits with physical attacks: a physical cover tank takes them.' });
    if (tip?.mag) add({ k: 'fam', fam: 'mtank', min: 2, w: 2, why: 'The wiki\'s tips say it hits with magic.' });
    if (!tip?.phys && !tip?.mag) add({ k: 'fam', fam: 'ptank', min: 2, w: 2, why: 'The wiki lists none of its attacks: a cover tank is the safe pick.' });
    add({ k: 'fam', fam: 'mitig', min: 2, w: tip?.aoe ? 2 : 1.5, why: tip?.aoe ? 'The wiki\'s tips say it hits the whole party.' : '' });
    add({ k: 'fam', fam: 'heal', min: tip?.fixed ? 3 : 2, w: tip?.fixed ? 2.5 : 1.5, why: tip?.fixed ? 'The wiki\'s tips mention fixed or % HP damage, which mitigation does not lower.' : '' });
    if (tip?.dispel) add({ k: 'fam', fam: 'buffs', min: 2, w: 2, why: 'The wiki\'s tips say it removes buffs: bring a buffer who can put them back.' });
    if (tip?.death) add({ k: 'fam', fam: 'raise', min: 2, w: 2, why: 'The wiki\'s tips say it can KO outright: bring a raise or auto-revive.' });
    if (tip?.ails?.some(a => a !== 'berserk')) add({ k: 'fam', fam: 'status', min: 2, w: 2, ails: tip.ails.filter(a => a !== 'berserk'), why: `The wiki's tips say it inflicts ${tip.ails.join(', ')}.` });
    if (tip?.breaks) add({ k: 'fam', fam: 'status', min: 1, w: 1.5, why: 'The wiki\'s tips say it lowers your stats: a debuff cleanse helps.' });
  }
  // buffs it gives itself or the other boss, that can be taken off
  const buffers = bosses.filter(b => b.abil.buff >= 50);
  if (buffers.length) {
    const top = Math.max(...buffers.map(b => b.abil.buff)), stats = [...new Set(buffers.flatMap(b => b.abil.buffStats))].join('/');
    add({ k: 'fam', fam: 'dispel', min: 2, w: top >= 300 ? 3 : 2, why: `${[...new Set(buffers.map(b => b.name))].join(' and ')} buff${buffers.length > 1 ? '' : 's'} ${stats} by up to ${top}%: remove the enemy's buffs.` });
  }
  const ails = [...new Set(bosses.flatMap(b => b.abil.ails))];
  const brk = [...new Set(bosses.flatMap(b => b.abil.breaks))];
  // (no unit cures or blocks berserk: said, not asked for)
  const cure = ails.filter(a => a !== 'berserk');
  if (cure.length) add({ k: 'fam', fam: 'status', min: 2, w: 2, ails: cure, why: `It inflicts ${ails.join(', ')}.${cure.length < ails.length ? ' No unit can stop berserk.' : ''}` });
  if (brk.length) add({ k: 'fam', fam: 'status', min: 1, w: 1.5, why: `It lowers your ${brk.join('/')}: a debuff cleanse helps.` });
  // its HP decides how much the damage side matters
  const hp = Math.max(...bosses.map(b => b.hp || 0));
  const big = hp >= 10e6;
  const immune = bosses.every(b => b.breakImmune);
  // immune to DEF and SPR breaks only: ATK / MAG breaks still lower what it deals, but no break raises the party's damage
  const noDmg = !immune && bosses.every(b => { const r = breakResOf(b.other); return r.DEF >= 100 && r.SPR >= 100; });
  add({ k: 'fam', fam: 'breaks', min: 2, w: immune ? 0.3 : noDmg ? 1 : big ? 2.5 : 1.5, why: immune ? `${who} ${names.length > 1 ? 'are' : 'is'} immune to breaks.` :
    noDmg ? `${who} can't be DEF or SPR broken: ATK / MAG breaks only lower ${names.length > 1 ? 'their' : 'its'} damage.` : big ? `${main.name} has ${hp.toLocaleString('en-US')} HP: breaks raise every hit.` : 'Breaks lower its damage and raise yours.' });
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
// a name's unit records, the event's own server first (a Global event links Global Xon, not the Japan record)
function unitIds(name, byName, nv = false, jp = false) {
  let ids = byName.get(name.trim().toLowerCase()) || [];
  if (nv) { const v = ids.filter(x => x.nv); if (v.length) ids = v; } else { const non = ids.filter(x => !x.nvOnly); if (non.length) ids = non; }
  const mine = x => (x.server === (jp ? 'JP' : 'GL') ? 0 : 1);
  return [...ids].sort((a, b) => mine(a) - mine(b)).map(x => x.id);
}
// The "Videos" tables: | user | description | units ("[[A]] x2, [[B]], Friend: [[C]]") | [url YouTube]
// the nearest heading above a position, for labelling a clear-video table ("Videos (ELT)" -> "ELT")
function headingBefore(text, pos) {
  const hs = [...text.slice(0, pos).matchAll(/^(=+)\s*([^=\n]+?)\s*\1\s*$/gm)];
  return hs.length ? cleanWiki(hs[hs.length - 1][2]) : '';
}
function clearsIn(text, title, byName, jp = false) {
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
      const names = s => [...String(s || '').matchAll(/\[\[([^\]|#]+)(?:\|[^\]]*)?\]\]\s*(?:\(?\s*(NV)\b)?/gi)].map(m => ({ name: m[1].trim(), ids: unitIds(m[1], byName, !!m[2], jp) }));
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
function strategyIn(text, byName, jp = false) {
  const m = text.match(/^(=+)\s*Strateg(?:y|ies)\s*\1\s*$/m);
  if (!m) return { lines: [], units: [] };
  const rest = text.slice(m.index + m[0].length);
  const stop = rest.search(new RegExp(`^={2,${m[1].length}}[^=]`, 'm'));
  const sec = stop >= 0 ? rest.slice(0, stop) : rest;
  const lines = sec.split('\n').filter(l => /^\*/.test(l)).map(l => ({ d: l.match(/^\*+/)[0].length, t: cleanWiki(l.replace(/^\*+\s*/, '')).replace(/'''?/g, '') })).filter(x => x.t).slice(0, 16).map(x => (x.d > 1 ? '· ' : '') + x.t.slice(0, 300));
  const units = [...new Set([...sec.matchAll(/\[\[([^\]|#]+)(?:\|[^\]]*)?\]\]/g)].flatMap(x => unitIds(x[1], byName, false, jp)))];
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

// wiki: today's text of every event page (the build cache in tools/cache/wiki is from 2026-11-30), plus the pages an
// event without boss boxes points to for its fights ("Main article: [[Scorn of Tiamat]]"). Written to
// tools/cache/wiki/team-events-wiki.json; buildEvents prefers it to the older caches. Low rate, one request per 50 pages.
const FRESH = path.join(CACHE, 'wiki', 'team-events-wiki.json');
const WIKI = 'https://exvius.fandom.com/api.php';
const UA = 'ffbe-companion-data-build/1.0 (fan reference site; low request rate)';
const wikiGet = async q => {
  for (let i = 1; ; i++) {
    try { const r = await fetch(`${WIKI}?${new URLSearchParams({ format: 'json', ...q })}`, { headers: { 'User-Agent': UA } }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return await r.json(); }
    catch (e) { if (i >= 4) throw e; await new Promise(r => setTimeout(r, 1500 * i)); }
  }
};
async function wikiFetch(titles) {
  const out = {}, alias = {};
  for (let i = 0; i < titles.length; i += 50) {
    const j = await wikiGet({ action: 'query', prop: 'revisions', rvprop: 'content|timestamp', rvslots: 'main', redirects: '1', titles: titles.slice(i, i + 50).join('|') });
    for (const n of [...(j.query?.normalized || []), ...(j.query?.redirects || [])]) alias[n.from] = n.to;
    for (const p of Object.values(j.query?.pages || {})) if (p.revisions) out[p.title] = { text: p.revisions[0].slots.main['*'], at: p.revisions[0].timestamp };
    if (i % 500 === 0) log('wiki', `${Math.min(i + 50, titles.length)}/${titles.length}`);
    await new Promise(r => setTimeout(r, 350));
  }
  for (const t of titles) { let r = t, n = 0; while (alias[r] && n++ < 3) r = alias[r]; if (r !== t && out[r]) out[t] = out[r]; }
  return out;
}
async function category(cat) {
  const titles = []; let cont = {};
  do { const j = await wikiGet({ action: 'query', list: 'categorymembers', cmtitle: `Category:${cat}`, cmlimit: '500', cmtype: 'page', ...cont }); titles.push(...j.query.categorymembers.map(m => m.title)); cont = j.continue || null; } while (cont);
  return titles;
}
const linkedFights = text => /\{\{\s*Boss Infobox/i.test(text) ? [] : [...new Set([...text.matchAll(/(?:Main article|See)\s*:?\s*'*\s*\[\[([^\]|#]+)/gi)].map(m => m[1].trim())
  .filter(t => !/^(Talk|Category|File|User):|^Mechanics$|\/Story$/i.test(t)))];
async function wiki() {
  const ix = await readJson(path.join(DATA, 'events-index.json'));
  const titles = new Set([...(await category('Events')), ...(await category('Clash of Wills')), ...(await category('Events/JP'))]);
  for (const [key, r] of Object.entries(ix.rows)) titles.add((await readJson(path.join(DATA, 'events', `${key}.json`)).catch(() => null))?.wikiTitle || r[0]);
  log('wiki: event pages', titles.size);
  const pages = await wikiFetch([...titles]);
  const more = [...new Set(Object.values(pages).flatMap(p => linkedFights(p.text)))].filter(t => !pages[t]);
  log('wiki: pages they point to for their fights', more.length);
  Object.assign(pages, await wikiFetch(more));
  await writeJson(FRESH, { fetched: new Date().toISOString(), pages });
  log(`wiki: ${Object.keys(pages).length} pages saved`);
}

/* An event page's battles, strategy and clear teams, for the event page (data/battles/<key>.json):
   battles: [{ label, energy, waves, gil, exp, rank, boss, clear: [reward], missions: [[text, [reward]]] }] from each
   {{Battle Infobox}}; strategy: the Strategy / Tips / Guide bullets; teams: [[who, what, [[unit name, id|null, friend]]]]
   from the clear-video table. A reward is [name, count, kind ('i' item, 'u' unit, 'l' lapis, '' unknown), id, icon, rarity];
   a team unit is [name, id, icon, friend]. Icons are stored so the event page needs no big index. */
function battlesOf(text, look) {
  // templates ({{Item|X|n}}, {{Lapis|n}}, {{Ability|X|n}} = materia, {{Karma|n}}...) and plain links ([[King Metal
  // Minituar]]), each with a count inside or after it ("(2)", "x3"); {{Rarity|4}} [[Trust Moogle]] is a unit at that rarity
  const reward = v => {
    const out = [];
    let rar = null;
    for (const m of String(v || '').matchAll(/\{\{\s*([^|}]+?)\s*(?:\|([^}]*))?\}\}|\[\[([^\]|#]+)(?:\|[^\]]*)?\]\]/g)) {
      const after = v.slice(m.index + m[0].length).match(/^\s*(?:\(([\d,]+)\)|[x×]\s*([\d,]+))/i), cnt = after ? num(after[1] || after[2]) : 0;
      if (m[3]) { // a link: a unit, else an item
        const name = m[3].trim();
        out.push(look.unitId(name) ? look.unit(name, rar) : look.item(name, cnt || 1)); rar = null; continue;
      }
      const t = m[1].trim().toLowerCase(), args = (m[2] || '').split('|').map(x => x.trim());
      if (t === 'rarity') { rar = args[0]; continue; }
      if (t === 'lapis') out.push(['Lapis', num(args[0]) || cnt || 1, 'l', null, '']);
      else if (/^(item|currency|ability|materia|equip)$/.test(t)) out.push(look.item(args[0], num(args[1] || 0) || cnt || 1));
      else if (!/^(icon|sprite|tip|\?)$/.test(t)) out.push(look.item(m[1].trim(), num(args[0] || 0) || cnt || 1));
    }
    if (!out.length && cleanWiki(v) && !/^[-–—?]+$/.test(cleanWiki(v))) out.push([cleanWiki(v), 1, '']);
    return out;
  };
  const tabs = [...text.matchAll(/<tabber>[\s\S]*?<\/tabber>/gi)].map(m => ({ s: m.index, e: m.index + m[0].length }));
  const battles = templates(text, 'Battle Infobox').map(b => {
    const f = fields(b.body), tab = tabs.find(t => t.s < b.start && b.end <= t.e);
    const tabName = tab ? (text.slice(tab.s, b.start).match(/(?:^|\|-\||<tabber>)\s*([^=\n|<>]{1,40}?)=\s*(?:<onlyinclude>)?\s*$/)?.[1] || '').trim() : '';
    const head = [...text.slice(0, b.start).matchAll(/^(=+)\s*([^=\n]+?)\s*\1\s*$/gm)].pop()?.[2] || '';
    const label = cleanWiki(f.difficulty) || tabName || (/^battle info|^treasure map/i.test(cleanWiki(head)) ? '' : cleanWiki(head));
    const missions = [];
    for (let i = 1; i <= 12; i++) if (cleanWiki(f[`mission-${i}`])) missions.push([cleanWiki(f[`mission-${i}`]), reward(f[`reward-${i}`])]);
    return { label, energy: num(f.energy) || null, waves: num(f.battle) || null, gil: num(f.gil) || null, exp: num(f['unit-exp']) || null, rank: num(f['rank-exp']) || null,
      boss: cleanWiki(f.boss) || null, clear: reward(f['clear-bonus']), missions };
  });
  const strategy = [];
  for (const sec of text.split(/^(?==+[^=\n]+=+\s*$)/m)) {
    const hd = sec.match(/^=+\s*([^=\n]+?)\s*=+/)?.[1] || '';
    if (!/strateg|tips|guide/i.test(hd) || /^boss/i.test(hd)) continue;
    for (const m of sec.matchAll(/^(\*+)\s*(.+)$/gm)) {
      const t = cleanWiki(m[2]);
      if (/^\s*\[https?:\/\/[^\]]*\]\s*\.?\s*$/.test(m[2])) continue; // only a link to another site: nothing to read here
      if (t && !/testimonial|^see talk/i.test(t) && strategy.length < 30) strategy.push((m[1].length > 1 ? '  ' : '') + t.slice(0, 400));
    }
  }
  const teams = [];
  for (const m of text.matchAll(/\{\|[^\n]*\n!([^\n]*\bUnits\b[^\n]*)\n([\s\S]*?)\n\|\}/g)) {
    const cols = m[1].split('!!').map(c => cleanWiki(c.replace(/^[^|]*\|(?!\|)/, '')).toLowerCase());
    for (const row of m[2].split(/\n\|-[^\n]*/)) {
      const cells = row.split(/\n\|/).slice(1).map(c => c.trim());
      const get = k => cells[cols.findIndex(c => c.startsWith(k))] || '';
      const u = get('units');
      const units = [...u.matchAll(/(Friend:\s*)?\[\[([^\]|#]+)(?:\|[^\]]*)?\]\]/gi)].map(x => { const id = look.unitId(x[2].trim()); return [x[2].trim(), id, id ? look.unitIcon(id) : '', x[1] ? 1 : 0]; });
      if (units.length && teams.length < 25) teams.push([cleanWiki(get('user')), cleanWiki(get('desc')).replace(/^\|\s*/, ''), units]);
    }
  }
  return battles.length || strategy.length || teams.length ? { battles, strategy, teams } : null;
}
const hpOfBox = box => num(String(fields(box).hp || '').replace(/[^\d]/g, '')) || 0;
// The battles' missions, read for the Team Builder: { t: text, b: [battle labels], k: kind, ... }. Kinds:
//   max (n, co: companion counted) / min: party size; turns (n); lb (n) / nolb; noko; items; nomagic (school: when only
//   one school is barred; the app can't tell spell schools apart, so every spell is left out); spell: cast magic;
//   has (ids, what): a unit with an ability ("Use Waterga") or a magic school ("Use white magic"); only (origin, co):
//   units from one game; deal (el): damage of an element; cat / chain / esper / other: shown, not checked. "Complete the quest" and "No continues" are left out.
export function missionsOf(bat, M) {
  const out = [];
  for (const b of bat?.battles || []) for (const [t0] of b.missions || []) {
    const t = cleanWiki(t0).trim();
    if (!t || /^(complete|clear) the (quest|battle|stage)$|^no (continues?|escapes?)$/i.test(t)) continue;
    let o = out.find(x => x.t === t);
    if (o) { if (b.label && !o.b.includes(b.label)) o.b.push(b.label); continue; }
    o = { t, b: b.label ? [b.label] : [] };
    let m;
    const co = /companion included/i.test(t);
    if ((m = t.match(/^party of (\d+) or less/i))) Object.assign(o, { k: 'max', n: +m[1], co });
    else if ((m = t.match(/^party of (\d+) or more/i))) Object.assign(o, { k: 'min', n: +m[1], co });
    else if (/\bturns? or (?:more|longer)\b|\bat least \d+ turns?/i.test(t)) o.k = 'other'; // a minimum, not a limit: shown, not checked
    else if ((m = t.match(/^clear (?:with)?in (\d+) turns?|^defeat .+? (?:with)?in (?:within )?(\d+) turns?/i))) Object.assign(o, { k: 'turns', n: +(m[1] || m[2]) });
    else if ((m = t.match(/^use (?:a|(\d+) or more) limit bursts?$/i))) Object.assign(o, { k: 'lb', n: +(m[1] || 1) });
    else if (/^(?:no|don't use) limit bursts?/i.test(t)) o.k = 'nolb';
    else if (/^clear without (?:an ally|any allies|a unit)(?: being)? k\.?o/i.test(t)) o.k = 'noko';
    else if (/^use no more than \d+ limit bursts?/i.test(t)) o.k = 'other';
    else if (/^no items?$|^use no more than \d+ items?/i.test(t)) o.k = 'items';
    else if ((m = t.match(/^deal (fire|ice|lightning|water|wind|earth|light|dark) damage/i))) Object.assign(o, { k: 'deal', el: m[1].toLowerCase() });
    else if (/^no (?:recovery|healing) magic$/i.test(t)) Object.assign(o, { k: 'nomagic', school: 'Recovery' });
    else if ((m = t.match(/^no (?:(white|black|green|blue) )?magic$/i))) Object.assign(o, { k: 'nomagic', ...(m[1] ? { school: cap(m[1]) } : {}) });
    else if ((m = t.match(/^use (white|black|green|blue) magic/i))) { const ids = M.school[cap(m[1])] || []; Object.assign(o, ids.length ? { k: 'has', what: `${cap(m[1])} magic`, ids } : { k: 'other' }); }
    else if (/^use magic\b/i.test(t)) o.k = 'spell';
    else if ((m = t.match(/^clear with only (.+?) category units/i))) { const org = M.origins.get(m[1].toLowerCase()); Object.assign(o, org ? { k: 'only', origin: org, co } : { k: 'cat' }); }
    else if (/chain/i.test(t)) o.k = 'chain';
    else if (/esper/i.test(t)) o.k = 'esper';
    else if ((m = t.match(/^use (?:the )?(.+?)(?: \d+ or more times)?$/i))) { const ids = M.skill.get(m[1].toLowerCase()) || []; Object.assign(o, ids.length ? { k: 'has', what: m[1], ids: ids.slice(0, 400) } : { k: 'other' }); }
    else o.k = 'other';
    out.push(o);
  }
  return out;
}
const cap = s => s[0].toUpperCase() + s.slice(1).toLowerCase();
// for missions: ability and limit burst names -> unit ids, magic school -> units that can cast it, origin names
export async function missionIndex(uidx) {
  const skill = new Map(), school = {}, origins = new Map();
  const oi = uidx.fields.indexOf('origin');
  for (const [id, r] of Object.entries(uidx.rows)) {
    if (r[oi]) origins.set(String(r[oi]).toLowerCase(), r[oi]);
    const d = await readJson(path.join(DATA, 'units', `${id}.json`)).catch(() => null);
    if (!d) continue;
    const names = new Set([...(d.skills || []).map(x => x.name), ...(Array.isArray(d.lbs) ? d.lbs : Object.values(d.lbs || {})).map(x => x?.name), d.lb?.name].filter(Boolean).map(x => String(x).toLowerCase()));
    for (const n of names) { if (!skill.has(n)) skill.set(n, []); skill.get(n).push(id); }
    for (const [sc, lv] of Object.entries(d.kit?.magic || {})) if (lv > 0) (school[sc] ??= []).push(id);
  }
  return { skill, school, origins };
}
async function buildEvents() {
  const [ix, wikiGl, wikiJp, uidx, fresh] = await Promise.all([readJson(path.join(DATA, 'events-index.json')), readJson(path.join(CACHE, 'wiki', 'events.json')),
    readJson(path.join(CACHE, 'wiki', 'events-jp.json')).catch(() => ({})), readJson(path.join(DATA, 'units.json')), readJson(FRESH).catch(() => ({ pages: {} }))]);
  log(fresh.fetched ? `events: wiki text fetched ${fresh.fetched.slice(0, 10)}` : 'events: no fresh wiki fetch (run "wiki" first); using the build cache');
  const page = t => fresh.pages[t]?.text ?? wikiGl[t] ?? wikiJp[t];
  const byName = new Map();
  const at = k => uidx.fields.indexOf(k);
  for (const [id, r] of Object.entries(uidx.rows)) {
    const k = String(r[at('name')]).toLowerCase();
    if (!byName.has(k)) byName.set(k, []);
    byName.get(k).push({ id, nv: r[at('rarity')] === 'NV' || String(r[at('maxRarity')]).startsWith('NV'), nvOnly: r[at('rarity')] === 'NV', server: r[at('server')] });
  }
  // name -> record, for event rewards and clear teams (Global first; a unit's Brave Shift form never stands for it)
  const items = await readJson(path.join(DATA, 'items.json')), iAt = k => items.fields.indexOf(k), itemByName = new Map();
  for (const [key, r] of Object.entries(items.rows).sort((a, b) => (a[1][iAt('server')] === 'GL' ? 0 : 1) - (b[1][iAt('server')] === 'GL' ? 0 : 1))) {
    const k = String(r[iAt('name')]).toLowerCase(); if (!itemByName.has(k)) itemByName.set(k, key);
  }
  // name -> unit id, one map per server: a Global event's rewards and clear teams link the Global record of a unit the
  // game data holds twice (Xon: Japan 100014604, Global 302001504), a Japan event the Japan one
  const unitByName = { GL: new Map(), JP: new Map() };
  for (const sv of ['GL', 'JP']) {
    const ordered = Object.entries(uidx.rows).sort((a, b) => (a[1][at('server')] === sv ? 0 : 1) - (b[1][at('server')] === sv ? 0 : 1));
    for (const [id, r] of ordered) { const k = String(r[at('name')]).toLowerCase(); if (!uidx.shiftOf?.[id] && !unitByName[sv].has(k)) unitByName[sv].set(k, id); }
  }
  let evServer = 'GL';
  const look = {
    item: (name, n) => { const key = itemByName.get(String(name || '').toLowerCase()); return key ? [items.rows[key][iAt('name')], n, 'i', key, items.rows[key][iAt('icon')] || ''] : [cleanWiki(name), n, '']; },
    unitId: name => unitByName[evServer].get(name.toLowerCase()) || null,
    unitIcon: id => uidx.rows[id][at('icon')] || '',
    unit: (name, r) => { const id = unitByName[evServer].get(name.toLowerCase()); return [name, 1, id ? 'u' : '', id || null, id ? uidx.rows[id][at('icon')] || '' : '', r || null]; },
  };
  await fs.mkdir(path.join(DATA, 'battles'), { recursive: true });
  const MI = await missionIndex(uidx);
  const battleKeys = new Set();
  // pass 1: every boss box with the attacks written under it
  const events = [], library = new Map(); // boss name -> [{ key, title, list, pattern }] for bosses the wiki lists twice
  for (const [key, r] of Object.entries(ix.rows)) {
    const ev = await readJson(path.join(DATA, 'events', `${key}.json`)).catch(() => null);
    const title = ev?.wikiTitle || r[0];
    const text = page(title);
    if (!text) continue;
    evServer = r[1] === 'JP' ? 'JP' : 'GL';
    const bat = battlesOf(text, look);
    if (bat) { await writeJson(path.join(DATA, 'battles', `${key}.json`), bat); battleKeys.add(key); }
    const missions = missionsOf(bat, MI);
    const bonus = bonusUnits(text, byName);
    const sources = [[text, ''], ...linkedFights(text).map(t => [page(t), t]).filter(([x]) => x && /\{\{\s*Boss Infobox/i.test(x))];
    const groups = [];
    for (const [src, from] of sources) {
      const boxes = templates(src, 'Boss Infobox');
      const names = new Set(boxes.map(b => cleanWiki(fields(b.body).name).toLowerCase()));
      const tabs = [...src.matchAll(/<tabber>[\s\S]*?<\/tabber>/gi)].map(m => ({ s: m.index, e: m.index + m[0].length }));
      boxes.forEach(b => {
        // a box inside <tabber> (Base / Broken forms of one boss) owns what follows the whole tabber
        const tab = tabs.find(t => t.s < b.start && b.end <= t.e);
        const from0 = tab ? tab.e : b.end;
        const next = boxes.find(x => x.start >= from0)?.start ?? src.length;
        const h2 = src.slice(from0).search(/\n==[^=]/);
        const seg = src.slice(from0, Math.min(next, h2 >= 0 ? from0 + h2 : src.length));
        const form = tab ? (src.slice(tab.s, b.start).match(/(?:^|\|-\|)\s*([^=\n|<>]{1,30}?)=\s*$/)?.[1] || '').trim() : '';
        const label = [from, groupLabel(src, b.start, names)].filter(Boolean).join(': ') || 'Boss';
        let g = groups.find(x => x.label === label);
        if (!g) groups.push(g = { label, raw: [] });
        const abil = abilitiesIn(seg);
        g.raw.push({ box: b.body, abil, form: /^(base|normal|default)$/i.test(form) ? '' : form });
        const name = cleanWiki(fields(b.body).name).toLowerCase();
        if (abil.list.length) { if (!library.has(name)) library.set(name, []); library.get(name).push({ key, title: r[0], label, hp: hpOfBox(b.body), ...abil }); }
      });
    }
    if (!groups.length && !bonus.length) continue;
    events.push({ key, r, title, groups, bonus, missions });
  }
  // pass 2: a boss with no attacks listed takes them from where the wiki lists the same boss: another difficulty on the
  // same page, a rerun, the Japan page; said on the page, with a link to that event
  const base = t => t.replace(/\/JP$|\s*\((?:Update|Rerun|JP)\)$/i, '').trim();
  await fs.mkdir(path.join(DATA, 'team-events'), { recursive: true });
  const rows = {};
  const n = { boss: 0, listed: 0, borrowed: 0, tips: 0, none: 0, pattern: 0, bonus: 0, linked: 0, clears: 0 };
  for (const { key, r, title, groups: raw, bonus, missions } of events) {
    const text = page(title);
    let tips;
    const groups = raw.map(g => ({ label: g.label, bosses: g.raw.map(({ box, abil, form }) => {
      let use = abil, from = null;
      if (!abil.list.length) {
        const cands = library.get(cleanWiki(fields(box).name).toLowerCase()) || [];
        // the same page's other difficulty first, then the same event (rerun, Japan page, update); else the same name with HP within 10x, so a common name
        // ("Behemoth", "Captain") doesn't lend another monster's attacks
        const hp = hpOfBox(box), nm = cleanWiki(fields(box).name);
        const near = c => (hp && c.hp ? Math.abs(Math.log10(hp / c.hp)) <= 1 : /\s/.test(nm)); // no HP to compare: only a two-word name
        const pick = cands.find(c => c.key === key) || cands.find(c => base(c.title) === base(r[0])) || cands.filter(near).sort((x, y) => y.list.length - x.list.length)[0];
        if (pick) { use = { list: pick.list, pattern: abil.pattern.length ? abil.pattern : pick.pattern }; from = [pick.key, pick.title, pick.label]; }
      }
      const boss = bossOf(box, use.list, use.pattern, form);
      if (from) boss.abil.from = from;
      else if (!use.list.length && (tips ??= tipsOf(text) || false)) boss.abil.tips = tips;
      n.boss++; if (abil.list.length) n.listed++; else if (from) n.borrowed++; else if (boss.abil.tips) n.tips++; else n.none++; if (use.pattern.length) n.pattern++;
      return boss;
    }) }));
    // the wiki's clear videos and strategy notes: shown under the event, and their units are a need of their own
    const jp = r[1] === 'JP', clears = clearsIn(text, title, byName, jp), strategy = strategyIn(text, byName, jp);
    for (const g of groups) g.needs = needsFor(g.bosses, bonus, clears.length + strategy.units.length > 0);
    if (bonus.length) n.bonus++;
    if (clears.length) n.clears++;
    if (raw.some(g => g.label.includes(': ') && page(g.label.split(': ')[0]))) n.linked++;
    await writeJson(path.join(DATA, 'team-events', `${key}.json`), { key, title: r[0], wiki: title, groups, bonus,
      ...(clears.length ? { clears } : {}), ...(strategy.lines.length ? { strategy: strategy.lines } : {}), ...(strategy.units.length ? { strategyUnits: strategy.units } : {}), ...(missions.length ? { missions } : {}) });
    const races = [...new Set(groups.flatMap(g => g.bosses.flatMap(b => b.races)))];
    const weak = [...new Set(groups.flatMap(g => g.bosses.flatMap(b => Object.entries(b.res).filter(([, v]) => typeof v === 'number' && v < 0).map(([e]) => e))))];
    rows[key] = [r[0], r[1], r[3], r[5], groups.length, groups.reduce((m, g) => m + g.bosses.length, 0), bonus.length, weak.join(','), races.join(','), groups.map(g => g.label).join('|')];
  }
  for (const f of await fs.readdir(path.join(DATA, 'battles'))) if (!battleKeys.has(f.replace(/\.json$/, ''))) await fs.unlink(path.join(DATA, 'battles', f));
  log(`battles: ${battleKeys.size} event pages with battles, strategy or clear teams (data/battles)`);
  // an event whose boss data went away leaves no stale file behind
  // events built from the offline app's game tables (eo-<area>, tools/ffbe-eo-bosses.mjs build) are kept as they are
  const old = await readJson(path.join(DATA, 'team-events.json')).catch(() => ({ rows: {} }));
  for (const [k, r] of Object.entries(old.rows)) if (k.startsWith('eo-')) rows[k] = r;
  for (const f of await fs.readdir(path.join(DATA, 'team-events'))) if (f.startsWith('q-')) await fs.unlink(path.join(DATA, 'team-events', f)); // partyRules makes them again
  for (const f of await fs.readdir(path.join(DATA, 'team-events'))) if (!rows[f.replace(/\.json$/, '')]) await fs.unlink(path.join(DATA, 'team-events', f));
  await writeJson(path.join(DATA, 'team-events.json'), {
    about: TE_ABOUT,
    fields: TE_FIELDS, rows,
  });
  await partyRules();
  log(`events: ${Object.keys(rows).length} with boss data (${n.linked} via linked pages), ${n.boss} bosses: ${n.listed} with attacks on their page, ${n.borrowed} borrowed from another page, ${n.tips} read from the page's tips, ${n.none} with nothing on the wiki; ${n.pattern} with an attack pattern; ${n.bonus} with bonus units, ${n.clears} with clears`);
}

/* ---------- party rules (the other version of the companion's way, 2026-12-19) ----------
   Each fight gets the game's rule for who may join (data/party-rules.json, built there from the game's rule tables):
   on a wiki event by the difficulty its label names, or the one rule all the event's quests share; a rule no listed
   fight carries becomes a fight of its own. eo-<area> events carry theirs from tools/ffbe-eo-bosses.mjs. Then
   q-<area>: every other quest place with a rule (★3 only colosseum, Dark Visions, fragment quests). Safe to run again:
   node tools/ffbe-team.mjs rules */
const words = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const DIFF = { beg: 'bgn', beginner: 'bgn', intermediate: 'int', advanced: 'adv', professional: 'pro', elite: 'elt', legend: 'lgd', exploration: 'exp' };
const tokens = s => new Set(words(s).split(' ').map(x => DIFF[x] || x).filter(x => x !== 'lv' && x !== 'lvl' && x !== 'level'));
export async function partyRules() {
  const PR = await readJson(path.join(DATA, 'party-rules.json')).catch(() => null);
  if (!PR) return;
  const te = await readJson(path.join(DATA, 'team-events.json')), rows = te.rows;
  const E = (await readJson(path.join(DATA, 'offline', 'events.json'))).events, n = { wiki: 0, extra: 0, eo: 0, q: 0 };
  for (const k of Object.keys(rows)) if (k.startsWith('q-')) { delete rows[k]; await fs.unlink(path.join(DATA, 'team-events', `${k}.json`)).catch(() => {}); }
  const nBattles = async a => (await readJson(path.join(DATA, 'offline', 'events', `${a}.json`)).catch(() => null))?.battles?.length || 0;
  const areaOfKey = new Map(); for (const e of E) if (e.key) (areaOfKey.get(e.key) || areaOfKey.set(e.key, []).get(e.key)).push(String(e.area));
  const ruled = new Set();
  for (const [key, row] of Object.entries(rows)) {
    if (key.startsWith('eo-')) { const a = key.slice(3); if (PR.areas[a]) ruled.add(a); row[10] = (await readJson(path.join(DATA, 'team-events', `${key}.json`))).groups.some(g => g.rule) ? 1 : 0; continue; }
    const areas = areaOfKey.get(key) || [], ms = areas.flatMap(a => (PR.areas[a] ? (ruled.add(a), PR.areas[a]) : []));
    if (!ms.length) { row[10] = 0; continue; }
    let total = 0; for (const a of areas) total += await nBattles(a);
    const file = path.join(DATA, 'team-events', `${key}.json`), d = await readJson(file);
    const ids = [...new Set(ms.map(m => m[2]))], covered = new Set(d.groups.map(g => g.rule).filter(Boolean));
    for (const g of d.groups) {
      if (g.rule) continue;
      const want = [...tokens(g.label)].filter(t => /^(bgn|int|adv|pro|elt|lgd|hard|normal|easy|chaos|ex\d*|\d+)$/.test(t));
      const hit = want.length ? ms.filter(m => want.every(t => tokens(m[1]).has(t))) : [];
      const of = hit.length ? [...new Set(hit.map(m => m[2]))] : ids.length === 1 && (!total || ms.length >= total) ? ids : [];
      if (of.length === 1) { g.rule = of[0]; covered.add(of[0]); }
    }
    for (const id of ids) if (!covered.has(id)) { const q = ms.filter(m => m[2] === id); d.groups.push({ label: q.length > 1 ? `${q[0][1]} and ${q.length - 1} more` : q[0][1], bosses: [], needs: [], rule: id }); n.extra++; }
    await writeJson(file, d); row[4] = d.groups.length; row[9] = d.groups.map(g => g.label).join('|'); row[10] = d.groups.some(g => g.rule) ? 1 : 0; n.wiki++;
  }
  for (const [a, ms] of Object.entries(PR.areas)) {
    if (ruled.has(a)) continue;
    const by = new Map(); for (const m of ms) (by.get(m[2]) || by.set(m[2], []).get(m[2])).push(m[1]);
    const groups = [...by].map(([id, q]) => ({ label: `${q[0]}${new Set(q).size > 1 ? ` and ${new Set(q).size - 1} more` : ''}`, bosses: [], needs: [], rule: id })), title = String(PR.areaNames[a] || ms[0][1]).replace(/\bAbys\b/, 'Abyss');
    await writeJson(path.join(DATA, 'team-events', `q-${a}.json`), { key: `q-${a}`, title, wiki: '', groups, bonus: [] });
    rows[`q-${a}`] = [title, '', '', '', groups.length, 0, 0, '', '', groups.map(g => g.label).join('|'), 1];
    n.q++;
  }
  for (const r of Object.values(rows)) r[10] ??= 0;
  te.about = TE_ABOUT; te.fields = TE_FIELDS;
  await writeJson(path.join(DATA, 'team-events.json'), te);
  log(`party rules: on ${n.wiki} wiki events (${n.extra} as a quest of their own), ${n.q} other quest places`);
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

/* =========================================================
   gear: data/team-gear.json, Global equipment and materia read for the Team Builder's Equipment section
   ========================================================= */
// One row per item: name, type, slot (Weapon / Shield / Head / Body / Accessory / Materia), icon, release date (and whether it is
// estimated), base stats [HP, MP, ATK, DEF, MAG, SPR], weapon elements, effects (a key:value string, below), the units that may
// equip it (exclusive gear: name keys) and flags (2 = two-handed, u = unique materia: flagged so, or its text says "Not
// stackable", d = lets the unit dual wield).
// Effect keys, read from the item's passive lines (actives it grants, "for one turn" buffs and conditions the app can't check
// are left out):
//   pHP..pSPR: +% stats · fATK..: flat stats from passives · dATK/dMAG/dDEF/dSPR: equipment stats when single wielding (TDH; DATK.. when it also asks for no shield)
//   wATK/wMAG: when dual wielding · c~T.Sword~pATK: an effect with a condition (gearEffects) · kP~Humans / kM~Humans: physical / magic killers
//   r~fire: element resistance · a~poison: status resistance · evP / evM: evade · lbf: LB fill rate % · lbt: LB per turn
//   lbd: LB damage % · mpr: MP per turn % · tgt: chance of being targeted (+ draws attacks, − avoids them)
//   jmp: jump damage % (jumps:1 on a form that has a jump) · crit · mpc: MP cost cut % · chm / chs: chain cap / chain speed % · ctr: counter % · guts: chance to survive a fatal hit · au~protect: starts the battle with it
// Release dates: an item's first Global event (as a reward, shop item or mission), or the release of the unit it is the trust
// reward of; items with neither take the earliest dated item after them in the same id series (ids run roughly in release order).
const GEAR_STATS = ['HP', 'MP', 'ATK', 'DEF', 'MAG', 'SPR'];
const GEAR_RACES = ['Aquatics', 'Avians', 'Beasts', 'Demons', 'Dragons', 'Fairies', 'Humans', 'Insects', 'Machinas', 'Plants', 'Reapers', 'Stones', 'Spirits'];
const WEAPON_WORD = { dagger: 'Short Sword', 'short sword': 'Short Sword', sword: 'Sword', 'great sword': 'Great Sword', katana: 'Katana', staff: 'Staff', rod: 'Rod',
  bow: 'Bow', axe: 'Axe', hammer: 'Hammer', spear: 'Spear', 'harp': 'Instrument', instrument: 'Instrument', whip: 'Whip', 'throwing weapon': 'Throwing Weapon',
  gun: 'Gun', mace: 'Mace', 'fist weapon': 'Fist Weapon', fist: 'Fist Weapon' };
const SLOT = { Weapon: 'Weapon', Shield: 'Shield', Headgear: 'Head', Chest: 'Body', Accessory: 'Accessory' };
const gearStatList = t => /^all stats$/i.test(t.trim()) ? [...GEAR_STATS] : t.replace(/\band\b/g, ',').split(',').map(x => x.trim().toUpperCase()).filter(x => GEAR_STATS.includes(x));
// "Increase HP by 40% and DEF and SPR by 20%" is two boosts in one line: split into "Increase HP by 40%" and "Increase DEF
// and SPR by 20%" (an ending such as "when equipped with a sword" goes with each part). Without this, 204 item lines
// (Wandering Warrior, Battler…) and 1,401 lines of units' own passives ("ATK by 200% and DEF, SPR, HP and MP by 60%")
// counted for nothing (reported 2026-12-14)
export const splitBoosts = e => {
  const m = e.match(/^Increase ([A-Z][A-Z ,and]*?) by (\d+%?) and ([A-Z][A-Z ,and]*?) by (\d+%?)(.*)$/);
  return m ? [`Increase ${m[1]} by ${m[2]}${m[5]}`, ...splitBoosts(`Increase ${m[3]} by ${m[4]}${m[5]}`)] : [e];
};
// Conditions an item's line can carry, kept as "c~<when>~<effect>" (the app counts the effect only when the set meets them):
//   T.Light Shield: wearing that type (weapon, shield, head or body) · N.elven ring: wearing that item (sets) · E.fire: holding a
//   weapon of that element · 1h / 2h: one weapon, one-handed / two-handed (doublehand) · alternatives joined by "|" ·
//   U.richt: only on that unit ("for Richt only" in the item's text) · low: when HP drops low (counted a little). Without them, 200 lines ("HP +30% with a light shield": Uncollapsing Will,
//   reported 2026-12-14) counted for nothing
const ARMOR_WORD = { 'light shield': 'Light Shield', 'heavy shield': 'Heavy Shield', hat: 'Hat', helm: 'Helm', 'cloth armor': 'Cloth Armor', clothes: 'Cloth Armor',
  robe: 'Robe', 'light armor': 'Light Armor', 'heavy armor': 'Heavy Armor' };
const gearWhen = t => {
  const alts = t.split(/, | or /).map(x => x.trim()).filter(Boolean);
  const out = [];
  for (const a0 of alts) {
    const a = a0.replace(/^an? /, '');
    const ty = WEAPON_WORD[a] || ARMOR_WORD[a];
    if (ty) out.push(`T.${ty}`);
    else if (a0 === a && /^[A-Z]/.test(a) && !/[,:|~]/.test(a)) out.push(`N.${a.toLowerCase()}`);
    else return null;
  }
  return out.length ? out.join('|') : null;
};
export function gearEffects(lines) {
  const fx = {};
  const add = (k, v) => { fx[k] = (fx[k] || 0) + v; };
  for (const raw of lines.flatMap(l => splitBoosts(String(l).trim()))) {
    let e = raw.trim().replace(/^Increase equipment ([A-Z ,and]+?) \((\d+)%\)/, 'Increase equipment $1 by $2%'), m;
    // doublehand that asks for a kind of weapon: "when armed with a single two-handed weapon", "… a single katana, spear or mace"
    if ((m = e.match(/^Increase equipment ([A-Z ,and]+?) by (\d+)% when armed with a single (.+?)( \(and no shield\))?$/))) {
      const w = m[3], k = m[4] ? 'D' : 'd';
      const when = w === 'weapon' ? '' : w === 'one-handed weapon' ? '1h' : w === 'two-handed weapon' ? '2h' : gearWhen(w);
      if (when === null) continue;
      for (const st of gearStatList(m[1])) add(when ? `c~${when}~${k}${st}` : `${k}${st}`, +m[2]);
      continue;
    }
    let when = '';
    if ((m = e.match(/^(.+?) when equipped with (.+)$/))) { when = gearWhen(m[2]); if (!when) continue; e = m[1]; }
    else if ((m = e.match(/^(.+?) when armed with an? (fire|ice|lightning|water|wind|earth|light|dark) weapon$/))) { when = `E.${m[2]}`; e = m[1]; }
    else if ((m = e.match(/^(Increase [A-Z ,and]+? by \d+%) when HP drops below \d+% \(max \d+x\)$/))) { when = 'low'; e = m[1]; }
    const one = gearLine(e);
    for (const [k, v] of Object.entries(one)) add(when ? `c~${when}~${k}` : k, v);
  }
  return fx;
}
// one line with no condition left on it
function gearLine(e) {
  const fx = {};
  const add = (k, v) => { fx[k] = (fx[k] || 0) + v; };
  let m;
  // lasting buffs a unit starts every battle with, and other effects the fight can use (crits, counters, MP cost, chains, guts)
  if ((m = e.match(/^Gain (Protect|Shell|Regen|Faith|Bravery) \(Auto\) at the start of a battle/))) { add(`au~${m[1].toLowerCase()}`, 1); return fx; }
  if ((m = e.match(/^(\d+)% chance to set HP to \d+%? upon fatal damage/))) { add('guts', +m[1]); return fx; }
  if ((m = e.match(/^Increase crit\. chance by (\d+)%$/))) { add('crit', +m[1]); return fx; }
  if ((m = e.match(/^Increase damage dealt by jump attacks by (\d+)%$/))) { add('jmp', +m[1]); return fx; }
  if ((m = e.match(/^Reduce MP consumption by (\d+)%$/))) { add('mpc', +m[1]); return fx; }
  if ((m = e.match(/^Increase maximum chain modifier by (\d+)%$/))) { add('chm', +m[1]); return fx; }
  if ((m = e.match(/^Increase the speed at which (?:non-elemental|elemental) chains stack by (\d+)%$/))) { add('chs', +m[1]); return fx; }
  if ((m = e.match(/^Increase chance of countering by (\d+)%$/) || e.match(/^(\d+)% chance to counter (?:a )?physical attacks? with an attack/))) { add('ctr', +m[1]); return fx; }
  if (/for (one|\d+) turns?|to all allies|to one ally|at the start|when (hp|hit|attacked)|enemies|on brave-shift/i.test(e)) return fx;
  if ((m = e.match(/^Increase equipment ([A-Z ,and]+?) by (\d+)% when armed with a single weapon/))) { for (const st of gearStatList(m[1])) add(`${/no shield/.test(e) ? 'D' : 'd'}${st}`, +m[2]); return fx; }
  if ((m = e.match(/^Increase equipment ([A-Z ,and]+?) by (\d+)% when armed with two weapons/))) { for (const st of gearStatList(m[1])) add(`w${st}`, +m[2]); return fx; }
  if ((m = e.match(/^Increase ([A-Z ,and]+?|all stats) by (\d+)%$/))) { for (const st of gearStatList(m[1])) add(`p${st}`, +m[2]); return fx; }
  if ((m = e.match(/^Increase ([A-Z ,and]+?|all stats) by (\d+)$/))) { for (const st of gearStatList(m[1])) add(`f${st}`, +m[2]); return fx; }
  if ((m = e.match(/^Increase (physical and magic|physical|magic) damage against (.+?) by (\d+)%$/))) {
    const rs = m[2].replace(/\band\b/g, ',').split(',').map(x => x.trim()).filter(x => GEAR_RACES.includes(x));
    for (const r of rs) { if (m[1] !== 'magic') add(`kP~${r}`, +m[3]); if (m[1] !== 'physical') add(`kM~${r}`, +m[3]); }
    return fx;
  }
  if ((m = e.match(/^Increase resistance to (.+?) by (\d+)%$/))) {
    const what = m[1].toLowerCase();
    if (what === 'all elements') { for (const el of ELEMENTS) add(`r~${el}`, +m[2]); return fx; }
    if (what === 'all status effects' || what === 'all status ailments') { for (const a of AILMENTS) add(`a~${a}`, +m[2]); return fx; }
    for (const x0 of what.replace(/\band\b/g, ',').split(',').map(y => y.trim())) {
      const x = x0 === 'confusion' ? 'confuse' : x0;
      if (ELEMENTS.includes(x)) add(`r~${x}`, +m[2]); else if (AILMENTS.includes(x)) add(`a~${x}`, +m[2]);
    }
    return fx;
  }
  if ((m = e.match(/^Increase ([A-Za-z, ]+?) resistance by (\d+)%/))) {
    for (const x of m[1].toLowerCase().replace(/\band\b/g, ',').split(',').map(y => y.trim())) if (AILMENTS.includes(x) || x === 'stop' || x === 'charm') add(`a~${x}`, +m[2]);
    return fx;
  }
  if ((m = e.match(/^(\d+)% chance of evading (physical|magic) attacks/))) { add(m[2] === 'physical' ? 'evP' : 'evM', +m[1]); return fx; }
  if ((m = e.match(/^Increase the limit burst gauge fill rate by (\d+)%/))) { add('lbf', +m[1]); return fx; }
  if ((m = e.match(/^Increase LB gauge by ([\d.]+) per turn/))) { add('lbt', +m[1]); return fx; }
  if ((m = e.match(/^Increase LB damage by (\d+)%/))) { add('lbd', +m[1]); return fx; }
  if ((m = e.match(/^Recover MP \((\d+)%\) per turn/))) { add('mpr', +m[1]); return fx; }
  if ((m = e.match(/^(Increase|Reduce) chance of being targeted by (\d+)%/))) { add('tgt', (m[1] === 'Increase' ? 1 : -1) * +m[2]); return fx; }
  return fx;
}
async function buildGear() {
  const items = await readJson(path.join(DATA, 'items.json')), uidx = await readJson(path.join(DATA, 'units.json'));
  const at = k => items.fields.indexOf(k), uAt = k => uidx.fields.indexOf(k);
  const released = id => String(uidx.rows[id]?.[uAt('released')] || '').slice(0, 10) || null;
  const nameKey = id => String(uidx.rows[id]?.[uAt('name')] || '').toLowerCase() || null;
  const unitNames = new Set(Object.keys(uidx.rows).map(nameKey).filter(Boolean));
  const out = [];
  let skipped = 0;
  for (const [key, r] of Object.entries(items.rows)) {
    if (r[at('server')] !== 'GL' || (r[at('kind')] !== 'equip' && r[at('kind')] !== 'materia')) continue;
    const d = await readJson(path.join(DATA, 'items', `${key}.json`)).catch(() => null);
    if (!d) continue;
    const eq = d.equip, req = eq?.requirements || d.materia?.requirements;
    // gear only some units can wear: exclusive gear keeps its units (by name, so every version of the unit may wear it);
    // gender and other rules the data can't check for a unit are left out
    let who = '';
    if (req) {
      if (req[0] !== 'UNIT_ID') { skipped++; continue; }
      who = [...new Set([req[1]].flat().map(id => nameKey(String(id))).filter(Boolean))].join('|');
      if (!who) { skipped++; continue; }
    }
    // a collab item whose text ends "(Eight only)": its effects work for those units only, though the data lets anyone wear it
    // (Lightspeed Jab: reported 2026-12-14, it filled every materia slot)
    const unitsOf = t => { const ks = t.replace(/^for /, '').split(/, | and /).map(n => n.trim().toLowerCase()); return ks.every(k => unitNames.has(k)) ? ks : null; };
    const only = !who && (d.desc || '').match(/\(([^()]+) only\)\.?\s*$/);
    if (only && unitsOf(only[1])) who = unitsOf(only[1]).join('|');
    // "only" inside the text covers one part: "Boosts ATK by 1000 (for Richt only), boosts HP…" (Dearest Memories). The passive
    // whose numbers all sit in that part counts only for those units (U.<unit> condition: reported 2026-12-14)
    const partOnly = [];
    if (!who) for (const pm of (d.desc || '').matchAll(/([^,.;()]*?)\s*\(([^()]+) only\)(?!\.?\s*$)/g)) {
      const ks = unitsOf(pm[2]), nums = new Set(pm[1].match(/\d+/g) || []);
      if (ks && nums.size) partOnly.push({ ks, nums });
    }
    const fx = {};
    for (const g of (d.grants || []).filter(g => g.type === 'Passive')) {
      const nums = (g.effects || []).join(' ').match(/\d+/g) || [];
      const part = nums.length && partOnly.find(p => nums.every(n => p.nums.has(n)));
      for (const [k, v] of Object.entries(gearEffects(g.effects || []))) {
        const key = !part ? k : k.startsWith('c~') ? k : `c~${part.ks.map(u => `U.${u}`).join('|')}~${k}`;
        fx[key] = (fx[key] || 0) + v;
      }
    }
    const passives = (d.grants || []).filter(g => g.type === 'Passive').flatMap(g => g.effects || []);
    const st = eq?.stats || {};
    for (const [el, v] of Object.entries(st.element_resist || {})) if (ELEMENTS.includes(el.toLowerCase())) fx[`r~${el.toLowerCase()}`] = (fx[`r~${el.toLowerCase()}`] || 0) + v;
    for (const [a0, v] of Object.entries(st.status_resist || {})) {
      const a = a0.toLowerCase() === 'confusion' ? 'confuse' : a0.toLowerCase();
      if (AILMENTS.includes(a) || a === 'death') fx[`a~${a}`] = (fx[`a~${a}`] || 0) + v;
    }
    const stats = GEAR_STATS.map(s => st[s] || 0);
    const els = (st.element_inflict || []).map(e => String(e).toLowerCase()).filter(e => ELEMENTS.includes(e));
    const dw = passives.some(e => /equip two one-handed weapons|dual wield/i.test(e));
    if (!stats.some(Boolean) && !Object.keys(fx).length && !els.length && !dw) continue;
    const GL0 = '2016-06-29'; // Global's launch: an earlier date is a Japan date or a slip
    const evDate = (d.get?.events || []).filter(e => e.server === 'GL' && e.start).map(e => String(e.start).slice(0, 10)).filter(x => x >= GL0).sort()[0] || null;
    const trDate = (d.get?.trust || []).map(t => released(String(t.uid))).filter(x => x && x >= GL0).sort()[0] || null;
    out.push({ key, id: +d.id, kind: d.kind, name: d.name, type: d.type, slot: d.kind === 'materia' ? 'Materia' : SLOT[eq.slot] || eq.slot, icon: d.icon,
      evDate, trDate, stats, els, fx, who, flags: `${eq?.twoHanded && eq.slot === 'Weapon' ? '2' : ''}${d.materia?.unique || (d.kind === 'materia' && /not stackable/i.test(d.desc || '')) ? 'u' : ''}${dw ? 'd' : ''}` });
  }
  // dates: an item's first Global event, corrected down to the earliest event date later in its id series (a rerun can date an
  // old item late). Items with no event take the corrected date of the nearest earlier dated item in the series (the next one
  // when none is earlier). A trust reward is never dated before its unit came out, but its unit's date alone is not used:
  // a unit's Super Trust Master reward often came years later, with its 7★ or Neo Vision form.
  const series = g => (g.kind === 'materia' ? (g.id >= 1e9 ? 'M15' : 'M5') : g.id >= 1e9 ? 'E11' : `E${String(g.id).slice(0, 3)}`);
  const bySeries = new Map();
  for (const g of out) { const k = series(g); if (!bySeries.has(k)) bySeries.set(k, []); bySeries.get(k).push(g); }
  let estN = 0;
  for (const list of bySeries.values()) {
    list.sort((a, b) => a.id - b.id);
    let after = null;
    for (let i = list.length - 1; i >= 0; i--) { const g = list[i]; if (g.evDate) { g.cor = after && after < g.evDate ? after : g.evDate; after = g.cor; } }
    let before = null;
    for (const g of list) { if (g.cor) before = g.cor; else g.near = before; }
    after = null;
    for (let i = list.length - 1; i >= 0; i--) { const g = list[i]; if (g.cor) after = g.cor; else if (!g.near) g.near = after; }
    for (const g of list) {
      const base = g.cor || g.near || null;
      g.date = [base, g.trDate].filter(Boolean).sort().pop() || null;
      g.est = g.evDate ? 0 : 1;
      if (g.est) estN++;
    }
  }
  const fields = ['name', 'type', 'slot', 'icon', 'date', 'est', 'stats', 'els', 'fx', 'who', 'flags'];
  const rows = Object.fromEntries(out.map(g => [g.key, [g.name, g.type, g.slot, g.icon, g.date || '', g.est ? 1 : 0, g.stats, g.els.join(','),
    Object.entries(g.fx).map(([k, v]) => `${k}:${v}`).join(','), g.who, g.flags]]));
  await writeJson(path.join(DATA, 'team-gear.json'), { fields, built: new Date().toISOString().slice(0, 10), rows });
  log(`gear: ${out.length} items (${out.filter(g => g.kind === 'materia').length} materia), ${estN} with an estimated date, ${skipped} left out (rules the app can't check)`);
}

/* ---------- Global enhancement dates: the wiki's Ability Awakening batches ---------- */
const AWAKEN = path.join(ROOT, 'tools', 'awaken-dates.json');
const normSk = s => String(s).toLowerCase().replace(/ \([^)]*\)$/, '').replace(/[^a-z0-9]/g, '');
let AW = { through: '', rows: [] }, awIdx = null;
// the date an enhancement of this unit came out on Global, or null (unit names as the wiki has them, "Gilgamesh (FFV)" as "Gilgamesh")
function awakenDate(unit, skill) {
  if (!awIdx) { awIdx = new Map(); for (const [dt, u, k] of AW.rows) { const key = normSk(u); if (!awIdx.has(key)) awIdx.set(key, []); awIdx.get(key).push([dt, k]); } }
  const list = awIdx.get(normSk(unit)) || [], sk = normSk(skill);
  const hit = list.filter(([, k]) => k === '*' || normSk(k) === sk).map(([dt]) => dt).sort();
  return hit[0] || null;
}
async function awaken() {
  const pages = await wikiFetch(['Ability Awakening', 'Ability Awakening/2017', 'Ability Awakening/2018', 'Ability Awakening/2019']);
  const seen = new Set(), rows = [];
  for (const p of Object.values(pages)) {
    let cur = null;
    for (const line of p.text.split('\n')) {
      const m = line.match(/^=== *Batch [\d.]+ *\((\d+)\/(\d+)\/(\d+)\) *===/);
      if (m) { cur = `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`; continue; }
      if (/^==/.test(line)) { cur = null; continue; }
      if (!cur) continue;
      const add = (u, k) => { const key = `${cur}|${u}|${k}`; if (!/=/.test(u) && !seen.has(key)) { seen.add(key); rows.push([cur, u, k]); } };
      for (const x of line.matchAll(/\{\{:([^|}]+)\|([^|}]+)(?:\|[^}]*)?\}\}/g)) add(x[2].trim(), x[1].trim());
      // a batch that names whole units: every enhancement they have
      if (line.startsWith('[[')) for (const x of line.matchAll(/\[\[([^\]|]+)/g)) add(x[1].trim(), '*');
    }
  }
  rows.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
  await writeJson(AWAKEN, { about: 'Global ability awakening (enhancement) batches from the FFBE Wiki\'s Ability Awakening pages: [date, unit, skill or * for all of the unit\'s]. Written by node tools/ffbe-team.mjs awaken.', through: rows.at(-1)?.[0] || '', rows });
  log(`awaken: ${rows.length} enhancements in ${new Set(rows.map(r => r[0])).size} batches, through ${rows.at(-1)?.[0]}`);
}
AW = await readJson(AWAKEN).catch(() => AW);

// run as a command only (the tests import usage() and cleanWiki() from here)
const step = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname) ? process.argv[2] : undefined;
if (step === 'art') await art();
else if (step === 'build') { await buildUnits(); await buildTags(); await buildEvents(); await buildGear(); }
else if (step === 'tags') await buildTags();
else if (step === 'units') { await buildUnits(); await buildTags(); }
else if (step === 'events') await buildEvents();
else if (step === 'rules') await partyRules();
else if (step === 'gear') await buildGear();
else if (step === 'wiki') await wiki();
else if (step === 'awaken') await awaken();
else if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) console.log('usage: node tools/ffbe-team.mjs art | build | units | events | rules | wiki | awaken');
