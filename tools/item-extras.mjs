// item-extras.mjs: what the other version of the companion's item build adds to each item page, kept here and laid
// over our own item files (2026-12-19). Our item cache (the datamines and wiki pages ffbe-items.mjs reads) isn't in
// this repo, so its newer fields come from its built files instead, matched by item key:
//   name / jpName  an English name for a Japan-only item (Exvius Offline's text tables, or that build's own translation,
//                  written "English (日本語)"), its Japanese name kept in jpName
//   usage          the wiki's "Usage" lines (what a ticket or key item is for)
//   convert        a unit fragment: what turning a spare copy of its unit into fragments gives
//   grants         per granted skill, in order: its English name and who it is for ("u:<ids>", "g:1|2", "r:<rule>")
//   offers         per thing a currency buys, in order: the item a recipe crafts, the unit or vision card id, a wiki icon
//
//   node tools/item-extras.mjs take <their data/items folder>   write tools/item-extras.json
//   node tools/item-extras.mjs apply                             lay it over data/items/*.json, items.json, team-gear.json
// Run apply after every `node tools/ffbe-items.mjs build`, then ffbe-skills, ffbe-itemtags and ffbe-search.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..'), DATA = path.join(ROOT, 'site', 'games', 'ffbe', 'data'), OUT = path.join(ROOT, 'tools', 'item-extras.json');
const J = p => JSON.parse(fs.readFileSync(p, 'utf8'));
const [cmd, arg] = process.argv.slice(2);

if (cmd === 'take') {
  const X = {};
  for (const f of fs.readdirSync(arg)) {
    const ours = path.join(DATA, 'items', f);
    if (!fs.existsSync(ours)) continue;
    const a = J(ours), b = J(path.join(arg, f)), x = {};
    if (b.jpName && b.name !== a.name) Object.assign(x, { name: b.name, jpName: b.jpName });
    if (b.usage?.length) x.usage = b.usage;
    if (b.get?.convert?.length) x.convert = b.get.convert;
    const ga = a.grants || [], gb = b.grants || [];
    if (gb.length === ga.length && gb.some((g, i) => g.req || g.name !== ga[i].name)) x.grants = gb.map((g, i) => [g.name === ga[i].name ? 0 : g.name, g.req || 0]);
    const ob = (b.use?.exchangesFor || []).map(o => [o.type, o.key || '', o.name, o.crafts || 0, o.id || 0, o.icon || 0]);
    if (ob.some(o => o[3] || o[4] || o[5])) x.offers = ob;
    if (Object.keys(x).length) X[a.key || f.slice(0, -5)] = x;
  }
  fs.writeFileSync(OUT, JSON.stringify({ about: 'Item page extras from the other version of the companion\'s item build (tools/item-extras.mjs).', items: X }));
  console.log(`item-extras.json: ${Object.keys(X).length} items, ${(fs.statSync(OUT).size / 1024).toFixed(0)} KB`);
} else if (cmd === 'apply') {
  const X = J(OUT).items, ix = J(path.join(DATA, 'items.json')), tg = J(path.join(DATA, 'team-gear.json'));
  const n = { name: 0, usage: 0, convert: 0, grants: 0, req: 0, offers: 0, missed: 0 };
  for (const [key, x] of Object.entries(X)) {
    const file = path.join(DATA, 'items', `${key}.json`);
    if (!fs.existsSync(file)) continue;
    const d = J(file);
    if (x.name) {
      // the name ours had is the Japanese one: that is what jpName keeps (a rebuild gives the Japanese name again)
      if (d.name === x.jpName || d.jpName) { d.name = x.name; d.jpName = x.jpName; n.name++; }
      if (ix.rows[key] && ix.rows[key][0] === x.jpName) ix.rows[key][0] = x.name;
      if (tg.rows?.[key] && tg.rows[key][0] === x.jpName) tg.rows[key][0] = x.name;
    }
    if (x.usage) { d.usage = x.usage; n.usage++; }
    if (x.convert) { d.get = { ...(d.get || {}), convert: x.convert }; n.convert++; }
    if (x.grants && (d.grants || []).length === x.grants.length) {
      d.grants.forEach((g, i) => {
        const [nm, req] = x.grants[i];
        // the item's own effect lines name the skill too ("Grant 'ファミチキンナイフ' passive")
        if (nm && nm !== g.name) { const was = g.name; d.effects = (d.effects || []).map(t => t.split(`'${was}'`).join(`'${nm}'`)); g.name = nm; }
        if (req) { g.req = req; n.req++; }
      });
      n.grants++;
    }
    const offers = d.use?.exchangesFor || [];
    if (x.offers && offers.length) {
      const aligned = offers.length === x.offers.length && offers.every((o, i) => o.type === x.offers[i][0] && (o.key || '') === x.offers[i][1]);
      offers.forEach((o, i) => {
        const m = aligned ? x.offers[i] : x.offers.find(y => y[0] === o.type && (y[1] || '') === (o.key || '') && y[2] === o.name);
        if (!m) { n.missed++; return; }
        if (m[3]) o.crafts = m[3]; if (m[4]) o.id = m[4]; if (m[5]) o.icon = m[5];
      });
      n.offers++;
    }
    fs.writeFileSync(file, JSON.stringify(d));
  }
  fs.writeFileSync(path.join(DATA, 'items.json'), JSON.stringify(ix));
  fs.writeFileSync(path.join(DATA, 'team-gear.json'), JSON.stringify(tg));
  console.log(`item extras: ${n.name} English names, ${n.usage} usage notes, ${n.convert} fragment conversions, ${n.grants} items' skills (${n.req} with who they are for), ${n.offers} shops' offers (${n.missed} offers not matched)`);
} else console.log('usage: node tools/item-extras.mjs take <their data/items folder> | apply');
