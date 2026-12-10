// ffbe-audit.mjs: a read-only check of the built data before a release. It changes nothing.
//   1. every "assets/..." path in every data file points at a file that exists (no broken pictures)
//   2. every record a page links to exists (units, items, events, shops, banners, vision cards)
//   3. how many units, items, banners, events and cards lack each piece of information
// usage: node tools/ffbe-audit.mjs [--examples N]   (writes tools/cache/audit.json with every id found)
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const GAME = path.join(ROOT, 'site', 'games', 'ffbe');
const DATA = path.join(GAME, 'data');
const EX = +(process.argv[process.argv.indexOf('--examples') + 1] || 5) || 5;
const read = f => JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8'));
const rowsOf = j => Object.entries(j.rows).map(([id, r]) => Object.fromEntries([['id', id], ...j.fields.map((f, i) => [f, r[i]])]));
const report = {};
const note = (group, what, ids) => { (report[group] ??= {})[what] = ids; };

/* ---------- 1. pictures: every assets/ path in every data file ---------- */
const missingAssets = new Map(); // path -> first file that names it
let assetRefs = 0;
const walk = (v, file) => {
  if (typeof v === 'string') {
    // some fields hold several pictures in one string, joined with | (a banner's unit icons)
    // (search.json writes icon paths as patterns, the entry's id as *: copies of paths the other indexes hold, checked there)
    if (v.startsWith('assets/')) for (const p of v.split('|')) { if (p.includes('*')) continue; assetRefs++; if (!missingAssets.has(p) && !fs.existsSync(path.join(GAME, p))) missingAssets.set(p, file); }
  } else if (Array.isArray(v)) v.forEach(x => walk(x, file));
  else if (v && typeof v === 'object') for (const x of Object.values(v)) walk(x, file);
};
const files = [];
const list = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) list(p); else if (e.name.endsWith('.json')) files.push(p); } };
list(DATA);
for (const f of files) walk(JSON.parse(fs.readFileSync(f, 'utf8')), path.relative(DATA, f));
note('pictures', 'missing files', [...missingAssets].map(([p, f]) => `${p} (in ${f})`));

/* ---------- indexes ---------- */
const unitsJ = read('units.json'), units = rowsOf(unitsJ), unitIds = new Set(units.map(u => u.id));
const shiftOf = unitsJ.shiftOf || {};
const base = units.filter(u => !shiftOf[u.id]);
const items = rowsOf(read('items.json')), itemIds = new Set(items.map(i => i.id));
const banners = rowsOf(read('summons-index.json')), bannerIds = new Set(banners.map(b => b.id));
const events = rowsOf(read('events-index.json')), eventIds = new Set(events.map(e => e.id));
const alias = read('event-alias.json') || {};
const shops = rowsOf(read('shops.json')), shopIds = new Set(shops.map(s => s.id));
const vcs = rowsOf(read('visioncards.json')), vcIds = new Set(vcs.map(v => v.id));
const espers = rowsOf(read('espers.json'));
const evArt = read('event-art.json'), sumArt = read('summon-art.json');
const page = (dir, id) => { try { return JSON.parse(fs.readFileSync(path.join(DATA, dir, `${id}.json`), 'utf8')); } catch { return null; } };
const evOk = k => eventIds.has(k) || eventIds.has(alias[k]);

/* ---------- units ---------- */
const offU = JSON.parse(fs.readFileSync(path.join(DATA, 'offline', 'unit-banners.json'), 'utf8'));
const offUS = JSON.parse(fs.readFileSync(path.join(DATA, 'offline', 'unit-sources.json'), 'utf8'));
const U = { page: [], icon: [], sprite: [], stats: [], skills: [], kit: [], released: [], role: [], howToGet: [], anim: [], badLinks: [] };
for (const u of base) {
  const p = page('units', u.id);
  if (!p) { U.page.push(u.id); continue; }
  if (!u.icon) U.icon.push(u.id);
  if (!u.sprite && !p.sprite) U.sprite.push(u.id);
  const top = (p.stats || []).at(-1);
  if (!top || !(top.HP > 0)) U.stats.push(u.id);
  if (!(p.skills?.length) && !(p.forms?.some(f => f.skills?.length))) U.skills.push(u.id);
  if (!u.kit) U.kit.push(u.id);
  if (!u.released && !u.releasedJp) U.released.push(u.id);
  if (!u.role) U.role.push(u.id);
  if (!(p.forms || []).some(f => f.anim || f.idle)) U.anim.push(u.id);
  const ways = (p.banners?.length || 0) + (p.shops?.length || 0) + (p.acquisition ? 1 : 0) + (offU[u.id]?.length || 0) + (offUS[u.id]?.length || 0) + (u.acquisition ? 1 : 0);
  // a second record of a unit points to the record that has the banners (unit page: 'Same unit' card)
  if (!ways && !(p.related || []).some(r => unitIds.has(r))) U.howToGet.push(u.id);
  for (const b of p.banners || []) if (b.key && !bannerIds.has(b.key)) U.badLinks.push(`${u.id} -> banner ${b.key}`);
  for (const s of p.shops || []) if (s.shop && !shopIds.has(s.shop) && !itemIds.has(s.shop)) U.badLinks.push(`${u.id} -> shop ${s.shop}`);
  for (const t of p.trust || []) if (t.key && !itemIds.has(t.key)) U.badLinks.push(`${u.id} -> trust item ${t.key}`);
}
for (const [k, v] of Object.entries(U)) note(`units (${base.length}, each listed once)`, k, v);

/* ---------- items ---------- */
const offIS = JSON.parse(fs.readFileSync(path.join(DATA, 'offline', 'item-sources.json'), 'utf8'));
const I = { page: [], icon: [], noSource: [], badLinks: [] };
const noSourceByCat = {};
for (const it of items) {
  const p = page('items', it.id);
  if (!p) { I.page.push(it.id); continue; }
  if (!it.icon) I.icon.push(it.id);
  const g = p.get || {};
  const n = Object.values(g).reduce((s, v) => s + (Array.isArray(v) ? v.length : v && typeof v === 'object' ? Object.keys(v).length : 0), 0)
    + (p.curated?.howToGet?.length || 0) + (p.sources?.length || 0) + (offIS[it.id] ? 1 : 0);
  if (!n) { I.noSource.push(it.id); const c = it.category || it.kind; noSourceByCat[c] = (noSourceByCat[c] || 0) + 1; }
  const visit = v => {
    if (Array.isArray(v)) v.forEach(visit);
    else if (v && typeof v === 'object') {
      if (typeof v.event === 'string' && v.event && !evOk(v.event)) I.badLinks.push(`${it.id} -> event ${v.event}`);
      if (typeof v.uid === 'string' && v.uid && !unitIds.has(v.uid)) I.badLinks.push(`${it.id} -> unit ${v.uid}`);
      Object.values(v).forEach(visit);
    }
  };
  visit(p.get); // (hand-written sources may name a gift or trial with no event page: the page shows those unlinked)
}
for (const [k, v] of Object.entries(I)) note(`items (${items.length})`, k, v);
note(`items (${items.length})`, 'no source, by category', Object.entries(noSourceByCat).sort((a, b) => b[1] - a[1]).map(([c, n]) => `${c}: ${n}`));

/* ---------- summon banners ---------- */
const B = { page: [], art: [], noUnits: [], badUnits: [] };
for (const b of banners) {
  const p = page('summons', b.id);
  if (!p) { B.page.push(b.id); continue; }
  if (!b.art && !p.art && !sumArt[b.id]?.art) B.art.push(`${b.id} ${b.name}`);
  if (!(p.featured?.length) && !(p.alongside?.length)) B.noUnits.push(`${b.id} ${b.name}`);
  for (const f of p.featured || []) if (f.uid && !unitIds.has(f.uid)) B.badUnits.push(`${b.id} -> ${f.uid} ${f.name}`);
}
for (const [k, v] of Object.entries(B)) note(`summon banners (${banners.length})`, k, v);

/* ---------- events ---------- */
const E = { page: [], art: [], noItems: [], badItems: [], badShops: [] };
for (const e of events) {
  const p = page('events', e.id);
  if (!p) { E.page.push(e.id); continue; }
  if (!p.banner && !evArt[e.id]?.art) E.art.push(`${e.id} (${e.server} ${e.start || ''})`);
  if (!(p.sections || []).some(s => s.rows?.length)) E.noItems.push(e.id);
  for (const s of p.sections || []) for (const r of s.rows || []) if (r.key && !itemIds.has(r.key)) E.badItems.push(`${e.id} -> ${r.key}`);
  for (const s of p.shops || []) if (s.key && !itemIds.has(s.key) && !shopIds.has(s.key)) E.badShops.push(`${e.id} -> ${s.key}`);
}
for (const [k, v] of Object.entries(E)) note(`events (${events.length})`, k, v);

/* ---------- shops ---------- */
const S = { currencyNotAnItem: [], badEvent: [], noOffers: [] };
for (const s of shops) {
  if (!itemIds.has(s.id)) S.currencyNotAnItem.push(`${s.id} ${s.name}`);
  if (s.event && !evOk(s.event)) S.badEvent.push(`${s.id} -> ${s.event}`);
  if (!s.offers) S.noOffers.push(`${s.id} ${s.name}`);
}
for (const [k, v] of Object.entries(S)) note(`shops (${shops.length})`, k, v);

/* ---------- vision cards, espers ---------- */
const V = { page: [], icon: [], stats: [], badUnits: [], noSource: [] };
for (const v of vcs) {
  const p = page('visioncards', v.id);
  if (!p) { V.page.push(v.id); continue; }
  if (!v.icon) V.icon.push(v.id);
  if (!p.stats || !Object.keys(p.stats).length) V.stats.push(v.id);
  for (const g of Array.isArray(p.get) ? p.get : []) if (g.uid && !unitIds.has(g.uid)) V.badUnits.push(`${v.id} -> ${g.uid}`);
  const n = (Array.isArray(p.get) ? p.get.length : p.get ? Object.values(p.get).reduce((s, x) => s + (Array.isArray(x) ? x.length : 0), 0) : 0) + (p.how?.length || 0);
  if (!n) V.noSource.push(`${v.id} ${v.name}`);
}
for (const [k, v] of Object.entries(V)) note(`vision cards (${vcs.length})`, k, v);
const ES = { page: [], art: [], location: [] };
for (const e of espers) { const p = page('espers', e.id); if (!p) { ES.page.push(e.id); continue; } if (!e.art && !e.thumb) ES.art.push(e.id); if (!p.location) ES.location.push(`${e.id} ${e.name}`); }
for (const [k, v] of Object.entries(ES)) note(`espers (${espers.length})`, k, v);

/* ---------- Exvius Offline ---------- */
const ob = JSON.parse(fs.readFileSync(path.join(DATA, 'offline', 'banners-index.json'), 'utf8'));
const oev = JSON.parse(fs.readFileSync(path.join(DATA, 'offline', 'events.json'), 'utf8')).events;
const O = { bannerArt: [], poolUnitNoPage: [], itemSourceNoItem: [], eventBadKey: [], eventNoPicture: [] };
for (const [id, r] of Object.entries(ob.rows)) if (!r[ob.fields.indexOf('art')]) O.bannerArt.push(`${id} ${r[0]}`);
for (const uid of Object.keys(offU)) if (!unitIds.has(uid)) O.poolUnitNoPage.push(uid);
for (const k of Object.keys(offIS)) if (!itemIds.has(k)) O.itemSourceNoItem.push(k);
for (const e of oev) { if (e.key && !evOk(e.key)) O.eventBadKey.push(`${e.area} ${e.key}`); if (!e.key && !e.art) O.eventNoPicture.push(`${e.area} ${e.name}`); }
for (const [k, v] of Object.entries(O)) note('exvius offline', k, v);

/* ---------- the search index (tools/ffbe-search.mjs) must be newer than what it is built from ---------- */
{
  const t = f => fs.statSync(path.join(DATA, f)).mtimeMs;
  const srcs = ['units.json', 'items.json', 'summons-index.json', 'events-index.json', 'visioncards.json', 'espers.json'];
  note('search index', 'older than a file it is built from (run node tools/ffbe-search.mjs)', fs.existsSync(path.join(DATA, 'search.json')) ? srcs.filter(x => t(x) > t('search.json')) : ['search.json is missing']);
}

/* ---------- print ---------- */
console.log(`pictures: ${assetRefs} references checked in ${files.length} files`);
for (const [g, checks] of Object.entries(report)) {
  console.log(`\n${g}`);
  for (const [k, ids] of Object.entries(checks)) {
    if (k === 'no source, by category') { if (ids.length) console.log(`  ${k}: ${ids.slice(0, 8).join(' · ')}`); continue; }
    console.log(`  ${ids.length ? '!' : ' '} ${k}: ${ids.length}${ids.length ? '  e.g. ' + ids.slice(0, EX).join(' | ') : ''}`);
  }
}
fs.mkdirSync(path.join(ROOT, 'tools', 'cache'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'tools', 'cache', 'audit.json'), JSON.stringify(report, null, 1));
