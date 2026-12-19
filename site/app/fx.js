// fx.js: reading one line of effect text (an item's, a unit's or a vision card's passive). Plain functions, no page and no
// data loading: stats.js (the totals), gearpick.js (the best gear) and tools/ffbe-gear.mjs all read lines here, so the number
// a page shows and the number gear is chosen by are the same.
export const STAT6 = ['HP', 'MP', 'ATK', 'DEF', 'MAG', 'SPR'];
const STAT_RE = '(?:HP|MP|ATK|DEF|MAG|SPR)';
const LIST = `${STAT_RE}(?:(?:, | and | or )${STAT_RE})*`;
const LIST_RE = new RegExp(`(${LIST}) by (\\d+(?:\\.\\d+)?)(%?)`, 'g');
const PAREN_RE = new RegExp(`(${LIST}) \\((\\d+(?:\\.\\d+)?)(%?)\\)`, 'g');
const ELS = 'Fire|Ice|Lightning|Water|Wind|Earth|Light|Dark';

/* ---------- stat lines ---------- */
// -> { mods: [{ stat, pct | flat | boost }], cond: text | null, res: [{ el, v }] } or null when the line isn't about stats
export function parseLine(text) {
  const t = String(text || '').trim().replace(/\ball stats\b(?! gained)/, 'HP, MP, ATK, DEF, MAG and SPR')
    .replace(PAREN_RE, '$1 by $2$3') // "ATK (50%)" is written both ways
    .replace(/(?:,| and) (?:physical |magic )?(?:accuracy|crit\. chance) (?:by \d+%|\(\d+%\))/, '');
  const m = /^(Increase|Reduce|Decrease) (.+?)(?: when (.+))?$/.exec(t);
  if (!m) return null;
  const sign = m[1] === 'Increase' ? 1 : -1;
  const [body0, neg] = m[2].split(/ and (?:reduce|decrease) /);
  let body = body0;
  const cond = m[3] || null;
  // elemental resistance: "resistance to Fire, Ice and Water by 25%"
  const r = /^resistance to ([A-Za-z, ]+?) by (\d+)%$/.exec(body);
  if (r) {
    if (r[1] === 'all elements') r[1] = 'Fire, Ice, Lightning, Water, Wind, Earth, Light and Dark';
    const els = r[1].split(/, | and /).map(s => s.trim()).filter(s => new RegExp(`^(${ELS})$`).test(s));
    return els.length ? { mods: [], res: els.map(el => ({ el, v: sign * +r[2] })), cond } : null;
  }
  const boost = /^equipment /.test(body);
  if (boost) body = body.slice(10);
  const mods = [];
  const read = (s, sg) => s.replace(LIST_RE, (_, list, n, pct) => {
    for (const stat of list.split(/, | and | or /)) mods.push(boost ? { stat, boost: sg * +n } : pct ? { stat, pct: sg * +n } : { stat, flat: sg * +n });
    return '';
  }).replace(/\band\b|,/g, '').trim();
  const rest = read(body, sign) + (neg ? read(neg, -1) : '');
  if (!mods.length || rest) return null; // something else is in the line (damage, a buff, a chance): not a stat passive
  return { mods, res: [], cond };
}

/* ---------- a vision card's line, in the words the item lines use ---------- */
// -> { who: the units it works for (text) | null, t: the line } or null for a line about its active ability
const WEAR = { fist: 'fist weapon', clothes: 'cloth armor', dagger: 'short sword' };
export function vcLine(text) {
  let t = String(text).trim(), who = null;
  const b = /^\[([^\]]+)\]\s*/.exec(t);
  if (b) { if (/cooldown|per battle|available on turn/i.test(b[1])) return null; who = b[1]; t = t.slice(b[0].length); }
  t = t.replace(/\bstatic /g, '') // both of "static HP (1000) and static ATK (500)" (2026-12-19: only the first, so 12 bonuses were never counted)
    .replace(/when single wielding any weapon with or without shield$/, 'when armed with a single weapon')
    .replace(/when single wielding any weapon$/, 'when armed with a single weapon (and no shield)')
    .replace(/when dual wielding\]?$/, 'when armed with two weapons')
    .replace(/when equipped with an? (fist|clothes|dagger)$/, (_, x) => `when equipped with a ${WEAR[x]}`)
    .replace(/^Enable dual wielding of one-handed weapons$/, 'Enable unit to equip two one-handed weapons')
    .replace(/^Increase all elements resistance \((\d+)%\)/, 'Increase resistance to all elements by $1%')
    .replace(/^Increase ([a-z, ]+?) resistance \((\d+)%\)/, (s, l, n) => { const els = l.split(/, and |, | and /).map(x => x.trim()); return els.every(e => new RegExp(`^(${ELS})$`, 'i').test(e)) ? `Increase resistance to ${els.map(cap).join(', ')} by ${n}%` : s; });
  return { who, t };
}
// the same for a whole ability: one line can hold two amounts ("… light resistance (30%) and fire … resistance (20%)")
export const vcParts = text => { const m = /^(\[[^\]]+\]\s*)?(Increase [a-z, ]+ resistance \(\d+%\)) and ([a-z, ]+ resistance \(\d+%\))$/.exec(String(text).trim()); return (m ? [`${m[1] || ''}${m[2]}`, `${m[1] || ''}Increase ${m[3]}`] : [text]).map(vcLine).filter(Boolean); };
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const ROLE_CAT = { 'physical attacker': 'attacker', 'magic attacker': 'mage', debuffer: 'breaker', support: 'support', healer: 'healer', 'physical tank': 'physical tank', 'magic tank': 'magic tank' };
// does a vision card's "who" fit this unit? cats: its category names (data/party-rules.json), lower case. null: can't tell
export function whoFits(who, u, cats = new Set()) {
  if (!who) return true;
  const one = s => {
    const x = s.trim().toLowerCase().replace(/ units?$/, '');
    if (x === 'male' || x === 'female') return String(u.gender || '').toLowerCase() === x;
    if (x === 'max 7★') return u.maxRarity === '7★';
    if (ROLE_CAT[x]) return cats.has(ROLE_CAT[x]) || u.role === s.trim() || (u.roles || []).includes?.(s.trim());
    return cats.has(x) || String(u.origin || '').toLowerCase() === x || String(u.name || '').toLowerCase() === x;
  };
  return who.split(/, or |, (?!.* and )| or /).some(p => p.split(' and ').every(one));
}

/* ---------- the other lines gear is chosen by ---------- */
const RACES = ['Beasts', 'Avians', 'Aquatics', 'Demons', 'Humans', 'Machinas', 'Dragons', 'Fairies', 'Insects', 'Stones', 'Plants', 'Reapers'];
// -> { pct, boost, flat: 6 numbers; res: { el: n }; cond; two: the boost counts with two weapons; kp, km: { race: % }; lb; dw; evade; taunt; esper } or null
export function readFx(t) {
  t = String(t).replace(/\s*\[Ignore parameter limit\]$/, '');
  let m;
  const p = parseLine(t);
  if (p) {
    const o = { cond: p.cond };
    for (const x of p.mods) { const k = x.pct != null ? 'pct' : x.boost != null ? 'boost' : 'flat'; (o[k] ??= [0, 0, 0, 0, 0, 0])[STAT6.indexOf(x.stat)] += x[k]; }
    if (o.boost) o.two = /two weapons/.test(p.cond || '');
    if (p.res.length) o.res = Object.fromEntries(p.res.map(x => [x.el.toLowerCase(), x.v]));
    return o;
  }
  if ((m = /^Increase (physical|magic|physical and magic) damage against (.+?) (?:by (\d+)%|\((\d+)(?:\/\d+)*%\))(?: when (.+))?$/.exec(t))) {
    const k = {}, list = m[2].toLowerCase();
    for (const r of RACES) if (list.includes(r.toLowerCase())) k[r] = +(m[3] || m[4]);
    if (!Object.keys(k).length) return null;
    return { cond: m[5] || null, ...(m[1] !== 'magic' ? { kp: k } : {}), ...(m[1] !== 'physical' ? { km: k } : {}) };
  }
  if ((m = /^Increase LB damage (?:by |\()(\d+)%\)?(?: when (.+))?$/.exec(t))) return { cond: m[2] || null, lb: +m[1] };
  if ((m = /^Enable unit to equip two one-handed (.+)$/.exec(t))) return { cond: null, dw: m[1] === 'weapons' ? ['any'] : m[1].split(/, | and /).map(x => x.trim().replace(/s$/, '').toLowerCase()) };
  if ((m = /^(\d+)% chance of evading physical attacks$/.exec(t)) || (m = /^Increase physical evasion \((\d+)%\)$/.exec(t))) return { cond: null, evade: +m[1] };
  if ((m = /^Increase chance of being targeted by (\d+)%$/.exec(t))) return { cond: null, taunt: +m[1] };
  if ((m = /^Increase all stats gained from ([A-Z][\w' ]*?|espers) by (\d+)%$/.exec(t))) return { cond: null, esper: [m[1] === 'espers' ? null : m[1], +m[2]] };
  return null;
}

/* ---------- what helps in battle beside the six stats (a reader's suggestion, 2026-12-18) ----------
   -> [{ k, v, v2, cond, over }]: lbTurn, lbStart (LB gauge, v2: the top of a range), lbFill, lbDmg, evadeP, evadeM, mpTurn, mpCost, jump,
   evoke in %, killers { k: 'kill', race, p, m }, ailments { k: 'ail', el }. Only what lasts: a buff "for 3 turns" is not read. */
export const AILMENTS = ['Poison', 'Blind', 'Sleep', 'Silence', 'Paralyze', 'Confuse', 'Disease', 'Petrify'], MORE_AIL = ['Charm', 'Stop', 'Berserk', 'Death'];
const AIL_AS = { paralysis: 'Paralyze', paralyze: 'Paralyze', confusion: 'Confuse', confuse: 'Confuse', petrification: 'Petrify', petrify: 'Petrify', stone: 'Petrify' };
const ailName = x => { const l = x.trim().toLowerCase(), n = AIL_AS[l] || l.charAt(0).toUpperCase() + l.slice(1); return AILMENTS.includes(n) || MORE_AIL.includes(n) ? n : null; };
const moreMemo = new Map();
export function readMore(t) { let x = moreMemo.get(t); if (x === undefined) moreMemo.set(t, x = more(String(t))); return x; }
function more(t0) {
  const over = / \[Ignore parameter limit\]$/.test(t0), t = t0.replace(/ \[Ignore parameter limit\]$/, ''), w = / when (.+)$/.exec(t), cond = w ? w[1] : null, b = w ? t.slice(0, w.index) : t; let m;
  const one = (k, v, v2) => [{ k, v: +v, ...(v2 ? { v2: +v2 } : {}), cond }];
  if ((m = /^Increase LB gauge (?:by |\()(\d+)(?:-(\d+))?\)? per turn$/.exec(b))) return one('lbTurn', m[1], m[2]);
  if ((m = /^At the start of a battle(?:, on brave-shift)?(?: or when revived)?: increase LB gauge by (\d+)(?:-(\d+))? to caster$/.exec(t))) return [{ k: 'lbStart', v: +m[1], ...(m[2] ? { v2: +m[2] } : {}), cond: null }];
  if ((m = /^Increase (?:the limit burst|LB) gauge fill rate (?:by |\()(\d+)%\)?$/.exec(b))) return one('lbFill', m[1]);
  if ((m = /^Increase LB damage (?:by |\()(\d+)%\)?$/.exec(b))) return one('lbDmg', m[1]);
  if ((m = /^(\d+)% chance of evading (physical|magic) attacks$/.exec(b))) return one(m[2] === 'magic' ? 'evadeM' : 'evadeP', m[1]);
  if ((m = /^Increase (physical|magic) evasion (?:by |\()(\d+)%\)?$/.exec(b))) return one(m[1] === 'magic' ? 'evadeM' : 'evadeP', m[2]);
  if ((m = /^Recover MP \((\d+(?:\.\d+)?)%\) per turn$/.exec(b))) return one('mpTurn', m[1]);
  if ((m = /^Reduce MP consumption by (\d+)%$/.exec(b))) return one('mpCost', m[1]);
  if ((m = /^Increase damage dealt by jump attacks by (\d+)%$/.exec(b))) return one('jump', m[1]);
  if ((m = /^Increase all summoning damage by (\d+)%$/.exec(b))) return one('evoke', m[1]);
  if ((m = /^Increase resistance to all status effects by (\d+)%$/.exec(b))) return AILMENTS.map(el => ({ k: 'ail', el, v: +m[1], cond }));
  if ((m = /^Increase resistance to (.+?) by (\d+)%$/.exec(b)) || (m = /^Increase (.+?) resistance (?:by |\()(\d+)%\)?$/.exec(b))) { const l = m[1].split(/, | and /).map(ailName); return l.every(Boolean) ? l.map(el => ({ k: 'ail', el, v: +m[2], cond })) : null; }
  const f = /damage against/.test(t) ? readFx(t) : null;
  if (f && (f.kp || f.km)) return [...new Set([...Object.keys(f.kp || {}), ...Object.keys(f.km || {})])].map(race => ({ k: 'kill', race, p: f.kp?.[race] || 0, m: f.km?.[race] || 0, cond: f.cond, over }));
  return null;
}

/* ---------- conditions on the gear worn ---------- */
export const KNOWN_TYPES = new Set(['short sword', 'throwing weapon', 'sword', 'great sword', 'katana', 'axe', 'hammer', 'mace', 'spear', 'fist weapon', 'rod', 'staff', 'bow', 'gun', 'whip', 'instrument', 'light shield', 'heavy shield', 'hat', 'helm', 'cloth armor', 'light armor', 'heavy armor', 'robe', 'accessory']);
const lc = s => String(s || '').toLowerCase();
// a condition as a test of the gear worn. g: { weapons: [{ type, twoHanded, el: [] }], shield, items: [{ name, type }] }, types and
// names in any case. The test gives true / false, or null when gear can't answer it ("when HP is above 50%")
const condMemo = new Map();
export function condTest(cond) {
  if (!cond) return () => true;
  let f = condMemo.get(cond);
  if (!f) condMemo.set(cond, f = make(cond));
  return f;
}
function make(cond) {
  const c = lc(cond).trim(), one = g => g.weapons.length === 1;
  if (c === 'unarmed') return g => g.weapons.length === 0;
  if (c === 'armed with two weapons') return g => g.weapons.length === 2;
  if (c === 'armed with a single weapon (and no shield)') return g => one(g) && !g.shield;
  if (c === 'armed with a single weapon') return one;
  if (c === 'armed with a single one-handed weapon (and no shield)') return g => one(g) && !g.weapons[0].twoHanded && !g.shield;
  if (c === 'armed with a single one-handed weapon') return g => one(g) && !g.weapons[0].twoHanded;
  if (c === 'armed with a single two-handed weapon') return g => one(g) && !!g.weapons[0].twoHanded;
  let m = /^armed with an? (fire|ice|lightning|water|wind|earth|light|dark) weapon$/.exec(c);
  if (m) return g => g.weapons.some(x => x.el.some(e => lc(e) === m[1]));
  m = /^armed with a single (.+?)( \(and no shield\))?$/.exec(c);
  if (m) { const types = m[1].split(/, | or /).map(t => t.trim()), bare = !!m[2]; return g => one(g) && types.includes(lc(g.weapons[0].type)) && !(bare && g.shield); }
  m = /^equipped with an? (.+)$/.exec(c);
  if (m) { const types = m[1].split(/, | or /).map(t => t.trim()); if (types.every(t => KNOWN_TYPES.has(t))) return g => g.items.some(i => types.includes(lc(i.type))); }
  m = /^equipped with (.+)$/.exec(cond.trim());
  if (m) { const names = m[1].split(/, | or /).map(t => lc(t.trim())); return g => g.items.some(i => names.includes(lc(i.name))); }
  return () => null;
}
