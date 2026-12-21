# Progress: full item database (started 2026-11-30)

Goal: every FFBE item, equipment and materia (Global + Japan-only) in the app, with where to
get it, exchange shops and prices, quest rewards, crafting, and the drop rates the game
actually published. Tickets and summon coins are included.

Decisions (from the request):
- Scope: items + equipment + materia. Servers: Global + Japan-only.
- Rates: real numbers only. Most FFBE drop rates were never published, so pages say so.
- Run all segments straight through, and keep this file current so a new session can resume.

## Segments
- [x] **1. Pipeline:** `tools/ffbe-items.mjs` (fetch / wiki / build / icons) runs in Docker.
  - The datamines are cached in `tools/cache/datamine/{gl,jp}`.
  - Output: `site/games/ffbe/data/items.json` (index) and `data/items/<key>.json` (11,684 detail files).
- [x] **2. Wiki sources + published rates:** 5,892 wiki pages and 1,014 event pages are cached in `tools/cache/wiki/`.
  - Both "How to obtain" sections and `{{#invoke:Data}}` fields are parsed.
  - % tables are taken from event pages (Fortuna rewards etc.).
- [x] **3. Icons:** 4,611 icon files (21 MB), so 6,881 entries show the game's icon. Japan-only entries and icon-less pages get a tinted crystal.
- [x] **4. UI:**
  - `site/app/items.js`: a browser with kind, category, server and "has" filters, batch rendering, and Global-first sorting.
  - A generic item page: exchange, published rates, quest rewards, crafting, trust, wiki sources, what it buys, awakening and crafting uses.
  - The curated Azure Pearl overlay.
- [x] **5. Final checks + notes:** Playwright at 375 and 1440 px on 11 pages: no overflow, no errors. Typo search and filters tested.

**Status: complete (2026-11-30).**

## Phase 2: event + shop banners (2026-12-01): complete
- [x] `events` and `banners` steps: 114 Japan event pages, the Update Schedule (1,740 dated rows), 1,014 banners.
- [x] Event parser:
  - Tables, bullet lists and quest template fields (`reward-N` with its mission text, `drop`, `steal`, `clear-bonus`).
  - Price cells (`{{Currency|X|n}}`, `{{Phantoma|n}}`) become prices, not items.
  - Day-first Japan dates are fixed.
- [x] `site/app/events.js`: event browser (server, has, year, type filters), event page, shop browser, shop page, and an item "Events" section.
- [x] Checks: 13 page types at 375 and 1440 px: no overflow, no errors.
- Not done (as asked): summon banners. They were added in phase 3.

## Phase 3: units + summon banners (2026-12-01): complete
- [x] `tools/ffbe-units.mjs` (`wiki` / `art` / `build`):
  - 1,642 units, 780 banners, 2,778 images.
  - Same-named units are told apart by the rarity note in the schedule.
  - Untranslated effect codes are dropped.
- [x] `site/app/units.js`: unit browser and page, banner browser and page, rates by era.
- [x] Checks: 16 page types at 375 and 1440 px: no overflow, no errors.

## Resume commands
```
cd "Final Fantasy Brave Exvius Companion App"
docker run --rm -v "%CD%:/work" -w /work node:22-alpine node tools/ffbe-items.mjs icons
docker run --rm -v "%CD%:/work" -w /work node:22-alpine node --max-old-space-size=4096 tools/ffbe-items.mjs build
docker exec ffbe-companion nginx -s reload
```
`fetch` and `wiki` skip files that are already cached. Delete `tools/cache/...` to refresh them.

## Known limits
- **Drop rates:** monster drops, chests and collection points have no published rates. Only about 20 items have real % rows, all from event reward tables on the wiki.
- **JP-only entries:** the datamine has no English names for them, so they show in Japanese.
- **Quest lists** are capped at 120 rows per item (Global first). The page shows the full count.

## Phase 4: Exvius Offline toggle + English names (2026-12-01): complete
- [x] `tools/ffbe-offline.mjs` (fetch / build): pinned to commit 34d9971 (v0.1.93, r39). 840 banners, 965 units reachable, 750 items with offline sources, 912 Vortex events, 30 bundles.
- [x] `site/app/offline.js` with a header toggle: Official / Exvius Offline. Mode-aware banners, units, items, events, shops and About pages.
- [x] Japanese names: the wiki Unit List/JP, Exvius Offline's name labels, and shared Japanese names for alternate forms. Units in Japanese went from 204 to 1 (ヒーロー, no source). Banners in Japanese went from 20 to 0.

## Phase 5: Vision Cards, Espers, Box, banner art, UI pass (2026-12-01): complete
- [x] `tools/ffbe-extras.mjs` (wiki / art / build):
  - 360 vision cards (305 with art), 21 espers (20 with art), 102 expeditions.
  - `summon-art.json`: 283 official and 399 offline banners with art.
- [x] Units build:
  - Enhancements (+1/+2) and latent skills on unit pages.
  - Units with no rarity entry now read their rarity from the last digit of their id. Those with an implausible digit show "?", where they used to show "undefined★".
- [x] UI:
  - Official logo, new nav icons (Unit's Prism, Elixir, Summon Coin, Vision Souls, Esper Cryst, Moogle Plushie), and a Summons tab.
  - A phone More sheet, and `filterPanel` (no sliders).
  - Art on banner cards, title plates for events, and picture cards for offline events.
  - VC, Esper, Expedition and My Box pages.
- [x] Checks: 25 routes × 2 modes × (375, 1440 px), with no overflow, no errors and no broken images. The box editor, More sheet, export and import were all tested in Playwright.
- **Open (next session, as the user asked):** missing icons.
  - 211 units have no icon (208 of them Japan-only) and 278 have no sprite.
  - 4,803 items have no icon (2,952 of them Japan-only).
  - Art is also missing for 55 vision cards (49 Japan-only), 114 events, and 453 summon banners (360 of them Japan).

### Build order after a data change
`ffbe-items.mjs build` → `ffbe-units.mjs build` → `ffbe-offline.mjs build` → `ffbe-extras.mjs build` → `ffbe-team.mjs build`. The extras step reads the other three steps' outputs; the team step reads the units output and the cached wiki event pages.

## Phase 6: missing icons from the game files (2026-12-01): complete
- [x] Source: the archive.org end-of-service content-server dumps. Packs are fetched one by one, then unpacked with a CPK reader (table XOR, per-member FFBE transform, CRILAYLA).
  - About 1.1 GB is cached in `tools/cache/cdn/`, and about 26,000 PNGs are extracted to `x-gl` and `x-jp`.
- [x] `tools/ffbe-fill.mjs` filled: 211 unit icons, 278 sprites, 4,796 item icons, 55 vision card arts and 5 esper images. Ticket variants share an icon.
- [x] Event series banners (`event-art.json`) and full-sprite stages on art-less summon cards.
- [x] Global 2023-24 summon banners matched by XMP creation date + OCR of the printed names (`ffbe-banner-ocr.py`, `ffbe-ocr` image).
- Not available: Japan featured-summon banners (not on the Japan content server), numbered area event banners (need the area master table), and 7 items with no icon in the game data.
- See `tools/ffbe-cdn.md`.

## Phase 7: unit animations, event-list banners, exchange shop banners, jump bar (2026-12-01): complete
- [x] Idle animations for all 1,642 units, rendered from the game's sheets and timelines (`tools/ffbe-anim.py`, animated WebP). The unit hero shows them with a still/animated switch, and reduced-motion readers get the still sprite.
- [x] Events with art: 84 of the 114 that had none now have some. 50 use the game's own list banner (matched through dungeons.json), and 34 use a series banner.
- [x] Item "Exchange" rows show each shop's event banner and link to its shop page, plus the currency's own page.
- [x] Jump bar:
  - A clicked link lights up at once.
  - The last section wins at the end of the page.
  - The link is centred without `scrollIntoView`, which used to scroll the whole page back up near the end.
- [x] Checks: the full route check in both modes and at both widths, plus click tests of the jump bar on desktop and phone.

## Phase 8: Team Builder (2026-12-01): complete
- [x] Studied BF Revive's Team builder (`/my-summoner/builder`, sign-in only) from its source: 49 modules.
- [x] `tools/ffbe-team.mjs` (`art` / `build`): 1,642 unit role profiles per form (15 jobs, damage power, elements, imperils, imbues, killers, ailments, stats) and 881 events with boss needs (1,145 bosses, 5,169 attacks, 233 bonus-unit tables). Role icons copied from the game dump.
- [x] `site/app/team.js` + `game.json` → `team`: party floor (5 + friend, idle sprites), Keep, picker, auto-pick with undo, goals, event bosses, What to bring, recommended types and units, coverage, damage, elements, killers, stats, weak spots, why each one is in, how it works. Address and storage keep the team.
- [x] Checks (Playwright, 375 and 1440 px, 60-unit test box): auto-pick fills 5 + friend, event build, slot sheet, picker search, reload keeps the team, My Box link; no console errors, no overflow, no broken images, no stray text.
- **Errors and fixes:** a test clicked the bold word "Auto-pick" instead of the button; `replaceChildren` printed `null` and `[object …]` as text (now a `put()` helper that flattens and drops empties); the fit % saturated at 100% so the friend slot got a weak unit (Solid now scores 85%, three hitters count, the tie-break bonus is hidden from the %); late NV units had no release date and scored low on damage (form era floor added).
- **Known limits:** damage power does not read chain boosts, gear or espers; event needs are only as complete as the wiki's boss pages (events without listed attacks get general needs); +1/+2 enhancements are assumed done.

## Phase 9: unit role tags from skills (2026-12-01): complete
- [x] Reported: Rain had no tags. Found 149 Japan-only units with no role at all and 904 with only one, because tags came only from the wiki's role icons.
- [x] `ffbe-team.mjs tags`:
  - Keeps the wiki roles (`wikiRoles`) and adds the jobs read from each unit's skills.
  - Breaker and Debuffer have stricter rules (Strong breaks; Strong imperil on 3+ elements).
  - Light jobs are the fallback, then the unit's other versions for the 18 entries with no data.
  - Writes `roleSources`.
  - Result: 0 units without a role, 296 with a single tag.
- [x] Unit page: tags show their source in a tooltip, and tags read from skills are dashed. Units list: the Role filter covers every tag (e.g. Mitigator finds 285).
- [x] Checks: 5 unit pages (three Rain forms, a Japan-only Aldore King Rain, a no-data Raegen) and the role filter, at 375 and 1440 px; Team Builder regression passed; no errors.
- **Errors and fixes:** the first pass tagged 1,101 units Debuffer (every hitter imperils its own element), so the 3-element rule was added. The wiki's generic primary "Attacker" was dropped and left "Support" as primary, so the specific attacker now takes its place.

## Phase 10: unit page gap audit (2026-12-01): complete
- [x] Audited all 1,642 unit files field by field. Gaps that had a source were fixed in `ffbe-units.mjs`:
  - **Datamine choice:** a stub Global record no longer hides the full Japan record. Stats, LB, gear and trust were filled for 151 units.
  - **Normal-attack hits:** read correctly (was null for every unit). Now shown on unit pages.
  - **Brave Shift forms** take their normal form's release dates (446 units), and the page links to the normal form.
  - **New `pages` step:** 948 Global wiki unit pages are cached. The wiki words 618 leader skills and 92 passives the datamine left untranslated.
- [x] Before → after:
  - No release date: 624 → 176.
  - Leader skill without text: 589 → 9.
  - Skills without text: 91 → 4.
  - No stats: 151 → 0.
  - No LB: 151 → 12.
  - No gear or trust: 152 → 1.
- [x] Rebuilt units → offline → extras → team. Checks: 6 unit pages at 375 and 1440 px, plus the tag and Team Builder tests; no errors or overflow.
- **Errors and fixes:**
  - The first wiki pass linked only pages with Normal/Brave Shift tab labels (one-form pages have none), so it now reads every infobox id.
  - Brave Shift forms missing from their page's tabs got a same-name plus same-id-prefix fallback.
  - An unescaped apostrophe in a new unit-page string was caught by `node --check`.
- **Not wrong, just unknown:** 23 Global units (e.g. the Hunter series) show only a Japan release, because the Update Schedule lists only their Japan date.

## Phase 11: item page gap audit (2026-12-01): complete
- [x] Audited all 11,684 item files field by field, split by kind and server.
- [x] **Main gap fixed:** 5,080 equipment and materia pages said only "Grant 'X' passive". `ffbe-items.mjs` now writes `grants` (name, type, MP, effects) from the skill tables, and pages show what each skill does (6,460 skills). The 59 cooldown abilities also show their unlocked effect.
- [x] The datamine's "Unknown skill (0)" placeholder is dropped (it showed on 29 equipment pages).
- [x] Rebuilt items → units → offline → extras → team. Checks: 5 item pages at 375 and 1440 px, plus the unit, tag and Team Builder tests; no errors or overflow.
- **Left as is, because no source has it:**
  - English names and descriptions for the 2,952 Japan-only items. They never had English names, even on the wiki or in Exvius Offline; their effects are now English through `grants`.
  - Sources for 2,709 items (mostly summon tickets, unit fragments, keys and Meteor materials from login bonuses, campaigns and bundles). Only 24 are even named in the cached wiki event pages. Their pages say no source is recorded.
  - 7 items whose game record has no icon.
- Sell price: about 1,600 items have none because they can't be sold. The page simply shows no price.

## Phase 12: health check + improvements carried back from TAC (2026-12-05): complete
- [x] Health check: container up, every route served, all 19,003 JSON files parse, and every asset path in the data exists (the 1,642 `team-units.json → anim` names resolve under `assets/units/anim/`). No personal names or local paths in the project.
- [x] Sources checked for new data: Exvius Offline's newest release is still the pinned v0.1.93 (`34d99715`, 2026-11-29); aEnigmatic/ffbe last changed 2024-09-02 and ffbe-jp 2025-10-03, both before this build. Nothing to refresh.
- [x] Carried over from the TAC Companion engine (general fixes only; TAC's Babel, banner gallery, rune odds, Mementos and TE depend on TAC data):
  - `core.js` search skips empty or non-text extra words instead of crashing on `norm(null)`.
  - `main.js` router: the id is everything after the route name (ids with "/" survive) and the `?query` options are passed to every view as a second argument, so a link can open a list pre-filtered (TAC uses this for `#/banners?odds=yes`). No FFBE view reads them yet.
  - `main.js`: Escape closes the phone More sheet and returns focus to its button.
  - `app.css`: `overflow-wrap: break-word` on the body, a safety net for long unbroken strings.
  - `index.html`: the Loading message has `role="status"`.
- [x] TAC bugs checked and absent here: the `.ph` / `.sub` class collisions (FFBE's placeholder is `.ph-ic`) and button groups inside a `<label>`.
- [x] Lesson recorded: nginx serves webp/png with `max-age=604800`, so a changed image must ship under a new file name or the owner's browser keeps the old one for a week.
- [x] Checks (Playwright 1.49.1 in Docker on the site's network): 12 list routes plus 34 detail pages found on them, in Official and Exvius Offline modes at 375 and 1440 px (164 loads), plus search and the More sheet. Before: 2 problems (Escape left the More sheet open). After: 0 script errors, failed requests, error pages or sideways overflow (text-node ranges included).

## Phase 13: unit star forms with NV / NV+ and EX stars (2026-12-06): complete
- [x] Asked for: show a unit's star forms like the esper rank switch, NV and NV+ ("NV Neo") included, with the extra (EX) stars.
- [x] `tools/ffbe-forms.mjs` (new): copies each form's still sprite (`unit_ills_<entry>.png`) to `assets/units/forms/<entry>.png` and lists every form for `ffbe-anim.py`. It reads both datamines, because a page can use the Japan record and that one often has more forms. 3,385 forms listed (some are shared by two records); 1,743 idle animations newly rendered (3,379 now in `assets/units/anim/`, 55 MB, was 34 MB; stills 3,379 files, 17 MB).
- [x] `ffbe-units.mjs build`: each unit file now has `forms` (entry id, label, still, anim, max-level stats with level 1, pots, LB id, leader skill, ability slots, attack hits, resistances, EX step stat bonuses) plus `lbs` (each form's LB).
  - 7★ entries are now labelled in order. A unit born NV gets NV then NV+ (its NV awakening). An older unit gets 7★, NV, then NV+. 148 units now top out at NV+ (they were all labelled NV before).
  - A form that repeats the one before it (same compendium number, Global only: Wild Rose Firion, Dark Mage Exdeath) is a data duplicate and is dropped. The wiki tops both out at NV.
- [x] Unit page: under the chips there is a Form switch (one chip per form) and, on NV forms, three EX stars (tap a star to go to that level; tap the top lit star to step back). The switch changes:
  - the sprite and idle animation (each form's own);
  - a new side section, "This form": stats with EX added, pots, slots, attack hits, LB, leader skill, resistances;
  - the Kit's LB, and the abilities. Abilities not yet learned are dimmed with "Needs NV EX2" and the like, and the heading reads "Abilities (x of N at NV+ EX2)".
  - The address keeps the choice (`#/unit/<id>?form=NV%2B&ex=2`), so a link opens the same form.
- [x] Ability unlock rules from the game data: `rarity: "NV+2"` = EX2 on an NV form; level 101–120 skills on a 7★ rarity = NV levels; otherwise the form's rarity must reach the skill's. Fixed the old "from NV+2★" text, which now reads "from NV EX2".
- [x] My Box (`formsFor`) and the Team Builder (`tiersFor`, the NV flag) accept NV+ as a top rarity.
- [x] Rebuilt units → offline → extras → team. Checks (Playwright, 375 and 1440 px):
  - 8 units covering every form pattern (5★–6★; 5★–NV; 3★–NV; NV–NV+; a Brave Shift NV–NV+; one-form 5★; one-form NV): every chip, every EX star, step-back, deep link.
  - Regression on units list, My Box, Team Builder, espers, banners and Exvius Offline mode.
  - Result: 0 script errors, overflow, broken images or stray text.
- **Errors and fixes:**
  - A test id (100000102) was a datamine record, not a listed unit, so the page was "not found". Test units are now picked from the built data.
  - The first art pass read only the Global record, so 196 forms had no still. It now reads both servers.
  - 2 animations didn't render in the batch, though both render fine alone. They were re-run.
  - `replaceChildren` printed `null[object HTMLParagraphElement]` in "This form" (it doesn't flatten lists or drop nulls). It now uses a local `put()`, like team.js.
- **Left as is:** the older Stats section still has its own rarity switch and the all-forms table. The game data has no list of skills that only NV+ learns, so NV and NV+ unlock the same abilities except for EX steps.

## Phase 14: Brave Shift forms on the switch + unit bases with an on/off toggle (2026-12-06): complete
- [x] Asked for:
  - add the Brave Shift form to the form switch on the units that have one;
  - put bases under the units;
  - add a toggle to turn the base on or off.
- [x] `ffbe-units.mjs build`: unit files now have `shift` (the normal form's Brave Shift unit id), the reverse of `shiftOf`. 456 pairs, one shift per normal unit. Rebuilt units → offline → extras → team.
- [x] Unit page: a **Shift** row (Normal / Brave Shift) above Form on both pages of a pair. The shift unit's page opens on Brave Shift.
  - Switching keeps the form label when the other side has it (NV ↔ NV, NV+ ↔ NV+), or else takes that side's top form.
  - Sprite, idle animation, "This form", the Kit's LB and the **ability list** (each side has its own) follow the side.
  - The EX level carries over. A Brave Shift entry has no EX steps of its own, so its EX stars come from the paired normal form; they count for ability unlocks only, and a note says its stats are base values.
  - The address keeps `&shift=1|0`.
- [x] **Base:** `unitBase()` in units.js is an original inline SVG stand drawn for this site: a dark disc, a gold rim, a gem band, and an engraved circle that turns slowly (still for reduced-motion readers). Its glow follows the form: cyan for star forms, orange for NV, violet for Brave Shift.
  - FFBE's own stand art is not in the archive: the content server holds only downloadable packs (units, maps, events, battle backgrounds), and the menu UI shipped inside the app. Checked against the archive.org Global listing (24,653 files).
  - BF Revive's pedestal was not used: it is Brave Frontier art, and the mirror is study-only.
- [x] **Base toggle:** a "Base on / Base off" button beside "Idle animation", remembered in storage (`unit.base`). Off brings back the old shadow look.
- [x] **Seating:** animation frames carry transparent rows under the feet, so units hovered above the base. On load, `seat()` finds each image's lowest visible row on a canvas and pulls the image down by that gap (a `--seat` CSS variable, applied only while the base shows).
- [x] `animatedSprite(anim, still, name, o)` takes `o.under` and `o.extra`. The hand-written Eithne page (3 arguments) is unchanged.
- [x] Checks (Playwright, 375 and 1440 px):
  - Lasswell -Esper of Destruction- on both sides with EX3, back to Normal, base off, then reload (still off).
  - The Brave Shift unit's own page; Dark Fina from 5★ to her NV-only shift; Hunter Rain (no Shift row); Madam (one form).
  - The Phase 13 form test, and the regression routes plus the hand-written page and Offline mode.
  - Result: 0 errors, overflow, broken images or stray text.
- **Errors and fixes:**
  - With the base off, the pulled-down sprite covered the Base button, so it could not be turned back on. The pull-down now applies only while the base shows, and sprites ignore clicks.
  - The Phase 13 test clicked the new Shift row as if it were the Form row. Its selector now targets the Form group.

## Phase 15: units that still floated on their base (2026-12-06): complete
- [x] Reported: some units still floated in Brave Shift mode, e.g. Legendary Hero Sephiroth (207002417).
- **Cause:**
  - Sephiroth's Brave Shift form hovers in the game itself (winged), with only a faint shadow on the ground. The page seated the shadow (opacity ≤ 156) on the base, so the body floated about 30 px above it.
  - The page also measured only the animation's first frame, so frames that reach lower could skew it.
- [x] New `tools/ffbe-ground.py`: for every idle animation and still (6,758 files, 2.5 min), it measures over **all frames** the empty rows under the lowest **solid** pixels. Solid means alpha ≥ 180 after a 3×3 erosion, which drops lone particles. Faint shadows and soft glows are ignored. Output: `tools/cache/unit-ground.json`.
- [x] `ffbe-units.mjs build` writes `animFoot` / `stillFoot` into each form. `seat()` in units.js uses them (pull down by foot × display scale) and keeps the canvas read only for images with no measurement.
- [x] Checked by eye: a contact sheet of 24 Brave Shift units (Sephiroth, Avan, Auron, Jecht, Lasswell, Dark Fina and 18 spread across the list) all stand on the base. The shift, form and regression browser tests: 0 problems.
- **Order:** after new animations, run `ffbe-ground.py` before `ffbe-units.mjs build`.

## Phase 16: bases on the Team Builder (2026-12-06): complete
- [x] Asked for: add the bases to the Team Builder.
- [x] Each party slot (5 plus the friend) draws `unitBase()` under its idle sprite. The glow follows the slot's form: cyan for star forms, orange for NV, violet for Brave Shift. A small base, its face centred on the stage floor, replaces the old shadow.
- [x] Seating: `ffbe-team.mjs` writes `team-units.json → foot`, each animation's empty share under its solid pixels (from `tools/cache/unit-ground.json`), and `shift`, the Brave Shift ids. CSS drops each sprite with `translateY(var(--foot) * 100%)`, so no measuring happens in the page.
- [x] A "Show bases" switch in the party controls. It shares the stored `unit.base` setting with the unit page's Base on/off button, so turning it off in either place turns it off in both.
- [x] Checks (Playwright, 375 and 1440 px, auto-picked party from Every unit):
  - 6 of 6 slots have a base, and every sprite sits 2 px above its base's face centre.
  - Switching off hides them; the unit page then says Base off; switching back on there shows them again on the Team Builder.
  - No errors, stray text or overflow.
- **Errors and fixes:**
  - A scripted edit lost the backslashes in a regex (`/^assets\/units\//`) inside a shell heredoc, so it failed before writing anything. Those edits were redone with the Edit tool.
  - A test-script quoting slip, fixed.

## Phase 17: Campaign page, save import, story units, installable app, publish prep (2026-12-07): complete
- [x] Asked for: a page showing campaign progress, filled by importing a backed-up save; the save also fills My Box and the team slots. Update to the latest Exvius Offline build. Clean out identifying information so the project can go on GitHub, usable on Android, as a web page, or as a Docker image.
- [x] **Exvius Offline:** checked upstream: v0.1.93 (data r39, commit `34d99715`, 2026-11-29) is still the newest release and `main` head, which is the pinned build. Nothing newer to take.
- [x] **Save format** (read from the offline app's `SaveTransferActivity.java`): *Export save* writes a zip with `manifest.json` (`exvius-save-1`), `campaign.json` (the account) and `client/` (login, device, settings).
- [x] **Story and event units:** the units build took only `is_summonable` units, so 136 of a 1,224-copy test roster had no unit (Rain, Lasswell, Argath, Kimahri…). `ffbe-units.mjs` now also takes units with a compendium number: 1,642 → 1,895 units, acquisition "Story / event". Art filled from the dump (253 icons and sprites, 553 form stills, 552 new idle animations, seated by `ffbe-ground.py`). Rebuilt units → offline → extras → team; Exvius Offline now reaches 1,126 units (was 965). The test roster now maps 1,218 of 1,224 copies; the other 6 are forms only Exvius Offline has, and the page lists them.
- [x] `tools/ffbe-save.mjs build` (new, runs last): `data/save-map.json` (3,817 form ids) and `data/campaign.json` (7 story worlds, 4,114 missions with challenge counts; 1,382 event areas, 653 linked to event pages; a dungeon → area map).
- [x] `site/app/save.js` (engine) + `site/games/ffbe/save.js` (reader): zip (central directory + `DecompressionStream`), folder or bare `campaign.json`; drag and drop. Only `manifest.json` and `campaign.json` are unpacked. Stored: a summary only (`<game>:account`), no account id, mail, purchases or client files.
- [x] Campaign page: profile, headline numbers, Up next, story by world with folding areas (missions, challenge pips), events played (banners, links), parties (open in Team Builder) and espers, 28 lifetime records, save details, re-import, forget.
- [x] My Box: `fillFromSave()` (copies tagged `s: 1`, `saveVcs`), so re-importing replaces only the save's copies; grid now draws 120 at a time. Team Builder: opens on the save's active party; a "Your parties in the game" row.
- [x] Installable app: `manifest.webmanifest`, original crystal icon (`site/icons/`), `sw.js` (network-first code/data, cache-first art, offline reading). nginx serves the manifest type.
- [x] Docker: `Dockerfile` + `.dockerignore` (self-contained image, tested on a spare port then removed); compose notes. GitHub: `.gitignore` (caches, saves, zips, client files, env), `.gitattributes`, Pages and GHCR workflows. README: install options, Campaign section, credits and legal.
- [x] Sweep: no personal names, emails, local paths, secrets or personal image metadata in the files a commit would include (dry-run `git add` through a throwaway git dir: 39,577 files, all site, tools code and docs). Private-notes references removed from PROGRESS.md and research/NOTES.md.
- [x] Checks (Playwright 1.49.1 in Docker, 375 and 1440 px): import by zip, folder and bare JSON; a wrong file; re-import (no doubling); forget (with and without the box); Team Builder party load; Box paging; 22 routes × 2 modes × 2 widths (88 loads); service worker offline reload. 0 script errors, failed requests, overflow or stray text.
- **Errors and fixes:**
  - The import read "No file chosen": the input was cleared right after `change`, which empties its live FileList before the async read. The list is now copied first.
  - A `null` printed on the empty page: `replaceChildren` with an array holding null. Parts are now flattened and filtered.
  - The headline story % counted the Japan-only world; it now counts worlds the save can reach.
  - A scripted nginx edit lost a backslash (`\.webmanifest`); fixed by hand.
  - The service worker test needed a secure origin; it ran through a localhost forwarder inside the test container.

## Phase 18: Official / Exvius Offline split, credits, MIT licence, first commit (2026-12-07): complete
- [x] Asked for: the Offline home page says the fan project is active (instead of "servers closed"), kept that way unless the project ends; Offline campaign, units, items and progress kept apart from the Official side; MIT licence; full credits (BF Companion as the basis, Exvius Offline data used from the FFBE Offline repo, fan project, all rights reserved to SQUARE ENIX); a local git repository and first commit.
- [x] Choices (asked): fully split; manual status setting; licence holder "FFBE Companion contributors"; "based on BF Companion" wording (the code was written for FFBE, not forked); the user's own wording for the Exvius Offline credit.
- [x] **Status:** `game.json → offline.status` (`active` / `ended`). The Offline home shows "This fan project is currently active" (green, pulsing dot), and the header badge reads Active; Official keeps "Servers closed" and Archive. `archiveNote()` is off on the Offline side.
- [x] **Separate storage per side:** `offline.box`, `offline.team.last`, `offline.account` (`scoped()` in offline.js). Campaign page, nav link and save import on the Offline side only; Official `#/campaign` offers a switch. A one-time `migrateSplit()` moves earlier imports (tagged copies, saveVcs, account) to the Offline side.
- [x] **Offline sources:** `ffbe-offline.mjs` now also reads explorations, treasure chests, Clash of Wills levels, Fortuna, the login calendar and streak ladder, the Trust Coin shop and free event units: items with offline sources 750 → 1,424; 177 units with non-summon sources (`unit-sources.json`). Reward kinds confirmed against the datamines (10 unit, 20 item, 21 equipment, 22 materia, 27 vision card).
- [x] **Offline pages:** unit pages drop the original dated banners and add "Other ways to get it"; story and event units say they come with the story or an event. Item pages show offline sources plus only the quests, crafting, trust rewards and Vortex-served events (and their shops and rates). Units and Items lists keep every entry, with an "In Exvius Offline" filter and an EO mark.
- [x] **Credits:** About page "Credits and rights" (`game.json → credits`), README banner and Credits section, `NOTICE.md`, `LICENSE` (MIT, scoped to the project's own code and art). Offline meta and build comments use the new wording.
- [x] Checks (Playwright, 375 and 1440 px): migration; Official vs Offline home, badge, nav, Campaign; import keys only on the Offline side; Official box untouched; Offline unit, story-unit and item pages; list filter; credits; Campaign suite (zip, folder, JSON, wrong file, re-import); 88-load regression. 0 problems, 0 script errors.
- **Errors and fixes:** test checks read uppercase-styled text (`innerText` applies `text-transform`) and cut text short; fixed in the tests. Item offline rows were split into two lists with summons first, hiding the useful rows behind a fold; now one list, summons last. A maintainer note showed in the reader-facing status; moved to the README.

## Phase 19: releases with build numbers, Android app, published to GitHub (2026-12-07): complete
- [x] Asked for: a release page with an Android APK, a web build and a Docker image, each with a build number, and build numbers on Docker builds from now on.
- [x] **Version source:** `site/version.json` (`1.0.0`, build 1). `tools/release.mjs patch|minor|major|build|x.y.z` raises the build, sets the date and renames the service-worker cache (`b<build>`). Shown on the About page and the home eyebrow.
- [x] **Android app** (`android/`): a WebView serving the bundled site through `WebViewAssetLoader` (https://appassets.androidplatform.net, so fetch, ES modules and localStorage work), no INTERNET permission, file chooser for save import, a `window.AndroidBridge.saveFile` bridge for My Box export (Downloads/FFBE Companion), back button, external links in the browser. versionCode = build, versionName = version. Local test build (Android SDK 35 image, Gradle 8.10.2): 254 MB, all 39,548 site files inside, JS/JSON/WebP MIME types supported.
- [x] **Release workflow** (`.github/workflows/release.yml`, on tag `v*` or by hand): checks the tag against version.json, builds the web zip, pushes the Docker image to ghcr.io as `<version>`, `build-<n>` and `latest` (amd64 + arm64), saves a `docker load` file, builds and signs the APK from the repository secrets, writes SHA256SUMS, and publishes "FFBE Companion v<version> (build <n>)" with notes from `.github/release-notes.md`. The old tag-only `docker.yml` is folded into it.
- [x] Local Docker builds: `node tools/docker-build.mjs` tags `ffbe-companion:<version>`, `:build-<n>`, `:latest`; the Dockerfile carries VERSION/BUILD labels.
- [x] Signing key: the owner created it with a provided script (his own password) in a private folder outside both the project and repo folders, and added it as secrets `ANDROID_KEYSTORE_BASE64` / `ANDROID_KEYSTORE_PASSWORD`. The agent never handled the key password or the GitHub credential (two attempts to do it automatically were blocked as unsafe, rightly).
- [x] Checks: 88-load route regression 0 problems; version on About and home.
- **Errors and fixes:** the first local APK build ran over 20 minutes reading 39k files through the Windows bind mount; copying the sources into the container first cut it to 3 minutes.

## Phase 20: security review of the APK and safe save imports, v1.0.1 build 2 (2026-12-07)
- [x] Asked for: check the APK for vulnerabilities; make sure files uploaded on the web page are not malicious and are verified saves.
- [x] **APK:** Android lint (only SetJavaScriptEnabled) and MobSF on the published v1.0.0: score 71, with a high for minSdk 24 and warnings for backup, external storage, the JS WebView and an innerHTML sink. Fixed: minSdk 29, allowBackup off plus data-extraction rules, cleartext off, MediaStore-only export, only http/https links leave the app (CATEGORY_BROWSABLE), the bridge answers only the app's own origin and writes size-limited .json only, no geolocation, no mixed content, Safe Browsing on, and the unit-base SVG is parsed with DOMParser instead of innerHTML. MobSF on the rebuild: 81, no permissions, trackers or secrets. What remains is the debug cert (local test build only; releases use the owner's key) and the inherent WebView-JS warning.
- [x] **Uploads:** verified saves only (campaign.json length and SHA-256 must match manifest.json; a bare campaign.json is refused). Zip hardening: magic check, entry cap, size caps, streaming inflate that aborts past the declared or capped size, no encrypted entries or unknown methods, CRC-32 on every entry. Strict field validation in the reader plus an engine-side `cleanAccount()`. My Box import sanitized the same way (`cleanBoxFile`).
- [x] **Web headers:** CSP meta in index.html (GitHub Pages and the app). nginx rewritten so the security headers reach every file: location-level add_header had been dropping the server-level CSP for HTML, JS and JSON. Added X-Frame-Options, frame-ancestors, Permissions-Policy, server_tokens off.
- [x] Tests: 11 crafted uploads (good, bare JSON, same-size tampered, wrong game, bad CRC, honest and lying zip bombs, encrypted flag, random bytes, oversized roster, a checksummed hostile save with HTML and __proto__ keys) plus a folder import and a junk box file: each accepted or refused as expected, no script ran, no prototype pollution. Split tests and the 88-load regression: 0 problems.
- **Errors and fixes:** the heredoc trap again (`/^\d{1,12}$/` lost its backslash in box.js, so every box import was refused); fixed with the editor. Instance ids are 13 digits, so the 12-digit id rule dropped every party member; they now have their own check.
- [x] `SECURITY.md` added; README Security section. Version bumped to v1.0.1 build 2. Committed locally; publishing waits for the owner's approval.

## Phase 21: home tile spacing on narrow phones, Android 15 edge-to-edge, in-app update check, v1.0.2 (2026-12-07)
- [x] Reported on a Galaxy Z Flip 3 (Android 15, One UI 7): a gap at the right of icon rows in portrait. The screenshot showed it was the home page's "Recently viewed" / "Start here" rows: fixed 112 px tiles (a bit wider with Samsung's font size) fitted only two per row on a ~411 px screen. `.start-row` is now an auto-fill grid (`minmax(min(104px, 30%), 1fr)`, 120 px on wide screens): three tiles fill the row at 412 and 360 px, with or without a larger font.
- [x] Android 15 forces edge to edge for apps targeting SDK 35: the WebView now sits in a container padded by the system-bar, cut-out and keyboard insets.
- [x] Update check (`UpdateChecker.java`): on a fresh launch, at most every 6 hours, it asks GitHub `releases/latest` (1 MB cap, 8 s timeouts) and offers Download (the release APK in the browser; https github.com links only), Later or Skip this version. Between checks it reminds from the cached result without a network call. INTERNET is used only for this; the WebView answers every non-local request with a 403. Version compare unit-tested (newer, same, older, junk and oversized tags).
- [x] Release titles now read "FFBE Companion vX.Y.Z" (no build); the home page shows just the version; the About page, file names and the Docker build-N tag keep the build.
- [x] Checks: debug APK builds (lint: only SetJavaScriptEnabled), 88-load regression 0 problems. Not testable here: the insets and the update dialog on a real phone.

## Phase 22: idle and battle sprites, banner cropping, "How to get" tab, plain file names, v1.0.3 (2026-12-07)
- [x] Reported: the unit "idle animation" was really the battle stance (`unit_standby_cgs`); the still sprite is the true idle pose. Wanted: the real idle animation, the battle one kept and labelled, an Animated/Still switch and an Idle/Battle switch.
- [x] The packs hold `unit_idle_cgs` (plus atk, magic_atk, limit_atk, win, move, dying…); 7,207 idle timelines extracted. `ffbe-anim.py` rendered 3,931 idle animations (`assets/units/idle/`, 77 MB) and, with a new `png` output, 3,931 battle stills (first stance frame, `assets/units/battle/`, 34 MB). `ffbe-ground.py` measures `idle/` and `battle/` too; unit forms gain `idle`, `idleFoot`, `battle`, `battleFoot`.
- [x] Unit page: two remembered switches, Animated | Still (`anim.on`) and Idle | Battle (`anim.pose`, idle by default), with fallbacks when a form lacks a file; reduced-motion readers start on the still. Tested all four, plus reload persistence.
- [x] Summon art comes in 8:3, 4:1 and 1.6:1, and was cropped to 8:3 with cover. Now lists keep an 8:3 frame with the whole picture inside (contain), and "How to get" rows show each banner at its own shape: 48 banners checked in both modes and orientations, 0 cropped.
- [x] Offline unit tab "Offline banners" and section "In Exvius Offline" are now "How to get", as on the Official side.
- [x] Release file names drop the build (`ffbe-companion-v1.0.3.apk`); the build stays in the app, its versionCode and the Docker build-N tag.
- [x] Rebuilt ground → units → offline → extras → team → save. 88-load regression and split tests: 0 problems. Site now 412 MB.

## Phase 23: Account page with tabs, parties on the game's stands, in-app updates, v1.0.4 (2026-12-07)
- [x] Reported: the update prompt did not appear. Likely cause: the first launch of v1.0.2 checked before v1.0.3 existed, and for the next 6 hours launches reused that answer. Now: launch checks at most hourly, plus a *Check for updates* button that always asks GitHub.
- [x] In-app install: Install downloads the release APK with DownloadManager into the app's own files, checks its SHA-256 against the release's SHA256SUMS.txt, and opens Android's installer through a FileProvider (REQUEST_INSTALL_PACKAGES; Android asks once). States reach the page as `app-update` events; the bridge answers only the app's own origin.
- [x] Campaign renamed **Account** (`#/campaign` still works): a profile header with 4 built-in icons (Rain, Lasswell, Vivi, Sora; `game.json → save.icons`) and tabs: Party (default), Story, Events, Records, Save & updates (save upload, then Updates).
- [x] Party tab: each member's idle animation at its exact form (the save's form id is now kept as `fid`), standing on the game's rarity stand (1★–7★, NV, NV+), over the game's party background, with a remembered Background on/off.
- [x] Game UI art found: the stands are `image/ui/unit/unit_charastand.png/.plist` (a TexturePacker atlas) and the background is `unit_partybg_unitonly.png`, both in `Ver172_resources_common_tutorial.cpk` from Exvius Offline's data pack 006. Read through HTTP range requests (the zip index, then just that member) instead of downloading 1.4 GB. `tools/ffbe-stands.py` cuts 44 frames into `assets/ui/stands/` (853 KB).
- [x] Missing party members: NV+ ids `<family>27` that the datamines lack (Legendary Hero Sephiroth, Young Hero Zack, Fei) now map to the NV unit as NV+, and Japan-server ids named in nv_vision_cards.json map by name (SeeD Elite Squall 810001007/27 → 208002907): 328 aliases. A re-import is needed to pick them up (the Save tab says so).
- [x] Checks: Account tabs, parties (all members at the right form and stand), icon picker, the old link, the update card through every state with a stand-in bridge, the 88-load regression and the split tests: 0 problems. The app compiles; lint shows only SetJavaScriptEnabled. Not testable here: the real download and install on a phone.

## Phase 24: unit-page stands, Back button, Account in the header, My units, v1.0.5 (2026-12-08)
- [x] Unit pages stand on the game's rarity stands (`unitStand(label)`, follows the Form switch; Base on/off still works). The Team Builder keeps the drawn bases.
- [x] Back: a Back button above every page but Home. A sessionStorage trail of in-app addresses (kept in step when pages rewrite their address with replaceState) makes Back return to the page you came from, scrolled where you were; opened from a link, Back goes to the list (unit → Units, item → Items…).
- [x] Account moved to the header (Offline side): the chosen profile icon at the top right with a menu of its sections; removed from the nav. It fits at 360, 412 and 1300 px.
- [x] My units (Account tab, separate from the database): the save reader now keeps each copy (instance id, form id, level, LB level, EX, trust, pots, doors, equipment, materia, Brave Shift set, vision card from user_vc_id, upgrades from exvius_sublimation, favourite) and each party slot's esper (beast_decks). The page shows a searchable, sortable list and a page per copy: stand and idle sprite, tags, trust, stats (form base at max + pots (yours / max) + doors + EX bonuses), gear with item links, vision card, esper and named upgrades. `ffbe-save.mjs` writes `save-map.json → up` (10,120 upgrade skills; the step counts along the old → new chain, e.g. Darkra +3).
- [x] Checks: header menu, My units (1,221 copies), Eithne's page, Back with scroll, party → unit → Back, stands on unit pages; regression 88/0, split and account suites: 0 problems.
- **Errors and fixes:** the shell heredoc dropped regex backslashes again (`/^\d{1,12}$/`), so the page-side patches were run from script files. Upgrade steps first came out wrong (ranked across all units); they now count along each skill's own chain.

## Phase 25: floating idle stills, no build number on screen, Later button, v1.0.6 (2026-12-08)
- [x] Reported after the in-app update to v1.0.5 worked: idle stills floated when switching Animated → Still. Cause: the still loads with the page, but `seat()` only listened for 'load', which had already fired by the time Still was chosen, so it was never seated. `seat()` now seats an already-loaded image straight away.
- [x] The build number no longer shows on screen (About page, Updates card, version label); it stays in version.json, the APK versionCode and the Docker build-N tag.
- [x] The Updates card's Later is a proper button (gold Install update, ghost Later).
- [x] Checks: still seating on 5 units, About and Updates text, regression 88/0, split and account suites, header at 360/412/1300: 0 problems.

## Phase 26: what's new on every update, Later and Forget buttons, app pop-ups, Events and Expeditions icons, v1.0.7 (2026-12-08)
- [x] Asked for: bullet points of the changes when an update is offered and after it installs; Later styled like Install update; the Forget pop-ups in line with the update prompt; proper buttons for the two Forget actions with better wording; good icons for Events and Expeditions; release notes on GitHub as just the change bullets plus the install table.
- [x] **One list of changes:** `site/changelog.json` (newest first; backfilled to v1.0.0). `tools/release.mjs` refuses to bump to a version without an entry. `release.yml` writes that version's bullets under "What's new" in the release notes (template `.github/release-notes.md`: no intro or disclaimer any more, the table kept); GitHub's auto notes are off.
- [x] **Android:** `UpdateChecker` reads the "What's new" bullets from the release body (`notes()`, max 20 × 300 chars, markdown stripped), keeps them with the offer, shows them in the Update available prompt and sends them to the page as `notes`. New bridge call `ask(id, title, message, yes, no)` opens the same DeviceDefault dialog as the update prompt and answers with an `app-ask` event; `onJsAlert` / `onJsConfirm` use it too (no more "The page at … says").
- [x] **Page:** `ask()` in core.js (native dialog in the app, a styled `<dialog class="dlg">` elsewhere). The Updates card shows the waiting version's notes, then "What's new in v<this>" and folded earlier versions. `whatsNew()` (save.js, run at start) pops up this version's changes once after an update (key `<game>:seenVersion`; a first visit shows nothing; an older install without the key counts as an update). Later is `btn sm gold`, same size as Install update.
- [x] Save tab: Forget this save / Forget save and remove its units are `btn sm` like Import a newer save, and ask through `ask()` with clear titles; Empty box (My Box) too.
- [x] **Icons:** `tools/ffbe-navicons.py` cuts the Vortex swirl (quest_ext3 `sp_dungeon_icon1`) and the Expedition compass (mypage_ext2 `mypage_expedition3`) from the Exvius Offline packs already in tools/cache, dropping the drawn words: `assets/img/nav-events.webp`, `nav-expeditions.webp`, used in the nav and the home cards.
- [x] Checks: Playwright suite (what's new once / not on first visit / Escape; nav icons in the More sheet and desktop nav; forget buttons, pop-ups, Cancel and Forget with the test save; update card notes, Later = Install style and width; Android stand-in bridge ask) 30/30; 36-load route sweep in both modes 0 problems; Android compileRelease + lint (only SetJavaScriptEnabled); release-notes parser tested in Java.
- **Errors and fixes:** the shell ate backslashes again (sed `’` became `2019`, and a heredoc test file); fixed with the editor. An inline `//` comment swallowed the rest of a one-line `try … catch`. First visits showed the pop-up because `split.v1` is written on every first load; it no longer counts as earlier use.

## Phase 27: app-styled pop-ups, Back button, tap-to-attack, compact portrait header, v1.0.8 (2026-12-08)
- [x] Reported on the phone after updating to v1.0.7: the what's-new pop-up was Android's dialog (wanted: the app's own style) and a tap outside it closed it. Asked for: tap a unit (animated) to play its basic attack, one at a time; a smaller Official/Offline toggle in portrait so the search box is visible, sized for any Android width; then publish.
- [x] **Pop-ups:** `choose()` / `ask()` (core.js) always draw the app's `<dialog>`; a tap outside does nothing; Escape or Back gives "no"; pop-ups queue one at a time. The launch "Update available" prompt is now drawn by the page too: `UpdateChecker.offer()` holds it, the bridge's `takePrompt()` hands it over once, `skipUpdate()` skips; a skipped version is no longer offered from the cached check either (it was before). Three-button pop-ups put the gold button across the top. The bridge's `ask` is gone. `whatsNew()` runs first and the update prompt after it.
- [x] **Back button:** `MainActivity.onBackPressed` asks `window.appBack()` first, which closes the top pop-up, the More sheet or the Account menu; only then does Back go to the previous page.
- [x] **Tap to attack:** `tools/ffbe-attack.py` (all cores) renders `unit_atk_cgs` for all 3,931 forms with idle/battle animations into `assets/units/atk/` (lossy q50, 167 MB; lossless was 3x larger) and `data/unit-atk.json` (length, plus the attack canvas's offset from the idle and battle canvases). `animatedSprite()` plays it once from a fresh blob URL over the hidden figure, ignores taps until it ends (+150 ms), stops on any switch; a "Tap the unit to attack" hint shows while animated.
- [x] **Header in portrait** (≤560 px portrait, or ≤420 px): Official over Offline stacked (tap areas kept), logo, account button and gaps sized by `clamp()` with the screen width, "Companion" label hidden; the header search has a magnifier and says just "Search" when narrow (ResizeObserver). Search width at 360 px: Official 182 → 216, Offline 124 → 159 (before the stack: 124).
- [x] Checks: suite 40+ checks (pop-up not closed by outside taps, Back, update prompt Install / Skip / Later, order with what's new; attack on 2 units × idle/battle: one at a time, figure hidden, returns after its length, again afterwards, Still stops it), header at 320–480 px both sides without overflow, 36-load sweep, Android compile + lint (only SetJavaScriptEnabled).
- **Errors and fixes:** the shell ate a regex's backslashes again (units.js), fixed in the editor. The update prompt opened before the what's-new pop-up (that one waits on two fetches); it now starts after. The single-process render would have taken ~2 hours; with a process pool it took minutes.

## Phase 28: idle animation by default, brighter Expeditions icon, My Box copies with their own level, stats and gear (2026-12-08, not released)
- [x] Asked for: units on their idle animation on a fresh start or install; a brighter Expeditions icon; each My Box unit with its own stats, level, star and equipment when selected. No release yet (more fixes and features to come); the v1.0.9 bullets are already at the top of site/changelog.json (its date is left empty: set it by hand on release day, release.mjs only dates version.json).
- [x] **Idle by default:** the defaults were already Animated + Idle, but a phone set to reduce animations (Samsung "Remove animations") started on the still. Reduced motion no longer forces the still on unit pages, Account parties or Team Builder slots; a chosen Still (`anim.on` false) is still remembered.
- [x] **Expeditions icon:** the compass measured mean brightness 54 against 106-170 for the other nav icons. `tools/ffbe-navicons.py` now lifts it (gamma 0.5, colour 1.25, contrast 1.08) to 110 and writes `nav-expeditions-2.webp` (a new name, so browsers holding the old file for 7 days fetch it); game.json points at it, the old file is deleted.
- [x] **My Box copy page** (`#/box/<uid>?copy=<n>`, new `app/boxunit.js`, in sw.js's list): the copy's form animated on its stand (same switches and tap-to-attack), copy chips and "+ Add a copy", Star and EX chips, Level (minus, number, plus, Max), a stats table (base at the level + pots + doors + EX + the flat stats of the equipment = total), Max pots / No pots, equipment slots 1-6 and materia slots (the form's ability-slot count) with an item picker (the app's dialog, search, only types the unit can wear, Empty slot / Cancel), Remove this copy (asks first), and links to the database page and the save's copy page.
- [x] **Rules in game.json -> box:** level caps (4★ 60, 5★ 80, NV 120 and NV+ 130 seen in the test save; 1★ 15, 2★ 30, 3★ 40, 6★ 100, 7★ 120 are the game's usual caps), the six equipment slots with their types, and the notes shown under the stats (between level 1 and max the base is a straight-line estimate; percentage passives are not added).
- [x] **Box data:** a copy may carry lv (absent = max), lb, pots, doors, eq, mat, fid, iid. A save import now fills copies from `acc.owned` (each copy's own level, pots, doors, gear, materia). `upgradeSaveCopies()` gives boxes imported before this the same details, matching copies per unit in roster order (only when the counts and stars line up). Box files from Export keep the details, cleaned by `cleanDetails()` (whole numbers in range, digit ids only).
- [x] My Box tiles are links to the copy page; the unit page's box editor links each copy to it. The box editor and the Team Builder's unit sheet and picker no longer close on a tap outside (the sheet gained a Close button); `window.appBack()` now closes any open dialog.
- [x] Checks: 42 Playwright checks (reduced-motion fresh start, Still remembered, new icon loads and the old is not requested, level / pots / weapon / materia change the stats and save, picker shows only Rain's weapon types, outside taps ignored, Escape cancels, star change clamps the level, add and remove copies, cleaned box-file import, save import gives all 1,221 copies their level, old-box upgrade, save gear lands on the right copy), overflow scan at 320 / 360 / 412 / 1440 px on the new page and picker, Back returns to My Box, 36-load route sweep: 0 problems, 0 script errors.
- Note: the owner's test save has no equipment or materia on any unit (every slot "0"), so gear from a save was tested by adding a weapon to one saved copy.

## Phase 29: unit tags (blue mages and more), element tags (2026-12-08, not released)
- [x] Asked for: unit tags, starting with a way to find blue mages (a user asked), plus other helpful tags, and element tags.
- [x] **`tools/ffbe-kit.mjs`** (node:22-alpine; runs after units and team: items → units → offline → extras → team → kit → save). Reads every built unit file (abilities, limit bursts, enhancements across all forms) and the datamines' `magic_affinity` ([white, black, green, blue] levels per entry) plus `skills_magic.json` (each spell's school).
  - Index `units.json`: `elements` now holds the element ids the unit deals damage with (was always empty), and a new `kit` field of numbers into a top-level `kitTags` list ("group|value"), keeping the index at 518 KB (was 388).
  - Each `units/<id>.json` gets `kit`: { magic: { School: level }, elements, imbue, imperil, killers: [[race, %]], traits }.
  - Counts (1,895 units, 109 tags): Blue Mage 21, White 587, Black 675, Green 604; Fire 520 … Water 263; Dual Wield 433, Dualcast 369, Triplecast 805 (late units' "3-cast of innate ability skills"), Evoker 143, Provoke 263, Evasion 273, Counter 415, Guts 409, Auto-Revive 152, Raise 248, Cleanse 233, Hybrid Attacker 80, Brave Shift 968; imbues, imperils, 12 killer races, 39 chain families, 25 equipment types.
  - The 21 blue mages: Blue Mage Fina (5★, NV), Strago, Quistis (5★, NV ×2), Quina (5★, NV ×2), Kimahri (5★, NV ×2), Traitor Celes NV ×2, Black Phoenix Blade Hyoh NV, Light that Weaves Bonds Fina NV, Shoreline Fina & Daisy NV ×2, Rain & Fina NV, Sakura & Ayaka, High Summoner Braska NV.
- [x] **Units list:** filter groups Element (with icons), Magic, Abilities, Imbues, Imperils, Killer, Chain family, Can equip; element icons under each tile's name; the filter box also matches roles and tags ("blue mage", "dual wield"); `#/units?magic=Blue%20Mage`, `?element=Fire`, `?role=Healer`, `?equip=Katana` open it filtered.
- [x] **Unit page:** element and magic tags (with the magic level) in the header; a Tags box at the top of Kit (Deals, Magic, Abilities, Imbues, Imperils, Killer with %, Chain family); role chips and Equipment types are links too. Header search words include magic schools and abilities.
- [x] Checks: 33 Playwright checks (21 blue mages by link, by filter box and by header search; Fire 520 and Fire + Dual Wield 124 match the index; every new filter group has choices; Strago's and Rain's tags; tag, role and equipment links open the right list; no overflow at 320 / 412 / 1440 px), 36-load sweep: 0 problems, 0 script errors.
- **Errors and fixes:** the tag chips rendered with their icons above the text: `.ktag` was already the event-kind label class (display: inline-block), so the new chips are `.kittag`. The first Cleanse and Raise patterns missed the game's wording ("Cure all status effects…", "Revive target from KO") and found 5 units; fixed to 233 and 248. The index's `elements` must hold game.json ids (fire), not labels (Fire): older views build CSS variables from them.

## Phase 30: "Blue Magic" wording, Offline "other ways to get" rows on phones (2026-12-08, not released)
- [x] Asked for: the game's own wording instead of "Blue Mage" (searching "blue mage" must still work), and the spacing of the Free unit / Shop rows in Exvius Offline's "Other ways to get" on phones in portrait.
- [x] Magic tags now read "Blue Magic", "White Magic"… with the unit's level (the datamine's magic_affinity is a level per magic type; "school" was only my word for it). `ffbe-kit.mjs` writes `magic|<Type> Magic`; the Units filter box and the header search also answer to "<type> mage"; old `?magic=Blue%20Mage` links and saved filters are mapped to the new tag.
- [x] Offline rows (`offline.js moreRows`, unit and item pages): the label ("FREE UNIT", "SHOP") was squeezed until it broke mid-word ("SHO / P", because `.xrow .ilink span` has overflow-wrap: anywhere) while the detail kept `white-space: nowrap`. Now `.xrow.more` puts label and place on the first line and the detail under them (on the right again from 700 px), and no `.xt` label in any row breaks mid-word.
- [x] Checks: 38 Playwright checks (tag tests on the new wording, old link and "blue mage" searches, Offline labels on one line at 320 and 412 px, no overflow), 36-load sweep: 0 problems. The overflow scan now skips screen-reader-only text (`.sr`), which had flagged a hidden table caption although the page didn't scroll sideways.

## Phase 31: a cleaner Units filter, each unit listed once (2026-12-08, not released; filter waiting for the owner's review)
- [x] Asked for: a much cleaner, more manageable filter on the Units list (he will review it), and the Brave Shift duplicates removed: keep the base unit, and use the page's existing Normal / Brave Shift switch.
- [x] **Filter sheet** (`filterSheet()` in views.js, used by the Units list only so far; other lists keep `filterPanel` until he decides):
  - The page shows the search box, a Filters button with a count badge and a Sort menu (Newest first, Name A–Z, Highest rarity; remembered). On phones (≤480 px) the search box has its own row, with Filters and Sort under it.
  - Active filters sit under the bar as removable chips ("ELEMENT Fire ×"), with Clear all when two or more are on.
  - The sheet (a bottom sheet on phones, a 440 px drawer from the right at 760 px+) groups the filters under Unit (rarity, server, release or In Exvius Offline, game), Role and kit (role, magic, abilities), Elements (element, imbues, imperils), Killers and gear (killer, chain family, can equip). Each group folds and says what it is set to ("Any" or the value); set groups start open; groups with more than 16 choices get their own search box (Game: 58). Changes apply at once and the footer says "Show N units"; only its buttons, Escape or Back close it.
- [x] **Each unit once:** `ffbe-kit.mjs` writes `units.json → shiftOf` (485 Brave Shift forms → their unit) and merges each unit's Brave Shift kit into its tags (following Duran's and Angela's base → shift → shift chain). The Units list (now 1,410 units), the header search, the home count, My Box's add search and the Team Builder's "Every unit" pool leave the forms out. `#/unit/<shift form>` opens `#/unit/<unit>?shift=1` with the switch on Brave Shift. Their files and pages stay. Tag counts are now of listed units (Blue Magic 15).
- [x] Checks: 45 Playwright checks (1,410 units and Dark Fina listed once each, shift address → unit page on Brave Shift and back, sheet headings / folding / Any / live footer count / Game search / outside tap ignored / Show / badge / active chip removal / Back / Fire + Dual Wield 95 / Clear all / sort and its memory / header search and team picker free of shift forms / layout at 320, 360, 412, 1440 px / no stray "null"), 36-load sweep: 0 problems.
- **Errors and fixes:** the active-filter row and the count line printed "null" (replaceChildren again); found in a screenshot, so the test now looks for stray "null" text. At 320–360 px the search box shrank to 43–83 px beside the button and menu; it now takes its own row on phones.

## Phase 32: the filter sheet on every list, a Lapis icon, a page background (2026-12-08, not released; background waiting for the owner's pick)
- [x] Asked for: the new filter on the other lists; a Lapis icon on the Account page like Gil's; a not-too-distracting page background, shown as an example first.
- [x] **Filter sheet everywhere:** Items (two headings: Item, Where it comes from; picking a kind drops a category it doesn't have), Events, Shops, Summon banners, Vision Cards, Expeditions, My Box, Exvius Offline banners and events now use `filterSheet()`; the old `filterPanel` is no longer used by any page (kept in views.js). `filterSheet` gained: a plain list of groups (one untitled section), `onChange(key)`, and `inline: true` groups shown as a menu in the bar (`fp.menus`): the Offline banners' Season, which works like the app's own dropdown (its "All" is the empty option). Count lines just count now; what is on shows as the removable chips. Applied with an exact-replacement script (fails if any expected text is missing): 44 edits over 7 files.
- [x] **Lapis icon:** the game's own `image/icon/icon_lapis.png` (Ver172_resources_common_tutorial.cpk; the "Lapis" frames in the quest atlas are the airship, not the currency) cropped to the gem as `assets/img/lapis-icon.webp` (64 px) by `tools/ffbe-navicons.py`; `game.json currency.premium.icon` points at it (was a blurry 16 px wiki image), and the Account profile shows it beside the Lapis count, as Gil already was.
- [x] **Background (example):** the game's full-screen menu backgrounds were extracted (common, mission, memory, warehouse, gacha cosmos, login…). Default: `common_bg_rtgrank_x` (a soft starry blue) as `bg-stars.webp`, darkened in theme.css; second candidate `mission_bg` (a blue crystal hall) as `bg-hall.webp`. Preview: add `?bg=hall`, `?bg=none` or `?bg=stars` before the `#` (remembered, main.js). Screenshots in Downloads/FFBE background examples.
- **Found while doing it:** the page backdrop had never shown. `body` and `html` both painted `--bg`, and body's colour sits above `body::before` (z-index -1), so the old gradient was hidden too. theme.css now makes body transparent and keeps the colour on html.
- [x] Checks: 81 Playwright checks (every list at 360 px: Filters button, sheet, a choice, one active chip, footer count = list count, no stray null, no overflow, chip removal restores the count; Items kind/category; Offline Season menu and All; Account Gil and Lapis icons after a save import; each background loads), the preview switch, 36-load sweep: 0 problems.

## Phase 33: stars background kept, any unit as the profile icon (2026-12-08, not released)
- [x] The owner chose the starry background. Removed the crystal hall (`bg-hall.webp`, its source PNG and CSS), the `?bg=` preview in main.js (its stored choice is cleared once) and the `none` option; `ffbe-navicons.py` builds only `bg-stars.webp`.
- [x] Asked for: every character selectable as the Account profile icon, with the 5 most recent icons visible and a search bar for the rest.
  - The picker (tap the avatar) shows "Recently used" (5, newest first; filled with the built-in Rain, Lasswell, Vivi, Sora at first) and "Any unit": a search over every listed unit (`unitIndex().listed`, so no Brave Shift forms), up to 24 results. Each option shows the icon, the name (two lines, then …) and its rarity (and · JP), since several units share a name.
  - Stored as `offline.account.icon` and `offline.account.iconRecent` (up to 5 ids). The header's account button accepts any unit now (it used to accept only the built-in icons).
- [x] Checks: 20 Playwright checks (stars only and the hall never requested; picker closed at first; 4 built-ins at first; search "cloud"; a pick updates the avatar and header button; six picks keep the last five newest first; the recent row shows them in order; a Brave Shift-only name isn't offered; "No unit matches"; kept on other pages and after a reload; fits 320 / 360 / 412 / 1440 px; no stray null), 36-load sweep: 0 problems.
- **Errors and fixes:** long names (nowrap) widened their grid cells past the screen at 320–412 px: the options now have `min-width: 0` and names wrap to two lines before the …. My first local helper was named `choose`, shadowing core.js's pop-up `choose()`; renamed `pickIcon`.

## Phase 34: a user's feedback (2026-12-08, not released)
Feedback from a player using the website, passed on by the owner, who asked to fix what needs fixing, test it, and remove the Back buttons on web and Android.
- [x] **Lost Nation units not imported** (12 copies, ids 892000044, 891000010, 891000008, 891000001, 891000024, 892000004, 891000002): Exvius Offline gives late Japan units its own ids (891…/892…). Its banner files say which original unit each one stands for (`published_pickup_bindings`: unit_id → source_unit_id, 14 pairs, e.g. 891000008 → 100045607 KOG -Revenge of the Lost Nation-). `ffbe-save.mjs` now adds those to `save-map.json`, plus id + 1 as the same unit's NV+ (inferred: every bound id is even, and odd ids are never in a binding or a pool, as awakenings never are), so the reporter's 891000001 is Rain -Revenge of the Lost Nation- NV+. 342 → 356 aliases. 6 of the 7 reported ids now map; 891000010 has no binding and isn't in any public Exvius Offline file (the app generates such ids when it installs), so it stays "not in this companion". The owner's own test save: 3 unknown copies → 1 (891000006). Downloaded the 374 summon files and 49 content files of the pinned commit that weren't cached, to search them.
- [x] **Always "Rain's account":** the reader took the game's `identity.handle_name` first; it now takes the save's profile name from the export (`manifest.profile_name`, then `source_slot`), then the handle. Plus a Rename link on the Account page (`offline.account.name`; empty = the save's name).
- [x] **"Azure perl":** the home page's search example was misspelled on purpose to show typo tolerance; it now reads "azure pearl".
- [x] **Leader skill in the Team Builder:** a new "Leader skill" section (and jump link): pick the leader among the party (★ marks members with one; only NV forms have one; default: the first with a skill; saved as `ld` in the address), its leader skill, and a table of who gets each stat bonus ("Increase ATK and MAG (100%) to all FFVIII allies"): a series is checked by the unit's game, an element by the elements it deals (an estimate), other groups (Clash of Wills, The Gathering, CW roles…) say "Can't tell". Auto-pick and the fit score don't count leader skills yet.
- [x] **Back button removed** (main.js; web and Android share it). The trail stays, so the phone's or browser's Back still restores the scroll position. Android's own Back already goes through `appBack()` and the WebView history.
- [x] **My Box quick access:** Import a game save (Offline), Build a team, Export box, Import box file and Empty box are one row at the top; the bottom "Keep a copy" section keeps only the explanation.
- [x] **Version shown:** a footer at the end of every page: "FFBE Companion v1.0.8 · website" (or "· Android app"), the data date and About, from version.json.
- [x] Checks: 30 Playwright checks for these (no Back button and the footer on 7 routes, browser Back restores the scroll, Android footer, Lost Nation copies in the box and only 891000006 unknown, the export's profile name, Rename and reset, box actions above the grid and Export still downloading, leader section for Zell (FFVIII allies) and Dark Fina (Dark allies), leader choice in the address, layout 320 / 412 / 1440, no stray null), the earlier suites (t109, t112, t114 pass; t113's two checks of the removed plain background now fail as intended), 36-load sweep: 0 problems.
- **Errors and fixes:** `cfg()` in team.js is the Team Builder's settings, not the game's, so the element list was empty and every member read "Can't tell"; now `G.cfg.elements`. A test clicked a tile Playwright first scrolled to, which moved the remembered scroll position (a test mistake, not the app).

## Phase 35: My Box action bar that follows the scroll, Empty box as its own button; v1.0.9 released (2026-12-08)
- [x] Asked for: Import a game save, Build a team, Export box and Import box file to follow the screen as it scrolls; Empty box as its own button with an "are you sure" pop-up; a good fit in phone portrait; then push.
- [x] The action row is sticky under the header (the box's own search bar no longer sticks, so the two never pile up). Empty box is a separate red button at the end; it asks "Empty your whole box?", naming how many units, copies and vision cards would go and that it can't be undone, with "Yes, empty my box" / Cancel (only buttons, Escape or Back close it; an empty box isn't asked about). Phones in portrait (≤560 px portrait or ≤480 px): one row of five compact buttons with short labels (Game save · Team · Export · Import · Empty), widths following the labels so nothing is squeezed at 320 px.
- [x] Checks: 39 Playwright checks at 320×700, 360×780, 412×900, 800×380 landscape and 1440×900 (five buttons, all on screen, one row, still under the header after scrolling 2,500 px, no overflow; the warning's counts, outside tap / Cancel / Escape keep the box, Yes empties it, Team / Game save / Export still work), 36-load sweep: 0 problems.
- [x] **Released v1.0.9 (build 10):** changelog dated, `release.mjs patch`, privacy sweep (five mentions of the owner's name in PROGRESS.md and two code comments replaced; no emails or local paths), copied to the repo folder, nothing new upstream, committed 7cf68253, pushed main and tag v1.0.9.

## Phase 36: the last unknown Exvius Offline id identified (2026-12-08, not released: v1.0.10 bullets written, version not bumped)
- [x] Asked for: one more try at the reported id 891000010.
- [x] Not in any public Exvius Offline repo file nor in its APK (40 MB, client only). Its data packs (32 packs, about 21 GB) were listed without downloading them: `tools/remote-zip.py` reads each zip's index by HTTP range requests. Pack "trust-reward-ids-r39" holds the decoded unit table `static/mst_decoded/F_UNIT_MST.ndjson` (5 MB), now fetched to `tools/cache/offline/packs/F_UNIT_MST-r39.ndjson` (command in README).
- [x] It names all 58 of Exvius Offline's own ids. Columns used: `3HriTp6B` id, `G4L0YIB2` English name, `woghJa61` the id it awakens from (itself for an NV), `I3SKJ4q0` "1" for a Brave Shift form. 891000010 = KOG -Revenge of the Lost Nation- **NV+** (awakens from 891000008); 891000009 = KOG's Brave Shift NV; 891000006 = Ashal. The stats match the Japanese datamine's KOG entries (NV 5,177 HP, NV+ 5,695).
- [x] **Correction:** Phase 34's inferred rule "id + 1 = NV+" was wrong for units with a Brave Shift (there id + 1 is the shift form). `ffbe-save.mjs` now maps every own id from the table (name matched to the unit here, Brave Shift side by `units.json → shiftOf`, NV+ when it awakens from another id): 52 of 58 matched; the banner bindings remain for NV ids.
- [x] Checks: the owner's save imports all 1,224 copies with nothing unknown (Ashal, Rain and Terra of the Lost Nation group included); 36-load sweep 0 problems.

## Phase 37: one uniform "How to get" on every page (2026-12-08, not released)
- [x] Asked for: fix the How to get tabs on all pages (items still said "Offline"), tidy them, show the shop or event banner on each source with a link to its page, and make every page uniform with the important information (units).
- [x] **Shared pieces:** `getCard()`, `plateArt()`, `getGroup()` in views.js (a label plate, server pill, picture, title linking to the page, details, pills); `shopCards()` and `eventCards()` in events.js (a shop's event banner, else the event's, else its currency on a plate; links to the shop page or the currency's item page; the price with the currency icon; "How to earn …"; no fake limits).
- [x] **Item pages:** one `#how` "How to get" section (tab "How to get" on both sides) with groups: on the Offline side the offline app's Summons, Shops, Bundles and Other ways (`O.itemGroups`), then Exchange shops, Events, Published drop rates, Quest rewards, Crafting, Trust rewards (unit picture, linked) and Other sources (wiki). Replaces nine sections and the "In Exvius Offline" list, whose long shop names printed one letter per line, showed "limit 2147483647" and a Japanese currency name.
- [x] **Unit pages:** Official shops use the shared shop cards (they had no picture). Offline: one "How to get" with Summons and Other ways as cards (`moreCards`: offline shops link to their currency's shop or item page; events named in a row link to the event); "Offline odds" is now "Odds".
- [x] **Vision cards:** unit awakenings as unit cards, shops as shop cards, then quest rewards and wiki notes. **Espers:** the dungeon as a card with the esper's picture, then notes. The Azure Pearl hand-written section uses the same picture rules; its "Dark Visions - The Advent of Chaos" entry now links to the series' first run.
- [x] Layout: two cards per row from 760 px; banner-less plates are shorter strips; long currency names wrap inside their pill (a 360 px page overflowed on "NV Awakenable 5★ Exchange Ticket (A Destined Duty)"); prices never split mid-number.
- [x] Checks: 160 page loads (19 items, 12 units, 6 vision cards, 3 espers × both sides × 360 / 1440 px), 2,168 cards: exactly one "How to get", no Offline-titled section or tab, every shop / summon / event card has a picture and a link (an offline shop that records no currency says so), no stray null / undefined / NaN, no overflow, no script errors; 36-load sweep: 0 problems.

## Phase 38: home, offline event pages, pop-ups at the top, save refresh, Android updates (2026-12-08, not released)
- [x] **Home:** the page cards (`.tools`, `toolCard`) are removed; the side bar / bottom bar has the pages. homeView loads only units and items now.
- [x] **Offline events without a wiki page (241, e.g. Glaive Castle - Exploration, area 764):** new page `#/event/eo-<area>` (`O.eoEventView`, routed in main.js; an area that has a wiki event redirects to it). Banner: the offline app's Vortex art `native/en/sd/area/event_<area>.png`, found in the data packs' zip index (`tools/cache/offline/packs-index.json`) and fetched with the new `tools/remote-zip.py getmany` (119 of 241 exist), converted to WebP in `site/games/ffbe/assets/offline/events/` (4.6 MB). `ffbe-offline.mjs build` adds `art`, `items` and `units` (from the offline item / unit sources whose "where" names the event) and `source` to key-less events. `moreCards` links an offline-only event name to its page with its banner; the Offline events list links every card. The "Banner art" filter is removed.
- [x] **Pop-ups open at their top:** `HTMLDialogElement.prototype.showModal` is wrapped once (core.js): focus goes to the dialog itself (tabindex -1, preventScroll) and every scrolled part is reset (now and next frame). Cause: showModal focused the gold autofocus button at the bottom of a long pop-up, scrolling it there. `choose()` no longer sets autofocus.
- [x] **Save refresh after updates:** import keeps the two save files (campaign.json, manifest.json) in IndexedDB `ffbe-save` (store `files`, key `offline`); the account records `reader` (`version+build|dataAsOf`). `refreshSave()` (boot and every route change, once per run, Offline side only) re-reads the kept files when `reader` differs, through `applySave(files, prev)`. `fillFromSave(units, vcs, prevOwned)` keeps hand edits by a three-way compare per save copy (matched by `iid`): a field whose box value differs from what the previous read gave is kept; everything else comes from the new read. importedAt and the chosen Team Builder party stay. Forget save deletes the kept files.
- [x] **Android updates (UpdateChecker rewritten):** checks on onResume (at most every 10 min, else re-offers the known update), every 30 min while open, and on Check for updates; the pop-up once per version per app run (static). The download is remembered in prefs (`dlId`, `dlTag`, `dlUrl`, `dlSha`, `dlOk`) and looked at again on every resume, so sleep / screen rebuild / app close no longer lose it. Complete = DownloadManager SUCCESSFUL, file size = total, SHA-256 = SHA256SUMS.txt (hash fetched once, then remembered; `dlOk` = size:mtime of the checked file). States `paused`, `ready` (Install update / Delete download), `interrupted` (Download again / Delete download), each offered as a pop-up once per run. Install on a ready file opens the installer without downloading again; leaving the app turns auto-install off. `cleanUp()` on every start deletes the download once its version is running, and any stray .apk. Bridge: `deleteUpdate()`, `retryUpdate()`. MainActivity: `updates.start()`, onResume / onPause.
- [x] Checks (t120, 360 / 1280 px): home has no page cards on both sides; Candy → Glaive Castle card with banner → its page (banner loads, Candy ×500 among rewards); offline events: no banner-art filter, Glaive card links, no dead cards; What's new, Update available, Update downloaded and Download interrupted pop-ups start at their top with the right buttons (pretend AndroidBridge), and the Updates card shows the right buttons per state; save refresh: files kept, re-read after a version change, same 1,224 copies, a hand-changed level kept, a wrongly-read form corrected, not re-read again, Forget save deletes the files. t119 (160 pages, 2,168 cards) and the sweep: 0 problems. Android: `compileDebugJavaWithJavac` passes. Not tested on a phone.

## Phase 39: pre-release audit, data gaps filled, v1.0.10 (2026-12-08)
- [x] Asked for: a re-import note for users of v1.0.9 and below; check every page is current and that items, banners and all other pages carry their information and link together; scan again for units missing information; then publish.
- [x] **Re-import note:** first bullet of the v1.0.10 notes; a one-time pop-up ("Import your save again": Later / Import now) and a note on the Account page for an account with no `reader` (imported by v1.0.9 or earlier).
- [x] **New `tools/ffbe-audit.mjs`** (read-only; `node tools/ffbe-audit.mjs`, writes tools/cache/audit.json): every `assets/` path in every data file exists (497,857 checked; `|`-joined icon lists are split), every linked record exists, and counts of missing information per type. Two first-run false alarms fixed in the tool: joined icon lists, and vision card sources being a list.
- [x] **Units:** 16 Japan-only units had a Global placeholder with stats but no skills, so the build never used their Japan record (ffbe-units.mjs now uses Global only when it has skills or Japan has none): skills, LB and kit tags now present. Units with no banner or shop of their own but a second record of the same unit (`related`, 118) get a "Same unit" card to it. Rebuilt units → offline → extras → team → kit → save; a diff against the backup showed only those 16 unit pages changed.
- [x] **Summon banners:** the offline app's banner pictures (`b.art.banner`, 673 files in the data packs under `native/en/sd/static_banner/gacha/main/` and others) fetched with `remote-zip.py getmany` into `site/games/ffbe/assets/offline/summons/` (WebP, 24 MB): all 840 offline banners now have their own art (743 had none). Official banners with no art take the offline picture of the same summon (same date, and a shared featured unit or the offline name inside the official one): 46 more, every match checked by hand. Offline banners now find Japan-era featured unit icons through the JP datamine (icons only; pools unchanged).
- [x] **Fixes:** offline box summons showed "null★ total" (material units with no rarity) → "Material units"; Azure Pearl hand-written sources linked to three non-pages (now linked only when an event page or the currency's shop exists); Kupo Nut icons (item_1010005.png from the content-server dump, recorded in tools/cache/icons.json).
- [x] **Left as they are (nothing in any source):** 316 units without a release date (story, reward and standard-pool units the Update Schedule doesn't date; the page says so), 50 units without skills in either datamine (NPCs, test records), 407 Official banners without art (mostly Japan), 30 events without a banner (countdowns, campaigns), 122 offline-only events without Vortex art, 22 Japan-only vision cards without a source, Bismarck's location, 5 Meteor items without an icon.
- [x] **Checks:** a link crawl (t121) of 45 pages per type on both sides, from every list page outward: no missing page, no broken picture, no script error, no sideways scroll at 390 px; the earlier suites (t119 How to get, t120 features) and the sweep.

## Phase 40: performance and code clean-up (2026-12-09, not released)
- [x] Asked for: optimise the whole app (less code, less overhead), following the vault's Raw programming books and current web guidance; test it, and revert if anything breaks. Backup of every changed file: `../Backups/2026-12-09 before optimisation/`.
- [x] **Measured first** (Playwright CPU profile + resource timing, both sides, 4× CPU throttle): the one real hot spot was search: 177 ms per keystroke over 15,471 entries (Node bench), 280 ms of script per search page. Everything else was under ~25 ms.
- [x] **Search (core.js `search`):** each entry's words are normalised once (WeakMap per entry object) and each distinct word is scored once per query (Map memo), so the typo check (`osa`) runs once per word in the vocabulary, not once per entry word; an entry stops at the first query word with no match. 177 → 19 ms per keystroke, identical results and `readAs` on 17 test queries.
- [x] **Shared helpers in core.js:** `cmp` (one `Intl.Collator().compare`) replaces 19 `localeCompare` sorts; `fmt.num` uses one `Intl.NumberFormat`; `STATS` (was repeated in four views); `endless(sentinel, next)` replaces six copies of the list "load more" observer; `edgeFade` uses one shared ResizeObserver (reads scroll sizes after layout instead of a forced layout per row). `isNV` exported from box.js for boxunit.js.
- [x] **Bug fixed (old, found by the tests):** long lists stopped after the first 96 entries on large screens. The observer only fires when the sentinel's visibility changes, so a sentinel that stayed in view never fired again; and one callback could carry two reports, of which the code read the first (stale) one. `endless()` re-observes after each batch and on redraw (`recheck()`), and reads the last report. At 1440 px with scrolling: Items 289 → all 11,684, Fire units 97 → 407.
- [x] **Less data:** the header Account button (Offline side only) no longer loads units.json on the Official side: Espers 563 → 32 KB of JSON, Account 560 → 28, About 562 → 30, Shops 690 → 158, Vision Cards 606 → 74. Home and search use `unitIndex()` / `itemIndex()` instead of their own `rows()` copies (one copy of 13k records in memory, not up to three). Item list filter text normalised once per item.
- [x] **Dead code removed:** `filterPanel` (replaced by `filterSheet`), the old `unitsView` / `bannersView` in views.js (the router uses units.js), 12 unused imports, 2 unused constants, 43 CSS rules for classes nothing uses (`.bcard`, `.tool*`, `.fpanel`, `.fp-*`, `.evlist`, `.cp-party*`…). App code 528.6 → 520.4 KB; views.js 782 → 700 lines.
- [x] **nginx:** `gzip_comp_level 6` + `gzip_vary on` (items.json 209 → 177 KB on the wire). Reloaded in the running container.
- [x] Checks: 84-page sweep (both sides, 390 px): text identical to the old code on every page, 0 errors, 0 failed requests, 0 overflow; at 1440 px identical except the three lists the fix now fills; 57 interaction steps run against the old code (a second nginx serving the backup) and the new: identical results (header search, More sheet, filter sheet, sorts, list search, box add, Team Builder auto-pick, real save import by folder, Account tabs, box and team after the import); full-scroll list check. Changelog: new top entry 1.0.11 (date empty until release).
- Not done (worth it later): `<link rel="modulepreload">` for the 14 modules (saves one round trip on first load, but the list would need keeping in step with sw.js); splitting items.json (1.4 MB, loaded by home + search) into a small search index.

## Phase 41: module preload, search index, Team Builder stands, event sweep (2026-12-09, not released)
- [x] Asked for: the modulepreload and slim search index from Phase 40's "not done"; Team Builder units on the new stands (not the old bases) with their idle animations and an Idle / Attack switch on top; fix the event builds (The Ambitious Engineer and the Darkening Cloud showed Wave 1, Wave 2 and a third "Regular attacks" button, and said the wiki had no attacks though it has) and sweep every event on the wiki.
- [x] **Module preload:** `index.html` has a `<!-- modules -->` block of `<link rel="modulepreload">` for the 13 modules main.js imports (boxunit.js stays lazy). `node tools/release.mjs modules` writes it and sw.js ENGINE from the files in site/app, and every release runs it, so the lists can't drift.
- [x] **Search index:** `site/app/search-index.js` (`packEntries` / `unpackEntries`, plus `norm`, which core.js now imports) is shared by the app and the new `tools/ffbe-search.mjs` (build step after save) that writes `data/search.json`: 15,367 entries by column, words normalised and deduplicated, ids in icon paths written as `*`. 206 KB gzipped instead of 346 KB across six files, 1.5 MB to parse instead of 2.4 MB; identical results on 52 queries (scores, order, typo readings). The app builds the same entries itself if the file is missing. `ffbe-audit.mjs` warns when it is older than its inputs. The home page now reads its featured and favourite items from their own `data/items/<key>.json` files: no items.json (181 KB gzipped) on a first visit.
- [x] **Team Builder:** party slots use `standStage()` (units.js), the same as the Account party and its unit pages (save.js now uses it too; its two copies of the stand code are gone): the form's game stand plus its idle animation, seated by `idleFoot`. The Animation switch (`team.motion`: Idle / Attack) loops each unit's basic attack: the atk files play once (loop count 1), so the browser fetches one, sets the ANIM loop count to 0 and uses a blob URL (made once per file). Attacks are clipped to their slot. `unitBase()` (the original SVG stand), its CSS and the duplicate Team Builder CSS block are removed; `team-units.json → anim / foot` are no longer read.
- [x] **Events (tools/ffbe-team.mjs):** a new `wiki` step fetched today's text of all 1,128 event pages plus 11 pages they link for their fights (`tools/cache/wiki/team-events-wiki.json`). The parser now:
  - names a fight by the heading above the boss, skipping the previous boss's sub-headings (Abilities, Preemptive / Conditional / Regular attacks, Strategy...) and headings that only name the boss; "Wave 2: X" and "X (Wave 2)" become "Wave 2". Before, the nearest heading won: Famfrit (the second boss of Wave 2) got a fight called "Regular attacks", and 9 other events had fights named Abilities, Attack Pattern or Attack Node;
  - reads attacks written as bullets (`* '''Name''': effect` / `- effect`) and filled wikitables as well as `{{mstable}}`; bullets under attack-pattern headings become the boss's "How it fights" list;
  - gives boss forms in `<tabber>` tabs the attacks after the tabs;
  - borrows attacks from the same boss elsewhere when its own are blank (same page's other difficulty, a rerun or Japan page, else the same name with HP within 10×; two-word names only when HP is missing), with a link on the page;
  - reads the page's Tips / Strategy bullets when nothing else is listed ("all of Kyros' damage attacks are physical", "removes all buffs") and plans from them;
  - names the boss in element advice (one weak, another resistant: a weakness with the other named, not "use" and "avoid" both).
  Result: 885 events (4 via linked pages), 1,179 bosses: 731 with attacks on their page (was 550), 55 borrowed, 84 from tips, 309 with nothing on the wiki (an empty table or no attack section). Labels swept by hand: no fight is named after an attack section any more.
- [x] Checks: 53 Playwright checks at 390 and 1440 px (home loads no items.json and no search index before typing, 13 module preloads, typing loads only search.json, full auto-picked party on game stands with idle animations, sprites loaded and over their slots, Attack loops on all six with loop count 0, remembered after reload, back to Idle, Show bases off hides the stands, the Ambitious Engineer has Wave 1 / Wave 2 with Cid and Famfrit and How it fights, Kyros shows tips, Account party sprites in exactly the same positions as the old code after a real save import, my-unit page stage, no script errors); 84-page sweep against the old code: 82 identical, the 2 Team Builder pages differ only by the new switch; 57 interaction steps: identical except the Team Builder's switch text.
- [x] **Follow-up (same day): The Ambitious Engineer and the Darkening Cloud, checked against its wiki page** (last edited 2019-08-27; the app's copy is identical). The Team Builder side matched the page. The event page showed only one of the four mission rewards (the 10,000 Motes) and nothing else from the page. The items build only reads item templates, so `{{Ability|...}}` (materia) and `{{Rarity|4}} [[Unit]]` rewards were dropped on every event.
  - `ffbe-team.mjs events` now also writes `data/battles/<key>.json` (1,067 events): each `{{Battle Infobox}}` (label from difficulty, tab or heading; energy, waves, gil, unit and rank EXP, boss, clear bonus, missions with rewards resolved to item / materia / unit / Lapis with their icons, counts inside or after a template, plain [[links]], "-" = none), the page's Strategy / Tips / Guide bullets (external links reduced to their text, link-only lines dropped), and the clear-video table's teams (units linked, friend marked).
  - Event page (events.js `fightSections`): Battles and missions, Bosses (from team-events, with a Build a team for this event button), Strategy (from the wiki), Clear teams (from the wiki), with jump-bar entries. 79% of 15,857 mission rewards link to a page; the rest are items the game data doesn't have (Master's Crown, Rare Summon Ticket, VIP Coin...), shown by name.
  - Fixed on the way: the class `sub` on indented list lines clashed with the uppercase `.sub` heading style (also in the Team Builder's How it fights); now `ind`.
  - Checks: 64 event pages at 390 px (no overflow after the external-link fix, no script errors, no null/undefined), the 53 Team Builder checks, the 84-page sweep (only the Team Builder and event pages differ, by the new parts).
- [x] **Follow-up: spacing and overlapping text.** Asked for: more space between the event Wave buttons and the boss boxes, and a pass over text boxes formatted on top of each other.
  - Wave buttons → boss cards: 16 px (`.tbosses` margin-top).
  - Boss attacks: the five-column table had `white-space: nowrap`, so opening it pushed the card and the page sideways, and its text sat over other text. With wrapping it broke words on phones, so it is now a list (`.tatk-l`): name + target / type / element tags, then the effect.
  - Wiki status icons in effects (`{{icon|noprovoke}}{{icon|nocover}}`) used to join into one unbreakable word ("stopnoprovoke"). `cleanWiki` now writes "Ignores cover · / Ignores provoke · / Over time · / MP drain ·" and drops element and ailment icons (the text already names them). Attacks that ignore cover or provoke are counted (`abil.nocover`) and ask for mitigation.
  - Team coverage rows: "asks Solid" shared the grid area of the unit list and was drawn over the levels on phones. Now `"f p q" "f need q" "by by by"`: "asks …" sits under the level dots and the units use the full width.
  - Banner page heading (Offline banners at 1000–1279 px): a long title word pushed the info column past the screen. The art and info now split 1fr / 1fr until 1280 px, and `.bhero-info` gets min-width 0 and break-word.
  - Unit page odds: 6 px between the big number and its label.
  - The check (a new overlap scan): every visible text line in main (`checkVisibility`, clipped to overflow-hidden ancestors, skipping sticky / fixed layers and closed pop-ups) against every other, on 28 routes plus banner / shop / VC / esper pages, Official and Offline, at 320 / 360 / 390 / 412 / 768 / 1024 / 1440 px, with collapsible sections open and every event fight selected. Result: no overlaps and no sideways scroll. The 42 remaining reports are page headings whose display font's text box is taller than its line (checked by eye: 4 px apart). Team Builder suite 53/53, 84-page sweep 0 errors.
- [x] **Follow-up: Damage section text, Build for buttons, event buttons.**
  - Element tiles (`.tel`): a 2-column grid whose icon spanned 3 rows, so a 4th or 5th line (imbue, imperil, "Boss weak") fell into the 26 px icon column and broke letter by letter. The lines are now one `.tel-t` block beside the icon.
  - "Build for" / "Auto-pick from" rows (`.fgroup`, ≥760 px): with an event picked, the row had label, note and chips, so the chips landed in the 118 px label column and stacked downward. Every child after the label now goes to column 2.
  - Event page / Change event: `a.btn.sm` / `button.btn.sm.ghost` with 8 px gap (were underlined text links).
  - Curated unit hero (Eithne) at 760–1099 px: three columns left the name 130 px ("EIT / HNE"). Now two columns with the vision card below; three from 1100 px.
  - The overlap scan gained a broken-word check (a word whose range has two line boxes; CJK and overflow-wrap:anywhere text excluded), which is how the squeezed tiles and Eithne were found. Left as they are: item tile names clamped with "…" and the About page's `?game=<id>` note. Checks: Team Builder 53/53, 84-page sweep 0 errors, no overlaps or sideways scroll.

## Phase 42: English names for Japan-only text (2026-12-09, not released)
- [x] Asked for: Careena's abilities were still in Japanese; find the English names (Exvius Offline should have them), then do the same for every unit that still has Japanese text.
- [x] Found: 833 unit files with 27,992 Japanese strings (skill names; names inside effect lines; enhancement, limit burst and leader names; awakening materials and trust rewards). Exvius Offline imported many Japan-only units into its Global client with English text. Its text tables are keyed by its own ids, and it gave the imported units, abilities and items new ids (Careena 352000207 → 810000607…, her abilities → 1800004119…, fragments → 882000xxx).
- [x] Fetched with `tools/remote-zip.py` from the newest pack that has each table (about 6 MB): 9 English text tables (`static/text_decoded`) and F_ABILITY_MST, F_MAGIC_MST, F_LEADER_SKILL_MST (`static/mst_decoded`), into `tools/cache/offline/text/`.
- [x] New build step `tools/ffbe-jptext.mjs` (after team, before kit; idempotent). It builds a dictionary of 28,062 Japanese names from:
  - the same id in the English tables (shared abilities, materia, items);
  - the **compendium id**: the Offline rows keep the game's compendium id (field `Z0EN6jSh`), which the Japanese datamine also has. One Japanese name per compendium id → the Offline name; several → paired in id order;
  - unit forms with the same compendium number (Careena 2793 / 2794 on both sides): limit burst (`PR2HIc71`), leader skill (`Uv6Rj1b0` → F_LEADER_SKILL_MST → ability name), trust rewards (`9mu4boy7`, `C74EmZ1I`);
  - fragments ("カリナの欠片" → "Careena Fragment", through the unit's own Japanese and English names);
  - Exvius Offline's battle-label translations.
- [x] Rules learned on the way (each found by looking at the output):
  - A field that is all Japanese (a name) is replaced only whole. Replacing words inside it made "魔闇のFighting" and "Ray of Hope たまねぎ剣士の欠片".
  - In English sentences a name is replaced only where it stands alone: not next to other Japanese, Japanese punctuation 【】, or a Japanese bracket ("プロテス(ラスウェル用)" is one name).
  - Skill families written as a start plus endings ("of 明鏡・ skills [火華 / 雪華]") are rebuilt in full and translated only when every name has an English one ("of skills [Mirror of Equity - Petals of Flame / …]").
- [x] Result: 23,187 strings replaced in 1,174 files; 4,805 left. 4,064 of those are on 81 units Exvius Offline doesn't include (the newest Japan-only units, 2024–2025, e.g. Dark Sorcerer Golbez, Legend of Origin Snovlinka). The FFBE Wiki has no pages for them either, so no English source exists. The rest: effect lines whose skill lists are only partly known, and Japan-only shop names. Careena: 61 → 0 (her page shows only カリナ, her Japanese name, on purpose). Each translated unit lists Exvius Offline in its sources. The dictionary is saved as `tools/cache/offline/jp-en-names.json`, and `ffbe-kit.mjs` reads it so it knows spell schools by their English names.
- [x] Side effect, a fix: 7 units (Santa Roselia, Sakura & Ayaka, Black Phoenix Blade Hyoh, Traitor to the Empire Celes ×2, High Summoner Braska ×2) lose a wrong "Blue Magic" tag. The Japanese datamine has a white and a blue spell both called リレイズ (Reraise), and the kit step found schools by Japanese name.
- [x] Checks: 55 unit pages (no overflow, no null; only 3 still show Japanese, all among the 81 with no source), Team Builder 53/53, 84-page sweep 0 errors. Backup of the untranslated files: `../Backups/2026-12-09 before jp text/`.

## Phase 43: own translations, base-off seating, attack once (2026-12-09, not released)
- [x] Asked for: translate what no source has, with the Japanese in brackets next to the English in case a translation is wrong; units float again on unit pages with Base off (fix on every unit); the Team Builder attack should play once and keep the attack stance. Then report so the update can be pushed.
- [x] **Own translations:** `tools/jp-en-unofficial.json` holds 1,640 names: every Japanese name left after the Exvius Offline pass. The whole-string names plus the Japanese runs inside English sentences were listed and translated by hand, in FFBE's usual wording (明鏡 = Mirror of Equity, 緋蒼 = Scarlet/Azure, 蒼珠 = Blue Orb, 欠片 = Fragment). In `ffbe-jptext.mjs` they are used only where the Offline dictionary has nothing, shown as "English (日本語)"; grammar pieces, single element characters and bracket pieces are left without brackets. Inside English text a Japanese run (Japanese characters, 【…】 groups, joined by -, +, digits, roman numerals) is replaced whole, with a space added against Latin text. Family lists try the full name, then the base plus its ending ("+1", "II"), then the start and the ending translated apart ("Ultimate Summon - Alexander (究極召喚・アレキサンダー)"). Bracketed originals are masked, so the step stays idempotent (the second run rewrote 24 files until brackets holding a spaced name were masked whole). Sources: Exvius Offline is credited when its names were used; "this companion's own translations" when ours were (they link the json in the GitHub repo). Result: no Japanese outside brackets remains in any unit or team file (27,992 → 0). Kit tags are unchanged apart from the 7 false Blue Magic fixes.
- [x] **Base off:** `.hero[data-tier]:not(.nobase) .anim-fig img { margin-bottom: var(--seat) }` only seated sprites while the base showed, so with Base off the empty rows under the feet lifted the unit off its shadow. The seat now applies either way. In the Team Builder with "Show bases" off, units stand at the stage bottom (`.tfloor.nobase .ps-unit`) instead of the hidden stand's floor height.
- [x] **Attack once:** the atk files already play once (loop count 1) and stop on their last frame. `standStage()` no longer patches them to loop; each switch to Attack uses a fresh blob URL of the fetched file, so it plays from the start and the unit then holds its attack stance.
- [x] Checks: 13 new checks (no Japanese outside brackets on 4 unit pages incl. Dark Sorcerer Golbez and Careena, no overflow at 320 px, both source notes; Base off seats 40 random units; loop count 1 on all six party attacks, stance held 4 s later, a fresh copy on switching again), Team Builder 53/53 (attack check now expects play-once), 84-page sweep 0 errors, overlap scan 0.

## Phase 44: battle-ready stance after the attack, no shifting on unit pages (2026-12-09, not released)
- [x] Asked for: in the Team Builder, after the attack the units froze on a still. They should hold their attack-ready stance as on the unit page. On unit pages the images shifted when switching Animated / Still. Keep everything where it is with the "Tap the unit to attack" line, and only hide that text.
- [x] **Team Builder (units.js `standStage`):** with Attack on, the figure is the unit's battle-ready animation (`f.anim`, seated by `animFoot`, looping). The attack plays once over it, placed by the battle-pose offsets in unit-atk.json ([3], [4]; idle uses [1], [2]). After its length (`[0]` + 40 ms) the overlay is removed and the stance shows, still animating. Each switch to Attack plays it again (fresh blob URL).
- [x] **Unit pages:** two causes. (1) `.atk-hint` was `display: none` unless animated, so its line came and went; now it always keeps its line and only `visibility` changes. (2) The idle animation, battle animation and stills are different heights, so the slot (and the stand, switches and hint under it) moved with every switch. Now every pose the switches can show is laid out once in a hidden `.anim-measure` layer, and the slot's min-height is the tallest (only ever grows, measured again at 400 / 1200 ms and on resize). Two traps on the way: a pose switched away from leaves the page and measured 0, which lowered the height; and `.sprite.anim { max-width: 100% }` outranked the measuring rule and narrowed wide poses (fixed with `.anim-fig.anim-measure img { max-width: none }`).
- [x] Checks: 26 stance / no-shift checks (390 and 1440 px: battle-ready figure on all six, attack over it, overlay gone and stance visible after, still looping; 8 unit pages unchanged through Animated / Still / Animated); a 60-page sweep (30 random units, base on and off, Battle / Still / Idle / Animated: 0 moved); tap-to-attack works and doesn't move the switches; Team Builder 53/53 (checks updated for the stance); 84-page sweep 0 errors; overlap scan 0.

## Phase 45: Team Builder leaves out reserves and units not out by the event v1.0.9 (2026-12-08)
- [x] Asked for: when team building, filter out units in my reserves, or units not yet available on the chosen event's release date.
- [x] Reserves: a new mark on box units (`reserve: { uid: 1 }` in the box, per side, kept by Export / Import). Set it in My Box (the unit editor's "In reserve" switch, a Reserve tag on the tile and a Reserve filter) or in the Team Builder (a slot's "Move to reserves"). A "Leave out: units in my reserves" switch (on by default, `nr=0` turns it off) keeps them out of auto-pick, the picker and "Best in your box"; never the friend slot.
- [x] Event date: with an event chosen, "Leave out: units not out by the event" (on by default, `od=0`) uses the event's start date and server from team-events.json. A unit counts as out by its Global date (or Japan date, then Global, for a Japan event); undated units count as out; NV entries (which carry their original unit's date, e.g. NV Jake: 2017) wait for Neo Vision; on Global, 7★ forms wait for 29 Mar 2018 and NV for 20 Aug 2020, and a unit drops to its best form out by then. Applies to auto-pick (friend included), the picker (with a "N left out" count) and recommended units; slots and weak spots flag a unit that was not out yet.
- [x] Checks (Playwright, 80-unit test box, Akademeia 2018 GL, a 2023 JP event, goal mode): no unit or form released after the event and no reserve picked, picker counts, reserve toggles in both places, switches off restore the old picks; 0 page errors.
- Limits: Japan's own 7★ and NV dates are not in the data, so Japan events only check unit release dates. The game save has no reserve field the reader keeps, so reserves are marked by hand.
- Built and signed the first fork APK (v1.0.7 build 8) with a new release key kept outside the repository; merged upstream v1.0.7 and v1.0.8 before releasing this as v1.0.9.

## Phase 46: clears and strategy from the wiki, better boss reading, new jobs, estimated dates v1.0.10 (2026-12-09)
- [x] Asked: why auto-pick ignores the units in the wiki's clear videos (e.g. The Ambitious Engineer and the Darkening Cloud); then "do the best you can".
- [x] `ffbe-team.mjs events`: abilities read from mstable templates, Name/Effect wikitables (empty placeholder rows skipped) and `'''Name:''' effect` bullets; attack-section headings (Abilities, Preemptive, Strategy…) no longer count as fights. 5,169 → 5,888 attacks; fights with none read 479 → 381 (the rest are empty tables on the wiki).
- [x] Event files gain `clears` (Videos tables: label, player, notes, units, friend, YouTube URL; 400 events have some), `strategy` and `strategyUnits`.
- [x] Needs: `neutral`, `reflect`, `resel`, `guard`, `dispel`, `clear`; per-element avoid rows only when bosses resist under 4 elements and not for an element another boss is weak to; magic tank weighted down when magic is mostly party-wide.
- [x] New families (appended, so old digit positions hold): dispel, guard, elres, noreflect; per-unit element resistance `resEl`. Undated units get `est` dates (235).
- [x] Page: "Clears by other players (N)" (6 shown, Show more), strategy notes, why-text "a place in N of the wiki's clears".
- [x] Checks: Playwright on the event, date filter on/off: picks include clear units (Delita, Wilhelm, Zargabaath, Rosa…), no page errors.
- Limits: break type isn't split by stat; estimates are approximate; Rikku's water resistance on the wiki isn't in her unit data.

## Phase 47: rarity on recommended units v1.0.11 (2026-12-09)
- [x] Asked: show the rarity on Recommended units, as available by the content's release date.
- [x] `recTile` shows the tier under the name (gold, NV in blue); with the date limit on it is the best form out by the event start, and the tooltip names the later top form. "Best in your box" names carry the tier too.
- [x] Checked on The Ambitious Engineer and the Darkening Cloud: date on gives 6★/5★/4★ (Delita 6★, later NV EX3; Ramza 6★, later 7★), date off gives NV EX3; no page errors.

## Phase 48: rarity on recommended units only with the date limit v1.0.12 (2026-12-09)
- [x] Asked: ignore the rarity change when "units not out by release date" is unchecked. With `od=0` the tiles, "Best in your box" names and footer are as before v1.0.11.

## Phase 49: v1.0.12 reverted v1.0.13 (2026-12-09)
- [x] Asked: revert the last change. Recommended units show rarity again whether or not the date limit is on (as in v1.0.11). Released as v1.0.13 so the APK installs over v1.0.12.

## Phase 50: clear the Build for goal v1.0.14 (2026-12-09)
- [x] Asked: the Build for goals (All-round, Damage, Tanky, Easy to use) couldn't be unselected. Tapping the chosen goal again now clears it (`goal=none`, kept in the address and last team). With no goal and no event: no needs, the fit shows "–" with a hint, Auto-pick is disabled (and says why if reached), the picker sorts by damage power.
- [x] Checked: clear, reload keeps it cleared, pick Damage and auto-pick, clear with a full party, every tab: 0 page errors.

## Phase 51: attack frequency and normal attacks for cover needs v1.0.15 (2026-12-09)
- [x] Asked: why auto-pick didn't add a magic cover unit for The Ambitious Engineer and the Darkening Cloud. Cause: cover was weighed by counting listed abilities (7 of 8 magic attacks party-wide → magic cover 0.8), ignoring that Famfrit's single-target Briny Cannonade comes every other turn (every turn once Cid is down), and Cid's up to 8 normal attacks a turn were not read at all.
- [x] `patternsIn()` + `abil.use` in `ffbe-team.mjs`; ptank/mtank weights from use-weighted shares; targets with no column are read from the effect text, unknown ones left out (fixes hybrids and blank targets counting as single-target). Wave 2 now: magic cover 2, physical cover 2 (normal attacks). Across all events: magic cover up in 4 groups, down in 13 (all-party-wide magic), physical cover changed in 33.
- [x] What to bring: "No unit out by <date> had it yet." when the date limit leaves no unit with that job (here magic cover: on Global by July 2017 only White Knight Noel had it, at 7★, which came in March 2018).
- [x] Checks: event with date on/off (date off auto-pick adds Daisy and Kimahri), 0 page errors.

## Phase 52: merged the original app's v1.0.9–v1.0.11, v1.0.16 (2026-12-10)
- [x] Asked: merge upstream v1.0.11, keeping its parser, fight grouping, borrowed attacks, tips, cover icons and event pages, with this version's scoring on top; bring its other work too.
- [x] `tools/ffbe-team.mjs`: upstream's `groupLabel`, `abilitiesIn` (list + pattern), tabbers, `tipsOf`, borrowing, `battlesOf` and the `wiki` step; ours on top: `patternsIn` (run on each boss's own segment; a borrowed boss borrows its pattern too), `abil.use`/`magST`/`buff`/`reflect`/`elsAoe`, the frequency-weighted cover needs, `neutral` (and avoid rows only under 4 resisted elements, on upstream's per-boss element text), `resel`, `guard`, `dispel`, `reflect`, `clear` needs, clears and strategy in the team-event files, the new families and estimated dates. Upstream's dedupe of identical bosses and `nocover` mitigation kept.
- [x] `site/app/team.js`: upstream's stands (`standStage`), Animation switch, leader skill section and Close button; ours: reserves, date filter, clears and strategy, new need kinds, rarity on recommended units, clearing the goal, "No unit out by … had it yet". `box.js`: upstream's filter sheet with our Reserve filter; the In reserve switch is now also on each unit's My Box page (`boxunit.js`), since tiles open that page.
- [x] Changelog: one v1.0.16 entry that carries upstream's v1.0.9–v1.0.11 bullets (their version numbers overlap ours). PROGRESS: upstream's phases 28–44 kept; ours renumbered 45–51.
- [x] Data: `wiki` fetch (1,136 pages, 2026-12-10), then `units`, `events`, `ffbe-kit.mjs`, `ffbe-search.mjs`. 885 events, 1,179 bosses: 731 with attacks on their page, 55 borrowed, 84 from tips, 309 with nothing; 404 with clears. 34 units' role tags changed on the tags rerun over today's skill text. Audit: no new problems.
- [x] Checks: 13-route sweep at 412 px with no errors or bad text; Ambitious Engineer: date on/off picks and What to bring as before; goal clear; reserve set on the My Box unit page leaves the unit out of auto-pick; tips and borrowed bosses render; 31 events: 94% of What to bring covered, 3.0 clear units per party, 0 page errors.

## Phase 53: clear units link the event's own server v1.0.17 (2026-12-10)
- [x] Reported: Clears by other players on The Ambitious Engineer and the Darkening Cloud sent Xon to the Japan unit (100014604) instead of Global (302001504).
- [x] `ffbe-team.mjs`: `unitIds()` orders a name's records with the event's server first (byName now carries each record's server; clearsIn / strategyIn get `jp`), and the battles build's name lookup (`look.unit` / `unitId`, upstream's event-page clear teams and rewards) has one map per server, picked per event. 270 event-page files changed; 0 links from a Global event to a Japan record when a Global one exists (14,255 clear units, 17,217 event-page unit links checked).

## Phase 54: missions, damage against resistances, another team, slot alternatives v1.0.18 (2026-12-11)
- [x] `ffbe-team.mjs`: `missionsOf()` / `missionIndex()` read each battle's missions into the event file (`missions`); `buildUnits` adds a `noMagic` field per form (profile without spells: `_S`, lowered families, `_P`/`_M`, `~el`).
- [x] `team.js`: Missions section with switches; `withMissions()` reweighs needs (turns, noko, items, lb/nolb) and adds `has` / `spell` / `el` needs; `slotCap()` limits slots for "Party of N or less"; `narrow()` keeps one origin for "only … units"; `nmView()` scores without spells for "No magic".
- [x] `ctxOf(needs, ev, bosses, missions)`: HP-weighted boss resistances; `dmgOf` uses the best element multiplier (0.3–2).
- [x] Another team button (`runAuto(true)`, skip sets reset on context change, Undo restores them); Closest alternatives in the slot pop-up (`altsFor`).
- [x] Fixed: `units.json` / `units/*.json` restored from upstream 39fe4329 and role tags rebuilt: running `ffbe-kit.mjs` without the datamine cache had emptied `kit.magic` in v1.0.16–1.0.17.
- [x] Checked: 31-event run 93.8% of needs covered, 0 page errors; Party of 4 fills 4 slots; only FFXIII picks FFXIII units; Another team gives new units each press.

## Phase 55: exclude units v1.0.19 (2026-12-11)
- [x] Exclude in the slot pop-up (takes the unit out of the party, with Undo) and a ✕ on each picker row; excluded names are kept on the device (`team.exclude`) and dropped in `narrow()`, so auto-pick, Another team, the friend slot, alternatives and recommendations all skip every version of the unit.
- [x] Leave out lists excluded units: tap a chip to bring one back, or Bring all back (with Undo).
- [x] `tools/ffbe-team-test.mjs --browser` checks it: 30 passed.

## Phase 56: equipment and abilities v1.0.20 (2026-12-11)
- [x] `ffbe-team.mjs gear` (also in `build`): `data/team-gear.json`, 4,767 Global items (974 materia); passives parsed by `gearEffects()`; gender and other unknown rules left out (158). Dates: first Global event, corrected down along the id series; items without one take the nearest dated item before them; trust rewards never before their unit (unit dates alone are not used: STMRs came later). A source flag marking a robe two-handed is ignored outside weapons.
- [x] `teamgear.js`: role from the profile (physical, magic, hybrid, tank, healer, support), stat weights on a log scale, killers, weapon element vs boss resistance, element and status resistance vs boss attacks, evade, target chance, LB and MP. Coordinate ascent over 10 slots for a shield, a free left hand and two weapons (each dual-wield grant tried), one of each item name and ability step.
- [x] Equipment and abilities section: a card per member with slot, item, why, two alternatives and release date; "Only gear out by the event" switch (`gd=0`); computed one unit at a time and cached per fight.
- [x] Tests: 12 mock gear checks, 5 gear data checks, a page check (dates within the event with the switch on, newer with it off). 47 passed.

## Phase 57: the unit's own passives in the gear suggestions v1.0.21 (2026-12-11)
- [x] `ffbe-team.mjs units`: `passiveFx(d, tier)` reads each form's passive skills (enhancements at their last step) with `gearEffects()`, plus `dw:1` when the form can dual wield; written to `data/team-passives.json` (798 KB, loaded only by the Equipment section) so `team-units.json` stays as it was. 4,232 of 4,576 forms have passives that matter for gear.
- [x] `teamgear.js`: `optimize(m, f, items, pas)` adds the unit's passives to every sum, so killers (300%), +% stats (400%), doublehand (300%) and dual wield (100%) caps are shared, weapon-type passives pull the weapon choice, and own dual wield skips the Dual Wield grant. The card lists the unit's own passives; summary totals include them.
- [x] Tests: 5 mock checks (killer cap, katana passive, own dual wield, shared doublehand cap, shared +% cap), a data check (Supreme Deva Akstar's passives) and the page shows the passives line. 53 passed.

## Phase 58: roles that don't stack v1.0.22 (2026-12-11)
- [x] game.json families: `"stacks": true` on heal, status, raise, lb, mp and dispel. `meet()` gives the second-provider tie bonus (auto-pick only, never in the fit %) only to those.
- [x] Measured with team.js's own scoring over every event's last fight (870), every unit, no filters: mean fit 98.61% -> 98.63%, units adding under 1 point of fit 15.8% -> 15.3%, distinct units 505 -> 502; the most picked support and tanks fell (Daisy 263 -> 195, Wilhelm 242 -> 182).
- [x] Finding: role levels were already scored by the strongest provider only, so the effect is small. Most "passengers" are the friend slot (Rain in 461 of 870 events) once five units cover every need: the friend then falls to the first unit in the list. Rewarding damage past full marks was tried and dropped: it made the friend the same top hitter everywhere (distinct units fell).
- [x] With the friend slot left empty (Fill the friend slot off): mean fit 97.81% -> 97.86%, units adding under 1 point 8.0% -> 7.5%, distinct units 490 -> 499, Daisy 249 -> 182, Wilhelm 244 -> 182. A fifth slot with nothing left to cover still falls to the first unit in the list (Rain, 118 of 870 events; 506 with the friend slot filled).
- [x] Test: a second mitigator earns nothing, a second healer earns the bonus, the fit % ignores it. 54 passed.

## Phase 59: five units without a friend v1.0.23 (2026-12-12)
- [x] With no friend (slot empty, Fill the friend slot off) only five units fight: the page sets `ctx.five`, and the `dmg` need gives auto-pick a small extra for the fourth and fifth hitters' damage (dmgOf / 1000, never in the fit %).
- [x] Why: with the friend slot off, 264 of 870 teams had a member adding under 1 point of fit; in 261 the damage need was already full marks from the top three hitters, so the last slot fell to the first unit in the list (Rain, 118).
- [x] Measured over every event's last fight (870), every unit, friend slot off: fit 97.86% -> 97.83%, the five's damage 369 -> 437 (+18%), distinct units 499 -> 498, the most common member adding nothing Rain 118 -> Chow 38. Friend slot on: unchanged.
- [x] Tried and dropped: breaking ties by the best hitter for the boss (friend and fifth slot). The same strong unit won almost every tie (Determined Crimson Blade Rain as friend in 405 events), distinct units 502 -> 485.
- [x] Test: the fourth hitter adds a little with no friend, nothing with one, the fit % is unchanged, and auto-pick takes it. 55 passed.

## Phase 60: copy the gear list v1.0.24 (2026-12-12)
- [x] Copy gear list button in Equipment and abilities: `gearList()` in teamgear.js counts each card's set (`card.gearSet`), equipment and materia apart, with the units wearing each; the friend's set is left out. Clipboard API, with a hidden textarea and execCommand as the fallback for WebViews.
- [x] Test: pressing it copies a list whose counts add up to the cards' sets (friend left out). 56 passed.

## Phase 61: export the party to an Exvius Offline save v1.0.25 (2026-12-12)
- [x] Feasibility read from Exvius Offline's source (SaveTransferActivity, player_state, unit_equip): import checks only the manifest sizes and SHA-256 and campaign.json's main objects; a client file left out of an import is deleted from the slot; on load `state_coherence_issues` refuses the whole save for an equipment id missing from F_EQUIP_ITEM_MST; worn equipment counts as owned (equip_item_rows), materia only from inventory.items type 22.
- [x] `tools/ffbe-eo-items.mjs build` -> `data/eo-items.json` (77 KB): 4,447 equipment and 1,832 materia ids from the newest pack holding each master (content-r49), read by HTTP range (central directories, then two entries, CRC-checked). Every one of the app's 4,767 gear items is on it.
- [x] `games/ffbe/save.js`: `exportView`, `freeStock` (owned less worn outside the party and the party's Brave Shift forms), `writeParty` (worn copies into inventory.equipment first, added copies, slots 1-6 and materia at the copy's own slot count, deck with the Team Builder's leader), `checkState` (the import, load and ownership rules).
- [x] `app/teamsave.js`: the dialog (choose the zip, party slot, owned only / add missing with the list of additions, per-unit preview, left-out units), raw copy of the client entries, stored zip writer, fresh manifest checksum and profile name "<name> Companion". Android: `AndroidBridge.saveZip` (base64, .zip only, Downloads/FFBE Companion, 64 MB cap).
- [x] Tests: 11 export checks on a made-up save with real units and items (import rules, client files byte for byte, re-import by the app's reader, rules, owned-only never over-wears, an outsider keeps its only Ribbon, a legacy worn copy survives, left-out units, 3 materia slots, adding wears the cards' sets and adds exactly the missing copies, refusals) and a page check through the dialog with downloads. 68 passed.
- [ ] Not yet tried on a real export in Exvius Offline itself.
- [x] v1.0.26: real exports can mark a client file null (client/Cocos2dxPrefsFile.xml) and leave it out; `clientMatches()` follows the manifest (listed files present at their size, null ones absent) instead of requiring all four. Checked on a real save (923 roster rows, 428 equipment and 402 materia rows): both modes pass `checkState`, the app's reader re-imports the party, Python's zipfile verifies every entry against the new manifest and the client files are identical.

## Phase 62: alternatives after Another team v1.0.27 (2026-12-13)
- [x] Reported: after Another team, Minfilia's top alternative was Sice, a set-aside damage dealer (fit 76% -> 79%: dark damage, Human killers and damage outweigh her party light resistance). `altsFor` read the pool without `st.skip`; it now leaves out the set-aside units (st.skip / st.skipF while skipFor matches), says how many, and shows each alternative's job pills (typesOf).
- [x] Test: after four Another team presses, no set-aside unit is offered, the note shows, job pills are there. 69 passed.

## Phase 63: boss reading from the original app's v1.1.0 v1.0.28 (2026-12-13)
- [x] Asked for: port four boss-attack changes from upstream v1.1.0 (not the rest of it).
- [x] **Stop / charm:** units credited for "Increase Stop/Charm resistance by 100% ... to all allies" and "Remove ... from all allies" (73 with stop, 51 with charm; 0 before). Berserk is named, not asked for.
- [x] **`{{ms|Name}}`:** `cleanWiki()` keeps it (5,121 attack-order lines named attacks that way and were dropped). `abilitiesIn()` keeps up to 48 order lines with depth, "when" headings and table rotations (5,178 -> 8,664 lines).
- [x] **`usage()`** in place of `patternsIn()`: times a turn x modifier x 6 for party-wide; 420 bosses with an order read. Cover needs by share (0.8 to 3), `party: 1` when most of it is party-wide.
- [x] **Cover for all allies:** unit field `party` ("<P><M>" levels); team.js `lvOf()` counts only that for `party` needs; "for the whole party" label, "whole party" in coverage, a tip when the cover is one-ally only. Mitigation text no longer says cover can't take party-wide hits.
- [x] Bench (870 events, every unit, with friend): stop/charm needs met 0 -> 84 of 84; 750 of 1,190 cover needs party-wide, met 0.999 on average; party covers per team 0 -> 1.6; mitigators 2.92 -> 2.87; fit 98.63 -> 98.94%; damage 415.1 -> 414.9; distinct units 502 -> 510.
- [x] Tests: party cover, stop guard, `usage()` / `{{ms}}` (node). 72 passed.

## Phase 64: Exvius Offline v0.2.6, games and categories, no duplicate units (from upstream v1.1.0) v1.0.29 (2026-12-13)
- [x] Asked for: bring over upstream's Exvius Offline v0.2.6 data, games and categories for every unit, and duplicate units removed (1,410 -> 1,276).
- [x] **Files from upstream:** data/offline (meta, events, bundles, unit-banners, unit-sources, item-sources, banners-index, banners/), assets/offline, 7 item icons the new banners use, data/units.json + data/units/, campaign.json, save-map.json (less Xon's eo- ids). Same layout as this fork's (units add `cats` and `forms[].x`; events add `ends`, `detail`), so no page code had to change for them. Every picture they name exists (3,596 checked).
- [x] **Code:** units.js `unitIndex()` (copies, gameWords, cats; `listed` leaves copies out), Category kit filter, `?origin=` links, Game and Categories rows in Tags, search words; search-index.js (copies out, gameWords in; search.json rebuilt); box.js add list; team.js pool and leader skill (categories first, then the old estimate).
- [x] Rebuilt: team units and tags, events, gear (two release years moved from 2020 to 2021, Nerine and Vermilion Blade Ardyn, so their trust rewards' dates moved with them: the "trust reward never before its unit" test caught it).
- [x] Checked in Chromium: a unit's Game / Categories rows, ?cat=Royal Arms (181 units), ?origin=FFXV (30), the list (1,276), a story copy's page still opens, Offline banners (the four newest: no broken pictures), events, shops: 0 errors. Tests 72 passed.

## Phase 65: Exvius Offline pages (from upstream v1.1.0) v1.0.30 (2026-12-13)
- [x] Asked for: bring over upstream's four offline additions: event details, permanent shop pages, Exvius Offline-only item pages, Exvius Offline-only units.
- [x] **Files from upstream:** data/offline/events (1,036), shops (86), items (314), units (Xon and his Brave Shift form), eo-items.json, item-uses.json, shops-index.json, units-index.json; art-box.json; the whole save-map.json (Xon's eo- ids back in); 39 of Xon's pictures; 3 kind icons; game.json `sourceIcons`.
- [x] **Code:** offline.js replaced with upstream's; core.js `unitFile`, `onInput`, `put`, `banner`; views.js card/banner/cost-plan parts (`secPair` exported); events.js `bannerImg`, `shopCards`, `evenPanels`, event detail sections with the original battles beside them; units.js eo units in `unitIndex()`, unit page, Units list row; items.js "Where to use it"; main.js routes for eo items and shops; box.js, boxunit.js, save.js, team.js load units through `unitFile`; Team Builder pool takes eo units on the Offline side only; app.css three-way merged with upstream's.
- [x] Rebuilt: team units (Xon rated; eo units left out of the damage and date percentiles, so no other unit's rating moved), search (Xon and the 314 items).
- [x] Checked in Chromium on both sides, 0 errors and no broken pictures: Xon's page, Units (the "Only in Exvius Offline" row), a shop, an eo item, an event with its Offline battles next to the original ones, an item's "Where to use it", Team Builder, My Box.
- [x] Tests: 72 passed.


## Phase 66: phone tab bar fix v1.0.31 (2026-12-13)
- [x] Reported (screenshot): on a phone, the bottom tab bar stacked its tabs in a column and covered half the screen.
- [x] Cause: v1.0.30's CSS merge took upstream's tab bar layout, which sits on an inner `.nav-in` box, but main.js still put the tabs straight in `<nav>`. main.js now wraps them in `.nav-in`, as upstream does.
- [x] Test: "phone tab bar: one row along the bottom" (fails without the fix). 73 passed. Checked Units, My Box, Team Builder, a unit, an event, Summons and Items at phone size, and the desktop side rail.

## Phase 67: Team Builder party cards filled v1.0.32 (2026-12-13)
- [x] Reported (screenshots): the party cards had a large empty band at the bottom since v1.0.30. Cause: the CSS merge took upstream's fixed card heights (322 px on phones), made for three rows of upstream's own that this fork's cards don't have.
- [x] Mocked up four ways in the browser first (no gap; brings/fit/source; plus stats; units raised); chosen: units raised, brings/fit/source, the six stats as a list. Thick role-colored borders kept.
- [x] **Cards:** the fixed heights are gone. Under the types: what the unit brings to the fight (the "why each unit" logic, two short labels), "+N% fit" or "adds little", In your box / Not owned / Friend (replaces "· not in box" after the rarity), and HP/MP/ATK/DEF/MAG/SPR at its form (no gear), pinned to the card's foot so a row lines up.
- [x] **Units raised ~27 px:** the stage starts at the card's top (the slot number sits over its corner) and is 120 px instead of 135. `standStage` takes `maxH`: a unit or NV stand that would reach past it is scaled down from its base (only the tallest few).
- [x] Cards are 319 px on a phone (322 before, now with the information), 346 with the tallest units, 299 on desktop. Test: "party cards: what each unit brings, …" (every card has the rows and six stats, no picture past its card's top).
- [x] v1.0.33: reported, the cards on a wide screen were too wide (six stretched across 1,280 px). `.tfloor` columns now go no wider than 130 px and are centred; a phone's (about 113 px) are unchanged.
- [x] Test: Export to save with Christmas Thief Xon. A made-up save with Xon in its roster is imported; the Team Builder shows him "In your box" on the Exvius Offline side, the export dialog lists him, and the new save's party slot holds his copy (checksum and checkState pass). 75 passed.

## Phase 68: Export to save leader fix v1.0.34 (2026-12-14)
- [x] Reported: after importing an exported save, several units of the party showed as leader; picking a leader in the game fixed it.
- [x] Cause: `writeParty` wrote member_type 1 for the leader and 0 for the rest. The game uses 0 for the leader and 1 for everyone else: the parties the game itself set in a real save hold exactly one 0 (checked by counting member types only), and Exvius Offline's starting party gives 0 to Rain, the game's first leader. The old unit test asserted the wrong way round.
- [x] Fix: leader 0, the others 1. Tests: writeParty's order check flipped, and the Export to save page test now checks the exported party has exactly one member_type 0.

## Phase 69: one level of a "Not stackable" materia line per unit v1.0.35 (2026-12-14)
- [x] Reported: Adventurer V can only be equipped once on a unit; the Equipment section stacked Adventurer V + IV + III on one unit.
- [x] Cause: per unit, the optimizer kept items apart by name (and "+" steps), so the numbered levels of a line counted as different items; the unique flag was read but never used.
- [x] Fix: `famOf` (teamgear.js) folds the numbered levels of a unique materia's line into one (Adventurer…Adventurer V, Samantha Soul I-IV, SOLDIER's Expertise I-II); non-unique lines (Ether Veiler I-V) keep their levels. The gear build also marks as unique the 12 materia whose text says "Not stackable" but weren't flagged (594 unique in all).
- [x] Checked on five events: every unit now holds Adventurer V alone. Test: "one level of a Not stackable line per unit".

## Phase 70: two boosts in one line v1.0.36 (2026-12-14)
- [x] Asked: does Wandering Warrior pass the once-per-unit check? Yes (unique, "Not stackable", one level). Found on the way: its HP +40% / DEF and SPR +20% were missing.
- [x] Cause: `gearEffects` read "Increase X by N%" with one "by" per line; "Increase HP by 40% and DEF and SPR by 20%" matched nothing. 204 item lines (159 materia, 45 equipment) and 1,401 lines of units' own passives were lost.
- [x] Fix: `splitBoosts` splits such a line into its parts (an ending like "when equipped with…" goes with each). Rebuilt units (passives: 1,065 of 1,746 forms changed) and gear (4,767 -> 4,854 items: 87 materia that had counted for nothing; 167 with new effects).
- [x] Compared old vs new data on the same parties (service worker blocked, else it serves the new files): Gilgamesh Chronicle Battle, Charlotte HP 35,090 -> 37,890, Bartz ATK 10,980 -> 11,835, Galuf HP 31,605 -> 32,605, Faris MAG 7,656 -> 8,600. On an older event, tanks trade HP for DEF/SPR (Wilhelm's materia: HP 60% SPR 40% -> HP 40% DEF 80% SPR 60%). Test: "a line with two boosts counts both".

## Phase 71: stackable materia can repeat on a unit v1.0.37 (2026-12-14)
- [x] Reported: Ronso Guardian can be equipped more than once. The optimizer kept every item to one per unit.
- [x] Fix (teamgear.js `optimize`): a materia that isn't unique (454 of 1,061) may repeat, up to 4, or up to `o.have(key)` copies; teamsave.js owned only passes the save's counts. Unique materia stay one per unit, their numbered levels one line (v1.0.35). Equipment unchanged.
- [x] On five events, repeats appear where they pay: Mood Maker ×2-4, Persistence ×2-4, Patriotic Recall ×2. Tests: "a stackable materia can go on a unit more than once…, up to the copies owned; a unique one once"; two older tests' mock materia marked unique (katana bonus) or limited to one copy (Ether Veiler levels).

## Phase 72: gear effects with conditions, and the rest of an item's benefits v1.0.38 (2026-12-14)
- [x] Reported: Uncollapsing Will's "HP +30% with a light shield" was not counted; asked to weigh every benefit of every item, and less for a unit that can't meet the condition.
- [x] gearEffects (tools/ffbe-team.mjs) keeps a line's condition: `c~<when>~<effect>`, when = T.<type worn> | N.<item worn> | E.<weapon element> | 1h / 2h (doublehand kind) | low (low HP), alternatives joined by "|". Before, ~200 item lines (and units' own passives) with such endings counted for nothing; 53 more items now have something to count (4,907).
- [x] teamgear.js `condFx(its, wpn, pas)` resolves them against the set being scored; the old t~<weapon>~<stat> keys became c~T.<weapon>~p<stat>. Reasons say when ("+30% HP with a light shield").
- [x] Also read and weighed: crit chance (physical hits), chain cap / speed, MP cost cut, counters, guts, Protect/Shell/Regen/Faith/Bravery (Auto) at battle start, "all stats", Confusion resistance, LB per turn with decimals. Low-HP boosts count a quarter, at most +25% (Lightspeed Jab's +180% DEF/SPR at low HP had filled every materia slot).
- [x] Collab items whose text ends "(Eight only)" go only to those units (Lightspeed Jab, Cheerleader, Power of the Sands).
- [x] Not counted: accuracy (no boss evasion data), jumps, espers/summons, exploration/gil/EXP, "enable unit to equip" grants. Known: Dearest Memories' +1000 ATK is Richt only in its text but not in the data.
- [x] Tests: light-shield bonus counts only with one worn and not for a unit that can't wear one (stacks ×4); conditions read off item lines; old katana / rod tests moved to the new keys.

## Phase 73: jump boosters for units that jump v1.0.39 (2026-12-14)
- [x] Asked: if a unit has jump abilities, favor jump boosters.
- [x] tools/ffbe-team.mjs: "Increase damage dealt by jump attacks by N%" read as `jmp` (68 items, and units' own passives); a form with an active skill that has a "jump delay" (or a skill named Jump with a delay) gets `jumps:1` in team-passives (42 units).
- [x] teamgear.js: for a unit with `jumps` or its own `jmp`, jump damage weighs like a killer, log(1 + jmp/100), capped at 800% with its own passives first; nothing for any other unit. Reasons show "+N% jump damage".
- [x] Checked: Dragoon Kain (Dark Symphony) gets Dragoon Lance, Dragoon's Gauntlet and Sworn Six's Pride - Wind. Test: a jumper takes a jump materia, a non-jumper doesn't; Kain and Freya marked; >50 boosters read.

## Phase 74: unit-only parts of an item v1.0.40 (2026-12-14)
- [x] Asked: Dearest Memories' +1000 ATK should count for Richt only.
- [x] tools/ffbe-team.mjs buildGear: a "(for X only)" inside an item's text marks the passive whose numbers all sit in that part with a `U.<unit>` condition (Dearest Memories' Short-Lived Days: `c~U.richt~fATK:1000`); the item's other passives stay for everyone. Only Dearest Memories matches today (the other mid-text "only" parts are nullifies, or name no unit).
- [x] teamgear.js condFx takes the unit's key; reasons say "+1000 ATK (Richt only)". Test: the data row, condFx for Richt vs another unit, and +1000 ATK in Richt's totals only.

## Phase 75: elemental resistance by damage, not attack count v1.0.41 (2026-12-14)
- [x] Asked: give attacks that hit the whole party, or hit harder, more weight in elemental resistance.
- [x] tools/ffbe-team.mjs bossOf: `abil.elW[e] = [one, all]` and `abil.dmgW = [one, all]`: every damaging attack by its use rate (usage(), now also `rate` per name, used at build and dropped) times its damage multipliers (2 when none given, capped 40), apart for one-target and party-wide attacks. Rebuilt team-events (871 files: only these fields added).
- [x] teamgear.js `elShare(f, e, role)`: (one·t + all) for the element over the same for all damage, t = 1 for a tank (cover / provoke), 0.2 for anyone else; old data without weights falls back to attacks carrying the element / all attacks. The 0.6 tank / 0.4 other weights and the 100% cap are kept.
- [x] Checked on four events, no page errors; resistances in suggestions 16 → 38 (Famfrit: Unsui Clothes, Water God's Protection). Tests: shares for party-wide vs single-target and harder hits, a hitter picks the Fire ring, fallback; every boss with attacks has elW/dmgW within its totals.

## Phase 76: tanks aim for 100%+ resistance only while they stay sturdy v1.0.42 (2026-12-14)
- [x] Asked (tanks): aim for 100%+ on the relevant elements only if enough HP, SPR and mitigation are kept for non-elemental or physical hits.
- [x] teamgear.js, tanks: resistance per element = share × (0.6·min(100, r)/100 + 0.25 when r ≥ 100 + 0.1 for 100–150% as an imperil buffer). optimize builds the set with no resistance first (`noRes`); its HP, DEF and SPR × 0.9 are the floor (`floor`); under it the score drops by 40 × the shortfall (HP fully, DEF by the bosses' physical share, SPR by the magic share). The sets found with and without the floor and without resistance are scored alike, the best kept (coordinate ascent stuck once: Blade Breaker Esther lost Wind and HP).
- [x] Mitigation: gear has almost none as passives (the unit's own skills give it); DEF, SPR and Protect / Shell at the start of battle stand for it.
- [x] Checked on four events, no page errors: Blade Breaker Esther HP 33,500 → 37,300 with Wind 100%; Rain Water 80 → 100% (HP −6%); Wilhelm stays at Water 70% (more would cost too much). Test: two 50% rings beat an HP ring; armor giving up a third of HP and DEF loses; 10 DEF less for 100% Fire wins.

## Phase 77: element resistance follows the fight's elements v1.0.43 (2026-12-14)
- [x] Reported: in Trial of the Creator (Maxwell: Light damage only) Minfilia's Flame Guard was shown as a plus.
- [x] Cause: the Element resistance job level was the unit's best party guard for any element (tools/ffbe-team.mjs: 70% → Solid), shown with that skill's line, whatever the fight.
- [x] team.js: ctxOf gives `els`, the elements the bosses deal damage with (null with no fight or no attacks read); `fightView(m, els)` lowers lv.elres to the best resEl among them (≥100 Strong, ≥50 Solid, >0 Light). Used for the party (coverage, status), the job words on cards, the picker and swaps; the unit's details say "For this fight: Light 70%".
- [x] Checked: Minfilia stays Solid in Trial of the Creator (Shining Guard, Light 70%) and Dark Symphony (Dark 70%); Rain (Fire guard only) drops to None in both. Test with mock units: Fire guard vs Light boss = 0, Light guard kept, no fight / no attacks read leaves it unchanged.

## Phase 78: why a unit gets no materia on export v1.0.44 (2026-12-14)
- [x] Reported: Garland had no materia after importing the exported save.
- [x] Cause, as the game has it: Garland (201000203) and Cloud of Darkness have 0 materia slots at 3–5★ and 4 at 6★ (unit forms data; Exvius Offline takes the count from the game's unit table, materiaCnt). A copy's slots are the length of its save materia list, so a 5★ copy has none and the export rightly writes none. 68 forms in the data have 0 slots.
- [x] The preview hid the materia rows without a word: it now says "Your 5★ copy has no materia slots in the game, so it gets no materia. Awaken it to a form with slots to wear them" (or how many fit when it's 1–3).
- [x] Test: a 0-slot copy is planned no materia and its materia list stays [] after writeParty.
- [x] Reverted (2026-12-14, asked): the preview note and its test are taken out; the user's Garland is 6★, so missing slot counts were not the cause. Asked before any further change.

## Phase 79: materia slots from the unit's form on export v1.0.45 (2026-12-14)
- [x] Reported: a 6★ Garland got no materia from Export to save (the v1.0.44 note was wrong for it and was reverted).
- [x] Cause (Exvius Offline source): awakening (`renew_unit_instance`) keeps the copy's materia list, so Garland 5★ (0 slots) → 6★ (4) keeps `[]`; the game takes the slot count from the form's master (`unit_materia_slots`) and pads with "0". The export read the list's length, so 0 slots.
- [x] teamsave.js `formSlots(members, unitOf)`: a copy's slots = its form's `slots` in data/units/<id>.json when larger than the list; the page passes `slots` to writeParty. save.js writeParty: the list is written max(list length, form slots) long (≤ 4), the shape a new copy gets (["0"] × slots), never shorter.
- [x] Test: a copy with [] and a 4-slot form gets 4 entries with materia, checkState clean; a smaller count never shortens a list.

## Phase 80: imperil follows the bosses' weaknesses v1.0.46 (2026-12-14)
- [x] Reported (screenshot): in Trial of the Creator Emperor Adel's Imperil showed Cold Weapon + (Wind 130%); Maxwell is weak to Dark. Proposed, then made at the user's yes.
- [x] team.js ctxOf `impEls`: the bosses' weak elements (weak needs and negative resistances), else every element with resistance ≤ 0, null without a fight. `fightView(m, { els, impEls })` lowers lv.imperil to the best imperil among them (≥125 Strong, ≥75 Solid, >0 Light, as the build rates it). The details say "For this fight: Dark 130% (Dark Sword +)", the skill found by `impSkill` (skills, and enhancements' last step as "Name +").
- [x] Checked: Adel vs Maxwell → Dark 130% (Dark Sword +), Strong; Dark Symphony (resists all but Light) → Light 130% (Light Ball +). Test: Wind-only imperil is none against a Dark weakness; no weakness → unresisted elements; no fight unchanged; 70% on the weak element is Light.

## Phase 81: elemental synergy in team damage v1.0.47 (2026-12-14)
- [x] Asked: with no boss weakness (or with one), aim for elemental synergy between units when weighing damage. Proposed, then made at the user's yes.
- [x] team.js `partyDmg(ms, c)`: per hitter, the best of its physical/magic elements and the party's imbues (physical only), each × (resistance/weakness multiplier + the party's strongest imperil on it / 200), capped 0.3–2.5; killers ×1.1. `focus` = the element with the most damage among the top five. meet `dmg` uses these rows; past 0.8 the curve flattens, so three full hitters are near (not exactly) full marks.
- [x] Damage section: a focus line (hitters, imperil and who brings it, imbue, boss weak) and the element on each bar.
- [x] Checked: Trial of the Creator → Fire focus (Emperor imperil 120%); Dark Symphony → Light (Agrias 130%); Gilgamesh → Fire, imbue (Fundamental Force), weak. Tests: aligned element + imperil beats a mix; imperil at half; imbue picked for a neutral hitter, not when resisted; weakness on top.
- [x] Found by the alternatives test: the page's fit read units through fightView (v1.0.46) but the alternatives and auto-pick read the raw imperil, so a preview showed 83% and gave 82%. `meet` now applies fightView itself (cached per context). Test: a Wind-only imperiler doesn't meet a Dark-weak fight's imperil need.

## Phase 82: alternatives re-plan the party's element v1.0.48 (2026-12-14)
- [x] Asked: alternatives should be considered with the adjustments after they're added; the user chose "re-plan the team's element" (over re-picking the rest of the team or re-gearing the candidate).
- [x] team.js `focusWords(pd, c)`: a party's element plan in words (hitters, imperil and who brings it, imbue, boss weak). altsFor runs partyDmg on the party with each candidate in; a line under it says "Old → New: …" when the element changes, "El: …" when the plan around it changes, else "Same El plan". The fit (meet dmg via partyDmg) already counted it. drawDamage's focus line uses focusWords.
- [x] Checked: Trial of the Creator (all "Same Fire plan"); Gilgamesh: Mercenary Ramza → "Fire → Wind: 3 hitters · imperil 130% (Fundamental Force) · imbue (Fundamental Force) · boss weak". Test: focusWords text, none without a hitter.

## Phase 83: Exvius Offline boss data for events with no wiki page v1.0.49 (2026-12-16)
- [x] Asked: Abyss Hole - Floor 55 wasn't in the Team Builder (a Japan-only Bravely collab with no wiki page). The offline app's data has each boss's stats, resistances and skills (not its AI); proposed building boss data from it for the offline-only events, made at the user's yes.
- [x] tools/ffbe-eo-bosses.mjs: fetch pins Exvius Offline v0.2.7 (7675a905) event_encounters.json, event_battles.json (English monster names), battle_skill_translations.json and the F_MISSION_PHASE / F_BATTLE_GROUP / F_MONSTER / F_MONSTER_PARTS / F_MONSTER_SKILL_SET / F_MONSTER_SKILL tables into tools/cache/eo-battle/. build: for each offline event with no key, each battle's last wave (the bundle the app serves, else the tables), bosses = flagged or a fifth of the top HP or more, one stage per boss set, ten hardest kept; skills written in the wiki's words (skillWords: effect codes 1/14/43 physical, 15 magic, 40 hybrid, 41 fixed, 9 % HP, 25 drain, 6/34 ailments, 35/112 death, 88/86 stop, 60 charm, 68 berserk, 24 breaks, 3 buffs, 33 resistance, 59 dispel, 101/115/116 mitigation, 54 evade, 127 barrier, 16/26 heals; area 0 self/1 one/2 all/3 random, target 1 party/2 its side/3 itself; attack type 1/2/3, 4 with damage = "Physical*", fixed); then ffbe-team.mjs bossOf (now takes fields too) and needsFor, as for the wiki. Missions from the battles' challenges (missionsOf). Writes team-events/eo-<area>.json and rows with server "EO". Names: offline local names, then model (dictionary id) names; 73 of 973 bosses stay Japanese.
- [x] Decoding checked against the wiki on skills both have (damage multipliers, elements, targets, ailments with chances, imperil, breaks, buffs, mitigation, death, stop, berserk, charm, dispel, % HP); race field checked on 22 bosses.
- [x] ffbe-team.mjs events keeps the eo- rows and files (checked: a rebuild changes nothing). Page: "Exvius Offline" in the picker, "N skills" and a no-attack-order note on the boss card, the source note credits Exvius Offline; Event page goes to #/event/eo-<area>. Credit lines in game.json and NOTICE.md.
- [x] 170 events, 973 bosses, 5834 skills. Tests: skillWords on six wiki-checked skills, a dispel, an ignored code, bossOf on fields; eo-772 Arlan Weld (10M HP, Wind 200, dispel, stop, avoid Wind, mitigation, "Use 4 or more limit bursts").

## Phase 84: Port from the other version of the companion (v1.1.2) v1.0.50 (2026-12-19)
- [x] Asked: compare with the other version of the companion (now v1.1.2) and bring over the vision card and item effect filters, search by nickname or effect, quest party rules, the Skills page and the Tier List, plus its wider event list and party rules, with our skill data.
- [x] Copied as they are: app fx.js, itemfx.js, skillkey.js, skills.js, tiers.js, partyrules.js, search-index.js; tools effect-tags.mjs, ffbe-itemtags.mjs, ffbe-skills.mjs, ffbe-tiers.mjs, ffbe-rules.mjs (reference only: its tables aren't in this repo's cache), ffbe-search.mjs, check-search.mjs, unit-aliases.json, tier-community.json; data party-rules.json as built there. i18n.js is an English-only stub (nm, tr, both).
- [x] Merged: views.js filter sheet gets multi-select groups and fxGroup / fxHints / fxLines / typePill / hitTags; the search box and page take theirs (combo, grouped suggestions); core.js re-exports search from search-index.js. visioncards.js three-way merge (our box button kept). items.js: their list (itemsView) only; our item page stays. app.css three-way merge (clean). main.js routes #/skills, #/skill/<name>, #/tiers; Skills in the nav; Tier list button on Units; units.js exports uIcon and rarityChip; game.json kindIcons; sw.js precache list.
- [x] Built on our data: item-tags.json 214 tags on 6,203 items, visioncard-tags.json 358 cards, skills.json 26,680 skills, tiers.json 1,276 units, search.json 27,295 entries (check-search: all good). Skills icons: our unit records carry none, so tools/skill-icons.json keeps theirs by skill name (23,692) and the 335 icon files we lacked were copied. Fixed in ffbe-skills.mjs: an enhancement whose skill the unit's lists don't name (Dark Fina's Thundaga) joins the version with the same upgrade path instead of making a new one.
- [x] Wider event list: ffbe-eo-bosses.mjs build now covers every offline event the wiki has no boss data for (431; was only events with no wiki page, 170), keeps enemies with no skills in the tables (name, HP, weaknesses, race), gives each fight its rule and "no companion", keeps each ruled fight beyond the ten hardest, and adds one "All N battles" entry where the tables tell nothing apart (121). One event of theirs (area 921) is only in newer Exvius Offline data.
- [x] Party rules: ffbe-team.mjs partyRules (also `node tools/ffbe-team.mjs rules`, run by events and by eo-bosses build; safe to rerun): wiki events get their rule by difficulty label or the one shared rule (62; 9 rules as quests of their own), q-<area> for the rest (66; "Dark Visions Abys" spelled right). team-events rows gain an 11th field, rule. Team Builder: rules loaded with the unit data; auto-pick and the friend keep to the rule, no friend when the missions say no companion; the picker hides barred units (a search still shows them, marked and disabled); slots say Not allowed; a rule box with the rule's words and what the party breaks; warnings list it; q- quests have no event link. Our gear picker chooses no vision cards, so card bans show only in the rule text.
- [x] Credits: Exvius Offline's rule tables added to its lines in game.json and NOTICE.md. README build order lists the new steps.
- [x] Tests: eo- events may now have a wiki page with no boss data, 400+ of them; party rules (rule column, every q- fight's rule known, a Dark Visions ban, no two of the same unit).

## Phase 85: Item page extras from the other version of the companion v1.0.51 (2026-12-19)
- [x] Asked what "the details page" was (the item page, which v1.0.50 kept as ours); listed what theirs adds; made at the user's yes.
- [x] Our item cache (datamines, wiki pages) isn't in this repo, so the fields their item build adds come from its built files: tools/item-extras.mjs take <their data/items> writes tools/item-extras.json (5,907 items); apply lays it over data/items/*.json, items.json and team-gear.json, matched by key, safe to rerun (README build order: after items). 2,952 English names (jpName keeps the Japanese; the effect line's skill name follows), 1,318 wiki usage notes, 527 fragment conversions, 1,656 items' skills renamed or given who they are for (1,134), 770 shops' offers with crafts / unit and card ids / wiki icons (13 not matched). Their 15 items we don't have are left out.
- [x] items.js item page: title and "Japanese name: … · English from Exvius Offline / our own translation"; "Can only be worn by" in words (partyrules.js reqSay); granted skills link to #/skill/<name> with typePill and hitTags, and "Only for:"; recipe-book icon for a recipe with no book record (game.json recipeIcons); Fragment conversion card (on the offline side, where Exvius Offline gives the unit); buyLink for offers; "What it is for" from the wiki. Our layout (side column) and description kept.
- [x] Rebuilt item-tags, skills (26,553: Japanese gear skills now share their English names; 1,000 more with an icon), search (check-search: all good). Test: the knife's English name and effect line, who skills are for, Cloud's fragment conversion, a second apply changes nothing.

## Phase 86: Boss stats and the damage estimate v1.0.52 (2026-12-20)
- [x] Proposed a damage simulator (estimate, then a Damage/Balanced/Survival slider, then manual attacks); the user asked whether Exvius Offline's exact stats would help; agreed on stats + estimate first (the slider waits for a yes).
- [x] tools/ffbe-eo-bosses.mjs: F_MONSTER_PARTS_MST's ATK, DEF, MAG, SPR as b.st [ATK, DEF, MAG, SPR] on eo- bosses, and on wiki bosses matched to their event's battles by exact HP, else name within 5% HP, else name and exact HP over the whole table: 629 of 1,179 wiki bosses, 2,516 of 3,066 in all. Must run after ffbe-team.mjs events (which writes the wiki files without st).
- [x] tools/ffbe-team.mjs: a raw column per unit (best physical and magic multiplier a turn with casts, casts, party ATK/MAG buff %, DEF/SPR break %, mitigation), so the page has numbers and not just scores.
- [x] teamgear.js damageEstimate: ATK² ÷ DEF / MAG² ÷ SPR × multiplier × (1 + killers) × element (resistance less imperil) × level (1 + level ÷ 100) × 0.925 average spread; buff on base stats, breaks capped at 95%; typical stats by HP where a boss has none; chain ×2.5 shown on its own. team.js draws it after the gear cards (gear totals and killers); a note when the party deals over 20× the boss's HP (old fights against late units: skill multipliers in the hundreds are the game's own). fmt.compact gains B and T.
- [x] Tests: the formula on a mock party; Arlan Weld's stats; every unit's raw column and the stats counts.

## Phase 87: Enhancements by date and by save, buff sources v1.0.53 (2026-12-20)
- [x] The user asked why the estimate showed a 250% buff: Primm's Rush+2. Proposed naming the source and using the save's enhancement level; the user asked whether Primm had +2 by the event (24 Jul 2017): no (her first Global batch was 17 Aug 2017, without Rush; the wiki never lists Rush). Proposed dating enhancements across the Team Builder; made at the user's yes.
- [x] `ffbe-team.mjs awaken`: the wiki's Ability Awakening pages (main, /2017, /2018, /2019) -> tools/awaken-dates.json (1,157 enhancements, 46 batches, through 2021-02-25; whole-unit batches as "*"). 1,150 of 1,153 match our unit and skill names.
- [x] `units` step: data/team-enh.json, 748 units whose enhancements change their rows: a version with none, then one per batch date (cumulative); rows equal to the full ones as 0. Undated enhancements (502 units have one) only in the full rows; a Japan-only unit's are dated with the unit. raw gains the skills behind the ATK/MAG buffs and DEF/SPR breaks.
- [x] team.js: D.pick(id, copy) picks the last version allowed by the event date (D.enhCut, set by syncEnh() on each draw from the Equipment date switch; members and the pool are made again when it changes) and by the save copy's enhancements (account owned[].up via save-map up names; Japanese-only names count as can't-tell; a friend's unit ignores your copy). The estimate names buff and break sources and lists what was left out and why.
- [x] Tests: the batches and Primm's versions (40% / 250%); the page by date, with the switch off, and with a made-up save whose Primm has only Molotov +2.

## Phase 90: Break resistances, minimum-turn missions, weapon variance v1.0.56 (2026-12-21)
- [x] The user asked why the estimate looked exaggerated (Grand Seraph Ultima: 268M a turn on 4M HP). Found that the boss is immune to ATK/DEF/SPR breaks, but the estimate applied an 85% SPR break (SPR 25 -> 4, x6.25), and that `breakImmune` was false whenever the text also said "Vulnerable to MAG break". Skill modifiers (Flare 70x, Curse Flare 1,100x) and the formula match the wiki. Fixed all three at the user's yes.
- [x] teamgear.js: breakResOf(other) per stat (immune 100, "resistant (N%)", "partial" 50, vulnerable 0); damageEstimate, quickTurns break only what lands; variance(set): the right hand's weapon (one-handed 1.15, two-handed 1.5 / 1.55 / bow 1.6), dmgIn.wv, shown in the table.
- [x] tools/ffbe-team.mjs: the same breakResOf; breakImmune = every stat immune; the breaks need weighs 1 when no DEF/SPR break lands; "turns or more" / "at least N turns" missions are "other". Data patched in place (13 bosses, 114 breaks needs, 2 missions) rather than rebuilt, since a rebuild drops the EO stats added by another step.
- [x] Tests: breakResOf cases, the app and tool agreeing on every boss, the estimate and quick count with immune and half-resisted breaks, variance, missions.

## Phase 89: Turn-limit missions drive the estimate, auto-pick and gear v1.0.55 (2026-12-21)
- [x] The user turned down a standing turn target ("only if a mission requires it") and dropped the presets; built the mission-driven version at their yes.
- [x] teamgear.js: turnsFor (turns per wave from the estimate, chained too), moreFor (damage factor the limit needs), quickTurns (gearless count for auto-pick, cached per unit), partyPlan(..., turn): when short, damage dealers get ATK/MAG weight and killers x1.5.
- [x] team.js: withMissions turns a "Clear within N turns" mission into one "turns" need (tightest limit) instead of bumping damage and breaks; meet scores it 1 on track, 1/(1+log10(turns/limit)) when short; the quick count is calibrated to the estimate once gear is in. Estimate line (.test-turn) with the per-wave count and the caveat; mission list state.
- [x] Tests: withMissions, turnsFor/moreFor/quickTurns and meet on mocks, partyPlan short/on track, the page on City of Daemons (line, mission list, auto-pick with the mission takes fewer turns than without).

## Phase 88: Whole-party gear, job per unit, folding sections v1.0.54 (2026-12-20)
- [x] Asked for other takes on the slider (turn target, three-way, slot layout, presets, units vs gear) and how an unfavourable kept unit is handled (the rest of the party adjusts; gear did not). Recommended the whole-party gear pass with the kept unit's job and a note first; measured the Equipment section (about 0.8 s desktop, 2 s at 4x CPU) and proposed showing the first sets, then refining. Made at the user's yes; the slider (turn target, then presets) waits.
- [x] teamgear.js: optimize takes o.role and o.boost (extra stat weights, resistance and ailment multipliers, Regen); partyPlan(cards, fight, est, userRoles) reads the first pass and the estimate: a damage unit under 10% of the party's damage (and under a quarter of the top) with a Solid other job is geared for it, a non-damage unit dealing the most (35%+) for damage; elements with 10%+ of the damage and no party skill resisting them (non-tanks x3), ailments nobody cures (x5), no Solid healer (HP, Regen), no Solid cover against single-target hits (DEF/SPR). gearCards(..., plan): "Gear it as" chips, "For the party" lines, "Adjusted for the party" marks; reuse of unchanged sets.
- [x] team.js drawGear: first pass shown, then the plan and the changed units geared again (cached by plan), then "How the party works" and the estimate redrawn. Export to save's owned-only gear follows the plan (planGear opts).
- [x] views.js: every section a jump bar points to gets a fold button on its heading (remembered per page kind and section, store "folds"); pressing its tab opens it.
- [x] Tests: partyPlan on a mock party (support switch, gaps, your pick, the optimizer gearing as a tank); the page (note, adjusted marks, job chips, folding remembered and opened by its tab).

