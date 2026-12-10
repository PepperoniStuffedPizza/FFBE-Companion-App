// ffbe-jptext.mjs: English names for the Japanese text left on unit pages (Japan-only units: skills, limit bursts,
// leader skills, enhancements, trust rewards, awakening materials), taken from Exvius Offline, which brought those
// units into its Global client with English text.
//
//   node tools/ffbe-jptext.mjs          rewrites site/games/ffbe/data/units/*.json and team/*.json in place
//
// Run after ffbe-units.mjs build and after ffbe-team.mjs build (both write these files): items → units → … → team →
// jptext → kit → save → search. Idempotent: text that is already English is left alone; a unit's own Japanese name
// (nameJp) is kept on purpose.
//
// Inputs (fetched once with tools/remote-zip.py from Exvius Offline's data packs, newest pack wins; see README):
//   tools/cache/offline/text/F_TEXT_*.ndjson   English text tables, keyed by the Offline client's ids
//   tools/cache/offline/text/F_ABILITY_MST, F_MAGIC_MST, F_LEADER_SKILL_MST.ndjson, packs/F_UNIT_MST-r39.ndjson
//   tools/cache/datamine/jp/*.json              the Japanese datamine our unit pages were built from
// How a Japanese name finds its English one:
//   1. the same id in the English tables (shared abilities, materia, items keep their ids);
//   2. the compendium id: the Offline client gave imported Japan-only abilities and magic new ids but kept the
//      game's compendium id (field Z0EN6jSh), so both sides meet there;
//   3. unit forms with the same compendium number: their limit burst, leader skill and trust rewards;
//   4. Exvius Offline's own translations of battle labels.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const OFF = path.join(ROOT, 'tools', 'cache', 'offline');
const DM = path.join(ROOT, 'tools', 'cache', 'datamine', 'jp');
const DATA = path.join(ROOT, 'site', 'games', 'ffbe', 'data');
const JP = /[぀-ヿ㐀-鿿＀-￯]/;
const nd = f => fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
const text = t => Object.fromEntries(nd(path.join(OFF, 'text', `${t}.ndjson`)).map(r => [r.key, r.v[0]]));
const dm = f => JSON.parse(fs.readFileSync(path.join(DM, `${f}.json`), 'utf8'));
const en = s => (s && !JP.test(s) ? s.trim() : null);

const T = { ab: text('F_TEXT_ABILITY_NAME'), mg: text('F_TEXT_MAGIC_NAME'), lb: text('F_TEXT_LIMIT_BURST_NAME'), eq: text('F_TEXT_ITEM_EQUIP_NAME'),
  ma: text('F_TEXT_MATERIA_NAME'), it: text('F_TEXT_ITEM_NAME'), imp: text('F_TEXT_IMPORTANT_ITEM_NAME'), vc: text('F_TEXT_VISION_CARD_NAME') };
const abName = id => en(T.ab[`MST_ABILITY_NAME_${id}`]), mgName = id => en(T.mg[`MST_MAGIC_NAME_${id}`]);

// candidate English names per Japanese name, with how often each was seen (the most seen wins)
const cand = new Map();
const pair = (jp, eng) => { if (!jp || !eng || !JP.test(jp)) return; const c = cand.get(jp) || new Map(); c.set(eng, (c.get(eng) || 0) + 1); cand.set(jp, c); };

// 1. same ids
const abil = { ...dm('skills_ability'), ...dm('skills_passive') }, magic = dm('skills_magic');
for (const [id, s] of Object.entries(abil)) pair(s.name, abName(id));
for (const [id, s] of Object.entries(magic)) pair(s.name, mgName(id));
for (const [id, s] of Object.entries(dm('limitbursts'))) pair(s.name, en(T.lb[`MST_LIMITBURST_NAME_${id}`]));
for (const [id, s] of Object.entries(dm('equipment'))) pair(s.name, en(T.eq[`MST_EQUIP_ITEM_NAME_${id}`]));
for (const [id, s] of Object.entries(dm('materia'))) pair(s.name, en(T.ma[`MST_MATERIA_NAME_${id}`]));
for (const [id, s] of Object.entries(dm('items'))) pair(s.name, en(T.it[`MST_ITEM_NAME_${id}`]) || en(T.imp[`MST_IMPORTANT_ITEM_NAME_${id}`]));
for (const [id, s] of Object.entries(dm('vision_cards'))) pair(s.name, en(T.vc[`MST_VISION_CARD_NAME_${id}`]));

// 2. compendium ids: per compendium, the Japanese records and the Offline records, paired by name when one side has
// a single name, else in id order when both sides have as many
const byComp = (rows, idOf, compOf, nameOf) => { const m = new Map(); for (const r of rows) { const c = compOf(r); if (c && c !== '0') { if (!m.has(c)) m.set(c, []); m.get(c).push([idOf(r), nameOf(r)]); } } return m; };
function pairComp(jpRows, offRows) {
  for (const [c, js] of jpRows) {
    const os = (offRows.get(c) || []).filter(([, n]) => n);
    if (!os.length) continue;
    const jn = [...new Set(js.map(([, n]) => n))], on = [...new Set(os.map(([, n]) => n))];
    if (jn.length === 1) { for (const [, n] of os) pair(jn[0], n); continue; }
    if (js.length === os.length) { const a = [...js].sort((x, y) => x[0] - y[0]), b = [...os].sort((x, y) => x[0] - y[0]); a.forEach(([, n], i) => pair(n, b[i][1])); continue; }
    if (on.length === 1) for (const n of jn) pair(n, on[0]);
  }
}
const offAb = nd(path.join(OFF, 'text', 'F_ABILITY_MST.ndjson')), offMg = nd(path.join(OFF, 'text', 'F_MAGIC_MST.ndjson'));
pairComp(byComp(Object.entries(abil), ([id]) => +id, ([, s]) => String(s.compendium_id || ''), ([, s]) => s.name),
  byComp(offAb, r => +r.Ga5V42LZ, r => r.Z0EN6jSh, r => abName(r.Ga5V42LZ) || en(r.G4L0YIB2)));
pairComp(byComp(Object.entries(magic), ([id]) => +id, ([, s]) => String(s.compendium_id || ''), ([, s]) => s.name),
  byComp(offMg, r => +r.QV1HE7Wq, r => r.Z0EN6jSh, r => mgName(r.QV1HE7Wq) || en(r.G4L0YIB2)));

// 3. unit forms with the same compendium number: limit burst, leader skill, trust rewards
const leaderAbility = Object.fromEntries(nd(path.join(OFF, 'text', 'F_LEADER_SKILL_MST.ndjson')).map(r => [r.Uv6Rj1b0, r.Ga5V42LZ]));
const offUnits = byComp(nd(path.join(OFF, 'packs', 'F_UNIT_MST-r39.ndjson')), r => +r['3HriTp6B'], r => r.Z0EN6jSh, r => r);
const lbs = dm('limitbursts'), leaders = dm('leader_skills'), eqs = dm('equipment'), mats = dm('materia');
const trustName = t => { const [type, id] = t || []; return type === 'EQUIP' ? eqs[id]?.name : type === 'MATERIA' ? mats[id]?.name : null; };
const offTrust = v => { const id = String(v || '').split(':')[1]; return id ? en(T.eq[`MST_EQUIP_ITEM_NAME_${id}`]) || en(T.ma[`MST_MATERIA_NAME_${id}`]) : null; };
const jpForms = new Map(); // compendium -> [{ lb, leader }]
const units = dm('units');
for (const u of Object.values(units)) for (const [id, e] of Object.entries(u.entries || {})) {
  const c = String(e.compendium_id || ''); if (!c) continue;
  if (!jpForms.has(c)) jpForms.set(c, { lb: [], leader: [], tmr: [], stmr: [] });
  const j = jpForms.get(c);
  j.lb.push([+e.limitburst_id, lbs[e.limitburst_id]?.name]); j.leader.push([+e.leader_skill_id, leaders[e.leader_skill_id]?.name]);
  j.tmr.push([+id, trustName(u.TMR)]); j.stmr.push([+id, trustName(u.sTMR)]);
}
for (const [c, j] of jpForms) {
  const os = (offUnits.get(c) || []).map(([id, r]) => [id, r]);
  if (!os.length) continue;
  const each = (jpList, offName) => {
    const offList = os.map(([id, r]) => [id, offName(r)]).filter(([, n]) => n);
    pairComp(new Map([[c, jpList.filter(([, n]) => n)]]), new Map([[c, offList]]));
  };
  each(j.lb, r => en(T.lb[`MST_LIMITBURST_NAME_${r.PR2HIc71}`]));
  each(j.leader, r => abName(leaderAbility[r.Uv6Rj1b0]));
  each(j.tmr, r => offTrust(r['9mu4boy7']));
  each(j.stmr, r => offTrust(r.C74EmZ1I));
}

// 5. unit fragments (awakening materials): "カリナの欠片" is "Careena Fragment" in the Offline item table, found through
// the unit's own Japanese and English names
const unitEn = new Map();
for (const f of fs.readdirSync(path.join(DATA, 'units'))) { const u = JSON.parse(fs.readFileSync(path.join(DATA, 'units', f), 'utf8')); if (u.nameJp && u.name && !JP.test(u.name)) unitEn.set(u.nameJp, u.name); }
const offItemNames = new Set(Object.values(T.it).filter(Boolean));
for (const s of Object.values(dm('items'))) {
  const m = String(s.name || '').match(/^(.+)の欠片$/), e = m && unitEn.get(m[1].trim());
  if (e && offItemNames.has(`${e} Fragment`)) pair(s.name, `${e} Fragment`);
}

// 4. Exvius Offline's own translations of Japanese battle labels
const bst = JSON.parse(fs.readFileSync(path.join(OFF, '34d997151f8c', 'source__server__content__battle_skill_translations.json'), 'utf8'));
for (const [jp, eng] of Object.entries(bst.names || {})) pair(jp, en(eng));

const dict = new Map([...cand].map(([jp, c]) => [jp, [...c].sort((a, b) => b[1] - a[1])[0][0]]));
// kept for later steps: ffbe-kit.mjs knows a spell's school by its name, and the names are English after this step
fs.writeFileSync(path.join(OFF, 'jp-en-names.json'), JSON.stringify(Object.fromEntries(dict)));
// longest first, so "風巫女の祝詞" is replaced before a shorter name inside it
const keys = [...dict.keys()].sort((a, b) => b.length - a.length);
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const re = new RegExp(keys.map(esc).join('|'), 'g');
// a name inside other text is replaced only where it stands on its own ("Unlock 風巫女の祝詞 on turn 1"), never as
// part of a longer Japanese word (that made half-translations like "魔闇のFighting")
const JPC = /[\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]/; // kana, kanji, full-width forms and Japanese punctuation (【】「」…)
// A field that is all Japanese (a name) is only replaced whole: replacing part of it mixed the languages ("Ray of Hope
// たまねぎ剣士の欠片"). English sentences with Japanese names in them get each name replaced where it stands on its
// own: not next to other Japanese, and not followed by a Japanese bracket ("プロテス(ラスウェル用)" is one name).
const alone = (str, at, m) => !JPC.test(str[at - 1] || '') && !JPC.test(str[at + m.length] || '') && !/^\s?[(（][^)）]*[\u3040-\u9fff]/.test(str.slice(at + m.length));
// Names no source has in English (the newest Japan-only units, which Exvius Offline never imported): our own
// translations, tools/jp-en-unofficial.json, used only where the sources above have nothing. They are shown with the
// Japanese in brackets, "Wild Dance (乱舞)", so a reader can check a translation; grammar pieces ("の欠片" → Fragment),
// single element characters and bracket pieces are left without one.
const unofficial = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'jp-en-unofficial.json'), 'utf8'));
const plain = jp => jp.length <= 2 || /^[のへ]/.test(jp) || /[【】]$|^[】]/.test(jp) || /^[！!]$/.test(jp);
let usedOwn = false, usedOff = false; // which kind of English a file took (its page's sources then say so)
const off = jp => { const e = dict.get(jp); if (e != null) usedOff = true; return e; };
const extra = jp => (dict.has(jp) ? null : unofficial[jp] ? ((usedOwn = true), plain(jp) ? unofficial[jp] : `${unofficial[jp]} (${jp})`) : null);
const lookup = jp => off(jp) ?? extra(jp);
// Japanese already in brackets after an English name is the original kept on purpose: never translated again
const bracketed = (str, at, m) => str[at - 1] === '(' && str[at + m.length] === ')';
const names = str => str.replace(re, (m, at) => (alone(str, at, m) && !bracketed(str, at, m) ? off(m) : m));
// a Japanese name inside other text: Japanese characters and 【…】 groups, joined by -, +, digits or roman numerals
const RUN = /(?:[\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]|【[^】]*】)+(?:[\-+0-9IVX]*(?:[\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]|【[^】]*】)+)*\+?(?:\([^)]*[\u3040-\u9fff][^)]*\))?/g;
// a translation placed against Latin text gets a space ("LBブースト(攻)II" → "LB Boost (ATK) (ブースト(攻)) II")
const spaced = (str, at, m, e) => (/[A-Za-z0-9)\]]/.test(str[at - 1] || '') ? ' ' : '') + e + (/[A-Za-z0-9([]/.test(str[at + m.length] || '') ? ' ' : '');
const runs = str => str.replace(RUN, (m, at) => { if (bracketed(str, at, m)) return m; const e = extra(m); return e ? spaced(str, at, m, e) : m; });
// a family member's English: its own name, else its base plus the ending ("+1", "II"), else the start and the ending
// translated apart ("究極召喚・" + "アレキサンダー" → "Ultimate Summon - Alexander")
const variant = (start, end) => {
  const name = (start + end).trim();
  const whole = lookup(name);
  if (whole) return whole;
  const m = name.match(/^(.*?)(\+\d*|[IVX]+)$/);
  if (m) { const b = off(m[1]); if (b) return b + m[2]; if (unofficial[m[1]]) { usedOwn = true; return `${unofficial[m[1]]}${m[2]} (${name})`; } }
  const a = off(start.trim()) ?? unofficial[start.trim()], z = off(end.trim()) ?? unofficial[end.trim()];
  if (a && z) { usedOwn = true; return `${a} ${z} (${name})`; }
  return null;
};
// The effect text writes a family of skills as a shared start and their endings: "of 明鏡・ skills [火華 / 雪華 (ids)]".
// An ending alone can match an unrelated skill, so each name is rebuilt in full and the list is only translated when
// every name in it has an English one ("of skills [Petals of Flame (ids) / ...]"); otherwise it stays as it is.
const family = str => str.replace(/of (\S*[\u3040-\u9fff\uff00-\uffef]\S*) skills \[([^\]]*)\]/g, (all, start, list) => {
  const items = list.split(' / ').map(x => x.match(/^\s*(.*?)\s*(\([\d, ]+\))?\s*$/));
  const full = items.map(([, end, ids]) => [variant(start, end), ids || '']);
  return full.every(([e]) => e) ? `of skills [${full.map(([e, ids]) => (ids ? `${e} ${ids}` : e)).join(' / ')}]` : all; // left whole
});
const translate = str => {
  if (!JP.test(str)) return str;
  const whole = lookup(str);
  if (whole) return whole;
  if (!/[A-Za-z]/.test(str)) return str; // a name nobody has: left as it is, never in pieces
  // English text: family lists first (kept whole when not all known), then source names, then our own
  const kept = [];
  // the Japanese originals kept in brackets after our own translations (" (乱舞)", " (究極の力 レインの欠片)") stay as they are
  const masked = family(str).replace(/of \S*[\u3040-\u9fff\uff00-\uffef]\S* skills \[[^\]]*\]| \((?=[^()]*[\u3040-\u9fff])[^()]*\)/g, m => `\u0000${kept.push(m) - 1}\u0000`);
  return runs(names(masked)).replace(/\u0000(\d+)\u0000/g, (m, i) => kept[+i]);
};

const today = new Date().toISOString().slice(0, 10);
const CREDIT = { label: 'Exvius Offline: English names for this unit\'s Japanese skill, limit burst, leader skill and item text', url: 'https://github.com/Elvlin/exvius-offline', read: today };
const OWN = { label: 'Names shown with the Japanese in brackets are this companion\'s own translations (no English source has them)', url: 'https://github.com/BigBoss00Snake/FFBE-Companion-App/blob/main/tools/jp-en-unofficial.json', read: today };
let files = 0, changed = 0, before = 0, after = 0;
const left = new Map();
const walk = (v, key) => {
  if (typeof v === 'string') {
    if (key === 'nameJp' || !JP.test(v)) return v;
    before++;
    const t = translate(v);
    if (JP.test(t.replace(/ \((?=[^()]*[\u3040-\u9fff])[^()]*\)/g, ''))) { after++; for (const m of t.match(/[぀-ヿ㐀-鿿＀-￯][^\s,.;:()[\]]*/g) || []) left.set(m, (left.get(m) || 0) + 1); }
    return t;
  }
  if (Array.isArray(v)) return v.map(x => walk(x, key));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, k)]));
  return v;
};
for (const dir of ['units', 'team']) {
  for (const f of fs.readdirSync(path.join(DATA, dir))) {
    const p = path.join(DATA, dir, f), raw = fs.readFileSync(p, 'utf8');
    if (!JP.test(raw)) continue;
    usedOwn = usedOff = false;
    const obj = walk(JSON.parse(raw), '');
    // the unit page's sources say where the English came from
    if (dir === 'units' && Array.isArray(obj.sources)) {
      const add = c => { if (!obj.sources.some(x => x.label === c.label)) obj.sources.push(c); };
      if (usedOff) add(CREDIT);
      if (usedOwn) add(OWN);
    }
    const out = JSON.stringify(obj);
    files++;
    if (out !== raw) { fs.writeFileSync(p, out); changed++; }
  }
}
console.log(`dictionary: ${dict.size} Japanese names with an English one`);
console.log(`files with Japanese text: ${files}, rewritten: ${changed}; Japanese strings: ${before} → ${after} still Japanese`);
console.log('most common Japanese left:', [...left].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, n]) => `${k} ×${n}`).join(' · '));
