// search-index.js: what the search looks through, built from the data indexes, and the search itself. One module for
// both sides: tools/ffbe-search.mjs writes the index once into data/search.json, so the browser loads one small file
// instead of the big indexes (units, items, banners, events, vision cards, espers); the app builds a smaller one
// itself only when that file is missing. Plain functions, no DOM: it runs in Node too (tools/check-search.mjs).
import { nm } from './i18n.js';
const rows = ix => (ix ? Object.entries(ix.rows).map(([id, a]) => { const o = { id }; ix.fields.forEach((k, i) => (o[k] = a[i])); return o; }) : []);
const ROUTE = { 'Vision Card': 'vc', Esper: 'esper', Guide: 'handbook', Unit: 'unit', Equipment: 'item', Materia: 'item', Item: 'item', Banner: 'banner', Event: 'event', Quest: 'event' };
// the one text normaliser search uses: lower case, accents taken off (é → e), any other mark or punctuation to a space.
// Letters of every script stay, so Japanese names can be searched (until 2026-12-17 only a-z and 0-9 stayed).
export const norm = s => String(s).toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}\s+_]/gu, ' ').replace(/\s+/g, ' ').trim();
const srv = s => (s === 'JP' ? 'jp japan' : 'global');
const EO = 'Exvius Offline';
// a quest's own name without its level or difficulty: "X Lvl. 3", "X - ELT", "X (Hard)" are one quest
const questBase = s => String(s || '').replace(/\s*[-–(]?\s*(lvl\.?|level)\s*\d+\)?\s*$/i, '').replace(/\s*[-–]\s*(beg|int|adv|pro|elt|elite|ex\d*|chaos|hard|normal|easy)\s*$/i, '').replace(/\s*\((beg|int|adv|pro|elt|elite|hard|normal|easy|chaos)\)\s*$/i, '').trim();

// Stored by column (smaller than rows once compressed): t = [[type, how many]...] in order (results tie-break by that
// order), then id, name, icon (the entry's id inside its icon path written as *), words (one string), cat (shown next
// to the name: an item's category, a quest's event, "Exvius Offline"), al (nicknames and the Japanese name, '|'
// between them) and ab (ability and Limit Burst names, '|' between them).
//   aliases  { unitId: [names] }     tools/unit-aliases.json (wiki + own)
//   ux       { unitId: { jp, ab } }  from data/units/<id>.json
//   quests   [{ key, title, quests: [names], bosses: [names] }]   battles of the events (data/battles, data/offline/events)
//   eoe      data/offline/events.json; eob data/offline/banners-index.json
//   synonyms { 'christmas': ['xmas'] }  words that mean the same: an entry whose name has the phrase also answers to them
export function packEntries({ ui, ii, bi, ev, vi, ei, eu, eoi, aliases = {}, ux = {}, quests = [], eoe, eob, synonyms = {}, hb }) {
  const tags = ui?.kitTags || [], shift = ui?.shiftOf || {}, copies = new Set(ui?.copies || []);
  // an event can have both an official and an Exvius Offline battle list: their bosses add up
  const bossOf = new Map();
  for (const q of quests) bossOf.set(q.key, [...(bossOf.get(q.key) || []), ...(q.bosses || [])]);
  const evKeys = new Set(Object.keys(ev?.rows || {}));
  const list = [
    ...rows(vi).map(v => ['Vision Card', v.id, v.name, v.icon, ['vision card vc', v.acquisition, v.top, srv(v.server)]]),
    ...rows(ei).map(e => ['Esper', e.id, e.name, e.thumb, ['esper', e.role, e.location]]),
    // the Handbook's guides (data/handbook.json): found by their title, tags and headings (2026-12-17)
    ...(hb?.guides || []).map(g => ['Guide', g.id, g.title, 'assets/icons/i292000100.webp', ['guide handbook', g.cat, g.level, ...(g.tags || []), ...(g.heads || [])], `Handbook · ${g.cat}`]),
    // each unit once: a Brave Shift form is on its unit's page. Kit tags ("group|value") add magic types and abilities;
    // a magic tag says "Blue Magic" (the game's wording) and also answers to "Blue Mage", the way players say it
    ...rows(ui).filter(u => !shift[u.id] && !copies.has(u.id)).map(u => {
      const kit = (u.kit || []).map(i => tags[i] || ''), x = ux[u.id] || {};
      return ['Unit', u.id, u.name, u.icon, [u.role, u.rarity, u.maxRarity, u.origin, ui.gameWords?.[u.origin], ...(u.elements || []), ...(u.tags || []),
        ...kit.filter(t => t.startsWith('cat|')).map(t => t.slice(4)),
        ...kit.filter(t => t.startsWith('magic|') || t.startsWith('trait|')).map(t => t.split('|')[1]),
        ...kit.filter(t => t.startsWith('magic|')).map(t => t.slice(6).replace(/ Magic$/, ' Mage'))], '', [...(aliases[u.id] || []), x.jp], x.ab];
    }),
    // units only the Exvius Offline fan project has (Christmas Thief Xon): #/unit/eo-<id>
    ...rows(eu).map(u => ['Unit', `eo-${u.id}`, u.name, u.icon, [u.role, u.rarity, ...(u.tags || []), 'exvius offline', 'offline only'], EO, aliases[`eo-${u.id}`]]),
    // items only Exvius Offline has (raid coins, its tickets, Christmas Thief Xon's trust rewards): #/item/eo-<key> (2026-12-11)
    ...rows(eoi).map(i => [i.kind === 'equipment' ? 'Equipment' : i.kind === 'materia' ? 'Materia' : 'Item', i.id, i.name, i.icon, ['exvius offline', 'offline only', i.kind], EO]),
    ...rows(ii).map(i => [i.kind === 'equip' ? 'Equipment' : i.kind === 'materia' ? 'Materia' : 'Item', i.id, i.name, i.icon, [i.category, i.type, srv(i.server)], i.category || i.type]),
    ...rows(bi).filter(b => b.units).map(b => ['Banner', b.id, b.name, '', [srv(b.server), b.date.slice(0, 4), 'summon banner']]),
    // Exvius Offline's own summons: #/banner/eo-<id> (2026-12-17)
    ...rows(eob).map(b => ['Banner', `eo-${b.id}`, b.name, '', ['summon banner', 'exvius offline', 'offline', b.tab, ...(String(b.groups || '').split('|'))], EO]),
    // events, with the bosses of their battles: "sephiroth" finds the events he is fought in
    ...rows(ev).map(e => ['Event', e.id, e.title, '', [e.type, srv(e.server), (e.start || '').slice(0, 4), ...(bossOf.get(e.id) || [])]]),
    // events only Exvius Offline has (no wiki page): #/event/eo-<area> (2026-12-17)
    ...(eoe?.events || []).filter(e => !e.key || !evKeys.has(e.key)).map(e => ['Event', `eo-${e.area}`, e.name, '', [e.kind, 'exvius offline', 'offline', (e.release || '').slice(0, 4), ...(bossOf.get(`eo-${e.area}`) || [])], EO]),
  ];
  // quests: each battle name once per event (levels and difficulties are one quest), when it isn't the event's own name.
  // The id is "<event id>~<n>", the page is the event's.
  for (const q of quests) {
    const seen = new Set([norm(q.title)]);
    let n = 0;
    for (const name of q.quests) {
      const base = questBase(name), k = norm(base);
      if (!k || seen.has(k)) continue;
      seen.add(k);
      list.push(['Quest', `${q.key}~${n++}`, base, '', ['quest battle', q.title, ...(q.bosses || [])], q.title]);
    }
  }
  const syn = Object.entries(synonyms).map(([k, v]) => [norm(k), v]);
  return list.map(([t, id, name, icon, words, cat, al, ab]) => {
    const n0 = ` ${norm(name)} `;
    for (const [k, v] of syn) if (n0.includes(` ${k} `)) words = [...words, ...v];
    // stored normalised, each word once and none the name already has: search scores a query word by its best match
    // among the name's words then these, so repeats never change a result (and the first of each is kept, in order)
    const seen = new Set(norm(name).split(' '));
    const w = norm(words.filter(Boolean).map(String).join(' ')).split(' ').filter(x => x && !seen.has(x) && seen.add(x));
    const nameN = norm(name), alias = [...new Set((al || []).filter(Boolean).map(norm))].filter(a => a && a !== nameN);
    return [t, id, name, icon || '', w.join(' '), cat || '', alias.join('|'), [...new Set((ab || []).map(norm))].filter(Boolean).join('|')];
  }).reduce((o, [t, id, name, icon, words, cat, al, ab]) => {
    const last = o.t[o.t.length - 1];
    if (last?.[0] === t) last[1]++; else o.t.push([t, 1]);
    o.id.push(id); o.name.push(name); o.icon.push(icon.replace(id, '*')); o.words.push(words); o.cat.push(cat); o.al.push(al); o.ab.push(ab);
    return o;
  }, { t: [], id: [], name: [], icon: [], words: [], cat: [], al: [], ab: [] });
}

// columns -> the entries search() takes. A banner shows the premium currency's icon.
export function unpackEntries(p, bannerIcon) {
  const out = [];
  let i = 0;
  for (const [type, n] of p.t) for (const end = i + n; i < end; i++) {
    const id = p.id[i], icon = p.icon[i].replace('*', id), al = p.al?.[i], ab = p.ab?.[i];
    out.push({ type, id, name: p.name[i], icon: icon || (type === 'Banner' ? bannerIcon : undefined), route: `#/${ROUTE[type]}/${id.split('~')[0]}`, words: [p.words[i]],
      category: p.cat[i] || undefined, al: al ? al.split('|') : undefined, ab: ab ? ab.split('|') : undefined });
  }
  return out;
}

/* ---------- the search: typo-tolerant ---------- */
// Optimal string alignment distance (Levenshtein + adjacent swaps).
export function osa(a, b) {
  const m = a.length, n = b.length;
  if (Math.abs(m - n) > 2) return 9;
  const d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) {
    const c = a[i - 1] === b[j - 1] ? 0 : 1;
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[m][n];
}
const allowance = w => (w.length <= 3 ? 0 : w.length <= 6 ? 1 : 2);

// Fast path (2026-12-17): every distinct word gets a number once (VOCAB), and each entry keeps its words as numbers.
// A query word is scored once against every distinct word (exact, prefix or close spelling), into one array; an
// entry's score is then a few array reads, not a few string comparisons per word. The arrays are kept for the
// words just typed, so "r", "ra", "rai", "rain" each cost one pass.
const VOCAB = new Map(), TOKENS = [];
const tokId = t => { let i = VOCAB.get(t); if (i === undefined) { VOCAB.set(t, i = TOKENS.length); TOKENS.push(t); } return i; };
const prepped = new WeakMap(), lists = new WeakMap();
function prep(e) {
  let p = prepped.get(e);
  if (!p) {
    const name = norm(e.name);
    const own = nm(e.name), al = [...(e.al || []), ...(own === e.name ? [] : [own])].map(norm).filter(Boolean);
    const words = [...name.split(' '), ...al.flatMap(a => a.split(' ')), ...(e.words || []).filter(Boolean).flatMap(w => norm(w).split(' '))].filter(Boolean);
    prepped.set(e, p = { name, al, ab: (e.ab || []).map(norm).filter(Boolean), nw: name.split(' ').length, ids: Int32Array.from(new Set(words.map(tokId))) });
  }
  return p;
}
// 3 exact, 2 prefix, 1 a close typo, 0 no match, for every distinct word; memoised per query word while VOCAB is unchanged
const SCORES = new Map();
function scoresFor(w) {
  let s = SCORES.get(w);
  if (s && s.n === TOKENS.length) return s.a;
  const a = new Uint8Array(TOKENS.length), allow = allowance(w);
  for (let i = 0; i < TOKENS.length; i++) {
    const t = TOKENS[i];
    a[i] = t === w ? 3 : w.length >= 2 && t.startsWith(w) ? 2 : allow && Math.abs(t.length - w.length) <= allow && osa(w, t) <= allow ? 1 : 0;
  }
  if (SCORES.size > 40) SCORES.delete(SCORES.keys().next().value);
  SCORES.set(w, { n: TOKENS.length, a });
  return a;
}

// how a whole phrase sits in a name or a nickname: 10 the same, 6 at the start of a word (so "rain" is as good in
// "Awakened Rain" as in "Rain -Neo Vision-"), 1 inside a word ("Drain"), 0 not there. Japanese has no spaces: there
// any place counts as a word start.
const CJK = /[\u3040-\u30ff\u3400-\u9fff\uff00-\uffef]/;
// qs = ' ' + q and cjk are worked out once per search
const phrase = (s, q, qs, cjk) => !s.includes(q) ? 0 : s === q ? 10 : s.startsWith(q) || cjk || s.includes(qs) ? 6 : 1;
// on a tie: units first, then vision cards, espers, gear, items, events, quests, banners (2026-12-17)
const KIND_RANK = { Unit: 0, 'Vision Card': 1, Esper: 2, Guide: 3, Equipment: 4, Materia: 5, Item: 6, Event: 7, Quest: 8, Banner: 9 };
const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const CLEAR = 8; // with this many results that need no typo allowance, the close spellings are left out ("rain" brings no Kain)

// entries: [{type, id, name, route, words: [extra searchable words], al: [nicknames, Japanese name], ab: [ability names]}]
// Returns [{entry, score, readAs}] best first. readAs says how a typo was read.
export function search(entries, query) {
  const q = norm(query);
  if (!q) return [];
  // the prepared entries, once per list (this also numbers every word before the scores are made)
  let P = lists.get(entries);
  if (!P) lists.set(entries, P = entries.map(prep));
  const sc = q.split(' ').map(scoresFor), qsp = ' ' + q, cjk = CJK.test(q), abOk = q.length >= 4, two = q.includes(' ');
  const out = [];
  let exact = 0;
  for (let i = 0; i < P.length; i++) {
    const p = P[i], e = entries[i];
    // the name and the nicknames as a whole phrase, the best of them (a nickname a hair below the name)
    let lead = phrase(p.name, q, qsp, cjk);
    for (let j = 0; j < p.al.length; j++) { const s = phrase(p.al[j], q, qsp, cjk); if (s > 1 && s - 1 > lead) lead = s - 1; }
    let score = lead, readAs = null, all = true, fuzzy = false;
    for (let k = 0; k < sc.length; k++) {
      const a = sc[k];
      let best = 0, tok = -1;
      const ids = p.ids;
      for (let j = 0; j < ids.length; j++) { const s = a[ids[j]]; if (s > best) { best = s; tok = ids[j]; if (s === 3) break; } }
      if (!best) { all = false; break; } // every word must match somewhere
      if (best === 1) { fuzzy = true; readAs ??= TOKENS[tok]; }
      score += best;
    }
    // an ability counts only as its whole name, or the start of it for two words or more ("shining nova"), never
    // for one common word in it ("fire")
    if (!all && abOk && p.ab.length && p.ab.some(a => a === q || (two && a.startsWith(q)))) { all = true; score = 5; fuzzy = false; readAs = null; }
    if (all && score) { out.push({ entry: e, score, readAs, fuzzy, nw: p.nw, nm: p.name }); if (!fuzzy) exact++; }
  }
  const keep = exact >= CLEAR ? out.filter(r => !r.fuzzy) : out;
  return keep.sort((a, b) => b.score - a.score || (KIND_RANK[a.entry.type] ?? 9) - (KIND_RANK[b.entry.type] ?? 9) || a.nw - b.nw || byName(a.nm, b.nm));
}
