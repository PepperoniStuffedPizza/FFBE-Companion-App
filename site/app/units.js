// units.js: every unit (Global + Japan) and the summon banner history.
// Data: data/units.json + data/units/<id>.json, data/summons-index.json + data/summons/<key>.json
// (built by tools/ffbe-units.mjs). Hand-written pages (data/curated-units/, data/banners.json) take over when present.
import { G, load, rows, h, img, rich, fmt, odds, store, edgeFade, asset } from './core.js';
import * as V from './views.js';
import { section, why, pill, quick, fold, jumpBar, favButton, sourcesBlock, archiveNote, notFound, remember, oddsCalc, statsBlock, filterPanel } from './views.js';
import { itemIcon } from './items.js';
import * as O from './offline.js';
import { boxButton } from './box.js';

const cfg = () => G.cfg;
const srv = s => (s === 'JP' ? 'Japan' : 'Global');
const srvPill = s => pill(srv(s), s === 'JP' ? 'red' : 'blue');

let unitIdxP, bannerIdxP;
export const unitIndex = () => (unitIdxP ??= load('data/units.json').then(ix => { const list = rows(ix); return { list, byId: new Map(list.map(u => [u.id, u])) }; }));
export const bannerIndex = () => (bannerIdxP ??= load('data/summons-index.json').then(ix => rows(ix)));

/* ---------- rates by date: the wiki's summon history (game.json summon.eras) ---------- */
export function rateFor(date, rarity) {
  const eras = cfg().summon.eras || [];
  const era = [...eras].reverse().find(e => date >= e.since) || null;
  const tier = era?.tiers?.[String(rarity || '').replace('★', '')] || null;
  return { era, per: tier?.per != null ? tier.per / 100 : null, total: tier?.total != null ? tier.total / 100 : null };
}

function uIcon(u, size = 48) {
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
const rarityChip = r => h('span.rar', { 'data-r': r }, r);

/* The unit's sprite, four ways: the game's IDLE animation (unit_idle_cgs) or its BATTLE stance (unit_standby_cgs),
   each ANIMATED or as a STILL (the idle still is the game's own still sprite; the battle still is the stance's first
   frame). Two remembered switches pick them: Animated | Still ("anim.on") and Idle | Battle ("anim.pose").
   Readers who ask for reduced motion start on the still.
   anim = battle animation, still = idle still (an element); o.idle = idle animation, o.battle = battle still;
   o.under: drawn behind the figure (the unit page's base); o.extra: a button placed beside the switches;
   o.footAnim / o.footIdle / o.footStill / o.footBattle: how far each image sits above its feet (tools/ffbe-ground.py). */
export function animatedSprite(anim, still, name, o = {}) {
  if (!anim && !o.idle && !o.under && !o.extra) return still;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let moving = (anim || o.idle) && !reduce && store.get('anim.on', true);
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

/* a round stand for a unit to stand on: drawn for this site (not game art). Its glow follows the form
   (--ub-glow: star forms cyan, NV orange, Brave Shift violet); the engraved circle turns slowly unless the
   reader asks for reduced motion. */
let baseN = 0;
export function unitBase() {
  const n = ++baseN, cx = 120, cy = 34, rx = 108, ry = 26, depth = 14;
  const tri = (r, flip) => [0, 120, 240].map(a => { const t = (a + (flip ? 180 : 0) - 90) * Math.PI / 180; return `${(r * Math.cos(t)).toFixed(1)},${(r * Math.sin(t)).toFixed(1)}`; }).join(' ');
  // gems along the front of the band, placed on its lower curve
  const gems = [-84, -56, -28, 0, 28, 56, 84].map(dx => { const y = cy + ry * Math.sqrt(1 - (dx / rx) ** 2) + depth / 2; return `<circle cx="${cx + dx}" cy="${y.toFixed(1)}" r="2.6" style="fill:var(--ub-glow)" opacity=".85"/>`; }).join('');
  const el = document.createElement('span');
  el.className = 'ubase';
  el.setAttribute('aria-hidden', 'true');
  // parsed as SVG (not innerHTML): the drawing is built from fixed numbers only, never from data or uploads
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 80" width="240" height="80" focusable="false">
  <defs>
    <radialGradient id="ubT${n}" cx="50%" cy="45%" r="60%"><stop offset="0" style="stop-color:var(--ub-glow)" stop-opacity=".42"/><stop offset=".55" stop-color="#101a44" stop-opacity=".95"/><stop offset="1" stop-color="#070b20"/></radialGradient>
    <linearGradient id="ubS${n}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#2a3460"/><stop offset=".5" stop-color="#151c3c"/><stop offset="1" stop-color="#090d22"/></linearGradient>
    <filter id="ubB${n}" x="-20%" y="-60%" width="140%" height="220%"><feGaussianBlur stdDeviation="6"/></filter>
  </defs>
  <ellipse cx="${cx}" cy="${cy + depth + 6}" rx="${rx + 6}" ry="${ry * .62}" fill="#000" opacity=".55" filter="url(#ubB${n})"/>
  <ellipse class="ub-halo" cx="${cx}" cy="${cy + depth}" rx="${rx - 4}" ry="${ry * .55}" style="fill:var(--ub-glow)" opacity=".28" filter="url(#ubB${n})"/>
  <path d="M${cx - rx},${cy} A${rx},${ry} 0 0 0 ${cx + rx},${cy} L${cx + rx},${cy + depth} A${rx},${ry} 0 0 1 ${cx - rx},${cy + depth} Z" fill="url(#ubS${n})"/>
  <path d="M${cx - rx},${cy + depth} A${rx},${ry} 0 0 0 ${cx + rx},${cy + depth}" fill="none" stroke="#c9a24a" stroke-width="1.6" opacity=".9"/>
  <path d="M${cx - rx},${cy + 3} A${rx},${ry} 0 0 0 ${cx + rx},${cy + 3}" fill="none" stroke="#7d6430" stroke-width="1" opacity=".8"/>
  ${gems}
  <ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="url(#ubT${n})" stroke="#e2c271" stroke-width="2"/>
  <g transform="translate(${cx} ${cy}) scale(1 ${(ry / rx).toFixed(3)})" fill="none" style="stroke:var(--ub-glow)">
    <g class="ub-spin">
      <circle r="94" stroke-width="1.6" opacity=".75" vector-effect="non-scaling-stroke"/>
      <circle r="84" stroke-width="5" stroke-dasharray="2 7" opacity=".55"/>
      <circle r="62" stroke-width="1.2" opacity=".7" vector-effect="non-scaling-stroke"/>
      <polygon points="${tri(62)}" stroke-width="1.2" opacity=".65" vector-effect="non-scaling-stroke"/>
      <polygon points="${tri(62, true)}" stroke-width="1.2" opacity=".65" vector-effect="non-scaling-stroke"/>
      <circle r="24" stroke-width="1.2" opacity=".8" vector-effect="non-scaling-stroke"/>
    </g>
  </g>
</svg>`;
  el.append(document.importNode(new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement, true));
  return el;
}

/* =========================================================
   Unit browser
   ========================================================= */
export async function unitsView() {
  const { list } = await unitIndex();
  const off = O.isOffline(), reach = off ? await O.offlineReach() : null;
  const EO = { pool: 'In a summon pool', other: 'Free, shop or reward', story: 'From the story or an event', none: 'No Offline source recorded' };
  const eoOf = id => (reach.pool.has(id) ? 'pool' : reach.other.has(id) ? 'other' : reach.story.has(id) ? 'story' : 'none');
  const st = Object.assign({ rarity: null, role: null, server: null, origin: null, has: null, eo: null, q: '' }, store.get('units.filter2', {}));
  const grid = h('div.ugrid'), sentinel = h('div.sentinel', { 'aria-hidden': 'true' }), count = h('p.status-line', { role: 'status' });
  let shown = [], drawn = 0;
  const save = () => store.set('units.filter2', st);
  const cnt = k => list.reduce((m, u) => (u[k] && (m[u[k]] = (m[u[k]] || 0) + 1), m), {});
  // every tag can be filtered on, not only primary roles (tags read from skills add Mitigator, Buffer and more)
  const roleCount = list.reduce((m, u) => { for (const r of [u.role, ...(u.tags || [])]) if (r) m[r] = (m[r] || 0) + 1; return m; }, {});
  const roles = Object.entries(roleCount).sort((a, b) => b[1] - a[1]).map(([r]) => r);
  const origins = Object.entries(cnt('origin')).sort((a, b) => b[1] - a[1]).map(([r]) => r);
  const HAS = { banner: 'Has a release banner', limited: 'Time-limited', none: 'No dated release' };
  const apply = () => {
    const q = st.q.trim().toLowerCase();
    shown = list.filter(u => (!st.rarity || u.rarity === st.rarity) && (!st.role || u.role === st.role || u.tags.includes(st.role)) && (!st.server || u.server === st.server)
      && (!st.origin || u.origin === st.origin) && (!st.has || (st.has === 'banner' ? u.released || u.releasedJp : st.has === 'limited' ? u.limited : !u.released && !u.releasedJp))
      && (!off || !st.eo || eoOf(u.id) === st.eo) && (!q || u.name.toLowerCase().includes(q)))
      .sort((a, b) => ((b.released || b.releasedJp || '') || '').localeCompare((a.released || a.releasedJp || '')) || a.name.localeCompare(b.name));
    grid.replaceChildren(); drawn = 0; more();
    const bits = [st.rarity, st.role, st.server && srv(st.server), st.origin, st.has && HAS[st.has], off && st.eo && EO[st.eo], st.q && `"${st.q}"`].filter(Boolean);
    count.replaceChildren(...[`${fmt.num(shown.length)} of ${fmt.num(list.length)} units`, bits.length ? h('span.dim', ` · ${bits.join(' · ')}`) : null,
      bits.length ? h('button.linkbtn', { type: 'button', onclick() { Object.assign(st, { rarity: null, role: null, server: null, origin: null, has: null, eo: null, q: '' }); input.value = ''; save(); fp.redraw(); apply(); } }, 'Clear') : null].filter(Boolean));
    if (!shown.length) grid.append(h('div.empty', h('p', 'No unit matches these filters.')));
  };
  const more = () => {
    const next = shown.slice(drawn, drawn + 96);
    drawn += next.length;
    grid.append(...next.map(u => h('a.utile', { href: `#/unit/${u.id}` },
      uIcon(u, 56),
      h('span.utile-n', u.name),
      h('span.utile-m', rarityChip(u.rarity), u.maxRarity !== u.rarity ? h('span.dim', `→${u.maxRarity}`) : null, u.server === 'JP' ? h('b.jp', ' JP') : null, u.limited ? h('b.lim', ' LTD') : null, off && eoOf(u.id) !== 'none' ? h('b.eo', ' EO') : null))));
  };
  new IntersectionObserver(es => { if (es[0].isIntersecting && drawn < shown.length) more(); }, { rootMargin: '1200px' }).observe(sentinel);
  const rarities = [...new Set(list.map(u => u.rarity))].filter(r => r && r !== '?').sort((a, b) => (b === 'NV') - (a === 'NV') || parseInt(b) - parseInt(a));
  const fp = filterPanel([
    { key: 'rarity', label: 'Base rarity', opts: () => [...rarities.map(r => [r, r]), ...(list.some(u => u.rarity === '?') ? [['?', 'Unknown']] : [])] },
    { key: 'server', label: 'Server', opts: () => [['GL', 'Global'], ['JP', 'Japan only']] },
    ...(off ? [{ key: 'eo', label: 'In Exvius Offline', opts: () => Object.entries(EO) }] : [{ key: 'has', label: 'Release', opts: () => Object.entries(HAS) }]),
    { key: 'role', label: 'Role', opts: () => roles.map(r => [r, r]) },
    { key: 'origin', label: 'Game', opts: () => origins.map(r => [r, r]) },
  ], st, () => { save(); apply(); });
  const input = h('input.search-in.local', { type: 'search', placeholder: 'Filter units by name', 'aria-label': 'Filter units', enterkeyhint: 'search' });
  input.value = st.q;
  let t;
  input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { st.q = input.value; save(); apply(); }, 120); });
  input.addEventListener('keydown', e => { if (e.key === 'Enter') input.blur(); });
  apply();
  return h('div.page',
    h('h1.page-title', 'Units'),
    why(off ? 'Every unit, with how to get it in Exvius Offline: its summon pools, free claims, shops and rewards. EO marks units the offline app gives out.' : 'Every unit on Global and Japan (summonable, story and event units), newest release first. Open one for its banners and odds, any shop that sold it, its kit and what it takes to awaken.'),
    h('div.fbar', input), fp.el, count, grid, sentinel);
}

/* =========================================================
   Unit page
   ========================================================= */
export async function unitView(id, q = new URLSearchParams()) {
  const { byId } = await unitIndex();
  if (byId.get(id)?.curated && !O.isOffline()) return V.unitView(id); // hand-written page (official view)
  const [u, banners, artMap] = await Promise.all([load(`data/units/${id}.json`), bannerIndex(), summonArt()]);
  if (!u) return notFound('unit');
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
  const partner = partnerId ? await load(`data/units/${partnerId}.json`) : null;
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
      h('p.eyebrow', [u.number ? `Unit #${u.number}` : null, u.origin].filter(Boolean).join(' · ')),
      h('h1.name', u.name),
      u.nameJp ? h('p.dim', { lang: 'ja' }, u.nameJp) : null,
      h('div.chips.static',
        h('span.chip.on', rarityChip(u.rarity), u.maxRarity !== u.rarity ? [h('span.arrow', '→'), rarityChip(u.maxRarity)] : null),
        (u.roleSources || u.roles.map(tag => ({ tag, from: 'wiki' }))).map(r => h('span.chip.on.rtag', { 'data-from': r.from, title: ROLE_FROM[r.from] || '' }, r.tag)),
        u.gender ? h('span.chip.on', u.gender) : null,
        srvPill(u.server), u.limited ? pill('Time-limited', 'red') : null),
      formSw,
      h('p.dim', [u.released.GL ? `Global release ${fmt.date(u.released.GL)}` : null, u.released.JP ? `Japan release ${fmt.date(u.released.JP)}` : null].filter(Boolean).join(' · ') || 'No dated release recorded'),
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
    ...u.shops.map(x => h('li.get',
      h('div.get-head', h('span.mtag', { 'data-tone': 'gold' }, h('span', 'Shop')), srvPill(x.server)),
      h('div.get-body',
        x.shop ? h('a.ilink', { href: `#/shop/${x.shop}` }, itemIcon({ icon: x.icon, category: 'Coin & token' }, 28), h('span', x.shopName)) : h('span.get-t', x.shopName),
        h('p.get-m', `Costs ${fmt.num(x.price)} ${x.shopName}`)))),
  ];
  const howTo = section('get', 'How to get', 'nv',
    why(u.banners.length ? 'Release and featured banners from the wiki\'s Update Schedule, with the rates the game used at that date, then any shop that offered the unit.' : `No dated release banner is recorded. ${u.acquisition ? `Acquisition: ${u.acquisition}.` : ''} Launch units and NV versions of older units sat in the general summon pool.`),
    getRows.length ? h('ul.gets', getRows) : null,
    u.related?.length ? h('p.ab-t', 'Same name, other version: ', u.related.map((rid, i) => [i ? ', ' : '', h('a', { href: `#/unit/${rid}` }, `${u.name} (other version)`)])) : null);

  const oddsSec = p ? section('odds', 'Summon odds', 'gold', why(`At ${fmt.pct(p)} per pull on its ${srv(first.server)} release banner.`), oddsCalc(p, u.name)) : null;

  /* kit */
  const kit = section('kit', 'Kit', 'violet',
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
  const equip = u.equip.length ? section('equip', 'Equipment', 'steel', h('ul.names', u.equip.map(e => h('li', e)))) : null;

  const nav = [...(O.isOffline() ? [['eo-get', 'How to get'], ['eo-odds', 'Odds']] : [['get', 'How to get'], p ? ['odds', 'Odds'] : null]), ['kit', 'Kit'], formSec ? ['form', 'Form'] : null, enh ? ['enhance', 'Enhance'] : null, latent ? ['latent', 'Latent'] : null, stats ? ['stats', 'Stats'] : null, trust ? ['trust', 'Trust'] : null, awaken ? ['awaken', 'Awaken'] : null, ['sources', 'Sources']].filter(Boolean);
  return h('div.page.entity',
    archiveNote(), hero, O.isOffline() ? await O.unitQuick(id) : answers, jumpBar(nav),
    h('div.cols', h('div.col-main', O.isOffline() ? await O.unitSection(id, u.name) : null, O.isOffline() ? null : howTo, O.isOffline() ? null : oddsSec, kit, enh, latent), h('aside.col-side', formSec, stats, trust, awaken, equip)),
    h('div.cols-end', sourcesBlock(u.sources, 'Kit, stats and materials come from the game data; release dates from the wiki\'s Update Schedule; rates from the wiki\'s summon history.')));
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
      .sort((a, b) => b.date.localeCompare(a.date) || a.server.localeCompare(b.server));
    grid.replaceChildren(); drawn = 0; more();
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
  new IntersectionObserver(es => { if (es[0].isIntersecting && drawn < shown.length) more(); }, { rootMargin: '1200px' }).observe(sentinel);
  const fp = filterPanel([
    { key: 'server', label: 'Server', opts: () => [['GL', 'Global'], ['JP', 'Japan']] },
    { key: 'rar', label: 'Features', opts: () => [['NV', 'NV'], ['5★', '5★'], ['4★', '4★'], ['3★', '3★']] },
    { key: 'year', label: 'Year', opts: () => years.map(y => [y, y]) },
    { key: 'art', label: 'Banner art', opts: () => [['yes', 'Original banner'], ['no', 'Unit stage']] },
  ], st, () => { save(); apply(); }, { cap: 12 });
  const input = h('input.search-in.local', { type: 'search', placeholder: 'Find a banner by unit name', 'aria-label': 'Filter banners', enterkeyhint: 'search' });
  input.value = st.q;
  let t;
  input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { st.q = input.value; save(); apply(); }, 120); });
  apply();
  return h('div.page',
    h('h1.page-title', 'Summon banners'),
    why('Every unit release on Global and Japan, from the wiki\'s Update Schedule, newest first. Cards show the original banner where the wiki or the game\'s archived files kept it (324 of 376 Global banners); the rest stage their featured units. The game never archived its banner titles, so each banner is named by its featured units.'),
    h('div.fbar', input), fp.el, count, grid, sentinel);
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
