// box.js: "My Box", the units (and vision cards) the reader owns, kept in this browser.
// One record per copy, so a box can hold a 7★ and a 5★ of the same unit, or NV copies at different EX levels.
// Storage: localStorage "<game>:box" = { v: 1, units: { uid: [{ f: '7★' }, { f: 'NV', ex: 2 }] }, vcs: { id: n }, added: { key: time },
//   reserve: { uid: 1 } } (units the reader keeps in reserve: the Team Builder can leave them out)
// Copies filled from a game save carry s: 1, and saveVcs holds the vision-card counts it added, so importing a
// newer save replaces exactly those and keeps whatever was added by hand.
import { G, load, rows, h, img, fmt, store, toast, search, ask } from './core.js';
import { why, pill, quick, filterPanel, section } from './views.js';
import { isOffline, scoped } from './offline.js';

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
export function fillFromSave(units, vcs) {
  const b = readBox();
  const now = Date.now();
  for (const [id, list] of Object.entries(b.units)) {
    const keep = list.filter(c => !c.s);
    if (keep.length) b.units[id] = keep; else { delete b.units[id]; delete b.added[`u:${id}`]; }
  }
  for (const [id, n] of Object.entries(b.saveVcs || {})) {
    const left = (b.vcs[id] || 0) - n;
    if (left > 0) b.vcs[id] = left; else { delete b.vcs[id]; delete b.added[`v:${id}`]; }
  }
  for (const c of units) {
    const copy = { f: c.f, s: 1 };
    if (c.ex) copy.ex = c.ex;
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
const isNV = f => f === 'NV' || f === 'NV+';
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
function cleanBoxFile(d, units, vcs) {
  if (!d || typeof d !== 'object' || d.v !== 1 || !d.units || typeof d.units !== 'object' || Array.isArray(d.units)) throw new Error('this is not a My Box export');
  const out = { units: {}, vcs: {}, added: {}, reserve: {} };
  for (const [id, list] of Object.entries(d.units).slice(0, 20000)) {
    if (!/^\d{1,12}$/.test(id) || !units.has(id) || !Array.isArray(list)) continue;
    const copies = list.slice(0, 200).filter(c => c && BOX_FORMS.has(c.f)).map(c => ({ f: c.f, ...(Number.isInteger(c.ex) && c.ex >= 1 && c.ex <= 3 && (c.f === 'NV' || c.f === 'NV+') ? { ex: c.ex } : {}) }));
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
      h('button.copy-x', { type: 'button', 'aria-label': `Remove copy ${i + 1}`, onclick() { copies.splice(i, 1); save(); draw(); } }, '×')))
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
  dlg.addEventListener('close', () => { dlg.remove(); onDone?.(); });
  dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); }); // tap the backdrop to close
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
export async function boxView() {
  const [ui, vi] = await Promise.all([load('data/units.json'), load('data/visioncards.json')]);
  const units = new Map(rows(ui).map(u => [u.id, u]));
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
    let shown = all.filter(e => (!st.kind || e.kind === st.kind) && (!st.server || e.rec.server === st.server) && (!st.form || (e.kind === 'unit' && e.list.some(c => c.f === st.form))) && (!st.res || (e.kind === 'unit' && (st.res === 'in') === e.res)));
    shown.sort(st.sort === 'name' ? (a, b) => a.rec.name.localeCompare(b.rec.name)
      : st.sort === 'rarity' ? (a, b) => (RANK[bestForm(b.list)?.f] || 0) - (RANK[bestForm(a.list)?.f] || 0) || a.rec.name.localeCompare(b.rec.name)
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
    return h('button.boxtile', { type: 'button', 'data-f': best?.f || '', onclick() { openUnitEditor(e.rec, draw); } },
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
  const entriesAll = [...[...units.values()].map(u => ({ type: 'Unit', id: u.id, name: u.name, icon: u.icon, words: [u.rarity, u.maxRarity, u.origin, ...(u.tags || [])] })),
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

  const fp = filterPanel([
    { key: 'kind', label: 'Kind', opts: () => [['unit', 'Units'], ['vc', 'Vision Cards']] },
    { key: 'form', label: 'Held at', opts: () => ['NV+', 'NV', '7★', '6★', '5★', '4★', '3★'].map(f => [f, f]) },
    { key: 'server', label: 'Server', opts: () => [['GL', 'Global'], ['JP', 'Japan only']] },
    { key: 'res', label: 'Reserve', opts: () => [['in', 'In reserve'], ['out', 'Not in reserve']] },
  ], st, () => { store.set('box.filter', st); draw(); });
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
  const tools = h('div.boxtools',
    h('button.btn.sm', { type: 'button', onclick() {
      const name = `${G.id}-${isOffline() ? 'offline-' : ''}box-${new Date().toISOString().slice(0, 10)}.json`;
      // the Android app saves to Downloads through its bridge (a WebView can't download blob links)
      if (window.AndroidBridge?.saveFile) { toast(window.AndroidBridge.saveFile(name, JSON.stringify(readBox(), null, 1))); return; }
      const blob = new Blob([JSON.stringify(readBox(), null, 1)], { type: 'application/json' });
      const a = h('a', { href: URL.createObjectURL(blob), download: name });
      document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    } }, 'Export box'),
    h('button.btn.sm', { type: 'button', onclick() { file.click(); } }, 'Import'),
    isOffline() ? h('a.btn.sm', { href: '#/account?tab=save' }, 'Import a game save') : null,
    h('button.linkbtn', { type: 'button', async onclick() { if (await ask({ title: 'Empty your whole box?', text: 'Every unit and vision card in My Box is removed from this app. Export it first if you want a copy.', yes: 'Empty box', no: 'Cancel' })) { writeBox(empty()); draw(); } } }, 'Empty box'),
    file);

  draw();
  return h('div.page.boxpage',
    h('h1.page-title', isOffline() ? 'My Box · Exvius Offline' : 'My Box'),
    why('The units and vision cards you own. Each copy keeps its own rarity, so a 7★ and a 5★ of the same unit, or NV copies at different EX levels, sit side by side. Tap a unit to change or remove copies.'),
    h('div.fbar', h('div.search.boxadd', input, sugg), sort),
    h('p.boxteam', h('a.btn.sm', { href: '#/team' }, 'Build a team from my box'), h('span.dim.small', ' Auto-pick a party, or build one for an event.')),
    stats, fp.el, count, grid,
    section('keep', 'Keep a copy', 'steel', h('p.ab-t', 'Your box lives in this browser only: no account and nothing is uploaded. Export it to a file to move it to another device or keep a backup; importing merges a file into this box. ' + (isOffline() ? 'To fill it from the game itself, import your Exvius Offline save on the Account page (Save & updates). ' : '') + 'The Official and Exvius Offline sides each keep their own box: switch with the toggle at the top.'), tools));
}
