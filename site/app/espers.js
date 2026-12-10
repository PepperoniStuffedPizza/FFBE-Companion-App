// espers.js: every esper with its art per rank, stats, evocation, full skill board and where to fight it.
// Data: data/espers.json + data/espers/<id>.json (built by tools/ffbe-extras.mjs).
import { G, load, rows, h, img, rich, fmt, store, STATS } from './core.js';
import { section, why, pill, quick, jumpBar, sourcesBlock, archiveNote, notFound, remember, getCard, plateArt, getGroup } from './views.js';

const cfg = () => G.cfg;
const KIND = { stat: ['Stat', 'cyan'], ability: ['Ability', 'gold'], magic: ['Magic', 'violet'], passive: ['Passive', 'green'], resist: ['Resist', 'red'], other: ['Other', 'steel'], root: ['Start', 'steel'] };
const stars = n => '★'.repeat(n);
const magicitePill = m => { const c = Object.keys(m || {})[0]; return c ? pill(`${c} magicite ×${m[c]}`, ({ Blue: 'blue', Red: 'red', Green: 'green', Yellow: 'gold', Orange: 'gold', Purple: 'violet', White: 'steel', Black: 'steel' })[c] || 'steel') : null; };

/* =========================================================
   Browser
   ========================================================= */
export async function espersView() {
  const list = rows(await load('data/espers.json'));
  return h('div.page',
    h('h1.page-title', 'Espers'),
    why('Every esper, in the order the game added them. Open one for its stats at each rank, its evocation, the whole skill board and where to fight it.'),
    h('div.esgrid', list.map(e => h('a.estile', { href: `#/esper/${e.id}` },
      h('span.es-art', e.art ? img(e.art, '', { w: 260, h: 260, cls: 'es-big' }) : e.thumb ? img(e.thumb, '', { w: 120, h: 120 }) : h('span.ph-ic', { 'data-tone': 'violet', style: { width: '72px', height: '72px' }, 'aria-hidden': 'true' })),
      h('span.es-b',
        h('span.es-n', e.thumb ? img(e.thumb, '', { w: 32, h: 32, cls: 'es-th' }) : null, h('span', e.name), e.server === 'JP' ? h('b.jp', ' JP') : null),
        h('span.ecard-m', [stars(e.ranks), e.role, e.location].filter(Boolean).join(' · ')),
        h('span.ecard-p', e.learns ? pill(`${e.learns} skills on the board`, 'gold') : null, e.magicite ? pill(`${e.magicite} magicite`, 'steel') : null))))),
    h('p.fine', 'Stats, boards and evocations from the aEnigmatic datamines; art, locations and roles from the FFBE Wiki.'));
}

/* =========================================================
   Esper page
   ========================================================= */
export async function esperView(id) {
  const d = await load(`data/espers/${id}.json`);
  if (!d) return notFound('esper');
  remember(`esper:${id}`);
  let rank = Math.min(store.get('esper.rank', d.ranks.length), d.ranks.length) || d.ranks.length;
  const R = () => d.ranks[rank - 1];

  /* hero with a rank switch: art, stats and evocation follow it */
  const art = h('div.es-stage');
  const rankChips = h('div.chips.static', { role: 'group', 'aria-label': 'Rank' });
  const statList = h('ul.meters'), evo = h('div'), resist = h('div.res');
  const maxOf = Object.fromEntries(STATS.map(k => [k, Math.max(...d.ranks.map(r => r.stats[k][1]))]));
  const drawRank = () => {
    const r = R();
    art.replaceChildren(h('div.hero-glow', { 'aria-hidden': 'true' }), r.art ? img(r.art, `${d.name} at ${stars(rank)}`, { w: 360, h: 360, cls: 'es-hero', eager: true }) : d.thumb ? img(d.thumb, '', { w: 164, h: 164 }) : null);
    rankChips.replaceChildren(...d.ranks.map(x => h('button.chip', { type: 'button', 'aria-pressed': String(x.rank === rank), onclick() { rank = x.rank; store.set('esper.rank', rank); drawRank(); } }, stars(x.rank))));
    statList.replaceChildren(...STATS.map(k => h('li.mrow', { title: `${k}: ${fmt.num(r.stats[k][0])} at level 1, ${fmt.num(r.stats[k][1])} at max` },
      h('span.m-k', k), h('span.m-bar', h('span.m-fill', { style: { width: `${(r.stats[k][1] / maxOf[k]) * 100}%` } })), h('span.m-v', fmt.num(r.stats[k][1]), h('small', ` from ${fmt.num(r.stats[k][0])}`)))));
    evo.replaceChildren(r.evocation ? h('div.lb', h('span.gem', { 'aria-hidden': 'true' }), h('div',
      h('p.ab-h', h('span.ab-n', r.evocation.name || 'Evocation'), pill(stars(rank), 'gold'), r.evocation.hits ? h('span.dim', ` ${r.evocation.hits} hit${r.evocation.hits > 1 ? 's' : ''}`) : null),
      r.evocation.desc ? h('p.dim', r.evocation.desc) : null,
      h('ul.effects', r.evocation.effects.map(e => h('li', rich(e)))))) : h('p.dim', 'No evocation recorded for this rank.'));
    const els = [...cfg().elements, ...cfg().ailments];
    resist.replaceChildren(...els.map(e => {
      const v = r.resist.element[e.id] ?? r.resist.status[e.id] ?? 0;
      return h('div.res-c', { class: v ? (v < 0 ? 'neg' : '') : 'zero', title: `${e.label} ${v > 0 ? '+' : ''}${v}%` }, img(e.icon, e.label, { w: 24, h: 24 }), h('span', v ? `${v > 0 ? '+' : ''}${v}` : '–'));
    }));
  };
  drawRank();

  const top = d.ranks[d.ranks.length - 1];
  const hero = h('header.hero.es-hero-w', { style: { '--el': 'var(--el-light)' } },
    art,
    h('div.hero-info',
      h('p.eyebrow', ['Esper', d.role].filter(Boolean).join(' · ')),
      h('h1.name', d.name),
      d.nameJp ? h('p.dim', { lang: 'ja' }, d.nameJp) : null,
      rankChips,
      h('div.chips.static', magicitePill(d.magicite), d.primary ? pill(`Main stats ${d.primary}`, 'steel') : null, d.server === 'JP' ? pill('Japan only', 'red') : null),
      d.lore ? h('p.summary', d.lore) : null));

  const learn = d.board.filter(n => ['ability', 'magic', 'passive'].includes(n.kind));
  const answers = h('div.answers', { role: 'list' },
    quick('Where to fight it', d.location || 'Not recorded', d.how[0] || null),
    quick('Ranks', h('b.big', stars(d.ranks.length)), `${top.levels} levels at the top rank`),
    quick('SP from levels', h('b.big', fmt.num(d.ranks.reduce((n, r) => n + r.sp, 0))), `board costs ${fmt.num(d.boardSp)} SP in all`),
    quick('Skills on the board', h('b.big', String(learn.length)), `${learn.filter(n => n.kind === 'magic').length} spells`));

  const statsSec = section('stats', 'Stats', 'steel',
    why('Bars compare this rank\'s max-level stats with the best rank. A unit gets a share of its esper\'s stats, plus every board node it unlocks.'),
    statList,
    h('details.tbl-wrap', h('summary', 'Every rank as a table'), h('table.tbl', h('caption.sr', 'Stats by rank'),
      h('thead', h('tr', h('th', { scope: 'col' }, 'Stat'), d.ranks.map(r => h('th', { scope: 'col' }, `${stars(r.rank)} max`)))),
      h('tbody', STATS.map(k => h('tr', h('th', { scope: 'row' }, k), d.ranks.map(r => h('td', { class: r.stats[k][1] === maxOf[k] ? 'best' : '' }, fmt.num(r.stats[k][1])))))))));
  const evoSec = section('evocation', 'Evocation', 'gold', why('The attack when the esper is summoned in battle, at the rank picked above.'), evo);
  const resSec = section('resist', 'Resistances', 'steel', why('The esper\'s own resistances at this rank.'), resist);

  /* the skill board: hex grid from the game data, coloured by what each node gives */
  const boardSec = section('board', 'Skill board', 'violet',
    why('Every node of the board as the game lays it out, starting from the centre. Hover or tap a node for what it gives and its SP cost; the list below has the skills with their effects.'),
    boardSvg(d.board),
    h('div.legend', Object.entries(KIND).filter(([k]) => k !== 'root' && d.board.some(n => n.kind === k)).map(([k, [label, tone]]) => h('span.lg', h('i', { 'data-tone': tone }), `${label} ${d.board.filter(n => n.kind === k).length}`))),
    h('div.estot', h('span.fg-l', 'Board totals'), Object.entries(d.totals.stats).map(([k, v]) => pill(`${k} +${fmt.num(v)}`, 'cyan')), Object.entries(d.totals.resist).map(([k, v]) => pill(`${k} +${v}%`, 'red'))),
    h('h3.sub', `Skills on the board (${learn.length})`),
    h('ul.abs', learn.sort((a, b) => a.cost - b.cost).map(n => h('li.ab.noicon', h('div.ab-body',
      h('p.ab-h', h('span.ab-n', n.label), pill(KIND[n.kind][0], KIND[n.kind][1]), h('span.dim', ` ${n.cost} SP`), n.skill?.mp ? h('span.dim', ` · ${n.skill.mp} MP`) : null),
      n.skill?.effects?.length ? h('ul.effects', n.skill.effects.map(e => h('li', rich(e)))) : null)))));

  // How to get, as on the other pages: where you fight it (a card with its picture), then the wiki's notes
  const howSec = section('get', 'How to get', 'nv',
    why('Espers join by beating them in their own dungeon; their trials there raise their rank.'),
    d.location ? getGroup(null, [getCard({ tag: 'Dungeon', tone: 'nv', title: d.location, art: plateArt(d.thumb ? img(d.thumb, '', { w: 64, h: 64, cls: 'ic' }) : null, d.location),
      meta: `Beat ${d.name} here to get it`, badges: [d.server ? pill(d.server === 'JP' ? 'Japan' : 'Global', d.server === 'JP' ? 'red' : 'blue') : null] })]) : null,
    d.how.length ? h('div.htg-grp', h('h3.sub.htg-h', 'Wiki notes'), h('ul.wl', d.how.map(l => h('li', l)))) : h('p.dim', 'The wiki has no "How to obtain" notes for this esper.'));

  const nav = [['get', 'How to get'], ['board', 'Board'], ['evocation', 'Evocation'], ['stats', 'Stats'], ['resist', 'Resist'], ['sources', 'Sources']];
  return h('div.page.entity',
    archiveNote(), hero, answers, jumpBar(nav),
    h('div.cols', h('div.col-main', howSec, boardSec), h('aside.col-side', statsSec, evoSec, resSec)),
    h('div.cols-end', sourcesBlock(d.sources, 'Stats, ranks, evocations and the board come from the game data; art, location and notes from the wiki.')));
}

function boardSvg(nodes) {
  const NS = 'http://www.w3.org/2000/svg';
  const S = 16; // hex radius in svg units
  // the game's board coords are axial with the second axis flipped: q = x, r = -y
  const pos = n => { const q = n.x, r = -n.y; return [S * Math.sqrt(3) * (q + r / 2), S * 1.5 * r]; };
  const P = new Map(nodes.map(n => [n.id, pos(n)]));
  const xs = [...P.values()].map(p => p[0]), ys = [...P.values()].map(p => p[1]);
  const pad = S * 1.4;
  const vb = [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) - Math.min(...xs) + pad * 2, Math.max(...ys) - Math.min(...ys) + pad * 2];
  const el = (tag, attrs, ...kids) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); e.append(...kids); return e; };
  const svg = el('svg', { viewBox: vb.join(' '), class: 'board', role: 'img', 'aria-label': `Skill board with ${nodes.length} nodes` });
  for (const n of nodes) if (n.parent && P.has(n.parent)) { const [x1, y1] = P.get(n.parent), [x2, y2] = P.get(n.id); svg.append(el('line', { x1, y1, x2, y2, class: 'bl' })); }
  const hex = (cx, cy, r) => Array.from({ length: 6 }, (_, i) => { const a = Math.PI / 180 * (60 * i - 30); return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`; }).join(' ');
  for (const n of nodes) {
    const [x, y] = P.get(n.id);
    const tone = KIND[n.kind]?.[1] || 'steel';
    const t = document.createElementNS(NS, 'title');
    t.textContent = n.kind === 'root' ? 'Start' : `${n.label} · ${n.cost} SP`;
    const g = el('g', { class: `bn k-${n.kind}`, 'data-tone': tone, tabindex: '0' }, t,
      el('polygon', { points: hex(x, y, n.kind === 'root' ? S * .95 : S * .82) }));
    if (n.kind === 'stat') g.append(el('text', { x, y: y + 3.5, 'text-anchor': 'middle' }, n.label.split(' ')[0]));
    else if (n.kind !== 'root') g.append(el('circle', { cx: x, cy: y, r: S * .26 }));
    svg.append(g);
  }
  return h('div.board-wrap', svg);
}
