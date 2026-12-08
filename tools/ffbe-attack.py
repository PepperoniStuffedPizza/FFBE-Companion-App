"""Render each unit form's basic attack (unit_atk_cgs) for the unit page's tap-to-attack, and record where it sits.

The unit page shows the idle animation (unit_idle_cgs, assets/units/idle/) or the battle stance (unit_standby_cgs,
assets/units/anim/), each drawn on its own canvas: the box around every part of every frame (tools/ffbe-anim.py).
An attack swings further than either, so its canvas is larger and starts somewhere else. For each form this writes
  site/games/ffbe/assets/units/atk/<form id>.webp     the attack, played once (lossy WebP: it is shown for a second)
  site/games/ffbe/data/unit-atk.json                 { form id: [ms, dxIdle, dyIdle, dxBattle, dyBattle] }
ms is the attack's length; dx/dy is where the attack canvas's top-left corner is, in game pixels, measured from the
idle (or battle) canvas's top-left corner, so the page can lay the attack exactly over the figure it replaces.

Inputs: the extracted packs in tools/cache/cdn/anim-gl and anim-jp (unit_anime_*.png, unit_cgg_*.csv and the
unit_<action>_cgs_*.csv timelines; extract unit_atk_cgs with tools/cpk_extract_all.py, see tools/ffbe-cdn.md).

usage: python -I tools/ffbe-attack.py [ids file|-] [quality=50]      (from the project folder, in the ffbe-ocr image)
  '-' (default) does every form that has an idle or battle animation on the site. Existing files are skipped, but the
  JSON is rebuilt from every form each run."""
import csv, io, json, os, sys
from PIL import Image, ImageChops

INS = ['tools/cache/cdn/anim-gl', 'tools/cache/cdn/anim-jp']
SITE = 'site/games/ffbe'
OUT = os.path.join(SITE, 'assets', 'units', 'atk')
DATA = os.path.join(SITE, 'data', 'unit-atk.json')
ids_arg = sys.argv[1] if len(sys.argv) > 1 else '-'
quality = int(sys.argv[2]) if len(sys.argv) > 2 else 50
os.makedirs(OUT, exist_ok=True)


def find(name):
    for d in INS:
        p = os.path.join(d, name)
        if os.path.exists(p):
            return p
    return None


def rows(path):
    res = []
    for r in csv.reader(io.StringIO(open(path, encoding='ascii', errors='replace').read())):
        while r and r[-1] == '':
            r.pop()
        if r:
            res.append(r)
    return res


class Form:
    """One form's sprite sheet and part groups (the same reading as tools/ffbe-anim.py)."""
    def __init__(self, fid):
        self.sheet_p, cgg_p = find(f'unit_anime_{fid}.png'), find(f'unit_cgg_{fid}.csv')
        self.ok = bool(self.sheet_p and cgg_p)
        self.fid, self.sheet, self.cache, self.groups = fid, None, {}, []
        if not self.ok:
            return
        for r in rows(cgg_p):
            n = int(r[1]); parts = []
            for i in range(n):
                f = r[2 + 11 * i: 2 + 11 * (i + 1)]
                if len(f) < 11:
                    break
                parts.append(tuple(int(float(v)) for v in f))
            self.groups.append(parts)

    def timeline(self, action):
        p = find(f'unit_{action}_cgs_{self.fid}.csv')
        if not p:
            return None
        t = [(int(r[0]), int(float(r[1])), int(float(r[2])), max(1, int(float(r[3])))) for r in rows(p) if len(r) >= 4]
        return t or None

    def piece(self, p):
        x, y, flip, blend, op, rot, sx, sy, w, h, page = p
        key = p[2:10]
        if key not in self.cache:
            if self.sheet is None:
                self.sheet = Image.open(self.sheet_p).convert('RGBA')
            im = self.sheet.crop((sx, sy, sx + w, sy + h))
            if flip in (1, 3): im = im.transpose(Image.FLIP_LEFT_RIGHT)
            if flip in (2, 3): im = im.transpose(Image.FLIP_TOP_BOTTOM)
            if rot % 360: im = im.rotate(-rot, expand=True, resample=Image.NEAREST)
            if op < 100:
                im.putalpha(im.getchannel('A').point(lambda v: v * op // 100))
            self.cache[key] = im
        return self.cache[key]

    def parts(self, g):
        return [p for p in (self.groups[g] if g < len(self.groups) else []) if p[10] == 0 and p[8] > 0 and p[9] > 0]

    def box(self, tl):
        """The canvas ffbe-anim.py draws this timeline on: (x0, y0, x1, y1), 2 px of margin."""
        boxes = []
        for g, ox, oy, _ in tl:
            for p in self.parts(g):
                im = self.piece(p)
                cx, cy = p[0] + ox + p[8] / 2, p[1] + oy + p[9] / 2
                boxes.append((cx - im.width / 2, cy - im.height / 2, cx + im.width / 2, cy + im.height / 2))
        if not boxes:
            return None
        return (int(min(b[0] for b in boxes)) - 2, int(min(b[1] for b in boxes)) - 2,
                int(max(b[2] for b in boxes)) + 2, int(max(b[3] for b in boxes)) + 2)

    def frames(self, tl, box):
        x0, y0, x1, y1 = box
        W, H = x1 - x0, y1 - y0
        out, durs = [], []
        for g, ox, oy, delay in tl:
            canvas = Image.new('RGBA', (W, H), (0, 0, 0, 0))
            for p in reversed(self.parts(g)):
                im = self.piece(p)
                cx, cy = p[0] + ox + p[8] / 2 - x0, p[1] + oy + p[9] / 2 - y0
                pos = (int(round(cx - im.width / 2)), int(round(cy - im.height / 2)))
                if p[3] == 1:  # additive glow
                    layer = Image.new('RGBA', (W, H), (0, 0, 0, 0)); layer.paste(im, pos)
                    prem = Image.composite(layer.convert('RGB'), Image.new('RGB', (W, H)), layer.getchannel('A'))
                    rgb = ImageChops.add(canvas.convert('RGB'), prem)
                    alpha = ImageChops.lighter(canvas.getchannel('A'), layer.getchannel('A'))
                    canvas = Image.merge('RGBA', (*rgb.split(), alpha))
                else:
                    canvas.alpha_composite(im, pos)
            out.append(canvas); durs.append(round(delay * 1000 / 60))
        return out, durs


def site_ids():
    have = set()
    for d in ('idle', 'anim'):
        p = os.path.join(SITE, 'assets', 'units', d)
        have |= {f.rsplit('.', 1)[0] for f in os.listdir(p) if f.endswith('.webp')}
    return sorted(have)


def one(fid):
    """Render one form (unless its file exists); returns (fid, meta row or None, 'made'/'kept'/reason)."""
    try:
        f = Form(fid)
        if not f.ok:
            return fid, None, 'no sheet'
        atk = f.timeline('atk')
        ab = f.box(atk) if atk else None
        if not ab:
            return fid, None, 'no attack'
        it, st = f.timeline('idle'), f.timeline('standby')
        ib, bb = (f.box(it) if it else None), (f.box(st) if st else None)
        dest = os.path.join(OUT, f'{fid}.webp')
        state = 'kept'
        if not os.path.exists(dest):
            frames, durs = f.frames(atk, ab)
            # loop=1: played once; the page swaps back to the idle figure when it ends
            frames[0].save(dest + '.part', 'WEBP', save_all=True, append_images=frames[1:], duration=durs, loop=1,
                           lossless=False, quality=quality, alpha_quality=80, method=4,
                           allow_mixed=True, minimize_size=True)  # lossless is 3x larger; at the page's 2.4x scale q50 looks the same
            os.replace(dest + '.part', dest)
            state = 'made'
        ms = sum(round(d * 1000 / 60) for *_, d in atk)  # the same rounding as the frame durations
        rel = lambda b: [ab[0] - b[0], ab[1] - b[1]] if b else [None, None]
        return fid, [ms, *rel(ib), *rel(bb)], state
    except Exception as e:
        return fid, None, f'error {e}'


if __name__ == '__main__':
    from multiprocessing import Pool
    ids = site_ids() if ids_arg == '-' else [l.strip() for l in open(ids_arg) if l.strip()]
    meta = json.load(open(DATA)) if os.path.exists(DATA) and ids_arg != '-' else {}
    count = {}
    with Pool(max(1, (os.cpu_count() or 2) - 1)) as pool:
        for i, (fid, row, state) in enumerate(pool.imap_unordered(one, ids, chunksize=4)):
            if row: meta[fid] = row
            key = state if state in ('made', 'kept', 'no attack', 'no sheet') else 'error'
            count[key] = count.get(key, 0) + 1
            if key == 'error': print(fid, state, flush=True)
            if i % 250 == 0: print('progress', i, '/', len(ids), flush=True)
    json.dump(dict(sorted(meta.items())), open(DATA, 'w'), separators=(',', ':'))
    print(count, 'in data', len(meta))
