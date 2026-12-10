// ffbe-units.mjs: builds every playable unit (Global + Japan) and the summon banner history. Playable means
// summonable, or in the unit compendium: story, event and reward units (Rain, Lasswell, Argath, Kimahri...) too.
//
//   node tools/ffbe-units.mjs wiki    Unit List, the Summon page, and the "/JP" unit pages (for English names + ids)
//   node tools/ffbe-units.mjs art     unit icons, battle sprites and the archived banner images
//   node tools/ffbe-units.mjs build   data/units.json + data/units/<id>.json + data/summons-index.json + data/summons/<key>.json
//
// Run `node tools/ffbe-items.mjs fetch events build` first: this reuses its caches and the item index.
import fs from 'node:fs/promises';
import path from 'node:path';
import { clean, parseSchedule } from './ffbe-items.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const CACHE = path.join(ROOT, 'tools', 'cache');
const GAME = path.join(ROOT, 'site', 'games', 'ffbe');
const DATA = path.join(GAME, 'data');
const UA = 'ffbe-companion-data-build/1.0 (fan reference site; low request rate)';
const WIKI = 'https://exvius.fandom.com/api.php';
const CJK = /[぀-ヿ㐀-鿿＀-￯]/;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const exists = p => fs.access(p).then(() => true, () => false);
const readJson = async p => JSON.parse(await fs.readFile(p, 'utf8'));
const writeJson = (p, o) => fs.writeFile(p, JSON.stringify(o));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
// a unit a player can own: summonable, or given by the story, an event or a reward (it has a compendium number)
export const playable = u => !!u && (u.is_summonable || Object.values(u.entries || {}).some(e => e?.compendium_id));

async function get(url, { json = true, tries = 4 } = {}) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return json ? await r.json() : Buffer.from(await r.arrayBuffer());
    } catch (e) {
      if (i >= tries) throw new Error(`${url}: ${e.message}`);
      await sleep(1500 * i);
    }
  }
}
async function pages(titles) {
  const out = {};
  for (let i = 0; i < titles.length; i += 50) {
    const q = new URLSearchParams({ action: 'query', prop: 'revisions', rvprop: 'content', rvslots: 'main', redirects: '1', format: 'json', titles: titles.slice(i, i + 50).join('|') });
    const j = await get(`${WIKI}?${q}`);
    const back = {};
    for (const n of [...(j.query?.normalized || []), ...(j.query?.redirects || [])]) back[n.to] = n.from;
    for (const p of Object.values(j.query?.pages || {})) if (p.revisions) { out[p.title] = p.revisions[0].slots.main['*']; if (back[p.title]) out[back[p.title]] = out[p.title]; }
    await sleep(350);
  }
  return out;
}
const imgExt = buf => (buf.slice(0, 4).toString('hex') === '89504e47' ? 'png' : buf.slice(8, 12).toString() === 'WEBP' ? 'webp' : buf.slice(0, 3).toString('hex') === 'ffd8ff' ? 'jpg' : buf.slice(0, 3).toString() === 'GIF' ? 'gif' : null);

/* ---------- wiki unit pages: Brave Shift tabs, leader skills, ability text ---------- */
// The datamine has no English for some newer effect codes (leader skills, "-Fury-" passives): the build used to
// drop them, leaving a leader skill or passive with no text. The unit's wiki page words them, so they come from there.
const wikiText = s => String(s || '')
  .replace(/<br\s*\/?>/gi, '\n').replace(/'''?/g, '')
  .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
  .replace(/\{\{(?:Lv|Awk|CSSTooltip|Tooltip)[^{}]*\}\}/gi, '')
  .replace(/\{\{[^{}|]*\|([^{}|]*)[^{}]*\}\}/g, '$1').replace(/\{\{[^{}]*\}\}/g, '')
  .replace(/<[^>]+>/g, '').split('\n').map(x => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
export function wikiUnitPage(wt) {
  const out = { tabs: [], leader: new Map(), abilities: new Map() };
  // infobox ids, with the tab label just above each one ("Normal=", "Brave Shift=")
  // every infobox id (a one-form page has no tab label at all), labelled by the tab line above it when there is one
  for (const m of wt.matchAll(/\{\{Unit Infobox(?:\/JP)?\b[^}]*?\|id\s*=\s*(\d+)/g)) {
    const before = wt.slice(Math.max(0, m.index - 60), m.index);
    const label = (before.match(/(?:^|\n)([^\n=|{}]{2,30})=\s*\n?$/) || [])[1] || '';
    out.tabs.push({ label: label.trim(), id: m[1] });
  }
  // leader skill rows: [[File:..|Name]] || align="left" | [[Name]] \n | align="left" | effect
  const row = /\[\[File:[^|\]]*\|([^\]]+)\]\]\s*\|\|\s*align="left"\s*\|[^\n]*\n\|\s*(?:colspan="\d"\s*)?align="left"\s*\|\s*([^\n]+)/g;
  for (const sec of wt.split(/\n(?==+\s*[^=\n]+=+)/)) {
    const head = (sec.match(/^=+\s*([^=\n]+?)\s*=+/) || [])[1] || '';
    for (const m of sec.matchAll(row)) {
      const name = m[1].trim(), text = wikiText(m[2].split(/\s\|\|\s/)[0]);
      if (!text.length) continue;
      (/leader skill/i.test(head) ? out.leader : out.abilities).set(name, text);
    }
  }
  return out;
}
async function cmdPages() {
  // the Global unit pages (Japan-only units already come from the "/JP" pages in units.json)
  const idx = await readJson(path.join(DATA, 'units.json'));
  const at = k => idx.fields.indexOf(k);
  const out = path.join(CACHE, 'wiki', 'unit-pages.json');
  const have = await readJson(out).catch(() => ({}));
  const titles = [...new Set(Object.values(idx.rows).filter(r => r[at('server')] === 'GL').map(r => r[at('name')]))].filter(t => !(t in have));
  log(`unit pages: ${titles.length} to fetch (${Object.keys(have).length} cached)`);
  Object.assign(have, await pages(titles));
  await writeJson(out, have);
  log(`unit pages: ${Object.keys(have).length} cached`);
}

/* ---------- schedule rows for units (both servers) ---------- */
function unitRows(wt) {
  const L = wt.split('\n');
  const rows = [];
  let server = null;
  const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  for (let i = 0; i < L.length; i++) {
    const l = L[i];
    if (/^==\s*Japanese Update History/.test(l)) server = 'JP';
    else if (/^==\s*Global Update History/.test(l)) server = 'GL';
    else if (/^==\s*References/.test(l)) server = null;
    if (!server || !/^\|\s*Unit\s*$/.test(l)) continue;
    const dm = (L[i - 1] || '').match(/(\d{1,2})-([A-Za-z]+)-(\d{4})/);
    if (!dm) continue;
    const m = MON[dm[2].slice(0, 3).toLowerCase()];
    const date = `${dm[3]}-${String(m).padStart(2, '0')}-${String(dm[1]).padStart(2, '0')}`;
    // "[[Dark Fina]] 5~6★" or "[[Eithne]] NV": the rarity tells same-named units apart
    const titles = [...(L[i + 1] || '').matchAll(/\[\[([^\]|#]+)(?:\|([^\]]*))?\]\]\s*([\d~★]+|NV\+?|\{\{Rarity\|[^}]+\}\})?/g)]
      .map(x => ({ title: x[1].trim(), label: (x[2] || x[1]).trim(), base: /NV/.test(x[3] || '') ? 7 : +((x[3] || '').match(/\d/) || [0])[0] || null }));
    if (titles.length) rows.push({ server, date, titles });
  }
  return rows;
}

/* ============================== wiki ============================== */
async function cmdWiki() {
  // the Japan unit list: English + Japanese names with each unit's icon id
  const jpOut = path.join(CACHE, 'wiki', 'unit-list-jp.json');
  if (!(await exists(jpOut))) { await writeJson(jpOut, await pages(['Unit List/JP'])); log('saved Unit List/JP'); }
  const out = path.join(CACHE, 'wiki', 'units.json');
  if (await exists(out)) { log('cached unit wiki pages'); return; }
  const sched = (await readJson(path.join(CACHE, 'wiki', 'update-schedule.json')))['Update Schedule'];
  const jpTitles = [...new Set(unitRows(sched).filter(r => r.server === 'JP').flatMap(r => r.titles.map(t => t.title)).filter(t => /\/JP$/.test(t)))];
  log('Unit List + Summon page + JP unit pages', jpTitles.length);
  const base = await pages(['Unit List', 'Summon']);
  const jp = await pages(jpTitles);
  await writeJson(out, { unitList: base['Unit List'] || '', summon: base['Summon'] || '', jp });
  log('saved', Object.keys(jp).length, 'JP unit pages');
}

/* ---------- Unit List rows: number, icon id, name, roles, chain, base, max, acquisition, limited, CG, series ---------- */
function parseUnitList(wt) {
  const out = {};
  for (const line of wt.split('\n')) {
    if (!/^\|\s*\d+\s*\|\|/.test(line)) continue;
    const c = line.replace(/^\|/, '').split('||').map(s => s.trim());
    const id = (c[1].match(/unit_icon_(\d+)/i) || [])[1];
    const name = clean(c[2]);
    if (!name) continue;
    (out[name] ??= []).push({
      name, number: +c[0], iconId: id || null,
      roles: [...c[3].matchAll(/Icon-([^|\]]+?)\.png/gi)].map(m => m[1]),
      chain: c[4] ? c[4].split(/<br\s*\/?>/i).map(clean).filter(Boolean) : [],
      acquisition: clean(c[7] || ''), limited: /yes/i.test(c[8] || ''), series: clean(c[10] || ''),
    });
  }
  return out;
}
// Summon page: the few banners archived with art + end date
function parseSummonPage(wt) {
  return [...wt.matchAll(/\[\[File:(Gacha-[^|\]]+)\|[^\]]*\]\][\s\S]*?\*'''Units:'''\s*(.+)\n\*'''Release Date:'''\s*([\d-]+)\n\*'''Available Until:'''\s*([\d-]+)/g)]
    .map(m => ({ file: m[1].trim(), units: [...m[2].matchAll(/\[\[([^\]|]+)/g)].map(x => x[1].trim()), from: normDate(m[3]), until: normDate(m[4]) }));
}
const normDate = s => { const [y, m, d] = s.split('-').map(Number); return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`; };

/* ============================== shared model ============================== */
async function model() {
  const dm = (s, f) => readJson(path.join(CACHE, 'datamine', s, `${f}.json`)).catch(() => ({}));
  const D = {};
  for (const s of ['gl', 'jp']) {
    D[s] = {};
    for (const f of ['units', 'skills_ability', 'skills_magic', 'skills_passive', 'limitbursts', 'leader_skills', 'equipment', 'currency_exchange', 'enhancements', 'unit_latent_skills']) D[s][f] = await dm(s, f);
  }
  const W = await readJson(path.join(CACHE, 'wiki', 'units.json'));
  const sched = (await readJson(path.join(CACHE, 'wiki', 'update-schedule.json')))['Update Schedule'];
  const byName = parseUnitList(W.unitList);
  // icon ids point at a rarity entry; map entry id -> unit id
  const unitOfEntry = {};
  for (const s of ['gl', 'jp']) for (const [uid, u] of Object.entries(D[s].units)) { unitOfEntry[uid] = uid; for (const eid of Object.keys(u.entries || {})) unitOfEntry[eid] = uid; }
  // several units can share a name (Dark Fina 5★ and Dark Fina NV): keep every candidate
  const idsByName = new Map();
  const addId = (n, id) => { const uid = unitOfEntry[id] || id; if (!idsByName.has(n)) idsByName.set(n, []); if (!idsByName.get(n).includes(uid)) idsByName.get(n).push(uid); };
  const list = {}; // unit id -> its own Unit List row
  for (const [name, rs] of Object.entries(byName)) for (const r of rs) if (r.iconId) { addId(name, r.iconId); list[unitOfEntry[r.iconId] || r.iconId] = r; }
  const jpName = {};
  for (const [title, wt] of Object.entries(W.jp)) {
    const id = (wt.match(/\|\s*id\s*=\s*(\d+)/) || [])[1];
    if (id) { const n = title.replace(/\/JP$/, ''); jpName[unitOfEntry[id] || id] = n; addId(n, id); }
  }
  for (const [uid, u] of Object.entries(D.gl.units)) if (!CJK.test(u.name)) addId(u.name, uid);
  // English names for Japan-only units: the wiki's Unit List/JP ("[[X/JP|English]]<br>[[X/JP|日本語]]")
  const jpListWt = Object.values(await readJson(path.join(CACHE, 'wiki', 'unit-list-jp.json')).catch(() => ({})))[0] || '';
  for (const line of jpListWt.split('\n')) {
    if (!/^\|\s*\d+\s*\|\|/.test(line)) continue;
    const c = line.replace(/^\|/, '').split('||');
    const icon = (c[1]?.match(/unit[ _]icon[ _](\d+)/i) || [])[1];
    const en = clean((c[2] || '').split(/<br\s*\/?>/i)[0]);
    if (icon && en && !CJK.test(en)) { const uid = unitOfEntry[icon] || icon; if (!jpName[uid]) jpName[uid] = en; addId(en, uid); }
  }
  // ...and Exvius Offline's repaired English labels (MST_UNIT_NAME_<form id>), when that cache exists
  for (const dir of await fs.readdir(path.join(CACHE, 'offline')).catch(() => [])) {
    const rep = await readJson(path.join(CACHE, 'offline', dir, 'source__server__content__unit_name_repair.json')).catch(() => null);
    for (const [k, v] of Object.entries(rep?.labels || {})) {
      const uid = unitOfEntry[k.replace('MST_UNIT_NAME_', '')];
      if (uid && v && !CJK.test(v) && !jpName[uid]) jpName[uid] = v;
    }
  }
  const idOf = { get: n => idsByName.get(n)?.[0] };
  return { D, W, sched, list, idOf, idsByName, jpName, unitOfEntry };
}

/* ============================== art ============================== */
async function cmdArt() {
  const { D, W, idOf, jpName, list } = await model();
  const want = []; // [kind, key, [file titles]]
  const units = new Map();
  for (const s of ['gl', 'jp']) for (const [uid, u] of Object.entries(D[s].units)) if (playable(u) && !units.has(uid)) units.set(uid, u);
  for (const [uid, u] of units) {
    const en = u.name && !CJK.test(u.name) ? u.name : jpName[uid];
    const entries = Object.keys(u.entries || {});
    const iconIds = [list[uid]?.iconId, ...entries.slice().reverse()].filter(Boolean);
    want.push(['icon', uid, iconIds.map(i => `File:Unit icon ${i}.png`)]);
    if (en) {
      const sevens = Object.values(u.entries || {}).filter(e => e.rarity === 7).length;
      const top = u.rarity_min === 7 || sevens > 1 ? 'NV' : String(u.rarity_max);
      want.push(['sprite', uid, [`File:Unit-${en}-${top}.png`, `File:Unit-${en}-${u.rarity_max}.png`, `File:Unit-${en}-NV.png`, `File:Unit-${en}-${u.rarity_min}.png`]]);
    }
  }
  for (const b of parseSummonPage(W.summon)) want.push(['gacha', b.file.replace(/\.[a-z]+$/i, '').replace(/[^\w-]+/g, '_'), [`File:${b.file}`]]);
  void idOf;
  const titles = [...new Set(want.flatMap(w => w[2]))].filter(t => !/[[\]{}|#<>]/.test(t.slice(5)));
  const url = {};
  for (let i = 0; i < titles.length; i += 50) {
    const q = new URLSearchParams({ action: 'query', prop: 'imageinfo', iiprop: 'url', format: 'json', titles: titles.slice(i, i + 50).join('|') });
    const j = await get(`${WIKI}?${q}`);
    const back = {};
    for (const n of j.query?.normalized || []) back[n.to] = n.from;
    for (const p of Object.values(j.query?.pages || {})) if (p.imageinfo) { url[p.title] = p.imageinfo[0].url; if (back[p.title]) url[back[p.title]] = p.imageinfo[0].url; }
    if ((i / 50) % 20 === 0) log('art urls', `${Math.min(i + 50, titles.length)}/${titles.length}`);
    await sleep(300);
  }
  const dir = path.join(GAME, 'assets', 'units');
  await fs.mkdir(dir, { recursive: true });
  const map = await readJson(path.join(CACHE, 'unit-art.json')).catch(() => ({}));
  const jobs = want.map(([kind, key, c]) => [kind, key, c.map(t => url[t]).find(Boolean)]).filter(([kind, key, u]) => u && !map[`${kind}:${key}`]);
  log('art to download', jobs.length);
  let done = 0, failed = 0;
  const worker = async () => {
    while (jobs.length) {
      const [kind, key, u] = jobs.shift();
      try {
        const buf = await get(u, { json: false });
        const ext = imgExt(buf);
        if (!ext) throw new Error('not an image');
        const name = `${kind}-${key}.${ext}`;
        await fs.writeFile(path.join(dir, name), buf);
        map[`${kind}:${key}`] = name;
        done++;
      } catch { failed++; }
      if ((done + failed) % 300 === 0) { log('art', done, 'ok', failed, 'failed'); await writeJson(path.join(CACHE, 'unit-art.json'), map); }
      await sleep(120);
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  await writeJson(path.join(CACHE, 'unit-art.json'), map);
  log('art done', done, 'failed', failed);
}

/* ============================== build ============================== */
const rarLabel = (r, nv) => (nv ? 'NV' : r ? `${r}★` : '?');

async function cmdBuild() {
  const { D, W, sched, list, idsByName, jpName, unitOfEntry } = await model();
  const art = await readJson(path.join(CACHE, 'unit-art.json')).catch(() => ({}));
  // per-form art (tools/ffbe-forms.mjs + ffbe-anim.py): forms/<entry>.png stills, anim/<entry>.webp idle animations
  const formStill = new Set(await fs.readdir(path.join(GAME, 'assets', 'units', 'forms')).catch(() => []));
  const formAnim = new Set(await fs.readdir(path.join(GAME, 'assets', 'units', 'anim')).catch(() => []));
  // idle = the game's idle animation (unit_idle_cgs); battle = the first frame of the battle stance, as a still
  const formIdle = new Set(await fs.readdir(path.join(GAME, 'assets', 'units', 'idle')).catch(() => []));
  const formBattle = new Set(await fs.readdir(path.join(GAME, 'assets', 'units', 'battle')).catch(() => []));
  // empty rows under each sprite's solid pixels, over all frames (tools/ffbe-ground.py): seats units on their base
  const ground = await readJson(path.join(CACHE, 'unit-ground.json')).catch(() => ({}));
  const itemIdx = await readJson(path.join(DATA, 'items.json'));
  const itemRow = k => (k && itemIdx.rows[k] ? { key: k, name: itemIdx.rows[k][0], icon: itemIdx.rows[k][4] } : null);
  const PREFIX = { ITEM: 'i', EQUIP: 'e', MATERIA: 'm' };
  const itemNameKey = new Map();
  for (const [k, r] of Object.entries(itemIdx.rows)) { const n = r[0].toLowerCase(); if (!itemNameKey.has(n) || r[1] === 'item') itemNameKey.set(n, k); }
  const equipType = {};
  for (const e of Object.values(D.gl.equipment)) if (e.type_id != null) equipType[e.type_id] = e.type;

  /* ---------- units ---------- */
  const U = new Map();
  for (const s of ['gl', 'jp']) for (const [uid, u] of Object.entries(D[s].units)) {
    if (!playable(u) || U.has(uid)) continue;
    const gl = D.gl.units[uid];
    // some Global records have no name at all: only a real English Global name counts as Global
    const glEn = gl?.name && !CJK.test(gl.name) ? gl.name : null;
    const en = glEn || jpName[uid] || null;
    // the Global datamine stopped in Sept 2024: its records of the last releases are stubs with no stats, LB or
    // gear, while the Japan record has them all. Use whichever record actually holds stats (Global first).
    const jpRec = D.jp.units[uid];
    const hasStats = r => Object.values(r?.entries || {}).some(e => e.stats && Object.keys(e.stats).length);
    // A Global record can also hold stats but no skills (a placeholder for a Japan-only unit, 16 of them, e.g. Ling
    // 100014504): then the Japan record, which has its skills, is used.
    const hasSkills = r => (r?.skills?.length || 0) > 0;
    const useGl = gl && ((hasStats(gl) && (hasSkills(gl) || !hasSkills(jpRec))) || !hasStats(jpRec));
    U.set(uid, { uid, raw: useGl ? gl : (jpRec || u), src: useGl ? 'gl' : 'jp', name: en || u.name || D.jp.units[uid]?.name || `Unit ${uid}`, nameJp: D.jp.units[uid]?.name || null, server: glEn ? 'GL' : 'JP', banners: [], shops: [] });
  }
  // second records of a unit (NV shift / alternate forms) share its Japanese name: reuse the English one
  const enByJp = new Map();
  for (const u of U.values()) if (u.nameJp && !CJK.test(u.name)) enByJp.set(u.nameJp, u.name);
  for (const u of U.values()) if (CJK.test(u.name) && enByJp.has(u.nameJp || u.name)) u.name = enByJp.get(u.nameJp || u.name);
  // shops that sold units (summon coins, select tickets, trust coins...)
  for (const s of ['gl', 'jp']) for (const [shopKey, entries] of Object.entries(D[s].currency_exchange)) {
    const cur = /^\d+$/.test(shopKey) ? `i${shopKey}` : itemNameKey.get(shopKey.toLowerCase());
    for (const x of entries) {
      if (x.reward_type !== 'UNIT') continue;
      const uid = unitOfEntry[x.reward_id] || String(x.reward_id);
      const u = U.get(uid);
      if (u && !u.shops.some(sh => sh.shop === cur && sh.price === x.price)) u.shops.push({ shop: cur || null, shopName: itemIdx.rows[cur]?.[0] || shopKey, icon: itemIdx.rows[cur]?.[4] || null, price: x.price, server: s.toUpperCase() });
    }
  }

  /* ---------- banners from the Update Schedule ---------- */
  const archived = parseSummonPage(W.summon);
  const curated = await readJson(path.join(DATA, 'banners.json')).catch(() => ({}));
  const B = new Map();
  for (const row of unitRows(sched)) {
    const key = `${row.server.toLowerCase()}-${row.date}`;
    const b = B.get(key) || { key, server: row.server, date: row.date, until: null, art: null, featured: [], alongside: [] };
    for (const t of row.titles) {
      const name = t.title.replace(/\/JP$/, '');
      // pick the same-named unit whose base rarity matches the schedule's note (NV, 5~6★...)
      const cands = [...(idsByName.get(name) || []), ...(idsByName.get(t.label) || [])].filter(id => U.has(id));
      const uid = cands.find(id => t.base && U.get(id).raw.rarity_min === t.base) || cands[0] || null;
      const u = uid && U.get(uid);
      const lrow = uid ? list[uid] : null;
      const summonable = u && !(lrow && /reward|event|trial|quest|exchange/i.test(lrow.acquisition));
      const entry = { uid: u ? uid : null, name: u?.name || name };
      if (summonable) { if (!b.featured.some(f => f.uid === uid)) b.featured.push(entry); }
      else b.alongside.push(entry);
    }
    if (b.featured.length || b.alongside.length) B.set(key, b);
  }
  for (const a of archived) {
    const b = B.get(`gl-${a.from}`);
    if (b) { b.until = a.until; const f = art[`gacha:${a.file.replace(/\.[a-z]+$/i, '').replace(/[^\w-]+/g, '_')}`]; if (f) b.art = `assets/units/${f}`; }
  }
  // the hand-written Eithne banner keeps its id
  for (const [cid, cb] of Object.entries(curated)) {
    const b = B.get(`${cb.server === 'Global' ? 'gl' : 'jp'}-${cb.opened}`);
    if (b) { B.delete(b.key); b.key = cid; b.curated = true; B.set(cid, b); }
  }
  for (const b of B.values()) for (const f of b.featured) if (f.uid) U.get(f.uid).banners.push({ key: b.key, server: b.server, date: b.date, until: b.until, others: b.featured.length - 1, nvs: null });

  /* ---------- write units ---------- */
  const outDir = path.join(DATA, 'units');
  await fs.mkdir(outDir, { recursive: true });
  for (const f of await fs.readdir(outDir)) if (/^\d+\.json$/.test(f)) await fs.rm(path.join(outDir, f));
  const skillOf = (s, id) => D[s].skills_ability[id] || D[s].skills_passive[id] || D[s].skills_magic[id] || D.gl.skills_ability[id] || D.gl.skills_passive[id] || D.gl.skills_magic[id] || null;
  // drop the datamine's untranslated placeholders ("Unknown passive effect type '1001': [...]")
  const effects = sk => (Array.isArray(sk?.effects) ? sk.effects.flat().filter(x => typeof x === 'string' && !/^Unknown /i.test(x)) : []).map(e => e.replace(/\s*\(\d{5,}\)/g, '')).slice(0, 8);
  const rows = {};
  // skill enhancements (+1, +2) and latent skills, keyed by unit (their unit lists name rarity entries)
  const enhBy = new Map(), latentBy = new Map();
  for (const s of ['gl', 'jp']) {
    for (const [eid, x] of Object.entries(D[s].enhancements || {})) for (const id of x.units || []) {
      const uid = unitOfEntry[id] || String(id);
      if (!enhBy.has(uid)) enhBy.set(uid, new Map());
      if (!enhBy.get(uid).has(eid)) enhBy.get(uid).set(eid, { s, x });
    }
    for (const [lid, x] of Object.entries(D[s].unit_latent_skills || {})) for (const id of x.units || []) {
      const uid = unitOfEntry[id] || String(id);
      if (!latentBy.has(uid)) latentBy.set(uid, new Map());
      if (!latentBy.get(uid).has(lid)) latentBy.get(uid).set(lid, { s, x });
    }
  }
  const matsOf = m => Object.entries(m || {}).map(([id, n]) => ({ ...(itemRow(`i${id}`) || { key: null, name: id }), n }));
  const enhancementsOf = (uid, skillOf, effects) => {
    const all = [...(enhBy.get(uid)?.values() || [])];
    const byOld = new Map(all.map(e => [e.x.skill_id_old, e]));
    const news = new Set(all.map(e => e.x.skill_id_new));
    return all.filter(e => !news.has(e.x.skill_id_old)).map(base => {
      const steps = [];
      for (let e = base, k = 1; e && k <= 4; e = byOld.get(e.x.skill_id_new), k++) {
        const sk = skillOf(e.s, e.x.skill_id_new);
        steps.push({ plus: k, name: sk?.name || e.x.name, effects: effects(sk), gil: e.x.cost?.gil || 0, needs: matsOf(e.x.cost?.materials) });
      }
      const from = skillOf(base.s, base.x.skill_id_old);
      return { skill: from?.name || base.x.strings?.names?.[0] || base.x.name, steps };
    }).sort((a, b) => a.skill.localeCompare(b.skill));
  };
  const latentOf = (uid, skillOf, effects) => [...(latentBy.get(uid)?.values() || [])].map(({ s, x }) => { const sk = skillOf(s, x.skill_id); return { name: sk?.name || `Latent skill ${x.skill_id}`, effects: effects(sk), ep: x.ep_cost || 0, gil: x.gil_cost || 0 }; });
  const curatedUnits = new Set((await fs.readdir(path.join(DATA, 'curated-units')).catch(() => [])).map(f => f.replace(/\.json$/, '')));
  // wiki unit pages: Global ones (`pages` step) and the "/JP" ones the wiki step already cached
  const wikiPages = { ...(W.jp || {}), ...(await readJson(path.join(CACHE, 'wiki', 'unit-pages.json')).catch(() => ({}))) };
  const pageOf = new Map(); // unit id -> parsed page
  const shiftOf = new Map(); // Brave Shift form id -> its normal form id, from the page's Normal / Brave Shift tabs
  for (const wt of Object.values(wikiPages)) {
    if (typeof wt !== 'string') continue;
    const p = wikiUnitPage(wt);
    for (const t of p.tabs) pageOf.set(t.id, p);
    const normal = p.tabs.find(t => !/brave shift/i.test(t.label)), shift = p.tabs.find(t => /brave shift/i.test(t.label));
    if (normal && shift && normal.id !== shift.id) shiftOf.set(shift.id, normal.id);
  }
  // some wiki pages show only the normal form's infobox: a same-named unit that shares the id's first 7 digits
  // (1000430|07 and 1000430|17) and has a release is then taken as the normal form of one that has none
  for (const u of U.values()) {
    if (shiftOf.has(u.uid) || u.banners.length) continue;
    const base = [...U.values()].find(o => o.uid !== u.uid && o.name === u.name && o.uid.slice(0, 7) === u.uid.slice(0, 7) && o.banners.length && !shiftOf.has(o.uid));
    if (base) shiftOf.set(u.uid, base.uid);
  }
  const fromWiki = { leader: 0, skills: 0, dates: 0 };
  for (const u of U.values()) {
    const v = u.raw, s = u.src;
    // a form that repeats the one before it (same compendium number, no EX, Global only: Wild Rose Firion, Dark Mage
    // Exdeath) is a data duplicate, not a further awakening, so it is left out
    const entries = Object.entries(v.entries || {}).sort((a, b) => a[1].rarity - b[1].rarity)
      .filter(([, e], i, all) => !(i && e.compendium_id && e.compendium_id === all[i - 1][1].compendium_id));
    const sevens = entries.filter(([, e]) => e.rarity === 7).length;
    // some Japan records have no rarity entries: the last digit of the unit id is its base rarity (7 = NV)
    const rmin = v.rarity_min ?? ([3, 4, 5, 7].includes(+String(u.uid).slice(-1)) ? +String(u.uid).slice(-1) : null);
    const baseNV = rmin === 7;
    // 7★ entries in order: a unit born NV has NV then NV+ (its NV awakening); an older unit has 7★, then NV, then NV+
    const sevenIds = entries.filter(([, e]) => e.rarity === 7).map(([id]) => id);
    const sevenNames = baseNV ? ['NV', 'NV+'] : sevens > 1 ? ['7★', 'NV', 'NV+'] : ['7★'];
    const label = (e, i) => (e.rarity === 7 ? sevenNames[sevenIds.indexOf(entries[i]?.[0])] || 'NV' : e.rarity ? `${e.rarity}★` : '?');
    const top = entries[entries.length - 1]?.[1] || {};
    const lrow = list[u.uid] || {};
    const roles = lrow.roles?.length ? lrow.roles : (top.roles || []);
    const lb = top.limitburst_id ? (D[s].limitbursts[top.limitburst_id] || D.gl.limitbursts[top.limitburst_id]) : null;
    const leader = top.leader_skill_id ? (D[s].leader_skills[top.leader_skill_id] || D.gl.leader_skills[top.leader_skill_id]) : null;
    const leaderSk = leader?.skills?.map(id => skillOf(s, id)).filter(Boolean) || [];
    const seen = new Set();
    const skills = (v.skills || []).map(x => ({ x, sk: skillOf(s, x.id) })).filter(({ x, sk }) => sk && !seen.has(sk.name + x.rarity) && seen.add(sk.name + x.rarity))
      .map(({ x, sk }) => ({ name: sk.name, type: D[s].skills_passive[x.id] || D.gl.skills_passive[x.id] ? 'Passive' : D[s].skills_magic[x.id] || D.gl.skills_magic[x.id] ? 'Magic' : 'Active', rarity: x.rarity, level: x.level, mp: sk.cost?.MP || null, effects: effects(sk) }));
    const tr = (t, label) => { if (!Array.isArray(t)) return null; const r = itemRow(`${PREFIX[t[0]] || 'i'}${t[1]}`); return r ? { ...r, kind: label } : { key: null, name: `${t[0]} ${t[1]}`, kind: label }; };
    const awaken = [];
    entries.forEach(([eid, e], i) => {
      if (e.awakening?.materials) awaken.push({ to: label(entries[i + 1]?.[1] || e, i + 1), from: label(e, i), gil: e.awakening.gil || 0, needs: Object.entries(e.awakening.materials).map(([id, n]) => ({ ...(itemRow(`i${id}`) || { key: null, name: id }), n })) });
      if (Array.isArray(e.nv_upgrade)) e.nv_upgrade.forEach((x, k) => x?.materials && awaken.push({ to: `EX${k + 1}`, from: label(e, i), gil: x.gil || 0, needs: Object.entries(x.materials).map(([id, n]) => ({ ...(itemRow(`i${id}`) || { key: null, name: id }), n })) }));
    });
    const stats = entries.map(([eid, e], i) => ({ label: label(e, i), ...Object.fromEntries(Object.entries(e.stats || {}).map(([k, a]) => [k, Array.isArray(a) ? a[1] : a])) }));
    const pots = Object.fromEntries(Object.entries(top.stats || {}).map(([k, a]) => [k, Array.isArray(a) ? a[2] : null]));
    /* every form the unit can take, for the page's star switch: its own sprite, idle animation, stats, LB,
       resistances and, on NV forms, the three EX steps (each adds to the stats and can unlock skills) */
    const lbOf = id => { const x = id ? (D[s].limitbursts[id] || D.gl.limitbursts[id]) : null; return x ? { name: x.name, min: (x.min_level || []).flat().filter(y => typeof y === 'string'), max: (x.max_level || []).flat().filter(y => typeof y === 'string'), hits: x.attack_count?.[0] ?? null } : null; };
    const leaderOf = id => { const x = id ? (D[s].leader_skills[id] || D.gl.leader_skills[id]) : null; const sk = x?.skills?.map(k => skillOf(s, k)).filter(Boolean) || []; return sk.length ? sk[0].name : null; };
    const forms = entries.map(([eid, e], i) => ({
      id: eid, label: label(e, i), rarity: e.rarity || null,
      still: formStill.has(`${eid}.png`) ? `assets/units/forms/${eid}.png` : null,
      anim: formAnim.has(`${eid}.webp`) ? `assets/units/anim/${eid}.webp` : null,
      stillFoot: ground[`forms/${eid}.png`]?.[0] ?? null, animFoot: ground[`anim/${eid}.webp`]?.[0] ?? null,
      idle: formIdle.has(`${eid}.webp`) ? `assets/units/idle/${eid}.webp` : null, idleFoot: ground[`idle/${eid}.webp`]?.[0] ?? null,
      battle: formBattle.has(`${eid}.png`) ? `assets/units/battle/${eid}.png` : null, battleFoot: ground[`battle/${eid}.png`]?.[0] ?? null,
      stats: Object.keys(e.stats || {}).length ? Object.fromEntries(Object.entries(e.stats).map(([k, a]) => [k, Array.isArray(a) ? [a[0], a[1]] : [a, a]])) : null,
      pots: Object.keys(e.stats || {}).length ? Object.fromEntries(Object.entries(e.stats).map(([k, a]) => [k, Array.isArray(a) ? a[2] ?? 0 : 0])) : null,
      lbId: e.limitburst_id || null, leader: leaderOf(e.leader_skill_id), slots: e.ability_slots ?? null,
      hits: Number.isFinite(e.attack_count) && e.attack_count > 0 ? e.attack_count : null,
      resist: { element: e.element_resist || null, status: e.status_resist || null },
      ex: Array.isArray(e.nv_upgrade) ? e.nv_upgrade.map(x => x?.stats || {}) : [],
    }));
    const lbs = {};
    for (const f of forms) if (f.lbId && !lbs[f.lbId]) lbs[f.lbId] = lbOf(f.lbId);
    const icon = art[`icon:${u.uid}`] ? `assets/units/${art[`icon:${u.uid}`]}` : null;
    const sprite = art[`sprite:${u.uid}`] ? `assets/units/${art[`sprite:${u.uid}`]}` : null;
    const anim = art[`anim:${u.uid}`] ? `assets/units/${art[`anim:${u.uid}`]}` : null; // idle animation (tools/ffbe-anim.py)
    // a Brave Shift form is never on a banner itself: it arrives with its normal form, so it takes that form's dates
    const baseId = shiftOf.get(u.uid) || null, baseU = baseId ? U.get(baseId) : null;
    const relOf = (x, srv) => x?.banners.find(b => b.server === srv)?.date || null;
    let glRel = relOf(u, 'GL'), jpRel = relOf(u, 'JP');
    if (!glRel && !jpRel && baseU) { glRel = relOf(baseU, 'GL'); jpRel = relOf(baseU, 'JP'); if (glRel || jpRel) fromWiki.dates++; }
    // leader skill and passive text the datamine could not word, from the unit's wiki page
    // its own page, its normal form's, or else a same-named version's (a wiki page covers every version of a unit)
    const page = pageOf.get(u.uid) || (baseId && pageOf.get(baseId))
      || [...U.values()].filter(o => o.name === u.name && o.uid !== u.uid).map(o => pageOf.get(o.uid)).find(Boolean) || null;
    let leaderOut = leaderSk.length ? { name: leaderSk[0].name, effects: leaderSk.flatMap(effects) } : null;
    if (leaderOut && !leaderOut.effects.length && page?.leader.get(leaderOut.name)) { leaderOut = { ...leaderOut, effects: page.leader.get(leaderOut.name), from: 'wiki' }; fromWiki.leader++; }
    if (page) for (const sk of skills) if (!sk.effects.length && page.abilities.get(sk.name)) { sk.effects = page.abilities.get(sk.name); sk.from = 'wiki'; fromWiki.skills++; }
    if (glRel) u.server = 'GL'; // a Global banner means a Global unit, even if the datamine kept its Japanese name
    const base = label(entries[0]?.[1] || { rarity: rmin }, 0), max = entries.length ? label(top, entries.length - 1) : base;
    rows[u.uid] = [u.name, base, max, roles[0] || '', [], v.game || '', glRel || '', icon, sprite, !!lrow.limited, roles.slice(1), u.server, jpRel || '', lrow.acquisition || (u.banners.length ? 'Rare Summon' : v.is_summonable ? '' : 'Story / event'), curatedUnits.has(u.uid) ? 1 : 0];
    const detail = {
      id: u.uid, generated: true, name: u.name, nameJp: u.nameJp && u.nameJp !== u.name ? u.nameJp : null, server: u.server,
      rarity: base, maxRarity: max, roles, origin: v.game || null, job: v.job || null, gender: v.sex || null,
      acquisition: lrow.acquisition || (u.banners.length || v.is_summonable ? null : 'Story / event'), limited: !!lrow.limited, chain: lrow.chain || [], number: lrow.number || null,
      icon, sprite, anim, released: { GL: glRel, JP: jpRel },
      // attack_count is a number in the datamine (an earlier build read it as a list and always got null)
      stats, pots, attackHits: Number.isFinite(top.attack_count) && top.attack_count > 0 ? { count: top.attack_count, frames: top.attack_frames || [] } : null,
      resist: { element: top.element_resist || null, status: top.status_resist || null },
      equip: (v.equip || []).map(t => equipType[t]).filter(Boolean),
      leader: leaderOut,
      shiftOf: baseId && U.has(baseId) ? baseId : null,
      // the other way round: this normal form's Brave Shift form (the unit page's Normal / Brave Shift switch)
      shift: [...shiftOf].find(([sid, nid]) => nid === u.uid && U.has(sid))?.[0] || null,
      lb: lb ? { name: lb.name, min: (lb.min_level || []).flat().filter(x => typeof x === 'string'), max: (lb.max_level || []).flat().filter(x => typeof x === 'string'), hits: lb.attack_count?.[0] ?? null } : null,
      skills: skills.slice(0, 80),
      forms, lbs,
      enhancements: enhancementsOf(u.uid, skillOf, effects),
      latent: latentOf(u.uid, skillOf, effects),
      trust: [tr(v.TMR, 'Trust Master reward'), tr(v.sTMR, 'Super Trust Master reward')].filter(Boolean),
      awaken, banners: u.banners.sort((a, b) => a.date.localeCompare(b.date)), shops: u.shops,
      related: [...U.values()].filter(o => o.name === u.name && o.uid !== u.uid).map(o => o.uid),
      sources: [
        { label: u.src === 'gl' ? 'aEnigmatic/ffbe (Global datamine, MIT)' : 'aEnigmatic/ffbe-jp (Japan datamine, MIT)', url: u.src === 'gl' ? 'https://github.com/aEnigmatic/ffbe' : 'https://github.com/aEnigmatic/ffbe-jp' },
        { label: 'FFBE Wiki: Update Schedule (release dates)', url: 'https://exvius.fandom.com/wiki/Update_Schedule' },
        ...(lrow.number ? [{ label: `FFBE Wiki: ${u.name}`, url: `https://exvius.fandom.com/wiki/${encodeURIComponent(u.name.replace(/ /g, '_'))}` }] : []),
      ],
    };
    await fs.writeFile(path.join(outDir, `${u.uid}.json`), JSON.stringify(detail));
  }
  await writeJson(path.join(DATA, 'units.json'), {
    fields: ['name', 'rarity', 'maxRarity', 'role', 'elements', 'origin', 'released', 'icon', 'sprite', 'limited', 'tags', 'server', 'releasedJp', 'acquisition', 'curated'],
    rows,
  });

  /* ---------- write banners ---------- */
  const bDir = path.join(DATA, 'summons');
  await fs.rm(bDir, { recursive: true, force: true });
  await fs.mkdir(bDir, { recursive: true });
  const bRows = {};
  for (const b of B.values()) {
    const feat = b.featured.map(f => { const r = f.uid ? rows[f.uid] : null; return { uid: f.uid, name: f.name, rarity: r?.[1] || null, maxRarity: r?.[2] || null, role: r?.[3] || null, icon: r?.[7] || null, sprite: r?.[8] || null, limited: r?.[9] || false }; });
    const along = b.alongside.map(f => { const r = f.uid ? rows[f.uid] : null; return { uid: f.uid && rows[f.uid] ? f.uid : null, name: f.name, icon: r?.[7] || null }; });
    const name = feat.length ? `${feat.map(f => f.name).join(' & ')} featured summon` : `${along.map(f => f.name).join(' & ')} (released)`;
    bRows[b.key] = [name, b.server, b.date, b.until || '', b.art, feat.map(f => f.uid).filter(Boolean).join(','), feat.map(f => f.rarity).join(','), b.curated ? 1 : 0, feat.map(f => f.icon || '').join('|'), feat.map(f => f.sprite || '').join('|')];
    await fs.writeFile(path.join(bDir, `${b.key}.json`), JSON.stringify({ key: b.key, name, nameInferred: true, server: b.server, date: b.date, until: b.until, art: b.art, featured: feat, alongside: along, curated: !!b.curated }));
  }
  await writeJson(path.join(DATA, 'summons-index.json'), { fields: ['name', 'server', 'date', 'until', 'art', 'units', 'rarities', 'curated', 'icons', 'sprites'], rows: bRows });
  const withB = [...U.values()].filter(u => u.banners.length).length;
  log(`wiki fills: ${shiftOf.size} Brave Shift links, ${fromWiki.dates} release dates from the normal form, ${fromWiki.leader} leader skills, ${fromWiki.skills} skill texts`);
  log('units', U.size, '· with banners', withB, '· with shops', [...U.values()].filter(u => u.shops.length).length, '· banners', B.size, '· archived art', archived.length);
}

export { model };
const cmd = path.basename(process.argv[1] || '') === 'ffbe-units.mjs' ? process.argv[2] : null;
const run = { wiki: cmdWiki, pages: cmdPages, art: cmdArt, build: cmdBuild }[cmd];
if (cmd && !run) { console.error('usage: node tools/ffbe-units.mjs wiki|pages|art|build'); process.exit(1); }
if (run) run().catch(e => { console.error(e); process.exit(1); });
