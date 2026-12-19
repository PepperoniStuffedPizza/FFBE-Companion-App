// ffbe-search.mjs: data/search.json, the search index (site/app/search-index.js builds the entries; this saves them).
//   node tools/ffbe-search.mjs
// Run LAST, after every build that writes the indexes it reads (items, units, offline, extras, team, kit, save):
// a stale file would search old names. tools/ffbe-audit.mjs warns when it is older than any of them.
// Since 2026-12-17 it also reads: tools/unit-aliases.json (nicknames), every unit's file (Japanese name, ability and
// Limit Burst names), the battles of every event (quests and their bosses) and Exvius Offline's events and banners.
// Then run node tools/check-search.mjs.
import fs from 'node:fs/promises';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { packEntries } from '../site/app/search-index.js';

const ROOT = path.resolve(import.meta.dirname, '..'), DATA = path.join(ROOT, 'site', 'games', 'ffbe', 'data');
const read = f => fs.readFile(path.join(DATA, f), 'utf8').then(JSON.parse);
const opt = f => read(f).catch(() => null);
const readSync = p => JSON.parse(readFileSync(p, 'utf8'));
const [ui, ii, bi, ev, vi, ei] = await Promise.all(['units.json', 'items.json', 'summons-index.json', 'events-index.json', 'visioncards.json', 'espers.json'].map(read));
const eu = await opt(path.join('offline', 'units-index.json')); // units only Exvius Offline has
const eoi = await opt(path.join('offline', 'eo-items.json')); // items only Exvius Offline has (tools/eo-items.mjs)
const eoe = await opt(path.join('offline', 'events.json')); // Exvius Offline's events (tools/ffbe-offline.mjs)
const eob = await opt(path.join('offline', 'banners-index.json')); // and its summons
const hb = await opt('handbook.json'); // the Handbook's guides (tools/ffbe-handbook.mjs)

// nicknames: the wiki's redirects plus the reader's own (tools/unit-aliases.json)
const aliases = {};
const af = path.join(ROOT, 'tools', 'unit-aliases.json');
if (existsSync(af)) { const a = readSync(af); for (const part of [a.wiki, a.own]) for (const [id, names] of Object.entries(part || {})) (aliases[id] ||= []).push(...names); }

// each listed unit's Japanese name and own abilities. A name more than 4 units share ("Fire", "HP +20%") finds
// nothing in particular, so it is left out.
const shift = ui.shiftOf || {}, copies = new Set(ui.copies || []);
const listed = Object.keys(ui.rows).filter(id => !shift[id] && !copies.has(id));
const abOf = {}, share = new Map();
for (const id of listed) {
  const f = path.join(DATA, 'units', `${id}.json`);
  if (!existsSync(f)) continue;
  const u = readSync(f);
  const names = new Set([...(u.skills || []).map(s => s.name), u.lb?.name, ...Object.values(u.lbs || {}).map(l => l?.name), ...Object.values(u.forms || {}).map(f => f?.lb?.name)].filter(n => typeof n === 'string' && n.trim()));
  abOf[id] = { jp: u.nameJp || null, ab: [...names] };
  for (const n of names) share.set(n, (share.get(n) || 0) + 1);
}
const ux = Object.fromEntries(Object.entries(abOf).map(([id, x]) => [id, { jp: x.jp, ab: x.ab.filter(n => share.get(n) <= 4) }]));

// quests: the battles of each event, official (data/battles/<event>.json) and Exvius Offline (data/offline/events/<area>.json)
const quests = [];
const bdir = path.join(DATA, 'battles');
for (const f of existsSync(bdir) ? readdirSync(bdir) : []) {
  const key = f.replace(/\.json$/, ''), e = ev.rows[key];
  if (!e) continue;
  const b = readSync(path.join(bdir, f)).battles || [];
  quests.push({ key, title: e[ev.fields.indexOf('title')], quests: b.map(x => x.name || x.label).filter(Boolean), bosses: [...new Set(b.map(x => x.boss).filter(Boolean))] });
}
const odir = path.join(DATA, 'offline', 'events');
const eoByArea = new Map((eoe?.events || []).map(e => [String(e.area), e]));
for (const f of existsSync(odir) ? readdirSync(odir) : []) {
  const o = readSync(path.join(odir, f)), area = String(o.area ?? f.replace(/\.json$/, '')), meta = eoByArea.get(area);
  // an Exvius Offline event with a wiki page shows on that page
  const key = meta?.key && ev.rows[meta.key] ? meta.key : `eo-${area}`;
  quests.push({ key, title: o.name || meta?.name || key, quests: (o.battles || []).map(x => x.name).filter(Boolean), bosses: [] });
}

const synonyms = existsSync(af) ? readSync(af).words || {} : {};
const cols = packEntries({ ui, ii, bi, ev, vi, ei, eu, eoi, aliases, ux, quests, eoe, eob, synonyms, hb });
const out = JSON.stringify({ about: 'Search index by column (site/app/search-index.js). Built by tools/ffbe-search.mjs.', ...cols });
await fs.writeFile(process.env.SEARCH_OUT || path.join(DATA, 'search.json'), out);
const kinds = cols.t.map(([t, n]) => `${t} ${n}`).join(', ');
console.log(`search.json: ${cols.id.length} entries (${kinds}), ${(out.length / 1024).toFixed(0)} KB`);
