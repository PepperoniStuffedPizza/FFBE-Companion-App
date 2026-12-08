# Game art from the content-server dumps

The wiki never had icons for most Japan-only entries. The game's own files fill them. They come from the
end-of-service dumps of both content servers on archive.org:
https://archive.org/details/ffbe-eos-contentserver-archive (Global RAR 31 GB, Japan RAR 28 GB).

archive.org serves single files from inside a RAR, so only the packs needed here are fetched (about 1.1 GB in all).

## Steps

```
# 1. fetch packs (skips files already cached). JP paths start cdn.resource.exvius.com/lapis/resource/,
#    Global paths FFBE_GL/d3syu63yncawjw.cloudfront.net/lapis-static-prod/dlc_assets_prod/
sh tools/cdn-fetch.sh jp tools/cache/cdn/jp cdn.resource.exvius.com/lapis/resource/unit/unit1.cpk ...
#    JP:     unit/unit1..31.cpk, item/item1-2.cpk, beast/beast1.cpk, visioncard/visioncard1-3.cpk
#    Global: common_lang/sd/unit/Ver*_unit*_common.cpk (newest version of each), common_lang/sd/item/*,
#            en/sd/item/Ver13_item1.cpk, common_lang/sd/visioncard/*, en/sd/static_banner/gacha/main/*.png

# 2. unpack the PNGs (Python; the small ffbe-ocr image from step 3 works, as does any Python 3 image)
docker build -t ffbe-ocr -f tools/docker/Dockerfile.ocr tools/docker
docker run --rm -v "%CD%:/w" -w /w ffbe-ocr python -I tools/cpk_extract_all.py tools/cache/cdn/jp tools/cache/cdn/x-jp "^(unit_icon_|unit_ills_|item_|ability_|beast|vc_).*\.png$"
docker run --rm -v "%CD%:/w" -w /w ffbe-ocr python -I tools/cpk_extract_all.py tools/cache/cdn/gl tools/cache/cdn/x-gl "^(?!unit_anime_).*\.png$"

# 3. read the Global summon banners (creation date + printed text) for matching
docker run --rm -v "%CD%:/w" -w /w ffbe-ocr python -I tools/ffbe-banner-ocr.py "tools/cache/cdn/gl/FFBE_GL/d3syu63yncawjw.cloudfront.net/lapis-static-prod/dlc_assets_prod/en/sd/static_banner/gacha/main" tools/cache/cdn/gacha-main.json

# 4. copy what is missing into the site, then rebuild
docker run --rm -v "%CD%:/work" -w /work node:22-alpine node tools/ffbe-fill.mjs
#    then: ffbe-items build, ffbe-units build, ffbe-offline build, ffbe-extras build (in that order)
```

## How the files are stored (worked out 2026-12-01)
- **Packs:** CRI `.cpk`. The `@UTF` tables use the standard CRI XOR table encryption (seed 0x655f, multiplier 0x4115). Members can be CRILAYLA-compressed.
- **Per-member transform:** a member whose `UserString` is `CRI_CFATTR:<pack>-1` is scrambled.
  - The key is a 31-hash of its file name. The routine XORs the bytes and swaps the two halves of the file.
  - This routine is documented in Elvlin/exvius-offline (`decode_gl9_member.py`). `tools/cpk.py` reimplements it.
- **Names match the datamine:** `item_1000.png` (an item's `icon` field), `ability_9.png` (materia), `unit_icon_<entry id>.png` (56×38), `unit_ills_<entry id>.png` (the unit's full pixel sprite), `beast<esper id><rank>.png` and `beast_thum…`, and `vc_vignette_icon_s_<card id>.png` (the framed 192×256 card).
- **Global summon banners** are named by an opaque hash. Their mapping to banners was in a gacha table the live server sent, which wasn't archived. Each PNG carries a Photoshop XMP `CreateDate`, and each prints its units' names. `ffbe-extras.mjs` only accepts a banner when the creation date (5 days after to 40 days before the release) and the printed names both agree. The page marks the result *Inferred*.
- **Master tables** (`mst/Ver*_<token>.dat`) are AES-128-CBC: key = the table key padded to 16 bytes, IV `dZMjkk8gFDzKHlsx`, one base64 record per line. Table tokens and keys are in BraveHaxvius (`DataExtractor/files.json`).
  - Only `F_BANNER_MST` (home banners) was read, and it has no summon mapping.
- **Still not covered:**
  - Japan featured-summon banners: they weren't on the Japan content server.
  - Event banners for the "…of Unknown Origin" raids and some dailies: the area packs number their list banners (`global_spd_bn_list_00001`), and mapping those numbers needs another master table.
  - 7 items whose game record has no icon at all.

The game art is © SQUARE ENIX / gumi. It is used here for a personal, non-commercial fan reference.

## Unit idle animations (added 2026-12-01)
```
# unpack the sheets and timelines (JP + Global unit packs)
docker run --rm -v "%CD%:/w" -w /w ffbe-ocr python -I tools/cpk_extract_all.py tools/cache/cdn/jp tools/cache/cdn/anim-jp "^unit_(cgg|standby_cgs|anime)_.*\.(csv|png)$"
docker run --rm -v "%CD%:/w" -w /w ffbe-ocr python -I tools/cpk_extract_all.py tools/cache/cdn/gl tools/cache/cdn/anim-gl "^unit_(cgg|standby_cgs|anime)_.*\.(csv|png)$"
# ffbe-fill.mjs writes tools/cache/cdn/anim-ids.txt (each unit's top form); render, then run ffbe-fill again to map them
docker run --rm -v "%CD%:/w" -w /w ffbe-ocr python -I tools/ffbe-anim.py tools/cache/cdn/anim-gl,tools/cache/cdn/anim-jp site/games/ffbe/assets/units/anim tools/cache/cdn/anim-ids.txt standby webp
# every form of every unit (the unit page's star switch): ffbe-forms.mjs writes anim-ids-forms.txt and copies the stills
docker run --rm -v "%CD%:/work" -w /work node:22-alpine node tools/ffbe-forms.mjs
docker run --rm -v "%CD%:/w" -w /w ffbe-ocr python -I tools/ffbe-anim.py tools/cache/cdn/anim-gl,tools/cache/cdn/anim-jp site/games/ffbe/assets/units/anim tools/cache/cdn/anim-ids-forms.txt
# where each sprite meets the ground (seats units on the unit page's base), then ffbe-units.mjs build
docker run --rm -v "%CD%:/w" -w /w ffbe-ocr python -I tools/ffbe-ground.py
```

## Tap-to-attack (added 2026-12-08)
```
# the basic-attack timelines, next to the sheets above
docker run --rm -v "%CD%:/w" -w /w ffbe-ocr python -I tools/cpk_extract_all.py tools/cache/cdn/gl tools/cache/cdn/anim-gl "^unit_atk_cgs_.*\.csv$"
docker run --rm -v "%CD%:/w" -w /w ffbe-ocr python -I tools/cpk_extract_all.py tools/cache/cdn/jp tools/cache/cdn/anim-jp "^unit_atk_cgs_.*\.csv$"
# every form with an idle or battle animation: assets/units/atk/<id>.webp + data/unit-atk.json (length, offsets); uses all cores
docker run --rm -v "%CD%:/w" -w /w ffbe-ocr python -I tools/ffbe-attack.py
```
Also in the packs, if ever wanted: magic_atk, limit_atk, win, move and dying timelines (same format).
- **The format:** `unit_cgg_<id>.csv` holds the part groups. Each row is `anchor, count`, then 11 fields per part: `x, y, flip (1 h / 2 v / 3 both), blend (1 additive), opacity %, rotation°, sheet x, y, w, h, page`. Parts are listed front to back.
- **The timeline:** `unit_standby_cgs_<id>.csv` has one row per frame: `group, x, y, delay` (in 1/60 s).
- **Other actions:** `limit_atk`, `atk`, `magic_atk`, `win`, `move` and `dying` use the same files. Pass the action name instead of `standby`.
- **Output:** animated WebP (lossless, with soft alpha for the glow parts), 34 MB for all 1,642 units. `gif` also works, but GIF has only on/off transparency, so glows lose their soft edges.

## Event-list banners (added 2026-12-01)
- `dungeons.json` (datamine) names each event dungeon's list banner in `icon` (for example `global_spd_bn_list_00194.png`), next to the English dungeon and area names.
- The files are in the English area packs: `en/sd/area/*.cpk`. Unpack them into `tools/cache/cdn/x-area` with the pattern `bn_list.*\.png$`.
- `ffbe-extras.mjs` matches events to dungeon or area names, also trying "Clash of Wills: <title>" and the title without "(Month Year)".
- Master tables can also be decrypted with `tools/mst-decode.mjs <file.dat> <key> <out.jsonl>`. `F_ICON_MST` and `F_AREA_MST` were checked this way: icon ids encode the area (7530101 = area 753; suffix 01 is the first run, 02 its last day, 03 a re-run).
