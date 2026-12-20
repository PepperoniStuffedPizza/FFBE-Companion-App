// ffbe-eo-bosses.mjs: boss data for the Team Builder from the offline app's game tables, for the Exvius Offline events the
// FFBE Wiki has no boss data for (Exvius Offline, fan project by Elvlin, https://github.com/Elvlin/exvius-offline: its battle bundles and the
// game's monster tables, pinned to one commit).
//
//   node tools/ffbe-eo-bosses.mjs fetch   download the pinned files into tools/cache/eo-battle/<commit>/
//   node tools/ffbe-eo-bosses.mjs build   data/team-events/eo-<area>.json and their rows in data/team-events.json
//
// Run after ffbe-offline.mjs build (it reads data/offline/events.json and data/offline/events/<area>.json) and
// ffbe-team.mjs events (whose rebuild keeps these eo-<area> events as they are).
//
// What the tables give for each enemy: level, HP, stats, element and ailment resistances, race, and its skills with the
// game's own effect codes: [area, target, code, params] (area 0 self, 1 one, 2 all, 3 random; target 1 the party,
// 2 the enemy's side, 3 itself). Those are written out in the wiki's words ("Fire magic damage (1.5x) to all enemies.")
// and read by the same code as the wiki's boss boxes (ffbe-team.mjs bossOf / needsFor), so the needs come out the same
// way. Checked against the wiki on the skills both have (damage, elements, targets, ailments, imperil, breaks, buffs,
// mitigation, death, stop, charm, dispel). The tables don't hold the AI (when it uses what), so there is no attack order.
//
// Exvius Offline data and files are used with the permission of its author (Elvlin); every page that uses them credits it.
import fs from 'node:fs/promises';
import path from 'node:path';
import { bossOf, needsFor, missionsOf, missionIndex, partyRules, TE_ABOUT, TE_FIELDS } from './ffbe-team.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const DATA = path.join(ROOT, 'site', 'games', 'ffbe', 'data');
const REPO = 'Elvlin/exvius-offline';
const COMMIT = process.env.EO_BATTLE_COMMIT || '7675a905ebf9bb245a2513061ac3716a0c8bc8e5'; // v0.2.7, data r50
const CACHE = path.join(ROOT, 'tools', 'cache', 'eo-battle', COMMIT.slice(0, 12));
const RAW = `https://raw.githubusercontent.com/${REPO}/${COMMIT}`;
const UA = 'ffbe-companion-data-build/1.0 (fan reference site; low request rate)';
const FILES = ['source/server/event_encounters.json', 'source/server/content/battle_skill_translations.json', 'source/server/event_battles.json', ...['F_MISSION_PHASE_MST', 'F_BATTLE_GROUP_MST', 'F_MONSTER_MST', 'F_MONSTER_PARTS_MST', 'F_MONSTER_SKILL_SET_MST', 'F_MONSTER_SKILL_MST']
  .map(t => `source/server/content/battle/${t}.tsv`)];
const local = f => path.join(CACHE, path.basename(f));
const readJson = async p => JSON.parse(await fs.readFile(p, 'utf8'));
const writeJson = (p, o) => fs.writeFile(p, JSON.stringify(o));
const exists = p => fs.access(p).then(() => true, () => false);
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function cmdFetch() {
  await fs.mkdir(CACHE, { recursive: true });
  for (const f of FILES) {
    if (await exists(local(f))) continue;
    for (let i = 1; ; i++) {
      try {
        const r = await fetch(`${RAW}/${f}`, { headers: { 'User-Agent': UA } });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        await fs.writeFile(local(f), Buffer.from(await r.arrayBuffer()));
        log('saved', f);
        break;
      } catch (e) { if (i >= 4) throw new Error(`${f}: ${e.message}`); await sleep(1500 * i); }
    }
  }
}

// a table: a JSON header line ("#{...fields}") then one tab-separated row per record
async function table(name) {
  const [head, ...lines] = (await fs.readFile(local(`${name}.tsv`), 'utf8')).split('\n');
  const fields = JSON.parse(head.slice(1)).fields;
  return lines.filter(Boolean).map(l => Object.fromEntries(l.split('\t').map((v, i) => [fields[i], v])));
}
const by = (rows, k) => { const m = new Map(); for (const r of rows) { if (!m.has(r[k])) m.set(r[k], []); m.get(r[k]).push(r); } return m; };

/* ---------- the game's field names (obfuscated in the tables) ---------- */
const F = {
  mission: 'qo3PECw6', phase: '6v7y3QcJ', group: '6uIYE15X', groupId: '2fY1IomW', monster: 'xqartN26', part: '6Yc4RkdM', name: 'G4L0YIB2',
  hp: 'fh31sk7B', mp: 'PC97pWQj', atk: '9NBV1XCS', def: 'Pn5w9dfh', mag: '84FJM3PD', spr: 'T8xMDAZ4', level: '7wV3QZ80', res: 'hn42BL3Q', ail: 'D9Nb7jgd', race: 'a9qg8vnP', skillSet: 'A5x02C6a', skills: '7qxLC5hP',
  skillId: '6E5u1xrs', kind: 'Isb1GDe2', els: 'Jn6BbR2P', area: 'oPD4yL58', target: 'a4hXTIm0', code: '2kq0BpnD', params: 'Ha9G5sCS',
};
const ELEMENTS = ['fire', 'ice', 'lightning', 'water', 'wind', 'earth', 'light', 'dark'];
const AILMENTS = ['poison', 'blind', 'sleep', 'silence', 'paralyze', 'confuse', 'disease', 'petrify'];
const RACE = { 1: 'Beast', 2: 'Bird', 3: 'Aquatic', 4: 'Demon', 5: 'Human', 6: 'Machina', 7: 'Dragon', 8: 'Spirit', 9: 'Insect', 10: 'Stone', 11: 'Plant', 12: 'Undead' };
const cap = s => s[0].toUpperCase() + s.slice(1);
const x = v => `${+(v / 100).toFixed(2)}x`;
const STATS = ['ATK', 'DEF', 'MAG', 'SPR'];

/* ---------- one skill in the wiki's words ---------- */
// who an effect lands on, as the wiki writes it ("to all enemies") and as its Target column does ("AOE")
function aim(area, target) {
  if (target === '3' || area === '0') return ['to caster', 'SELF'];
  if (target === '2') return area === '2' ? ['to all allies', 'ALLIES'] : ['to one ally', 'ALLY'];
  return area === '2' ? ['to all enemies', 'AOE'] : area === '3' ? ['to one random enemy', 'ST'] : ['to one enemy', 'ST'];
}
// stats with the same value together: "ATK/MAG (30%)", "DEF (50%)"
function statWords(vals) {
  const g = new Map();
  vals.forEach((v, i) => { if (v) { const k = Math.abs(v); g.set(k, [...(g.get(k) || []), STATS[i]]); } });
  return [...g].map(([v, s]) => `${s.join('/')} (${v}%)`).join(' and ');
}
export function skillWords(s) {
  const kind = { 1: 'Physical', 2: 'Magic', 3: 'Hybrid' }[s[F.kind]] || '';
  const els = String(s[F.els] || '').split(',').slice(0, 8).map((v, i) => (v && v !== '0' ? ELEMENTS[i] : null)).filter(Boolean);
  const El = els.map(cap).join(', '), el = El ? `${El} ` : '';
  const split = k => String(s[k] || '').split('@');
  const areas = split(F.area), targets = split(F.target), codes = split(F.code), params = split(F.params);
  const lines = [], tgts = new Set();
  let damage = false;
  codes.forEach((code, i) => {
    const [to, tg] = aim(areas[i] ?? areas.at(-1), targets[i] ?? targets.at(-1));
    const p = (params[i] || '').split(',').map(Number);
    const hit = (t, mod) => { damage = true; tgts.add(tg); lines.push(`${el}${t} damage (${mod}) ${to}.`); };
    const star = kind ? '' : '*'; // a damage line with no attack type: the wiki's "Physical*" (counts as neither for cover or mitigation)
    switch (code) {
      case '1': hit(`${el ? 'physical' : 'Physical'}${star}`, x(p[6])); break;
      case '15': hit(`${el ? 'magic' : 'Magic'}${star}`, x(p[5])); break;
      case '40': hit(`${el ? 'hybrid' : 'Hybrid'}${star}`, x((p[8] + p[9]) / 2)); break;
      case '14': hit(`${el ? 'physical' : 'Physical'}${star}`, `${p[0]}x`); break;
      case '43': hit(`${el ? 'physical' : 'Physical'}${star}`, x(p[2])); break;
      case '25': damage = true; tgts.add(tg); lines.push(`${el}${el ? 'physical' : 'Physical'} damage (${x(p[1])}) as HP drain ${to}.`); break;
      case '41': damage = true; tgts.add(tg); lines.push(`Fixed damage (${p[0].toLocaleString('en-US')}) ${to}.`); break;
      case '9': damage = true; tgts.add(tg); lines.push(`${p[0]}% HP damage ${to}.`); break;
      case '10': tgts.add(tg); lines.push(`${p[0]}% MP damage ${to}.`); break;
      case '6': { const a = AILMENTS.filter((_, j) => p[j] > 0); if (a.length) { tgts.add(tg); lines.push(`Inflict ${a.map(n => `${n} (${p[AILMENTS.indexOf(n)]}%)`).join(', ')} ${to.replace(/^to/, 'on')}.`); } break; }
      case '34': { const a = AILMENTS.filter((_, j) => p[j] > 0); if (a.length) { tgts.add(tg); lines.push(`Inflict one random status ailment of ${a.join(', ')} (up to ${Math.max(...a.map(n => p[AILMENTS.indexOf(n)]))}%) ${to.replace(/^to/, 'on')}.`); } break; }
      case '35': tgts.add(tg); lines.push(`Inflict death (${p[0]}%) ${to.replace(/^to/, 'on')}.`); break;
      case '112': damage = true; tgts.add(tg); lines.push(`Inflict death (${p[1]}%) or ${p[2]}% chance to deal physical damage (${x(p[0])}) ${to}.`); break;
      case '88': case '86': tgts.add(tg); lines.push(`Inflict stop (${p[0]}%) ${to.replace(/^to/, 'on')}.`); break;
      case '60': tgts.add(tg); lines.push(`Inflict charm (${p[1]}%) for ${p[0]} turns ${to}.`); break;
      case '68': tgts.add(tg); lines.push(`Inflict berserk (+${p[1]}% ATK) ${to.replace(/^to/, 'on')} for ${p[0]} turns.`); break;
      case '24': { const w = statWords(p.slice(0, 4)); if (w) { tgts.add(tg); lines.push(`${p.slice(0, 4).some(v => v > 0) ? 'Increase' : 'Decrease'} ${w} for ${p[4]} turns ${to}.`); } break; }
      case '3': { const w = statWords(p.slice(0, 4)); if (w) { tgts.add(tg); lines.push(`Increase ${w} for ${p[4]} turns ${to}${p[6] === 1 ? ' (can not be removed)' : ''}.`); } break; }
      case '33': {
        const down = ELEMENTS.filter((_, j) => p[j] < 0), up = ELEMENTS.filter((_, j) => p[j] > 0);
        const words = es => es.map(e => `${e} resistance (${Math.abs(p[ELEMENTS.indexOf(e)])}%)`).join(', ');
        if (down.length) { tgts.add(tg); lines.push(`Reduce ${words(down)} for ${p[9]} turns ${to}.`); }
        if (up.length) { tgts.add(tg); lines.push(`Increase ${words(up)} for ${p[9]} turns ${to}.`); }
        break;
      }
      case '59': tgts.add(tg); lines.push(tg === 'SELF' || tg.startsWith('ALL') ? `Remove all debuffs ${to.replace(/^to/, 'from')}.` : `Remove all buffs ${to.replace(/^to/, 'from')}.`); break;
      case '101': tgts.add(tg); lines.push(`Mitigate damage taken (${p[0]}%) for ${p[1]} turns ${to}.`); break;
      case '115': case '116': tgts.add(tg); lines.push(`Mitigate ${code === '115' ? 'physical' : 'magic'} damage taken (${p[0]}%) ${to} for ${p[2]} turns.`); break;
      case '54': tgts.add(tg); lines.push(`Evade ${p[0]} physical attacks for ${p[1]} turns ${to}.`); break;
      case '127': tgts.add(tg); lines.push(`Grant HP barrier (${p[0].toLocaleString('en-US')}) for ${p[1]} turns ${to}.`); break;
      case '16': tgts.add(tg); lines.push(`Recover HP (${p[0].toLocaleString('en-US')}) ${to}.`); break;
      case '26': tgts.add(tg); lines.push(`Recover HP (${p[0]}%) ${to}.`); break;
      case '85': tgts.add(tg); lines.push(`Remove one enemy from the fight.`); break;
      case '51': lines.push('Escape battle.'); break;
      default: break; // the rest change nothing the builder plans for (returns to the field, counters set up, messages)
    }
  });
  if (!lines.length) return null;
  return { name: s[F.name], effect: lines.join(' '), target: [...tgts].join(' / '), atk: damage ? kind || 'Fixed' : '', element: damage ? El : '' };
}

/* ---------- build ---------- */
async function cmdBuild() {
  if (!(await exists(local(FILES[0])))) { log('no cache: run "node tools/ffbe-eo-bosses.mjs fetch" first'); return; }
  const encAll = await readJson(local(FILES[0])), enc = encAll.missions;
  // English names: the offline app's own for each enemy (by id, or id and part letter) and for Japanese skill names
  const eb = await readJson(local(FILES[2]));
  const monName = { ...eb.local_monster_names, ...encAll.local_monster_names }, skillName = (await readJson(local(FILES[1]))).names || {};
  const CJK = /[\u3040-\u30ff\u3400-\u9fff\uff00-\uffef]/;
  const [phases, groups, mons, parts, sets, skills] = [...await Promise.all(
    ['F_MISSION_PHASE_MST', 'F_BATTLE_GROUP_MST', 'F_MONSTER_MST', 'F_MONSTER_PARTS_MST', 'F_MONSTER_SKILL_SET_MST', 'F_MONSTER_SKILL_MST'].map(table))];
  // an enemy the tables only name in Japanese often shares its model (dictionary id) with one that has an English name
  const modelOf = new Map(mons.map(r => [r[F.monster], r.V9j8wJcC])), modelName = new Map();
  for (const r of mons) { const n = [monName[r[F.monster]], monName[`${r[F.monster]}A`], r[F.name]].find(v => v && !CJK.test(v)); if (n && !modelName.has(r.V9j8wJcC)) modelName.set(r.V9j8wJcC, n); }
  for (const r of encAll.missions ? Object.values(encAll.missions).flatMap(m => m.bundle?.wbet57nF || []) : []) {
    modelOf.set(r[F.monster], modelOf.get(r[F.monster]) || r.V9j8wJcC);
    const n = [monName[r[F.monster]], r[F.name]].find(v => v && !CJK.test(v)); if (n && !modelName.has(r.V9j8wJcC)) modelName.set(r.V9j8wJcC, n);
  }
  const phaseOf = by(phases, F.mission), groupOf = by(groups, F.groupId), partsOf = by(parts, F.monster);
  const setOf = new Map(sets.map(r => [r[F.skillSet], r])), skillOf = new Map(skills.map(r => [r[F.skillId], r]));
  const offline = await readJson(path.join(DATA, 'offline', 'events.json'));
  const uidx = await readJson(path.join(DATA, 'units.json'));
  const MI = await missionIndex(uidx);

  // a battle's last wave: each enemy with its parts and skills (the bundle the offline app serves for it first, else the game tables)
  function lastWave(id) {
    const b = enc[id]?.bundle;
    const ph = b ? b.an6TB4WS || [] : phaseOf.get(id) || [];
    if (!ph.length) return [];
    const last = Math.max(...ph.map(r => +r[F.phase] || 0));
    const gids = new Set(ph.filter(r => +r[F.phase] === last).map(r => r[F.group]));
    const gRows = b ? (b.Bi6hVv34 || []) : [...gids].flatMap(g => groupOf.get(g) || []);
    const mons = [...new Set(gRows.filter(r => gids.has(r[F.groupId])).map(r => r[F.monster]))];
    const bParts = b ? by(b.bV34YIJQ || [], F.monster) : null, bSkills = new Map((b?.Wp39QX52 || []).map(r => [r[F.skillId], r]));
    return mons.map(m => {
      const ps = (bParts?.get(m) || partsOf.get(m) || []).sort((p, q) => +p[F.part] - +q[F.part]);
      if (!ps.length) return null;
      const ids = [...new Set(ps.flatMap(p => String(setOf.get(p[F.skillSet])?.[F.skills] || '').split(',').filter(Boolean)))];
      return { id: m, parts: ps, skills: ids.map(i => bSkills.get(i) || skillOf.get(i)).filter(Boolean) };
    }).filter(Boolean);
  }
  // the game's own stats of an enemy part, for the damage estimate: [ATK, DEF, MAG, SPR]
  function statsOf(p) { const v = [F.atk, F.def, F.mag, F.spr].map(k => +p[k] || 0); return v.some(Boolean) ? v : null; }
  // every enemy of a battle, every wave: its total HP, its English names and its main part's stats
  function allMons(id) {
    const b = enc[id]?.bundle;
    const ph = b ? b.an6TB4WS || [] : phaseOf.get(id) || [];
    const gids = new Set(ph.map(r => r[F.group]));
    const gRows = b ? (b.Bi6hVv34 || []) : [...gids].flatMap(g => groupOf.get(g) || []);
    const bParts = b ? by(b.bV34YIJQ || [], F.monster) : null;
    return [...new Set(gRows.filter(r => gids.has(r[F.groupId])).map(r => r[F.monster]))].map(m => {
      const ps = (bParts?.get(m) || partsOf.get(m) || []).sort((p, q) => +p[F.part] - +q[F.part]);
      if (!ps.length) return null;
      const names = [monName[m], monName[`${m}A`], ps[0][F.name], modelName.get(modelOf.get(m))].filter(Boolean).map(n => String(n).toLowerCase());
      return { hp: ps.reduce((a, p) => a + (+p[F.hp] || 0), 0), names, st: statsOf(ps[0]) };
    }).filter(Boolean);
  }
  // a boss in the shape bossOf reads (the infobox fields), with its skills in the wiki's words
  function boss(m, listed) {
    const p0 = m.parts[0], hp0 = m.parts.reduce((a, p) => a + (+p[F.hp] || 0), 0);
    // the event's own list names it in English where the tables have it in Japanese (matched by HP)
    const en = [monName[m.id], monName[`${m.id}A`], p0[F.name], listed.find(x => x.hp === hp0)?.name, modelName.get(modelOf.get(m.id))].find(n => n && !CJK.test(n)) || p0[F.name];
    const f = { name: en, level: p0[F.level] || '', hp: String(m.parts.reduce((a, p) => a + (+p[F.hp] || 0), 0)) };
    const race = String(p0[F.race] || '').split(',').map(r => RACE[r]).filter(Boolean);
    f.race = race.join(', ');
    String(p0[F.res] || '').split(',').slice(0, 8).forEach((v, i) => { if (v && v !== '0') f[ELEMENTS[i]] = v; });
    // 100% or more to an ailment: immune, written as the wiki writes it
    String(p0[F.ail] || '').split(',').slice(0, 8).forEach((v, i) => { if (v && v !== '0') f[AILMENTS[i]] = +v >= 100 ? 'null' : v; });
    const seen = new Set(), abil = [];
    for (const s of m.skills) { const w = skillWords(CJK.test(s[F.name]) && skillName[s[F.name]] ? { ...s, [F.name]: skillName[s[F.name]] } : s); if (w && !seen.has(w.name + w.effect)) { seen.add(w.name + w.effect); abil.push(w); } }
    const b = bossOf(f, abil, []);
    b.abil.eo = 1; // from the game's tables: no attack order
    b.st = statsOf(p0);
    return b;
  }

  await fs.mkdir(path.join(DATA, 'team-events'), { recursive: true });
  const te = await readJson(path.join(DATA, 'team-events.json'));
  for (const k of Object.keys(te.rows)) if (k.startsWith('eo-')) delete te.rows[k];
  const keep = new Set();
  let nB = 0, nS = 0;
  const PR = await readJson(path.join(DATA, 'party-rules.json')).catch(() => ({ areas: {} }));
  let nNo = 0;
  for (const e of offline.events) {
    // a wiki page with boss data: the Team Builder reads that one (ffbe-team.mjs events)
    if (e.key && te.rows[e.key]) continue;
    const d = await readJson(path.join(DATA, 'offline', 'events', `${e.area}.json`)).catch(() => null);
    if (!d?.battles?.length) continue;
    const ruleOf = new Map((PR.areas[e.area] || []).map(m => [m[0], m[2]]));
    // one stage per battle with a real fight: the last wave's enemies that are bosses, or the strong ones (a fifth of the
    // strongest's HP or more), one stage for battles with the same bosses and rule; easiest first, so the hardest is the default.
    // Enemies with no skill in the tables still count (name, HP, weaknesses, race), after those with skills.
    const stages = new Map();
    for (const bt of d.battles) {
      const wave = lastWave(bt.id);
      const flagged = new Set((bt.bosses || []).filter(x => x.boss).map(x => x.name));
      const hp = m => m.parts.reduce((a, p) => a + (+p[F.hp] || 0), 0), top = Math.max(0, ...wave.map(hp));
      const strong = wave.filter(m => (flagged.size ? flagged.has(m.parts[0][F.name]) : hp(m) >= top / 5));
      const pick = top < 1000 ? [] : strong.some(m => m.skills.length) ? strong.filter(m => m.skills.length) : strong;
      const rule = ruleOf.get(bt.id) || '', solo = (bt.challenges || []).some(c => /no companion/i.test(c[0]));
      if (!pick.length && !rule) continue;
      const sig = `${rule}#${pick.map(m => `${m.parts[0][F.name]}:${hp(m)}`).sort().join('|')}`;
      if (!stages.has(sig)) stages.set(sig, { label: bt.name, hp: pick.reduce((a, m) => a + hp(m), 0), mons: pick, listed: bt.bosses || [], battles: [], rule, solo });
      stages.get(sig).battles.push(bt);
    }
    // nothing to fight that the tables tell apart: one entry for the event, so it is still in the picker
    if (!stages.size) stages.set('all', { label: d.battles.length > 1 ? `All ${d.battles.length} battles` : d.battles[0].name, hp: 0, mons: [], listed: [], battles: d.battles, rule: '' });
    // a long ranking or Vortex event keeps its ten hardest fights, and each fight with a rule of its own
    const all = [...stages.values()].sort((a, b) => a.hp - b.hp), top10 = new Set(all.slice(-10)), rules = new Set();
    const list = all.filter(st => top10.has(st) || (st.rule && !rules.has(st.rule) && rules.add(st.rule)));
    const strip = t => { const x = String(t || '').startsWith(e.name) ? t.slice(e.name.length).replace(/^[\s:·–-]+/, '') : t; return x || t || 'Battle'; };
    const groupsOut = list.map(st => {
      const bosses = st.mons.slice(0, 5).map(m => boss(m, st.listed)); nB += bosses.length; nS += bosses.reduce((a, b) => a + b.abil.n, 0);
      if (!bosses.length) nNo++;
      return { label: strip(st.label), bosses, ...(st.rule ? { rule: st.rule } : {}), ...(st.solo ? { solo: 1 } : {}) };
    });
    for (const g of groupsOut) g.needs = g.bosses.length ? needsFor(g.bosses, [], false) : [];
    const missions = missionsOf({ battles: list.flatMap(st => st.battles.map(bt => ({ label: bt.name, missions: (bt.challenges || []).map(c => [c[0]]) }))) }, MI);
    const key = `eo-${e.area}`;
    await writeJson(path.join(DATA, 'team-events', `${key}.json`), { key, title: e.name, eo: e.area, groups: groupsOut, bonus: [], ...(missions.length ? { missions } : {}) });
    const races = [...new Set(groupsOut.flatMap(g => g.bosses.flatMap(b => b.races)))];
    const weak = [...new Set(groupsOut.flatMap(g => g.bosses.flatMap(b => Object.entries(b.res).filter(([, v]) => typeof v === 'number' && v < 0).map(([el]) => el))))];
    te.rows[key] = [e.name, 'EO', e.release || '', e.art || '', groupsOut.length, groupsOut.reduce((m, g) => m + g.bosses.length, 0), 0, weak.join(','), races.join(','), groupsOut.map(g => g.label).join('|'), groupsOut.some(g => g.rule) ? 1 : 0];
    keep.add(key);
  }
  // the wiki events Exvius Offline also has: each boss's exact ATK, DEF, MAG and SPR from the same tables, matched by its
  // HP (exact), else by name, among every enemy of the event's battles
  const wiki = { events: 0, bosses: 0, matched: 0, byName: 0 };
  // fallback: the same English name and exactly the same HP anywhere in the monster table (a battle whose enemy groups
  // the tables lack)
  const byNameHp = new Map();
  for (const [m, ps] of partsOf) {
    const hp = ps.reduce((a, p) => a + (+p[F.hp] || 0), 0), st = statsOf([...ps].sort((p, q) => +p[F.part] - +q[F.part])[0]);
    if (!st) continue;
    for (const n of new Set([monName[m], monName[`${m}A`], modelName.get(modelOf.get(m))].filter(Boolean))) byNameHp.set(`${String(n).toLowerCase()}|${hp}`, st);
  }
  const areasOf = new Map(Object.keys(te.rows).filter(k => !/^(eo|q)-/.test(k)).map(k => [k, []]));
  for (const e of offline.events) if (areasOf.has(e.key)) areasOf.get(e.key).push(e.area);
  for (const [key, areas] of areasOf) {
    const file = path.join(DATA, 'team-events', `${key}.json`), d = await readJson(file).catch(() => null);
    if (!d) continue;
    const mons = [];
    for (const a of areas) { const o = await readJson(path.join(DATA, 'offline', 'events', `${a}.json`)).catch(() => null); for (const bt of o?.battles || []) mons.push(...allMons(bt.id)); }
    let hit = 0;
    for (const g of d.groups) for (const b of g.bosses) {
      wiki.bosses++;
      const hp = +b.hp || 0, nm = String(b.name || '').toLowerCase();
      const m = (hp && mons.find(x => x.hp === hp && x.st)) || mons.find(x => x.st && x.names.includes(nm) && (!hp || Math.abs(x.hp - hp) / hp < 0.05));
      const st = m?.st || (hp && byNameHp.get(`${nm}|${hp}`));
      if (st) { b.st = st; hit++; if (!m) wiki.byName++; } else delete b.st;
    }
    if (hit) { await writeJson(file, d); wiki.events++; wiki.matched += hit; }
  }
  log(`wiki events: exact stats for ${wiki.matched} of ${wiki.bosses} bosses on ${wiki.events} wiki events (${wiki.byName} by name and HP alone)`);
  for (const f of await fs.readdir(path.join(DATA, 'team-events'))) if (f.startsWith('eo-') && !keep.has(f.replace(/\.json$/, ''))) await fs.unlink(path.join(DATA, 'team-events', f));
  te.about = TE_ABOUT; te.fields = TE_FIELDS;
  await writeJson(path.join(DATA, 'team-events.json'), te);
  log(`eo events: ${keep.size} events with no wiki boss data, ${nB} bosses, ${nS} skills, ${nNo} fights with no boss in the tables (data/team-events/eo-*.json)`);
  await partyRules(); // the wiki events' rules and the q-<area> quests, with these eo- events counted
}

const cmd = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname) ? process.argv[2] : undefined;
if (cmd === 'fetch') await cmdFetch();
else if (cmd === 'build') await cmdBuild();
else if (cmd !== undefined || (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname))) console.log('usage: node tools/ffbe-eo-bosses.mjs fetch | build');
