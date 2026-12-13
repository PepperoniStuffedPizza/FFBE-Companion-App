// ffbe-search.mjs: data/search.json, the search index (site/app/search-index.js builds the entries; this saves them).
//   node tools/ffbe-search.mjs
// Run LAST, after every build that writes the indexes it reads (items, units, offline, extras, team, kit, save):
// a stale file would search old names. tools/ffbe-audit.mjs warns when it is older than any of them.
import fs from 'node:fs/promises';
import path from 'node:path';
import { packEntries } from '../site/app/search-index.js';

const DATA = path.resolve(import.meta.dirname, '..', 'site', 'games', 'ffbe', 'data');
const read = f => fs.readFile(path.join(DATA, f), 'utf8').then(JSON.parse);
const [ui, ii, bi, ev, vi, ei] = await Promise.all(['units.json', 'items.json', 'summons-index.json', 'events-index.json', 'visioncards.json', 'espers.json'].map(read));
const eu = await read(path.join('offline', 'units-index.json')).catch(() => null); // units only Exvius Offline has
const eoi = await read(path.join('offline', 'eo-items.json')).catch(() => null); // items only Exvius Offline has
const cols = packEntries({ ui, ii, bi, ev, vi, ei, eu, eoi });
const out = JSON.stringify({ about: 'Search index by column (site/app/search-index.js). Built by tools/ffbe-search.mjs.', built: new Date().toISOString().slice(0, 10), ...cols });
await fs.writeFile(path.join(DATA, 'search.json'), out);
console.log(`search.json: ${cols.id.length} entries, ${(out.length / 1024).toFixed(0)} KB`);
