// units.js: every unit (Global + Japan) and the summon banner history.
// Data: data/units.json + data/units/<id>.json, data/summons-index.json + data/summons/<key>.json
// (built by tools/ffbe-units.mjs). Hand-written pages (data/curated-units/, data/banners.json) take over when present.
import { G, load, rows, h, img, rich, fmt, odds, store, asset, cmp, endless, unitFile } from './core.js';
import * as V from './views.js';
import { section, why, pill, quick, fold, jumpBar, favButton, sourcesBlock, archiveNote, notFound, remember, oddsCalc, statsBlock, filterSheet, getCard, plateArt } from './views.js';
import { itemIcon } from './items.js';
import * as O from './offline.js';
import { boxButton } from './box.js';
import { shopCards } from './events.js';

const cfg = () => G.cfg;
const srv = s => (s === 'JP' ? 'Japan' : 'Global');
const srvPill = s => (s === 'EO' ? pill('Only in Exvius Offline', 'violet') : pill(srv(s), s === 'JP' ? 'red' : 'blue'));

let unitIdxP, bannerIdxP;
// kit tags (tools/ffbe-kit.mjs) come as numbers into the index's kitTags list ("group|value"): turned back into text here.
// Brave Shift forms (ix.shiftOf: shift id -> its unit) stay in byId and keep their pages, but lists use `listed`, which
// leaves them out: a unit appears once, and its page's Normal / Brave Shift switch shows the other side.
// byId also has the units only Exvius Offline has (id eo-<id>), so favourites, recently viewed and My Box know them.
export const unitIndex = () => (unitIdxP ??= Promise.all([load('data/units.json'), eoUnits()]).then(([ix, eo]) => {
  const K = ix.kitTags || [];
  const list = rows(ix);
  for (const u of list) { u.kit = (u.kit || []).map(i => K[i]).filter(Boolean); u.shiftOf = ix.shiftOf?.[u.id] || null; }
  // copies: story copies of units (guests in battles, ids 70000xxxx / 800xxxxxx), each with a real unit of the same name:
  // out of the lists, the search, My Box and the Team Builder; their pages stay. gameWords: other names players use for a game
  const copies = new Set(ix.copies || []);
  return { list, copies, listed: list.filter(u => !u.shiftOf && !copies.has(u.id)), byId: new Map([...list, ...eo].map(u => [u.id, u])), shiftOf: ix.shiftOf || {}, gameWords: ix.gameWords || {},
    cats: new Set(K.filter(t => t.startsWith('cat|')).map(t => t.slice(4))) };
}));

// the units only Exvius Offline has (Christmas Thief Xon), as rows like units.json's
export const eoUnits = () => load('data/offline/units-index.json').then(ix => rows(ix).map(u => ({ ...u, id: `eo-${u.id}`, elements: [], kit: [], released: '', releasedJp: '', limited: false, shiftOf: null })));

/* ---------- kit tags: the groups the Units list filters by, and links that open it filtered ---------- */
// [key in the address and in "group|value", label]; 'element' is the unit's damage elements (its own index field)
export const KIT_GROUPS = [['element', 'Element'], ['magic', 'Magic'], ['trait', 'Abilities'], ['imbue', 'Imbues'], ['imperil', 'Imperils'], ['killer', 'Killer'], ['chain', 'Chain family'], ['equip', 'Can equip'], ['cat', 'Category']];
const KIT_KEYS = KIT_GROUPS.map(([k]) => k);
// the index keeps element ids (fire); tags and pages show labels (Fire)
const elIcon = name => cfg().elements?.find(e => e.label === name || e.id === name)?.icon;
const elLabel = id => cfg().elements?.find(e => e.id === id)?.label || id;
const kitHas = (u, group, value) => (group === 'element' ? (u.elements || []).includes(String(value).toLowerCase()) : u.kit.includes(`${group}|${value}`));
export function kitLink(group, value, extra) {
  const ic = ['element', 'imbue', 'imperil'].includes(group) ? elIcon(value) : null;
  return h('a.chip.kittag', { href: `#/units?${group}=${encodeURIComponent(value)}`, 'data-g': group, title: `More units: ${KIT_GROUPS.find(g => g[0] === group)?.[1]} · ${value}` },
    ic ? img(ic, '', { w: 18, h: 18 }) : null, value, extra ? h('span.kt-x', extra) : null);
}
export const bannerIndex = () => (bannerIdxP ??= load('data/summons-index.json').then(ix => rows(ix)));

/* ---------- rates by date: the wiki's summon history (game.json summon.eras) ---------- */
export function rateFor(date, rarity) {
  const eras = cfg().summon.eras || [];
  const era = [...eras].reverse().find(e => date >= e.since) || null;
  const tier = era?.tiers?.[String(rarity || '').replace('★', '')] || null;
  return { era, per: tier?.per != null ? tier.per / 100 : null, total: tier?.total != null ? tier.total / 100 : null };
}

export function uIcon(u, size = 48) {
  return u?.icon ? img(u.icon, '', { w: size, h: Math.round(size * 38 / 56), cls: 'uic' }) : h('span.ph-ic', { 'data-tone': 'nv', style: { width: `${size * .7}px`, height: `${size * .7}px` }, 'aria-hidden': 'true' });
}
// where a role tag came from (tools/ffbe-team.mjs tags): shown as the chip's tooltip, and skill tags are drawn dashed
const ROLE_FROM = {
  wiki: 'Role from the wiki',
  'wiki+skills': 'The wiki says Attacker; its skills say which kind',
  skills: 'Read from its skills (Solid or better)',
  'skills-light': 'Read from its skills (Light: a minor part of its kit)',
  'other-version': 'No data for this version: taken from its other versions',
};
export const rarityChip = r => h('span.rar', { 'data-r': r }, r);

/* The unit's sprite, four ways: the game's IDLE animation (unit_idle_cgs) or its BATTLE stance (unit_standby_cgs),
   each ANIMATED or as a STILL (the idle still is the game's own still sprite; the battle still is the stance's first
   frame). Two remembered switches pick them: Animated | Still ("anim.on") and Idle | Battle ("anim.pose").
   A fresh install starts on the animated idle pose, even when the phone asks for reduced motion (Samsung's
   "Remove animations" turns that on, and the owner wants units moving by default); Still is one tap away and remembered.
   anim = battle animation, still = idle still (an element); o.idle = idle animation, o.battle = battle still;
   o.under: drawn behind the figure (the unit page's base); o.extra: a button placed beside the switches;
   o.footAnim / o.footIdle / o.footStill / o.footBattle: how far each image sits above its feet (tools/ffbe-ground.py). */
export function animatedSprite(anim, still, name, o = {}) {
  if (!anim && !o.idle && !o.under && !o.extra) return still;
  let moving = !!(anim || o.idle) && store.get('anim.on', true) !== false;
  let pose = store.get('anim.pose', 'idle') === 'battle' ? 'battle' : 'idle';
  const art = (src, alt, foot) => {
    if (!src) return null;
    const im = img(src, alt, { cls: 'sprite anim', eager: true, priority: 'high' });
    im.addEventListener('load', () => { im.style.width = `${Math.min(im.naturalWidth * 2.4, 320)}px`; });
    if (o.under) seat(im, foot);
    return im;
  };
  const made = {};
  const pick = (m, p) => {
    const key = `${m ? 'a' : 's'}-${p}`;
    if (key in made) return made[key];
    let el = null;
    if (m && p === 'idle') el = art(o.idle, `${name}, idle animation`, o.footIdle);
    else if (m && p === 'battle') el = art(anim, `${name}, battle animation`, o.footAnim);
    else if (!m && p === 'battle') el = art(o.battle, `${name}, battle stance`, o.footBattle);
    else { el = still; if (o.under && still?.tagName === 'IMG' && still.classList.contains('fstill')) seat(still, o.footStill); }
    return (made[key] = el);
  };
  // what each combination falls back to when a form lacks that file
  const show = () => { stopAttack(); return pick(moving, pose) || pick(moving, pose === 'idle' ? 'battle' : 'idle') || pick(false, pose) || still; };
  const fig = h('span.anim-fig');

  /* Tap to attack: while animated, tapping the unit plays its basic attack once (unit_atk_cgs, tools/ffbe-attack.py),
     laid exactly over the figure it replaces, then returns to the idle or battle animation. One attack at a time:
     taps during an attack, and for a short moment after it, are ignored. */
  const fid = ((o.idle || anim || '').match(/(\w+)\.webp$/) || [])[1];
  let busy = false, timer = 0, playing = null, url = '';
  function stopAttack() {
    clearTimeout(timer);
    playing?.remove(); playing = null;
    if (url) { URL.revokeObjectURL(url); url = ''; }
    fig.querySelector('img.sprite.anim.hid')?.classList.remove('hid');
    busy = false; fig.classList.remove('attacking');
  }
  async function attack() {
    if (busy || !moving || !fid) return;
    const cur = fig.querySelector('img.sprite.anim');
    if (!cur?.naturalWidth) return;
    busy = true; fig.classList.add('attacking');
    try {
      const m = (await load('data/unit-atk.json'))?.[fid];
      const dx = cur.src.includes('/idle/') ? m?.[1] : m?.[3], dy = cur.src.includes('/idle/') ? m?.[2] : m?.[4];
      if (!m || dx == null) throw 0;
      // a fresh blob address each time, so the animation always starts from its first frame
      const blob = await (await fetch(asset('assets/units/atk/' + fid + '.webp'))).blob();
      if (!busy) return; // a switch was pressed meanwhile
      url = URL.createObjectURL(blob);
      const a = new Image();
      a.className = 'sprite anim atk-play'; a.alt = ''; a.src = url;
      await a.decode();
      if (!busy || !cur.isConnected) throw 0;
      const scale = cur.getBoundingClientRect().width / cur.naturalWidth;
      Object.assign(a.style, { left: cur.offsetLeft + dx * scale + 'px', top: cur.offsetTop + dy * scale + 'px', width: a.naturalWidth * scale + 'px' });
      fig.append(a); playing = a;
      cur.classList.add('hid');
      timer = setTimeout(() => { stopAttack(); busy = true; timer = setTimeout(() => { busy = false; }, 150); }, m[0] + 40);
    } catch { stopAttack(); }
  }
  fig.addEventListener('click', attack);
  fig.replaceChildren(show());
  const slot = h('span.anim-slot', o.under || null, fig);
  // Every pose the switches can show is laid out once in a hidden layer, and the slot keeps the tallest one's height,
  // so switching Animated / Still or Idle / Battle never moves the stand, the switches or the hint below them.
  if (o.under) {
    const all = [...new Set([[true, 'idle'], [true, 'battle'], [false, 'battle'], [false, 'idle']].map(([m, p]) => pick(m, p)).filter(Boolean))];
    const box = h('span.anim-fig.anim-measure', { 'aria-hidden': 'true' }, all.filter(el => el !== fig.firstChild));
    slot.append(box);
    const height = el => (el.complete && el.naturalWidth ? el.getBoundingClientRect().height + (parseFloat(getComputedStyle(el).marginBottom) || 0) : 0);
    // only ever grows: a pose that was just switched away from leaves the page and would measure 0
    let tallest = 190;
    const settle = () => { tallest = Math.max(tallest, ...all.map(height)); slot.style.minHeight = `${Math.ceil(tallest)}px`; };
    Promise.all(all.map(el => (el.complete ? null : new Promise(r => { el.addEventListener('load', r, { once: true }); el.addEventListener('error', r, { once: true }); }))))
      .then(() => { requestAnimationFrame(settle); setTimeout(settle, 400); setTimeout(settle, 1200); }); // once laid out, and again after late sizing
    new ResizeObserver(() => requestAnimationFrame(settle)).observe(slot); // a rotated phone sizes them again
  }
  const has = { anim: !!(anim || o.idle), battle: !!(anim || o.battle) };
  const group = (label, opts, cur, set) => h('span.anim-seg', { role: 'group', 'aria-label': label },
    opts.map(([v, text]) => h('button.anim-tg', { type: 'button', 'aria-pressed': String(cur() === v), onclick() {
      set(v); fig.replaceChildren(show());
      this.parentNode.querySelectorAll('.anim-tg').forEach(b => b.setAttribute('aria-pressed', String(b === this)));
    } }, text)));
  const motion = has.anim ? group('Motion', [[true, 'Animated'], [false, 'Still']], () => moving, v => { moving = v; store.set('anim.on', v); fig.closest('.anim-wrap')?.setAttribute('data-moving', String(!!v)); }) : null;
  const poseSw = has.battle ? group('Pose', [['idle', 'Idle'], ['battle', 'Battle']], () => pose, v => { pose = v; store.set('anim.pose', v); }) : null;
  const wrap = h('span.anim-wrap', { 'data-moving': String(!!moving) }, slot, h('span.anim-btns', motion, poseSw, o.extra || null), h('span.atk-hint.dim.small', 'Tap the unit to attack'));
  if (fid && has.anim) load('data/unit-atk.json').then(m => { if (m?.[fid]) { wrap.classList.add('can-attack'); fig.title = 'Tap to attack'; } });
  return wrap;
}

/* sprite images carry transparent rows under the feet (an animation's box covers every frame), so on a base
   the unit would hover. The build measures, over every frame, the empty rows under the solid pixels (faint
   shadows ignored, so units that hover in the game stand on their body or aura): tools/ffbe-ground.py. The image
   is pulled down by that many rows. Without a measurement, the first frame is read on a canvas instead. */
function seat(im, foot) {
  // An image can finish loading before it is seated (the idle still loads with the page but is only seated when
  // Still is chosen), and then 'load' never fires again: seat it straight away in that case.
  const apply = () => {
    const scale = Math.min(im.naturalWidth * 2.4, 320) / (im.naturalWidth || 1); // the same size rule as the width set on load
    if (Number.isFinite(foot)) { im.style.setProperty('--seat', `${-Math.round(foot * scale) + 2}px`); return; }
    try {
      const w = im.naturalWidth, ht = im.naturalHeight;
      if (!w || !ht) return;
      const c = document.createElement('canvas'); c.width = w; c.height = ht;
      const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0);
      const px = g.getImageData(0, 0, w, ht).data;
      let row = ht - 1;
      for (; row > 0; row--) { let n = 0; for (let x = 0; x < w; x++) if (px[(row * w + x) * 4 + 3] > 60 && ++n > 2) break; if (n > 2) break; }
      const scale = Math.min(w * 2.4, 320) / w; // the same size rule as the width set on load
      im.style.setProperty('--seat', `${-Math.round((ht - 1 - row) * scale) + 2}px`); // used only while the base shows (app.css)
    } catch { /* unreadable image: leave it as it is */ }
  };
  if (im.complete && im.naturalWidth) apply();
  else im.addEventListener('load', apply, { once: true });
}

/* the game's own unit stand for a form (image/ui/unit/unit_charastand, cut by tools/ffbe-stands.py): 1★-7★, NV, NV+.
   Placed so its floor (19% up a regular stand, 16% up the larger NV ones) meets the bottom of the sprite's slot. */
const STAND_OF = { '1★': 'rare1', '2★': 'rare2', '3★': 'rare3', '4★': 'rare4', '5★': 'rare5', '6★': 'rare6', '7★': 'rare7', NV: 'rarenv', 'NV+': 'rarenvplus' };
export function unitStand(label) {
  const key = STAND_OF[label] || 'common';
  const big = key === 'rarenv' || key === 'rarenvplus';
  return h('span.ubase.ustand', { class: big ? 'big' : null, 'aria-hidden': 'true' },
    img(`assets/ui/stands/${key}_large.webp`, '', { w: big ? 190 : 160, h: big ? 215 : 168, eager: true }));
}

/* A unit on its form's stand, as in the game's party screen: the Account party, its unit pages and the Team Builder.
   The idle animation (or the still; or, with o.attack, the battle stance with the basic attack played once over it,
   after which the unit stays in its looping battle-ready stance, as on the unit page) at up to 1.5x, seated
   on the stand's floor. u, f: the unit file and its form (data/units/<id>.json); o.still: the still sprite; o.attack: the basic attack;
   o.cls: an extra class for the stage; o.sw: the stand's width in px (default 132), which sizes the whole stage (app.css --sw). */
const atkFiles = new Map(); // each attack file fetched once
function attackOnce(fid) {
  // the attack files play once (ANIM loop count 1, tools/ffbe-attack.py); a fresh address each time makes every switch
  // to Attack play it from the start
  if (!atkFiles.has(fid)) atkFiles.set(fid, fetch(asset(`assets/units/atk/${fid}.webp`)).then(r => (r.ok ? r.blob() : null)).catch(() => null));
  return atkFiles.get(fid).then(b => (b ? URL.createObjectURL(b) : null));
}
export function standStage(u, f, label, o = {}) {
  const big = label === 'NV' || label === 'NV+';
  const sw = o.sw || 132;
  const stage = h('span.ps-stage', { class: o.cls || null, 'data-big': big ? '1' : null, style: o.sw ? { '--sw': `${sw}px` } : null },
    img(`assets/ui/stands/${STAND_OF[label] || 'common'}_large.webp`, '', { cls: 'ps-stand', w: big ? 190 : 160, h: big ? 215 : 168 }));
  // Attack: the battle-ready animation is the figure, the attack plays over it once
  const battle = o.attack && f?.anim;
  const src = o.still ? (f?.still || u?.sprite) : battle ? f.anim : (f?.idle || f?.anim || f?.still || u?.sprite);
  if (!src) return stage;
  const foot = o.still ? f?.stillFoot : battle ? f.animFoot : f?.idle ? f?.idleFoot : f?.anim ? f?.animFoot : f?.stillFoot;
  const sprite = img(src, `${u.name} at ${label}`);
  const fig = h('span.ps-unit', sprite);
  sprite.addEventListener('load', () => {
    // drawn at up to 1.5x (a share of the stand when the stage is small), pulled down by the empty rows under its feet
    const scale = Math.min(1.5 * sw / 132, 190 / (sprite.naturalWidth || 1));
    fig.style.width = Math.round(sprite.naturalWidth * scale) + 'px';
    fig.style.setProperty('--foot', Math.round((Number.isFinite(foot) ? foot : 0) * scale) + 'px');
    // o.maxH: the most room above the stage's bottom (the Team Builder's cards). A unit or stand that would reach past
    // it is scaled down from its base, whole stage at once, so the tallest few (Fundamental Force, Thanksgiving Moogle…)
    // stay inside the card instead of losing their heads
    if (o.maxH) {
      const swb = sw * 157 / 132, floor = big ? swb * 215 / 190 * 0.16 : sw * 168 / 160 * 0.19;
      const wide = stage.clientWidth ? Math.min(1, (stage.clientWidth * 1.4) / (sprite.naturalWidth * scale)) : 1; // .ps-unit max-width: 140%
      const s2 = scale * wide, footPx = (Number.isFinite(foot) ? foot : 0) * s2;
      const top = Math.max(floor - footPx + sprite.naturalHeight * s2, big ? swb * 215 / 190 : sw * 168 / 160);
      stage.style.transform = top > o.maxH ? `scale(${(o.maxH / top).toFixed(3)})` : '';
    }
  }, { once: true });
  stage.append(fig);
  const fid = (src.match(/\/(?:idle|anim)\/(\w+)\.webp$/) || [])[1];
  if (o.attack && fid) Promise.all([load('data/unit-atk.json'), attackOnce(fid), sprite.decode().catch(() => null)]).then(async ([m, url]) => {
    const at = m?.[fid];
    const [dx, dy] = battle ? [at?.[3], at?.[4]] : [at?.[1], at?.[2]];
    if (!url || !at || dx == null) return;
    // the attack frame is larger than the figure's: placed by its offset from that frame (unit-atk.json: idle, then
    // battle offsets), in shares of the figure, so it lines up at any size
    const a = new Image(); a.alt = ''; a.className = 'ps-atk'; a.src = url;
    await a.decode().catch(() => null);
    const W = sprite.naturalWidth, H = sprite.naturalHeight;
    if (!W || !a.naturalWidth) return;
    Object.assign(a.style, { left: `${dx / W * 100}%`, top: `${dy / H * 100}%`, width: `${a.naturalWidth / W * 100}%` });
    fig.append(a); fig.classList.add('attacking');
    // when it ends, the unit holds its battle-ready stance (the figure underneath, still animating)
    setTimeout(() => { a.remove(); URL.revokeObjectURL(url); fig.classList.remove('attacking'); }, at[0] + 40);
  });
  return stage;
}

/* =========================================================
   Unit browser
   ========================================================= */
export async function unitsView(_, params) {
  const { listed: list, gameWords } = await unitIndex(); // Brave Shift forms are reached from their unit's page, not listed twice
  const off = O.isOffline(), reach = off ? await O.offlineReach() : null;
  const EO = { pool: 'In a summon pool', other: 'Free, shop or reward', story: 'From the story or an event', none: 'No Offline source recorded' };
  const eoOf = id => (reach.pool.has(id) ? 'pool' : reach.other.has(id) ? 'other' : reach.story.has(id) ? 'story' : 'none');
  const BLANK = { rarity: null, role: null, server: null, origin: null, has: null, eo: null, q: '', ...Object.fromEntries(KIT_KEYS.map(k => [k, null])) };
  const st = Object.assign({ ...BLANK, sort: 'new' }, store.get('units.filter2', {}));
  // a tag link (#/units?magic=Blue%20Magic, ?element=Fire, ?role=Healer) opens the list filtered by just that
  const asked = [...KIT_KEYS, 'role', 'origin'].filter(k => params?.get?.(k));
  if (asked.length) { Object.assign(st, BLANK); for (const k of asked) st[k] = params.get(k); }
  // the tags say "Blue Magic" (the game's wording); links or a saved filter from when they said "Blue Mage" still work
  if (st.magic) st.magic = st.magic.replace(/ Mage$/, ' Magic');
  // what the filter box matches besides the name: roles, tags, elements and kit tags ("blue magic", "dual wield"),
  // plus "Blue Mage" for each magic type, the way players say it
  for (const u of list) u.find ??= [u.name, u.role, u.origin, gameWords[u.origin], ...(u.tags || []), ...(u.elements || []), ...u.kit.filter(t => !t.startsWith('equip|')).map(t => t.split('|')[1]),
    ...u.kit.filter(t => t.startsWith('magic|')).map(t => t.slice(6).replace(/ Magic$/, ' Mage'))].join(' · ').toLowerCase();
  const grid = h('div.ugrid'), sentinel = h('div.sentinel', { 'aria-hidden': 'true' }), count = h('p.status-line', { role: 'status' });
  let shown = [], drawn = 0;
  const save = () => store.set('units.filter2', st);
  const cnt = k => list.reduce((m, u) => (u[k] && (m[u[k]] = (m[u[k]] || 0) + 1), m), {});
  // every tag can be filtered on, not only primary roles (tags read from skills add Mitigator, Buffer and more)
  const roleCount = list.reduce((m, u) => { for (const r of [u.role, ...(u.tags || [])]) if (r) m[r] = (m[r] || 0) + 1; return m; }, {});
  const roles = Object.entries(roleCount).sort((a, b) => b[1] - a[1]).map(([r]) => r);
  // kit tag choices per group: elements in the game's order (with their icons), magic with Blue first, the rest by how common
  const kitCount = new Map();
  for (const u of list) for (const t of [...(u.elements || []).map(e => 'element|' + elLabel(e)), ...u.kit]) kitCount.set(t, (kitCount.get(t) || 0) + 1);
  const ELS = (cfg().elements || []).map(e => e.label), MAGIC = ['Blue Magic', 'White Magic', 'Black Magic', 'Green Magic'];
  const kitOpts = key => {
    const vals = [...kitCount].filter(([t]) => t.startsWith(key + '|')).map(([t, n]) => [t.slice(key.length + 1), n]);
    if (['element', 'imbue', 'imperil'].includes(key)) vals.sort((a, b) => ELS.indexOf(a[0]) - ELS.indexOf(b[0]));
    else if (key === 'magic') vals.sort((a, b) => MAGIC.indexOf(a[0]) - MAGIC.indexOf(b[0]));
    else vals.sort((a, b) => b[1] - a[1] || cmp(a[0], b[0]));
    return vals.map(([v]) => [v, v, ['element', 'imbue', 'imperil'].includes(key) ? elIcon(v) : null]);
  };
  const origins = Object.entries(cnt('origin')).sort((a, b) => b[1] - a[1]).map(([r]) => r);
  const HAS = { banner: 'Has a release banner', limited: 'Time-limited', none: 'No dated release' };
  const apply = () => {
    const q = st.q.trim().toLowerCase();
    shown = list.filter(u => (!st.rarity || u.rarity === st.rarity) && (!st.role || u.role === st.role || u.tags.includes(st.role)) && (!st.server || u.server === st.server)
      && (!st.origin || u.origin === st.origin) && (!st.has || (st.has === 'banner' ? u.released || u.releasedJp : st.has === 'limited' ? u.limited : !u.released && !u.releasedJp))
      && (!off || !st.eo || eoOf(u.id) === st.eo) && KIT_KEYS.every(k => !st[k] || kitHas(u, k, st[k])) && (!q || u.find.includes(q)))
      .sort(SORTS[st.sort]?.[1] || SORTS.new[1]);
    grid.replaceChildren(); drawn = 0; more(); recheck();
    count.replaceChildren(...[`${fmt.num(shown.length)} of ${fmt.num(list.length)} units`, st.q ? h('span.dim', ` · matching "${st.q}"`) : null].filter(Boolean));
    if (!shown.length) grid.append(h('div.empty', h('p', 'No unit matches these filters.'),
      h('button.btn.sm', { type: 'button', onclick() { Object.assign(st, BLANK); input.value = ''; save(); apply(); fs.sync(); } }, 'Clear filters and search')));
  };
  // sort: newest release first (as before), A–Z, or the highest rarity it reaches
  const RANKS = { 'NV+': 10, NV: 9, '7★': 7, '6★': 6, '5★': 5, '4★': 4, '3★': 3, '2★': 2, '1★': 1 };
  const SORTS = {
    new: ['Newest first', (a, b) => cmp(b.released || b.releasedJp || '', a.released || a.releasedJp || '') || cmp(a.name, b.name)],
    name: ['Name A–Z', (a, b) => cmp(a.name, b.name)],
    rarity: ['Highest rarity', (a, b) => (RANKS[b.maxRarity] || 0) - (RANKS[a.maxRarity] || 0) || cmp(a.name, b.name)],
  };
  const more = () => {
    const next = shown.slice(drawn, drawn + 96);
    drawn += next.length;
    grid.append(...next.map(u => h('a.utile', { href: `#/unit/${u.id}` },
      uIcon(u, 56),
      h('span.utile-n', u.name),
      u.elements?.length ? h('span.utile-el', { title: `Deals ${u.elements.map(elLabel).join(', ')} damage` }, u.elements.slice(0, 4).map(e => (elIcon(e) ? img(elIcon(e), elLabel(e), { w: 16, h: 16 }) : null)), u.elements.length > 4 ? h('span.dim', `+${u.elements.length - 4}`) : null) : null,
      h('span.utile-m', rarityChip(u.rarity), u.maxRarity !== u.rarity ? h('span.dim', `→${u.maxRarity}`) : null, u.server === 'JP' ? h('b.jp', ' JP') : null, u.limited ? h('b.lim', ' LTD') : null, off && eoOf(u.id) !== 'none' ? h('b.eo', ' EO') : null))));
  };
  const recheck = endless(sentinel, () => drawn < shown.length && (more(), true));
  const rarities = [...new Set(list.map(u => u.rarity))].filter(r => r && r !== '?').sort((a, b) => (b === 'NV') - (a === 'NV') || parseInt(b) - parseInt(a));
  const kitGroup = key => ({ key, label: KIT_GROUPS.find(g => g[0] === key)[1], opts: () => kitOpts(key) });
  // the filters, under four headings, in a sheet opened by the Filters button
  const fs = filterSheet([
    { title: 'Unit', groups: [
      { key: 'rarity', label: 'Base rarity', opts: () => [...rarities.map(r => [r, r]), ...(list.some(u => u.rarity === '?') ? [['?', 'Unknown']] : [])] },
      { key: 'server', label: 'Server', opts: () => [['GL', 'Global'], ['JP', 'Japan only']] },
      off ? { key: 'eo', label: 'In Exvius Offline', opts: () => Object.entries(EO) } : { key: 'has', label: 'Release', opts: () => Object.entries(HAS) },
      { key: 'origin', label: 'Game', opts: () => origins.map(r => [r, r]) }] },
    { title: 'Role and kit', groups: [
      { key: 'role', label: 'Role', opts: () => roles.map(r => [r, r]) },
      kitGroup('magic'), { ...kitGroup('trait'), hint: 'Read from its abilities, limit bursts and enhancements, Brave Shift included.' }] },
    { title: 'Elements', groups: [
      { ...kitGroup('element'), hint: 'The elements it deals damage with.' }, kitGroup('imbue'), kitGroup('imperil')] },
    { title: 'Killers and gear', groups: [kitGroup('killer'), kitGroup('chain'), kitGroup('equip')] },
  ], st, () => { save(); apply(); }, () => shown.length, { noun: 'units' });
  const input = h('input.search-in.local', { type: 'search', placeholder: 'Name or tag: blue mage, fire…', 'aria-label': 'Search units by name or tag', enterkeyhint: 'search' });
  input.value = st.q;
  let t;
  input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { st.q = input.value; save(); apply(); }, 120); });
  input.addEventListener('keydown', e => { if (e.key === 'Enter') input.blur(); });
  const sort = h('select.sel.fs-sort', { 'aria-label': 'Sort units', onchange(e) { st.sort = e.target.value; save(); apply(); } },
    Object.entries(SORTS).map(([k, [label]]) => h('option', { value: k }, label)));
  sort.value = SORTS[st.sort] ? st.sort : 'new';
  apply();
  return h('div.page',
    h('h1.page-title', 'Units'),
    why((off ? 'Every unit, with how to get it in Exvius Offline: its summon pools, free claims, shops and rewards. EO marks units the offline app gives out.' : 'Every unit on Global and Japan (summonable, story and event units). Open one for its banners and odds, any shop that sold it, its kit and what it takes to awaken.')
      + ' Each unit is listed once: its Brave Shift form is on its page. The icons under a name are the elements it deals damage with.'),
    off ? await O.offlineOnlyUnits() : null,
    h('div.fbar.fs-bar', input, fs.button, sort, h('a.btn.sm.gold.tl-btn', { href: '#/tiers' }, 'Tier list')), fs.bar, count, grid, sentinel);
}

/* =========================================================
   Unit page
   ========================================================= */
export async function unitView(id, q = new URLSearchParams()) {
  const { byId, shiftOf } = await unitIndex();
  // A Brave Shift form opens as its unit's page with the switch on Brave Shift, so each unit has one page.
  // (?shift= present means the page asked for this exact side: Duran and Angela chain base -> shift -> another shift.)
  if (shiftOf[id] && !q.has('shift')) {
    const base = shiftOf[id], nq = new URLSearchParams(q);
    nq.set('shift', '1');
    history.replaceState(null, '', `#/unit/${base}?${nq}`);
    return unitView(base, nq);
  }
  // eo-<id>: a unit only Exvius Offline has (its page is always on the offline side)
  const eo = String(id).startsWith('eo-'), off = eo || O.isOffline();
  if (byId.get(id)?.curated && !off) return V.unitView(id); // hand-written page (official view)
  const [u, banners, artMap] = await Promise.all([load(unitFile(id)), bannerIndex(), summonArt()]);
  if (!u) return notFound('unit');
  if (eo && u.shiftOf && !q.has('shift')) { history.replaceState(null, '', `#/unit/${u.shiftOf}?shift=1`); return unitView(u.shiftOf, new URLSearchParams('shift=1')); }
  remember(`unit:${id}`);
  const s = cfg().summon;
  const bRow = k => banners.find(b => b.id === k);
  const rated = u.banners.map(b => ({ ...b, row: bRow(b.key), r: rateFor(b.date, u.rarity) }));
  const first = rated.find(b => b.server === 'GL') || rated[0];
  const p = first?.r.per || null;

  /* ---- forms: one per rarity the unit can reach (5★ … 7★, NV, NV+), like the esper rank switch ----
     The switch drives the sprite, the form's stats (with EX steps on NV forms), its LB, and which abilities are learned.
     Units with a Brave Shift form get a Normal / Brave Shift row too: both pages show both sides. */
  const partnerId = u.shift || u.shiftOf || null;
  const partner = partnerId ? await load(unitFile(partnerId)) : null;
  const sides = partner ? (u.shiftOf ? { normal: partner, shift: u } : { normal: u, shift: partner }) : { normal: u };
  let side = !partner ? 'normal' : q.get('shift') === '1' ? 'shift' : q.get('shift') === '0' ? 'normal' : u.shiftOf ? 'shift' : 'normal';
  const W = () => sides[side]; // the unit whose forms are on show
  const formsOf = x => (x?.forms || []).filter(f => f.label && f.label !== '?');
  let forms = formsOf(W());
  const nvForm = f => f?.label === 'NV' || f?.label === 'NV+';
  const hasNV = () => forms.some(nvForm);
  // a Brave Shift form has no EX steps of its own in the game data: it uses its normal form's EX level
  const twin = f => (side === 'shift' ? formsOf(sides.normal).find(x => x.label === f?.label) : null);
  const exSteps = f => (nvForm(f) ? f.ex.length || twin(f)?.ex.length || 0 : 0);
  let fi = forms.findIndex(f => f.label === q.get('form')), ex = 0;
  if (fi < 0) fi = forms.length - 1;
  ex = Math.min(Math.max(+q.get('ex') || 0, 0), exSteps(forms[fi]));
  const F = () => forms[fi];
  const STATK = cfg().stats;
  const exAdd = (f, n) => Object.fromEntries(STATK.map(k => [k, f.ex.slice(0, n).reduce((a, x) => a + (x[k] || 0), 0)]));
  const formName = (f = F(), n = ex) => (f ? `${side === 'shift' ? 'Brave Shift ' : ''}${f.label}${nvForm(f) && n ? ` EX${n}` : ''}` : '');
  // what an ability needs: "NV+2" in the game data means EX2 on an NV form; levels past 100 are NV levels
  const needOf = sk => {
    const m = typeof sk.rarity === 'string' ? /^NV\+?(\d)$/.exec(sk.rarity) : null;
    if (m) return { nv: true, ex: +m[1], rarity: 7, text: `NV EX${m[1]}` };
    if (sk.rarity === 7 && sk.level > 100 && hasNV()) return { nv: true, ex: 0, rarity: 7, text: 'NV' };
    return { nv: false, ex: 0, rarity: +sk.rarity || 0, text: sk.rarity === 7 && hasNV() ? '7★/NV' : `${sk.rarity}★` };
  };
  const learned = (sk, f = F(), n = ex) => { if (!f) return true; const w = needOf(sk); return (!w.nv || nvForm(f)) && n >= w.ex && (f.rarity || 0) >= w.rarity; };
  const allForms = Object.values(sides).flatMap(formsOf);
  const maxOf = Object.fromEntries(STATK.map(k => [k, Math.max(1, ...allForms.filter(f => f.stats).map(f => f.stats[k][1] + exAdd(f, f.ex.length)[k]))]));

  const formArt = h('span.form-art');
  const formSw = partner || forms.length > 1 || forms.some(f => exSteps(f)) ? h('div.formsw') : null;
  const formStats = h('div');
  const lbBox = h('div');
  const abWrap = h('div');
  const kitCount = h('h3.sub');
  const kind = { Passive: 'green', Magic: 'violet', Active: 'blue' };
  // ability lists, one per side (a Brave Shift form has its own), built when first shown
  const abLists = {};
  const abListOf = x => (abLists[side] ??= (() => {
    const rows = [];
    const list = h('ul.abs', fold(x.skills.map(sk => { const tag = h('span.ab-lock'); const li = h('li.ab.noicon', h('div.ab-body',
      h('p.ab-h', h('span.ab-n', sk.name), pill(sk.type, kind[sk.type] || 'steel'), h('span.dim', ` from ${needOf(sk).text} Lv ${sk.level}`), sk.mp ? h('span.dim', ` · ${sk.mp} MP`) : null, sk.from === 'wiki' ? h('span.inf', { title: 'The game data has no English text for this effect: the wording is from the unit\'s wiki page' }, 'Wiki text') : null, tag),
      sk.effects.length ? h('ul.effects', sk.effects.map(e => h('li', rich(e)))) : h('p.dim', 'Effect text not in the game data.'))); rows.push({ sk, li, tag }); return li; }), 8, 'abilities'));
    return { list, rows };
  })());
  // replaceChildren prints null and lists as text: put() flattens and drops empties (as in team.js)
  const put = (el, ...kids) => el.replaceChildren(...kids.flat(Infinity).filter(k => k != null && k !== false && k !== ''));

  /* the base under the sprite (drawn for this site; the game's own stand art is not in the archived files),
     with an on/off switch that is remembered */
  let baseOn = store.get('unit.base', true);
  const baseBtn = () => h('button.anim-tg.base-tg', { type: 'button', 'aria-pressed': String(baseOn), onclick() {
    baseOn = !baseOn; store.set('unit.base', baseOn); applyBase();
  } }, baseOn ? 'Base on' : 'Base off');
  const applyBase = () => {
    hero.classList.toggle('nobase', !baseOn);
    hero.querySelectorAll('.base-tg').forEach(b => { b.setAttribute('aria-pressed', String(baseOn)); b.textContent = baseOn ? 'Base on' : 'Base off'; });
  };

  const drawForm = (save = true) => {
    const f = F(), x = W();
    hero.dataset.tier = side === 'shift' ? 'shift' : nvForm(f) ? 'nv' : 'star';
    // art: the form's own idle and battle animations and stills (the unit's main sprite only when a form has none)
    const still = f?.still ? img(f.still, `${x.name} at ${formName(f, 0)}`, { cls: 'sprite fstill', eager: true, priority: 'high' }) : null;
    if (still) still.addEventListener('load', () => { still.style.width = `${Math.min(still.naturalWidth * 2.4, 320)}px`; });
    const fallback = x.sprite ? img(x.sprite, `${x.name} sprite`, { cls: 'sprite', w: 87, h: 88, eager: true, priority: 'high' }) : uIcon(x, 112);
    put(formArt, animatedSprite(f ? f.anim : x.anim, still || fallback, f ? `${x.name} at ${formName(f, 0)}` : x.name, { under: unitStand(f?.label || x.rarity), extra: baseBtn(), footAnim: f?.animFoot, footStill: f?.stillFoot, idle: f?.idle, footIdle: f?.idleFoot, battle: f?.battle, footBattle: f?.battleFoot }));
    if (formSw) put(formSw,
      partner ? h('div.fs-row', { role: 'group', 'aria-label': 'Brave Shift' }, h('span.fs-l', 'Shift'),
        [['normal', 'Normal'], ['shift', 'Brave Shift']].map(([k, label]) => h('button.chip', { type: 'button', 'aria-pressed': String(side === k), onclick() {
          if (side === k) return;
          const was = F()?.label; side = k; forms = formsOf(W());
          fi = forms.findIndex(y => y.label === was); if (fi < 0) fi = forms.length - 1;
          ex = Math.min(ex, exSteps(F())); drawForm();
        } }, label))) : null,
      forms.length > 1 ? h('div.fs-row', { role: 'group', 'aria-label': 'Form' }, h('span.fs-l', 'Form'),
        forms.map((y, i) => h('button.chip', { type: 'button', 'aria-pressed': String(i === fi), onclick() { fi = i; ex = Math.min(ex, exSteps(y)); drawForm(); } }, rarityChip(y.label)))) : null,
      exSteps(f) ? h('div.fs-row', { role: 'group', 'aria-label': 'EX level' }, h('span.fs-l', 'EX'),
        // extra stars: tap a star to go to that EX level, tap the top lit star again to step back
        Array.from({ length: exSteps(f) }, (_, k) => h('button.exstar', { type: 'button', 'aria-pressed': String(k < ex), 'aria-label': `EX${k + 1}`, title: `EX${k + 1}`, onclick() { ex = ex === k + 1 ? k : k + 1; drawForm(); } }, '★')),
        h('span.fs-now', ex ? `EX${ex}` : 'No EX')) : null);
    // the form's stats at max level, EX steps added
    if (f?.stats) {
      const add = exAdd(f, ex);
      const lb = x.lbs?.[f.lbId] || null;
      const res = [...cfg().elements.map((e, j) => [e, f.resist.element?.[j] || 0]), ...cfg().ailments.map((e, j) => [e, f.resist.status?.[j] || 0])];
      put(formStats,
        h('p.sub', `${formName()} at max level`),
        h('ul.meters', STATK.map(k => { const v = f.stats[k][1] + add[k]; return h('li.mrow', { title: `${k}: ${fmt.num(f.stats[k][0])} at level 1, ${fmt.num(v)} at max${add[k] ? ` (EX adds ${fmt.num(add[k])})` : ''}` },
          h('span.m-k', k), h('span.m-bar', h('span.m-fill', { style: { width: `${(v / maxOf[k]) * 100}%` } })), h('span.m-v', fmt.num(v), h('small', add[k] ? ` +${fmt.num(add[k])} EX` : ` from ${fmt.num(f.stats[k][0])}`))); })),
        side === 'shift' && ex ? h('p.fine', 'The game data has no EX stat steps for a Brave Shift form, so these are its base stats. The EX level still counts for the abilities it unlocks.') : null,
        h('div.pills', f.pots ? pill(`Pots HP +${fmt.num(f.pots.HP)} · ATK +${fmt.num(f.pots.ATK)}`, 'steel') : null, f.slots ? pill(`${f.slots} ability slots`, 'cyan') : null, f.hits ? pill(`Attack ${f.hits} hit${f.hits > 1 ? 's' : ''}`, 'steel') : null),
        lb ? h('p.fine', h('b', 'Limit Burst: '), lb.name) : null,
        f.leader ? h('p.fine', h('b', 'Leader skill: '), f.leader) : null,
        res.some(([, v]) => v) ? [h('p.sub', 'Resistances'), h('div.res', res.map(([e, v]) => h('div.res-c', { class: v ? (v < 0 ? 'neg' : '') : 'zero', title: `${e.label} ${v > 0 ? '+' : ''}${v}%` }, img(e.icon, e.label, { w: 24, h: 24 }), h('span', v ? `${v > 0 ? '+' : ''}${v}` : '–'))))] : null);
    } else put(formStats, h('p.dim', 'The game data has no stats for this form.'));
    // kit follows the form: its LB, and which abilities it has learned (a Brave Shift form shows its own list)
    const lb = (f && x.lbs?.[f.lbId]) || x.lb;
    put(lbBox, lb ? h('div.lb', h('span.gem', { 'aria-hidden': 'true' }), h('div', h('p.ab-h', h('span.ab-n', lb.name), pill('Limit Burst', 'gold'), lb.hits ? h('span.dim', ` ${lb.hits} hits`) : null, f ? h('span.dim', ` · ${formName(f, 0)}`) : null),
      h('p.sub', 'At max level'), h('ul.effects', (lb.max.length ? lb.max : lb.min).map(e => h('li', rich(e)))))) : null);
    const ab = abListOf(x);
    if (abWrap.firstChild !== ab.list) put(abWrap, ab.list);
    let have = 0;
    for (const r of ab.rows) { const ok = learned(r.sk); have += ok; r.li.classList.toggle('locked', !ok); put(r.tag, ok ? null : pill(`Needs ${needOf(r.sk).text}`, 'steel')); }
    kitCount.textContent = f ? `Abilities (${have} of ${x.skills.length} at ${formName()})` : `Abilities (${x.skills.length})`;
    applyBase();
    if (save && f) history.replaceState(null, '', `#/unit/${id}?form=${encodeURIComponent(f.label)}${ex ? `&ex=${ex}` : ''}${partner ? `&shift=${side === 'shift' ? 1 : 0}` : ''}`);
  };

  const hero = h('header.hero', { style: { '--el': 'var(--el-dark)' } },
    h('div.hero-stage', h('div.hero-glow', { 'aria-hidden': 'true' }), formArt),
    h('div.hero-info',
      h('p.eyebrow', [u.number ? `Unit #${u.number}` : eo ? 'Exvius Offline unit' : null, u.origin].filter(Boolean).join(' · ')),
      h('h1.name', u.name),
      u.nameJp ? h('p.dim', { lang: 'ja' }, u.nameJp) : null,
      h('div.chips.static',
        h('span.chip.on', rarityChip(u.rarity), u.maxRarity !== u.rarity ? [h('span.arrow', '→'), rarityChip(u.maxRarity)] : null),
        (u.roleSources || u.roles.map(tag => ({ tag, from: 'wiki' }))).map(r => h('a.chip.on.rtag', { href: `#/units?role=${encodeURIComponent(r.tag)}`, 'data-from': r.from, title: ROLE_FROM[r.from] || '' }, r.tag)),
        u.gender ? h('span.chip.on', u.gender) : null,
        srvPill(u.server), u.limited ? pill('Time-limited', 'red') : null),
      // the elements it deals damage with and the magic it can cast, each a link to every unit that shares it
      u.kit && (u.kit.elements.length || Object.keys(u.kit.magic).length) ? h('div.chips.static.kt-hero',
        u.kit.elements.map(e => kitLink('element', e)),
        Object.entries(u.kit.magic).map(([s, n]) => kitLink('magic', `${s} Magic`, n ? `Lv ${n}` : null))) : null,
      formSw,
      h('p.dim', [u.released.GL ? `Global release ${fmt.date(u.released.GL)}` : null, u.released.JP ? `Japan release ${fmt.date(u.released.JP)}` : null].filter(Boolean).join(' · ') || (eo ? 'Added by the Exvius Offline fan project: not in the original game' : 'No dated release recorded')),
      // a Brave Shift form arrives with its normal form (its dates are that form's)
      u.shiftOf ? h('p.dim', 'Brave Shift form of ', h('a', { href: `#/unit/${u.shiftOf}` }, byId.get(u.shiftOf)?.name || 'its normal form'), ': it comes with that unit, so the dates are its release.') : null,
      boxButton('unit', { id, name: u.name, icon: u.icon, rarity: u.rarity, maxRarity: u.maxRarity })),
    favButton('unit', id, u.name));

  const answers = h('div.answers', { role: 'list' },
    first ? quick('Release banner', h('a', { href: `#/banner/${first.key}` }, first.row?.name || 'Featured summon'), `${srv(first.server)} · ${fmt.date(first.date, true)}`) : quick('Release banner', 'Not recorded', u.acquisition || 'In the general summon pool'),
    quick('Rate per pull', p ? h('b.big', fmt.pct(p)) : 'Not published', first ? (p ? `featured ${u.rarity}` : first.r.era?.note || 'for that era') : null),
    p ? quick(`One ${s.multi.label}`, h('b.big', `≈${fmt.pct(odds.atLeastOne(p, s.multi.pulls))}`), `${fmt.num(s.multi.cost)} ${cfg().currency.premium.name}`) : null,
    quick('Time-limited', u.limited ? 'Yes' : 'No', u.limited ? 'gone after its banners' : 'stayed in the summon pool'),
    u.shops.length ? quick('Shops that sold it', h('b.big', String(u.shops.length)), 'tickets & coins') : null);

  /* how to get */
  const getRows = [
    ...rated.map(b => h('li.get',
      h('div.get-head', h('span.mtag', { 'data-tone': 'nv' }, h('span', 'Summon')), srvPill(b.server)),
      h('a.get-art', { href: `#/banner/${b.key}`, 'aria-hidden': 'true', tabindex: '-1' }, summonBanner(artMap[b.key]?.art || b.row?.art, (b.row?.icons || '').split('|'), null, { sprites: b.row?.sprites ? b.row.sprites.split('|') : [] })),
      h('div.get-body',
        h('a.get-t', { href: `#/banner/${b.key}` }, b.row?.name || 'Featured summon'),
        h('p.get-m', `${srv(b.server)} · opened ${fmt.date(b.date)} · ${b.until ? 'until ' + fmt.date(b.until) : 'end date not recorded'}${b.others ? ` · ${b.others} other featured` : ''}`),
        b.r.per ? h('div.pills', pill(`${fmt.pct(b.r.per)} per pull`, 'gold'), pill(`≈${fmt.pct(odds.atLeastOne(b.r.per, 10))} in 10`, 'steel'), pill(`≈${fmt.pct(odds.atLeastOne(b.r.per, s.multi.pulls))} per ${s.multi.label}`, 'steel'))
          : h('p.basis', b.r.total ? `${u.rarity} crystal total ${fmt.pct(b.r.total)} that era; the per-unit share was not published.` : 'Rates were not published for this era.'),
        b.server === 'JP' ? h('p.basis', s.jpNote) : null))),
    // shops that sold it: the same shop cards as item pages (its event banner or currency, linked to the shop page)
    ...(await shopCards(u.shops.filter(x => x.shop).map(x => ({ shop: x.shop, shopName: x.shopName, price: x.price, server: x.server })))),
  ];
  // no banner or shop of its own: a second record of the same unit in the game data (e.g. Immortal Knight Garland
  // 201000527 beside 201000505, or a Japan-only id of a Global unit). The other record has the banners and shops,
  // so each is a card to it, with no claim about how this record was handed out.
  const versionCards = !getRows.length ? (u.related || []).map(rid => byId.get(rid)).filter(Boolean).map(r => getCard({
    tag: 'Same unit', tone: 'steel', href: `#/unit/${r.id}`, title: r.name,
    art: plateArt(r.icon ? img(r.icon, '', { w: 84, h: 57, cls: 'uic' }) : null, r.name), badges: [srvPill(r.server)],
    meta: `Another record of ${r.name} in the game data, with no summon or shop of its own: that page has them.` })) : [];
  const howTo = section('get', 'How to get', 'nv',
    why(u.banners.length ? 'Release and featured banners from the wiki\'s Update Schedule, with the rates the game used at that date, then any shop that offered the unit.' : `No dated release banner is recorded. ${u.acquisition ? `Acquisition: ${u.acquisition}.` : ''} Launch units and NV versions of older units sat in the general summon pool.`),
    getRows.length ? h('ul.gets', getRows) : versionCards.length ? h('ul.gets', versionCards) : null,
    u.related?.length && !versionCards.length ? h('p.ab-t', 'Same name, other version: ', u.related.map((rid, i) => [i ? ', ' : '', h('a', { href: `#/unit/${rid}` }, `${u.name} (other version)`)])) : null);

  const oddsSec = p ? section('odds', 'Summon odds', 'gold', why(`At ${fmt.pct(p)} per pull on its ${srv(first.server)} release banner.`), oddsCalc(p, u.name)) : null;

  /* kit tags (tools/ffbe-kit.mjs): what the whole kit can do, across every form; each tag opens every unit that has it */
  const K = u.kit;
  const tagRow = (label, kids) => (kids.length ? h('div.kt-row', h('span.kt-l', label), h('div.kt-chips', kids)) : null);
  const tagRows = [
    // the game and the categories are the game's own (leader skills and vision cards ask for a category)
    u.origin ? tagRow('Game', [h('a.chip.kittag', { href: `#/units?origin=${encodeURIComponent(u.origin)}`, 'data-g': 'cat', title: `More units from ${u.origin}` }, u.origin)]) : null,
    tagRow('Categories', (u.cats || []).map(c => kitLink('cat', c))),
    ...(K ? [tagRow('Deals', K.elements.map(e => kitLink('element', e))),
    tagRow('Magic', Object.entries(K.magic).map(([s, n]) => kitLink('magic', `${s} Magic`, n ? `Lv ${n}` : null))),
    tagRow('Abilities', K.traits.map(t => kitLink('trait', t))),
    tagRow('Imbues', K.imbue.map(e => kitLink('imbue', e))),
    tagRow('Imperils', K.imperil.map(e => kitLink('imperil', e))),
    tagRow('Killer', K.killers.map(([r, pct]) => kitLink('killer', r, `${pct}%`))),
    tagRow('Chain family', (u.chain || []).map(c => kitLink('chain', c)))] : []),
  ].filter(Boolean);
  const tagsBox = tagRows.length ? h('div.kt-box', h('p.sub', 'Tags'), tagRows,
    h('p.fine', 'The game and the categories are the game\'s own (leader skills and vision cards ask for a category); the rest is read from every ability, limit burst and enhancement across all of its forms, plus the game data\'s magic levels. Tap a tag for every unit that has it.')) : null;

  /* kit */
  const kit = section('kit', 'Kit', 'violet',
    tagsBox,
    u.leader ? h('div.lb', h('span.gem', { 'aria-hidden': 'true' }), h('div', h('p.ab-h', h('span.ab-n', u.leader.name), pill('Leader skill', 'nv')), u.leader.effects.length ? h('ul.effects', u.leader.effects.map(e => h('li', rich(e)))) : h('p.dim', 'Its effect text is not in the game data or on the wiki.'), u.leader.from === 'wiki' ? h('p.fine', 'Wording from the unit\'s wiki page: the game data has no English text for this effect.') : null)) : null,
    lbBox,
    kitCount,
    abWrap);
  drawForm(false);
  const formSec = forms.length ? section('form', 'This form', 'gold', why(partner ? 'Follows the Shift, Form and EX switch at the top. Each EX step adds stats and can unlock abilities.' : hasNV() ? 'Follows the Form and EX switch at the top. Each EX step adds stats and can unlock abilities.' : 'Follows the Form switch at the top.'), formStats) : null;

  /* skill enhancements (+1/+2) and latent skills */
  const matChip = n => n.key ? h('a.mat.link', { href: `#/item/${n.key}` }, itemIcon(n, 32), h('span.mat-n', `×${fmt.num(n.n)}`), h('span.mat-t', n.name)) : h('span.mat', h('span.mat-n', `×${fmt.num(n.n)}`), h('span.mat-t', n.name));
  const gilChip = g => (g ? h('span.mat', img(cfg().currency.soft.icon, '', { w: 26, h: 26 }), h('span.mat-n', fmt.compact(g)), h('span.mat-t', cfg().currency.soft.name)) : null);
  const enh = u.enhancements?.length ? section('enhance', `Enhancements (${u.enhancements.length})`, 'cyan',
    why('Abilities the unit can upgrade to +1 and +2, what each step changes, and the materials it costs.'),
    h('ul.abs', fold(u.enhancements.map(e => h('li.ab.noicon', h('div.ab-body',
      h('p.ab-h', h('span.ab-n', e.skill), pill(`+${e.steps.length}`, 'cyan')),
      e.steps.map(st => h('div.enh-step', h('p.sub', `+${st.plus}`),
        st.effects.length ? h('ul.effects', st.effects.map(x => h('li', rich(x)))) : null,
        h('div.mats', st.needs.map(matChip), gilChip(st.gil))))))), 6, 'enhancements'))) : null;
  const latent = u.latent?.length ? section('latent', `Latent skills (${u.latent.length})`, 'violet',
    why('Skills unlocked with Enlightenment Points (EP).'),
    h('ul.abs', u.latent.map(l => h('li.ab.noicon', h('div.ab-body',
      h('p.ab-h', h('span.ab-n', l.name), pill(`${fmt.num(l.ep)} EP`, 'violet'), l.gil ? h('span.dim', ` · ${fmt.num(l.gil)} Gil`) : null),
      l.effects.length ? h('ul.effects', l.effects.map(x => h('li', rich(x)))) : null))))) : null;

  /* side: stats, trust, awakening, equipment */
  const statsEl = u.stats.length ? statsBlock({ stats: { rows: u.stats, pots: Object.fromEntries(cfg().stats.map(k => [k, u.pots?.[k] ?? 0])), note: 'Max-level values per rarity, before pots. From the game data.' } }) : null;
  // the normal attack's hits, from the game data (the frame each hit lands on)
  if (statsEl && u.attackHits?.count) statsEl.append(h('p.fine', h('b', 'Normal attack: '), `${u.attackHits.count} hit${u.attackHits.count === 1 ? '' : 's'}`, u.attackHits.frames?.length ? ` (frames ${u.attackHits.frames.join(', ')})` : ''));
  const stats = statsEl;
  const trust = u.trust.length ? section('trust', 'Trust rewards', 'green',
    h('ul.xlist', u.trust.map(t => h('li.xrow', t.key ? h('a.ilink', { href: `#/item/${t.key}` }, itemIcon(t, 28), h('span', t.name)) : h('span', t.name), h('span.xprice', t.kind))))) : null;
  const awaken = u.awaken.length ? section('awaken', 'Awakening', 'cyan',
    h('ol.steps', u.awaken.map(a => h('li.step',
      h('div.step-to', h('span', a.from), h('span.arrow', '↓'), h('span', a.to)),
      h('div.mats', a.needs.map(n => n.key ? h('a.mat.link', { href: `#/item/${n.key}` }, itemIcon(n, 32), h('span.mat-n', `×${fmt.num(n.n)}`), h('span.mat-t', n.name)) : h('span.mat', h('span.mat-n', `×${fmt.num(n.n)}`), h('span.mat-t', n.name))),
        a.gil ? h('span.mat', img(cfg().currency.soft.icon, '', { w: 26, h: 26 }), h('span.mat-n', fmt.compact(a.gil)), h('span.mat-t', cfg().currency.soft.name)) : null))))) : null;
  const equip = u.equip.length ? section('equip', 'Equipment', 'steel', h('div.kt-chips', u.equip.map(e => kitLink('equip', e))),
    h('p.fine', 'Tap a type for every unit that can equip it.')) : null;

  // the Exvius Offline side: How to get, and odds only for a unit its banners feature (the bar had a dead Odds link otherwise)
  const ways = eo ? (u.from || []).map(x => ['Event', x.name, x.how.join(' · ')]) : null; // how the offline app gives out its own units
  const eoSec = off ? h('div', await O.unitSection(id, u.name, ways)) : null, hasEo = x => eoSec?.querySelector(`#${x}`);
  const nav = [...(eoSec ? [hasEo('eo-get') ? ['eo-get', 'How to get'] : null, hasEo('eo-odds') ? ['eo-odds', 'Odds'] : null] : [['get', 'How to get'], p ? ['odds', 'Odds'] : null]), ['kit', 'Kit'], formSec ? ['form', 'Form'] : null, enh ? ['enhance', 'Enhance'] : null, latent ? ['latent', 'Latent'] : null, stats ? ['stats', 'Stats'] : null, trust ? ['trust', 'Trust'] : null, awaken ? ['awaken', 'Awaken'] : null, ['sources', 'Sources']].filter(Boolean);
  return h('div.page.entity',
    archiveNote(), hero, off ? await O.unitQuick(id, ways) : answers, jumpBar(nav),
    h('div.cols', h('div.col-main', eoSec ? [...eoSec.childNodes] : null, off ? null : howTo, off ? null : oddsSec, kit, enh, latent), h('aside.col-side', formSec, stats, trust, awaken, equip)),
    h('div.cols-end', sourcesBlock(u.sources, eo ? 'From the fan project Exvius Offline by Elvlin: its own numbers. Abilities shared with the original game\'s units are worded from the game data.' : 'Kit, stats and materials come from the game data; release dates from the wiki\'s Update Schedule; rates from the wiki\'s summon history.')));
}

/* =========================================================
   Summon banner browser
   ========================================================= */
/* banner art: the wiki's own banner when one was matched (data/summon-art.json), otherwise a
   stage built from the featured units, so every card shows its units at a glance */
export const summonArt = () => load('data/summon-art.json').then(m => m || {});
export function summonBanner(art, icons, label, o = {}) {
  if (art) return img(art, o.alt || '', { w: 640, h: 240, cls: 'ban', eager: o.eager });
  const ics = (icons || []).slice(0, 5);
  const known = ics.filter(Boolean);
  // no unit art at all (mostly Japan-only units): a named title plate, so cards still differ
  // full pixel sprites when every featured unit has one: the closest thing to the game's own banner
  const spr = (o.sprites || []).slice(0, 4);
  if (spr.length && spr.every(Boolean)) return h('span.ban.unitban.sprites', { 'data-n': String(spr.length) }, h('span.ub-glow', { 'aria-hidden': 'true' }),
    h('span.ub-units', spr.map(sp => img(sp, '', { w: 121, h: 97, cls: 'ub-spr' }))), label ? h('span.ub-cap', label) : null);
  if (!known.length && o.names) return h('span.ban.unitban.named', h('span.ub-ph', { 'aria-hidden': 'true' }), h('span.bp-t', o.names), label ? h('span.ub-cap', label) : null);
  return h('span.ban.unitban', { 'data-n': String(Math.min(ics.length, 5)) },
    h('span.ub-glow', { 'aria-hidden': 'true' }),
    known.length ? h('span.ub-units', ics.map(i => (i ? img(i, '', { w: 56, h: 38, cls: 'uic' }) : h('span.ub-ph', { 'aria-hidden': 'true' }))))
      : h('span.ub-ph.big', { 'aria-hidden': 'true' }),
    label ? h('span.ub-cap', label) : null);
}

export async function bannersView() {
  const [list, artMap] = await Promise.all([bannerIndex(), summonArt()]);
  const st = Object.assign({ server: null, year: null, rar: null, art: null, q: '' }, store.get('banners.filter', {}));
  const grid = h('div.egrid'), sentinel = h('div.sentinel', { 'aria-hidden': 'true' }), count = h('p.status-line', { role: 'status' });
  let shown = [], drawn = 0;
  const save = () => store.set('banners.filter', st);
  const years = [...new Set(list.map(b => b.date.slice(0, 4)))].sort().reverse();
  const artOf = b => artMap[b.id]?.art || b.art || null;
  const apply = () => {
    const q = st.q.trim().toLowerCase();
    shown = list.filter(b => b.units && (!st.server || b.server === st.server) && (!st.year || b.date.startsWith(st.year)) && (!st.rar || b.rarities.split(',').includes(st.rar))
      && (!st.art || !!artOf(b) === (st.art === 'yes')) && (!q || b.name.toLowerCase().includes(q)))
      .sort((a, b) => cmp(b.date, a.date) || cmp(a.server, b.server));
    grid.replaceChildren(); drawn = 0; more(); recheck();
    count.textContent = `${fmt.num(shown.length)} featured summons`;
    if (!shown.length) grid.append(h('div.empty', h('p', 'No banner matches these filters.')));
  };
  const more = () => {
    const next = shown.slice(drawn, drawn + 24);
    drawn += next.length;
    grid.append(...next.map(b => h('a.ecard', { href: `#/banner/${b.id}` },
      summonBanner(artOf(b), b.icons.split('|'), [...new Set(b.rarities.split(',').filter(Boolean))].join(' · '), { names: b.name.replace(/ featured summon$/, ''), sprites: b.sprites ? b.sprites.split('|') : [] }),
      h('span.ecard-b', h('span.ecard-t', b.name.replace(/ featured summon$/, '')),
        h('span.ecard-m', `Featured summon · ${fmt.date(b.date, true)}${b.until ? ' – ' + fmt.date(b.until, true) : ''}`),
        h('span.ecard-p', srvPill(b.server), b.rarities.split(',').filter(Boolean).map(r => pill(r, r === 'NV' ? 'nv' : 'gold')))))));
  };
  const recheck = endless(sentinel, () => drawn < shown.length && (more(), true));
  const fp = filterSheet([
    { key: 'server', label: 'Server', opts: () => [['GL', 'Global'], ['JP', 'Japan']] },
    { key: 'rar', label: 'Features', opts: () => [['NV', 'NV'], ['5★', '5★'], ['4★', '4★'], ['3★', '3★']] },
    { key: 'year', label: 'Year', opts: () => years.map(y => [y, y]) },
    { key: 'art', label: 'Banner art', opts: () => [['yes', 'Original banner'], ['no', 'Unit stage']] },
  ], st, () => { save(); apply(); }, () => shown.length, { noun: 'banners' });
  const input = h('input.search-in.local', { type: 'search', placeholder: 'Find a banner by unit name', 'aria-label': 'Filter banners', enterkeyhint: 'search' });
  input.value = st.q;
  let t;
  input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { st.q = input.value; save(); apply(); }, 120); });
  apply();
  return h('div.page',
    h('h1.page-title', 'Summon banners'),
    why('Every unit release on Global and Japan, from the wiki\'s Update Schedule, newest first. Cards show the original banner where the wiki or the game\'s archived files kept it (324 of 376 Global banners); the rest stage their featured units. The game never archived its banner titles, so each banner is named by its featured units.'),
    h('div.fbar.fs-bar', input, fp.button), fp.bar, count, grid, sentinel);
}

/* =========================================================
   Summon banner page
   ========================================================= */
export async function bannerView(key) {
  const curated = (await load('data/banners.json')) || {};
  if (curated[key]) return V.bannerView(key);
  const [b, artMap] = await Promise.all([load(`data/summons/${key}.json`), summonArt()]);
  if (!b) return notFound('banner');
  if (!b.art && artMap[key]) { b.art = artMap[key].art; b.artSrc = artMap[key].src; }
  const s = cfg().summon;
  const feats = b.featured.map(f => ({ ...f, r: rateFor(b.date, f.rarity) }));
  const firstRated = feats.find(f => f.r.per);
  const era = rateFor(b.date, 'NV').era;
  const tiers = era ? Object.entries(era.tiers) : [];
  return h('div.page.entity',
    archiveNote(),
    h('header.bhero.ev',
      b.art ? img(b.art, `${b.name} art`, { w: 640, h: 240, cls: 'ban', eager: true }) : h('div.unitstage', feats.slice(0, 5).map(f => f.sprite ? img(f.sprite, '', { w: 87, h: 88, cls: 'sprite sm' }) : uIcon(f, 72))),
      h('div.bhero-info',
        h('p.eyebrow', `${srv(b.server)} · featured summon`),
        h('h1.name.sm', b.name),
        h('p.basis', h('span.inf', 'Inferred'), ' The game never archived banner titles; this one is named by the units released that day.'),
        h('p.dim', `Opened ${fmt.date(b.date)} · ${b.until ? 'until ' + fmt.date(b.until) : 'end date not recorded'}`),
        b.server === 'JP' ? h('p.basis', s.jpNote) : null,
        b.artSrc ? h('p.fine', h('span.inf', { title: 'Matched by the featured unit names and the image date' }, 'Inferred'), ` Banner art: ${/^File:/.test(b.artSrc) ? `FFBE Wiki ${b.artSrc}` : b.artSrc}.`) : null)),
    section('featured', 'Featured units', 'nv',
      h('ul.feat', feats.map(f => h('li', h(f.uid ? 'a.featcard' : 'div.featcard', f.uid ? { href: `#/unit/${f.uid}` } : {},
        f.sprite ? img(f.sprite, '', { cls: 'sprite sm', w: 87, h: 88 }) : uIcon(f, 72),
        h('span.feat-n', f.name), h('span.feat-m', rarityChip(f.rarity || '?'), ' ', f.role || ''),
        f.r.per ? pill(`${fmt.pct(f.r.per)} per pull`, 'gold') : pill('Rate not published', 'steel'),
        f.limited ? pill('Time-limited', 'red') : null)))),
      b.alongside.length ? [h('h3.sub', 'Also released that day (not from summons)'), h('ul.names', b.alongside.map(a => h('li', a.uid ? h('a', { href: `#/unit/${a.uid}` }, a.name) : a.name)))] : null),
    section('rates', 'Rates that era', 'gold',
      why(era ? `${era.label} (from ${fmt.date(era.since)}). Each featured unit adds its own share to its crystal; the rest of the crystal is off-banner.` : 'No rate record for this date.'),
      tiers.length ? h('div.tbl-wrap', h('table.tbl.rates', h('caption.sr', 'Rates by crystal'),
        h('thead', h('tr', h('th', { scope: 'col' }, 'Crystal'), h('th', { scope: 'col' }, 'Each featured'), h('th', { scope: 'col' }, 'Featured here'), h('th', { scope: 'col' }, 'Crystal total'))),
        h('tbody', tiers.map(([r, t]) => { const n = feats.filter(f => String(f.rarity).replace('★', '') === r).length; return h('tr',
          h('th', { scope: 'row' }, rarityChip(r === 'NV' ? 'NV' : `${r}★`)), h('td', t.per != null ? `${t.per}%` : 'not published'), h('td', String(n)), h('td.best', `${t.total}%`)); })))) : null,
      era?.note ? h('p.fine', era.note) : null,
      h('p.fine', 'Source: ', h('a', { href: s.erasSource.url, target: '_blank', rel: 'noopener' }, s.erasSource.label), '. Only the first pull of a 10+1 uses the boosted 4★+ table.')),
    firstRated ? section('odds', `Odds for ${firstRated.name}`, 'gold', oddsCalc(firstRated.r.per, firstRated.name)) : null,
    sourcesBlock([{ label: 'FFBE Wiki: Update Schedule (unit releases)', url: 'https://exvius.fandom.com/wiki/Update_Schedule', read: '2026-11-30' }, { label: s.erasSource.label, url: s.erasSource.url, read: '2026-11-30' }]));
}
