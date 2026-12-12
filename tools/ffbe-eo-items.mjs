// ffbe-eo-items.mjs: the equipment and materia ids Exvius Offline knows, for the save export (#/team, Export to save).
//
//   node tools/ffbe-eo-items.mjs build   writes site/games/ffbe/data/eo-items.json
//
// Exvius Offline refuses to load a save whose units wear an equipment id missing from its F_EQUIP_ITEM_MST
// (player_state.state_coherence_issues, "equips unknown item"), so the export only ever ADDS items whose ids are on
// this list. Its game data ships as zip packs on its GitHub releases (data/latest.json lists them, later packs
// overriding earlier ones). Only the end of each pack is read (its file list, by HTTP Range), then just the two
// master files from the newest pack that has them: about 300 KB in all, never the packs themselves. Each file is
// checked against its zip CRC-32. Nothing from the packs is run: the files are parsed as JSON lines and only the
// id field of each row is kept.
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'site/games/ffbe/data/eo-items.json');
const LATEST = 'https://raw.githubusercontent.com/Elvlin/exvius-offline/main/data/latest.json';
// the id token of each master (the same keys Exvius Offline's player_state reads them by)
const FILES = { equip: ['static/mst_decoded/F_EQUIP_ITEM_MST.ndjson', 'J1YX9kmM'], materia: ['static/mst_decoded/F_MATERIA_MST.ndjson', 'H5jBL0Vf'] };
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

const range = async (url, a, b) => {
  const r = await fetch(url, { headers: { Range: `bytes=${a}-${b}` }, redirect: 'follow' });
  if (r.status !== 206) throw new Error(`${url}: HTTP ${r.status} (no range support)`);
  return Buffer.from(await r.arrayBuffer());
};
const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = b => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

// a pack's file list: { name -> { method, csz, usz, lo, crc } }, read from its central directory (zip64 aware)
async function listing(url, size) {
  const tail = await range(url, Math.max(0, size - 65557), size - 1);
  let e = tail.length - 22;
  while (e >= 0 && tail.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error(`${url}: no zip end record`);
  let n = tail.readUInt16LE(e + 10), cdSize = tail.readUInt32LE(e + 12), cdOff = tail.readUInt32LE(e + 16);
  if (cdOff === 0xffffffff || n === 0xffff || cdSize === 0xffffffff) {
    if (tail.readUInt32LE(e - 20) !== 0x07064b50) throw new Error(`${url}: zip64 locator missing`);
    const at = Number(tail.readBigUInt64LE(e - 20 + 8)), z = await range(url, at, at + 55);
    n = Number(z.readBigUInt64LE(32)); cdSize = Number(z.readBigUInt64LE(40)); cdOff = Number(z.readBigUInt64LE(48));
  }
  if (cdSize > 64 << 20) throw new Error(`${url}: file list too large`);
  const cd = await range(url, cdOff, cdOff + cdSize - 1), out = new Map();
  for (let i = 0, q = 0; i < n && q + 46 <= cd.length; i++) {
    if (cd.readUInt32LE(q) !== 0x02014b50) throw new Error(`${url}: bad file list`);
    const nl = cd.readUInt16LE(q + 28), xl = cd.readUInt16LE(q + 30), cl = cd.readUInt16LE(q + 32);
    const name = cd.subarray(q + 46, q + 46 + nl).toString();
    let csz = cd.readUInt32LE(q + 20), usz = cd.readUInt32LE(q + 24), lo = cd.readUInt32LE(q + 42);
    for (let x = q + 46 + nl, end = x + xl; x + 4 <= end;) {
      const id = cd.readUInt16LE(x), sz = cd.readUInt16LE(x + 2);
      if (id === 1) { let k = x + 4; if (usz === 0xffffffff) { usz = Number(cd.readBigUInt64LE(k)); k += 8; } if (csz === 0xffffffff) { csz = Number(cd.readBigUInt64LE(k)); k += 8; } if (lo === 0xffffffff) lo = Number(cd.readBigUInt64LE(k)); }
      x += 4 + sz;
    }
    out.set(name, { method: cd.readUInt16LE(q + 10), csz, usz, lo, crc: cd.readUInt32LE(q + 16) });
    q += 46 + nl + xl + cl;
  }
  return out;
}
async function fetchEntry(url, f) {
  if (f.usz > 32 << 20 || f.csz > 32 << 20) throw new Error('entry too large');
  const head = await range(url, f.lo, f.lo + 29);
  if (head.readUInt32LE(0) !== 0x04034b50) throw new Error('bad local header');
  const start = f.lo + 30 + head.readUInt16LE(26) + head.readUInt16LE(28);
  const raw = await range(url, start, start + f.csz - 1);
  const data = f.method === 8 ? zlib.inflateRawSync(raw, { maxOutputLength: 64 << 20 }) : f.method === 0 ? raw : null;
  if (!data) throw new Error(`packing method ${f.method}`);
  if (data.length !== f.usz || crc32(data) !== f.crc) throw new Error('CRC or size mismatch');
  return data;
}

async function cmdBuild() {
  const latest = await (await fetch(LATEST)).json();
  if (!Array.isArray(latest.packs)) throw new Error('latest.json: no packs');
  // the newest pack holding each file wins (packs apply in order)
  const found = {};
  for (const p of latest.packs) {
    if (!/^https:\/\/github\.com\/Elvlin\/exvius-offline\/releases\/download\//.test(p.url)) continue;
    const files = await listing(p.url, p.size);
    for (const [k, [name]] of Object.entries(FILES)) if (files.has(name)) found[k] = { pack: p.id, url: p.url, f: files.get(name) };
    log(p.id, 'listed');
  }
  const out = { about: 'Equipment and materia ids in Exvius Offline\'s game data (tools/ffbe-eo-items.mjs). The save export adds only items on this list.', version: latest.version, from: {} };
  for (const [k, [name, key]] of Object.entries(FILES)) {
    const hit = found[k];
    if (!hit) throw new Error(`${name} is in no pack`);
    const text = (await fetchEntry(hit.url, hit.f)).toString('utf8');
    const ids = new Set();
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      const v = JSON.parse(line)[key];
      if (/^\d{6,12}$/.test(String(v))) ids.add(String(v));
    }
    out[k] = [...ids].sort();
    out.from[k] = hit.pack;
    log(k, ids.size, 'ids from', hit.pack);
  }
  await fs.writeFile(OUT, JSON.stringify(out));
  log('wrote', path.relative(ROOT, OUT), (await fs.stat(OUT)).size, 'bytes');
}

const step = process.argv[2];
if (step === 'build') await cmdBuild();
else console.log('usage: node tools/ffbe-eo-items.mjs build');
