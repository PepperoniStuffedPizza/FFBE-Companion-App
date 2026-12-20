# FFBE Companion

A fan-made companion for **Final Fantasy Brave Exvius**, as a website, an installable app (Android,
desktop) or a Docker image.

Link: https://bigboss00snake.github.io/FFBE-Companion-App/

Please note that this project is vibed coded. If that is an issue for you, then you are more than welcome to not engage. All updates by me would be vibe coded or otherwise. **NOTE/MOTO**: Ai is but a tool. How you use it and how it's implemented is what makes the difference.

> **Fan project.** This project does not own the rights to any characters, names, logos or artwork.
> FINAL FANTASY BRAVE EXVIUS and all related content are © SQUARE ENIX CO., LTD. All rights reserved to
> SQUARE ENIX. Not affiliated with Square Enix or gumi. See [NOTICE.md](NOTICE.md).
>
> **Based on BF Companion.** A fan adaptation of [BF Companion](https://github.com/Nervequakes/BF-Companion)
> for FFBE. All credit for its layout, design and intuitive approach goes to the BF Companion project and team.
>
> **Exvius Offline.** Exvius Offline data and files are used from the FFBE Offline repo
> ([Exvius Offline by Elvlin](https://github.com/Elvlin/exvius-offline)).

It answers two questions for each entry:

- **Units:** where to pull them, which banner, the rate per pull, and the odds over N pulls.
- **Items:** every recorded way to get them, how many each source gave, and what they're for.

And it keeps track of your own account:

- **Two sides:** a header toggle switches between the **Official** archive of the original game and
  **Exvius Offline**, the fan project that keeps FFBE playable. Each side keeps its own My Box and teams.
- **Campaign** (`#/campaign`, Exvius Offline side): import a save from [Exvius Offline](https://github.com/Elvlin/exvius-offline) to see
  your story progress (every world, area, dungeon and mission, with challenges won), the events you played and
  your lifetime records. The same import fills **My Box** with your units and vision cards and the **Team Builder**
  with your parties.
- **My Box** and the **Team Builder** also work by hand, with no save at all.

Dataset: **11,684 items, equipment and materia** (Global + Japan-only) with exchange shops, quest rewards, crafting and published rates. Plus 1,895 units (summonable, story and event units), 780 summon banners, 360 vision cards, 21 espers and 102 expeditions (see below).

> FFBE's servers are closed (Global on 30 Oct 2024, Japan on 31 Oct 2025), so the site works
> as an archive. The engine itself doesn't care: set `status.state` to anything other than
> `"archived"` in a live game's `game.json` and the archive notices disappear.

## Use it

The whole app is static files in `site/`. Any web server works; there is no backend, no account and no tracking.

### As a website (GitHub Pages)
1. Push this repository to GitHub.
2. In the repository's **Settings > Pages**, set **Source** to **GitHub Actions**.
3. Every push to `main` that changes `site/` publishes it (`.github/workflows/pages.yml`) at
   `https://<user>.github.io/<repo>/`. The app uses relative paths, so the sub-folder address works.

### On Android (or as a desktop app)
Open the GitHub Pages address (or any HTTPS copy) in Chrome and choose **Install app** (or
**Add to Home screen**). It then opens full screen with its own icon. Pages you have opened keep working
without a connection (`site/sw.js`): code and data are fetched fresh when online, art is kept once loaded.
Installing needs HTTPS (or `localhost`), so a plain `http://<pc-ip>:8820` address on your network will open
but can't install.

### With Docker
```
docker compose up -d
```
Open http://127.0.0.1:8820. The `site/` folder is bind-mounted read-only, so editing data or
code needs only a browser refresh. Stop it with `docker compose down`. To reach it from another device on
your network, change the port line in `docker-compose.yml` to `"8820:80"`.

Or build a self-contained image (no bind mount):
```
docker build -t ffbe-companion .
docker run -d --name ffbe-companion -p 8820:80 --restart unless-stopped ffbe-companion
```
Pushing a version tag (`git tag v1.0.0 && git push --tags`) also builds the image for amd64 and arm64 and
publishes it to `ghcr.io/<owner>/<repo>` (`.github/workflows/docker.yml`).

### Download a release
The [Releases page](../../releases) has, for every version:
- **Android app** (`ffbe-companion-v<version>.apk`): the whole site inside, works with no connection. Open it on the
  phone and allow installing from your browser or Files app. New versions install over the old one and keep your box.
  When opened (at most once an hour), and from *Account → Save & updates → Check for updates*, the app asks GitHub for a
  newer release and offers **Install** / Later / Skip: it downloads the APK, checks its SHA-256 against the release's
  `SHA256SUMS.txt`, and opens Android's installer (allow "Install unknown apps" for FFBE Companion once).
- **Web build** (`ffbe-companion-web-…zip`): the `site/` folder for any static host.
- **Docker image**: `docker run -d -p 8820:80 ghcr.io/<owner>/<repo>:<version>`, or download
  `ffbe-companion-docker-…tar.gz` and `docker load -i` it. Tags: `<version>`, `latest`.

### Anything else
`python -m http.server -d site 8820` (or any static server) works too. It must be served over http(s):
opening `index.html` from disk (file://) blocks the data fetches.

## Layout

```
site/
  index.html              shell page (loads app/main.js)
  manifest.webmanifest    install as an app (name, colours, icons/)
  sw.js                   service worker: offline reading, network-first code and data
  app/                    THE ENGINE: game-agnostic, reused for every game
    core.js               data loader, storage, DOM builder, odds maths, typo-tolerant search
    views.js              pages: home, units, unit, items, item, banners, banner, event, search, about
    main.js               boot, header/nav shell, hash router
    save.js               save import (zip/folder/json) and the Campaign page
    app.css               components; reads only theme tokens
  games/
    index.json            list of games + the default
    ffbe/                 ONE GAME = ONE FOLDER
      game.json           name, server status, currency, rarities, elements, acquisition methods,
                          summon rate model, multi-pull price, nav, sources
      theme.css           colour, font and shape tokens (+ @font-face)
      save.js             reads this game's save export for app/save.js
      assets/img|fonts    the game's own icons and sprites, fonts
      data/
        units.json        index: positional arrays (small, always loaded)
        units/<id>.json   one detail file per unit (loaded on open)
        items.json        index
        items/<id>.json   one detail file per item
        banners.json      banners: featured units, dates, evidence
        events.json       events and shops referenced by how-to-get rows
research/                 raw notes and asset URLs behind the data
tools/                    the data builds (Node in Docker); tools/cache/ is not committed
```

## Adding another game (the template part)

1. Copy `site/games/ffbe` to `site/games/<newid>`.
2. Edit `game.json`: name, `status`, `currency`, `rarities` (with crystal or rarity labels),
   `elements`, `methods` (acquisition tags and their tone), and `summon.rateModel`
   (per-featured and total rate for each rarity) plus `summon.multi` (pulls and price).
3. Rewrite `theme.css` tokens from that game's own art (palette ramps, two fonts, element colours).
4. Fill `data/`, keeping the same shapes (see the FFBE files as the reference).
5. Add `{ "id": "<newid>", "name": "..." }` to `games/index.json`, then open `/?game=<newid>`,
   or make it the `default`.

No engine change is needed for a game whose banners work as "each featured unit gets X%".
A game with pity or sparks would need one more field in `rateModel` and a branch in `odds`
(`app/core.js`).

## Item database (all items, equipment, materia)

**Granted skills (since 2026-12-01):**
- An equipment or materia record only says "Grant 'X' passive". Each item file now has `grants: [{ name, type, mp, effects }]` from the skill tables, and the item page shows them under the effect lines. That covers 6,460 skills on 5,080 items.
- Cooldown abilities ("Unlock X on turn 1 [5 turns CD]") also get X's own effects (59 of them).
- Effect codes the datamine never worded would fall back to the wiki's wording from the cached unit pages. None needed it.
- The datamine's "Unknown skill (0)" empty-slot placeholder is dropped.
- The items build imports `wikiUnitPage` from `ffbe-units.mjs`. Run `ffbe-units.mjs pages` once first, and rebuild units → offline → extras → team after an items rebuild.

`tools/ffbe-items.mjs` builds it. It runs in Docker and caches everything it downloads under `tools/cache/`:

```
docker run --rm -v "%CD%:/work" -w /work node:22-alpine node tools/ffbe-items.mjs fetch   # datamines (Global + Japan)
docker run --rm -v "%CD%:/work" -w /work node:22-alpine node tools/ffbe-items.mjs wiki    # wiki "How to obtain" + event pages
docker run --rm -v "%CD%:/work" -w /work node:22-alpine node tools/ffbe-items.mjs events  # Japan event pages + Update Schedule
docker run --rm -v "%CD%:/work" -w /work node:22-alpine node tools/ffbe-items.mjs banners # event banner art into assets/banners/
docker run --rm -v "%CD%:/work" -w /work node:22-alpine node tools/ffbe-items.mjs icons   # icons into assets/icons/
docker run --rm -v "%CD%:/work" -w /work node:22-alpine node --max-old-space-size=4096 tools/ffbe-items.mjs build
```

What each page shows, and where it comes from:

| Section | Source | Exact? |
|---|---|---|
| Exchange (shop, price, amount) | datamine `currency_exchange.json` | yes |
| What it buys (for coins, medals, tickets) | the same, reversed | yes |
| Quest rewards (clear + mission rewards) | datamine `missions.json` + `dungeons.json` + `worlds.json` | yes |
| Crafting (recipe, materials, time) | datamine `recipes.json` | yes |
| Trust rewards, awakening uses | datamine `units.json` | yes |
| Published drop rates | % tables on wiki event pages | yes, where the game listed them |
| Other sources (chests, monster drops, exploration, towns) | wiki "How to obtain" / `{{#invoke:Data}}` | places only: FFBE never published these rates |

## Units and summon banners

`tools/ffbe-units.mjs` builds them, after the item steps have run:
```
docker run --rm -v "%CD%:/work" -w /work node:22-alpine node tools/ffbe-units.mjs wiki    # Unit List, Summon page, Japan unit pages
docker run --rm -v "%CD%:/work" -w /work node:22-alpine node tools/ffbe-units.mjs art     # unit icons, sprites, archived banner art
docker run --rm -v "%CD%:/work" -w /work node:22-alpine node --max-old-space-size=4096 tools/ffbe-units.mjs build
```
- **Units** (`#/units`, `#/unit/<id>`): 1,895 units: every summonable unit plus the 253 story, event and reward units
  that have a unit-compendium number (Rain, Lasswell, Argath, Kimahri…), marked "Story / event".
  - Each page has its release banners with the rate in force that day and the odds calculator, any shop that sold the unit (summon coins, select tickets), stats per rarity, leader skill, LB and abilities (game data), Trust rewards and awakening materials (linked to item pages), and equipment types.
- **Summon banners** (`#/banners`, `#/banner/<key>`): 780 unit releases from the wiki's Update Schedule (394 Global, 386 Japan), 736 of them with summonable featured units.
  - The game never archived banner titles, so each banner is named by its featured units and marked Inferred.
  - End dates and art exist only for the dozen banners on the wiki's Summon page.
- **Rates by era** (`game.json` `summon.eras`): rainbow 1% before 24 Nov 2017, then 3% (1% per featured), then 5% (1.5% each) from 7 Nov 2019. NV came in at 1.25% on 20 Aug 2020, rose to 2% on 3 Dec 2020, and reached 3% (1% each) on 18 Mar 2021.
  - Per-unit shares that were never published show as "not published".
  - Japan banners use the Global model as a guide, and say so.
- Hand-written pages win: `data/curated-units/<id>.json` (Eithne) and `data/banners.json`.

### Gaps the units build fills (since 2026-12-01)
Run `node tools/ffbe-units.mjs pages` once before `build`. It caches the Global wiki unit pages (948 pages, 50 per request) in `tools/cache/wiki/unit-pages.json`; the `/JP` pages are already cached by `wiki`.
- **Which datamine:** the Global datamine stopped in Sept 2024, and its records of the last releases are stubs with no stats. The build now uses whichever record has stats, Global first. This filled stats, potentials, LB, gear and trust for 151 units.
- **Normal-attack hits:** `attack_count` is a number in the datamine. The old code read it as a list, so every unit got null. Fixed, and the stats panel now shows "Normal attack: N hits (frames …)".
- **Brave Shift forms** are never on a banner. They take their normal form's release dates (`shiftOf`). The normal form is found from the wiki page's Normal / Brave Shift tabs, or else a same-named unit with the same first 7 id digits. The unit page says "Brave Shift form of X".
- **Leader skills and some passives** (e.g. "Dual Blade Mastery -Fury-") use effect codes the datamine never translated. Their wording now comes from the unit's wiki page (618 leader skills, 92 skill texts), marked "Wiki text" or with a note.
- **Still empty, with no source anywhere:**
  - Release dates for 176 units: 90 Japan entries with no data, 55 early 3★–5★ units the Update Schedule never dated, and 31 forms with no dated sibling.
  - 9 Japan-only leader skills and 4 skills.
  - LB for 12 Japan entries.
  - Japan-only skills keep their Japanese names: they never had English ones, even on the wiki. Their effect text is English.
- Build order after a units rebuild: `ffbe-offline.mjs build` → `ffbe-extras.mjs build` → `ffbe-team.mjs build` (the team step rewrites the role tags) → `node tools/ffbe-kit.mjs` (unit kit tags).
- Before a release, run the read-only audit: `node tools/ffbe-audit.mjs`. It checks that every picture path in the data exists and every linked record exists, and counts what each units, items, banners, events, cards and espers lack (full lists in tools/cache/audit.json).

## Official / Exvius Offline toggle

The switch in the header changes the whole site between the **official** archive (Global/Japan as they ran) and
**Exvius Offline**, the fan project by Elvlin (https://github.com/Elvlin/exvius-offline) that runs FFBE offline on Android.

```
docker run --rm -v "%CD%:/work" -w /work node:22-alpine node tools/ffbe-offline.mjs fetch   # pinned commit, 840 pool files, banner art
docker run --rm -v "%CD%:/work" -w /work node:22-alpine node tools/ffbe-offline.mjs build
# offline-only event banners (Vortex art for events the wiki lacks): list the data packs once, then fetch just those PNGs
docker run --rm -v "%CD%/tools:/t" python:3.12-alpine python -I /t/remote-zip.py list /t/cache/offline/34d997151f8c/data__latest.json /t/cache/offline/packs-index.json
docker run --rm -v "%CD%/tools:/t" python:3.12-alpine python -I /t/remote-zip.py getmany /t/cache/offline/packs-index.json /t/cache/offline/event-banners.txt /t/cache/offline/event-banners
# (event-banners.txt: native/en/sd/area/event_<area>.png for each key-less event; convert to WebP in site/games/ffbe/assets/offline/events/, then build again)
# offline summon banner pictures, the same way (the list is each banner's art.banner file that the repo does not ship); WebP in site/games/ffbe/assets/offline/summons/
docker run --rm -v "%CD%/tools:/t" python:3.12-alpine python -I /t/remote-zip.py getmany /t/cache/offline/packs-index.json /t/cache/offline/summon-banners.txt /t/cache/offline/summon-banners
```
- **Pinned version:** the offline data and pictures in the site (`data/offline/` except `eo-items.json`, `assets/offline/`) are upstream v1.1.0's build of Exvius Offline v0.2.6 (commit 304957d, data revision 49, 10 Dec 2026), taken as files in v1.0.29. `tools/ffbe-offline.mjs` here still pins commit 34d9971 (v0.1.93, data revision 39): running it would roll the offline data back, so leave it until its v1.1.0 version is brought over.
- **Units from upstream v1.1.0** (v1.0.29): `data/units.json` and `data/units/` are upstream's build (`tools/ffbe-units.mjs` there): every unit's game from `game_id` and the game's own categories (`cats`, kit tags `cat|…`, 81 of them), `gameWords` (other names for a game, for search), Brave Shift pairs from the game's `base_id` (29 more), and `copies`: 105 story copies (ids 70000xxxx / 800xxxxxx) left out of `listed`, search, My Box and the Team Builder pool. `node tools/ffbe-team.mjs units` then adds this fork's roles and tags on top, as before. `data/save-map.json` is upstream's.
- **Exvius Offline pages from upstream v1.1.0** (v1.0.30): event details (`data/offline/events/`, 1,036: battles, raid rules, score rewards, end dates; shown above the original game's battles on the Offline side), permanent shops (`data/offline/shops/`, 86; `#/shop/eo-<slug>`), items only Exvius Offline has (`data/offline/items/`, 314, plus `eo-items.json` and `item-uses.json`; `#/item/eo-<key>`, and "Where to use it" on item pages), and its own units (`data/offline/units/`, Christmas Thief Xon; `#/unit/eo-820990407`). App code: offline.js is upstream's; core.js adds `unitFile(id)` (an `eo-` id reads `data/offline/units/`), `banner()` and `art-box.json`; views.js and events.js take upstream's card, banner and cost-plan parts; app.css is a three-way merge. `node tools/ffbe-team.mjs units` rates eo- units like the rest (release date 10 Dec 2026, left out of the percentiles), and the Team Builder offers them on the Exvius Offline side only. Search (`tools/ffbe-search.mjs`) includes them.
- **Summon banners:** the 840 banners the offline server lists (`summon/index.json`), grouped exactly like its Summon dropdown (Permanent, Season 1 to 4, Collab) and tabs.
  - Each pool comes from its own `summon/full/<id>.json` and is expanded with the offline server's `expand_pool()` rules.
  - Every row shows chance = rate / pool total, which is what its Drop Rates screen shows.
- **Units:** an "In Exvius Offline" section lists every offline banner containing the unit, best chance first, with an odds calculator, then every other way the offline app gives it out (free claims, shops, Clash of Wills, login rewards). Story and event units say so. The original game's dated banners are not shown on this side.
- **Items:**
  - Offline shop rows come from `permanent_shops.json`.
  - Lapis bundles come from `global_bundles.json`, priced like the app: round up ($ × 120 / 0.99), never below the Lapis inside, plus 2,000 Friend Points for 100 Lapis.
  - Mixed summon pools also count as item sources.
  - Since 2026-12-07 also: exploration collection points (`field_harvests.json`, with the chance per draw), treasure chests (`field_treasures.json`), Clash of Wills level rewards, Fortuna, the daily login calendar, the login-streak ladder and the Trust Coin shop. Units get the same (`unit-sources.json`), plus `free_event_units.json`.
  - An item page on this side shows only these plus the original quests, crafting and trust rewards, and the events (with their shops and published rates) that the offline Vortex serves.
- **Lists:** the Units and Items lists keep every entry, with an "In Exvius Offline" filter and an EO mark on entries the offline app gives out.
- **Separate from the Official side:** My Box, the Team Builder's teams and the imported save are stored per side (`<game>:box` vs `<game>:offline.box`, likewise `team.last` and `account`). The Campaign page and the save import exist on the Exvius Offline side only. Saves imported before the split are moved there once (`migrateSplit()` in `app/save.js`).
- **Status:** the Offline home page shows the fan project's own status instead of "servers closed", from `game.json → offline.status` (`state: "active"` or `"ended"`, `headline`, `detail`, `endedDetail`). If the project stops, set `state` to `"ended"`: the Offline side stays, and its home page and badge say it is no longer updated.
- **Events:** the 912 events of its Vortex archive, grouped like its Filter, all always available.
- **Use:** Exvius Offline data and files are used from the FFBE Offline repo (Exvius Offline by Elvlin), credited on every page that uses them.

## Events and shops

- **Events** (`#/events`, `#/event/<key>`): 1,128 wiki event pages (1,014 Global, 114 Japan-only) with their banner art, type, period and per-server dates (from the Update Schedule).
  - Each event lists its items, grouped as **Event shop** (with price), **Published rates**, **Rewards**, **Drops** and **Treasure**.
  - 1,024 events have readable item lists, and 3,058 items link back to them.
- **Shops** (`#/shops`, `#/shop/<key>`): all 864 exchange shops, named by currency, with their full stock and prices.
  - A shop is tied to an event when its currency carries the event's name or is only priced in one or two events. 123 are tied this way.
- **Item pages** gain an "Events" section with banner thumbnails. Currency items link to their shop page.
- Event pages are keyed by the wiki title (`to-liberate-god`, `...--jp` for Japan pages). The old hand-written ids redirect through `data/event-alias.json`.

Hand-written extras (like Azure Pearl's event rewards with running totals) go in
`data/curated/<name>.json`, and the build merges them into that item's page.

## Data provenance

Everything comes from the FFBE Wiki (Fandom), read through its MediaWiki API on 2026-11-30,
plus @FFBE_EN posts for release and gift dates. Each page lists its sources. Anything worked
out rather than stated is tagged **Inferred** on the page. See `research/NOTES.md`.

## Vision Cards, Espers, Expeditions and summon banner art

`tools/ffbe-extras.mjs` builds them. Run it **after** the item, unit and offline builds, because it reads their outputs:
```
docker run --rm -v "%CD%:/work" -w /work node:22-alpine node tools/ffbe-extras.mjs wiki    # Category:Vision Cards + Category:Espers pages, Gacha-* image list
docker run --rm -v "%CD%:/work" -w /work node:22-alpine node tools/ffbe-extras.mjs art     # VC art, esper art + thumbnails, summon banner images
docker run --rm -v "%CD%:/work" -w /work node:22-alpine node --max-old-space-size=4096 tools/ffbe-extras.mjs build
```
- **Vision Cards** (`#/visioncards`, `#/vc/<id>`): 360 cards (Global + Japan), 305 with art.
  - Each page shows stats at level 1 and at max level, and each ability by unlock level, with requirements in brackets.
  - Sources: the unit awakenings that give the card (EX1, EX3), exchange shops with prices, quest rewards, and the wiki's notes (summon pools, bundles).
  - Art fallback order: `VC Art-*.png`, then the animated `VC Animation-*.gif`, then the card's `Wallpaper-*`.
- **Espers** (`#/espers`, `#/esper/<id>`): 21 espers.
  - A rank switch changes the art, stats, evocation and resistances together.
  - The full skill board is drawn as an SVG hex grid from `summons_boards.json` (the coordinates are axial: q = x, r = −y), with board totals and every skill's effect and SP cost.
- **Expeditions** (`#/expeditions`): 102 Global expeditions by rank: cost, time, party size, reward and bonuses.
- **Unit pages** now include **Enhancements** (+1/+2 effects and materials: 1,073 units) and **Latent skills** (EP cost: 41 units). Both are built by `ffbe-units.mjs` from `enhancements.json` and `unit_latent_skills.json`.
- **Summon banner art** (`data/summon-art.json`): the wiki's 415 `Gacha-*` images are matched to banners.
  - Matching uses the featured unit names in the file name, and the upload date (between 60 days before and 120 days after the banner opened).
  - Files named with a date (`Gacha-20170818`) match by date. `7★-*` awakening banners are skipped, because they weren't unit releases.
  - Result: 283 of 736 banners have their real art. Exvius Offline banners borrow the art of the official banner with the same release date and units (399 of 840 have art).
  - Matched art is marked **Inferred** on the banner page. Every other banner shows a stage built from its featured units' icons, or a named title plate when the units have no icon (mostly Japan-only).

## My Box

`#/box`, plus an "Add to my box" button on every unit and vision card page.
- Each unit is stored as a list of copies, and every copy keeps its own rarity: 3★ to 7★, NV, NV+, and an EX level (0 to 3) for NV copies.
- The forms a unit offers come from its base and max rarity in `units.json`.
- Storage is `localStorage["<game>:box"]` = `{ v: 1, units: { uid: [{ f, ex? }] }, vcs: { id: n }, added: { key: time } }`.
- Export downloads that JSON. Import merges a file into the current box.
- Copies filled from a game save (Campaign page) carry `s: 1`, and `saveVcs` holds the vision-card counts it
  added, so importing a newer save replaces exactly those and keeps what was added by hand.

## Team Builder

`#/team` (nav: Team; also "Build a team from my box" on My Box). Modelled on BF Revive's Team builder.
- **Party:** five slots plus a friend slot. Tap a slot to change its form, mark it **Keep** (auto-pick leaves it alone), remove it or open the unit page. The picker lists My Box or Every unit, sorted by how much each unit adds.
- **Auto-pick:** tries every candidate in each free slot, keeps the best, then swaps single slots until nothing improves. It never puts two units with the same name in a party. The friend slot is filled from every unit in the game. With the friend slot empty and not filled, only the five fight (`ctx.five`): a fourth and fifth hitter's damage then counts a little, so a slot with no role left goes to a unit that hits the boss well. Undo is offered.
- **Leave out:** units marked as **reserves** (tap a unit in My Box, or "Move to reserves" on a slot; stored in the box as `reserve: { uid: 1 }`, exported and imported with it) are skipped by auto-pick, the picker and "Best in your box" (never for the friend slot). When building for an event, units not out by the event's start date on its server are left out too: a unit's Global or Japan release date (a Japan event falls back to the Global date), NV entries only from Neo Vision, and on Global 7★ forms from 29 Mar 2018 and NV from 20 Aug 2020 (a unit drops to its best form out by then). Units with no recorded date take an estimated date (`team-units.json → est`: the nearest dated unit by compendium number within 40, else the earliest same-name version); units with neither count as out. Both are switches (`nr=0`, `od=0` in the address), and a slot holding such a unit is flagged.
- **Goals** (All-round, Damage, Tanky, Easy to use; tap the chosen one again to clear it, `goal=none`: no fit % and Auto-pick is off until a goal or event is picked) or an **event**: the event's bosses (race, HP, element and status resistances, break notes, listed attacks), "What to bring" (Covered / Partly / Missing, and who covers it), recommended types and units (from the whole game, units in your box marked) and its bonus units.
- **Clears and strategy:** the event's wiki *Videos* tables are read (label, player, notes, units, friend unit, YouTube link; up to 40) and shown as "Clears by other players"; the *Strategy* bullets show as "Strategy notes from the wiki". The units they use add a "Units from players' clears" need (`clear`), so auto-pick leans toward them.
- **Boss needs on top of the wiki reading** (fights grouped by `groupLabel`, attacks from `abilitiesIn`, borrowed attacks and tips: see the data list below): `neutral` (bosses resisting 4+ elements, replacing per-element "avoid" rows), `reflect`, `resel` (resistance to the top 2 elements they hit with), `guard` (DEF/SPR buffs vs party-wide hits) and `dispel` (boss buffs of 50%+). A borrowed boss also borrows its attack pattern.
- **Missions** (`missionsOf` in `ffbe-team.mjs`, `withMissions` / `slotCap` / `narrow` in `team.js`): each event file carries its battles' missions as `{ t, b, k, … }` (kinds: max/min, turns, lb/nolb, noko, items, nomagic, spell, has with unit ids, only with an origin, deal with an element; cat/chain/esper/other are shown only). Ticked missions (`ms=` in the address) reweigh or add needs, cap the slots auto-pick fills, filter the pool by origin, and for "No magic" score units by their `noMagic` profile (field 14 of `team-units.json`: what each form loses without its spells).
- **Damage against the bosses' resistances**: `ctxOf` averages the current fight's element resistances by boss HP; `dmgOf` uses the unit's best damage element (weak −100% doubles it, floor 30%).
- **Another team / alternatives**: Another team sets the current non-kept picks aside (`st.skip`) and reruns auto-pick until a new goal, event, stage, pool or mission set; a slot's pop-up lists the three best replacements with the needs each gains or loses.
- **Excluded units** (`excluded()` / `setExcluded()` in `team.js`, `team.exclude` in local storage, by name key): `narrow()` drops them for auto-pick, the picker, the friend slot, alternatives and recommendations; Leave out lists them with a chip each to bring back.
- **Enhancements by date** (v1.0.53): `node tools/ffbe-team.mjs awaken` reads the wiki's Ability Awakening pages (Global batches, Apr 2017 to Feb 2021) into `tools/awaken-dates.json`; the `units` step then writes `data/team-enh.json`: each enhanced unit's rows without enhancements and with only those out by each batch date (an enhancement the wiki doesn't list has no Global date; a Japan-only unit's come with the unit). The page (`D.pick` in `team.js`) uses the last version allowed by the event's date (the Equipment switch, now "Only gear and enhancements out by the event") and, for a copy from an imported save, by the enhancements that copy has (`save-map.json` names them; a Japanese-only name counts as can't-tell). The damage estimate lists what was left out and why, and names the skill behind each buff and break (raw fields 11-14).
- **Equipment and abilities** (`site/app/teamgear.js`, data from `node tools/ffbe-team.mjs gear` -> `data/team-gear.json`): Global equipment and materia with stats, passives read into keys (+% stats, doublehand `d`/`D` (no shield), dual wield `w`, weapon-type bonuses `t~Type~STAT`, killers, element and status resistance, evade, LB, MP) and an estimated release date. `optimize()` fills each slot in turn (coordinate ascent, three ways to hold weapons, each way to get dual wield) against the fight from `fightOf()`, starting from the unit's own passives (`data/team-passives.json`, written by the `units` step with `passiveFx()`: each form's passives read by the same `gearEffects()` as items); the section has its own date switch (`gd=0`) and a **Copy gear list** button (`gearList()`: the party's equipment and materia with how many of each and who wears them, the friend's left out). Unit picking never reads it.
- **Export to save** (`site/app/teamsave.js`, format rules in `site/games/ffbe/save.js`: `exportView`, `freeStock`, `writeParty`, `checkState`): on the Exvius Offline side, the party and its gear go into a deck of the player's save and a new zip is saved (browser download, or `AndroidBridge.saveZip` into Downloads/FFBE Companion). The player chooses the save zip again: campaign.json and manifest.json are verified as on import, the `client/` entries are copied still packed and unread (Exvius Offline deletes any an import leaves out). Gear is owned only by default (owned copies less those worn outside the party, unit by unit); "Add items I don't own" wears the cards' sets and raises `inventory.equipment` / `inventory.items` (type 22) counts, only for ids in `data/eo-items.json` (Exvius Offline's F_EQUIP_ITEM_MST and F_MATERIA_MST, from `node tools/ffbe-eo-items.mjs build`, which reads only the two files from its release packs by HTTP range). Worn copies are written into the item list first, as Exvius Offline's own equip action does, and the new state must pass `checkState` (its import, load and equip rules) before it can be saved.
- **Checks**: `node tools/ffbe-team-test.mjs` runs mock units and bosses with known answers through team.js's scoring (damage against resistances, missions, slot cap, no magic) and checks the built missions and no-magic profiles; `--browser` also drives the page on http://localhost:8765 (alternatives show the fit you get, Another team never repeats a unit, missions apply, excluded units stay out, gear respects the date switch); gear has its own mock tests (elements, killers, resistances, exclusive gear, two-handed, dual wield, doublehand, weapon-type bonuses, dates).
- **Recommended units** show the rarity each is ranked at: its top form, or with the date limit on, its best form out by the event (the tooltip names the later top form).
- **Attack patterns** (from upstream v1.1.0): `abilitiesIn()` keeps up to 48 attack-order lines with their depth, headings that say when ("Preemptive strike", "Below 50% HP") and rotations written as tables; `cleanWiki()` keeps `{{ms|Name}}` attack names. `usage(abilities, pattern)` gives each attack the times it comes in a turn (every N turns, rotations, thresholds once in a 10-turn fight, chances, "uses 2 of", "3x", alive / dead, readying) x its modifier x 6 when party-wide, as `abil.use` { P, M: { one, all, open }, order, top, normal }. The bigger physical / magic share asks for that cover (weight 0.8 to 3); when most of it is party-wide the need carries `party: 1` and only a cover for all allies counts (unit row field `party` = "<P><M>" cover-for-all levels; `lvOf()` in team.js). With the date limit on, What to bring says when no unit out by then had a job.
- **Stop and charm** (from upstream v1.1.0): a unit is credited with them for "Increase Stop/Charm resistance by 100% ... to all allies" or "Remove ... Stop ... debuff from all allies"; berserk is never asked for (no unit blocks it).
- **Potentials:** a fit % (meeting the asked level = 85%, Strong = 100%), 19 jobs as None / Light / Solid / Strong with who provides each, damage power bars, element and killer coverage, stat totals, weak spots, and why each unit is in.
- The address carries the team (`u=id~tier~pin,…&fr=&ev=&d=&goal=&pool=&nr=&od=`), and the last team is kept in `localStorage["<game>:team.last"]`.
- Words, job types, icons, goals and the method text live in `game.json` → `team`; `app/team.js` reads no skill text.

### Unit role tags
The wiki's role icons were thin: 149 Japan-only units had no role, and 904 units had only one. The `tags` step of `ffbe-team.mjs` (it also runs inside `build` and `units`) rewrites `role` and `tags` in `units.json`, and `roles` in `units/<id>.json`:
- **The wiki's roles stay** (kept in `wikiRoles`, so a rerun never merges twice). A generic "Attacker" becomes Physical or Magic Attacker when the skills say which.
- **Tags from skills** are added: each job the unit's top form does at Solid or better, in the wiki's words (Physical/Magic Attacker, Physical/Magic Tank, Healer, Breaker, Debuffer, Support), plus **Mitigator** and **Buffer**.
  - Breaker needs Strong breaks (75%).
  - Debuffer needs Strong imperil on 3 or more elements, because nearly every hitter imperils its own element.
- **Fallbacks:** a unit with no Solid job takes its Light jobs. A version with no data at all takes its other versions' tags.
- `roleSources` records where each tag came from. Unit pages show it as the chip's tooltip, and tags read from skills are drawn dashed. The units list's Role filter offers every tag.
- Result: every unit has a role, and 1,346 have more than one tag.

Data: `tools/ffbe-team.mjs` (`art`, then `build`; or `units` / `events` / `tags` alone). Run it after `ffbe-units.mjs build`, because a units rebuild resets the tags to the wiki's:
```
docker run --rm -v "%CD%:/work" -w /work node:22-alpine node tools/ffbe-team.mjs art
docker run --rm -v "%CD%:/work" -w /work node:22-alpine node tools/ffbe-team.mjs wiki
docker run --rm -v "%CD%:/work" -w /work node:22-alpine node tools/ffbe-team.mjs awaken
docker run --rm -v "%CD%:/work" -w /work node:22-alpine node --max-old-space-size=4096 tools/ffbe-team.mjs build
```
- `data/team-units.json`: per unit, one row per group of forms (3★…7★, NV EX0–3) that share a profile: 15 job levels, damage power (physical / magic), damage elements, imperils, imbues, party and own killers, ailments covered, stats. `data/team/<id>.json` holds the effect line behind each level.
- `data/team-events.json` + `data/team-events/<key>.json`: 885 events and 1,179 bosses (swept 2026-12-09 from today's wiki pages, fetched by the `wiki` step into `tools/cache/wiki/team-events-wiki.json`), with 233 bonus-unit tables and the needs worked out per fight. A boss's attacks are read in every form the wiki writes them: `{{mstable}}` rows, filled wikitables, and bullets (`* '''Name''': effect`) under an Abilities heading; bullets under Preemptive / Conditional / Regular attack headings become its "How it fights" pattern. Boss forms in `<tabber>` tabs share the attacks after the tabs. A fight is named by the heading above it, skipping a boss's own sub-headings and name headings (bosses of one wave form one fight). Where the wiki lists no attacks, they are taken from the same boss elsewhere (another difficulty, a rerun or the Japan page, or the same name with HP within 10×), said on the page; failing that, the page's Tips are read for how it fights. Result: 731 bosses with attacks on their page, 55 borrowed, 84 from tips, 309 with nothing on the wiki (an empty table, or no attack section at all).
- `data/battles/<key>.json` (1,067 events, same step): each Battle Infobox (energy, waves, gil, EXP, boss, clear bonus, missions with their rewards resolved to item / materia / unit / Lapis), the page's strategy bullets and the clear-video teams. The event page shows them as Battles and missions, Bosses (with a Build a team button), Strategy and Clear teams.
- Damage power is a rough guide: 45% strongest skill × casts, 40% release era (an NV form counts from Aug 2020), 15 points if the wiki role is a damage role. Chain boosts, gear and espers are not read.

## UI notes (engine)
- **Filter panel** (`filterPanel()` in `views.js`): labelled groups of wrapping chips, so there are no sideways sliders.
  - A group with more than about 12 options shows "+N more".
  - Wide screens open the panel. Phones fold it into one "Filters" row that names the active filters.
  - Every browser uses it: units, banners, items, events, shops, VCs, box, expeditions, and the Exvius Offline views.
- **Nav** (`game.json` `nav`): entries marked `"phone": true` sit in the phone bottom bar, and the rest open from a **More** sheet. Wide screens show every entry in the left rail.
- **Logo**: `game.json` `logo` (`mark` for the header, `hero` for home). It is the official FFBE logo from the Square Enix Latin America press site, cut out and recoloured for the dark theme (original in `research/`).
- **Events without banner art** get a title plate in the menu style, not a blank box. The Exvius Offline event list is now picture cards too.

## Game art from the content-server dumps (icons the wiki never had)

`tools/ffbe-cdn.md` has the full steps. In short:
- `tools/cdn-fetch.sh` pulls single packs out of the archive.org end-of-service dumps of both content servers.
- `tools/cpk_extract_all.py` (with `tools/cpk.py`) unpacks the game's own PNGs.
- `tools/ffbe-fill.mjs` copies whatever is still missing into `assets/` and records it in the build caches (`icons.json`, `unit-art.json`, `extras-art.json`). It only adds: wiki art already in place stays.
- `tools/ffbe-banner-ocr.py` (Docker image `ffbe-ocr`) reads each Global summon banner's creation date and printed unit names, so `ffbe-extras.mjs` can match the 2023–24 banners the wiki stopped archiving.

Coverage after the fill (2026-12-01):
| | before | after |
|---|---|---|
| Units without an icon | 211 | 0 |
| Units without a sprite | 278 | 0 |
| Items without an icon | 4,803 | 7 (their game record names no icon) |
| Vision cards without art | 55 | 0 |
| Espers without art | 1 | 0 |

- **Event banners:** events with no banner of their own borrow their series' banner (`data/event-art.json`), shown with a "Series banner" tag. "…of Unknown Origin" raids are left as title plates, because each had a different boss.
- **Summon banners:** 41 Global 2023–24 banners got their real art from the dump, so 324 of 376 Global banners now have it. The others (mostly 2016–22, older than the dump) and all Japan banners show their featured units’ full sprites.

## Unit animations
Every unit page plays the unit's idle (standby) animation, rendered from the game's own sprite sheet and timeline by `tools/ffbe-anim.py` (see `tools/ffbe-cdn.md`). A switch under it shows the still sprite instead, which is also the default for reduced-motion readers. Output is animated WebP; the same script writes GIF with `gif`.

## Unit star forms (5★ … NV, NV+, EX)
Every unit page has a Form switch, one chip per form the unit can take, and three EX stars on NV forms, like the esper rank switch. It changes the sprite and idle animation (each form has its own), the "This form" section (stats with EX added, pots, slots, LB, leader skill, resistances), the Kit's LB, and which abilities are learned yet. The address keeps the choice (`?form=NV%2B&ex=2`).
- Data: `units/<id>.json → forms` and `lbs`, written by `ffbe-units.mjs build`. A unit born NV has NV then NV+ (its NV awakening); older units have 7★, NV, NV+. A skill with `rarity "NV+2"` unlocks at EX2.
- Brave Shift: units with a shift form (`shift` / `shiftOf` in the unit file) get a Normal / Brave Shift row; each side shows its own sprite, stats, LB and ability list, and the address keeps `&shift=1`. A shift form has no EX steps of its own, so its EX stars (from the normal form) count for abilities only.
- Base: the game's own stand for the form (`unitStand()` in units.js; art cut by `tools/ffbe-stands.py`), with a Base on/off button that is remembered. Sprites are seated on it by the empty rows under their solid pixels, measured over every frame by `tools/ffbe-ground.py` (faint shadows ignored, so units that hover in the game stand on their body or aura); run it after new animations and before `ffbe-units.mjs build`. The Account party, its unit pages and the Team Builder draw units the same way through `standStage()` (units.js): the form's stand and its idle animation, seated from the unit file's `idleFoot`. The Team Builder has an Idle | Attack switch above the party (`team.motion`; Attack loops each unit's basic attack, made to loop in the browser from the play-once files), and its "Show bases" switch shares the unit page's setting. (The original SVG base, `unitBase()`, was removed on 2026-12-09.)
- Art: `node tools/ffbe-forms.mjs` copies each form's still to `assets/units/forms/<entry>.png` and writes `tools/cache/cdn/anim-ids-forms.txt`. Then render: `docker run --rm -v "%CD%:/w" -w /w ffbe-ocr python -I tools/ffbe-anim.py tools/cache/cdn/anim-gl,tools/cache/cdn/anim-jp site/games/ffbe/assets/units/anim tools/cache/cdn/anim-ids-forms.txt`. Then run `ffbe-units.mjs build` → offline → extras → team (the units build reads which form files exist).

## Account page and save import

`#/account` (formerly Campaign; `#/campaign` still works), on the Exvius Offline side only. A profile header (your in-game name, rank and wallet, with a choice of built-in icons: Rain, Lasswell, Vivi, Sora) sits over tabs (also reachable from the profile icon at the top right of every Offline page, with a menu of the sections): **Party** (the default: your parties with each unit's idle animation at the exact form it has in your save, standing on the game's own rarity stand, over the game's party background, which can be turned off), **My units** (every copy you own, each with its own page: level, LB level, EX, trust, stats with pots, doors and EX bonuses, equipment and materia including the Brave Shift set, vision card, the esper on its party slot, and named upgrades such as Darkra +3; separate from the unit database), **Story**, **Events**, **Records** and **Save & updates** (the save upload, then the app's update check). Import an Exvius Offline save export to see how far the account has come. Its units and parties go to the Offline side's My Box and Team Builder; the Official side's box is never touched.
- **What to import:** in Exvius Offline, *Save transfer > Export save* writes `Download/Exvius Saves/<name>-<date>.zip`.
  The page takes that zip, or the folder it unzips to (desktop browsers). Drag and drop works. A `campaign.json` on its
  own is refused: without its manifest it can't be verified.
- **Verification:** `campaign.json` must match the length and SHA-256 that the export's `manifest.json` records.
- **What is read:** only `manifest.json` and `campaign.json`. The zip is read in the browser (its central directory,
  then `DecompressionStream('deflate-raw')` for just those two entries); the `client/` folder (login, device and
  settings files) is never unpacked. Nothing is uploaded.
- **What is kept** (`localStorage["<game>:account"]`): profile name and rank, gil and lapis, unit and vision-card ids
  with each copy's form and EX level, party slots, espers, cleared mission ids with challenges won, and the
  `TOTAL_*` / `MAX_*` lifetime counters. Not kept: the account id, mail, purchases, login or device data.
  *Forget this save* removes it (optionally with the units it put in My Box).
- **The page:** profile and headline numbers, *Up next* (the first mission not cleared after the furthest one cleared),
  the story by world with an area list that folds open (each dungeon's missions, cleared or not, with challenge pips),
  events played (linked to event pages, with their banners), parties (each opens in the Team Builder) and espers,
  lifetime records, and the save file details.
- **My Box:** every roster copy becomes a box copy at its form (a save names a copy by its form id, the same ids as
  the unit page's Form switch) with its NV EX level. Forms the companion's data doesn't have are listed, not guessed.
- **Team Builder:** opens on the party that was in use in the game; a *Your parties in the game* row loads any of them.

How it is built:
- Exvius Offline numbers some late Japan units itself (891…/892… ids in saves). Its own unit table names them; fetch
  that one file from its data pack before the save build (about 5 MB, read by HTTP range requests, no full download):
  `docker run --rm -v "%CD%:/w" -w /w python:3.12-alpine python -I tools/remote-zip.py get https://github.com/Elvlin/exvius-offline/releases/download/v0.1.93/exvius-trust-reward-ids-r39.zip static/mst_decoded/F_UNIT_MST.ndjson tools/cache/offline/packs/F_UNIT_MST-r39.ndjson`
- `tools/ffbe-save.mjs build` (run last, after the units and offline builds) writes `data/save-map.json`
  (form id → unit id + form label) and `data/campaign.json` (story worlds in game order: regions, areas,
  dungeons, missions with challenge counts; plus the Dimensional Vortex event areas, each linked to an event page
  when one matches, and a dungeon → area map, because event mission ids come in 7 and 8 digits).
- The engine part is `site/app/save.js` (file reading, applying, the page). The game-specific reader is
  `site/games/ffbe/save.js`, named by `game.json → save.adapter`, with labels, steps and record names in `game.json → save`.
  Another game adds its own reader and campaign data; no engine change is needed.

Build order after a data change: items → units → offline → extras → team → jptext → kit → save → search. After items, `node tools/item-extras.mjs apply` lays the item page extras over the item files (English names for Japan-only items, wiki usage notes, fragment conversion, who gear and its skills are for, what recipes and shop offers link to; kept in `tools/item-extras.json` from the other version of the companion's item build). Then `node tools/ffbe-itemtags.mjs` (what each item and vision card does, for the effect filters: `item-tags.json`, `visioncard-tags.json`), `node tools/ffbe-skills.mjs` (the Skills page: `skills.json` and `skills/`; icons from `tools/skill-icons.json` where a record has none), `node tools/ffbe-tiers.mjs` (the Tier List: `tiers.json`, with the community lists in `tools/tier-community.json`), `node tools/ffbe-eo-bosses.mjs build` (the Exvius Offline events the wiki has no boss data for; it ends with the party-rule pass, `node tools/ffbe-team.mjs rules`, which tags each fight with its rule from `data/party-rules.json` and adds the q-<area> quests), and `node tools/check-search.mjs` after search. (`node tools/ffbe-jptext.mjs` gives Japan-only units English names for their skills, limit bursts, leader skills, enhancements, trust rewards and fragments, from Exvius Offline's English text tables; it rewrites `units/*.json` and `team/*.json`, so it runs after the units and team builds, and before kit, which reads spell names. Its inputs are fetched once into `tools/cache/offline/text/` with `python tools/remote-zip.py get <pack url> static/text_decoded/<table>.ndjson <out>` (F_TEXT_ABILITY_NAME, F_TEXT_ABILITY_EXPLAIN_SHORT, F_TEXT_MAGIC_NAME, F_TEXT_LIMIT_BURST_NAME, F_TEXT_ITEM_NAME, F_TEXT_ITEM_EQUIP_NAME, F_TEXT_MATERIA_NAME, F_TEXT_IMPORTANT_ITEM_NAME, F_TEXT_VISION_CARD_NAME) and `static/mst_decoded/<table>.ndjson` (F_ABILITY_MST, F_MAGIC_MST, F_LEADER_SKILL_MST), each from the newest pack in `tools/cache/offline/packs-index.json` that has it.) Names no source has in English (the newest Japan-only units, which Exvius Offline never imported, and which have no wiki page) come from `tools/jp-en-unofficial.json`: the companion's own translations (1,640 names, 2026-12-09), used only where Exvius Offline has nothing and shown with the Japanese in brackets ("Wild Dance (乱舞)") so readers can check them; those unit pages say so in their sources. To add or correct one, edit that file and run the step again from freshly built unit files (it leaves bracketed Japanese alone, so a second run changes nothing). (`node tools/ffbe-search.mjs` writes `data/search.json`, the search index, from the units, items, banners, events, vision cards and espers indexes; `tools/ffbe-audit.mjs` warns when it is older than any of them.) (`tools/ffbe-kit.mjs` writes the unit tags: elements, magic types, abilities, imbues, imperils, killers, chain families and equipment types, a unit's tags including its Brave Shift form's, plus `units.json → shiftOf`, which keeps Brave Shift forms out of every list. It reads the built unit files, so it runs after units and team, which both rewrite `units.json`.)

The stands and party background are the game's own UI art: `tools/ffbe-stands.py` cuts them from
`unit_charastand.png/.plist` and `unit_partybg_unitonly.png` in Exvius Offline's `Ver172_resources_common_tutorial.cpk`
(data pack 006, read by range requests). The save map also learns NV+ ids (`<family>27`) and Japan-server ids named in
Exvius Offline's `nv_vision_cards.json`.

## Releases and build numbers

`site/version.json` (`{ "version": "1.0.0", "build": 1, "date": … }`) is the single source of truth. The app shows it on the
About page and the home page; the Android app uses the version as its versionName and the build as its versionCode;
Docker images are tagged `<version>` and `latest`; every release file name carries the version. No build number appears on anything published (commits, tags, release titles, files, images): it stays inside the app, where Android needs it as the version code.

To release:
1. `node tools/release.mjs patch` (or `minor`, `major`, an exact `1.2.3`, or `build` for a rebuild of the same version).
   It raises the build number by one, sets the date, and renames the offline cache in `site/sw.js`.
2. Commit, then push the tag it prints: `git tag v1.0.1 && git push origin v1.0.1`.
3. `.github/workflows/release.yml` builds the APK, the web zip and the Docker image (pushed to ghcr.io, amd64 + arm64,
   plus a `docker load` file) and publishes a GitHub release named "FFBE Companion v<version>". (The build number stays inside the app only.)

Local Docker builds use the same numbers: `node tools/docker-build.mjs`.

Android signing: the release workflow signs with the repository secrets `ANDROID_KEYSTORE_BASE64` and
`ANDROID_KEYSTORE_PASSWORD` (key alias `ffbe-companion`). Every release must use the same key, or installed copies can't
update. Without the secrets the APK is debug-signed. The Android project is in `android/` (a WebView serving the bundled
site through `WebViewAssetLoader`; no internet permission). Build it yourself with `gradle -p android assembleRelease`
(Gradle 8.10, Android SDK 35, Java 17).

## Security

Imported saves and box files are treated as untrusted: only verified Exvius Offline exports are accepted (size and
SHA-256 must match the export's manifest), zips are unpacked with size caps, CRC checks and zip-bomb protection, every field
is checked, and nothing is ever run or shown as HTML. The Android app has no permissions and only shows its own bundled
files. See [SECURITY.md](SECURITY.md).

## Credits and rights

- **Fan project:** FFBE Companion does not own the rights to any characters, names, logos, artwork or music.
  FINAL FANTASY BRAVE EXVIUS and all related content are © SQUARE ENIX CO., LTD. All rights reserved to SQUARE ENIX.
  Developed by gumi Inc. Not affiliated with, endorsed by or sponsored by Square Enix or gumi. Non-commercial.
- **BF Companion:** a fan adaptation of [BF Companion](https://github.com/Nervequakes/BF-Companion) for FFBE.
  All credit for its layout, design and intuitive approach goes to the BF Companion project and team.
- **Exvius Offline:** Exvius Offline data and files are used from the FFBE Offline repo
  ([Exvius Offline by Elvlin](https://github.com/Elvlin/exvius-offline)).
- **Game data:** the aEnigmatic [`ffbe`](https://github.com/aEnigmatic/ffbe) and `ffbe-jp` datamines (MIT), the
  [FFBE Wiki](https://exvius.fandom.com/) (Fandom, CC BY-SA), and the archive.org
  [end-of-service content-server dumps](https://archive.org/details/ffbe-eos-contentserver-archive) (see `tools/ffbe-cdn.md`).
- **Original art:** the app icon and the unit bases are original drawings made for this project.
- The same credits are on the in-app About page (`game.json → credits`) and in [NOTICE.md](NOTICE.md).

## Licence

The companion's own code (and its original icon and unit-base art) is released under the [MIT licence](LICENSE),
© 2026 FFBE Companion contributors. The licence does not cover any third-party names, characters, art or data
listed above, which belong to their owners.
