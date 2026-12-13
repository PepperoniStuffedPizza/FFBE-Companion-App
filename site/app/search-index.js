// search-index.js: what the search looks through, built from the data indexes. One module for both sides:
// tools/ffbe-search.mjs writes it once into data/search.json, so the browser loads one small file instead of the six
// big indexes (units, items, banners, events, vision cards, espers); the app builds it itself only when that file is
// missing. Plain functions, no DOM: it runs in Node too.
const rows = ix => (ix ? Object.entries(ix.rows).map(([id, a]) => { const o = { id }; ix.fields.forEach((k, i) => (o[k] = a[i])); return o; }) : []);
const ROUTE = { 'Vision Card': 'vc', Esper: 'esper', Unit: 'unit', Equipment: 'item', Materia: 'item', Item: 'item', Banner: 'banner', Event: 'event' };
// the one text normaliser search uses (core.js search() imports it): lower case, accents split off, punctuation to spaces
export const norm = s => s.toLowerCase().normalize('NFKD').replace(/[^\w\s+]/g, ' ').replace(/\s+/g, ' ').trim();
const srv = s => (s === 'JP' ? 'jp japan' : 'global');

// Stored by column (smaller than rows once compressed): t = [[type, how many]...] in order (results tie-break by that
// order), then id, name, icon (the entry's id inside its icon path written as *), words (one string) and cat (an
// item's category, '' for the rest).
export function packEntries({ ui, ii, bi, ev, vi, ei, eu, eoi }) {
  const tags = ui?.kitTags || [], shift = ui?.shiftOf || {}, copies = new Set(ui?.copies || []);
  return [
    ...rows(vi).map(v => ['Vision Card', v.id, v.name, v.icon, ['vision card vc', v.acquisition, v.top, srv(v.server)]]),
    ...rows(ei).map(e => ['Esper', e.id, e.name, e.thumb, ['esper', e.role, e.location]]),
    // each unit once: a Brave Shift form is on its unit's page. Kit tags ("group|value") add magic types and abilities;
    // a magic tag says "Blue Magic" (the game's wording) and also answers to "Blue Mage", the way players say it
    // story copies (ui.copies) are left out: each has a real unit of the same name
    ...rows(ui).filter(u => !shift[u.id] && !copies.has(u.id)).map(u => {
      const kit = (u.kit || []).map(i => tags[i] || '');
      return ['Unit', u.id, u.name, u.icon, [u.role, u.rarity, u.maxRarity, u.origin, ui.gameWords?.[u.origin], ...(u.elements || []), ...(u.tags || []),
        ...kit.filter(t => t.startsWith('cat|')).map(t => t.slice(4)),
        ...kit.filter(t => t.startsWith('magic|') || t.startsWith('trait|')).map(t => t.split('|')[1]),
        ...kit.filter(t => t.startsWith('magic|')).map(t => t.slice(6).replace(/ Magic$/, ' Mage'))]];
    }),
    // units only the Exvius Offline fan project has (Christmas Thief Xon): their own page, #/unit/eo-<id>
    ...rows(eu).map(u => ['Unit', `eo-${u.id}`, u.name, u.icon, [u.role, u.rarity, ...(u.tags || []), 'exvius offline', 'offline only']]),
    // items only Exvius Offline has (raid coins, its tickets, Christmas Thief Xon's trust rewards): #/item/eo-<key>
    ...rows(eoi).map(i => [i.kind === 'equipment' ? 'Equipment' : i.kind === 'materia' ? 'Materia' : 'Item', i.id, i.name, i.icon, ['exvius offline', 'offline only', i.kind]]),
    ...rows(ii).map(i => [i.kind === 'equip' ? 'Equipment' : i.kind === 'materia' ? 'Materia' : 'Item', i.id, i.name, i.icon, [i.category, i.type, srv(i.server)], i.category || i.type]),
    ...rows(bi).filter(b => b.units).map(b => ['Banner', b.id, b.name, '', [srv(b.server), b.date.slice(0, 4), 'summon banner']]),
    ...rows(ev).map(e => ['Event', e.id, e.title, '', [e.type, srv(e.server), (e.start || '').slice(0, 4)]]),
  ].map(([t, id, name, icon, words, cat]) => {
    // stored normalised, each word once and none the name already has: search scores a query word by its best match
    // among the name's words then these, so repeats never change a result (and the first of each is kept, in order)
    const seen = new Set(norm(name).split(' '));
    const w = norm(words.filter(Boolean).map(String).join(' ')).split(' ').filter(x => x && !seen.has(x) && seen.add(x));
    return [t, id, name, icon || '', w.join(' '), cat || ''];
  }).reduce((o, [t, id, name, icon, words, cat]) => {
    const last = o.t[o.t.length - 1];
    if (last?.[0] === t) last[1]++; else o.t.push([t, 1]);
    o.id.push(id); o.name.push(name); o.icon.push(icon.replace(id, '*')); o.words.push(words); o.cat.push(cat);
    return o;
  }, { t: [], id: [], name: [], icon: [], words: [], cat: [] });
}

// columns -> the entries search() takes. A banner shows the premium currency's icon.
export function unpackEntries(p, bannerIcon) {
  const out = [];
  let i = 0;
  for (const [type, n] of p.t) for (const end = i + n; i < end; i++) {
    const id = p.id[i], icon = p.icon[i].replace('*', id);
    out.push({ type, id, name: p.name[i], icon: icon || (type === 'Banner' ? bannerIcon : undefined), route: `#/${ROUTE[type]}/${id}`, words: [p.words[i]], category: p.cat[i] || undefined });
  }
  return out;
}
