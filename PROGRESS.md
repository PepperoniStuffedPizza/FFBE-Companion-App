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

## Phase 28: Team Builder leaves out reserves and units not out by the event v1.0.9 (2026-12-08)
- [x] Asked for: when team building, filter out units in my reserves, or units not yet available on the chosen event's release date.
- [x] Reserves: a new mark on box units (`reserve: { uid: 1 }` in the box, per side, kept by Export / Import). Set it in My Box (the unit editor's "In reserve" switch, a Reserve tag on the tile and a Reserve filter) or in the Team Builder (a slot's "Move to reserves"). A "Leave out: units in my reserves" switch (on by default, `nr=0` turns it off) keeps them out of auto-pick, the picker and "Best in your box"; never the friend slot.
- [x] Event date: with an event chosen, "Leave out: units not out by the event" (on by default, `od=0`) uses the event's start date and server from team-events.json. A unit counts as out by its Global date (or Japan date, then Global, for a Japan event); undated units count as out; NV entries (which carry their original unit's date, e.g. NV Jake: 2017) wait for Neo Vision; on Global, 7★ forms wait for 29 Mar 2018 and NV for 20 Aug 2020, and a unit drops to its best form out by then. Applies to auto-pick (friend included), the picker (with a "N left out" count) and recommended units; slots and weak spots flag a unit that was not out yet.
- [x] Checks (Playwright, 80-unit test box, Akademeia 2018 GL, a 2023 JP event, goal mode): no unit or form released after the event and no reserve picked, picker counts, reserve toggles in both places, switches off restore the old picks; 0 page errors.
- Limits: Japan's own 7★ and NV dates are not in the data, so Japan events only check unit release dates. The game save has no reserve field the reader keeps, so reserves are marked by hand.
- Built and signed the first fork APK (v1.0.7 build 8) with a new release key kept outside the repository; merged upstream v1.0.7 and v1.0.8 before releasing this as v1.0.9.

## Phase 29: clears and strategy from the wiki, better boss reading, new jobs, estimated dates v1.0.10 (2026-12-09)
- [x] Asked: why auto-pick ignores the units in the wiki's clear videos (e.g. The Ambitious Engineer and the Darkening Cloud); then "do the best you can".
- [x] `ffbe-team.mjs events`: abilities read from mstable templates, Name/Effect wikitables (empty placeholder rows skipped) and `'''Name:''' effect` bullets; attack-section headings (Abilities, Preemptive, Strategy…) no longer count as fights. 5,169 → 5,888 attacks; fights with none read 479 → 381 (the rest are empty tables on the wiki).
- [x] Event files gain `clears` (Videos tables: label, player, notes, units, friend, YouTube URL; 400 events have some), `strategy` and `strategyUnits`.
- [x] Needs: `neutral`, `reflect`, `resel`, `guard`, `dispel`, `clear`; per-element avoid rows only when bosses resist under 4 elements and not for an element another boss is weak to; magic tank weighted down when magic is mostly party-wide.
- [x] New families (appended, so old digit positions hold): dispel, guard, elres, noreflect; per-unit element resistance `resEl`. Undated units get `est` dates (235).
- [x] Page: "Clears by other players (N)" (6 shown, Show more), strategy notes, why-text "a place in N of the wiki's clears".
- [x] Checks: Playwright on the event, date filter on/off: picks include clear units (Delita, Wilhelm, Zargabaath, Rosa…), no page errors.
- Limits: break type isn't split by stat; estimates are approximate; Rikku's water resistance on the wiki isn't in her unit data.

## Phase 30: rarity on recommended units v1.0.11 (2026-12-09)
- [x] Asked: show the rarity on Recommended units, as available by the content's release date.
- [x] `recTile` shows the tier under the name (gold, NV in blue); with the date limit on it is the best form out by the event start, and the tooltip names the later top form. "Best in your box" names carry the tier too.
- [x] Checked on The Ambitious Engineer and the Darkening Cloud: date on gives 6★/5★/4★ (Delita 6★, later NV EX3; Ramza 6★, later 7★), date off gives NV EX3; no page errors.

## Phase 31: rarity on recommended units only with the date limit v1.0.12 (2026-12-09)
- [x] Asked: ignore the rarity change when "units not out by release date" is unchecked. With `od=0` the tiles, "Best in your box" names and footer are as before v1.0.11.

## Phase 32: v1.0.12 reverted v1.0.13 (2026-12-09)
- [x] Asked: revert the last change. Recommended units show rarity again whether or not the date limit is on (as in v1.0.11). Released as v1.0.13 so the APK installs over v1.0.12.

## Phase 33: clear the Build for goal v1.0.14 (2026-12-09)
- [x] Asked: the Build for goals (All-round, Damage, Tanky, Easy to use) couldn't be unselected. Tapping the chosen goal again now clears it (`goal=none`, kept in the address and last team). With no goal and no event: no needs, the fit shows "–" with a hint, Auto-pick is disabled (and says why if reached), the picker sorts by damage power.
- [x] Checked: clear, reload keeps it cleared, pick Damage and auto-pick, clear with a full party, every tab: 0 page errors.

## Phase 34: attack frequency and normal attacks for cover needs v1.0.15 (2026-12-09)
- [x] Asked: why auto-pick didn't add a magic cover unit for The Ambitious Engineer and the Darkening Cloud. Cause: cover was weighed by counting listed abilities (7 of 8 magic attacks party-wide → magic cover 0.8), ignoring that Famfrit's single-target Briny Cannonade comes every other turn (every turn once Cid is down), and Cid's up to 8 normal attacks a turn were not read at all.
- [x] `patternsIn()` + `abil.use` in `ffbe-team.mjs`; ptank/mtank weights from use-weighted shares; targets with no column are read from the effect text, unknown ones left out (fixes hybrids and blank targets counting as single-target). Wave 2 now: magic cover 2, physical cover 2 (normal attacks). Across all events: magic cover up in 4 groups, down in 13 (all-party-wide magic), physical cover changed in 33.
- [x] What to bring: "No unit out by <date> had it yet." when the date limit leaves no unit with that job (here magic cover: on Global by July 2017 only White Knight Noel had it, at 7★, which came in March 2018).
- [x] Checks: event with date on/off (date off auto-pick adds Daisy and Kimahri), 0 page errors.
