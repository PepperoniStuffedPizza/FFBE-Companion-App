// ffbe-extras.mjs: Vision Cards, Espers and summon banner art for the companion.
//
//   node tools/ffbe-extras.mjs wiki    Category:Vision Cards + Category:Espers pages, and the list of Gacha-* banner images
//   node tools/ffbe-extras.mjs art     vision card art, esper art + thumbnails, summon banner images
//   node tools/ffbe-extras.mjs build   data/visioncards.json + data/visioncards/<id>.json,
//                                      data/espers.json + data/espers/<id>.json, data/summon-art.json
//
// Run after ffbe-items.mjs (fetch, build), ffbe-units.mjs (build) and ffbe-offline.mjs (build):
// it reads their caches and outputs (item index, summon index, offline banner index).
import fs from 'node:fs/promises';
import path from 'node:path';
import { clean } from './ffbe-items.mjs';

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
const STATS = ['HP', 'MP', 'ATK', 'DEF', 'MAG', 'SPR'];
const ELEMENTS = ['fire', 'ice', 'lightning', 'water', 'wind', 'earth', 'light', 'dark'];
const AILMENTS = ['poison', 'blind', 'sleep', 'silence', 'paralyze', 'confuse', 'disease', 'petrify'];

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
const imgExt = buf => (buf.slice(0, 4).toString('hex') === '89504e47' ? 'png' : buf.slice(8, 12).toString() === 'WEBP' ? 'webp' : buf.slice(0, 3).toString('hex') === 'ffd8ff' ? 'jpg' : buf.slice(0, 3).toString() === 'GIF' ? 'gif' : null);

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
async function categoryMembers(cat) {
  const titles = [];
  let cont = {};
  do {
    const q = new URLSearchParams({ action: 'query', list: 'categorymembers', cmtitle: `Category:${cat}`, cmlimit: '500', cmtype: 'page', format: 'json', ...cont });
    const j = await get(`${WIKI}?${q}`);
    titles.push(...j.query.categorymembers.map(m => m.title));
    cont = j.continue || null;
    await sleep(350);
  } while (cont);
  return titles;
}
async function imageUrls(titles) {
  const url = {};
  const clean_ = [...new Set(titles)].filter(t => !/[[\]{}|#<>]/.test(t.slice(5)));
  for (let i = 0; i < clean_.length; i += 50) {
    const q = new URLSearchParams({ action: 'query', prop: 'imageinfo', iiprop: 'url|size', format: 'json', titles: clean_.slice(i, i + 50).join('|') });
    const j = await get(`${WIKI}?${q}`);
    const back = {};
    for (const n of j.query?.normalized || []) back[n.to] = n.from;
    for (const p of Object.values(j.query?.pages || {})) if (p.imageinfo) { url[p.title] = p.imageinfo[0]; if (back[p.title]) url[back[p.title]] = p.imageinfo[0]; }
    await sleep(300);
  }
  return url;
}
// Fandom can scale on its side: big art comes down at a sensible width
const scaled = (u, w) => (/\/revision\/latest/.test(u) ? u.replace(/\/revision\/latest/, `/revision/latest/scale-to-width-down/${w}`) : u);

/* ============================== wiki ============================== */
async function cmdWiki() {
  const dir = path.join(CACHE, 'wiki');
  const vcOut = path.join(dir, 'visioncards.json');
  if (!(await exists(vcOut))) {
    const t = (await categoryMembers('Vision Cards')).filter(x => !/^(Category|File|Template):/.test(x));
    log('vision card pages', t.length);
    await writeJson(vcOut, await pages(t));
  } else log('cached vision card pages');
  const esOut = path.join(dir, 'espers.json');
  if (!(await exists(esOut))) {
    const t = (await categoryMembers('Espers')).filter(x => !/^(Category|File|Template):/.test(x));
    log('esper pages', t.length);
    await writeJson(esOut, { list: (await pages(['Category:Espers']))['Category:Espers'] || '', pages: await pages(t) });
  } else log('cached esper pages');
  const gOut = path.join(dir, 'gacha-images.json');
  if (!(await exists(gOut))) {
    const all = [];
    let cont = {};
    do {
      const q = new URLSearchParams({ action: 'query', list: 'allimages', aiprefix: 'Gacha', ailimit: '500', aiprop: 'timestamp|size|url', format: 'json', ...cont });
      const j = await get(`${WIKI}?${q}`);
      all.push(...j.query.allimages);
      cont = j.continue || null;
      await sleep(350);
    } while (cont);
    await writeJson(gOut, { query: { allimages: all } });
    log('gacha images', all.length);
  } else log('cached gacha image list');
}

/* ---------- wiki parsing ---------- */
const infobox = (wt, name) => {
  const m = wt.match(new RegExp(`\\{\\{${name}([\\s\\S]*?)\\n\\}\\}`, 'i'));
  const o = {};
  if (m) for (const l of m[1].split('\n')) { const x = l.match(/^\s*\|\s*([\w-]+)\s*=\s*(.*)$/); if (x) o[x[1].toLowerCase()] = x[2].trim(); }
  return o;
};
const sectionOf = (wt, title) => {
  const m = wt.match(new RegExp(`==\\s*${title}\\s*==([\\s\\S]*?)(?=\\n==[^=]|$)`, 'i'));
  return m ? m[1] : '';
};
// "How to obtain" as short readable lines, with the ''Kind'' headings kept as prefixes
function obtainLines(wt) {
  const sec = sectionOf(wt, 'How to obtain');
  const out = [];
  let head = null;
  for (const l of sec.split('\n')) {
    const hm = l.match(/^''([^']+)''\s*$/);
    if (hm) { head = clean(hm[1]); continue; }
    if (!/^[:*]/.test(l)) continue;
    const t = clean(l.replace(/^[:*\s]+/, ''));
    if (t && t.length > 1) out.push(head ? `${head}: ${t}` : t);
  }
  // esper pages write it as prose: keep the paragraphs
  if (!out.length) for (const l of sec.split('\n')) {
    if (/^\s*(\{\||\||!|\[\[File|=)/.test(l)) continue;
    const t = clean(l);
    if (t.length > 20) out.push(t);
  }
  return out.slice(0, 20);
}
// VC ability table: rows of Lv / name / <poem>effects</poem>
function vcAbilities(wt) {
  const sec = sectionOf(wt, 'Abilities');
  const rows = sec.split(/\n\|-/).slice(1);
  const out = [];
  for (const r of rows) {
    const lv = (r.match(/^\s*\n?\|\s*(\d+)\s*$/m) || [])[1];
    const name = (r.match(/\|\s*(\[VC\][^\n|]*)/) || [])[1];
    const poem = (r.match(/<poem>([\s\S]*?)<\/poem>/) || [])[1];
    if (!lv || !poem) continue;
    const lines = poem.split('\n').map(x => x.trim()).filter(Boolean);
    const effects = [], reqs = [];
    for (const l of lines) {
      const req = l.match(/\[Requirement:\s*([^\]]+)\]/i);
      if (req) { reqs.push(clean(req[1])); continue; }
      effects.push((reqs.length ? `[${reqs[reqs.length - 1]}] ` : '') + clean(l));
    }
    out.push({ level: +lv, name: clean(name || '').replace(/^\[VC\]\s*/, ''), effects: effects.filter(Boolean) });
  }
  return out;
}

/* ============================== art ============================== */
async function cmdArt() {
  const VCW = await readJson(path.join(CACHE, 'wiki', 'visioncards.json'));
  const ESW = await readJson(path.join(CACHE, 'wiki', 'espers.json'));
  const gacha = (await readJson(path.join(CACHE, 'wiki', 'gacha-images.json'))).query.allimages;
  const want = []; // [dir, fileBase, [candidate titles], width?]
  for (const [title, wt] of Object.entries(VCW)) {
    const id = infobox(wt, 'Vision Card Infobox').id;
    if (!id) continue;
    const n = title.replace(/\/JP$/, '');
    const f = (wt.match(/\[\[File:(VC Art-[^|\]]+)/i) || [])[1];
    // card art, else the animated card, else the wallpaper the card was drawn from
    want.push(['visioncards', `vc-${id}`, [f ? `File:${f}` : null, `File:VC Art-${n}.png`, `File:VC Animation-${n}.gif`, `File:Wallpaper-${n}.jpg`, `File:Wallpaper-${n}.png`].filter(Boolean)]);
  }
  for (const title of Object.keys(ESW.pages)) {
    const n = title.replace(/\/JP$/, '');
    want.push(['espers', `thumb-${slug(n)}`, [`File:Esper-${n}-Thumbnail.png`]]);
    for (const r of [1, 2, 3]) want.push(['espers', `art-${slug(n)}-${r}`, [`File:Esper-${n}-${r}.png`], 520]);
  }
  for (const g of gacha) want.push(['summons', `gacha-${slug(g.name.replace(/\.[a-z]+$/i, ''))}`, [`File:${g.name}`]]);
  // series banners for events whose own page has no art (see eventSeries)
  const evIdx = await readJson(path.join(DATA, 'events-index.json')).catch(() => ({ rows: {} }));
  for (const s of new Set(Object.values(evIdx.rows).filter(r => !r[5]).map(r => eventSeries(r[0])).filter(Boolean))) want.push(['events', `series-${slug(s)}`, [`File:Banner-${s}.png`, `File:Banner-${s}.jpg`]]);
  const url = await imageUrls(want.flatMap(w => w[2]));
  const map = await readJson(path.join(CACHE, 'extras-art.json')).catch(() => ({}));
  const jobs = want.map(([dir, base, c, w]) => {
    const t = c.find(x => url[x] || url[x.replace(/ /g, '_')]);
    const ii = t && (url[t] || url[t.replace(/ /g, '_')]);
    if (!ii) return null;
    const width = w || (/^File:Wallpaper-/.test(t) ? 480 : null); // wallpapers are big: let Fandom scale them
    return [dir, base, width ? scaled(ii.url, width) : ii.url];
  })
    .filter(j => j && !map[`${j[0]}/${j[1]}`]);
  log('art to download', jobs.length, 'of', want.length);
  let done = 0, failed = 0;
  const worker = async () => {
    while (jobs.length) {
      const [dir, base, u] = jobs.shift();
      try {
        const buf = await get(u, { json: false });
        const ext = imgExt(buf);
        if (!ext) throw new Error('not an image');
        await fs.mkdir(path.join(GAME, 'assets', dir), { recursive: true });
        await fs.writeFile(path.join(GAME, 'assets', dir, `${base}.${ext}`), buf);
        map[`${dir}/${base}`] = `assets/${dir}/${base}.${ext}`;
        done++;
      } catch { failed++; }
      if ((done + failed) % 100 === 0) { log('art', done, 'ok', failed, 'failed'); await writeJson(path.join(CACHE, 'extras-art.json'), map); }
      await sleep(120);
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  await writeJson(path.join(CACHE, 'extras-art.json'), map);
  log('art done', done, 'failed', failed);
}
// The series an event belongs to, for events whose own wiki page has no banner. Raids "of Unknown Origin"
// each had a different boss, so they get no series art (null) rather than another boss's banner.
function eventSeries(t) {
  if (/of Unknown Origin$/.test(t)) return null;
  const s = t.replace(/\/.*$/, '')
    .replace(/\s*\((?:January|February|March|April|May|June|July|August|September|October|November|December) \d{4}\)$/, '')
    .replace(/\s+\d+$/, '')
    .replace(/^(Chronicle Battle):.*$/, '$1')
    .replace(/^(Genesis of Chaos).*$/, '$1')
    .trim();
  return s !== t ? s : null;
}
const slug = s => s.toLowerCase().normalize('NFKD').replace(/[★]/g, '7').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);

/* ============================== build ============================== */
async function cmdBuild() {
  const dm = (s, f) => readJson(path.join(CACHE, 'datamine', s, `${f}.json`)).catch(() => ({}));
  const D = {};
  for (const s of ['gl', 'jp']) {
    D[s] = {};
    for (const f of ['vision_cards', 'summons', 'summons_boards', 'skills_ability', 'skills_magic', 'skills_passive', 'currency_exchange', 'missions', 'dungeons', 'worlds', 'units', 'expeditions']) D[s][f] = await dm(s, f);
  }
  const art = await readJson(path.join(CACHE, 'extras-art.json')).catch(() => ({}));
  const VCW = await readJson(path.join(CACHE, 'wiki', 'visioncards.json')).catch(() => ({}));
  const ESW = await readJson(path.join(CACHE, 'wiki', 'espers.json')).catch(() => ({ pages: {} }));
  const itemIdx = await readJson(path.join(DATA, 'items.json'));
  const unitIdx = await readJson(path.join(DATA, 'units.json')).catch(() => ({ rows: {} }));
  const itemNameKey = new Map();
  for (const [k, r] of Object.entries(itemIdx.rows)) { const n = r[0].toLowerCase(); if (!itemNameKey.has(n) || r[1] === 'item') itemNameKey.set(n, k); }
  const shopOf = (s, shopKey) => { const k = /^\d+$/.test(shopKey) ? `i${shopKey}` : itemNameKey.get(shopKey.toLowerCase()); return k && itemIdx.rows[k] ? { shop: k, shopName: itemIdx.rows[k][0], icon: itemIdx.rows[k][4] } : { shop: null, shopName: shopKey, icon: null }; };
  const unitNameKey = new Map();
  for (const [uid, r] of Object.entries(unitIdx.rows)) if (!unitNameKey.has(r[0].toLowerCase())) unitNameKey.set(r[0].toLowerCase(), uid);
  const skillOf = (s, id) => D[s].skills_ability[id] || D[s].skills_passive[id] || D[s].skills_magic[id] || D.gl.skills_ability[id] || D.gl.skills_passive[id] || D.gl.skills_magic[id] || null;
  const effects = sk => (Array.isArray(sk?.effects) ? sk.effects.flat().filter(x => typeof x === 'string' && !/^Unknown /i.test(x)) : []).map(e => e.replace(/\s*\(\d{5,}\)/g, '')).slice(0, 10);
  const place = (s, did) => {
    const d = D[s].dungeons[did];
    if (!d) return '';
    const w = D[s].worlds[d.world_id];
    const reg = w?.regions?.[d.region_id];
    const sub = reg?.subregions?.[d.subregion_id];
    return [reg?.names?.[0], sub?.names?.[0] !== reg?.names?.[0] ? sub?.names?.[0] : null, d.names?.[0]].filter(Boolean).join(' › ');
  };

  /* ---------- vision cards ---------- */
  const wikiById = {};
  for (const [title, wt] of Object.entries(VCW)) {
    const ib = infobox(wt, 'Vision Card Infobox');
    if (ib.id) wikiById[ib.id] = { title, wt, ib };
  }
  const VC = new Map();
  for (const s of ['gl', 'jp']) for (const [id, v] of Object.entries(D[s].vision_cards)) {
    if (VC.has(id)) continue;
    const w = wikiById[id];
    const glName = D.gl.vision_cards[id]?.name;
    const en = glName && !CJK.test(glName) ? glName : w ? clean(w.ib.name || w.title.replace(/\/JP$/, '')) : null;
    VC.set(id, { id, raw: D.gl.vision_cards[id] || v, src: D.gl.vision_cards[id] ? 'gl' : 'jp', name: en || v.name, nameJp: D.jp.vision_cards[id]?.name || null, server: D.gl.vision_cards[id] && glName && !CJK.test(glName) ? 'GL' : 'JP', w, get: [] });
  }
  // sources from game data: exchange shops, quest rewards, unit awakenings
  for (const s of ['gl', 'jp']) {
    for (const [shopKey, entries] of Object.entries(D[s].currency_exchange)) for (const x of entries) {
      if (x.reward_type !== 'VISIONCARD') continue;
      const c = VC.get(String(x.reward_id));
      if (!c) continue;
      const sh = shopOf(s, shopKey);
      if (!c.get.some(g => g.kind === 'shop' && g.shop === sh.shop && g.price === x.price)) c.get.push({ kind: 'shop', ...sh, price: x.price, amount: x.amount || 1, server: s.toUpperCase() });
    }
    for (const [mid, m] of Object.entries(D[s].missions)) {
      if (s === 'jp' && D.gl.missions[mid]) continue;
      for (const rw of [...(m.rewards || []), ...((m.challenges || []).map(ch => ch.reward))]) {
        if (!Array.isArray(rw) || rw[0] !== 'VISIONCARD') continue;
        const c = VC.get(String(rw[1]));
        if (c && c.get.filter(g => g.kind === 'quest').length < 40) c.get.push({ kind: 'quest', quest: m.name, where: place(s, m.dungeon_id), n: rw[2] || 1, server: s === 'jp' || CJK.test(m.name || '') ? 'JP' : 'GL' });
      }
    }
    for (const [uid, u] of Object.entries(D[s].units)) for (const e of Object.values(u.entries || {})) (e.nv_upgrade || []).forEach((x, k) => {
      for (const rw of x?.reward || []) {
        if (rw[0] !== 'VISIONCARD') continue;
        const c = VC.get(String(rw[1]));
        const r = unitIdx.rows[uid];
        if (c && !c.get.some(g => g.kind === 'awaken' && g.uid === uid && g.step === k + 1)) c.get.push({ kind: 'awaken', uid: r ? uid : null, unit: r?.[0] || u.name, icon: r?.[7] || null, step: k + 1, n: rw[3] || 1, server: s.toUpperCase() });
      }
    });
  }
  const vcDir = path.join(DATA, 'visioncards');
  await fs.rm(vcDir, { recursive: true, force: true });
  await fs.mkdir(vcDir, { recursive: true });
  const vcRows = {};
  for (const c of VC.values()) {
    const v = c.raw;
    const stats = STATS.map(k => ({ k, min: v.stats?.[k]?.[0] || 0, max: v.stats?.[k]?.[1] || 0 })).filter(x => x.min || x.max);
    const fromWiki = c.w ? vcAbilities(c.w.wt) : [];
    const skills = fromWiki.length ? fromWiki : Object.entries(v.skills || {}).flatMap(([lv, ids]) => ids.map(id => { const sk = skillOf(c.src, id); return sk ? { level: +lv, name: (sk.name || '').replace(/^\[VC\]\s*/, ''), effects: effects(sk) } : null; })).filter(Boolean);
    const ib = c.w?.ib || {};
    const unitNames = ib.unit ? [...ib.unit.matchAll(/\[\[([^\]|]+)/g)].map(x => x[1].trim()) : [];
    const units = unitNames.map(n => ({ name: n.replace(/\/JP$/, ''), uid: unitNameKey.get(n.replace(/\/JP$/, '').toLowerCase()) || null }));
    const acq = clean(ib.acquisition || '') || (units.length ? 'Unit awakening' : c.get.some(g => g.kind === 'awaken') ? 'Unit awakening' : c.get.length ? 'Reward' : '');
    const icon = art[`visioncards/vc-${c.id}`] || null;
    const top = [...stats].sort((a, b) => b.max - a.max).slice(0, 2).map(x => `${x.k}+${x.max}`).join(' ');
    const how = c.w ? obtainLines(c.w.wt) : [];
    const kinds = [...new Set(c.get.map(g => g.kind))];
    if (/random|summon/i.test(acq) || how.some(l => /summon/i.test(l))) kinds.push('summon');
    vcRows[c.id] = [c.name, c.server, icon, acq, top, units.map(u => u.uid).filter(Boolean).join(','), kinds.join(','), v.max_level || null, skills.length];
    await writeJson(path.join(vcDir, `${c.id}.json`), {
      id: c.id, name: c.name, nameJp: c.nameJp && c.nameJp !== c.name ? c.nameJp : null, server: c.server, icon,
      desc: v.details?.desc || null, music: ib.music ? clean(ib.music) : v.details?.music || null, maxLevel: v.max_level || null,
      acquisition: acq || null, units, stats, skills, how, get: c.get,
      sources: [
        { label: c.src === 'gl' ? 'aEnigmatic/ffbe (Global datamine, MIT): vision_cards.json' : 'aEnigmatic/ffbe-jp (Japan datamine, MIT): vision_cards.json', url: c.src === 'gl' ? 'https://github.com/aEnigmatic/ffbe' : 'https://github.com/aEnigmatic/ffbe-jp' },
        ...(c.w ? [{ label: `FFBE Wiki: ${c.w.title}`, url: `https://exvius.fandom.com/wiki/${encodeURIComponent(c.w.title.replace(/ /g, '_'))}`, read: '2026-12-01' }] : []),
      ],
    });
  }
  await writeJson(path.join(DATA, 'visioncards.json'), { fields: ['name', 'server', 'icon', 'acquisition', 'top', 'units', 'kinds', 'maxLevel', 'skills'], rows: vcRows });
  log('vision cards', VC.size, '· with art', Object.values(vcRows).filter(r => r[2]).length, '· with wiki page', [...VC.values()].filter(c => c.w).length);

  /* ---------- espers ---------- */
  const esWikiByName = {};
  for (const [title, wt] of Object.entries(ESW.pages)) esWikiByName[title.replace(/\/JP$/, '').toLowerCase()] = { title, wt };
  const listRows = {}; // name -> {location, magicite, role, stats, growth}
  for (const l of (ESW.list || '').split('\n')) {
    if (!/^\|\s*\[\[File:Esper-/.test(l)) continue;
    const c = l.replace(/^\|/, '').split('||').map(x => x.trim());
    listRows[clean(c[1]).toLowerCase()] = { location: clean(c[2] || ''), role: clean(c[4] || ''), primary: clean(c[5] || ''), growth: clean(c[6] || '') };
  }
  const esDir = path.join(DATA, 'espers');
  await fs.rm(esDir, { recursive: true, force: true });
  await fs.mkdir(esDir, { recursive: true });
  const esRows = {};
  const ids = [...new Set([...Object.keys(D.gl.summons), ...Object.keys(D.jp.summons)])];
  const jpEnglish = { 'ビスマルク': 'Bismarck' };
  for (const id of ids) {
    const s = D.gl.summons[id] ? 'gl' : 'jp';
    const e = D[s].summons[id];
    const raw = e.names?.[0] || `Esper ${id}`;
    const name = !CJK.test(raw) ? raw : jpEnglish[raw] || raw;
    const w = esWikiByName[name.toLowerCase()];
    const ib = w ? infobox(w.wt, 'Esper Infobox') : {};
    const lr = listRows[name.toLowerCase()] || {};
    const sl = slug(name);
    const ranks = (e.entries || []).map((r, i) => {
      const skId = Object.keys(e.skill || {}).sort()[i];
      const sk = skId ? e.skill[skId] : null;
      return {
        rank: i + 1,
        stats: Object.fromEntries(STATS.map(k => [k, r.stats?.[k] || [0, 0]])),
        sp: (r.cp_pattern || []).reduce((a, b) => a + b, 0),
        levels: (r.cp_pattern || []).length,
        resist: { element: Object.fromEntries(ELEMENTS.map((k, j) => [k, r.element_resist?.[j] || 0]).filter(x => x[1])), status: Object.fromEntries(AILMENTS.map((k, j) => [k, r.status_resist?.[j] || 0]).filter(x => x[1])) },
        evocation: sk ? { name: sk.strings?.name?.[0] || null, desc: sk.strings?.desc?.[0] || null, effects: (sk.effects || []).flat().filter(x => typeof x === 'string' && !/^Unknown /i.test(x)), hits: sk.attack_count?.[0] ?? null } : null,
        art: art[`espers/art-${sl}-${i + 1}`] || null,
      };
    });
    // the board: every node with its position, cost and what it gives
    let sumSp = 0;
    const board = Object.entries(D[s].summons_boards[id] || D.gl.summons_boards[id] || {}).map(([nid, n]) => {
      let label = null, kind = 'root', ref = null;
      if (n.reward) {
        const [t, v] = n.reward;
        if (STATS.includes(t)) { kind = 'stat'; label = `${t} +${v}`; }
        else if (/Res$/.test(t)) { kind = 'resist'; label = `${t.replace(/Res$/, '')} resist +${v}%`; }
        else if (t === 'ABILITY' || t === 'MAGIC') {
          const sk = skillOf(s, v);
          kind = t === 'MAGIC' ? 'magic' : D[s].skills_passive[v] || D.gl.skills_passive[v] ? 'passive' : 'ability';
          label = sk?.name || `${t} ${v}`; ref = { id: v, effects: effects(sk), mp: sk?.cost?.MP || null };
        } else { kind = 'other'; label = `${t} ${v}`; }
      }
      const cost = n.cost?.SP || 0;
      sumSp += cost;
      return { id: nid, parent: n.parent_node_id ? String(n.parent_node_id) : null, x: n.position?.[0] || 0, y: n.position?.[1] || 0, cost, kind, label, ...(ref ? { skill: ref } : {}) };
    });
    const stat3 = ranks[ranks.length - 1]?.stats || {};
    const totals = { stats: {}, resist: {} };
    for (const n of board) {
      const m = n.label && n.kind === 'stat' && n.label.match(/^(\w+) \+(\d+)/); if (m) totals.stats[m[1]] = (totals.stats[m[1]] || 0) + +m[2];
      const r = n.kind === 'resist' && n.label.match(/^(\w+) resist \+(\d+)/); if (r) totals.resist[r[1]] = (totals.resist[r[1]] || 0) + +r[2];
    }
    const thumb = art[`espers/thumb-${sl}`] || null;
    const learn = board.filter(n => ['ability', 'magic', 'passive'].includes(n.kind));
    esRows[id] = [name, s === 'gl' ? 'GL' : 'JP', thumb, ranks.length, Object.keys(e.color || {})[0] || '', lr.role || clean(ib.role || ''), lr.location || clean(ib.dungeon || ''), learn.length, ranks[ranks.length - 1]?.art || null];
    await writeJson(path.join(esDir, `${id}.json`), {
      id, name, nameJp: D.jp.summons[id]?.names?.[0] && D.jp.summons[id].names[0] !== name ? D.jp.summons[id].names[0] : null, server: s === 'gl' ? 'GL' : 'JP',
      thumb, magicite: e.color || {}, role: lr.role || clean(ib.role || '') || null, primary: lr.primary || clean(ib.stats || '') || null, growth: lr.growth || null,
      location: lr.location || clean(ib.dungeon || '') || null, ranks, board, boardSp: sumSp, totals,
      lore: w ? clean((w.wt.split(/\n==/)[0].split('}}').pop() || '').split('\n').filter(l => l.trim() && !/^\{\{|^__/.test(l)).join(' ')).slice(0, 900) : null,
      how: w ? obtainLines(w.wt) : [],
      sources: [
        { label: s === 'gl' ? 'aEnigmatic/ffbe (Global datamine, MIT): summons.json, summons_boards.json' : 'aEnigmatic/ffbe-jp (Japan datamine, MIT)', url: s === 'gl' ? 'https://github.com/aEnigmatic/ffbe' : 'https://github.com/aEnigmatic/ffbe-jp' },
        ...(w ? [{ label: `FFBE Wiki: ${w.title}`, url: `https://exvius.fandom.com/wiki/${encodeURIComponent(w.title.replace(/ /g, '_'))}`, read: '2026-12-01' }] : []),
      ],
    });
    void stat3;
  }
  await writeJson(path.join(DATA, 'espers.json'), { fields: ['name', 'server', 'thumb', 'ranks', 'magicite', 'role', 'location', 'learns', 'art'], rows: esRows });
  log('espers', ids.length, '· with art', Object.values(esRows).filter(r => r[2]).length);

  /* ---------- event series art: a sibling event's banner, else the wiki's series banner ---------- */
  const evIdx = await readJson(path.join(DATA, 'events-index.json')).catch(() => ({ rows: {} }));
  const evArt = {};
  const evRows = Object.entries(evIdx.rows);
  // first choice: the game's own event-list banner. The datamine names it on the event's dungeons
  // (dungeons.json "icon"), next to the English dungeon and area names; the files come from the dump's area packs.
  const XAREA = path.join(CACHE, 'cdn', 'x-area');
  const areaFiles = new Set(await fs.readdir(XAREA).catch(() => []));
  const nrm = s => String(s || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();
  const listBanner = new Map();
  const addLB = (n, icon) => { const k = nrm(n); if (k && icon && areaFiles.has(icon) && !listBanner.has(k)) listBanner.set(k, icon); };
  for (const s of ['gl', 'jp']) {
    const subIcon = {};
    for (const d of Object.values(D[s].dungeons)) if (d.icon && /bn_list/.test(d.icon)) { addLB(d.names?.[0], d.icon); subIcon[d.subregion_id] ??= d.icon; }
    for (const w of Object.values(D[s].worlds)) for (const r of Object.values(w.regions || {})) for (const [sid, sub] of Object.entries(r.subregions || {})) addLB(sub.names?.[0], subIcon[sid]);
  }
  const variants = t => { const b = t.replace(/\/.*$/, '').trim(), c = b.replace(/\s*\(.*\)$/, ''); return [b, c, `Clash of Wills: ${c}`, `${c} Event`]; };
  await fs.mkdir(path.join(GAME, 'assets', 'events'), { recursive: true });
  for (const [key, r] of evRows) {
    if (r[5]) continue;
    const v = variants(r[0]).find(x => listBanner.has(nrm(x)));
    if (!v) continue;
    const file = listBanner.get(nrm(v));
    await fs.copyFile(path.join(XAREA, file), path.join(GAME, 'assets', 'events', `game-${file}`));
    evArt[key] = { art: `assets/events/game-${file}`, game: true, from: `the game's event list banner for "${v}" (${file})` };
  }
  for (const [key, r] of evRows) {
    if (r[5] || evArt[key]) continue;
    const s = eventSeries(r[0]);
    if (!s) continue;
    const sib = evRows.filter(([k, o]) => o[5] && (o[0] === s || eventSeries(o[0]) === s)).sort((a, b) => (b[1][3] || '').localeCompare(a[1][3] || ''));
    const before = sib.find(([, o]) => (o[3] || '') <= (r[3] || '9999')) || sib[0];
    const pick = before ? before[1][5] : art[`events/series-${slug(s)}`];
    if (pick) evArt[key] = { art: pick, series: s, from: before ? before[0] : 'wiki series banner' };
  }
  await writeJson(path.join(DATA, 'event-art.json'), evArt);
  log('event series art', Object.keys(evArt).length);

  /* ---------- expeditions (Global): rank, cost, time, reward, bonuses ---------- */
  const unitKeyOf = id => (unitIdx.rows[String(id)] ? String(id) : null);
  const ex = Object.entries(D.gl.expeditions || {}).map(([id, x]) => {
    const rw = x.reward || {};
    const itemKey = ['ITEM', 'KEYITEM'].includes(rw.type) && itemIdx.rows[`i${rw.id}`] ? `i${rw.id}` : null;
    return {
      id, name: x.name, rank: x.rank, difficulty: x.difficulty, cost: x.cost, hours: x.duration >= 3600 ? x.duration / 3600 : null, seconds: x.duration,
      units: x.units, required: x.required ? clean(String(x.required)) : null, relics: x.relics || 0, next: x.next_id ? String(x.next_id) : null,
      reward: { type: rw.type, name: rw.name, n: rw.amount || 1, item: itemKey, icon: itemKey ? itemIdx.rows[itemKey][4] : null, unit: rw.type === 'UNIT' ? unitKeyOf(rw.id) : null },
      unitBonus: x.unit_bonus ? { type: x.unit_bonus.type, value: x.unit_bonus.value, bonus: x.unit_bonus.bonus } : null,
      itemBonus: (x.item_bonus || []).map(b => ({ name: b.name, n: b.amount, bonus: b.bonus, item: itemIdx.rows[`i${b.id}`] ? `i${b.id}` : null, icon: itemIdx.rows[`i${b.id}`]?.[4] || null })),
      statBonus: Object.entries(x.stat_bonus || {}).filter(([, v]) => v).map(([k]) => k),
    };
  });
  await writeJson(path.join(DATA, 'expeditions.json'), { built: '2026-12-01', list: ex });
  log('expeditions', ex.length);

  /* ---------- summon banner art: wiki Gacha-* images matched to banners ---------- */
  await summonArt(art, unitIdx);
}

const STOP = new Set(['the', 'of', 'and', 'ffbe', 'final', 'fantasy', 'brave', 'exvius', 'summon', 'featured', 'gacha', 'png', 'jpg', 'nv', 'part', 'type', 'ver', 'with', 'from', 'for']);
function words(s) {
  return String(s).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().normalize('NFKD').split(/[^a-z0-9]+/).filter(w => w.length >= 3 && !STOP.has(w) && !/^ff[0-9ivx]*$/.test(w) && !/^\d+$/.test(w));
}
async function summonArt(art, unitIdx) {
  const sIdx = await readJson(path.join(DATA, 'summons-index.json'));
  const gacha = (await readJson(path.join(CACHE, 'wiki', 'gacha-images.json'))).query.allimages;
  const f = sIdx.fields;
  const banners = Object.entries(sIdx.rows).map(([key, r]) => { const o = { key }; f.forEach((k, i) => (o[k] = r[i])); return o; })
    .filter(b => b.server === 'GL' && b.units)
    .map(b => ({ ...b, t: Date.parse(b.date), words: new Set(b.units.split(',').flatMap(uid => words(unitIdx.rows[uid]?.[0] || ''))) }));
  const best = new Map(); // banner key -> {file, score}
  let matched = 0;
  for (const g of gacha) {
    const file = art[`summons/gacha-${slug(g.name.replace(/\.[a-z]+$/i, ''))}`];
    if (!file) continue;
    const base = g.name.replace(/^Gacha-/, '').replace(/\.[a-z]+$/i, '');
    const up = Date.parse(g.timestamp);
    const dm = base.match(/(20\d\d)(\d\d)(\d\d)/);
    let pick = null;
    if (dm) {
      const t = Date.parse(`${dm[1]}-${dm[2]}-${dm[3]}`);
      pick = banners.map(b => ({ b, d: Math.abs(b.t - t) / 864e5 })).filter(x => x.d <= 3).sort((a, c) => a.d - c.d)[0];
      if (pick) pick = { b: pick.b, score: 50 - pick.d };
    } else {
      if (/^7★/.test(base)) continue; // 7★ awakening banners were not unit releases
      const ws = words(base);
      if (!ws.length) continue;
      const cands = banners.map(b => {
        const hit = ws.filter(w => b.words.has(w)).length;
        if (!hit) return null;
        const days = (up - b.t) / 864e5; // the wiki usually uploads the art the week a banner opens
        const near = days >= -60 && days <= 120 ? 1 : 0; // later uploads are usually re-runs or 7★ awakening banners
        return near ? { b, score: hit * 10 * near - Math.abs(days) / 60 } : null;
      }).filter(Boolean).sort((a, c) => c.score - a.score);
      pick = cands[0] || null;
    }
    if (!pick) continue;
    const prev = best.get(pick.b.key);
    if (!prev || pick.score > prev.score || (pick.score === prev.score && g.width >= 640 && g.height < 300)) best.set(pick.b.key, { file, score: pick.score, src: g.name });
    matched++;
  }
  const out = {};
  for (const [k, v] of best) out[k] = { art: v.file, src: `File:${v.src}` };
  // Global banners the wiki never archived: the game's own banner images from the content-server dump.
  // Each carries a Photoshop creation date (XMP) and prints its units' names; both must agree.
  const ocr = await readJson(path.join(CACHE, 'cdn', 'gacha-main.json')).catch(() => ({}));
  const GDIR = path.join(CACHE, 'cdn', 'gl', 'FFBE_GL/d3syu63yncawjw.cloudfront.net/lapis-static-prod/dlc_assets_prod/en/sd/static_banner/gacha/main');
  const lev = (a, b) => { const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; };
  let fromCdn = 0;
  const SDIR = path.join(GAME, 'assets', 'summons');
  for (const f of await fs.readdir(SDIR).catch(() => [])) if (f.startsWith('cdn-')) await fs.rm(path.join(SDIR, f)); // re-matched every build
  // how many unit names use each word: "esper" or "destruction" alone can't identify a banner
  const freq = new Map();
  for (const r of Object.values(unitIdx.rows)) for (const w of new Set(words(r[0]))) freq.set(w, (freq.get(w) || 0) + 1);
  for (const b of banners) {
    if (out[b.key] || b.art) continue;
    const want = [...b.words].filter(w => w.length >= 4);
    if (!want.length) continue;
    const perUnit = b.units.split(',').map(uid => words(unitIdx.rows[uid]?.[0] || '').filter(w => w.length >= 4)).filter(ws => ws.length);
    let pick = null;
    for (const [hash, o] of Object.entries(ocr)) {
      if (!o.created) continue;
      const days = (b.t - Date.parse(o.created)) / 864e5; // banners were drawn a few weeks before they opened
      if (days < -5 || days > 40) continue;
      const toks = (o.text || '').toLowerCase().replace(/[^a-z]+/g, ' ').split(' ').filter(t => t.length >= 4);
      const matched = new Set(want.filter(w => toks.some(t => t === w || (w.length >= 6 && lev(t, w) <= 1))));
      // proof it is this banner: one featured unit's full name, or a word rare among unit names
      const proof = perUnit.some(ws => ws.every(w => matched.has(w))) || [...matched].some(w => (freq.get(w) || 0) <= 3);
      if (!matched.size || !proof) continue;
      const score = matched.size / want.length * 10 - Math.abs(days - 14) / 30 + (o.h >= 200 ? 0.2 : 0);
      if (!pick || score > pick.score) pick = { hash, score, hit: matched.size };
    }
    if (!pick) continue;
    const name = `cdn-${pick.hash}.png`;
    await fs.mkdir(path.join(GAME, 'assets', 'summons'), { recursive: true });
    await fs.copyFile(path.join(GDIR, `${pick.hash}.png`), path.join(GAME, 'assets', 'summons', name));
    out[b.key] = { art: `assets/summons/${name}`, src: `Global content server banner ${pick.hash.slice(0, 8)} (matched by creation date and the unit names printed on it)` };
    fromCdn++;
  }
  log('summon art from the content-server dump', fromCdn);
  // Exvius Offline banners: same release date (+ the same featured units) as an official one
  const eo = await readJson(path.join(DATA, 'offline', 'banners-index.json')).catch(() => null);
  if (eo) {
    const ef = eo.fields;
    const official = Object.entries(sIdx.rows).map(([key, r]) => ({ key, date: r[f.indexOf('date')], server: r[f.indexOf('server')], icons: r[f.indexOf('icons')] || '', art: out[key]?.art || r[f.indexOf('art')] || null })).filter(b => b.art);
    for (const [id, r] of Object.entries(eo.rows)) {
      if (r[ef.indexOf('art')]) continue;
      const rel = r[ef.indexOf('release')], icons = (r[ef.indexOf('icons')] || '').split('|').filter(Boolean);
      if (!rel) continue;
      const same = official.filter(b => b.date === rel && b.server === 'GL');
      const hit = same.find(b => icons.some(i => b.icons.includes(i))) || (same.length === 1 ? same[0] : null);
      if (hit) out[`eo-${id}`] = { art: hit.art, src: `official banner ${hit.key}` };
    }
    // and the other way: an official banner with no art of its own takes the offline app's picture of the same
    // banner, when the dates match (either server) and they share at least one featured unit
    let fromOffline = 0;
    const allOfficial = Object.entries(sIdx.rows).map(([key, r]) => ({ key, name: r[0], date: r[f.indexOf('date')], icons: r[f.indexOf('icons')] || '', art: out[key]?.art || r[f.indexOf('art')] || null }));
    for (const b of allOfficial) {
      if (b.art) continue;
      const bIcons = b.icons.split('|').filter(Boolean);
      // the same date, and a shared featured unit or the offline banner's name inside the official one
      // ("Inherited Sorceress Power Rinoa Featured Summon" -> "Inherited Sorceress Power Rinoa & Ultimecia (FFVIII) featured summon");
      // the plain "Featured Summon" banner is preferred over its step-up twin
      const base = n => String(n).toLowerCase().replace(/s+(featured|seven-step|step-up|d+-step)[^]*$/, '').trim();
      const cands = Object.entries(eo.rows).filter(([, r]) => r[ef.indexOf('art')] && r[ef.indexOf('release')] === b.date
        && ((r[ef.indexOf('icons')] || '').split('|').some(i => i && bIcons.includes(i)) || (base(r[0]).length >= 8 && base(b.name).includes(base(r[0])))));
      const hit = cands.find(([, r]) => /featured summon/i.test(r[0])) || cands[0];
      if (hit) { out[b.key] = { art: hit[1][ef.indexOf('art')], src: `Exvius Offline's banner for the same summon (${hit[1][0]})` }; fromOffline++; }
    }
    log('official banners given the offline app\'s picture', fromOffline);
  }
  await writeJson(path.join(DATA, 'summon-art.json'), out);
  log('summon art: images matched', matched, '· official banners with art', Object.keys(out).filter(k => !k.startsWith('eo-')).length, '· offline banners filled', Object.keys(out).filter(k => k.startsWith('eo-')).length);
}

const cmd = path.basename(process.argv[1] || '') === 'ffbe-extras.mjs' ? process.argv[2] : null;
const run = { wiki: cmdWiki, art: cmdArt, build: cmdBuild }[cmd];
if (cmd && !run) { console.error('usage: node tools/ffbe-extras.mjs wiki|art|build'); process.exit(1); }
if (run) run().catch(e => { console.error(e); process.exit(1); });
