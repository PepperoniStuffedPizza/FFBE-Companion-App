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

/* =========================================================
   Export: write a Team Builder party back into the save (#/team, Equipment and abilities)
   =========================================================
   The rules below are Exvius Offline's own, read from its source (github.com/Elvlin/exvius-offline):
   - roster rows: equipment is { "1": right hand, "2": left hand, "3": head, "4": body, "5", "6": accessories },
     "0" = empty; materia is a list as long as the unit's materia slots (left as long as it is).
   - owned equipment = the larger of the inventory.equipment count and the number of roster units wearing it
     (player_state.equip_item_rows); owned materia = the inventory.items row of type 22 (materia_rows). Its equip
     action refuses more wearers than copies, and before changing gear it first writes the worn copies into
     inventory.equipment (_retain_owned_equipment) so none is lost: the export does the same.
   - a deck holds at most 5 members (disp_order 0-4, member_type 0 = the leader, 1 = the others: what the game writes, one 0 per party); the friend is never stored.
   - on load, an equipment id missing from its F_EQUIP_ITEM_MST makes it refuse the whole save, so items are only
     ever added from data/eo-items.json (its own lists). */
const SLOT_NO = { R: '1', L: '2', Head: '3', Body: '4', A1: '5', A2: '6' };
export const MATERIA_SLOTS = ['M1', 'M2', 'M3', 'M4'];
const worn = (r, shiftToo = true) => [...Object.values(isObj(r.equipment) ? r.equipment : {}), ...(shiftToo ? Object.values(isObj(r.shift_equipment) ? r.shift_equipment : {}) : [])].map(String).filter(v => v && v !== '0');
const wornM = (r, shiftToo = true) => [...arr(r.materia, 6), ...(shiftToo ? arr(r.shift_materia, 6) : [])].map(String).filter(v => v && v !== '0');
const bump = (m, k, n = 1) => m.set(k, (m.get(k) || 0) + n);

// the save, read for an export: copies (instance id, unit, form, level, materia slots), decks and what is owned.
// s = the parsed campaign.json (parse() has already verified it); map = data/save-map.json
export function exportView(s, map) {
  const U = map?.units || {};
  const copies = arr(s.roster, 20000).filter(r => isObj(r) && !r.guest && instOf(r.instance_id) && U[idOf(r.master_id)])
    .map(r => ({ iid: instOf(r.instance_id), uid: U[idOf(r.master_id)][0], f: U[idOf(r.master_id)][1], lv: num(r.level, 999), slots: arr(r.materia, 6).length }));
  const decks = arr(s.party?.decks, 20).filter(isObj).map(d => ({ id: num(d.id, 99), name: typeof d.name === 'string' ? d.name.slice(0, 40) : `Party ${num(d.id, 99) + 1}`, n: arr(d.members, 6).length }));
  return { copies, decks, profile: isObj(s.identity) ? s.identity.handle_name : null };
}
// what the party may wear: every owned copy (keys 'e<id>' / 'm<id>' as the app's gear data names them), less the copies
// units outside the party keep wearing (and the party's own Brave Shift forms, which the export leaves alone)
export function freeStock(s, partyIids) {
  const inParty = new Set(partyIids), wearers = new Map(), out = new Map();
  for (const r of arr(s.roster, 20000)) if (isObj(r)) for (const id of worn(r)) bump(wearers, id);
  for (const e of arr(s.inventory?.equipment, 20000)) if (isObj(e) && idOf(String(e.item_id))) { const id = String(e.item_id); wearers.set(id, Math.max(wearers.get(id) || 0, num(e.count, 1e6))); }
  for (const [id, n] of wearers) out.set(`e${id}`, n);
  for (const e of arr(s.inventory?.items, 50000)) if (isObj(e) && String(e.item_type) === '22' && idOf(String(e.item_id))) bump(out, `m${e.item_id}`, num(e.count, 1e6));
  for (const r of arr(s.roster, 20000)) {
    if (!isObj(r)) continue;
    const mine = inParty.has(instOf(r.instance_id));
    for (const id of mine ? worn({ shift_equipment: r.shift_equipment }) : worn(r)) bump(out, `e${id}`, -1);
    for (const id of mine ? arr(r.shift_materia, 6).map(String).filter(v => v && v !== '0') : wornM(r)) bump(out, `m${id}`, -1);
  }
  return out;
}
// write the plan into s (a copy is made): plan = { deck, lead (index of the leader in members, default 0), members:
// [{ iid, set: { R: 'e…', …, M1: 'm…' } }], add: { 'e…'|'m…': n } }. Returns the new state.
export function writeParty(s0, plan) {
  const s = structuredClone(s0);
  const inv = s.inventory;
  inv.equipment = Array.isArray(inv.equipment) ? inv.equipment : [];
  inv.items = Array.isArray(inv.items) ? inv.items : [];
  // 1. worn equipment copies into inventory.equipment first (Exvius Offline's _retain_owned_equipment)
  const wearers = new Map();
  for (const r of s.roster) if (isObj(r)) for (const id of worn(r)) bump(wearers, id);
  const eqRow = id => inv.equipment.find(e => String(e.item_id) === id);
  for (const [id, n] of wearers) { const row = eqRow(id); if (row) row.count = Math.max(num(row.count, 1e6), n); else inv.equipment.push({ item_id: +id, count: n }); }
  // 2. the copies the player chose to add
  for (const [key, n] of Object.entries(plan.add || {})) {
    const id = key.slice(1);
    if (!(n > 0) || !ID.test(id)) continue;
    if (key[0] === 'e') { const row = eqRow(id); if (row) row.count = num(row.count, 1e6) + n; else inv.equipment.push({ item_id: +id, count: n }); }
    else { const row = inv.items.find(e => String(e.item_type) === '22' && String(e.item_id) === id); if (row) row.count = num(row.count, 1e6) + n; else inv.items.push({ item_type: 22, item_id: +id, count: n }); }
  }
  // 3. each member's gear
  const byIid = new Map(s.roster.filter(isObj).map(r => [String(r.instance_id), r]));
  for (const m of plan.members) {
    const r = byIid.get(m.iid);
    if (!r) throw new Error('A unit of the party is no longer in this save.');
    r.equipment = Object.fromEntries(Object.entries(SLOT_NO).map(([k, n]) => [n, m.set[k] ? m.set[k].slice(1) : '0']));
    // m.slots: the slots of the copy's form in the game (planGear / formSlots). Exvius Offline keeps a unit's materia list as it
    // was when it awakens, so a Garland awakened from 5★ (no slots) to 6★ (4) has [] in the save; the game reads the count
    // from the form and shows 4 empty slots. The list is written as long as the form's slots, the shape a new copy gets
    // (["0"] × slots), and never shorter than it was (reported 2026-12-14)
    const slots = Math.max(arr(r.materia, 6).length, Math.min(MATERIA_SLOTS.length, num(m.slots, 6) || 0));
    if (slots) r.materia = MATERIA_SLOTS.slice(0, slots).map(k => (m.set[k] ? m.set[k].slice(1) : '0'));
  }
  // 4. the deck: these units in order. The leader is member_type 0 and everyone else 1, as the game writes it (a party
  //    set in the game has a single 0). Until v1.0.34 this was the other way round, so four units showed as leader.
  const deck = s.party.decks.find(d => isObj(d) && String(d.id) === String(plan.deck));
  if (!deck) throw new Error('That party slot is not in this save.');
  const lead = plan.lead >= 0 && plan.lead < Math.min(5, plan.members.length) ? plan.lead : 0;
  deck.members = plan.members.slice(0, 5).map((m, i) => ({ member_type: i === lead ? 0 : 1, disp_order: i, instance_id: byIid.get(m.iid).instance_id }));
  return s;
}
// the checks Exvius Offline runs (import, load, equip), applied to the new state before it is written.
// known = { equip: Set, materia: Set } (data/eo-items.json). Returns a list of problems (empty = fine).
export function checkState(s, before, known) {
  const issues = [];
  if (typeof s.version !== 'number') issues.push('no numeric version');
  for (const k of ['meta', 'identity', 'rank', 'currencies', 'inventory', 'party', 'progress']) if (!isObj(s[k])) issues.push(`no ${k}`);
  if (!Array.isArray(s.roster)) return [...issues, 'no roster'];
  if (s.roster.length !== before.roster.length) issues.push('the roster changed size');
  const byIid = new Map();
  for (const r of s.roster) {
    if (!isObj(r)) continue;
    byIid.set(String(r.instance_id), r);
    for (const [slot, id] of Object.entries(isObj(r.equipment) ? r.equipment : {})) {
      if (!/^[1-6]$/.test(slot)) issues.push(`unit ${r.instance_id}: equipment slot ${slot}`);
      if (String(id) !== '0' && String(id) !== '' && !known.equip.has(String(id))) issues.push(`unit ${r.instance_id}: equipment ${id} is not in Exvius Offline's data`);
    }
    for (const id of wornM(r, false)) if (!known.materia.has(id)) issues.push(`unit ${r.instance_id}: materia ${id} is not in Exvius Offline's data`);
  }
  const ids = new Set();
  for (const d of arr(s.party?.decks, 20)) {
    if (!isObj(d) || ids.has(String(d.id))) { issues.push('a party slot is repeated'); continue; }
    ids.add(String(d.id));
    const members = arr(d.members, 99);
    if (members.length > 5) issues.push(`party ${d.id}: ${members.length} members`);
    const order = new Set(), seen = new Set();
    for (const m of members) {
      const iid = String(m?.instance_id ?? '');
      if (!byIid.has(iid)) issues.push(`party ${d.id}: a member is not in the roster`);
      if (![0, 1].includes(+m?.member_type)) issues.push(`party ${d.id}: member type`);
      if (seen.has(iid)) issues.push(`party ${d.id}: a unit twice`);
      const o = +m?.disp_order;
      if (!(o >= 0 && o < 5) || order.has(o)) issues.push(`party ${d.id}: slot order`);
      order.add(o); seen.add(iid);
    }
  }
  if (!ids.has(String(s.party?.active_deck))) issues.push('the active party is missing');
  // owned covers worn: equipment from inventory.equipment, materia from inventory.items (type 22)
  const own = new Map(), use = new Map();
  for (const e of arr(s.inventory.equipment, 20000)) if (isObj(e)) own.set(`e${e.item_id}`, num(e.count, 1e6));
  for (const e of arr(s.inventory.items, 50000)) if (isObj(e) && String(e.item_type) === '22') bump(own, `m${e.item_id}`, num(e.count, 1e6));
  for (const r of s.roster) if (isObj(r)) { for (const id of worn(r)) bump(use, `e${id}`); for (const id of wornM(r)) bump(use, `m${id}`); }
  const wasM = new Map();
  for (const r of before.roster) if (isObj(r)) for (const id of wornM(r)) bump(wasM, `m${id}`);
  for (const [k, n] of use) {
    // a save may already wear more materia than its list holds; the export never makes that worse
    const cap = (own.get(k) || 0) + (k[0] === 'm' ? Math.max(0, (wasM.get(k) || 0) - (own.get(k) || 0)) : 0);
    if (n > cap) issues.push(`${k.slice(1)}: worn by ${n}, owned ${own.get(k) || 0}`);
  }
  return issues;
}
