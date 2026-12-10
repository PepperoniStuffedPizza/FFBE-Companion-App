// games/ffbe/save.js: reads an Exvius Offline save export for the engine's save import (app/save.js).
// Exvius Offline (github.com/Elvlin/exvius-offline) exports a save as a zip: manifest.json ("exvius-save-1"),
// campaign.json (the whole account) and a client/ folder (login, device and settings files).
// Only manifest.json and campaign.json are read. The client/ files are never opened, and nothing is sent anywhere.
//
// Verification: the export's manifest records the exact length and SHA-256 of campaign.json. A file is accepted
// only when both match, so a damaged, edited or substituted campaign.json is refused, as is a campaign.json on
// its own (there is nothing to check it against). Then every field taken is checked for type, shape and range;
// anything unexpected is dropped, never interpreted.

// the files the engine should hand over (matched by name, top level of the zip or folder)
export const wants = ['campaign.json', 'manifest.json'];

const ID = /^\d{1,12}$/;
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const arr = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);
const num = (v, max = 1e15) => (Number.isFinite(+v) ? Math.max(0, Math.min(max, Math.floor(+v))) : 0);
const idOf = v => { const s = typeof v === 'number' ? String(v) : v; return typeof s === 'string' && ID.test(s) ? s : null; };
// copy (instance) ids are longer: 13 digits in real saves, e.g. 1796188352325
const instOf = v => { const s = typeof v === 'number' ? String(v) : v; return typeof s === 'string' && /^\d{1,20}$/.test(s) ? s : null; };
const json = (bytes, what) => {
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { throw new Error(`${what} is not text: this is not a save file.`); }
  if (!/^\s*\{/.test(text)) throw new Error(`${what} is not a save file.`);
  try { return JSON.parse(text); } catch { throw new Error(`${what} is not readable JSON: the file is damaged.`); }
};

// files: Map(name -> Uint8Array). map: data/save-map.json. tools: { sha256 }. Returns the engine's account shape.
export async function parse(files, map, tools) {
  const camp = files.get('campaign.json'), man = files.get('manifest.json');
  if (!camp) throw new Error('There is no campaign.json in it. Choose the .zip that Exvius Offline exported, or the folder you unzipped it into.');
  if (!man) throw new Error('This campaign.json has no manifest.json with it, so it can\'t be verified. Choose the .zip that Exvius Offline exported, or the whole folder you unzipped it into.');

  /* ---------- verify the export ---------- */
  const m = json(man, 'manifest.json');
  if (m.game !== 'exvius.offline' || m.format !== 'exvius-save-1') throw new Error('This is not an Exvius Offline save export (its manifest names a different game or format).');
  const entry = isObj(m.entries) ? m.entries['campaign.json'] : null;
  if (!isObj(entry) || !Number.isInteger(entry.length) || typeof entry.sha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(entry.sha256)) throw new Error('The save\'s manifest has no checksum for campaign.json, so it can\'t be verified.');
  if (camp.length !== entry.length) throw new Error('campaign.json is not the file this export was made with (its size differs). It may be damaged or edited.');
  if ((await tools.sha256(camp)).toLowerCase() !== entry.sha256.toLowerCase()) throw new Error('campaign.json does not match its export checksum: it was changed after it was exported, or it is damaged.');

  const s = json(camp, 'campaign.json');
  if (!Array.isArray(s.roster) || !isObj(s.progress)) throw new Error('campaign.json does not look like an Exvius Offline save (no unit roster or story progress).');
  if (s.roster.length > 20000 || (Array.isArray(s.vision_cards) && s.vision_cards.length > 20000)) throw new Error('This save holds far more than any real account could.');

  const U = map?.units || {};
  const isNV = f => f === 'NV' || f === 'NV+';
  const known = id => (Object.prototype.hasOwnProperty.call(U, id) ? U[id] : null);

  /* ---------- units: one copy per roster entry, at the form it is at ---------- */
  const units = [], unknown = new Map(), byInstance = new Map(), unknownInst = new Map(), owned = [];
  // vision cards are equipped by their copy id (user_vc_id); the card itself is vc_id
  const vcOfCopy = new Map(arr(s.vision_cards, 20000).filter(isObj).map(v => [instOf(v.user_vc_id), idOf(v.vc_id)]).filter(([a, b]) => a && b));
  const subl = isObj(s.exvius_sublimation) && isObj(s.exvius_sublimation.skills) ? s.exvius_sublimation.skills : {};
  const gear = o => { const r = {}; if (isObj(o)) for (const [k, v] of Object.entries(o)) { const id = idOf(String(v)); if (/^[1-6]$/.test(k) && id && id !== '0') r[k] = id; } return r; };
  const ids = a => arr(a, 6).map(v => idOf(String(v))).filter(v => v && v !== '0');
  const six = a => { const v = arr(a, 6).map(x => num(x, 99999)); return v.some(Boolean) ? v : null; };
  for (const r of s.roster) {
    if (!isObj(r) || r.guest) continue;
    const mid = idOf(r.master_id);
    if (!mid) continue;
    const hit = known(mid);
    if (!hit) { unknown.set(mid, (unknown.get(mid) || 0) + 1); const i = instOf(r.instance_id); if (i) unknownInst.set(i, mid); continue; }
    // fid: the exact form id in the save (which star form, NV or NV+), so the party view can show that version
    const c = { uid: hit[0], f: hit[1], fid: mid };
    const ex = num(r.nv_ex_level, 3);
    if (isNV(c.f) && ex) c.ex = ex;
    units.push(c);
    const inst = instOf(r.instance_id);
    if (inst) byInstance.set(inst, c);
    // this copy's own details, for the Account page's "My units" (only what is set is kept)
    const o = { iid: inst, uid: c.uid, f: c.f, fid: mid, lv: num(r.level, 999), lb: num(r.lb_level, 99) };
    if (c.ex) o.ex = c.ex;
    const tr = arr(r.affinity_points, 2).map(x => num(x, 1000));
    if (tr.some(Boolean)) o.tr = tr;
    const pots = six(r.stat_pots), doors = six(r.stat_doors);
    if (pots) o.pots = pots;
    if (doors) o.doors = doors;
    const eq = gear(r.equipment), seq = gear(r.shift_equipment), mat = ids(r.materia), smat = ids(r.shift_materia);
    if (Object.keys(eq).length) o.eq = eq;
    if (Object.keys(seq).length) o.seq = seq;
    if (mat.length) o.mat = mat;
    if (smat.length) o.smat = smat;
    const vc = vcOfCopy.get(instOf(r.vision_card));
    if (vc) o.vc = vc;
    const sb = inst && isObj(subl[inst]) ? Object.entries(subl[inst]).map(([a, b]) => [idOf(a), idOf(String(b))]).filter(([a, b]) => a && b) : [];
    if (sb.length) o.up = sb.slice(0, 40);
    if (r.favourite) o.fav = 1;
    owned.push(o);
  }

  /* ---------- vision cards (one entry per copy) and espers ---------- */
  const vcs = new Map();
  for (const v of arr(s.vision_cards, 20000)) { const id = isObj(v) ? idOf(v.vc_id) : null; if (id) vcs.set(id, (vcs.get(id) || 0) + 1); }
  const espers = arr(s.beasts, 100).filter(isObj).map(b => ({ id: idOf(b.esper_id), rank: num(b.rarity, 9), level: num(b.level, 999) })).filter(b => b.id);

  /* ---------- parties: the main decks, in slot order ---------- */
  const party = isObj(s.party) ? s.party : {};
  // the esper set on each party slot (beast_decks: deck -> five esper ids, 0 = none)
  const beasts = isObj(s.beast_decks) ? s.beast_decks : {};
  const parties = arr(party.decks, 20).filter(isObj).map(d => {
    const bd = arr(beasts[String(d.id)], 6);
    const members = arr(d.members, 6).filter(isObj).sort((a, b) => num(a.disp_order, 99) - num(b.disp_order, 99))
      .map(x => {
        const inst = instOf(x.instance_id);
        const m = inst && byInstance.get(inst) ? { ...byInstance.get(inst), iid: inst } : (inst && inst !== '0' ? { missing: true, fid: unknownInst.get(inst) || null } : null);
        const es = idOf(String(bd[num(x.disp_order, 9)] ?? 0));
        if (m && es && es !== '0') m.esper = es;
        return m;
      });
    return { name: typeof d.name === 'string' ? d.name : `Party ${num(d.id, 99) + 1}`, active: d.id === party.active_deck, members };
  }).filter(p => p.members.some(Boolean));

  /* ---------- story and event progress ---------- */
  const cleared = new Set(arr(s.progress.cleared_missions, 200000).map(idOf).filter(Boolean));
  const ch = {};
  const chal = isObj(s.progress.cleared_challenges) ? s.progress.cleared_challenges : {};
  for (const [mid, list] of Object.entries(chal).slice(0, 200000)) {
    if (!ID.test(mid)) continue;
    cleared.add(mid); // a challenge is only won by clearing the mission
    // a challenge id is the mission id plus its number: 11101010 = mission 1110101, challenge 0
    const idx = arr(list, 16).map(idOf).filter(c => c && c.startsWith(mid) && c.length - mid.length <= 2).map(c => +c.slice(mid.length));
    if (idx.length) ch[mid] = [...new Set(idx)].sort((a, b) => a - b);
  }

  /* ---------- lifetime records: only the TOTAL_ and MAX_ counters, as numbers ---------- */
  const counters = {};
  const qc = isObj(s.quest_progress) && isObj(s.quest_progress.counters) ? s.quest_progress.counters : {};
  for (const [k, v] of Object.entries(qc).slice(0, 5000)) if (/^(TOTAL|MAX)_[A-Z0-9_]{1,60}$/.test(k) && Number.isFinite(+v)) counters[k] = num(v);

  const cur = isObj(s.currencies) ? s.currencies : {};
  return {
    source: 'Exvius Offline',
    verified: true,
    format: m.format,
    build: isObj(s.meta) && typeof s.meta.client_build === 'string' ? s.meta.client_build : null,
    exportedAt: typeof m.exported_at === 'string' ? m.exported_at : null,
    profile: {
      // The profile name the player gave the save in Exvius Offline (manifest profile_name, else source_slot) comes
      // first: the game's own handle_name stays "Rain" (the story hero's default) for players who never changed it,
      // so every imported account read "Rain's account" (reported 2026-12-08). handle_name is only the fallback.
      name: [m.profile_name, m.source_slot, isObj(s.identity) ? s.identity.handle_name : null].find(x => typeof x === 'string' && x.trim()) || null,
      rank: isObj(s.rank) ? num(s.rank.level, 9999) || null : null,
      gil: num(cur.gil),
      lapis: num(cur.lapis_free) + num(cur.lapis_paid),
    },
    units, owned, unknownUnits: [...unknown].slice(0, 500).map(([id, n]) => ({ id, n })),
    vcs: Object.fromEntries(vcs), espers, parties,
    cleared: { m: [...cleared].sort(), c: ch },
    counters,
    trophies: isObj(s.exvius_trophy) ? arr(s.exvius_trophy.claimed, 100000).length : 0,
  };
}
