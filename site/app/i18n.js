// i18n.js: English only. The other version of the companion translates the site here (Japanese, Bahasa Indonesia); this one
// keeps its words in English, and these are the calls its ported pages make (Skills, Tier List, item and vision card effects).
export const LANG = 'en';
export const nm = s => s;
export const tr = s => s;
// the words a name is searched by: in English, the name itself
export const both = (...l) => l.map(s => s || '').join(' ').toLowerCase();
