// ffbe-save.mjs: the data the save import and the Campaign page read (#/campaign, games/ffbe/save.js).
//
//   node tools/ffbe-save.mjs build   writes site/games/ffbe/data/save-map.json and data/campaign.json
//
// Run it LAST, after ffbe-units.mjs build (it reads each unit's forms) and ffbe-offline.mjs build (event links).
// save-map.json  "form id in a save" -> [unit id in this companion, form label]. A save names each copy by the
//                form it is at (100031007 = Rain -Neo Vision- at NV), the same ids the unit pages' Form switch uses.
// campaign.json  the story in game order (world > region > area > dungeon > mission, with each mission's
//                challenge count) and the event areas of the Dimensional Vortex, linked to event pages.
// Nothing here reads a save: saves are only ever read in the reader's browser.
import fs from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const CACHE = path.join(ROOT, 'tools', 'cache');
const DATA = path.join(ROOT, 'site', 'games', 'ffbe', 'data');
const CJK = /[぀-ヿ㐀-鿿＀-￯]/;
const readJson = async (p, d) => JSON.parse(await fs.readFile(p, 'utf8').catch(e => { if (d !== undefined) return JSON.stringify(d); throw e; }));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const dm = (s, f) => readJson(path.join(CACHE, 'datamine', s, `${f}.json`), {});

// worlds the Global data names as null, or that only Japan had (the Japanese name is kept beside it)
const WORLD_EN = { 7: 'Lapis 5th Season', 10: 'Story Events' };
const STORY_WORLDS = ['1', '3', '4', '5', '6', '7', '10']; // world 2 is the Dimensional Vortex (events)

async function cmdBuild() {
  /* ---------- form id -> unit + label ---------- */
  const idx = await readJson(path.join(DATA, 'units.json'));
  const units = {};
  let forms = 0;
  for (const uid of Object.keys(idx.rows)) {
    const u = await readJson(path.join(DATA, 'units', `${uid}.json`));
    for (const f of u.forms || []) if (!units[f.id]) { units[f.id] = [uid, f.label]; forms++; }
    if (!units[uid]) units[uid] = [uid, u.rarity];
  }
  // Ids a save can hold that the datamines never had (2026-12-07):
  //  - NV+ forms Exvius Offline adds: a unit id is family (7 digits) + variant + rarity, and variant 2 with rarity 7
  //    is the NV+ awakening (Eithne 401016507 -> 401016527). So <family>27 is the NV+ of the NV unit <family>07.
  //  - Japan-server ids of units that Global numbered differently (SeeD Elite Squall: JP 810001007 = GL 208002907):
  //    Exvius Offline names them (nv_vision_cards.json), and a same-named unit here takes them.
  let aliases = 0;
  const top = new Map();
  for (const uid of Object.keys(idx.rows)) { const r = idx.rows[uid]; top.set(uid, r[idx.fields.indexOf('maxRarity')]); }
  for (const [uid] of top) {
    if (!/^\d{7}07$/.test(uid)) continue;
    const plus = uid.slice(0, 7) + '27';
    if (!units[plus]) { units[plus] = [uid, 'NV+']; aliases++; }
  }
  const byName = new Map();
  for (const [uid, r] of Object.entries(idx.rows)) { const n = r[0]; if (!byName.has(n) || r[idx.fields.indexOf('server')] === 'GL') byName.set(n, uid); }
  const offDir = await fs.readdir(path.join(CACHE, 'offline')).catch(() => []);
  for (const dir of offDir) {
    const nvvc = await readJson(path.join(CACHE, 'offline', dir, 'source__server__nv_vision_cards.json'), null);
    for (const [id, x] of Object.entries(nvvc?.units || {})) {
      if (!/^\d{9}$/.test(id) || units[id] || !x?.unit_name) continue;
      const uid = byName.get(x.unit_name);
      if (!uid) continue;
      units[id] = [uid, 'NV']; aliases++;
      const plus = id.slice(0, 7) + '27';
      if (!units[plus]) { units[plus] = [uid, 'NV+']; aliases++; }
    }
    //  - Exvius Offline's own ids for late Japan units (891…/892…, e.g. the Revenge of the Lost Nation banners): each
    //    banner file's published_pickup_bindings says which original unit an id stands for (891000008 -> 100045607).
    //    Reported 2026-12-08: such copies were left out of My Box. (Ids no banner binds, like 891000010, have no
    //    public mapping: Exvius Offline generates them when it installs, so they stay "not in this companion".)
    for (const f of (await fs.readdir(path.join(CACHE, 'offline', dir)).catch(() => [])).filter(f => f.startsWith('source__server__summon__'))) {
      const b = await readJson(path.join(CACHE, 'offline', dir, f), null);
      for (const x of b?.published_pickup_bindings || []) {
        const id = String(x?.unit_id || ''), src = String(x?.source_unit_id || '');
        if (!/^\d{9}$/.test(id) || id === src || units[id] || !units[src]) continue;
        units[id] = units[src]; aliases++;
      }
    }
  }
  //  - Exvius Offline's own unit table names every one of its ids (58 rows, 2026-12-08). It sits decoded in its data
  //    pack "trust-reward-ids-r39" as static/mst_decoded/F_UNIT_MST.ndjson; tools/remote-zip.py fetches just that file by
  //    HTTP range requests into tools/cache/offline/packs/. Fields used (the game's obfuscated column names):
  //    3HriTp6B id · G4L0YIB2 English name · woghJa61 the id it awakens from (itself for an NV) · I3SKJ4q0 "1" for a
  //    Brave Shift form. So 891000008 KOG NV, 891000009 KOG Brave Shift NV, 891000010 KOG NV+ (awakens from 008),
  //    891000011 Brave Shift NV+. An earlier guess (id + 1 = NV+) was wrong for units with a Brave Shift.
  const mstText = await fs.readFile(path.join(CACHE, 'offline', 'packs', 'F_UNIT_MST-r39.ndjson'), 'utf8').catch(() => null);
  if (mstText) {
    const rows = mstText.split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
    const off = new Map(rows.filter(r => /^89\d{7}$/.test(r['3HriTp6B'])).map(r => [r['3HriTp6B'], { name: r.G4L0YIB2, from: r.woghJa61, shift: r.I3SKJ4q0 === '1' }]));
    const nameCol = 0;
    const shiftOfIdx = idx.shiftOf || {};
    // our units with that English name, the Brave Shift side or not, as the table says
    const byNameShift = (name, shift) => Object.entries(idx.rows).filter(([uid, r]) => r[nameCol] === name && !!shiftOfIdx[uid] === shift).map(([uid]) => uid);
    let named = 0;
    for (const [id, x] of off) {
      const nvId = x.from && off.has(x.from) ? x.from : id;
      const plus = nvId !== id;
      let uid = null;
      // an NV id a banner bound to its original unit (normal side) gives the unit straight away
      const bound = units[nvId] && !off.get(nvId)?.shift && !plus ? units[nvId][0] : null;
      if (bound) uid = bound;
      else {
        const c = byNameShift(x.name, x.shift);
        if (c.length === 1) uid = c[0];
        else if (c.length > 1) uid = c.find(u => /07$/.test(u)) || c[0];
      }
      if (!uid) continue;
      units[id] = [uid, plus ? 'NV+' : 'NV']; named++;
    }
    log('save-map: Exvius Offline unit table', off.size, 'own ids,', named, 'matched to units here');
  }
  // unit enhancements ("upgrades"): a save records each as old skill id -> new skill id. Name each new id and its step
  // (+1, +2: the order of the enhancements that share an old skill), for the Account page's "My units".
  // Upgrades chain: +1 turns the base skill into a new one, and +2 starts from +1's new skill. So the step of a new id
  // is one more than the step of its old id (0 for a base skill).
  const up = {}, oldOf = new Map(), nameOf = new Map();
  for (const s of ['jp', 'gl']) {
    for (const e of Object.values(await dm(s, 'enhancements'))) {
      if (!e?.skill_id_old || !e?.skill_id_new) continue;
      const n = String(e.skill_id_new);
      oldOf.set(n, String(e.skill_id_old));
      if (e.name && (!CJK.test(e.name) || !nameOf.has(n))) nameOf.set(n, e.name);
    }
  }
  const step = (id, seen = 0) => (oldOf.has(id) && seen < 10 ? 1 + step(oldOf.get(id), seen + 1) : 0);
  for (const [n, name] of nameOf) up[n] = [name, step(n)];
  await fs.writeFile(path.join(DATA, 'save-map.json'), JSON.stringify({ units, up }));
  log('save-map: upgrades named', Object.keys(up).length);
  log('save-map: forms', forms, '· units', Object.keys(idx.rows).length, '· aliases (NV+ and Japan ids)', aliases);

  /* ---------- the story ---------- */
  const W = { gl: await dm('gl', 'worlds'), jp: await dm('jp', 'worlds') };
  const Dn = { gl: await dm('gl', 'dungeons'), jp: await dm('jp', 'dungeons') };
  const M = { gl: await dm('gl', 'missions'), jp: await dm('jp', 'missions') };
  const nm = (gl, jp) => { const a = gl?.names?.[0], b = jp?.names?.[0]; return a && a !== 'null' ? a : b && b !== 'null' ? b : null; };
  const missionOf = id => M.gl[id] || M.jp[id] || null;
  const worlds = [];
  let nMissions = 0;
  for (const wid of STORY_WORLDS) {
    const gw = W.gl[wid], jw = W.jp[wid];
    if (!gw && !jw) continue;
    const regIds = [...new Set([...Object.keys(gw?.regions || {}), ...Object.keys(jw?.regions || {})])];
    const regions = [];
    for (const rid of regIds) {
      const gr = gw?.regions?.[rid], jr = jw?.regions?.[rid];
      const subIds = [...new Set([...Object.keys(gr?.subregions || {}), ...Object.keys(jr?.subregions || {})])];
      const subs = [];
      for (const sid of subIds) {
        const gs = gr?.subregions?.[sid], js = jr?.subregions?.[sid];
        const dIds = [...new Set([...Object.keys(gs?.dungeons || {}), ...Object.keys(js?.dungeons || {})])];
        const ds = [];
        for (const did of dIds) {
          const gd = Dn.gl[did], jd = Dn.jp[did];
          const mIds = [...new Set([...Object.keys(gd?.missions || {}), ...Object.keys(jd?.missions || {})])].sort();
          const ms = mIds.map(mid => {
            const m = missionOf(mid);
            const name = gd?.missions?.[mid] || jd?.missions?.[mid] || m?.name || `Mission ${mid}`;
            return [mid, name, m?.challenges?.length || 0, m?.type === 'EXPLORATION' ? 'x' : ''];
          });
          if (!ms.length) continue;
          nMissions += ms.length;
          ds.push([did, nm(gd, jd) || gs?.dungeons?.[did] || js?.dungeons?.[did] || `Dungeon ${did}`, ms]);
        }
        if (ds.length) subs.push({ id: sid, name: nm(gs, js) || ds[0][1], d: ds });
      }
      if (subs.length) regions.push({ id: rid, name: nm(gr, jr) || subs[0].name, subs });
    }
    const name = WORLD_EN[wid] || nm(gw, jw) || `World ${wid}`;
    const jpName = jw?.names?.[0] && CJK.test(jw.names[0]) ? jw.names[0] : null;
    if (regions.length) worlds.push({ id: wid, name, jpName, jpOnly: !gw, regions });
  }

  /* ---------- event areas (the Dimensional Vortex). A mission id is its dungeon id plus two digits; `dun` maps
     each event dungeon to its area (event mission ids come in 7 and 8 digits, so the area can't be sliced off) ---------- */
  const evIdx = await readJson(path.join(DATA, 'events-index.json'), { rows: {} });
  const evByTitle = new Map(Object.entries(evIdx.rows).map(([k, r]) => [String(r[0]).toLowerCase(), k]));
  const off = await readJson(path.join(DATA, 'offline', 'events.json'), { events: [] });
  const offByArea = new Map(off.events.map(e => [String(e.area), e]));
  const subsOf = s => new Map(Object.values(W[s]['2']?.regions || {}).flatMap(r => Object.entries(r.subregions || {})));
  const vSub = { gl: subsOf('gl'), jp: subsOf('jp') };
  const areas = {}, dun = {};
  for (const sid of new Set([...vSub.gl.keys(), ...vSub.jp.keys()])) {
    const gs = vSub.gl.get(sid), js = vSub.jp.get(sid);
    let n = 0, dname = null;
    for (const did of new Set([...Object.keys(gs?.dungeons || {}), ...Object.keys(js?.dungeons || {})])) {
      const d = Dn.gl[did] || Dn.jp[did];
      n += Object.keys(d?.missions || {}).length;
      dun[did] = sid;
      dname ??= nm(Dn.gl[did], Dn.jp[did]);
    }
    if (!n) continue;
    const o = offByArea.get(sid);
    // English first: the Global area name, then Exvius Offline's event name, then the dungeon's, then Japanese
    const en = [gs?.names?.[0], o?.name, dname].find(x => x && x !== 'null' && !CJK.test(x));
    const name = en || nm(gs, js) || `Area ${sid}`;
    const key = o?.key || evByTitle.get(String(name).toLowerCase()) || null;
    areas[sid] = [name, key, n];
  }
  const linked = Object.values(areas).filter(a => a[1]).length;
  await fs.writeFile(path.join(DATA, 'campaign.json'), JSON.stringify({ worlds, areas, dun }));
  log('campaign: worlds', worlds.length, '· story missions', nMissions, '· event areas', Object.keys(areas).length, `(${linked} linked to event pages)`);
}

const cmd = process.argv[2];
if (cmd === 'build') await cmdBuild();
else console.log('usage: node tools/ffbe-save.mjs build');
