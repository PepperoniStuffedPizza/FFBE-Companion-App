// main.js: boots the chosen game, builds the shell (header, nav) and routes hash URLs.
import { G, bootGame, h, img, asset, appVersion, versionLabel, fmt } from './core.js';
import * as V from './views.js';
import * as I from './items.js';
import * as EV from './events.js';
import * as U from './units.js';
import * as O from './offline.js';
import * as VC from './visioncards.js';
import * as ES from './espers.js';
import * as BX from './box.js';
import * as EX from './expeditions.js';
import * as TM from './team.js';
import * as SV from './save.js';

const routes = {
  '': V.homeView, home: V.homeView,
  units: U.unitsView, tiers: (id, q) => import('./tiers.js').then(m => m.tiersView(id, q)), // the Tier List, opened from the Units page
  skills: () => import('./skills.js').then(m => m.skillsView()), skill: name => import('./skills.js').then(m => m.skillView(name)), // every skill and who has it
  unit: (id, q) => U.unitView(id, q), // eo-<id>: a unit only Exvius Offline has
  items: I.itemsView, item: id => (String(id).startsWith('eo-') ? O.eoItemView(id.slice(3)) : I.itemView(id)), // eo-: an item only Exvius Offline has
  banners: () => (O.isOffline() ? O.bannersView() : U.bannersView()),
  banner: id => (id.startsWith('eo-') ? O.bannerView(id.slice(3)) : U.bannerView(id)),
  events: () => (O.isOffline() ? O.eventsView() : EV.eventsView()), event: id => (id.startsWith('eo-') ? O.eoEventView(id.slice(3)) : EV.eventView(id)), shops: EV.shopsView, shop: id => (String(id).startsWith('eo-') ? O.eoShopView(id.slice(3)) : EV.shopView(id)), // eo-: an Exvius Offline permanent shop about: V.aboutView,
  visioncards: VC.vcsView, vc: VC.vcView, espers: ES.espersView, esper: ES.esperView, box: BX.boxView, team: TM.teamView, expeditions: EX.expeditionsView, account: SV.campaignView, campaign: SV.campaignView, // Campaign was renamed Account; old links still work
};
// which nav tab lights up for each route
const tabOf = { '': 'home', home: 'home', unit: 'units', units: 'units', tiers: 'units', item: 'items', items: 'items', skill: 'skills', skills: 'skills', event: 'events', events: 'events', shop: 'shops', shops: 'shops', banner: 'banners', banners: 'banners', about: 'about', search: 'home', vc: 'visioncards', visioncards: 'visioncards', esper: 'espers', espers: 'espers', box: 'box', team: 'team', expeditions: 'expeditions', campaign: 'account', account: 'account' };

const NS = 'http://www.w3.org/2000/svg';
function glyph(name) {
  const paths = {
    home: 'M12 2l7 8-7 12-7-12z M12 2v20 M5 10h14',
    about: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M12 10v7 M12 7v.5',
    events: 'M5 21V4 M5 4h12l-2.5 4L17 12H5',
    more: 'M5 12h.5 M12 12h.5 M19 12h.5',
    expeditions: 'M4 20l5-12 4 7 3-4 4 9z M15 5a2 2 0 1 0 0.1 0',
    up: 'M6 15l6-6 6 6',
    account: 'M12 12a4 4 0 1 0 0-8a4 4 0 1 0 0 8z M4 21c1-4 4-6 8-6s7 2 8 6',
  };
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.classList.add('glyph');
  const p = document.createElementNS(NS, 'path'); p.setAttribute('d', paths[name] || paths.about);
  s.append(p); return s;
}

let main, foot, NAV = 0;

/* ---------- the in-app trail (sessionStorage), so going Back (phone or browser) lands where you were scrolled ---------- */
const trail = { get: () => { try { return JSON.parse(sessionStorage.getItem('nav.trail') || '[]'); } catch { return []; } },
  set: t => { try { sessionStorage.setItem('nav.trail', JSON.stringify(t.slice(-60))); } catch { /* private mode */ } } };
const scrolls = {};
let lastHash = null;
// pages that rewrite their own address (Account tabs, Team Builder, a unit's Form switch) keep the trail in step
{
  const replace = history.replaceState.bind(history);
  history.replaceState = (state, title, url) => {
    replace(state, title, url);
    const t = trail.get();
    if (t.length) { t[t.length - 1] = location.hash || '#/'; trail.set(t); }
    lastHash = location.hash || '#/';
  };
}

async function route() {
  const nav = ++NAV;
  const here = location.hash || '#/';
  if (lastHash) scrolls[lastHash] = scrollY;
  const t = trail.get();
  const isBack = t.length > 1 && t[t.length - 2] === here;
  if (isBack) t.pop(); else if (t[t.length - 1] !== here) t.push(here);
  trail.set(t);
  lastHash = here;
  const [path, qs] = location.hash.replace(/^#\/?/, '').split('?');
  // the id is everything after the route name, so ids that contain "/" survive; ?query options go to the view
  const [name = '', ...rest] = path.split('/');
  const id = decodeURIComponent(rest.join('/'));
  const params = new URLSearchParams(qs || '');
  main.setAttribute('aria-busy', 'true');
  let node;
  try {
    if (name === 'search') node = await V.searchView(params.get('q') || '');
    else if (routes[name]) node = await routes[name](id, params);
    else node = V.notFound();
  } catch (e) {
    console.error(e);
    node = h('div.page', h('div.empty', h('h1.page-title', 'This page failed to load'), h('p.dim', String(e.message)),
      h('p', h('a.btn', { href: '#/' }, 'Back to home'))));
  }
  if (nav !== NAV) return; // the reader already moved on; don't draw over the new page
  // keep the header toggle in step with the saved choice
  document.documentElement.dataset.mode = O.isOffline() ? 'offline' : 'official';
  document.querySelectorAll('.mode-btn').forEach((b, i) => b.setAttribute('aria-pressed', String((i === 1) === O.isOffline())));
  const strip = await O.modeStrip();
  if (nav !== NAV) return;
  // (No Back button on the page since 2026-12-08: the phone's and the browser's own Back do the job, and the extra
  // button above every page confused readers. The trail still restores the scroll position when going back.)
  main.replaceChildren(...[strip, node, foot].filter(Boolean));
  main.removeAttribute('aria-busy');
  if (isBack && scrolls[here] != null) { const y = scrolls[here]; window.scrollTo(0, y); requestAnimationFrame(() => window.scrollTo(0, y)); setTimeout(() => window.scrollTo(0, y), 250); }
  else window.scrollTo(0, 0);
  drawAccountButton();
  const tab = tabOf[name] || 'home';
  document.querySelectorAll('.nav a, .more-sheet a').forEach(a => (a.dataset.route === tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  const inMore = !!document.querySelector('.more-sheet a[aria-current]');
  document.querySelector('.nav-more')?.classList.toggle('cur', inMore);
  const h1 = node.querySelector('h1');
  document.title = `${h1 && name ? h1.textContent + ' · ' : ''}${G.cfg.short} Companion`;
}

/* ---------- the Account button (top right, Offline side): the profile icon you chose, and a menu of its sections ---------- */
let acctBtn, acctMenu;
function accountButton() {
  acctMenu = h('div.acct-menu', { role: 'menu', hidden: true },
    SV.TABS.map(([id, label]) => h('a', { role: 'menuitem', href: '#/account' + (id === 'party' ? '' : '?tab=' + id), onclick() { acctMenu.hidden = true; acctBtn.setAttribute('aria-expanded', 'false'); } }, label)));
  acctBtn = h('button.acct-btn', { type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': 'Account', title: 'Account', onclick(e) {
    e.stopPropagation();
    const open = acctMenu.hidden; acctMenu.hidden = !open; acctBtn.setAttribute('aria-expanded', String(open));
  } }, h('span.acct-ic'), h('span.acct-caret', { 'aria-hidden': 'true' }, '▾'));
  addEventListener('click', e => { if (!acctMenu.hidden && !e.target.closest('.acct-wrap')) { acctMenu.hidden = true; acctBtn.setAttribute('aria-expanded', 'false'); } });
  addEventListener('keydown', e => { if (e.key === 'Escape' && !acctMenu.hidden) { acctMenu.hidden = true; acctBtn.setAttribute('aria-expanded', 'false'); acctBtn.focus(); } });
  addEventListener('account-icon', drawAccountButton);
  return h('div.acct-wrap', { 'data-only': 'offline' }, acctBtn, acctMenu);
}
async function drawAccountButton() {
  if (!acctBtn || !O.isOffline()) return; // hidden on the Official side: don't load the unit list just for it
  const ui = await U.unitIndex();
  const icons = G.cfg.save?.icons || [];
  const want = (() => { try { return JSON.parse(localStorage.getItem(G.id + ':offline.account.icon')); } catch { return null; } })();
  // any unit can be the profile icon (the Account page's picker); the first built-in one until something is picked
  const id = want && ui.byId.get(want)?.icon ? want : (icons[0] || [])[0];
  const u = id && ui.byId.get(id);
  const slot = acctBtn.querySelector('.acct-ic');
  if (u?.icon && slot.dataset.id !== id) { slot.replaceChildren(img(u.icon, '', { w: 56, h: 38 })); slot.dataset.id = id; }
  acctBtn.setAttribute('aria-current', location.hash.startsWith('#/account') || location.hash.startsWith('#/campaign') ? 'page' : 'false');
}

function shell() {
  const c = G.cfg;
  const header = h('header.top',
    h('a.brand', { href: '#/', 'aria-label': `${c.short} Companion home` },
      c.logo ? img(c.logo.mark, c.name, { w: c.logo.markSize[0], h: c.logo.markSize[1], eager: true, cls: 'brand-logo' }) : img(c.logoIcon, '', { w: 56, h: 38, eager: true }),
      h('span.brand-t', c.logo ? null : h('span.brand-1', c.short), h('span.brand-2', 'Companion'))),
    V.searchBox('header'),
    O.modeToggle(),
    accountButton(),
    // the badge follows the side: Archive for the official game, Active (or Ended) for the Offline fan project
    c.status?.state === 'archived' ? h('a.badge-archive', { href: '#/about', title: c.status.headline, 'data-only': 'official' }, 'Archive') : null,
    c.offline?.status ? h('a.badge-archive.badge-live', { href: '#/about', title: c.offline.status.headline, 'data-only': 'offline', 'data-state': c.offline.status.state }, c.offline.status.state === 'active' ? 'Active' : 'Ended') : null);

  // phones show the tabs marked "phone" in game.json plus a More tab that opens the rest; wide screens show every tab
  const tab = n => h('a', { href: `#/${n.route === 'home' ? '' : n.route}`, 'data-route': n.route, 'data-only': n.only || null, class: n.phone ? 'ph' : 'xtra' },
    n.icon ? img(n.icon, '', { w: 28, h: 28 }) : glyph(n.route), h('span', n.short || n.label));
  const moreBtn = h('button.nav-more', { type: 'button', 'aria-expanded': 'false', 'aria-controls': 'more-sheet', onclick() { const o = sheet.hidden; sheet.hidden = !o; moreBtn.setAttribute('aria-expanded', String(o)); } }, glyph('more'), h('span', 'More'));
  const sheet = h('div.more-sheet#more-sheet', { hidden: true, onclick(e) { if (e.target.closest('a') || e.target === sheet) { sheet.hidden = true; moreBtn.setAttribute('aria-expanded', 'false'); } } },
    h('div.ms-in', c.nav.filter(n => !n.phone).map(n => h('a', { href: `#/${n.route}`, 'data-route': n.route, 'data-only': n.only || null }, n.icon ? img(n.icon, '', { w: 32, h: 32 }) : glyph(n.route), h('span', n.label)))));
  // the tabs sit in an inner box (.nav-in) that carries the layout, so a theme can frame them all as one panel
  const nav = h('nav.nav', { 'aria-label': 'Main' }, h('div.nav-in', c.nav.map(tab), moreBtn));

  main = h('main#main', { tabindex: '-1' });
  // which version this is, on every page (reported 2026-12-08: readers couldn't tell the website from an older
  // installed app). The version comes from site/version.json, the same file the releases bump.
  foot = h('footer.site-foot');
  appVersion().then(v => foot.replaceChildren(...[
    h('span', h('b', `${c.short} Companion ${versionLabel(v)}`), window.AndroidBridge ? ' · Android app' : ' · website'),
    c.dataAsOf ? h('span', ` · data as of ${fmt.date(c.dataAsOf)}`) : null,
    h('span', ' · ', h('a', { href: '#/about' }, 'About')),
  ].filter(Boolean)));
  const top = h('button.totop', { type: 'button', 'aria-label': 'Back to top', onclick: () => window.scrollTo({ top: 0, behavior: 'smooth' }) }, glyph('up'));

  document.body.replaceChildren(
    h('a.skip', { href: '#main', onclick(e) { e.preventDefault(); main.focus(); } }, 'Skip to content'),
    header, nav, sheet, main, top);

  // sticky layers sit under the header: publish its real height as a CSS variable
  new ResizeObserver(([e]) => document.documentElement.style.setProperty('--hdr-h', `${Math.round(e.target.getBoundingClientRect().height)}px`)).observe(header);

  // back-to-top shows after 1500px and tucks away when scrolling stops
  let idle;
  addEventListener('scroll', () => {
    top.classList.toggle('on', scrollY > 1500);
    clearTimeout(idle); idle = setTimeout(() => top.classList.remove('on'), 2500);
  }, { passive: true });

  // Escape closes the phone More sheet
  addEventListener('keydown', e => { if (e.key === 'Escape' && !sheet.hidden) { sheet.hidden = true; moreBtn.setAttribute('aria-expanded', 'false'); moreBtn.focus(); } });
}

async function start() {
  await bootGame();
  SV.migrateSplit(); // saves imported before the Official / Offline split move to the Offline side
  // theme tokens + fonts are per game
  const link = h('link', { rel: 'stylesheet', href: asset(G.cfg.theme) });
  const ready = new Promise(r => { link.onload = link.onerror = r; });
  document.head.append(link);
  await Promise.race([ready, new Promise(r => setTimeout(r, 1500))]);
  document.documentElement.dataset.game = G.id;
  try { localStorage.removeItem(`${G.id}:bg`); } catch { /* the background preview's choice (2026-12-08), no longer used */ }
  shell();
  addEventListener('hashchange', route);
  route();
  // once after an update, a pop-up with this version's changes; then (Android app) "Update available" if one is waiting
  SV.whatsNew().catch(() => {}).finally(() => SV.updatePrompt());
  // after an update, an imported save is read again by the new version (checked once; also on switching to Offline)
  SV.refreshSave();
  addEventListener('hashchange', () => SV.refreshSave());
  // installable app + offline reading (sw.js); not on file:// or where the browser has no service workers
  // (the Android app has every file inside it already, so it skips this)
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol) && !window.AndroidBridge) navigator.serviceWorker.register('sw.js').catch(() => {});
}

start().catch(e => {
  document.body.textContent = `Could not start: ${e.message}. Serve this folder over http (see README), not file://.`;
});
