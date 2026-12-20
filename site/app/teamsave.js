// teamsave.js: the Team Builder's "Export to save" (Equipment and abilities, Exvius Offline side).
// Writes the party, with its gear, into a party slot of an Exvius Offline save and hands back a new save zip to import.
//
// What it does, and what it never does:
// - The player chooses the save zip again (Exvius Offline's Export save). campaign.json and manifest.json are unpacked
//   and verified as on import; the client/ files (login, device and settings) are copied into the new zip exactly as
//   they are, still packed and never read: Exvius Offline deletes any of them that an import leaves out.
// - Units: each party unit's own copy in the save (the same form first, then the highest level). Units the save
//   doesn't have, and the friend (a party slot holds five), are left out and named.
// - Gear, "owned only" (the default): from the copies the save owns that no unit outside the party wears, unit by
//   unit, so two units never share one copy. With "Add items I don't own": the sets the cards show, and any copy
//   missing is added to the save's item lists (shown first, only ids in Exvius Offline's own data).
// - The new state is checked against Exvius Offline's own rules (games/ffbe/save.js checkState) before it is
//   written; the zip gets a fresh manifest checksum for campaign.json, the client files keep theirs.
import { load, h, fmt, toast } from './core.js';
import { crc32, sha256, unzip, adapter } from './save.js';
import { optimize, passivesOf } from './teamgear.js';

const CLIENT = ['client/gamedata.xml', 'client/Cocos2dxPrefsFile.xml', 'client/auth.xml', 'client/LKCBK.dat'];
const MAX_ZIP = 64 * 1024 * 1024;
// replaceChildren would print null as text and arrays as [object …]: flatten and drop empties first (as team.js does)
const put = (el, ...kids) => el.replaceChildren(...kids.flat(Infinity).filter(k => k != null && k !== false));
const SLOTS = [['R', 'Right hand'], ['L', 'Left hand'], ['Head', 'Head'], ['Body', 'Body'], ['A1', 'Accessory'], ['A2', 'Accessory'], ['M1', 'Materia'], ['M2', 'Materia'], ['M3', 'Materia'], ['M4', 'Materia']];

/* ---------- the zip: read with the client files left packed, write a new one ---------- */
// the client files' packed entries, exactly as stored (method, CRC, sizes and bytes): they are copied, never unpacked
export function rawEntries(buf) {
  const dv = new DataView(buf), out = [], names = new Set();
  let e = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('This file is not a zip archive.');
  let p = dv.getUint32(e + 16, true);
  for (let k = 0, n = dv.getUint16(e + 10, true); k < n; k++) {
    if (p + 46 > buf.byteLength || dv.getUint32(p, true) !== 0x02014b50) throw new Error('The zip archive is damaged.');
    const method = dv.getUint16(p + 10, true), crc = dv.getUint32(p + 16, true), csize = dv.getUint32(p + 20, true), usize = dv.getUint32(p + 24, true);
    const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(buf, p + 46, nlen));
    p += 46 + nlen + xlen + clen;
    // Exvius Offline's import takes only these names, each once: anything else means this is not its export
    if (name !== 'manifest.json' && name !== 'campaign.json' && !CLIENT.includes(name)) throw new Error(`This zip holds ${name}, which an Exvius Offline export never does. Choose the zip exactly as Export save made it.`);
    if (names.has(name)) throw new Error('This zip holds a file twice: it is not a genuine export.');
    names.add(name);
    if (!CLIENT.includes(name)) continue;
    if (dv.getUint32(off, true) !== 0x04034b50) throw new Error('The zip archive is damaged.');
    const start = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true);
    if (start + csize > buf.byteLength || (method !== 0 && method !== 8)) throw new Error('The zip archive is damaged.');
    out.push({ name, method, crc, csize, usize, data: new Uint8Array(buf, start, csize) });
  }
  return out;
}
// the client files must be exactly the ones the manifest lists: a file it lists with its size, none it marks null.
// (A slot without a settings file exports "client/Cocos2dxPrefsFile.xml": null and leaves it out; Exvius Offline's
// import wants the same, and deletes that file from the slot it imports into, as the original export would.)
export function clientMatches(raw, manifest) {
  const ent = manifest?.entries && typeof manifest.entries === 'object' ? manifest.entries : {};
  for (const name of CLIENT) {
    const x = raw.find(r => r.name === name), want = ent[name];
    if (want == null ? x : !x || (Number.isInteger(want.length) && want.length !== x.usize))
      throw new Error(`The client file ${name} doesn't match the save's manifest: export the save again in Exvius Offline.`);
  }
}
const stored = (name, bytes) => ({ name, method: 0, crc: crc32(bytes), csize: bytes.length, usize: bytes.length, data: bytes });
export function zipBytes(entries) {
  const enc = new TextEncoder(), parts = [], cen = [];
  let off = 0;
  for (const x of entries) {
    const n = enc.encode(x.name), loc = new DataView(new ArrayBuffer(30)), ce = new DataView(new ArrayBuffer(46));
    loc.setUint32(0, 0x04034b50, true); loc.setUint16(4, 20, true); loc.setUint16(8, x.method, true);
    loc.setUint32(14, x.crc, true); loc.setUint32(18, x.csize, true); loc.setUint32(22, x.usize, true); loc.setUint16(26, n.length, true);
    ce.setUint32(0, 0x02014b50, true); ce.setUint16(4, 20, true); ce.setUint16(6, 20, true); ce.setUint16(10, x.method, true);
    ce.setUint32(16, x.crc, true); ce.setUint32(20, x.csize, true); ce.setUint32(24, x.usize, true); ce.setUint16(28, n.length, true); ce.setUint32(42, off, true);
    parts.push(new Uint8Array(loc.buffer), n, x.data); cen.push(new Uint8Array(ce.buffer), n);
    off += 30 + n.length + x.data.length;
  }
  const cdLen = cen.reduce((a, b) => a + b.length, 0), end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true); end.setUint32(12, cdLen, true); end.setUint32(16, off, true);
  const all = [...parts, ...cen, new Uint8Array(end.buffer)], out = new Uint8Array(all.reduce((a, b) => a + b.length, 0));
  let o = 0;
  for (const b of all) { out.set(b, o); o += b.length; }
  return out;
}

/* ---------- the plan: which copy, which gear ---------- */
const formOf = tier => (String(tier || '').startsWith('NV') ? ['NV', 'NV+'] : [`${tier}★`]);
// party: the Team Builder's members (friend included); copies: exportView().copies
export function matchCopies(party, copies) {
  const used = new Set(), members = [], skipped = [];
  for (const m of party) {
    if (m.friend) { skipped.push({ name: m.name, why: 'friend unit: a party slot holds your five, bring the friend in the game' }); continue; }
    const mine = copies.filter(c => c.uid === m.id && !used.has(c.iid));
    if (!mine.length) { skipped.push({ name: m.name, why: 'not in this save' }); continue; }
    const want = formOf(m.tier);
    const c = mine.sort((a, b) => (want.includes(b.f) - want.includes(a.f)) || b.lv - a.lv)[0];
    used.add(c.iid);
    members.push({ m, copy: c, sameForm: want.includes(c.f) });
  }
  return { members, skipped };
}
// each copy's materia slots as the game counts them: its form's slots in the unit data (Exvius Offline reads them from the
// form), or its save list's length when that is longer or the form isn't listed. A unit awakened from a form with fewer
// slots keeps its old, shorter list in the save (Garland 5★ → 6★: [] where the game shows 4): reading the list alone
// gave it no materia (reported 2026-12-14). unitOf(id) loads a unit's data file
export async function formSlots(members, unitOf) {
  await Promise.all(members.map(async x => {
    const d = await unitOf(x.copy.uid).catch(() => null);
    const n = d?.forms?.find(f => f.label === x.copy.f)?.slots;
    if (n > x.copy.slots) x.copy.slots = n;
  }));
  return members;
}
// gear per member. owned only: the optimizer over what is free, unit by unit. addMissing: the cards' own sets (shown),
// owned copies first, the rest added (known ids only). Returns { members: [{ …, set: { slot: item } , added: Set }], add }
// opts: each unit's party plan for the optimizer ({ role, boost } by unit id), so owned-only gear aims at the same job
export function planGear({ members, items, fight, P, stock, known, addMissing, shown, opts }) {
  const left = new Map(stock), add = {}, ok = x => (x.key[0] === 'e' ? known.equip : known.materia).has(x.key.slice(1));
  const out = [];
  for (const { m, copy, sameForm } of members) {
    let set;
    if (addMissing && shown?.get(m.id)) set = { ...shown.get(m.id) };
    else {
      const pool = items.filter(x => (left.get(x.key) || 0) > 0 && ok(x));
      set = { ...optimize(m, fight, pool, passivesOf(P, m.id, m.tier), { ...(opts?.get(m.id) || {}), have: key => left.get(key) || 0 }).set };
    }
    // fewer materia slots on this copy: the last ones stay empty
    for (const k of ['M1', 'M2', 'M3', 'M4'].slice(copy.slots)) delete set[k];
    const added = new Set();
    for (const [k, x] of Object.entries(set)) {
      if (!x) { delete set[k]; continue; }
      if ((left.get(x.key) || 0) > 0) { left.set(x.key, left.get(x.key) - 1); continue; }
      if (addMissing && ok(x)) { add[x.key] = (add[x.key] || 0) + 1; added.add(k); continue; }
      delete set[k]; // a second copy of a weapon the save has only one of
    }
    out.push({ m, copy, sameForm, set, added });
  }
  return { members: out, add };
}

/* ---------- saving the file ---------- */
function saveZip(name, bytes) {
  if (window.AndroidBridge?.saveZip) {
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return window.AndroidBridge.saveZip(name, btoa(bin));
  }
  const a = h('a', { href: URL.createObjectURL(new Blob([bytes], { type: 'application/zip' })), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  return `Saved as ${name}`;
}

/* ---------- the dialog ---------- */
// ctx: { party (members, friend included), leadId (the Team Builder's leader), items, fight, P, cards (gear cards) }
export async function openExport(ctx) {
  const known = await load('data/eo-items.json').then(d => (d ? { equip: new Set(d.equip), materia: new Set(d.materia) } : null));
  const map = await load('data/save-map.json');
  const body = h('div.tx-body');
  const status = h('p.tx-st', { role: 'status' });
  const input = h('input', { type: 'file', accept: '.zip,application/zip', hidden: true });
  const dlg = h('dialog.boxdlg.texport', { 'aria-label': 'Export the party to a save' },
    h('p.bd-t', 'Export to save'),
    h('p.small', 'Puts this party, with its gear, into a party slot of your Exvius Offline save and gives you a new save zip to import. Your save itself is not changed.'),
    h('div.tx-pick', h('button.btn.sm.gold', { type: 'button', onclick: () => input.click() }, 'Choose your save zip'),
      h('span.dim.small', ' The zip from Exvius Offline\'s Export save, as it is.')), input, status, body,
    h('div.bd-foot', h('span'), h('button.btn.sm', { type: 'button', onclick() { dlg.close(); } }, 'Close')));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
  if (!known || !map) { status.textContent = 'The export data has not been built yet (tools/ffbe-eo-items.mjs build, tools/ffbe-save.mjs build).'; return; }

  input.onchange = async () => {
    const f = input.files[0];
    input.value = '';
    if (!f) return;
    status.textContent = 'Reading and checking the save…';
    body.replaceChildren();
    try {
      if (f.size > MAX_ZIP) throw new Error('This file is too large to be a save.');
      const buf = await f.arrayBuffer();
      const raw = rawEntries(buf);
      const files = await unzip(buf, ['campaign.json', 'manifest.json']);
      const A = await adapter();
      await A.parse(files, map, { sha256 }); // verifies the export's checksum and shape, as on import
      const s = JSON.parse(new TextDecoder().decode(files.get('campaign.json')));
      const manifest = JSON.parse(new TextDecoder().decode(files.get('manifest.json')));
      clientMatches(raw, manifest);
      status.textContent = `Save checked: ${manifest.profile_name || manifest.source_slot || 'your save'}${manifest.exported_at ? `, exported ${fmt.date(manifest.exported_at.slice(0, 10), true)}` : ''}.`;
      await showPlan({ A, s, manifest, raw, file: f.name });
    } catch (e) { status.textContent = e.message || String(e); }
  };

  async function showPlan({ A, s, manifest, raw }) {
    const view = A.exportView(s, map);
    const { members, skipped } = matchCopies(ctx.party, view.copies);
    if (!members.length) { body.replaceChildren(h('p', 'None of the party\'s units is in this save, so there is nothing to export.')); return; }
    await formSlots(members, id => load(`data/units/${id}.json`));
    const stock = A.freeStock(s, members.map(x => x.copy.iid));
    const shown = new Map((ctx.cards || []).map(c => c.gearSet).filter(g => g && !g.friend).map(g => [g.id, g.set]));
    const empty = view.decks.find(d => !d.n);
    let deck = (empty || view.decks.at(-1))?.id ?? 0, addMissing = false;
    const out = h('div');
    const draw = () => {
      const plan = planGear({ members, items: ctx.items, fight: ctx.fight, P: ctx.P, stock, known, addMissing, shown, opts: new Map((ctx.cards || []).map(c => c.gearSet).filter(g => g?.opt).map(g => [g.id, g.opt])) });
      const order = plan.members, leadIdx = Math.max(0, order.findIndex(x => x.m.id === ctx.leadId));
      const next = A.writeParty(s, { deck, lead: leadIdx, members: order.map(x => ({ iid: x.copy.iid, slots: x.copy.slots, set: Object.fromEntries(Object.entries(x.set).map(([k, v]) => [k, v.key])) })), add: plan.add });
      const issues = A.checkState(next, s, known);
      const adds = Object.entries(plan.add).map(([k, n]) => `${n}× ${ctx.items.find(x => x.key === k)?.name || k}`);
      const d = view.decks.find(x => x.id === deck);
      put(out,
        h('div.fgroup', { role: 'group', 'aria-label': 'Party slot' }, h('span.fg-l', 'Party slot in the save (its units are replaced)'),
          h('div.fg-chips', view.decks.map(x => h('button.chip.sm', { type: 'button', 'aria-pressed': String(x.id === deck), onclick() { deck = x.id; draw(); } }, x.name, h('span.dim', x.n ? ` · ${x.n}` : ' · empty'))))),
        h('label.tswitch', h('input', { type: 'checkbox', role: 'switch', checked: addMissing || null, onchange(e) { addMissing = e.target.checked; draw(); } }),
          h('span', 'Add items I don\'t own (the gear the cards suggest; missing copies are added to the save)')),
        addMissing ? h('div.tx-add', h('p.small', h('b', adds.length ? `Adds ${adds.length} item${adds.length === 1 ? '' : 's'} to your save: ` : 'Nothing to add: you own every item.'), adds.join(', ')),
          adds.length ? h('p.fine', 'Only items in Exvius Offline\'s own data are added, so the save still loads.') : null) : h('p.fine', 'Owned only: each unit gets the best of what you own and no other unit wears; units earlier in the party pick first.'),
        order.map((x, i) => h('div.tx-unit',
          h('p.tx-u', h('b', x.m.name), h('span.dim', ` · your ${x.copy.f} copy, level ${x.copy.lv}${i === leadIdx ? ' · leader' : ''}${x.sameForm ? '' : ' (the gear was picked for the form in the Team Builder)'}`)),
          h('div.tbl-wrap', h('table.tbl.tg-tbl', h('caption.sr', `Gear for ${x.m.name}`), h('tbody',
            SLOTS.filter(([k]) => !k.startsWith('M') || ['M1', 'M2', 'M3', 'M4'].indexOf(k) < x.copy.slots).map(([k, label]) => h('tr', h('th', { scope: 'row' }, label),
              h('td', x.set[k] ? [x.set[k].name, x.added.has(k) ? h('span.tx-added', ' added') : null] : h('span.dim', 'Empty'))))))))),
        skipped.length ? h('p.small', h('b', 'Left out: '), skipped.map(x => `${x.name} (${x.why})`).join('; ')) : null,
        issues.length ? h('p.tx-bad', 'The new save would break Exvius Offline\'s rules, so it can\'t be saved: ', issues.slice(0, 4).join('; ')) : null,
        h('p.fine', `Saves a new zip. In Exvius Offline: Save transfer, Import save, choose it. Import it into a new save slot first and check the party (${d?.name || 'the party slot'}) before replacing your main save.`),
        h('button.btn.gold', { type: 'button', disabled: issues.length ? true : null, async onclick() {
          const camp = new TextEncoder().encode(JSON.stringify(next));
          const man = { ...manifest, profile_name: `${String(manifest.profile_name || manifest.source_slot || 'Save').slice(0, 24)} Companion`, exported_at: new Date().toISOString().replace(/\.\d+Z$/, '+0000'),
            entries: { ...manifest.entries, 'campaign.json': { length: camp.length, sha256: await sha256(camp) } } };
          const zip = zipBytes([stored('manifest.json', new TextEncoder().encode(JSON.stringify(man))), stored('campaign.json', camp), ...raw]);
          const name = `${String(manifest.profile_name || 'save').replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 30)}-companion-${new Date().toISOString().slice(0, 10)}.zip`;
          toast(saveZip(name, zip));
        } }, 'Save the new save zip'));
    };
    draw();
    body.replaceChildren(out);
  }
}
