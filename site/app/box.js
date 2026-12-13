// box.js: "My Box", the units (and vision cards) the reader owns, kept in this browser.
// One record per copy, so a box can hold a 7★ and a 5★ of the same unit, or NV copies at different EX levels.
// Storage: localStorage "<game>:box" = { v: 1, units: { uid: [{ f: '7★' }, { f: 'NV', ex: 2 }] }, vcs: { id: n }, added: { key: time },
//   reserve: { uid: 1 } } (units the reader keeps in reserve: the Team Builder can leave them out)
// Copies filled from a game save carry s: 1, and saveVcs holds the vision-card counts it added, so importing a
// newer save replaces exactly those and keeps whatever was added by hand.
// Each copy can also carry its own details (shown and edited on #/box/<uid>, boxunit.js): lv (absent = the form's
// max level), pots and doors ([HP, MP, ATK, DEF, MAG, SPR]), lb, eq ({ slot 1-6: equipment id }), mat ([materia ids]),
// and from a save its fid (exact form id) and iid (the save's copy id).
import { G, load, rows, h, img, fmt, store, toast, search, ask, cmp } from './core.js';
import { why, quick, filterSheet, section } from './views.js';
import { isOffline, scoped } from './offline.js';
import { eoUnits } from './units.js';

// one box per side: "box" (Official) and "offline.box" (Exvius Offline, where a save import fills it)
const KEY = () => scoped('box');
const empty = () => ({ v: 1, units: {}, vcs: {}, added: {}, reserve: {} });
export function readBox() {
  const b = store.get(KEY(), null);
  return b && b.v === 1 ? { ...empty(), ...b } : empty();
}
export function writeBox(b) { store.set(KEY(), b); dispatchEvent(new CustomEvent('box-change')); }
// reserves: units marked to sit out of team building (the mark stays if the last copy goes, so a re-import keeps it)
export const isReserve = id => !!readBox().reserve[id];
export function setReserve(id, on) {
  const b = readBox();
  b.reserve = { ...b.reserve };
  if (on) b.reserve[id] = 1; else delete b.reserve[id];
  writeBox(b);
}

// units: [{ uid, f, ex? }] one per copy; vcs: { id: copies }. Returns what changed.
export function fillFromSave(units, vcs, prevOwned = null) {
  const b = readBox();
  const now = Date.now();
  // a refresh (prevOwned: what the save gave last time): a save copy whose details were changed by hand in My Box
  // keeps each changed detail; everything else, and which unit it belongs to, comes from the new read. Copies are
  // matched by their own id in the save (iid).
  const before = new Map(), orig = new Map();
  if (prevOwned) {
    for (const list of Object.values(b.units)) for (const c of list) if (c.s && c.iid) before.set(c.iid, c);
    for (const o of prevOwned) if (o.iid) orig.set(o.iid, saveCopy(o));
  }
  const same = (x, y) => JSON.stringify(x ?? null) === JSON.stringify(y ?? null);
  for (const [id, list] of Object.entries(b.units)) {
    const keep = list.filter(c => !c.s);
    if (keep.length) b.units[id] = keep; else { delete b.units[id]; delete b.added[`u:${id}`]; }
  }
  for (const [id, n] of Object.entries(b.saveVcs || {})) {
    const left = (b.vcs[id] || 0) - n;
    if (left > 0) b.vcs[id] = left; else { delete b.vcs[id]; delete b.added[`v:${id}`]; }
  }
  for (const c of units) {
    const copy = saveCopy(c), was = c.iid && before.get(c.iid), o = c.iid && orig.get(c.iid);
    if (was && o) for (const k of new Set([...Object.keys(was), ...Object.keys(o)])) if (k !== 's' && !same(was[k], o[k])) { if (was[k] === undefined) delete copy[k]; else copy[k] = was[k]; }
    (b.units[c.uid] ??= []).push(copy);
    b.added[`u:${c.uid}`] ??= now;
  }
  for (const [id, n] of Object.entries(vcs)) { b.vcs[id] = (b.vcs[id] || 0) + n; b.added[`v:${id}`] ??= now; }
  b.saveVcs = { ...vcs };
  writeBox(b);
  return { units: new Set(units.map(c => c.uid)).size, copies: units.length, vcs: Object.keys(vcs).length };
}
// take the save's copies back out of the box (hand-added ones stay)
export function clearSaveCopies() { return fillFromSave([], {}); }

// a box copy from one of the save's copies (the account's "owned" list): its star, EX and its own details
function saveCopy(c) {
  const copy = { f: c.f, s: 1 };
  if (c.ex) copy.ex = c.ex;
  for (const k of ['fid', 'iid', 'lv', 'lb', 'pots', 'doors', 'eq', 'mat']) if (c[k] != null && c[k] !== 0) copy[k] = Array.isArray(c[k]) ? [...c[k]] : typeof c[k] === 'object' ? { ...c[k] } : c[k];
  return copy;
}
// Boxes filled before copies kept their details: give each save copy the details of the save's copy at the same
// place (both lists come from the save's roster in the same order). Changes nothing if the counts don't line up.
export function upgradeSaveCopies(owned) {
  if (!owned?.length) return false;
  const b = readBox();
  const byUnit = new Map();
  for (const o of owned) (byUnit.get(o.uid) || byUnit.set(o.uid, []).get(o.uid)).push(o);
  let changed = false;
  for (const [uid, list] of Object.entries(b.units)) {
    const mine = list.filter(c => c.s && c.lv == null && !c.iid);
    const theirs = byUnit.get(uid) || [];
    if (!mine.length || mine.length !== theirs.length) continue;
    mine.forEach((c, i) => { if (theirs[i].f !== c.f) return; Object.assign(c, saveCopy(theirs[i]), c.ex ? { ex: c.ex } : {}); changed = true; });
  }
  if (changed) writeBox(b);
  return changed;
}

/* ---------- forms a unit can be held at ---------- */
// base..max stars; NV-capable units add NV and NV+ (NV copies also carry an EX level 0-3)
export function formsFor(base, max) {
  const n = s => parseInt(s, 10);
  const nv = base === 'NV' || max === 'NV' || max === 'NV+';
  if (base === 'NV') return ['NV', 'NV+'];
  if (!n(base)) return ['3★', '4★', '5★', '6★', '7★', 'NV', 'NV+'];
  const top = nv ? 7 : n(max) || n(base);
  const out = [];
  for (let r = n(base); r <= top; r++) out.push(`${r}★`);
  return nv ? [...out, 'NV', 'NV+'] : out;
}
export const isNV = f => f === 'NV' || f === 'NV+';
const RANK = { 'NV+': 9, NV: 8, '7★': 7, '6★': 6, '5★': 5, '4★': 4, '3★': 3 };
export const formLabel = c => (isNV(c.f) ? `${c.f}${c.ex ? ` EX${c.ex}` : ''}` : c.f);
export const bestForm = list => [...(list || [])].sort((a, b) => (RANK[b.f] || 0) - (RANK[a.f] || 0) || (b.ex || 0) - (a.ex || 0))[0] || null;
// "7★ ×2 · NV EX3" — copies grouped by label
export function summary(list) {
  const m = new Map();
  for (const c of [...(list || [])].sort((a, b) => (RANK[b.f] || 0) - (RANK[a.f] || 0) || (b.ex || 0) - (a.ex || 0))) m.set(formLabel(c), (m.get(formLabel(c)) || 0) + 1);
  return [...m].map(([k, n]) => (n > 1 ? `${k} ×${n}` : k)).join(' · ');
}

/* ---------- a box file from someone's Export: untrusted, so only known ids, forms and sane numbers are kept ---------- */
const BOX_FORMS = new Set(['1★', '2★', '3★', '4★', '5★', '6★', '7★', 'NV', 'NV+']);
// a copy's own details from a file: whole numbers in range and digit-only ids, nothing else
const DIGITS = /^\d{1,12}$/;
function cleanDetails(c) {
  const out = {};
  const int = (v, lo, hi) => (Number.isInteger(v) && v >= lo && v <= hi ? v : null);
  if (int(c.lv, 1, 999) != null) out.lv = c.lv;
  if (int(c.lb, 1, 99) != null) out.lb = c.lb;
  for (const k of ['pots', 'doors']) if (Array.isArray(c[k]) && c[k].length === 6 && c[k].every(v => int(v, 0, 99999) != null) && c[k].some(Boolean)) out[k] = [...c[k]];
  if (c.eq && typeof c.eq === 'object' && !Array.isArray(c.eq)) {
    const eq = {};
    for (const [k, v] of Object.entries(c.eq)) if (/^[1-6]$/.test(k) && typeof v === 'string' && DIGITS.test(v)) eq[k] = v;
    if (Object.keys(eq).length) out.eq = eq;
  }
  if (Array.isArray(c.mat)) {
    const mat = c.mat.slice(0, 6).map(v => (typeof v === 'string' && DIGITS.test(v) ? v : ''));
    while (mat.length && !mat.at(-1)) mat.pop();
    if (mat.length) out.mat = mat;
  }
  if (typeof c.fid === 'string' && DIGITS.test(c.fid)) out.fid = c.fid;
  return out;
}
function cleanBoxFile(d, units, vcs) {
  if (!d || typeof d !== 'object' || d.v !== 1 || !d.units || typeof d.units !== 'object' || Array.isArray(d.units)) throw new Error('this is not a My Box export');
  const out = { units: {}, vcs: {}, added: {}, reserve: {} };
  for (const [id, list] of Object.entries(d.units).slice(0, 20000)) {
    if (!/^\d{1,12}$/.test(id) || !units.has(id) || !Array.isArray(list)) continue;
    const copies = list.slice(0, 200).filter(c => c && BOX_FORMS.has(c.f)).map(c => ({ f: c.f, ...(Number.isInteger(c.ex) && c.ex >= 1 && c.ex <= 3 && (c.f === 'NV' || c.f === 'NV+') ? { ex: c.ex } : {}), ...cleanDetails(c) }));
    if (copies.length) { out.units[id] = copies; out.added[`u:${id}`] = Number.isFinite(d.added?.[`u:${id}`]) ? d.added[`u:${id}`] : Date.now(); }
  }
  for (const [id, n] of Object.entries(d.vcs && typeof d.vcs === 'object' ? d.vcs : {}).slice(0, 20000)) {
    if (/^\d{1,12}$/.test(id) && vcs.has(id) && Number.isInteger(n) && n > 0) { out.vcs[id] = Math.min(n, 9999); out.added[`v:${id}`] = Date.now(); }
  }
  for (const id of Object.keys(d.reserve && typeof d.reserve === 'object' ? d.reserve : {}).slice(0, 20000)) if (/^\d{1,12}$/.test(id) && units.has(id)) out.reserve[id] = 1;
  if (!Object.keys(out.units).length && !Object.keys(out.vcs).length) throw new Error('no units or vision cards this companion knows are in it');
  return out;
}

/* ---------- the editor: a dialog listing each copy ---------- */
export function openUnitEditor(u, onDone) {
  const forms = formsFor(u.rarity, u.maxRarity);
  const b = readBox();
  let copies = (b.units[u.id] || []).map(c => ({ ...c }));
  const listEl = h('ul.copies');
  const save = () => {
    const nb = readBox();
    if (copies.length) { nb.units[u.id] = copies; nb.added[`u:${u.id}`] ??= Date.now(); }
    else { delete nb.units[u.id]; delete nb.added[`u:${u.id}`]; }
    writeBox(nb);
  };
  const draw = () => {
    listEl.replaceChildren(...(copies.length ? copies.map((c, i) => h('li.copy',
      h('span.copy-n', `#${i + 1}`),
      h('div.copy-forms', { role: 'group', 'aria-label': `Copy ${i + 1} rarity` }, forms.map(f => h('button.chip.sm', { type: 'button', 'aria-pressed': String(c.f === f), onclick() { c.f = f; if (!isNV(f)) delete c.ex; save(); draw(); } }, f))),
      isNV(c.f) ? h('div.copy-ex', { role: 'group', 'aria-label': `Copy ${i + 1} EX level` }, h('span.dim.small', 'EX'),
        [0, 1, 2, 3].map(x => h('button.chip.sm', { type: 'button', 'aria-pressed': String((c.ex || 0) === x), onclick() { c.ex = x || undefined; if (!x) delete c.ex; save(); draw(); } }, String(x)))) : null,
      h('button.copy-x', { type: 'button', 'aria-label': `Remove copy ${i + 1}`, onclick() { copies.splice(i, 1); save(); draw(); } }, '×'),
      h('a.linkbtn.copy-more', { href: `#/box/${u.id}${i ? `?copy=${i}` : ''}`, onclick() { dlg.close(); } }, `Level, stats and equipment${c.lv && c.lv < 999 ? ` (Lv ${c.lv})` : ''}`)))
      : [h('li.dim', 'Not in your box yet. Add a copy below.')]));
  };
  const res = h('label.tswitch.copy-res', h('input', { type: 'checkbox', role: 'switch', checked: isReserve(u.id) || null, onchange(e) { setReserve(u.id, e.target.checked); } }),
    h('span', 'In reserve: the Team Builder can leave it out'));
  const add = h('div.copy-add', h('span.fg-l', 'Add a copy'),
    h('div.fg-chips', forms.map(f => h('button.chip', { type: 'button', onclick() { copies.push({ f }); save(); draw(); } }, `+ ${f}`))));
  const dlg = h('dialog.boxdlg', { 'aria-label': `${u.name} in your box` },
    h('div.bd-head', u.icon ? img(u.icon, '', { w: 56, h: 38, cls: 'uic' }) : null, h('div', h('p.bd-t', u.name), h('p.dim.small', `${u.rarity}${u.maxRarity && u.maxRarity !== u.rarity ? ` → ${u.maxRarity}` : ''} · each copy can sit at its own rarity`))),
    listEl, add, res,
    h('div.bd-foot', h('a.linkbtn', { href: `#/unit/${u.id}`, onclick() { dlg.close(); } }, 'Open unit page'), h('button.btn.sm', { type: 'button', onclick() { dlg.close(); } }, 'Done')));
  // only its buttons (and Escape / Back) close it: a stray tap outside must not (as with every pop-up in the app)
  dlg.addEventListener('close', () => { dlg.remove(); onDone?.(); });
  document.body.append(dlg);
  draw();
  dlg.showModal();
}

/* ---------- a box button for unit and vision card pages ---------- */
export function boxButton(kind, rec) {
  const btn = h('button.boxbtn', { type: 'button' });
  const draw = () => {
    const b = readBox();
    const have = kind === 'unit' ? b.units[rec.id] : b.vcs[rec.id];
    const ic = G.cfg.nav.find(n => n.route === 'box')?.icon;
    btn.replaceChildren(ic ? img(ic, '', { w: 22, h: 22 }) : null,
      h('span', kind === 'unit' ? (have?.length ? `In your box: ${summary(have)}` : 'Add to my box') : (have ? `In your box ×${have}` : 'Add to my box')));
    btn.setAttribute('aria-pressed', String(!!(kind === 'unit' ? have?.length : have)));
  };
  btn.addEventListener('click', () => {
    if (kind === 'unit') return openUnitEditor(rec, draw);
    const b = readBox();
    b.vcs[rec.id] = (b.vcs[rec.id] || 0) + 1; b.added[`v:${rec.id}`] ??= Date.now();
    writeBox(b); draw(); toast(`${rec.name} added to your box`);
  });
  draw();
  const wrap = h('div.boxctl', btn);
  if (kind === 'vc') wrap.append(h('button.copy-x', { type: 'button', 'aria-label': 'Remove one copy', onclick() {
    const b = readBox(); if (!b.vcs[rec.id]) return;
    b.vcs[rec.id]--; if (!b.vcs[rec.id]) { delete b.vcs[rec.id]; delete b.added[`v:${rec.id}`]; }
    writeBox(b); draw();
  } }, '−'));
  return wrap;
}

/* =========================================================
   My Box page
   ========================================================= */
export async function boxView(id, params) {
  // #/box/<unit id>: that unit's copies, each with its own level, stats and equipment
  if (id) return (await import('./boxunit.js')).boxUnitView(id, params);
  // a box filled from a save before copies kept their details gets them from the imported save (Offline side)
  if (isOffline()) { try { const acc = (await import('./save.js')).readAccount(); if (acc?.owned) upgradeSaveCopies(acc.owned); } catch { /* no save */ } }
  const [ui, vi] = await Promise.all([load('data/units.json'), load('data/visioncards.json')]);
  const units = new Map([...rows(ui), ...await eoUnits()].map(u => [u.id, u])); // with the units only Exvius Offline has
  const vcs = new Map(rows(vi).map(v => [v.id, v]));
  const st = Object.assign({ kind: null, form: null, server: null, res: null, sort: 'added' }, store.get('box.filter', {}));
  const grid = h('div.boxgrid'), count = h('p.status-line', { role: 'status' }), stats = h('div.answers', { role: 'list' });

  const entries = () => {
    const b = readBox();
    return [
      ...Object.entries(b.units).filter(([id]) => units.has(id)).map(([id, list]) => ({ kind: 'unit', id, rec: units.get(id), list, added: b.added[`u:${id}`] || 0, res: !!b.reserve[id] })),
      ...Object.entries(b.vcs).filter(([id]) => vcs.has(id)).map(([id, n]) => ({ kind: 'vc', id, rec: vcs.get(id), n, added: b.added[`v:${id}`] || 0 })),
    ];
  };
  const draw = () => {
    const all = entries();
    const uAll = all.filter(e => e.kind === 'unit');
    const copies = uAll.reduce((n, e) => n + e.list.length, 0);
    const nv = uAll.filter(e => e.list.some(c => isNV(c.f))).length;
    stats.replaceChildren(
      quick('Units', h('b.big', fmt.num(uAll.length)), `${fmt.num(copies)} copies`),
      quick('Neo Vision', h('b.big', fmt.num(nv)), 'units with an NV copy'),
      quick('7★', h('b.big', fmt.num(uAll.filter(e => e.list.some(c => c.f === '7★')).length)), 'units'),
      quick('Vision Cards', h('b.big', fmt.num(all.filter(e => e.kind === 'vc').length)), `${fmt.num(all.filter(e => e.kind === 'vc').reduce((n, e) => n + e.n, 0))} copies`));
    let shown = nShown = all.filter(e => (!st.kind || e.kind === st.kind) && (!st.server || e.rec.server === st.server) && (!st.form || (e.kind === 'unit' && e.list.some(c => c.f === st.form))) && (!st.res || (e.kind === 'unit' && (st.res === 'in') === e.res)));
    shown.sort(st.sort === 'name' ? (a, b) => cmp(a.rec.name, b.rec.name)
      : st.sort === 'rarity' ? (a, b) => (RANK[bestForm(b.list)?.f] || 0) - (RANK[bestForm(a.list)?.f] || 0) || cmp(a.rec.name, b.rec.name)
        : (a, b) => b.added - a.added);
    count.textContent = all.length ? `${fmt.num(shown.length)} of ${fmt.num(all.length)} in your box` : '';
    // drawn in batches of 120: an imported save can hold well over a thousand units
    const batch = n => {
      const more = shown.length > n ? h('button.more-btn', { type: 'button', onclick() { more.replaceWith(...batch(n + 120)); } }, `Show ${fmt.num(Math.min(120, shown.length - n))} more of ${fmt.num(shown.length - n)}`) : null;
      return [...shown.slice(n - 120 < 0 ? 0 : n - 120, n).map(e => e.kind === 'unit' ? unitCard(e) : vcCard(e)), more].filter(Boolean);
    };
    grid.replaceChildren(...(shown.length ? batch(120)
      : [h('div.empty', all.length ? h('p', 'Nothing in your box matches these filters.') : [h('p', 'Your box is empty.'), h('p.dim', 'Search above for a unit or vision card you own, or use "Add to my box" on any unit page.')])]));
  };
  const unitCard = e => {
    const best = bestForm(e.list);
    return h('a.boxtile', { href: `#/box/${e.id}`, 'data-f': best?.f || '' },
      e.rec.icon ? img(e.rec.icon, '', { w: 56, h: 38, cls: 'uic' }) : h('span.ph-ic', { 'data-tone': 'nv', style: { width: '40px', height: '40px' }, 'aria-hidden': 'true' }),
      h('span.bt-n', e.rec.name),
      h('span.bt-f', best ? h('b', formLabel(best)) : null, e.list.length > 1 ? h('span.dim', ` +${e.list.length - 1}`) : null),
      h('span.bt-all', summary(e.list)), e.res ? h('span.bt-res', 'Reserve') : null);
  };
  const vcCard = e => h('a.boxtile.vc', { href: `#/vc/${e.id}` },
    e.rec.icon ? img(e.rec.icon, '', { w: 45, h: 60, cls: 'vcart' }) : h('span.ph-ic', { 'data-tone': 'violet', style: { width: '40px', height: '40px' }, 'aria-hidden': 'true' }),
    h('span.bt-n', e.rec.name), h('span.bt-f', h('b', 'Vision Card')), h('span.bt-all', `×${e.n}`));

  /* add: search units and vision cards by name */
  const sugg = h('ul.suggest', { role: 'listbox', hidden: true });
  // add a unit once: its Brave Shift form isn't a separate unit you own (ui.shiftOf), and story copies aren't units (ui.copies, a list)
  const entriesAll = [...[...units.values()].filter(u => !ui.shiftOf?.[u.id] && !ui.copies?.includes(u.id)).map(u => ({ type: 'Unit', id: u.id, name: u.name, icon: u.icon, words: [u.rarity, u.maxRarity, u.origin, ...(u.tags || [])] })),
    ...[...vcs.values()].map(v => ({ type: 'Vision Card', id: v.id, name: v.name, icon: v.icon, words: ['vc', 'vision card'] }))];
  const input = h('input.search-in.local', { type: 'search', placeholder: 'Add a unit or vision card you own', 'aria-label': 'Add to your box', autocomplete: 'off', enterkeyhint: 'search' });
  let t;
  input.addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(() => {
      const res = search(entriesAll, input.value).slice(0, 8);
      sugg.replaceChildren(...res.map(r => h('li', h('button.sg-b', { type: 'button', role: 'option', onclick() {
        input.value = ''; sugg.hidden = true;
        if (r.entry.type === 'Unit') openUnitEditor(units.get(r.entry.id), draw);
        else { const b = readBox(); b.vcs[r.entry.id] = (b.vcs[r.entry.id] || 0) + 1; b.added[`v:${r.entry.id}`] ??= Date.now(); writeBox(b); toast(`${r.entry.name} added`); draw(); }
      } }, r.entry.icon ? img(r.entry.icon, '', { w: 28, h: 28 }) : null, h('span', r.entry.name), h('span.kind', r.entry.type)))));
      sugg.hidden = !res.length || !input.value.trim();
    }, 100);
  });
  input.addEventListener('blur', () => setTimeout(() => (sugg.hidden = true), 200));

  let nShown = []; // for the filter sheet's "Show N"
  const fp = filterSheet([
    { key: 'kind', label: 'Kind', opts: () => [['unit', 'Units'], ['vc', 'Vision Cards']] },
    { key: 'form', label: 'Held at', opts: () => ['NV+', 'NV', '7★', '6★', '5★', '4★', '3★'].map(f => [f, f]) },
    { key: 'server', label: 'Server', opts: () => [['GL', 'Global'], ['JP', 'Japan only']] },
    { key: 'res', label: 'Reserve', opts: () => [['in', 'In reserve'], ['out', 'Not in reserve']] },
  ], st, () => { store.set('box.filter', st); draw(); }, () => nShown.length, { noun: 'in your box' });
  const sort = h('select.sel', { 'aria-label': 'Sort', onchange(e) { st.sort = e.target.value; store.set('box.filter', st); draw(); } },
    h('option', { value: 'added' }, 'Recently added'), h('option', { value: 'rarity' }, 'Rarity'), h('option', { value: 'name' }, 'Name A–Z'));
  sort.value = st.sort;

  /* keep a copy: export / import as a JSON file */
  const file = h('input', { type: 'file', accept: 'application/json,.json', hidden: true, async onchange() {
    const f = file.files[0]; if (!f) return;
    try {
      if (f.size > 8 * 1024 * 1024) throw new Error('that file is far too large to be a box export');
      const d = cleanBoxFile(JSON.parse(await f.text()), units, vcs);
      const cur = readBox();
      const merged = { ...cur, units: { ...cur.units, ...d.units }, vcs: { ...cur.vcs, ...d.vcs }, added: { ...cur.added, ...d.added }, reserve: { ...cur.reserve, ...d.reserve } };
      writeBox(merged); toast(`Imported ${Object.keys(d.units).length} units and ${Object.keys(d.vcs).length} vision cards`); draw();
    } catch (e) { toast(`Could not import: ${e.message}`); }
    file.value = '';
  } });
  // the box's actions, in one row at the top (reported 2026-12-08: with 1,300+ units, Export / Import / the game save
  // sat under the whole grid). The game save comes first on the Offline side, where a save fills the box.
  // each label in full, and a short one for phones in portrait (app.css swaps them)
  const lab = (full, short) => [h('span.bq-l', full), h('span.bq-s', { 'aria-hidden': 'true' }, short)];
  // The actions stay on screen while the box scrolls (sticky). Empty box is a button of its own, set apart and in red,
  // and asks first, naming what would go (the owner's request, 2026-12-08).
  const emptyBox = h('button.btn.sm.bq-danger', { type: 'button', 'aria-label': 'Empty box', async onclick() {
    const b = readBox(), nu = Object.keys(b.units).length, nc = Object.values(b.units).reduce((n, l) => n + l.length, 0), nv = Object.keys(b.vcs).length;
    if (!nu && !nv) { toast('Your box is already empty.'); return; }
    if (await ask({ title: 'Empty your whole box?',
      text: `This removes all ${fmt.num(nu)} units (${fmt.num(nc)} copies) and ${fmt.num(nv)} vision cards from My Box on this device. It can't be undone: use Export box first if you want a copy.`,
      yes: 'Yes, empty my box', no: 'Cancel' })) { writeBox(empty()); draw(); toast('My Box is empty'); }
  } }, lab('Empty box', 'Empty'));
  const tools = h('div.boxtools.boxquick', { role: 'group', 'aria-label': 'My Box actions' },
    isOffline() ? h('a.btn.sm.gold', { href: '#/account?tab=save', 'aria-label': 'Import a game save' }, lab('Import a game save', 'Game save')) : null,
    h('a.btn.sm', { href: '#/team', 'aria-label': 'Build a team' }, lab('Build a team', 'Team')),
    h('button.btn.sm', { type: 'button', 'aria-label': 'Export box', onclick() {
      const name = `${G.id}-${isOffline() ? 'offline-' : ''}box-${new Date().toISOString().slice(0, 10)}.json`;
      // the Android app saves to Downloads through its bridge (a WebView can't download blob links)
      if (window.AndroidBridge?.saveFile) { toast(window.AndroidBridge.saveFile(name, JSON.stringify(readBox(), null, 1))); return; }
      const blob = new Blob([JSON.stringify(readBox(), null, 1)], { type: 'application/json' });
      const a = h('a', { href: URL.createObjectURL(blob), download: name });
      document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    } }, lab('Export box', 'Export')),
    h('button.btn.sm', { type: 'button', 'aria-label': 'Import box file', onclick() { file.click(); } }, lab('Import box file', 'Import')),
    emptyBox,
    file);

  draw();
  return h('div.page.boxpage',
    h('h1.page-title', isOffline() ? 'My Box · Exvius Offline' : 'My Box'),
    why('The units and vision cards you own. Each copy is its own unit, with its own star, level, stats and equipment, so a 7★ and a 5★ of the same unit, or NV copies at different EX levels, sit side by side. Tap a unit to see and change its copies.'),
    tools,
    h('div.fbar.fs-bar', h('div.search.boxadd', input, sugg), fp.button, sort),
    stats, fp.bar, count, grid,
    section('keep', 'Keep a copy', 'steel', h('p.ab-t', 'Your box lives in this browser only: no account and nothing is uploaded. Export it to a file to move it to another device or keep a backup; importing merges a file into this box. ' + (isOffline() ? 'To fill it from the game itself, import your Exvius Offline save on the Account page (Save & updates). ' : '') + 'The Official and Exvius Offline sides each keep their own box: switch with the toggle at the top. The buttons for all of this are at the top of the page.')));
}
