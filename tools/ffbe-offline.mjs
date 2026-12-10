// ffbe-offline.mjs: the "Exvius Offline" view of the data (fan project by Elvlin,
// https://github.com/Elvlin/exvius-offline). Reads the summon list, pools, shops, bundles and
// event archive that the offline app's local server actually serves, pinned to one commit.
//
//   node tools/ffbe-offline.mjs fetch   download the pinned files into tools/cache/offline/<commit>/
//   node tools/ffbe-offline.mjs build   write site/games/ffbe/data/offline/*
//
// Exvius Offline data and files are used from the FFBE Offline repo, with the permission of its author (Elvlin),
// to help keep this companion's information up to date. Every page that uses them credits the project.
import fs from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const DATA = path.join(ROOT, 'site', 'games', 'ffbe', 'data');
const ASSETS = path.join(ROOT, 'site', 'games', 'ffbe', 'assets', 'offline');
const REPO = 'Elvlin/exvius-offline';
const COMMIT = process.env.EO_COMMIT || '34d997151f8c5cd7c66c8b66bf9efc045f18ba25'; // v0.1.93, data r39 (2026-11-29)
const CACHE = path.join(ROOT, 'tools', 'cache', 'offline', COMMIT.slice(0, 12));
const RAW = `https://raw.githubusercontent.com/${REPO}/${COMMIT}`;
const UA = 'ffbe-companion-data-build/1.0 (fan reference site; low request rate)';
const CJK = /[぀-ヿ㐀-鿿＀-￯]/;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const exists = p => fs.access(p).then(() => true, () => false);
const readJson = async p => JSON.parse(await fs.readFile(p, 'utf8'));
const writeJson = (p, o) => fs.writeFile(p, JSON.stringify(o));
const fmtN = n => Number(n || 0).toLocaleString('en-US');
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

async function get(url, { json = false, tries = 4 } = {}) {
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
const FILES = [
  'data/latest.json', 'release/notes-v0.1.93.md',
  'source/server/summon/index.json',
  'source/server/content/unit_name_repair.json', 'source/server/content/permanent_shops.json',
  'source/server/global_bundles.json', 'source/server/event_archive.json',
  // reward sources (added 2026-12-07)
  'source/server/content/field_harvests.json', 'source/server/content/field_treasures.json', 'source/server/content/clash_level_rewards.json',
  'source/server/login_calendar.json', 'source/server/content/trust_exchange.json', 'source/server/content/fortuna_rewards.json',
  'source/server/catchup_bonus.json', 'source/server/content/free_event_units.json',
];
const local = f => path.join(CACHE, f.replace(/\//g, '__'));

/* ============================== fetch ============================== */
async function cmdFetch() {
  await fs.mkdir(CACHE, { recursive: true });
  for (const f of FILES) {
    if (await exists(local(f))) continue;
    await fs.writeFile(local(f), await get(`${RAW}/${f}`));
    log('saved', f);
  }
  const index = await readJson(local('source/server/summon/index.json'));
  let n = 0;
  for (const b of index.banners) {
    const f = `source/server/summon/full/${b.id}.json`;
    if (await exists(local(f))) continue;
    const buf = await get(`${RAW}/${f}`);
    JSON.parse(buf.toString('utf8'));
    await fs.writeFile(local(f), buf);
    if (++n % 100 === 0) log('pools', n);
    await sleep(60);
  }
  log('pool files fetched', n);
  // the banner art that is in the repository (most art lives in the 21 GB data packs)
  const tree = await get(`https://api.github.com/repos/${REPO}/git/trees/${COMMIT}?recursive=1`, { json: true });
  const artFiles = new Map(tree.tree.filter(x => x.type === 'blob' && x.path.startsWith('source/server/assets/banner_art/')).map(x => [x.path.split('/').pop(), x.path]));
  await fs.mkdir(ASSETS, { recursive: true });
  const want = new Set(index.banners.map(b => b.art?.banner).filter(a => a && artFiles.has(a)));
  let a = 0;
  for (const name of want) {
    const out = path.join(ASSETS, name);
    if (await exists(out)) continue;
    await fs.writeFile(out, await get(`${RAW}/${encodeURI(artFiles.get(name))}`));
    a++;
    await sleep(60);
  }
  log('banner art', a, 'new of', want.size);
}

/* ============================== build ============================== */
async function cmdBuild() {
  const dm = f => readJson(path.join(ROOT, 'tools', 'cache', 'datamine', 'gl', `${f}.json`));
  const units = await dm('units');
  const latest = await readJson(local('data/latest.json'));
  const index = await readJson(local('source/server/summon/index.json'));
  const repair = await readJson(local('source/server/content/unit_name_repair.json'));
  const shops = await readJson(local('source/server/content/permanent_shops.json'));
  const bundles = await readJson(local('source/server/global_bundles.json'));
  const archive = await readJson(local('source/server/event_archive.json'));
  const itemIdx = await readJson(path.join(DATA, 'items.json'));
  const unitIdx = await readJson(path.join(DATA, 'units.json'));
  const evIdx = await readJson(path.join(DATA, 'events-index.json')).catch(() => ({ rows: {} }));

  // unit names and roots, as the offline server derives them from the original Global tables
  const unitOfEntry = {}, entryRarity = {};
  for (const [uid, u] of Object.entries(units)) { unitOfEntry[uid] = uid; for (const [eid, e] of Object.entries(u.entries || {})) { unitOfEntry[eid] = uid; entryRarity[eid] = e.rarity; } }
  // Japan-only units (late banners): used only to show a banner's featured unit icons, so pools are unchanged
  const jpUnitOfEntry = {};
  for (const [uid, u] of Object.entries(await readJson(path.join(ROOT, 'tools', 'cache', 'datamine', 'jp', 'units.json')).catch(() => ({})))) { jpUnitOfEntry[uid] = uid; for (const eid of Object.keys(u.entries || {})) jpUnitOfEntry[eid] = uid; }
  const label = {};
  for (const [k, v] of Object.entries(repair.labels || {})) label[k.replace('MST_UNIT_NAME_', '')] = v;
  const nameOf = id => {
    const uid = unitOfEntry[id] || id;
    const n = units[uid]?.name;
    if (n && !CJK.test(n)) return n;
    return label[id] || label[uid] || unitIdx.rows[uid]?.[0] || null;
  };
  const named = id => { const n = nameOf(id); return !!n && !CJK.test(n); };
  const roots = {};
  for (const [uid, u] of Object.entries(units)) if (named(uid)) (roots[u.rarity_min] ??= []).push(uid);
  for (const r of Object.keys(roots)) roots[r].sort();

  // the offline server's expand_pool(), reproduced: explicit lists pass through; tiers split their rate
  function expand(b) {
    const pool = b.pool;
    if (Array.isArray(pool)) return { rows: pool.filter(r => named(r.unit_id)).map(r => ({ unit: String(r.unit_id), rarity: r.rarity, rate: +r.rate })), approx: false };
    const cost = Array.isArray(b.cost) ? b.cost[0] : b.cost;
    const keepMaterials = cost && String(cost.kind) === 'friend_point';
    let tiers = pool?.tiers || [];
    const rateUp = (b.community?.unit_ids || []).map(String);
    if (rateUp.length && tiers.length && !tiers.some(t => t.featured)) {
      const top = tiers.reduce((a, t) => (+t.rarity > +a.rarity ? t : a));
      tiers = tiers.map(t => (t === top ? { ...t, featured: rateUp, featured_share: 0.5 } : t));
    }
    const out = [];
    let approx = false;
    for (const t of tiers) {
      const rate = Math.max(0, +t.rate || 0);
      if (rate <= 0) continue;
      const explicit = Array.isArray(t.units) && t.units.length > 0;
      if (!explicit) approx = true; // filled from the unit catalogue: per-unit share is our reconstruction
      let list = explicit ? t.units.map(String) : (roots[t.rarity] || []).filter(u => keepMaterials || !u.startsWith('9'));
      for (const f of (t.featured || []).map(String)) if (!list.includes(f)) list.push(f);
      if (!list.length) continue;
      const featured = (t.featured || []).map(String).filter(u => list.includes(u));
      if (featured.length) {
        const others = list.filter(u => !featured.includes(u));
        const share = others.length ? Math.min(1, Math.max(0, +(t.featured_share || 0))) : 1;
        for (const u of list) out.push({ unit: u, rarity: t.rarity, rate: featured.includes(u) ? rate * share / featured.length : rate * (1 - share) / others.length });
      } else {
        for (const u of list) out.push({ unit: u, rarity: t.rarity, rate: rate / list.length });
      }
    }
    return { rows: out.filter(r => named(r.unit)), approx };
  }
  const KIND = { 10: 'unit', 20: 'i', 21: 'e', 22: 'm', 23: 'i' };
  const itemKey = (kind, id) => { const p = KIND[kind]; if (!p || p === 'unit') return null; const k = `${p}${id}`; return itemIdx.rows[k] ? k : null; };
  const itemName = (kind, id, display) => display || (+kind === 30 ? 'Gil' : +kind === 31 ? 'Friend Points' : +kind === 50 ? 'Lapis' : itemIdx.rows[itemKey(kind, id)]?.[0] || `Item ${id}`);
  const costLabel = c => {
    if (!c) return 'Free';
    if (Array.isArray(c)) return c.map(costLabel).join(' or ');
    const k = String(c.kind);
    if (k === 'lapis') return `${Number(c.amount).toLocaleString('en-US')} Lapis`;
    if (k === 'friend_point') return `${Number(c.amount).toLocaleString('en-US')} Friend Points`;
    if (k === 'free') return 'Free';
    const id = c.item_id || c.id;
    return `${c.amount || 1} × ${itemIdx.rows[`i${id}`]?.[0] || `ticket ${id}`}`;
  };

  /* ---------- banners ---------- */
  const groups = index.groups.map(g => ({ id: g.id, label: g.label, ids: g.ids.map(String) }));
  const groupOf = {};
  for (const g of groups) for (const id of g.ids) (groupOf[id] ??= []).push(g.id);
  const TAB = { pay: 'Rare Summon', free: 'Standard Summon', limited: 'Limited Time' };
  const outDir = path.join(DATA, 'offline', 'banners');
  await fs.rm(outDir, { recursive: true, force: true });
  await fs.mkdir(outDir, { recursive: true });
  const artHere = new Set(await fs.readdir(ASSETS).catch(() => []));
  const packHere = new Set(await fs.readdir(path.join(ASSETS, 'summons')).catch(() => []));
  const bRows = {}, unitBanners = {}, itemBanners = {};
  let approxCount = 0;
  for (const ib of index.banners) {
    const full = await readJson(local(`source/server/summon/full/${ib.id}.json`)).catch(() => null);
    if (!full) continue;
    const b = { ...full, ...ib, pool: full.pool, reward_pool: full.reward_pool };
    let rows = [], approx = false, mixed = false;
    if (Array.isArray(b.reward_pool) && b.reward_pool.length) {
      mixed = true;
      const tot = b.reward_pool.reduce((s, r) => s + Math.max(0, +r.rate || 0), 0) || 1;
      rows = b.reward_pool.map(r => ({ kind: +r.kind, id: String(r.id), unit: +r.kind === 10 ? String(r.id) : null, count: r.count || 1, chance: Math.max(0, +r.rate || 0) / tot }));
    } else if (b.pool) {
      const e = expand(b);
      approx = e.approx;
      const tot = e.rows.reduce((s, r) => s + r.rate, 0) || 1;
      rows = e.rows.map(r => ({ kind: 10, id: r.unit, unit: r.unit, rarity: r.rarity, count: 1, chance: r.rate / tot }));
    }
    if (approx) approxCount++;
    rows.sort((a, c) => c.chance - a.chance);
    const out = rows.map(r => {
      const uid = r.unit ? unitOfEntry[r.unit] || r.unit : null;
      const ur = uid ? unitIdx.rows[uid] : null;
      return r.unit
        ? { t: 'u', uid: ur ? uid : null, name: nameOf(r.unit) || `Unit ${r.unit}`, icon: ur?.[7] || null, rarity: r.rarity ?? null, count: r.count, chance: r.chance }
        : { t: 'i', key: itemKey(r.kind, r.id), name: itemName(r.kind, r.id), icon: itemIdx.rows[itemKey(r.kind, r.id)]?.[4] || null, count: r.count, chance: r.chance };
    });
    const tab = TAB[b.tab] || (b.steps ? 'Rare Summon' : 'Limited Time');
    const preview = (b.preview_units || []).map(String);
    // the banner the repo ships (assets/offline/), else the same picture from the data packs, fetched with
    // remote-zip.py getmany and converted to WebP (assets/offline/summons/, see README)
    const packArt = b.art?.banner ? `${b.art.banner.replace(/\.(png|jpe?g)$/i, '')}.webp` : null;
    const art = b.art?.banner && artHere.has(b.art.banner) ? `assets/offline/${b.art.banner}` : packArt && packHere.has(packArt) ? `assets/offline/summons/${packArt}` : null;
    const costs = [{ label: costLabel(b.cost), draws: b.draws || 1 }];
    if (b.secondary_offer) costs.push({ label: costLabel(b.secondary_offer.cost), draws: b.secondary_offer.draws || 1 });
    const steps = (b.steps || []).map((s, i) => ({ step: i + 1, label: costLabel(s.cost), draws: s.draws || 1, guarantee: s.guarantee ? `${s.guarantee.count} × ${s.guarantee.rarity === 7 ? 'NV' : s.guarantee.rarity + '★'}+` : null }));
    const featured = preview.length ? preview : out.filter(r => r.t === 'u').slice(0, 3).map(r => r.uid).filter(Boolean);
    const fIcons = featured.map(id => unitIdx.rows[unitOfEntry[id] || id]?.[7] || unitIdx.rows[jpUnitOfEntry[id]]?.[7] || '').slice(0, 5);
    const g = groupOf[String(b.id)] || ['other'];
    bRows[b.id] = [b.name, tab, g.join(','), b.release || '', art, fIcons.join('|'), costs[0].label, approx ? 1 : 0, out.length, mixed ? 1 : 0];
    await fs.writeFile(path.join(outDir, `${b.id}.json`), JSON.stringify({
      id: String(b.id), name: b.name, tab, groups: g, release: b.release || null, art, costs, steps,
      dailyLimit: b.daily_limit || null, weeklyLimit: b.weekly_limit || null, purchaseLimit: b.purchase_limit || null, lapLimit: b.lap_limit || null,
      rateNotice: b.rate_notice || null, notes: full.notes || null, provenance: b.provenance || null, source: b.source || null,
      approx, mixed, featured: featured.map(id => ({ uid: unitIdx.rows[unitOfEntry[id] || id] ? unitOfEntry[id] || id : null, name: nameOf(id) })),
      pool: out,
    }));
    // reverse maps: best chance per unit / item
    const seenU = new Set();
    for (const r of out) {
      if (r.t === 'u' && r.uid && !seenU.has(r.uid)) { seenU.add(r.uid); (unitBanners[r.uid] ??= []).push([String(b.id), r.chance]); }
      if (r.t === 'i' && r.key) (itemBanners[r.key] ??= []).push([String(b.id), r.chance, r.count]);
    }
  }
  for (const k of Object.keys(unitBanners)) unitBanners[k] = unitBanners[k].sort((a, c) => c[1] - a[1]).slice(0, 25);
  log('offline banners', Object.keys(bRows).length, '· approximate tier pools', approxCount, '· units reachable', Object.keys(unitBanners).length);

  /* ---------- shops, bundles ---------- */
  const itemSrc = {};
  const add = (k, kind, v) => { if (!k) return; ((itemSrc[k] ??= {})[kind] ??= []).push(v); };
  for (const s of shops.shops || []) {
    const cur = s.currency ? itemKey(s.currency[0], s.currency[1]) : null;
    for (const p of s.products || []) {
      const [kind, id, count] = String(p.reward).split(':');
      add(itemKey(kind, id), 'shops', { shop: s.name, currency: cur, currencyName: cur ? itemIdx.rows[cur][0] : null, price: p.price, limit: p.limit ?? null, count: +count || 1, resetMonths: s.reset_months || null });
    }
  }
  // serve_lapis_shop(): a cash price becomes Lapis at the base pack's rate, 120 Lapis per $0.99,
  // rounded up. ceil(cents * 120 / 99) in integers so the rounding matches the app exactly.
  const bundleRows = [];
  const lapisFor = usd => { const cents = Math.round(Number(usd) * 100); return Math.floor((cents * 120 + 98) / 99); };
  for (const bd of bundles.bundles || []) {
    const contents = (bd.contents || []).map(c => { const [kind, id, count] = String(c).split(':'); return { key: itemKey(kind, id), name: itemName(kind, id), count: +count || 1, kind: +kind }; });
    let price, currency;
    if (bd.usd != null) { price = lapisFor(bd.usd); currency = 'Lapis'; }
    else if (bd.gil != null) { price = +bd.gil; currency = 'Gil'; }
    else { price = +bd.lapis; currency = 'Lapis'; }
    const lapisInside = contents.filter(c => c.kind === 50).reduce((s, c) => s + c.count, 0);
    if (currency === 'Lapis' && bd.usd != null) price = Math.max(price, lapisInside); // never cheaper than the Lapis it contains
    bundleRows.push({ name: bd.name, price, currency, usd: bd.usd ?? null, limit: bd.limit ?? null, contents });
    for (const c of contents) add(c.key, 'bundles', { bundle: bd.name, price, currency, count: c.count, limit: bd.limit ?? null });
  }
  bundleRows.push({ name: '2,000 Friend Points', price: 100, currency: 'Lapis', usd: null, limit: null, contents: [{ key: null, name: 'Friend Points', count: 2000, kind: 51 }], note: 'Offline-only offer' });
  for (const [k, list] of Object.entries(itemBanners)) itemSrc[k] = { ...(itemSrc[k] || {}), banners: list.sort((a, c) => c[1] - a[1]).slice(0, 20) };

  /* ---------- every other way the offline server gives things out ----------
     Rows are [type, where, detail, count]; units go to unit-sources.json, everything else to item-sources "more".
     Reward strings are kind:id:count (10 unit form, 20 item, 21 equipment, 22 materia, 23 important item, 27 vision card). */
  const unitSrc = {};
  const opt = async f => readJson(local(f)).catch(() => null);
  const seenMore = new Set();
  const give = (kind, id, row) => {
    const sig = `${kind}:${id}:${row.join('|')}`;
    if (seenMore.has(sig)) return;
    seenMore.add(sig);
    if (+kind === 10) { const uid = unitOfEntry[String(id)]; if (uid && unitIdx.rows[uid]) (unitSrc[uid] ??= []).push(row.slice(0, 3)); return; }
    add(itemKey(kind, id), 'more', row);
  };
  const parse = s => String(s || '').split(',').map(x => x.split(':')).filter(x => x.length >= 2).map(([k, id, n]) => ({ kind: +k, id, n: +n || 1 }));
  const dun = { ...(await readJson(path.join(ROOT, 'tools', 'cache', 'datamine', 'jp', 'dungeons.json')).catch(() => ({}))), ...(await readJson(path.join(ROOT, 'tools', 'cache', 'datamine', 'gl', 'dungeons.json')).catch(() => ({}))) };
  const pageOf = url => { try { const u = new URL(url); return decodeURIComponent(u.pathname.split('/wiki/')[1] || '').replace(/_/g, ' ') + (u.hash ? ` (${decodeURIComponent(u.hash.slice(1)).replace(/_/g, ' ')})` : ''); } catch { return null; } };
  const counts = {};
  const tally = t => (counts[t] = (counts[t] || 0) + 1);
  // exploration collection points: the pool each mission's points draw from
  const harvest = await opt('source/server/content/field_harvests.json');
  for (const [mid, m] of Object.entries(harvest?.missions || {})) {
    const total = (m.pool || []).reduce((s, x) => s + (x.weight || 0), 0);
    for (const x of m.pool || []) { give(x.kind, x.id, ['Exploration', m.name || `Mission ${mid}`, total ? `collection points · ${(100 * x.weight / total).toFixed(1)}% per draw` : 'collection points', x.count || 1]); tally('harvest'); }
  }
  // treasure chests on town and exploration maps
  const treasure = await opt('source/server/content/field_treasures.json');
  for (const t of Object.values(treasure?.treasures || {})) {
    const r = String((t.resources || [])[0] || '');
    const d = r.length === 9 ? dun[r.slice(0, 5)] : null;
    const where = (t.source && pageOf(t.source)) || d?.names?.[0] || 'A town or field map';
    for (const x of parse(t.rewards)) { give(x.kind, x.id, ['Treasure chest', where, '', x.n]); tally('treasure'); }
  }
  // Clash of Wills level rewards, one row per season with the levels that give it
  const clash = await opt('source/server/content/clash_level_rewards.json');
  for (const s of Object.values(clash?.seasons || {})) {
    const by = new Map();
    for (const [lv, l] of Object.entries(s.levels || {})) for (const x of l.rewards || []) { const k = `${x.kind}:${x.id}`; const e = by.get(k) || { x, lv: [], n: 0 }; e.lv.push(+lv); e.n += x.count || 1; by.set(k, e); }
    for (const { x, lv, n } of by.values()) { give(x.kind, x.id, ['Clash of Wills', s.name, `level ${lv.length > 3 ? `${lv[0]}–${lv[lv.length - 1]} (${lv.length} levels)` : lv.join(', ')}`, n]); tally('clash'); }
  }
  // the daily login calendar, one row per month
  const login = await opt('source/server/login_calendar.json');
  for (const [month, m] of Object.entries(login?.months || {})) {
    const by = new Map();
    for (const [day, x] of Object.entries(m.days || {})) { const k = `${x.type}:${x.id}`; const e = by.get(k) || { x, days: [], n: 0 }; e.days.push(+day); e.n += x.count || 1; by.set(k, e); }
    for (const { x, days, n } of by.values()) { give(x.type, x.id, ['Login reward', month.replace('-', ' '), `day ${days.join(', ')}`, n]); tally('login'); }
  }
  // the Trust Coin exchange (field names are the server's obfuscated keys)
  const trust = await opt('source/server/content/trust_exchange.json');
  for (const r of trust?.rows || []) for (const x of parse(r['7iJpH5zZ'])) { give(x.kind, x.id, ['Trust Coin shop', 'Trust Coin Exchange', `${fmtN(r.Yc8Mm6y7)} Trust Coins${r.Hp54A9JM ? ` · limit ${r.Hp54A9JM}` : ''}`, x.n]); tally('trust'); }
  // Fortuna rewards (Clash of Wills), chance within each echelon
  const fortuna = await opt('source/server/content/fortuna_rewards.json');
  for (const [tier, list] of Object.entries(fortuna?.tiers || {})) {
    const total = list.reduce((s, x) => s + (x.weight || 0), 0);
    for (const r of list) for (const x of parse(r.reward)) { give(x.kind, x.id, ['Fortuna', `Echelon ${tier}`, total ? `${(100 * r.weight / total).toFixed(2)}% per draw` : '', x.n]); tally('fortuna'); }
  }
  // login-streak (catch-up) ladder
  const catchup = await opt('source/server/catchup_bonus.json');
  for (const t of catchup?.total_ladder?.tiers || []) for (const x of t.items || []) { give(x.kind, x.id, ['Login streak', `${t.days} days logged in`, '', x.count || 1]); tally('catchup'); }
  // units the offline app hands out free (one claimable copy each)
  const free = await opt('source/server/content/free_event_units.json');
  for (const u of free?.units || []) { give(10, u.unit, ['Free unit', u.acquisition || 'Reward', 'one copy can be claimed from the mailbox']); tally('free'); }
  // permanent shops can also sell units
  for (const s of shops.shops || []) for (const p of s.products || []) { const [kind, id] = String(p.reward).split(':'); if (+kind === 10) give(10, id, ['Shop', s.name, `${fmtN(p.price)} ${s.currency ? itemName(s.currency[0], s.currency[1]) : ''}`.trim()]); }
  log('offline sources:', Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(' · '), '· units with non-summon sources', Object.keys(unitSrc).length);

  /* ---------- events: what the Vortex archive serves ---------- */
  const slug = s => s.toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').slice(0, 90);
  const evKeys = new Set(Object.keys(evIdx.rows));
  const evArtHere = new Set(await fs.readdir(path.join(ROOT, 'site', 'games', 'ffbe', 'assets', 'offline', 'events')).catch(() => []));
  const events = (archive.events || []).map(e => {
    const s = slug(e.name || e.banner_title || '');
    const key = evKeys.has(s) ? s : evKeys.has(`${s}--jp`) ? `${s}--jp` : null;
    const out = { area: e.area, name: e.name, group: e.group || 'other', release: e.release || null, kind: e.kind || null, collab: e.collaboration || null, key };
    // an event with no page of ours gets its own offline page: the Vortex banner (fetched from the data packs with
    // tools/remote-zip.py getmany, see README) and the rewards the offline app records for it
    if (!key) {
      if (evArtHere.has(`event_${e.area}.webp`)) out.art = `assets/offline/events/event_${e.area}.webp`;
      const items = Object.entries(itemSrc).flatMap(([k, v]) => (v.more || []).filter(r => r[1] === e.name).map(r => [k, r[0], r[3] || 1]));
      const units = Object.entries(unitSrc).flatMap(([u, v]) => v.filter(r => r[1] === e.name).map(r => [u, r[0]]));
      if (items.length) out.items = items;
      if (units.length) out.units = units;
      if (e.source_page) out.source = e.source_page;
    }
    return out;
  });
  const evGroups = [...new Set(events.map(e => e.group))];

  await fs.mkdir(path.join(DATA, 'offline'), { recursive: true });
  await writeJson(path.join(DATA, 'offline', 'banners-index.json'), { fields: ['name', 'tab', 'groups', 'release', 'art', 'icons', 'cost', 'approx', 'size', 'mixed'], rows: bRows });
  await writeJson(path.join(DATA, 'offline', 'unit-banners.json'), unitBanners);
  await writeJson(path.join(DATA, 'offline', 'item-sources.json'), itemSrc);
  await writeJson(path.join(DATA, 'offline', 'unit-sources.json'), unitSrc);
  await writeJson(path.join(DATA, 'offline', 'bundles.json'), bundleRows);
  await writeJson(path.join(DATA, 'offline', 'events.json'), { groups: evGroups, events });
  await writeJson(path.join(DATA, 'offline', 'meta.json'), {
    project: 'Exvius Offline', author: 'Elvlin', repo: `https://github.com/${REPO}`, commit: COMMIT, commitDate: '2026-11-29',
    appVersion: 'v0.1.93', dataRevision: latest.revision, dataVersion: latest.version, license: 'Exvius Offline data and files are used from the FFBE Offline repo, with the permission of its author',
    groups: groups.map(g => ({ id: g.id, label: g.label, count: g.ids.length })),
    rules: [
      'Lapis rewards for quest missions pay out again every time you replay the stage and meet the objective. Other first-clear rewards stay one-time.',
      'You choose the summon banners: the Summon menu groups every banner by Permanent, Season 1 to 4 and Collab.',
      'Every event is always available from the Vortex filter (All events, Permanent, Season 1 to 4, Collab, Other events).',
      'Raids are adjusted for solo play: shared raid progress is scaled to one player; bosses and personal point targets are unchanged.',
      'Former cash bundles cost Lapis, and there is a 2,000 Friend Points bundle for 100 Lapis. Daily login rewards use your local date.',
    ],
    counts: { banners: Object.keys(bRows).length, approx: approxCount, units: Object.keys(unitBanners).length, events: events.length, bundles: bundleRows.length, shops: (shops.shops || []).length },
  });
  log('items with offline sources', Object.keys(itemSrc).length, '· events', events.length, '(matched', events.filter(e => e.key).length + ')', '· bundles', bundleRows.length);
}

const cmd = path.basename(process.argv[1] || '') === 'ffbe-offline.mjs' ? process.argv[2] : null;
const run = { fetch: cmdFetch, build: cmdBuild }[cmd];
if (cmd && !run) { console.error('usage: node tools/ffbe-offline.mjs fetch|build'); process.exit(1); }
if (run) run().catch(e => { console.error(e); process.exit(1); });
