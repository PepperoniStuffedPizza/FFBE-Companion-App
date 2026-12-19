// effect-tags.mjs: reads the game's effect lines into short tags with amounts ("Fire resistance" 50%, "Dragon killer", "Fire attack"),
// for the search and the filters of the Items and Vision Cards pages (ffbe-itemtags.mjs) and the Skills page (ffbe-skills.mjs).
//   const T = tagger(); T.start(); T.passive(line) / T.active(line) -> was it understood; T.finish() -> "tag:amount tag tag:amount*"
//   T.onlySome('whom'): what follows only works for those units (''/false: for everyone).   T.vision(line, active): a vision card's line.
//    T.tags: [[group, label, unit, other words people type]]
import { parseLine, vcParts } from '../site/app/fx.js';

const ELS = ['Fire', 'Ice', 'Lightning', 'Water', 'Wind', 'Earth', 'Light', 'Dark'], STATS = ['HP', 'MP', 'ATK', 'DEF', 'MAG', 'SPR'];
const AILS = ['Poison', 'Blind', 'Sleep', 'Silence', 'Paralysis', 'Confusion', 'Disease', 'Petrify', 'Death', 'Charm', 'Stop', 'Berserk'];
const AIL_OF = { Paralyze: 'Paralysis', Paralysis: 'Paralysis', Confuse: 'Confusion', Petrification: 'Petrify', Instant: 'Death', KO: 'Death' }, ail = s => AIL_OF[s] || s;
const RACES = { Beasts: 'Beast', Avians: 'Bird', Aquatics: 'Aquatic', Demons: 'Demon', Humans: 'Human', Machinas: 'Machine', Dragons: 'Dragon', Fairies: 'Fairy', Insects: 'Insect', Stones: 'Stone', Plants: 'Plant', Reapers: 'Undead' };
const RACE_WORDS = { Avians: 'avian', Aquatics: 'aquan', Machinas: 'machina', Fairies: 'spirit', Insects: 'bug', Reapers: 'reaper' };
const groups = [['elres', 'Element resistance'], ['ailres', 'Status resistance'], ['stat', 'Stat bonus'], ['gearstat', 'Doublehand & dual wield'], ['hand', 'One- or two-handed'], ['killer', 'Killers'], ['el', 'Weapon element'], ['fx', 'Passive effects'], ['cast', 'Abilities it gives']];
function cap(s) { s = String(s); return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase(); }
const PASSIVE = [
  [/^Enable unit to equip two one-handed/, 'Dual wield', '', 'two weapons|dw|equip two weapons'],
  [/^Enable unit to equip (?<w>.+)$/, m => `Lets a unit equip ${m.groups.w}`, '', m => `equip ${m.groups.w}`],
  [/^Increase LB damage by (?<n>\d+)%/, 'Limit Burst damage', '%', 'lb damage|limit burst up|lb boost'],
  [/limit burst gauge fill rate by (?<n>\d+)%/i, 'Limit Burst gauge fill rate', '%', 'lb fill rate|lb gauge'],
  [/^Increase LB gauge by (?<n>[\d.]+) per turn/, 'Limit Burst gauge each turn', '', 'auto limit|lb per turn|lb gauge'],
  [/^Recover MP \((?<n>\d+)%\) per turn/, 'MP each turn', '%', 'auto refresh|refresh|mp regen'],
  [/^Recover HP \((?<n>\d+)%\) per turn/, 'HP each turn', '%', 'hp regen|auto regen'],
  [/^(?<n>\d+)% chance of evading physical/, 'Physical evasion', '%', 'evade|evasion|dodge physical|physical dodge'],
  [/^(?<n>\d+)% chance of evading magic/, 'Magic evasion', '%', 'evade|evasion|dodge magic'],
  [/^Increase (?:physical |magic )?accuracy by (?<n>\d+)%/, 'Accuracy', '%', 'hit rate'],
  [/crit\. chance by (?<n>\d+)%/, 'Critical chance', '%', 'crit|critical hit'],
  [/jump attacks by (?<n>\d+)%/, 'Jump damage', '%', 'jump boost'],
  [/^Increase (?:Esper summon|all summoning) damage by (?<n>\d+)%/, 'Esper damage', '%', 'summon damage|evocation damage|evo mag'],
  [/^Increase all stats gained from (?:espers|[A-Z]).*? by (?<n>\d+)%/, 'Esper stat bonus', '%', 'stats from espers'],
  [/^Reduce MP consum\w* .*?by (?<n>\d+)%/, 'Lower MP cost', '%', 'mp cost|half mp|mp saver'],
  [/^Increase chance of being targeted by (?<n>\d+)%/, 'Draws attacks', '%', 'provoke|aggro|taunt|targeted'],
  [/^Reduce chance of being targeted by (?<n>\d+)%/, 'Hides from attacks', '%', 'camouflage|less targeted'],
  [/maximum chain modifier by (?<n>\d+)%|chain modifier cap \((?<k>\d+)%/, 'Higher chain cap', '%', 'chain modifier|chain cap'],
  [/speed at which .* chains stack/, 'Faster chains', '', 'chain speed|chain boost'],
  [/fatal damage/, 'Survives a fatal blow', '', 'last stand|guts|endure'],
  [/^Gain (?<w>.+?)(?: \(Auto\))? at the start of a battle/, m => (/Morale/.test(m.groups.w) ? 'Morale' : /^(Regen|Faith|Shell|Protect|Bravery|Reflect)\b/.test(m.groups.w) ? `Auto ${m.groups.w.replace(/\s*\(.*$/, '')}` : 'Starts battle with an effect on'), '', 'start of battle'],
  [/^Absorb (?<w>\w+) elemental/, m => `Absorbs ${m.groups.w.toLowerCase()}`, '', m => `${m.groups.w} absorb`], [/^Increase summoning damage of .*?by (?<n>\d+)%/, 'Esper damage', '%', ''], [/drop rate/, 'Better drops or steals', '', 'drop rate|steal rate'],
  [/^Cast .*Morale|morale/i, 'Morale', '', 'morale'],
  [/^Cast (?<w>.+?) at the start of/, 'Casts something by itself', '', 'auto cast'],
  [/counter/i, 'Counter', '', 'counterattack|countering'],
  [/EXP gained/, 'More EXP', '', 'exp up|experience'], [/gil obtained/, 'More gil', '', 'gil up|money'],
  [/chance of encounters|encounter/i, 'Fewer or more encounters', '', 'encounter rate'], [/^During explorations/, 'Exploration effect', '', 'exploration'],
  [/^Normal attacks hit/, 'More hits on normal attacks', '', 'multi hit|normal attack'], [/normal attack/i, 'Normal attack effect', '', 'normal attack'],
  [/item drop|steal/i, 'Better drops or steals', '', ''],
  [/Dual-?cast|multicast|cast.* twice/i, 'Casts more than once a turn', '', 'dualcast|multicast|w-ability'],
  [/when HP drops below/, 'Boost at low HP', '', 'low hp|adrenaline'],
  [/(?:HP|healing).*(?:restored|received)|healing/i, 'Better healing', '', 'healing up'],
  [/stat reductions|reduced|immunity to|break resistance|cannot be reduced/i, 'Protects stats from breaks', '', 'break resistance|break immunity'],
  [/^Reduce (?:physical |magic |all )?damage taken/, 'Takes less damage', '', 'damage reduction|mitigation'],
  [/(?:physical|magic) damage .*(?:by|\()(?<n>\d+)%/i, 'Damage boost', '%', 'damage up'],
];
const ACTIVE = [
  [/Restore .*HP|Heal|Recover .*HP/i, 'Heals HP', 'healing|cure|heal|restore hp'], [/Restore .*MP|Recover .*MP/i, 'Restores MP', 'restore mp|ether'],
  [/Revive|Remove KO|KO'd|Auto-revive/i, 'Revives', 'raise|resurrect|phoenix|reraise'], [/Cure|Remove (?:all )?(?:status|poison|blind|sleep|silence|paraly|confus|disease|petri)|status ailment/i, 'Cures status ailments', 'esuna|cleanse|remove poison'],
  [/Remove .*(?:buff|status effects|effects)|dispel/i, 'Removes buffs or breaks', 'dispel|dispelga'], [/Inflict|chance to (?:poison|blind|sleep|silence|paralyze|confuse|infect|petrify|charm|stop|KO)|Petrify|Stop /i, 'Inflicts ailments', 'status attack|inflict'],
  [/Reduce (?:physical |magic |all )?damage taken|Reduce .*damage taken/i, 'Reduces damage taken', 'mitigation|protect|shell|wall'], [/Add .*element|elements? to/i, 'Adds an element to attacks', 'imbue|enelement'],
  [/LB gauge|limit burst gauge|limit gauge/i, 'Fills the Limit Burst gauge', 'lb gauge|entrust'], [/Steal/i, 'Steals items', 'steal|mug'], [/damage against/i, 'Killer buff for a few turns', 'killer buff'],
  [/Reflect|reflect/, 'Reflects magic', 'reflect'], [/draw attacks|provoke|chance of being targeted|cover|Protect ally/i, 'Covers or provokes', 'cover|provoke|taunt'], [/turns? .*dodge|evade|Dodge/i, 'Dodges attacks', 'mirage|blink|dodge'],
  [/Gain (?:the )?(?:use|access)|Unlock|Use .* times|Cast /i, 'Unlocks or casts other abilities', 'unlock|multicast|dualcast'], [/view info|Libra/i, 'Shows enemy info', 'libra|scan'], [/Escape/i, 'Escapes battle', 'escape'],
  [/barrier|HP shield/i, 'HP barrier', 'barrier'], [/esper gauge/i, 'Fills the esper gauge', 'evocation gauge|esper orbs'], [/additional \d+% .*next skill/i, 'Stronger next skill', 'charge|next attack'], [/chain by itself/i, 'Chains by itself', 'self chain'],
  [/ability modifier|LB modifier/i, 'Stronger skills for a few turns', 'modifier up'], [/% HP damage to .*enem/i, 'Damage by a share of HP', 'gravity|percent damage'], [/% HP damage to caster/i, 'Costs HP', 'sacrifice'], [/summon any esper/i, 'Summons any esper', 'evoke'], [/^Increase Accuracy/i, 'Accuracy buff', 'hit rate'], [/^Reduce .* to caster/, 'Lowers its own stats', 'drawback'], [/Remove every element/i, 'Removes added elements', 'remove imbue'],
  [/^Defend one ally|intercept attacks/i, 'Covers allies', 'cover|protect ally'], [/^Remove caster from fight/i, 'Leaves the battle for a moment', 'hide|jump away'], [/to the rest of the party/i, 'Lowers its own party\'s stats', 'drawback'], [/^Gain .* for .*turns?/i, 'Unlocks or casts other abilities', ''], [/Nullify next spell/i, 'Blocks the next spell', 'spell shield'], [/^Absorb /i, 'Absorbs an element', 'absorb'], [/^Remove /i, 'Removes buffs or breaks', ''], [/cooldown/i, 'Shortens cooldowns', 'cooldown'], [/^Sing /i, 'Song', 'sing|bard'], [/^Mirror/i, 'Copies buffs', 'mirror'], [/^Choose \d+ targets/i, 'Picks several targets', ''],
  [/^Remove all status/i, 'Cures status ailments', ''], [/Randomly use/i, 'Uses a random ability', 'random'], [/turn delay|Use .* (?:once|after)|, if used after/i, 'Unlocks or casts other abilities', ''], [/KO|Instant/i, 'Instant KO', 'death|instant death'], [/Increase (?:all |damage|LB|jump|physical|magic)/i, 'Damage buff for a few turns', 'damage up'],
  [/morale/i, 'Morale', 'morale'], [/Sacrifice|HP cost|caster's HP/i, 'Costs HP', 'sacrifice'],
];

export function tagger() {
const tags = [], at = new Map();
const tag = (g, label, unit = '', also = '') => { const k = `${g}|${label}`; if (!at.has(k)) { at.set(k, tags.length); tags.push([g, label, unit, also]); } return at.get(k); };
// the fixed lists first, in the game's order, so the filters read the same every build
for (const e of ELS) tag('elres', `${e} resistance`, '%', `${e} resist|${e} res|resist ${e}${e === 'Lightning' ? '|thunder resistance' : ''}`);
for (const a of AILS) tag('ailres', `${a} resistance`, '%', `${a} resist|${a} res|resist ${a}|${a} immunity${a === 'Confusion' ? '|confuse resistance' : a === 'Paralysis' ? '|paralyze resistance' : ''}`);
for (const s of STATS) tag('stat', `${s} bonus`, '%', `${s} %|${s} up|${s} boost`);
for (const s of STATS) tag('stat', `${s} bonus (flat)`, '', `flat ${s}|static ${s}`);
// the names players use (a reader's request, 2026-12-19). Each also answers to its names with the stat: "tdw atk"
const named = (l, s) => (s ? `${l}|equipment` : l).split('|').flatMap(x => (s ? [`${x} ${s}`, `${s} ${x}`] : [x])).join('|');
const TDH = 'true doublehand|true double hand|doublehand|double hand|double handed|tdh|single wield|single wielding|one weapon|single weapon', TDW = 'true dual wield|true dual wielding|tdw|two weapons';
for (const s of [null, ...STATS]) tag('gearstat', `True Doublehand: ${s || 'any stat'}`, '%', named(TDH, s));
for (const s of [null, ...STATS]) tag('gearstat', `True Dual Wield: ${s || 'any stat'}`, '%', named(TDW, s));
tag('hand', 'One-handed weapon', '', 'one handed|one hand|onehanded|single hand|single handed|singlehanded|1 handed|1 hand|1h');
tag('hand', 'Two-handed weapon', '', 'two handed|two hand|twohanded|double handed|double hand|dual handed|dual hand|2 handed|2 hand|2h');
for (const [r, l] of Object.entries(RACES)) tag('killer', `${l} killer`, '%', `${l} slayer|damage against ${r}|${r} killer${RACE_WORDS[r] ? `|${RACE_WORDS[r]} killer` : ''}`);
for (const e of ELS) tag('el', `${e} element`, '', `${e} weapon`);
let got = new Map();
  let only = ''; // reading a bonus that only some units get: which
  const add = (id, v = 0, cond = false) => { const o = got.get(id) || { v: 0, c: 0, u: 0 }; const most = (k, key) => { const b = (o[`${k}By`] ??= {}); b[key] = cond === true ? Math.max(b[key] || 0, v || 1e-9) : (b[key] || 0) + (v || 1e-9); o[k] = Math.max(...Object.values(b)); }; // the same condition adds up; "with a sword", "with an axe" are one or the other
    if (only) most('u', `${only}|${cond || ''}`); else if (cond) most('c', cond); else { o.v += v; o.always = true; } got.set(id, o); };
  const E = (g, e, v, c) => add(at.get(`${g}|${e}`), v, c);
  const fx = (label, v = 0, unit = '', also = '', c = false) => add(tag('fx', label, unit, also), v, c), cast = (label, v = 0, unit = '', also = '') => { const id = tag('cast', label, unit, also), o = got.get(id) || { v: 0, c: 0, always: true }; o.v = Math.max(o.v, v); got.set(id, o); };
  /* passives: always on while worn */
  const passive = t0 => {
    const t = t0.replace(/\s*\[Ignore parameter limit\]$/, '').replace(/; ignores parameter limit$/, ''); let m;
    if (/^Grant '|^No effect/.test(t)) return true;
    const p = parseLine(t);
    if (p && !/for \w+ turns?/.test(t)) {
      const cs = p.cond || false, c = cs && !/^armed with (?:two weapons|a single weapon(?: \(and no shield\))?)$/.test(cs) ? cs : false; // "a single axe" is a condition, "a single weapon" is what the tag says
      for (const x of p.mods) { const v = x.pct ?? x.flat ?? x.boost; if (v <= 0) continue;
        if (x.boost != null) E('gearstat', `${/two weapons/.test(p.cond || '') ? 'True Dual Wield' : 'True Doublehand'}: ${x.stat}`, v, c); else E('stat', `${x.stat} bonus${x.pct != null ? '' : ' (flat)'}`, v, cs); }
      for (const x of p.res) E('elres', `${x.el} resistance`, x.v, cs);
      return true;
    }
    if ((m = /^(Increase|Reduce) (physical|magic|physical and magic) damage against (.+?) (?:by (\d+)%|\((\d+))/.exec(t)) && m[1] === 'Increase' && !/turn|ally|allies/.test(t)) { let n = 0; for (const r of Object.keys(RACES)) if (m[3].includes(r)) { E('killer', `${RACES[r]} killer`, +(m[4] || m[5]), / when /.test(t)); n++; } if (n) return true; }
    if ((m = /^Increase resistance to all status effects by (\d+)%/.exec(t)) || (m = /^Increase (?:all status|status ailment)[^%]*?(\d+)%/.exec(t))) { for (const a of AILS.slice(0, 8)) E('ailres', `${a} resistance`, +m[1], /turn/.test(t)); return true; }
    if ((m = /^Increase resistance to (.+?) by (\d+)%/.exec(t)) || (m = /^Increase ([A-Z]\w+) resistance by (\d+)%/.exec(t))) { let n = 0; for (const w of m[1].split(/, | and /)) if (AILS.includes(ail(w.trim()))) { E('ailres', `${ail(w.trim())} resistance`, +m[2], / for \w+ turn/.test(t)); n++; } if (n) return true; }
    for (const [re, label, unit, also] of PASSIVE) if ((m = re.exec(t))) { fx(typeof label === 'function' ? label(m) : label, +(m.groups?.n || m.groups?.k || 0), unit || '', typeof also === 'function' ? also(m) : also || '', / when /.test(t)); return true; }
    return false;
  };
  /* what an ability, a spell or a used item does */
  // how hard an attack hits: the total of its line, "(2.5x * 2 = 5x, ATK)" 5, "(15x each, 60x total, ATK)" 60, "(10x, MAG)" 10
  const power = t => +(/= ([\d.]+)x/.exec(t)?.[1] || /([\d.]+)x total/.exec(t)?.[1] || /\(([\d.]+)x/.exec(t)?.[1] || 0);
  const active = t => {
    // notes on when it can be used say nothing about what it does
    if (/^Usable from turn|^\[(?:Requirement|\d+ uses? per battle)|^\d+ turns? cooldown|^Cost: |^\[\d+ turns? cooldown/.test(t)) return true;
    const inner = /^(?:Apply battlefield effect to [^:]*|At the start of [^:]*|Next turn): ([\s\S]+)$/.exec(t);
    if (inner) { if (/^Apply/.test(t)) cast('Battlefield effect', 0, '', 'field effect|terrain'); for (const x of inner[1].split('\n')) active(x.charAt(0).toUpperCase() + x.slice(1)); return true; }
    let ok = false, m; const els = s => ELS.filter(e => new RegExp(`\\b${e}\\b`, 'i').test(s)), yes = () => { ok = true; };
    if (/damage/i.test(t) && /^(Physical|Magic|Hybrid|Evoke|Fixed|Deal|Jump|Delayed|Drain)/.test(t)) { const l = els(t.split('damage')[0]); if (l.length) for (const e of l) cast(`${e} attack`, power(t), 'x', `${e} damage|${e} spell`); cast(/^Magic/.test(t) ? 'Magic attack' : /^Hybrid/.test(t) ? 'Hybrid attack' : /^Evoke/.test(t) ? 'Evoke attack' : /^Physical|^Jump/.test(t) ? 'Physical attack' : 'Other attack', power(t), 'x'); if (/to all enemies/.test(t)) cast('Hits all enemies', 0, '', 'aoe|area attack'); yes(); }
    if (/^[\d-]+ (?:physical|magic) attacks? \(/.test(t)) { cast('Physical attack', power(t), 'x'); yes(); }
    if ((m = /^Increase ((?:[A-Z][a-z]+(?:, | and )?)+) (?:physical|magic) damage (?:by (\d+)%|\((\d+)%\))/.exec(t)) && els(m[1]).length) { for (const e of els(m[1])) cast(`${e} damage boost`, +(m[2] || m[3]), '%', `amplify ${e}|${e} amp|${e} damage up`); yes(); }
    if ((m = /^Increase (.+?) to all (.+?) allies$/.exec(t)) && /\(\d+%\)/.test(m[1])) { for (const [, l, n] of m[1].matchAll(/((?:HP|MP|ATK|DEF|MAG|SPR)(?:(?:, | and )(?:HP|MP|ATK|DEF|MAG|SPR))*) \((\d+)%\)/g)) for (const x of l.split(/, | and /)) cast(`Party ${x} boost for one group`, +n, '%', `leader ${x}`); yes(); }
    if ((m = /^(?:\d+% chance to )?[Ii]ntercept (physical|magical|unknown) damage to allies/.exec(t))) { cast(m[1] === 'magical' ? 'Covers allies from magic' : m[1] === 'physical' ? 'Covers allies from physical hits' : 'Covers allies', 0, '', `cover|${m[1]} cover|tank`); yes(); }
    if ((m = /^Reduce resistance to (.+?) by (\d+)%/.exec(t))) { for (const e of m[1] === 'all elements' ? ELS : els(m[1])) { cast(`${e} imperil`, +m[2], '%', `lowers ${e} resistance|${e} debuff`); yes(); } }
    if ((m = /^Reduce ((?:ATK|DEF|MAG|SPR)(?:(?:, | and )(?:ATK|DEF|MAG|SPR))*) by (\d+)%/.exec(t)) && /enem/.test(t)) { for (const s of m[1].split(/, | and /)) cast(`${s} break`, +m[2], '%', `lowers ${s}|${s} debuff`); yes(); }
    if ((m = /^Increase resistance to (.+?) by (\d+)%/.exec(t))) { for (const e of m[1] === 'all elements' ? ELS : els(m[1])) { cast(`Raises ${e.toLowerCase()} resistance for a few turns`, +m[2], '%', `${e} resistance buff`); yes(); } if (/status|Poison|Blind|Sleep|Silence|Paraly|Confus|Disease|Petri|Charm|Stop/.test(m[1])) { cast('Raises status resistance for a few turns'); yes(); } }
    if ((m = /^Increase ((?:HP|MP|ATK|DEF|MAG|SPR)(?:(?:, | and )(?:HP|MP|ATK|DEF|MAG|SPR))*) by (\d+)%/.exec(t)) && /turn|fight/.test(t)) { for (const s of m[1].split(/, | and /)) cast(`${s} buff`, +m[2], '%', `raises ${s}`); yes(); }
    for (const [re, label, also] of ACTIVE) if ((m = re.exec(t))) { cast(typeof label === 'function' ? label(m) : label, 0, '', also || ''); yes(); }
    return ok;
  };
  // a vision card's line, in the words the item lines use
  const VC = [[/^Increase LB damage \((\d+)%\)/, 'Increase LB damage by $1%'], [/^Increase physical evasion \((\d+)%\)/, '$1% chance of evading physical attacks'], [/^Increase magic evasion \((\d+)%\)/, '$1% chance of evading magic attacks'],
    [/^Decrease MP used \((\d+)%\)/, 'Reduce MP consumption by $1%'], [/^Increase jump damage \((\d+)%\)/, 'Increase damage dealt by jump attacks by $1%'], [/^Increase LB gauge fill rate \((\d+)%\)/, 'Increase the limit burst gauge fill rate by $1%'],
    [/^Increase (?:evoke damage|EVO MAG) \((\d+)%\)/, 'Increase all summoning damage by $1%'], [/^Increase LB gauge \(([\d.]+)(?:-[\d.]+)?\) per turn/, 'Increase LB gauge by $1 per turn'], [/^Increase resistance to all status ailments \((\d+)%\)/, 'Increase resistance to all status effects by $1%'],
    [/^Increase resistance to ([a-z]+) \((\d+)%\)/, (_, a, n) => `Increase resistance to ${cap(a)} by ${n}%`], [/^Increase (esper|[A-Z][\w ]+?)'s bonus stats \((\d+)%\)/, (_, e, n) => `Increase all stats gained from ${e === 'esper' ? 'espers' : e} by ${n}%`],
    [/^Increase chance of being targeted \((\d+)%\)/, 'Increase chance of being targeted by $1%'], [/^Increase chain modifier for (\w+) chain /, 'Increase the speed at which $1 chains stack '], [/^Mitigate /, 'Reduce '], [/^Increase experience gained from battles/, 'Increase EXP gained from battles'], [/^Auto-cast (.+?) at the start of a battle.*$/, 'Cast $1 at the start of a battle'], [/^Auto-cast (.+?) every turn:?$/, 'Cast $1 at the start of each turn'],
    [/^Decrease ([a-z, ]+) resistance \((\d+)%\) for/, (x, l, n) => (l.split(/, | and /).every(e => ELS.includes(cap(e))) ? `Reduce resistance to ${l.split(/, | and /).map(cap).join(', ')} by ${n}% for` : x)],
    [/^Increase ([a-z, ]+) (physical|magic) damage \(/, (x, l, k) => (l.split(/, | and /).every(e => ELS.includes(cap(e))) ? `Increase ${l.split(/, | and /).map(cap).join(', ')} ${k} damage (` : x)],
    [/ damage against ([a-z, ]+) \(/, (_, l) => ` damage against ${l.replace(/[a-z]+/g, w => (w === 'and' ? w : cap(w)))} (`]];
  const vision = (text, act) => {
    if (/^(?:\[[^\]]+\]\s*)?(?:\[\d+ turns? cooldown|Cost: |Hits: |\d+\. )/.test(text) || !text.trim()) return true; // how it is used, not what it does
    const parts = vcParts(text); let ok = true; act ||= / for \d+ turns?\b/.test(text);
    for (const { who, t } of parts) { only = who || ''; const x = VC.reduce((s, [a, b]) => s.replace(a, b), t); if (x && !(act ? active(x) || passive(x) : passive(x) || active(x))) ok = false; }
    only = ''; return ok;
  };
  const start = () => { got = new Map(); only = ''; };
  const finish = () => { // "any stat": the best of the six
    for (const f of ['True Doublehand', 'True Dual Wield']) { const l = STATS.map(s => got.get(at.get(`gearstat|${f}: ${s}`))).filter(Boolean); if (!l.length) continue;
      const max = (k, x) => Math.max(0, ...x.map(o => o[k] || 0)), al = l.filter(o => o.always); got.set(at.get(`gearstat|${f}: any stat`), { v: max('v', al), c: max('c', l), u: max('u', l), always: al.length > 0 }); }
    return [...got].filter(([id, o]) => !(tags[id][0] === 'elres' || tags[id][0] === 'ailres') || o.v > 0 || (!o.v && (o.c > 0 || o.u > 0)))
    .map(([id, o]) => { const n = x => (x > 1e-6 ? x : 0); return o.always ? [id, n(o.v), ''] : o.c > 0 ? [id, n(o.c), '*'] : [id, n(o.u), '!']; })
    .sort((a, b) => a[0] - b[0]).map(([id, v, c]) => `${id}${v ? `:${+v.toFixed(1)}` : ''}${c}`).join(' '); };
  return { tags, groups, start, finish, passive, active, vision, E, fx, cast, ail, cap, onlySome: v => { only = v || ''; } };
}
