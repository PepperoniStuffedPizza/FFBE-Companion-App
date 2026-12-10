// boxunit.js: one unit in My Box (#/box/<unit id>?copy=<n>), copy by copy. Each copy keeps its own star (and EX),
// level, stat pots, equipment and materia, and shows the stats that come from them. Copies filled from a game save
// start with the save's values; anything can be changed here, and stays until the next save import replaces them.
// Game rules (level caps, equipment slots, notes) come from game.json -> box.
import { G, load, h, img, fmt, toast, ask, cmp, STATS } from './core.js';
import { section, why, pill } from './views.js';
import { readBox, writeBox, formsFor, formLabel, isNV, isReserve, setReserve } from './box.js';
import { animatedSprite, unitStand } from './units.js';
import { isOffline } from './offline.js';
import { readAccount } from './save.js';

const cfg = () => G.cfg.box || {};
export const levelCap = f => cfg().levelCap?.[f] || 120;
const put = (el, ...kids) => el.replaceChildren(...kids.flat(Infinity).filter(k => k != null && k !== false && k !== ''));

// the unit's form a copy is at: by the save's exact form id, else by its star label, else the top form
const formOf = (u, c) => (u.forms || []).find(x => c.fid && x.id === c.fid) || (u.forms || []).find(x => x.label === c.f) || (u.forms || []).at(-1) || null;

// the form's stat at a level: the game gives level 1 and the top level; between them, a straight line (an estimate)
function baseAt(f, lv, cap) {
  const out = {};
  for (const k of STATS) {
    const s = f?.stats?.[k];
    if (!Array.isArray(s)) { out[k] = +s || 0; continue; }
    const [a, b] = s;
    out[k] = lv >= cap ? b : lv <= 1 ? a : Math.round(a + (b - a) * (lv - 1) / (cap - 1));
  }
  return out;
}
const exBonus = (f, ex) => {
  const out = {};
  if (ex && Array.isArray(f?.ex)) for (const step of f.ex.slice(0, ex)) for (const [k, v] of Object.entries(step || {})) out[k] = (out[k] || 0) + (+v || 0);
  return out;
};

export async function boxUnitView(uid, params) {
  const [u, items] = await Promise.all([load('data/units/' + uid + '.json'), load('data/items.json')]);
  if (!u) return h('div.page', h('p.dim', 'This unit is not in the companion\'s data.'), h('p', h('a.btn.sm', { href: '#/box' }, '‹ My Box')));
  const itemRow = key => { const r = items?.rows?.[key]; return r ? { key, name: r[0], kind: r[1], cat: r[2], type: r[3], icon: r[4], server: r[5], rarity: r[6] } : null; };
  const forms = formsFor(u.rarity, u.maxRarity);
  const acc = isOffline() ? readAccount() : null;
  let ci = Math.max(0, parseInt(params?.get?.('copy') || '0', 10) || 0);

  const list = () => readBox().units[uid] || [];
  // change the shown copy and save the box straight away
  const edit = fn => { const b = readBox(); const c = b.units[uid]?.[ci]; if (!c) return; fn(c); writeBox(b); draw(); };

  const page = h('div.page.bxu');
  const hero = h('header.hero.bxu-hero', { style: { '--el': 'var(--el-dark)' } });
  const body = h('div.bxu-body');

  const draw = async () => {
    const copies = list();
    if (!copies.length) {
      put(page, h('p', h('a.linkbtn.mu-back', { href: '#/box' }, '‹ My Box')),
        h('div.empty', h('p', `${u.name} is not in your box.`), h('p', h('button.btn.sm.gold', { type: 'button', onclick() { const b = readBox(); (b.units[uid] ??= []).push({ f: forms.at(-1) }); b.added[`u:${uid}`] ??= Date.now(); writeBox(b); ci = 0; draw(); } }, `Add ${u.name} to my box`))));
      return;
    }
    if (ci >= copies.length) ci = copies.length - 1;
    history.replaceState(null, '', `#/box/${uid}${ci ? `?copy=${ci}` : ''}`);
    const c = copies[ci];
    const f = formOf(u, c);
    const cap = levelCap(c.f);
    const lv = Math.min(cap, Math.max(1, c.lv || cap));

    /* hero: the copy's own form, animated on its stand (the same switches and tap-to-attack as the unit page) */
    const still = f?.still ? img(f.still, `${u.name} at ${formLabel(c)}`, { cls: 'sprite fstill', eager: true }) : u.sprite ? img(u.sprite, u.name, { cls: 'sprite', eager: true }) : null;
    if (still) still.addEventListener('load', () => { still.style.width = `${Math.min(still.naturalWidth * 2.4, 320)}px`; });
    hero.dataset.tier = isNV(c.f) ? 'nv' : 'star';
    put(hero,
      h('div.hero-stage', h('div.hero-glow', { 'aria-hidden': 'true' }), h('span.form-art', animatedSprite(f?.anim, still, `${u.name} at ${formLabel(c)}`,
        { under: unitStand(c.f), idle: f?.idle, footIdle: f?.idleFoot, footAnim: f?.animFoot, footStill: f?.stillFoot, battle: f?.battle, footBattle: f?.battleFoot }))),
      h('div.hero-info',
        h('p.eyebrow', `My Box · copy ${ci + 1} of ${copies.length}`),
        h('h1.name', u.name),
        h('p.mu-tags', pill(formLabel(c), 'gold'), pill(`Lv ${lv}`, 'steel'), c.lb ? pill(`LB Lv ${c.lb}`, 'nv') : null, c.s ? pill('From your save', 'violet') : null),
        c.s ? h('p.dim.small', 'Filled from your imported save. Changes here last until you import a save again.') : null,
        h('p.bxu-links', h('a.btn.sm', { href: `#/unit/${u.id}?form=${encodeURIComponent(c.f)}${c.ex ? `&ex=${c.ex}` : ''}` }, 'Database page'),
          c.iid && acc?.owned?.some(o => o.iid === c.iid) ? h('a.btn.sm', { href: `#/account?tab=units&copy=${c.iid}` }, 'Save details') : null),
        // a reserve sits out of team building (the Team Builder's "Leave out" switch), for every copy of the unit
        h('label.tswitch.copy-res', h('input', { type: 'checkbox', role: 'switch', checked: isReserve(uid) || null, onchange(e) { setReserve(uid, e.target.checked); } }),
          h('span', 'In reserve: the Team Builder can leave it out'))));

    /* the copies of this unit: pick one, or add another */
    const switcher = h('div.bxu-copies', { role: 'group', 'aria-label': 'Copies' },
      copies.map((x, i) => h('button.chip', { type: 'button', 'aria-pressed': String(i === ci), onclick() { ci = i; draw(); } },
        `#${i + 1} ${formLabel(x)} · Lv ${Math.min(levelCap(x.f), x.lv || levelCap(x.f))}`)),
      h('button.chip.morechip', { type: 'button', onclick() { const b = readBox(); (b.units[uid] ??= []).push({ f: forms.at(-1) }); writeBox(b); ci = b.units[uid].length - 1; draw(); } }, '+ Add a copy'));

    /* star, EX and level */
    const lvIn = h('input.bxu-lv-in', { type: 'number', inputmode: 'numeric', min: 1, max: cap, value: lv, 'aria-label': `Level, 1 to ${cap}` });
    const setLv = n => edit(x => { const v = Math.min(cap, Math.max(1, Math.round(+n) || 1)); if (v >= cap) delete x.lv; else x.lv = v; });
    lvIn.addEventListener('change', () => setLv(lvIn.value));
    const starSec = section('bxu-star', 'Star and level', 'gold',
      h('div.fs-row', { role: 'group', 'aria-label': 'Star' }, h('span.fs-l', 'Star'),
        forms.map(x => h('button.chip', { type: 'button', 'aria-pressed': String(c.f === x), onclick() {
          edit(y => { const wasMax = !y.lv; y.f = x; delete y.fid; if (!isNV(x)) delete y.ex; if (wasMax || y.lv > levelCap(x)) delete y.lv; });
        } }, x))),
      isNV(c.f) ? h('div.fs-row', { role: 'group', 'aria-label': 'EX level' }, h('span.fs-l', 'EX'),
        [0, 1, 2, 3].map(x => h('button.chip', { type: 'button', 'aria-pressed': String((c.ex || 0) === x), onclick() { edit(y => { if (x) y.ex = x; else delete y.ex; }); } }, String(x)))) : null,
      h('div.fs-row.bxu-lv', h('span.fs-l', 'Level'),
        h('button.btn.sm.bxu-step', { type: 'button', 'aria-label': 'One level down', disabled: lv <= 1 || null, onclick() { setLv(lv - 1); } }, '−'),
        lvIn,
        h('button.btn.sm.bxu-step', { type: 'button', 'aria-label': 'One level up', disabled: lv >= cap || null, onclick() { setLv(lv + 1); } }, '+'),
        h('button.btn.sm', { type: 'button', disabled: lv >= cap || null, onclick() { setLv(cap); } }, `Max (${cap})`)));

    /* stats: base at this level + pots + doors + EX + equipment */
    const base = baseAt(f, lv, cap), ex = exBonus(f, c.ex);
    const gearKeys = Object.values(c.eq || {}).map(id => 'e' + id);
    const gearItems = await Promise.all(gearKeys.map(k => load('data/items/' + k + '.json').catch(() => null)));
    const gear = {};
    for (const it of gearItems) for (const k of STATS) gear[k] = (gear[k] || 0) + (+it?.equip?.stats?.[k] || 0);
    const hasDoors = (c.doors || []).some(Boolean), hasEx = !!c.ex;
    const statRows = STATS.map((k, i) => {
      const pot = c.pots?.[i] || 0, door = c.doors?.[i] || 0, e = ex[k] || 0, g = gear[k] || 0;
      return h('tr', h('th', { scope: 'row' }, k), h('td', fmt.num(base[k])),
        h('td', pot ? '+' + fmt.num(pot) : '–', f?.pots?.[k] ? h('span.dim', ' / ' + fmt.num(f.pots[k])) : null),
        hasDoors ? h('td', door ? '+' + fmt.num(door) : '–') : null, hasEx ? h('td', e ? '+' + fmt.num(e) : '–') : null,
        h('td', g ? (g > 0 ? '+' : '') + fmt.num(g) : '–'), h('td.best', fmt.num(base[k] + pot + door + e + g)));
    });
    const maxPots = f?.pots ? STATS.map(k => +f.pots[k] || 0) : null;
    const potsFull = maxPots && STATS.every((k, i) => (c.pots?.[i] || 0) >= maxPots[i]);
    const statSec = section('bxu-stats', 'Stats', 'gold',
      why(`This copy at level ${lv}${lv < cap ? ` of ${cap}` : ' (max)'}: the form's base stats, plus its stat pots${hasDoors ? ', doors' : ''}${hasEx ? ', EX bonuses' : ''} and the flat stats of its equipment.`),
      h('div.tbl-wrap', h('table.tbl.mu-stats', h('caption.sr', 'Stats'),
        h('thead', h('tr', h('th', { scope: 'col' }, 'Stat'), h('th', { scope: 'col' }, `Base Lv ${lv}`), h('th', { scope: 'col' }, 'Pots'),
          hasDoors ? h('th', { scope: 'col' }, 'Doors') : null, hasEx ? h('th', { scope: 'col' }, 'EX') : null, h('th', { scope: 'col' }, 'Gear'), h('th', { scope: 'col' }, 'Total'))),
        h('tbody', statRows))),
      maxPots ? h('p.bxu-pots', h('span.fs-l', 'Pots'),
        h('button.chip', { type: 'button', 'aria-pressed': String(!!potsFull), onclick() { edit(x => { x.pots = [...maxPots]; }); } }, 'Max pots'),
        h('button.chip', { type: 'button', 'aria-pressed': String(!(c.pots || []).some(Boolean)), onclick() { edit(x => { delete x.pots; }); } }, 'No pots'),
        c.pots && !potsFull && c.pots.some(Boolean) ? h('span.dim.small', ' Partly potted (from your save)') : null) : null,
      h('ul.bxu-notes', (cfg().notes || []).slice(1).map(n => h('li.dim.small', n))));

    /* equipment and materia: tap a slot to choose */
    const slots = cfg().slots || [];
    const slotRow = (label, key, onPick, onClear, hint) => {
      const it = key ? itemRow(key) : null;
      return h('li', h('span.mu-slot', label),
        h('button.bxu-pick', { type: 'button', onclick: onPick, 'aria-label': `${label}: ${it ? it.name : 'empty'}. Choose` },
          it?.icon ? img(it.icon, '', { w: 28, h: 28 }) : h('span.bxu-empty', { 'aria-hidden': 'true' }, '+'),
          h('span', it ? it.name : key ? `Item ${key.slice(1)}` : hint || 'Empty: choose')),
        key ? h('button.copy-x', { type: 'button', 'aria-label': `Take off ${it ? it.name : 'item'}`, onclick: onClear }, '×') : null);
    };
    const nMat = Math.max(f?.slots || 0, (c.mat || []).length);
    const gearSec = section('bxu-gear', 'Equipment and materia', 'cyan',
      h('ul.mu-gear.bxu-gear', slots.map(s => slotRow(s.label, c.eq?.[s.n] ? 'e' + c.eq[s.n] : null,
        () => picker({ title: `${s.label} for ${u.name}`, hint: s.hint, kind: 'equip', types: s.types.filter(t => (u.equip || []).includes(t)), itemRow, items, current: c.eq?.[s.n] ? 'e' + c.eq[s.n] : null })
          .then(k => { if (k === undefined) return; edit(x => { x.eq = { ...(x.eq || {}) }; if (k) x.eq[s.n] = k.slice(1); else delete x.eq[s.n]; if (!Object.keys(x.eq).length) delete x.eq; }); }),
        () => edit(x => { if (x.eq) { delete x.eq[s.n]; if (!Object.keys(x.eq).length) delete x.eq; } })))),
      nMat ? h('ul.mu-gear.bxu-gear', Array.from({ length: nMat }, (_, i) => slotRow(`Materia ${i + 1}`, c.mat?.[i] ? 'm' + c.mat[i] : null,
        () => picker({ title: `Materia ${i + 1} for ${u.name}`, kind: 'materia', itemRow, items, current: c.mat?.[i] ? 'm' + c.mat[i] : null })
          .then(k => { if (k === undefined) return; edit(x => { const m = [...(x.mat || [])]; while (m.length < i) m.push(''); m[i] = k ? k.slice(1) : ''; while (m.length && !m.at(-1)) m.pop(); if (m.length) x.mat = m; else delete x.mat; }); }),
        () => edit(x => { const m = [...(x.mat || [])]; m[i] = ''; while (m.length && !m.at(-1)) m.pop(); if (m.length) x.mat = m; else delete x.mat; }))))
        : h('p.dim.small', 'This form has no materia slots.'),
      h('p.dim.small', 'Each slot lists only the equipment types this unit can wear. Two-handed weapons and dual wield are not checked.'));

    const removeSec = h('p.bxu-remove', h('button.btn.sm', { type: 'button', async onclick() {
      if (!await ask({ title: `Remove copy ${ci + 1}?`, text: `${u.name} (${formLabel(c)}, Lv ${lv}) is taken out of My Box, with its equipment and materia.`, yes: 'Remove copy', no: 'Cancel' })) return;
      const b = readBox(); const l = b.units[uid] || [];
      l.splice(ci, 1);
      if (l.length) b.units[uid] = l; else { delete b.units[uid]; delete b.added[`u:${uid}`]; }
      writeBox(b); toast('Copy removed');
      if (!l.length) { location.hash = '#/box'; return; }
      ci = Math.max(0, ci - 1); draw();
    } }, 'Remove this copy'));

    put(body, switcher, starSec, statSec, gearSec, removeSec);
  };

  put(page, hero, body); // the app's Back button above every page leads back to My Box
  await draw();
  return page;
}

/* the item picker: the app's own pop-up with a search box. Resolves to an item key, '' to empty the slot, or
   undefined when cancelled. Only its buttons (or Escape / Back) close it. */
function picker({ title, hint, kind, types, itemRow, items, current }) {
  return new Promise(done => {
    const all = Object.keys(items?.rows || {}).map(itemRow).filter(r => r && r.kind === kind && (!types || types.includes(r.type)))
      .sort((a, b) => (b.rarity || 0) - (a.rarity || 0) || cmp(a.name, b.name));
    const listEl = h('ul.bxu-plist', { role: 'listbox', 'aria-label': title });
    const q = h('input.search-in.local', { type: 'search', placeholder: `Search ${fmt.num(all.length)} ${kind === 'materia' ? 'materia' : 'items'}`, 'aria-label': 'Search', autocomplete: 'off' });
    let result;
    const dlg = h('dialog.dlg.bxu-picker', { 'aria-label': title },
      h('div.dlg-in', h('h2.dlg-t', title), hint ? h('p.dlg-x.dim.small', hint) : null,
        types && !types.length ? h('p.dlg-x', 'This unit can\'t equip anything in this slot.') : q,
        listEl,
        h('div.dlg-b', current ? h('button.btn.sm', { type: 'button', onclick() { result = ''; dlg.close(); } }, 'Empty slot') : null,
          h('button.btn.sm', { type: 'button', onclick() { dlg.close(); } }, 'Cancel'))));
    const draw = () => {
      const s = q.value.trim().toLowerCase();
      const hits = (s ? all.filter(r => r.name.toLowerCase().includes(s) || r.type.toLowerCase().includes(s)) : all).slice(0, 60);
      listEl.replaceChildren(...(hits.length ? hits.map(r => h('li', h('button.bxu-opt', { type: 'button', role: 'option', 'aria-selected': String(r.key === current), onclick() { result = r.key; dlg.close(); } },
        r.icon ? img(r.icon, '', { w: 28, h: 28 }) : h('span.bxu-empty', { 'aria-hidden': 'true' }),
        h('span.bxu-on', r.name), h('span.dim.small', [r.type !== r.name && kind === 'equip' ? r.type : null, r.server === 'JP' ? 'Japan only' : null].filter(Boolean).join(' · ')))))
        : [h('li.dim', 'Nothing matches.')]));
    };
    let t; q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(draw, 120); });
    dlg.addEventListener('close', () => { done(result); dlg.remove(); });
    document.body.append(dlg);
    draw();
    dlg.showModal();
    if (matchMedia('(min-width: 700px)').matches) q.focus();
  });
}
