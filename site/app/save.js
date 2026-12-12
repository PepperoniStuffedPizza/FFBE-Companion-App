// save.js: import a game save into this browser, and the Campaign page (#/campaign).
// The game's own reader lives in games/<id>/<save.adapter> (game.json "save"): it names the files it wants and
// turns them into the account shape below. This file reads the zip or folder, applies the result to My Box and
// the Team Builder, and draws the story and event progress from data/campaign.json (tools/<game>-save.mjs).
//
// Privacy: the save never leaves the browser. Only the files the adapter names are unpacked; the rest of the
// archive (login and device files) is skipped unread. What is kept (localStorage "<game>:account") is a summary:
// profile name and rank, unit and card ids, party slots, cleared mission ids and lifetime counters. The two save files
// the reader uses (campaign.json, manifest.json) are also kept on this device (IndexedDB), so that after an app update
// the save is read again with the new version's fixes, without a new import (refreshSave). Forget save deletes them.
//
// account = { v: 1, source, exportedAt, importedAt, profile: { name, rank, gil, lapis }, units: [{ uid, f, ex }],
//   unknownUnits: [{ id, n }], vcs: { id: n }, espers: [{ id, rank, level }], parties: [{ name, active, members }],
//   cleared: { m: [mission ids], c: { mission id: [challenge numbers] } }, counters: { KEY: n }, trophies }
import { G, load, rows, h, img, fmt, store, toast, asset, appVersion, changelog, ask, choose, search, cmp } from './core.js';
import { section, why, quick, pill } from './views.js';
import { fillFromSave, clearSaveCopies } from './box.js';
import { unitIndex, standStage } from './units.js';
import { eventIndex, eventArt, artFor } from './events.js';
import { isOffline, setMode, scoped } from './offline.js';

const cfg = () => G.cfg.save || {};
// the save belongs to the Exvius Offline side only (the official servers are closed, so there is nothing to import there)
export const readAccount = () => { if (!isOffline()) return null; const a = store.get(scoped('account'), null); return a && a.v === 1 ? a : null; };

// One-time move (2026-12-07): saves imported before the two sides were split lived in the shared box and keys.
// They go to the Offline side; copies added by hand stay on the Official side.
export function migrateSplit() {
  try {
    const k = n => `${G.id}:${n}`;
    if (localStorage.getItem(k('split.v1'))) return;
    const acc = localStorage.getItem(k('account'));
    const box = JSON.parse(localStorage.getItem(k('box')) || 'null');
    if (acc && !localStorage.getItem(k('offline.account'))) localStorage.setItem(k('offline.account'), acc);
    if (box?.v === 1 && Object.values(box.units || {}).some(l => l.some(c => c.s))) {
      const off = { v: 1, units: {}, vcs: { ...(box.saveVcs || {}) }, added: {}, saveVcs: { ...(box.saveVcs || {}) } };
      for (const [id, list] of Object.entries(box.units)) {
        const mine = list.filter(c => c.s), keep = list.filter(c => !c.s);
        if (mine.length) { off.units[id] = mine; off.added[`u:${id}`] = box.added?.[`u:${id}`] || Date.now(); }
        if (keep.length) box.units[id] = keep; else { delete box.units[id]; delete box.added?.[`u:${id}`]; }
      }
      for (const [id, n] of Object.entries(box.saveVcs || {})) { const left = (box.vcs[id] || 0) - n; if (left > 0) box.vcs[id] = left; else delete box.vcs[id]; }
      delete box.saveVcs;
      if (!localStorage.getItem(k('offline.box'))) localStorage.setItem(k('offline.box'), JSON.stringify(off));
      localStorage.setItem(k('box'), JSON.stringify(box));
    }
    for (const n of ['account', 'team.fromSave']) localStorage.removeItem(k(n));
    localStorage.setItem(k('split.v1'), '1');
  } catch { /* private mode */ }
}

/* =========================================================
   Reading the files safely: a zip, a folder's files, or a JSON file
   =========================================================
   A save is untrusted input. Nothing in it is ever run: files are only unpacked and parsed as JSON, then checked
   field by field by the game's reader, and whatever is shown is inserted as plain text. On top of that:
   - size caps on the upload, on each unpacked file and on the number of zip entries;
   - zip entries are inflated as a stream that stops the moment it passes the declared size or the cap (zip bombs);
   - encrypted entries and unknown packing methods are refused; every unpacked file must match its CRC-32;
   - only the files the reader names are unpacked; anything else in the archive is never decompressed. */
const MAX_UPLOAD = 64 * 1024 * 1024;   // the whole file or zip
const MAX_ENTRY = 32 * 1024 * 1024;    // one unpacked file (a real campaign.json is under 2 MB)
const MAX_ENTRIES = 256;

const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

// SHA-256 (hex): the browser's own when it offers it (https, localhost, the Android app), otherwise a small JS one
export async function sha256(bytes) {
  if (globalThis.crypto?.subtle) return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(x => x.toString(16).padStart(2, '0')).join('');
  const K = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
  const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const len = bytes.length, total = ((len + 9 + 63) >> 6) << 6, m = new Uint8Array(total);
  m.set(bytes); m[len] = 0x80;
  const dv = new DataView(m.buffer); dv.setUint32(total - 4, (len * 8) >>> 0); dv.setUint32(total - 8, Math.floor(len / 0x20000000));
  const w = new Uint32Array(64), r = (x, n) => (x >>> n) | (x << (32 - n));
  for (let o = 0; o < total; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(o + i * 4);
    for (let i = 16; i < 64; i++) w[i] = (r(w[i - 15], 7) ^ r(w[i - 15], 18) ^ (w[i - 15] >>> 3)) + w[i - 16] + (r(w[i - 2], 17) ^ r(w[i - 2], 19) ^ (w[i - 2] >>> 10)) + w[i - 7] >>> 0;
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const t1 = h + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i] >>> 0;
      const t2 = (r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
      h = g; g = f; f = e; e = d + t1 >>> 0; d = c; c = b; b = a; a = t1 + t2 >>> 0;
    }
    [a, b, c, d, e, f, g, h].forEach((x, i) => (H[i] = H[i] + x >>> 0));
  }
  return H.map(x => x.toString(16).padStart(8, '0')).join('');
}

async function inflate(data, expect) {
  if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot unpack zip files. Unzip it and choose the folder instead.');
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts = []; let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > expect || n > MAX_ENTRY) { reader.cancel().catch(() => {}); throw new Error('The zip archive unpacks to far more than it says: it is not a genuine save.'); }
    parts.push(value);
  }
  const out = new Uint8Array(n); let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

// Only entries whose name is in `wants` are unpacked (central directory sizes, so data descriptors are fine).
export async function unzip(buf, wants) {
  const dv = new DataView(buf);
  if (buf.byteLength < 22 || dv.getUint32(0, true) !== 0x04034b50) throw new Error('This file is not a zip archive.');
  let e = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('This file is not a zip archive.');
  const count = dv.getUint16(e + 10, true);
  if (count > MAX_ENTRIES) throw new Error('This zip holds far too many files to be a save.');
  let p = dv.getUint32(e + 16, true);
  const out = new Map();
  for (let k = 0; k < count; k++) {
    if (p + 46 > buf.byteLength || dv.getUint32(p, true) !== 0x02014b50) throw new Error('The zip archive is damaged.');
    const flags = dv.getUint16(p + 8, true), method = dv.getUint16(p + 10, true), crc = dv.getUint32(p + 16, true);
    const csize = dv.getUint32(p + 20, true), usize = dv.getUint32(p + 24, true);
    const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
    if (p + 46 + nlen > buf.byteLength) throw new Error('The zip archive is damaged.');
    const name = new TextDecoder().decode(new Uint8Array(buf, p + 46, nlen));
    p += 46 + nlen + xlen + clen;
    const base = name.replace(/^.*\//, '');
    // top level only (or one wrapping folder): client/… files are never matched or unpacked
    if (!wants.includes(base) || name.split('/').length > 2 || /(^|\/)client\//.test(name) || out.has(base)) continue;
    if (flags & 1) throw new Error('The save is encrypted: it is not a genuine export.');
    if (usize > MAX_ENTRY) throw new Error(`${base} is far too large to be a save.`);
    if (off + 30 > buf.byteLength || dv.getUint32(off, true) !== 0x04034b50) throw new Error('The zip archive is damaged.');
    const start = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true);
    if (start + csize > buf.byteLength) throw new Error('The zip archive is damaged.');
    const data = new Uint8Array(buf, start, csize);
    let bytes;
    if (method === 0) bytes = data.slice();
    else if (method === 8) bytes = await inflate(data, usize);
    else throw new Error(`The zip uses a packing method a genuine export never uses (${method}).`);
    if (bytes.length !== usize || crc32(bytes) !== crc) throw new Error(`${base} in the zip is damaged or was changed (its checksum does not match).`);
    out.set(base, bytes);
  }
  return out;
}

async function readFiles(fileList, wants) {
  const files = [...fileList];
  if (!files.length) throw new Error('No file chosen.');
  if (files.length > 2000) throw new Error('That folder holds far too many files to be a save.');
  const out = new Map();
  for (const f of files) {
    const rel = f.webkitRelativePath || f.name;
    const isZip = /\.zip$/i.test(f.name) || f.type === 'application/zip' || f.type === 'application/x-zip-compressed';
    const wanted = wants.includes(f.name) && rel.split('/').length <= 2 && !/(^|\/)client\//.test(rel);
    if (!isZip && !wanted) continue; // other files in a folder are never opened
    if (f.size > (isZip ? MAX_UPLOAD : MAX_ENTRY)) throw new Error(`${f.name} is too large to be a save (${fmt.num(Math.round(f.size / 1048576))} MB).`);
    if (isZip) { for (const [k, v] of await unzip(await f.arrayBuffer(), wants)) if (!out.has(k)) out.set(k, v); }
    else out.set(f.name, new Uint8Array(await f.arrayBuffer()));
  }
  return out;
}

/* =========================================================
   Import: verify -> adapter -> account -> My Box + Team Builder
   ========================================================= */
let adapterP;
export const adapter = () => (adapterP ??= import(new URL(asset(cfg().adapter), document.baseURI).href));

// last line of defence, whatever the reader returned: known units and forms only, sane numbers, short text
const FORMS = new Set(['1★', '2★', '3★', '4★', '5★', '6★', '7★', 'NV', 'NV+']);
const ID = /^\d{1,12}$/;
const IID = /^\d{1,20}$/;
function cleanAccount(acc, map) {
  const known = new Set(Object.values(map.units || {}).map(x => x[0]));
  const unit = c => (c && known.has(c.uid) && FORMS.has(c.f) ? { uid: c.uid, f: c.f, ...(Number.isInteger(c.ex) && c.ex >= 1 && c.ex <= 3 ? { ex: c.ex } : {}), ...(ID.test(c.fid || '') ? { fid: c.fid } : {}),
    ...(IID.test(c.iid || '') ? { iid: c.iid } : {}), ...(ID.test(c.esper || '') ? { esper: c.esper } : {}) } : null);
  const nums = (a, n, max) => (Array.isArray(a) ? a.slice(0, n).map(v => num(v, max)) : null);
  const idList = (a, n) => (Array.isArray(a) ? a.filter(v => ID.test(v)).slice(0, n) : []);
  const slots = o => { const r = {}; if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) if (/^[1-6]$/.test(k) && ID.test(v)) r[k] = v; return r; };
  // one copy from "My units": known unit and form, digit ids, capped numbers and lists
  const copy = o => { const u = unit(o); if (!u) return null;
    const r = { ...u, lv: num(o.lv, 999), lb: num(o.lb, 99) };
    if (Array.isArray(o.tr)) r.tr = nums(o.tr, 2, 1000);
    if (Array.isArray(o.pots)) r.pots = nums(o.pots, 6, 99999);
    if (Array.isArray(o.doors)) r.doors = nums(o.doors, 6, 99999);
    for (const k of ['eq', 'seq']) if (o[k]) { const sl = slots(o[k]); if (Object.keys(sl).length) r[k] = sl; }
    for (const k of ['mat', 'smat']) if (o[k]) { const sl = idList(o[k], 6); if (sl.length) r[k] = sl; }
    if (ID.test(o.vc || '')) r.vc = o.vc;
    if (Array.isArray(o.up)) r.up = o.up.filter(x => Array.isArray(x) && ID.test(x[0]) && ID.test(x[1])).slice(0, 40).map(x => [x[0], x[1]]);
    if (o.fav) r.fav = 1;
    return r; };
  const txt = (v, n = 40) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, n) : null);
  const num = (v, max = 1e15) => (Number.isFinite(+v) ? Math.max(0, Math.min(max, Math.floor(+v))) : 0);
  const idMap = (o, max) => { const r = Object.create(null); for (const [k, v] of Object.entries(o || {}).slice(0, 20000)) if (ID.test(k)) r[k] = num(v, max); return { ...r }; };
  return {
    source: txt(acc.source, 60), format: txt(acc.format, 40), build: txt(acc.build, 40), exportedAt: txt(acc.exportedAt, 40), verified: acc.verified === true,
    profile: { name: txt(acc.profile?.name), rank: num(acc.profile?.rank, 9999) || null, gil: num(acc.profile?.gil), lapis: num(acc.profile?.lapis) },
    units: (acc.units || []).slice(0, 20000).map(unit).filter(Boolean),
    owned: (acc.owned || []).slice(0, 20000).map(copy).filter(Boolean),
    unknownUnits: (acc.unknownUnits || []).slice(0, 500).filter(x => ID.test(x?.id)).map(x => ({ id: x.id, n: num(x.n, 99999) })),
    vcs: idMap(acc.vcs, 9999),
    espers: (acc.espers || []).slice(0, 200).filter(x => ID.test(x?.id)).map(x => ({ id: x.id, rank: num(x.rank, 9), level: num(x.level, 999) })),
    parties: (acc.parties || []).slice(0, 20).map(pt => ({ name: txt(pt.name) || 'Party', active: pt.active === true,
      members: (pt.members || []).slice(0, 6).map(m => (m?.missing ? { missing: true, ...(ID.test(m.fid || '') ? { fid: m.fid } : {}) } : unit(m))) })),
    cleared: { m: (acc.cleared?.m || []).slice(0, 200000).filter(x => ID.test(x)),
      c: (() => { const r = Object.create(null); for (const [k, v] of Object.entries(acc.cleared?.c || {}).slice(0, 200000)) if (ID.test(k) && Array.isArray(v)) r[k] = v.filter(n => Number.isInteger(n) && n >= 0 && n < 16).slice(0, 16); return { ...r }; })() },
    counters: (() => { const r = Object.create(null); for (const [k, v] of Object.entries(acc.counters || {}).slice(0, 2000)) if (/^(TOTAL|MAX)_[A-Z0-9_]{1,60}$/.test(k)) r[k] = num(v); return { ...r }; })(),
    trophies: num(acc.trophies, 99999),
  };
}

export async function importSave(fileList) {
  if (!cfg().adapter) throw new Error('This game has no save reader.');
  if (!isOffline()) throw new Error('Switch to Exvius Offline at the top first: saves belong to that side.');
  const A = await adapter();
  const files = await readFiles(fileList, A.wants);
  const out = await applySave(files, null);
  await keepFiles(files); // so the next update can read it again (refreshSave)
  return out;
}
// read the save files into the account and My Box. prev (a refresh): the account as it was, so copies changed by hand
// in My Box keep those changes, and the import date and the chosen Team Builder party stay.
async function applySave(files, prev) {
  const [A, map] = await Promise.all([adapter(), load('data/save-map.json')]);
  if (!map) throw new Error('The save data map has not been built yet (tools/<game>-save.mjs build).');
  // the reader verifies the export (manifest checksums) and checks every field it takes
  const acc = cleanAccount(await A.parse(files, map, { sha256 }), map);
  // each box copy takes the save copy's own level, pots, equipment and materia (owned), when the reader gave them
  const box = fillFromSave(acc.owned?.length ? acc.owned : acc.units, acc.vcs, prev ? (prev.owned?.length ? prev.owned : prev.units) : null);
  const now = new Date().toISOString();
  const account = { v: 1, ...acc, importedAt: prev?.importedAt || now, ...(prev ? { refreshedAt: now } : {}), reader: await readerStamp() };
  store.set(scoped('account'), account);
  // the Team Builder opens on the party that was active in the game
  const act = account.parties.findIndex(p => p.active);
  if (account.parties.length && !prev) store.set(scoped('team.fromSave'), act >= 0 ? act : 0);
  dispatchEvent(new CustomEvent('account-change'));
  return { account, box };
}

/* ---------- the save stays current after an update ----------
   The save's two files are kept in IndexedDB (localStorage is too small for them; they never leave the device).
   Each account records the app version and data date that read it (reader). When the app runs on the Offline side
   with a newer version, the kept files are read again, so fixes to the save reader or the unit tables (a missing
   unit, a wrong form) reach the account and My Box without a new import. Saves imported before v1.0.10 have no kept
   files: one more import, then it is automatic. */
const readerStamp = async () => { const v = await appVersion(); return `${v?.version || ''}+${v?.build || ''}|${G.cfg.dataAsOf || ''}`; };
function saveDb(mode, fn) {
  return new Promise((ok, no) => {
    const open = indexedDB.open(`${G.id}-save`, 1);
    open.onupgradeneeded = () => open.result.createObjectStore('files');
    open.onerror = () => no(open.error);
    open.onsuccess = () => {
      const db = open.result, tx = db.transaction('files', mode), req = fn(tx.objectStore('files'));
      tx.oncomplete = () => { db.close(); ok(req.result); };
      tx.onerror = tx.onabort = () => { db.close(); no(tx.error); };
    };
  });
}
const keepFiles = files => saveDb('readwrite', st => st.put([...files], 'offline')).catch(() => {});
const keptFiles = () => saveDb('readonly', st => st.get('offline')).then(v => (Array.isArray(v) ? new Map(v) : null)).catch(() => null);
const dropFiles = () => saveDb('readwrite', st => st.delete('offline')).catch(() => {});
let refreshP = null;
export function refreshSave() {
  if (!isOffline() || !cfg().adapter) return Promise.resolve(false);
  return (refreshP ??= (async () => {
    const prev = readAccount();
    if (!prev || prev.reader === await readerStamp()) return false;
    const files = await keptFiles();
    if (!files?.size) {
      // imported by v1.0.9 or earlier: nothing kept to read again. Ask once for one more import.
      if (!prev.reader && !store.get('reimportAsked', false)) {
        store.set('reimportAsked', true);
        const go = await ask({ title: 'Import your save again',
          text: 'Your save was imported by v1.0.9 or earlier. Import it once more to fix units that were missing or at the wrong star (such as the Lost Nation units and Brave Shift forms). After that, future updates refresh it by themselves.',
          yes: 'Import now', no: 'Later' });
        if (go) location.hash = '#/account?tab=save';
      }
      return false;
    }
    try {
      const { box } = await applySave(files, prev);
      toast(`Your save was read again with this version's fixes (${fmt.num(box.copies)} copies in My Box)`);
      return true;
    } catch (e) { console.warn('save refresh failed', e); return false; }
  })());
}

export function forgetSave(alsoBox) {
  if (alsoBox) clearSaveCopies();
  dropFiles();
  try { localStorage.removeItem(`${G.id}:${scoped('account')}`); localStorage.removeItem(`${G.id}:${scoped('team.fromSave')}`); } catch { /* private mode */ }
  dispatchEvent(new CustomEvent('account-change'));
}

// the picker: a drop zone with "Choose a file" (zip or json) and "Choose a folder" (an unzipped export)
export function importPanel(onDone) {
  const c = cfg();
  const status = h('p.cp-imp-st', { role: 'status' });
  // list is copied first: clearing the input (so the same file can be chosen again) empties its live FileList
  const run = async fileList => {
    const list = [...fileList];
    status.textContent = 'Reading the save…';
    zone.classList.add('busy');
    try {
      const { account, box } = await importSave(list);
      status.textContent = '';
      toast(`Imported ${account.profile.name || 'the save'}: ${fmt.num(box.copies)} units, ${fmt.num(box.vcs)} vision cards`);
      onDone?.(account);
    } catch (e) {
      console.error(e);
      status.textContent = e.message || String(e);
    } finally { zone.classList.remove('busy'); }
  };
  const file = h('input', { type: 'file', accept: (c.accept || ['.zip', '.json']).join(','), hidden: true, onchange() { if (file.files.length) run(file.files); file.value = ''; } });
  const folder = h('input', { type: 'file', webkitdirectory: '', hidden: true, onchange() { if (folder.files.length) run(folder.files); folder.value = ''; } });
  const zone = h('div.cp-drop', {
    ondragover(e) { e.preventDefault(); zone.classList.add('over'); },
    ondragleave() { zone.classList.remove('over'); },
    ondrop(e) { e.preventDefault(); zone.classList.remove('over'); if (e.dataTransfer?.files?.length) run(e.dataTransfer.files); },
  },
  h('p.cp-drop-t', `Drop your ${c.label || 'game'} save here`),
  h('p.dim.small', c.fileHint || 'A save export (.zip) or the folder it unzips to.'),
  h('div.cp-drop-b',
    h('button.btn', { type: 'button', onclick() { file.click(); } }, 'Choose a file'),
    'webkitdirectory' in HTMLInputElement.prototype && !matchMedia('(pointer: coarse)').matches ? h('button.btn.sm.ghost', { type: 'button', onclick() { folder.click(); } }, 'Choose a folder') : null),
  status, file, folder);
  const steps = (c.steps || []).length ? h('ol.cp-steps', c.steps.map(s => h('li', s))) : null;
  return h('div.cp-imp', zone, steps,
    h('p.fine', 'The save is read on this device and never uploaded. Only ', h('b', (c.reads || ['campaign.json']).join(' and ')), ' are opened; ', c.skips || 'the other files in the export are skipped unread', '. What stays in this browser is a summary: your profile name and rank, which units and cards you own, your parties, cleared missions and lifetime records.'));
}

/* =========================================================
   Campaign page
   ========================================================= */
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
function bar(a, b, tone = 'gold') {
  return h('span.cp-bar', { 'data-tone': tone, role: 'img', 'aria-label': `${fmt.num(a)} of ${fmt.num(b)}` }, h('span.cp-bar-f', { style: { width: `${Math.min(100, pct(a, b))}%` } }));
}
function pips(done, total) {
  if (!total) return null;
  const set = new Set(done || []);
  return h('span.cp-pips', { title: `${set.size} of ${total} challenges`, 'aria-label': `${set.size} of ${total} challenges` },
    Array.from({ length: total }, (_, i) => h('i', { class: set.has(i) ? 'on' : null })));
}

/* =========================================================
   Account page (#/account, formerly Campaign): a profile header and tabs
   Party (the default) · Story · Events · Records · Save & updates
   ========================================================= */
export const TABS = [['party', 'Party'], ['units', 'My units'], ['story', 'Story'], ['events', 'Events'], ['records', 'Records'], ['save', 'Save & updates']];
// built-in profile icons (game.json can list others under save.icons)
const ICONS = () => cfg().icons || [['100000102', 'Rain'], ['100000202', 'Lasswell'], ['209000203', 'Vivi'], ['335000105', 'Sora']];

export async function campaignView(_, params) {
  if (!isOffline()) return h('div.page', h('div.empty',
    h('h1.page-title', 'Account'),
    h('p', 'Your account comes from an Exvius Offline save, so it lives on the Exvius Offline side, with its own My Box and Team Builder. The Official side stays the archive of the original game.'),
    h('p', h('button.btn', { type: 'button', onclick() { setMode('offline'); } }, 'Switch to Exvius Offline'))));
  const [C, UI] = await Promise.all([load('data/campaign.json'), unitIndex(), eventArt()]);
  let tab = TABS.some(t => t[0] === params?.get?.('tab')) ? params.get('tab') : 'party';
  const page = h('div.page.cppage');
  const setTab = t => { tab = t; history.replaceState(null, '', '#/account' + (t === 'party' ? '' : '?tab=' + t)); draw(); window.scrollTo(0, 0); };
  const draw = async () => {
    const acc = readAccount();
    page.replaceChildren(...(await accountPage(acc, C, UI, tab, setTab, draw, params)).flat(Infinity).filter(Boolean));
  };
  await draw();
  return page;
}

async function accountPage(acc, C, UI, tab, setTab, redraw, params) {
  const P = acc?.profile || {};
  /* ---------- profile header: icon, name, rank, wallet ----------
     Any unit can be the profile icon (the owner's request, 2026-12-08). The five most recently picked stay one tap away (filled up
     with the built-in icons at first), and a search box finds every other unit (each once: no Brave Shift forms). */
  const iconKey = scoped('account.icon'), recentKey = scoped('account.iconRecent');
  const hasIcon = id => !!(id && UI.byId.get(id)?.icon);
  const builtIn = ICONS().map(([id]) => id).filter(hasIcon);
  const current = hasIcon(store.get(iconKey, null)) ? store.get(iconKey, null) : builtIn[0];
  const recentIds = [...new Set([current, ...(Array.isArray(store.get(recentKey, [])) ? store.get(recentKey, []) : []), ...builtIn])].filter(hasIcon).slice(0, 5);
  const pickIcon = id => {
    store.set(iconKey, id);
    store.set(recentKey, [id, ...recentIds.filter(x => x !== id)].slice(0, 5));
    dispatchEvent(new CustomEvent('account-icon'));
    redraw();
  };
  const iconOpt = id => {
    const u = UI.byId.get(id);
    return h('button.cp-icon-opt', { type: 'button', role: 'radio', 'aria-checked': String(id === current), title: `${u.name} (${u.rarity})`, onclick() { pickIcon(id); } },
      // the rarity tells same-name units apart (three Rains, a Global and a Japan Vagrant Knight Rain)
      img(u.icon, '', { w: 56, h: 38 }), h('span.cp-icon-n', u.name), h('span.cp-icon-r', u.maxRarity && u.maxRarity !== u.rarity ? `${u.rarity} → ${u.maxRarity}` : u.rarity, u.server === 'JP' ? ' · JP' : ''));
  };
  const found = h('div.cp-iconrow', { role: 'radiogroup', 'aria-label': 'Search results' });
  const iconSearch = h('input.search-in.local.cp-iconfind', { type: 'search', placeholder: 'Search every unit', 'aria-label': 'Search every unit for a profile icon', autocomplete: 'off', enterkeyhint: 'search' });
  let iconEntries = null, iconT;
  iconSearch.addEventListener('input', () => {
    clearTimeout(iconT);
    iconT = setTimeout(() => {
      const q = iconSearch.value.trim();
      iconEntries ??= UI.listed.filter(u => u.icon).map(u => ({ id: u.id, name: u.name, words: [u.rarity, u.maxRarity, u.origin] }));
      const res = q ? search(iconEntries, q).slice(0, 24).map(r => r.entry.id) : [];
      found.replaceChildren(...(res.length ? res.map(iconOpt) : q ? [h('p.dim.small', 'No unit matches.')] : []));
    }, 120);
  });
  const picker = h('div.cp-iconpick', { hidden: true },
    h('p.cp-iconpick-l', 'Recently used'),
    h('div.cp-iconrow', { role: 'radiogroup', 'aria-label': 'Recently used profile icons' }, recentIds.map(iconOpt)),
    h('p.cp-iconpick-l', 'Any unit'),
    iconSearch, found);
  const avatar = current ? h('button.cp-avatar', { type: 'button', 'aria-label': 'Change profile icon', 'aria-expanded': 'false', onclick() {
    picker.hidden = !picker.hidden; this.setAttribute('aria-expanded', String(!picker.hidden));
    if (!picker.hidden && matchMedia('(min-width: 700px)').matches) iconSearch.focus();
  } }, img(UI.byId.get(current).icon, '', { w: 56, h: 38 }), h('span.cp-avatar-e', { 'aria-hidden': 'true' }, '✎')) : null;
  /* the account's name: the save's profile name, or one the player sets here (kept on this device, per side) */
  const nameKey = scoped('account.name');
  const shownName = (store.get(nameKey, '') || '').trim() || P.name || '';
  const nameRow = h('div.cp-name');
  const drawName = editing => {
    if (!editing) {
      nameRow.replaceChildren(h('h1.page-title', shownName ? `${shownName}'s account` : 'Account'),
        h('button.linkbtn.cp-rename', { type: 'button', 'aria-label': 'Rename this account', onclick() { drawName(true); } }, 'Rename'));
      return;
    }
    const inp = h('input.search-in.local.cp-name-in', { type: 'text', maxlength: 24, value: shownName, 'aria-label': 'Account name', autocomplete: 'off' });
    const done = keep => { if (keep) store.set(nameKey, inp.value.replace(/[<>]/g, '').trim().slice(0, 24)); redraw(); };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); });
    nameRow.replaceChildren(inp, h('button.btn.sm.gold', { type: 'button', onclick() { done(true); } }, 'Save'), h('button.btn.sm', { type: 'button', onclick() { done(false); } }, 'Cancel'),
      P.name ? h('p.dim.small.cp-name-hint', `Leave it empty to use the save's name (${P.name}).`) : null);
    inp.focus(); inp.select();
  };
  drawName(false);
  const head = h('div.cp-head',
    avatar,
    h('div.cp-who',
      h('p.eyebrow', acc ? (acc.source || 'Save') + (acc.exportedAt ? ' · exported ' + fmt.date(String(acc.exportedAt).slice(0, 10)) : '') : 'Exvius Offline'),
      nameRow,
      acc ? h('p.cp-rank', P.rank ? h('span.cp-rank-n', h('span.dim', 'Rank '), h('b', fmt.num(P.rank))) : null,
        // each currency with its own icon (game.json currency: soft = Gil, premium = Lapis, the game's icon_lapis)
        P.gil ? h('span', img(G.cfg.currency?.soft?.icon || 'assets/img/gil.webp', '', { w: 18, h: 18, cls: 'cp-ic' }), fmt.num(P.gil), h('span.dim', ' gil')) : null,
        P.lapis ? h('span', img(G.cfg.currency?.premium?.icon || 'assets/img/lapis-icon.webp', '', { w: 18, h: 18, cls: 'cp-ic' }), fmt.num(P.lapis), h('span.dim', ' lapis')) : null) : h('p.dim', 'Import your save to fill this page.')));
  const tabs = h('div.cp-tabs', { role: 'tablist', 'aria-label': 'Account sections' },
    TABS.map(([id, label]) => h('button.cp-tab', { type: 'button', role: 'tab', 'aria-selected': String(tab === id), onclick() { if (tab !== id) setTab(id); } }, label)));

  let body;
  if (tab === 'save') body = savePanel(acc, redraw);
  else if (!acc || !C) body = section('cp-none', 'No save yet', 'cyan',
    why('Import a save from Exvius Offline to see your parties, your story progress, the events you played and your lifetime records. The same import fills My Box and the Team Builder.'),
    h('p', h('button.btn', { type: 'button', onclick() { setTab('save'); } }, 'Import a save')));
  else if (tab === 'party') body = await partyPanel(acc, UI);
  else if (tab === 'units') body = await myUnitsPanel(acc, UI, params);
  else body = await progressPanels(acc, C, tab);
  return [head, picker, tabs, h('div.cp-panel', { role: 'tabpanel' }, body)];
}

/* ---------- Party: each party on the game's own stands and background ---------- */
async function partyPanel(acc, UI) {
  const map = await load('data/save-map.json');
  const bgKey = 'account.partybg';
  let bgOn = store.get(bgKey, true);
  const reduce = store.get('anim.on', true) === false; // animated unless the reader chose Still on a unit page
  // the member's exact form: by its form id in the save, else by its form label, else the unit's top form
  const formOf = async m => {
    let uid = m?.uid, label = m?.f, fid = m?.fid;
    if (!uid && fid && map?.units?.[fid]) [uid, label] = map.units[fid];
    if (!uid) return null;
    const u = await load('data/units/' + uid + '.json');
    if (!u) return null;
    const forms = u.forms || [];
    const f = forms.find(x => x.id === fid) || forms.find(x => x.label === label) || forms[forms.length - 1] || null;
    return { u, f, label: label || f?.label || u.rarity, ex: m?.ex };
  };
  const slot = async m => {
    if (!m) return h('div.ps-slot.empty', { 'aria-label': 'Empty slot' });
    const x = await formOf(m);
    if (!x) return h('div.ps-slot.empty', { title: 'A unit this companion has no record of' }, h('span.ps-q', '?'));
    const { u, f, label } = x;
    const tag = label + (x.ex ? ' EX' + x.ex : '');
    return h('a.ps-slot', { href: '#/unit/' + u.id + '?form=' + encodeURIComponent(label), title: u.name + ' · ' + tag },
      standStage(u, f, label, { still: reduce }), h('span.ps-name', u.name), h('span.ps-form', tag));
  };
  const stages = [];
  for (const [i, p] of (acc.parties || []).entries()) {
    const slots = await Promise.all(p.members.map(slot));
    stages.push(h('li.ps-party',
      h('div.cp-party-h', h('b', p.name), p.active ? pill('In use', 'gold') : null,
        h('button.btn.sm', { type: 'button', onclick() { store.set(scoped('team.fromSave'), i); location.hash = '#/team'; } }, 'Open in Team Builder')),
      h('div.ps-row', slots)));
  }
  const list = h('ul.ps-list', { class: bgOn ? 'withbg' : null }, stages.length ? stages : h('li.dim', 'This save has no parties.'));
  const bgBtn = h('button.anim-tg', { type: 'button', 'aria-pressed': String(bgOn), onclick() {
    bgOn = !bgOn; store.set(bgKey, bgOn); list.classList.toggle('withbg', bgOn);
    this.setAttribute('aria-pressed', String(bgOn)); this.textContent = bgOn ? 'Background on' : 'Background off';
  } }, bgOn ? 'Background on' : 'Background off');
  const esIdx = await load('data/espers.json');
  const esMap = new Map(rows(esIdx).map(e => [e.id, e]));
  const esperList = acc.espers?.length ? h('ul.cp-espers', acc.espers.map(e => {
    const r = esMap.get(e.id);
    return h('li', h('a.cp-esper', { href: '#/esper/' + e.id }, r?.thumb ? img(r.thumb, '', { w: 48, h: 48 }) : null, h('span', h('b', r?.name || 'Esper ' + e.id), h('span.dim.small', ' ★' + e.rank + ' · Lv ' + e.level))));
  })) : null;
  return [
    section('c-team', 'Your parties', 'nv', h('div.ps-tools', why('Your parties as the game has them, each unit at the form it has in your save, on the game\'s own stand. Tap a unit for its page, or open a party in the Team Builder.'), bgBtn), list),
    esperList ? section('c-espers', 'Espers', 'violet', esperList) : null,
  ];
}

/* ---------- My units: the copies you own, each with its own level, stats, gear, esper and upgrades ----------
   Separate from the unit database (#/unit/<id>), which says how to get a unit; this says what your copy has. */
const STAT_KEYS = ['HP', 'MP', 'ATK', 'DEF', 'MAG', 'SPR'];
const SLOT_NAMES = { 1: 'Right hand', 2: 'Left hand', 3: 'Head', 4: 'Body', 5: 'Accessory', 6: 'Accessory' };
const RANK = { 'NV+': 9, NV: 8, '7★': 7, '6★': 6, '5★': 5, '4★': 4, '3★': 3, '2★': 2, '1★': 1 };

async function myUnitsPanel(acc, UI, params) {
  const owned = acc.owned || [];
  if (!owned.length) return section('c-units', 'My units', 'gold', h('p.ab-t', 'Import your save again (Save & updates) to see each unit you own with its level, stats, equipment, esper and upgrades.'));
  const iid = params?.get?.('copy');
  if (iid) {
    const o = owned.find(x => x.iid === iid);
    if (o) return copyPage(acc, o, UI);
  }
  const st = Object.assign({ q: '', sort: 'rarity' }, store.get(scoped('account.units'), {}));
  const grid = h('div.mu-grid'), count = h('p.status-line', { role: 'status' });
  const draw = () => {
    store.set(scoped('account.units'), st);
    const q = st.q.trim().toLowerCase();
    const list = owned.map(o => ({ o, u: UI.byId.get(o.uid) })).filter(x => x.u && (!q || x.u.name.toLowerCase().includes(q)));
    list.sort(st.sort === 'level' ? (a, b) => b.o.lv - a.o.lv || cmp(a.u.name, b.u.name)
      : st.sort === 'name' ? (a, b) => cmp(a.u.name, b.u.name) || (RANK[b.o.f] || 0) - (RANK[a.o.f] || 0)
        : (a, b) => (RANK[b.o.f] || 0) - (RANK[a.o.f] || 0) || (b.o.ex || 0) - (a.o.ex || 0) || b.o.lv - a.o.lv || cmp(a.u.name, b.u.name));
    count.textContent = fmt.num(list.length) + ' of ' + fmt.num(owned.length) + ' copies';
    const batch = n => {
      const more = list.length > n ? h('button.more-btn', { type: 'button', onclick() { more.replaceWith(...batch(n + 120)); } }, 'Show ' + fmt.num(Math.min(120, list.length - n)) + ' more') : null;
      return [...list.slice(Math.max(0, n - 120), n).map(({ o, u }) => h('a.mu-tile', { href: '#/account?tab=units&copy=' + o.iid, 'data-f': o.f },
        u.icon ? img(u.icon, '', { w: 56, h: 38, cls: 'uic' }) : null,
        h('span.mu-n', u.name), h('span.mu-f', h('b', o.f + (o.ex ? ' EX' + o.ex : '')), h('span.dim', ' Lv ' + o.lv)),
        o.fav ? h('span.mu-fav', { title: 'Favourite in the game', 'aria-label': 'Favourite' }, '★') : null)), more].filter(Boolean);
    };
    grid.replaceChildren(...(list.length ? batch(120) : [h('p.dim', 'No unit matches.')]));
  };
  const input = h('input.search-in.local', { type: 'search', placeholder: 'Filter my units by name', 'aria-label': 'Filter my units', value: st.q });
  let t; input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { st.q = input.value; draw(); }, 120); });
  const sort = h('select.sel', { 'aria-label': 'Sort', onchange(e) { st.sort = e.target.value; draw(); } },
    h('option', { value: 'rarity' }, 'Rarity'), h('option', { value: 'level' }, 'Level'), h('option', { value: 'name' }, 'Name A–Z'));
  sort.value = st.sort;
  draw();
  return section('c-units', 'My units', 'gold', why('Every unit copy in your save. Tap one for its level, stats, equipment, esper and upgrades. For how to get a unit, open its database page.'),
    h('div.fbar', input, sort), count, grid);
}

async function copyPage(acc, o, UI) {
  const [u, items, vcIdx, esIdx, map] = await Promise.all([load('data/units/' + o.uid + '.json'), load('data/items.json'), load('data/visioncards.json'), load('data/espers.json'), load('data/save-map.json')]);
  if (!u) return h('p.dim', 'This unit is not in the companion\'s data.');
  const f = (u.forms || []).find(x => x.id === o.fid) || (u.forms || []).find(x => x.label === o.f) || (u.forms || []).at(-1) || null;
  const itemRow = k => (items?.rows?.[k] ? { key: k, name: items.rows[k][0], icon: items.rows[k][4] } : null);
  const itemLink = (k, fallback) => { const it = itemRow(k); return it ? h('a.mu-item', { href: '#/item/' + k }, it.icon ? img(it.icon, '', { w: 28, h: 28 }) : null, h('span', it.name)) : h('span.dim', fallback); };
  // the esper on this copy's party slot, if it is in a party
  let esper = null;
  for (const p of acc.parties || []) for (const m of p.members || []) if (m?.iid === o.iid && m.esper) esper = m.esper;
  const esRow = esper && esIdx?.rows?.[esper] ? esIdx.rows[esper] : null;
  const vcRow = o.vc && vcIdx?.rows?.[o.vc] ? vcIdx.rows[o.vc] : null;

  /* stats: the form's base at max level, plus this copy's pots and doors (and the form's EX bonuses) */
  const base = f?.stats || {};
  const exAdd = {};
  if (o.ex && Array.isArray(f?.ex)) for (const step of f.ex.slice(0, o.ex)) for (const [k, v] of Object.entries(step || {})) exAdd[k] = (exAdd[k] || 0) + (+v || 0);
  const rowsS = STAT_KEYS.map((k, i) => {
    const b = Array.isArray(base[k]) ? base[k][1] : base[k] || 0, pot = o.pots?.[i] || 0, door = o.doors?.[i] || 0, ex = exAdd[k] || 0;
    return h('tr', h('th', { scope: 'row' }, k), h('td', fmt.num(b)), h('td', pot ? '+' + fmt.num(pot) : '–', f?.pots?.[k] ? h('span.dim', ' / ' + fmt.num(f.pots[k])) : null),
      h('td', door ? '+' + fmt.num(door) : '–'), o.ex ? h('td', ex ? '+' + fmt.num(ex) : '–') : null, h('td.best', fmt.num(b + pot + door + ex)));
  });
  const stats = h('div.tbl-wrap', h('table.tbl.mu-stats', h('caption.sr', 'Stats'),
    h('thead', h('tr', h('th', { scope: 'col' }, 'Stat'), h('th', { scope: 'col' }, 'Base'), h('th', { scope: 'col' }, 'Pots'), h('th', { scope: 'col' }, 'Doors'), o.ex ? h('th', { scope: 'col' }, 'EX') : null, h('th', { scope: 'col' }, 'Total'))),
    h('tbody', rowsS)));

  const gearList = (eq, mat) => [
    h('ul.mu-gear', [1, 2, 3, 4, 5, 6].map(n => h('li', h('span.mu-slot', SLOT_NAMES[n]), eq?.[n] ? itemLink('e' + eq[n], 'Item ' + eq[n]) : h('span.dim', 'Empty')))),
    h('ul.mu-gear', (mat?.length ? mat : []).map((id, i) => h('li', h('span.mu-slot', 'Materia ' + (i + 1)), itemLink('m' + id, 'Materia ' + id))), !mat?.length ? h('li.dim', 'No materia set') : null)];
  const ups = (o.up || []).map(([, nid]) => map?.up?.[nid]).filter(Boolean);
  const tr = o.tr || [];
  const stage = standStage(u, f, o.f, { cls: 'mu-stage' });
  return [
    h('p', h('a.linkbtn.mu-back', { href: '#/account?tab=units' }, '‹ All my units')),
    h('div.mu-hero', stage,
      h('div.mu-who', h('h2.mu-name', u.name), h('p.mu-tags', pill(o.f + (o.ex ? ' EX' + o.ex : ''), 'gold'), pill('Lv ' + o.lv, 'steel'), o.lb ? pill('LB Lv ' + o.lb, 'nv') : null, o.fav ? pill('★ Favourite', 'gold') : null),
        tr.some(Boolean) ? h('p.ab-t', 'Trust ' + (tr[0] / 10).toFixed(tr[0] % 10 ? 1 : 0) + '%' + (tr[1] ? ' · Super trust ' + (tr[1] / 10).toFixed(tr[1] % 10 ? 1 : 0) + '%' : '')) : null,
        h('p', h('a.btn.sm', { href: '#/unit/' + u.id + '?form=' + encodeURIComponent(o.f) }, 'Database page: how to get, kit and more')))),
    section('mu-stats', 'Stats', 'gold', why('The form\'s base stats at its max level, plus this copy\'s stat pots (yours / the most it can take), doors' + (o.ex ? ' and EX bonuses' : '') + '. Equipment, materia and passives are not added.'), stats),
    section('mu-gear', 'Equipment and materia', 'cyan', gearList(o.eq, o.mat), o.seq || o.smat ? [h('h3.sub', 'Brave Shift set'), gearList(o.seq, o.smat)] : null),
    section('mu-more', 'Vision card, esper and upgrades', 'violet',
      h('p.ab-t', h('b', 'Vision card: '), vcRow ? h('a', { href: '#/vc/' + o.vc }, vcRow[0]) : h('span.dim', 'none')),
      h('p.ab-t', h('b', 'Esper: '), esRow ? h('a', { href: '#/esper/' + esper }, esRow[0]) : h('span.dim', esper ? 'Esper ' + esper : 'none set on its party slot')),
      h('p.ab-t', h('b', 'Upgrades: '), ups.length ? null : h('span.dim', 'none')),
      ups.length ? h('ul.mu-ups', ups.map(([n, step]) => h('li', h('b', n), step ? h('span.dim', ' +' + step) : null))) : null),
  ];
}

/* ---------- Story / Events / Records ---------- */
async function progressPanels(acc, C, tab) {
  const done = new Set(acc.cleared.m);
  const chal = acc.cleared.c || {};
  const worlds = C.worlds.map(w => {
    const order = []; // [mission, dungeon, sub, region]
    for (const r of w.regions) for (const s of r.subs) for (const d of s.d) for (const m of d[2]) order.push([m, d, s, r]);
    const total = order.length, cleared = order.filter(([m]) => done.has(m[0])).length;
    const chTotal = order.reduce((n, [m]) => n + m[2], 0), chDone = order.reduce((n, [m]) => n + (chal[m[0]]?.length || 0), 0);
    // next: the first mission not cleared after the furthest one cleared (or the first not cleared at all)
    let last = -1;
    order.forEach(([m], i) => { if (done.has(m[0])) last = i; });
    const next = order.slice(last + 1).find(([m]) => !done.has(m[0])) || order.find(([m]) => !done.has(m[0])) || null;
    return { w, order, total, cleared, chTotal, chDone, next };
  });
  const reach = worlds.filter(x => !x.w.jpOnly || x.cleared);
  const storyTotal = reach.reduce((n, x) => n + x.total, 0), storyDone = reach.reduce((n, x) => n + x.cleared, 0);
  const storyCh = reach.reduce((n, x) => n + x.chDone, 0), storyChT = reach.reduce((n, x) => n + x.chTotal, 0);
  const current = worlds.filter(x => !x.w.jpOnly).find(x => x.cleared && x.cleared < x.total) || worlds.find(x => x.cleared < x.total && !x.w.jpOnly) || worlds[0];
  const storyIds = new Set(worlds.flatMap(x => x.order.map(([m]) => m[0])));
  const areaHits = new Map();
  for (const id of done) {
    if (storyIds.has(id)) continue;
    const area = C.dun?.[id.slice(0, -2)];
    if (!area) continue;
    const a = areaHits.get(area) || { id: area, n: 0, ch: 0 };
    a.n++; a.ch += chal[id]?.length || 0;
    areaHits.set(area, a);
  }
  const areas = [...areaHits.values()].map(a => ({ ...a, name: C.areas[a.id]?.[0] || 'Area ' + a.id, key: C.areas[a.id]?.[1] || null, total: C.areas[a.id]?.[2] || a.n }))
    .sort((a, b) => b.n / b.total - a.n / a.total || b.n - a.n || cmp(a.name, b.name));

  if (tab === 'story') {
    const units = new Set(acc.units.map(c => c.uid));
    const nv = new Set(acc.units.filter(c => c.f === 'NV' || c.f === 'NV+').map(c => c.uid));
    const stats = h('div.answers.cp-answers', { role: 'list' },
      quick('Story', h('b.big', pct(storyDone, storyTotal) + '%'), fmt.num(storyDone) + ' of ' + fmt.num(storyTotal) + ' missions'),
      quick('Challenges', h('b.big', fmt.num(storyCh)), 'of ' + fmt.num(storyChT) + ' in the story'),
      quick('Events played', h('b.big', fmt.num(areas.length)), fmt.num([...areaHits.values()].reduce((n, a) => n + a.n, 0)) + ' missions cleared'),
      quick('Units', h('b.big', fmt.num(units.size)), fmt.num(acc.units.length) + ' copies · ' + fmt.num(nv.size) + ' NV'),
      quick('Vision Cards', h('b.big', fmt.num(Object.keys(acc.vcs || {}).length)), fmt.num(Object.values(acc.vcs || {}).reduce((a, b) => a + b, 0)) + ' copies'),
      acc.counters?.TOTAL_MISSION_CLEAR ? quick('Missions run', h('b.big', fmt.num(acc.counters.TOTAL_MISSION_CLEAR)), 'clears, repeats included') : null);
    const nx = current?.next;
    const upNext = nx ? h('div.cp-next', h('span.cp-next-l', 'Up next'), h('p.cp-next-m', nx[0][1]),
      h('p.cp-next-w', [current.w.name, nx[3].name, nx[2].name !== nx[3].name ? nx[2].name : null, nx[1][1]].filter(Boolean).join(' › ')),
      nx[0][2] ? h('p.dim.small', nx[0][2] + ' challenges') : null)
      : h('div.cp-next.done', h('span.cp-next-l', 'Story'), h('p.cp-next-m', 'Every story mission is cleared.'));
    let shown = current?.w.id;
    const storyBody = h('div');
    const worldChips = h('div.fg-chips.cp-worlds', { role: 'group', 'aria-label': 'World' });
    const drawWorlds = () => {
      worldChips.replaceChildren(...worlds.map(x => h('button.chip', { type: 'button', 'aria-pressed': String(x.w.id === shown), onclick() { shown = x.w.id; drawWorlds(); } },
        x.w.name, h('span.cp-chip-n', ' ' + fmt.num(x.cleared) + '/' + fmt.num(x.total)))));
      const x = worlds.find(y => y.w.id === shown) || worlds[0];
      storyBody.replaceChildren(worldPanel(x, done, chal, x === current ? nx : null));
    };
    drawWorlds();
    return [stats, upNext, section('c-story', 'Story', 'gold', why('Each world in game order. Open an area to see its dungeons, the missions you have cleared and the challenges won on each.'), worldChips, storyBody)];
  }
  if (tab === 'events') {
    const evRows = new Map((await eventIndex()).map(e => [e.id, e]));
    const evList = areas.length ? h('ul.cp-areas', areas.map(a => {
      const ev = a.key ? evRows.get(a.key) : null;
      const art = ev ? artFor(a.key, ev.banner) : null;
      const body = [art ? img(art, '', { w: 160, h: 60, cls: 'cp-area-art' }) : h('span.cp-area-art.ph', { 'aria-hidden': 'true' }),
        h('span.cp-area-t', h('b', a.name), h('span.dim.small', ev ? ' ' + (ev.type || '') + (ev.start ? ' · ' + fmt.date(ev.start, true) : '') : '')),
        h('span.cp-area-n', fmt.num(a.n) + ' of ' + fmt.num(a.total), a.ch ? h('span.dim', ' · ' + fmt.num(a.ch) + ' challenges') : null),
        bar(a.n, a.total, a.n >= a.total ? 'green' : 'cyan')];
      return h('li', a.key ? h('a.cp-area', { href: '#/event/' + a.key }, body) : h('div.cp-area', body));
    })) : h('p.dim', 'No event missions are cleared in this save yet.');
    return section('c-events', 'Events played', 'cyan', why('Events and Vortex areas where this save has cleared missions, most complete first. Tap one for its rewards and shop.'), evList);
  }
  const recs = (cfg().records || []).filter(([k]) => acc.counters?.[k] != null);
  return section('c-recs', 'Lifetime records', 'violet', recs.length ? h('div.cp-recs', recs.map(([k, label]) => h('div.cp-rec', h('span.cp-rec-l', label), h('b.cp-rec-v', fmt.num(acc.counters[k]))))) : h('p.dim', 'This save has no lifetime records.'));
}

/* ---------- Save & updates ---------- */
function savePanel(acc, redraw) {
  let saveSec;
  if (!acc) saveSec = section('c-import', 'Import a save', 'cyan', importPanel(() => redraw()));
  else {
    const unk = acc.unknownUnits || [];
    saveSec = section('c-save', 'Save file', 'steel',
      // imported by v1.0.9 or earlier (no reader recorded, no kept files): one more import applies the fixes since
      !acc.reader ? h('aside.status.reimp', { role: 'note' },
        h('p.status-h', h('span.status-dot', { 'aria-hidden': 'true' }), 'Import your save again'),
        h('p', 'This save was imported by v1.0.9 or earlier. Import it once more (Import a newer save, below) to fix units that were missing or at the wrong star, such as the Lost Nation units and Brave Shift forms. After that, future updates refresh it by themselves.')) : null,
      acc.verified ? h('p.ab-t', pill('Verified export', 'green'), ' campaign.json matched the size and SHA-256 checksum recorded in the export\'s manifest, so it is exactly the file Exvius Offline wrote.') : null,
      h('p.ab-t', 'Imported ' + fmt.date(acc.importedAt.slice(0, 10)) + (acc.build ? ' from game build ' + acc.build : '') + '. ',
        fmt.num(acc.units.length) + ' unit copies and ' + fmt.num(Object.values(acc.vcs || {}).reduce((a, b) => a + b, 0)) + ' vision cards went into ', h('a', { href: '#/box' }, 'My Box'),
        '; copies you added by hand are kept, and importing a newer save replaces only what the last one added.'),
      acc.parties?.some(p => p.members.some(m => m && !m.fid)) ? h('p.ab-t', h('b', 'Tip: '), 'import your save again to show every party member at its exact form (NV, NV+ and so on) and to place units this companion has since learned to read.') : null,
      unk.length ? h('p.dim.small', fmt.num(unk.reduce((n, x) => n + x.n, 0)) + ' copies are of forms this companion\'s data does not have, so they are not in the box: ' + unk.map(x => x.id).join(', ') + '.') : null,
      h('details.cp-reimp', h('summary.btn.sm', 'Import a newer save'), importPanel(() => redraw())),
      h('div.cp-forget',
        h('button.btn.sm', { type: 'button', async onclick() {
          if (await ask({ title: 'Forget this save?', text: 'Your account (profile, parties and progress) is removed from this app. The units and vision cards it added stay in My Box.', yes: 'Forget save', no: 'Cancel' })) { forgetSave(false); redraw(); }
        } }, 'Forget this save'),
        h('button.btn.sm', { type: 'button', async onclick() {
          if (await ask({ title: 'Forget save and remove its units?', text: 'Your account is removed from this app, and the units and vision cards this save added are taken out of My Box. Units you added by hand stay.', yes: 'Forget and remove', no: 'Cancel' })) { forgetSave(true); redraw(); }
        } }, 'Forget save and remove its units')));
  }
  return [saveSec, section('c-update', 'Updates', 'gold', updatesPanel())];
}

// The Android app checks GitHub for a newer release and can install it (window.AndroidBridge, see
// android/.../UpdateChecker.java). The website and Docker copies update themselves, so they only show the version.
function updatesPanel() {
  const B = window.AndroidBridge;
  const ver = h('p.ab-t');
  const mine = h('div.cp-upd-log');
  appVersion().then(async v => {
    ver.textContent = v ? 'This copy is version ' + v.version + '.' : '';
    const log = await changelog();
    const at = log.findIndex(x => x.version === v?.version);
    const cur = log[at], older = at >= 0 ? log.slice(at + 1) : [];
    put(mine,
      cur ? [h('p.cp-upd-h', 'What\'s new in v' + cur.version), notesList(cur.changes)] : null,
      older.length ? h('details.cp-upd-old', h('summary', 'Earlier versions'),
        older.map(x => [h('p.cp-upd-h', 'v' + x.version, x.date ? h('span.dim', ' · ' + fmt.date(x.date)) : null), notesList(x.changes)])) : null);
  });
  if (!B?.checkUpdate) return h('div.cp-upd', ver, h('p.ab-t', 'On the website, new versions arrive by themselves: reopen the page to get the latest. The Android app checks for updates here, whenever you open or return to it, and every 30 minutes while it is open.'), mine);
  const status = h('p.cp-upd-st', { role: 'status' });
  const coming = h('div.cp-upd-new');
  const buttons = h('div.cp-upd-b');
  const btn = (label, fn, cls = 'btn.sm') => h('button.' + cls, { type: 'button', onclick: fn }, label);
  const render = d => {
    const st = d?.state || 'idle';
    const latest = d?.latest ? 'v' + String(d.latest).replace(/^v/i, '') : '';
    const words = {
      idle: 'Check GitHub for a newer version of the app.',
      checking: 'Checking for updates…',
      none: 'You have the latest version' + (latest ? ' (' + latest + ')' : '') + '.',
      available: latest + ' is available. Install it now, or leave it for later. Your box, teams and saves are kept.',
      later: latest + ' is waiting. Install it whenever you like.',
      permission: 'Allow FFBE Companion to install apps (Android just opened that setting), then come back and tap Install update.',
      downloading: 'Downloading ' + latest + '…' + (d?.progress >= 0 ? ' ' + d.progress + '%' : '') + ' You can leave the app; the download carries on.',
      paused: 'The download of ' + latest + ' is paused (waiting for a connection)' + (d?.progress >= 0 ? ' at ' + d.progress + '%' : '') + '. It carries on by itself.',
      verifying: 'Checking that the download is complete and matches the release\'s fingerprint…',
      ready: latest + ' is downloaded and checked. Install it now, or delete the download.',
      interrupted: (d?.message || 'The download was interrupted.') + ' Download it again, or delete what was downloaded.',
      installing: 'Opening Android\'s installer…',
      error: d?.message || 'Could not reach GitHub. Check your connection and try again.',
    };
    status.textContent = words[st] || words.idle;
    // the newer version's bullet points, read from its GitHub release notes by the app
    const notes = Array.isArray(d?.notes) ? d.notes.filter(x => typeof x === 'string' && x.trim()).slice(0, 20) : [];
    const waiting = latest && ['available', 'later', 'permission', 'downloading', 'paused', 'verifying', 'ready', 'interrupted', 'installing'].includes(st);
    put(coming, waiting && notes.length ? [h('p.cp-upd-h', 'What\'s new in ' + latest), notesList(notes)] : null);
    const check = btn('Check for updates', () => { render({ state: 'checking' }); B.checkUpdate(); }, 'btn.sm');
    const del = label => (B.deleteUpdate ? btn(label, () => B.deleteUpdate(), 'btn.sm') : null);
    // Install and Later are the same button, side by side: Later only folds the offer away until you tap Install
    if (st === 'available' || st === 'later' || st === 'permission') put(buttons, btn('Install update', () => B.installUpdate(), 'btn.sm.gold'), st === 'available' ? btn('Later', () => render({ ...d, state: 'later' }), 'btn.sm.gold') : null);
    else if (st === 'ready') put(buttons, btn('Install update', () => B.installUpdate(), 'btn.sm.gold'), del('Delete download'));
    else if (st === 'interrupted') put(buttons, btn('Download again', () => B.retryUpdate(), 'btn.sm.gold'), del('Delete download'));
    else if (st === 'downloading' || st === 'paused') put(buttons, del('Cancel download'));
    else if (st === 'checking' || st === 'verifying' || st === 'installing') put(buttons);
    else put(buttons, check);
  };
  const box = h('div.cp-upd', ver, status, coming, buttons, mine);
  const onEvent = e => { if (!box.isConnected) { removeEventListener('app-update', onEvent); return; } render(e.detail); };
  addEventListener('app-update', onEvent);
  render(B.lastUpdateState ? (() => { try { return JSON.parse(B.lastUpdateState()); } catch { return null; } })() : null);
  return box;
}
function put(el, ...kids) { el.replaceChildren(...kids.flat(Infinity).filter(Boolean)); }
const notesList = items => h('ul.cp-upd-notes', items.map(x => h('li', x)));

// Once per new version: after the app (or the website) has updated, a pop-up lists what changed since the version this
// device last ran. A first visit shows nothing; a device that used the app before this was added counts as an update.
export async function whatsNew() {
  const v = await appVersion();
  if (!v?.version) return;
  const KEY = G.id + ':seenVersion';
  let seen = null;
  try { seen = localStorage.getItem(KEY); localStorage.setItem(KEY, v.version); } catch { return; }
  if (seen === v.version) return;
  if (seen == null) {
    let used = false;
    // split.v1 is written on every first visit, so it doesn't count as having used the app
    try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k?.startsWith(G.id + ':') && k !== KEY && k !== G.id + ':split.v1') { used = true; break; } } } catch { /* private mode */ }
    if (!used) return;
  }
  const log = await changelog();
  const cur = log.find(x => x.version === v.version);
  if (!cur?.changes?.length) return;
  await ask({ title: 'Updated to v' + v.version, text: 'What\'s new in this version:', items: cur.changes, yes: 'Got it' });
}

// The Android app's "Update available" prompt, drawn as the app's own pop-up. The app finds the update on launch and
// holds one prompt; takePrompt() hands it over once (now, or in an app-update event if the check finishes later).
export function updatePrompt() {
  const B = window.AndroidBridge;
  if (!B?.takePrompt) return;
  let fromPrompt = false;
  const show = async () => {
    let d; try { d = JSON.parse(B.takePrompt() || 'null'); } catch { d = null; }
    if (!d?.latest) return;
    const latest = 'v' + String(d.latest).replace(/^v/i, '');
    const notes = Array.isArray(d.notes) ? d.notes.filter(x => typeof x === 'string' && x.trim()).slice(0, 20) : [];
    // a download that finished (or was interrupted) while the app was away or asleep: install it or delete it
    if (d.state === 'ready') {
      const pick = await choose({ title: 'Update downloaded',
        text: `FFBE Companion ${latest} has finished downloading and passed its fingerprint check. Your box, teams and saves are kept.` + (notes.length ? ' What\'s new:' : ''),
        items: notes, buttons: [['del', 'Delete download'], ['no', 'Later'], ['yes', 'Install', true]] });
      if (pick === 'yes') { fromPrompt = true; B.installUpdate(); }
      if (pick === 'del') { B.deleteUpdate?.(); toast('Download deleted'); }
      return;
    }
    if (d.state === 'interrupted') {
      const pick = await choose({ title: 'Download interrupted', text: (d.message || 'The download was interrupted.') + ` Download FFBE Companion ${latest} again, or delete what was downloaded?`,
        buttons: [['del', 'Delete download'], ['no', 'Later'], ['yes', 'Download again', true]] });
      if (pick === 'yes') { fromPrompt = true; B.retryUpdate?.(); }
      if (pick === 'del') { B.deleteUpdate?.(); toast('Download deleted'); }
      return;
    }
    const pick = await choose({ title: 'Update available',
      text: `FFBE Companion ${latest} is out (you have v${d.installed || '?'}). Your box, teams and saves are kept.` + (notes.length ? ' What\'s new:' : ''),
      items: notes, buttons: [['skip', 'Skip this version'], ['no', 'Later'], ['yes', 'Install', true]] });
    if (pick === 'skip') B.skipUpdate?.();
    if (pick === 'yes') { fromPrompt = true; B.installUpdate(); toast('Downloading ' + latest + '…'); }
  };
  addEventListener('app-update', async e => {
    const st = e.detail?.state;
    if (e.detail?.prompt) show();
    else if (fromPrompt && st === 'permission') {
      fromPrompt = false;
      if (await ask({ title: 'One more step', text: 'Android needs your permission to install updates for FFBE Companion. Allow it on the screen that just opened, then come back here and tap Install update.', yes: 'Install update', no: 'Not now' })) { fromPrompt = true; B.installUpdate(); }
    } else if (fromPrompt && st === 'interrupted') { fromPrompt = false; toast(e.detail.message || 'The download was interrupted.'); }
    else if (fromPrompt && st === 'error') { fromPrompt = false; toast(e.detail.message || 'The update failed.'); }
    else if (fromPrompt && st === 'installing') fromPrompt = false;
  });
  show();
}

function worldPanel(x, done, chal, nx) {
  const { w } = x;
  const regs = w.regions.map(r => {
    let n = 0, t = 0, c = 0, ct = 0;
    for (const s of r.subs) for (const d of s.d) for (const m of d[2]) { t++; ct += m[2]; if (done.has(m[0])) n++; c += chal[m[0]]?.length || 0; }
    const holdsNext = nx && nx[3] === r;
    const body = h('div.cp-reg-b');
    const det = h('details.cp-reg', { open: holdsNext || null, ontoggle() { if (det.open && !body.childElementCount) body.append(...regionBody(r, done, chal, nx)); } },
      h('summary.cp-reg-s', h('span.cp-reg-t', r.name), h('span.cp-reg-n', `${fmt.num(n)}/${fmt.num(t)}`, ct ? h('span.dim', ` · ${fmt.num(c)}/${fmt.num(ct)} ch.`) : null), bar(n, t, n === t ? 'green' : 'gold')),
      body);
    if (holdsNext) body.append(...regionBody(r, done, chal, nx));
    return det;
  });
  return h('div.cp-world',
    h('div.cp-world-h',
      h('p.cp-world-t', w.name, w.jpName && w.jpName !== w.name ? h('span.dim.small', ` ${w.jpName}`) : null, w.jpOnly ? pill('Japan only', 'red') : null),
      h('p.cp-world-n', h('b', `${pct(x.cleared, x.total)}%`), h('span.dim', ` · ${fmt.num(x.cleared)} of ${fmt.num(x.total)} missions · ${fmt.num(x.chDone)} of ${fmt.num(x.chTotal)} challenges`)),
      bar(x.cleared, x.total, x.cleared === x.total ? 'green' : 'gold')),
    regs);
}

function regionBody(r, done, chal, nx) {
  return r.subs.map(s => h('div.cp-sub',
    r.subs.length > 1 || s.name !== r.name ? h('h3.sub', s.name) : null,
    h('ul.cp-duns', s.d.map(d => {
      const n = d[2].filter(m => done.has(m[0])).length;
      return h('li.cp-dun', { 'data-state': n === d[2].length ? 'done' : n ? 'part' : 'none' },
        h('p.cp-dun-h', h('b', d[1]), h('span.dim.small', ` ${n}/${d[2].length}`)),
        h('ul.cp-ms', d[2].map(m => h('li.cp-m', { 'data-state': done.has(m[0]) ? 'done' : 'none', class: nx && nx[0] === m ? 'next' : null },
          h('span.cp-m-k', { 'aria-hidden': 'true' }),
          h('span.cp-m-t', m[1], m[3] === 'x' ? h('span.dim.small', ' · exploration') : null, nx && nx[0] === m ? h('span.cp-m-nx', ' up next') : null),
          h('span.sr', done.has(m[0]) ? ' (cleared)' : ' (not cleared)'),
          pips(chal[m[0]], m[2])))));
    }))));
}
