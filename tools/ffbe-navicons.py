"""Nav icons for Events and Expeditions, cut from the game's own home and quest menu art.

Source: Exvius Offline's data packs (used with permission, see NOTICE.md), already in tools/cache/offline/client/res/:
  Ver162_resources_tutorial.cpk  image/ui/quest/quest_ext3.png + .plist   frame sp_dungeon_icon1.png  (the Vortex button:
                                                                          events and trials live in the Vortex)
  Ver202_resources.cpk           image/ui/expedition/../home/mypage_ext2  frame mypage_expedition3.png (the home screen's
                                                                          Expedition compass)
Unpack those atlases into tools/cache/offline/client/ui/menu-art/ first (tools/cpk.py extract <cpk> <dir> <pattern>).
Both frames have words drawn on them ("Vortex", "???"), so only the picture above the words is kept, with soft edges.

usage: python -I tools/ffbe-navicons.py      (from the project folder; the ffbe-ocr image has Pillow)
writes site/games/ffbe/assets/img/nav-events.webp, nav-expeditions-2.webp (96 x 96; -2 since the brightened compass,
 so browsers that cached the dark one for a week fetch the new file) and lapis-icon.webp (64 x 64)."""
import os, plistlib, re
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter

SRC = os.path.join('tools', 'cache', 'offline', 'client', 'ui', 'menu-art')
OUT = os.path.join('site', 'games', 'ffbe', 'assets', 'img')
nums = lambda s: [int(x) for x in re.findall(r'-?\d+', s)]

def frame(atlas, name):
    fr = plistlib.load(open(os.path.join(SRC, atlas + '.plist'), 'rb'))['frames'][name]
    x, y, w, h = nums(fr.get('textureRect') or fr.get('frame'))
    rot = fr.get('textureRotated', fr.get('rotated', False))
    im = Image.open(os.path.join(SRC, atlas + '.png')).convert('RGBA').crop((x, y, x + (h if rot else w), y + (w if rot else h)))
    return im.transpose(Image.Transpose.ROTATE_90) if rot else im

def soft(im, inset, blur):
    """Fade the picture out towards an ellipse, so cut-off edges and leftover lettering vanish."""
    m = Image.new('L', im.size, 0)
    ImageDraw.Draw(m).ellipse((inset, inset, im.width - 1 - inset, im.height - 1 - inset), fill=255)
    m = m.filter(ImageFilter.GaussianBlur(blur))
    a = im.getchannel('A')
    im.putalpha(Image.composite(a, Image.new('L', im.size, 0), m))
    return im

def square(im, size=96):
    s = max(im.size)
    c = Image.new('RGBA', (s, s))
    c.alpha_composite(im, ((s - im.width) // 2, (s - im.height) // 2))
    return c.resize((size, size), Image.LANCZOS)

vortex = soft(frame('quest_ext3', 'sp_dungeon_icon1.png').crop((18, 0, 86, 68)), 3, 4)
square(vortex).save(os.path.join(OUT, 'nav-events.webp'), lossless=True, method=6)

# the compass ring (centre 158,134, radius about 67) and its crown at the top right; the glow behind it is dropped
# and the bottom stops where the "???" plate starts (y 198)
compass = frame('mypage_ext2', 'mypage_expedition3.png')
m = Image.new('L', compass.size, 0)
d = ImageDraw.Draw(m)
d.ellipse((158 - 68, 134 - 68, 158 + 68, 134 + 68), fill=255)
d.polygon([(196, 70), (206, 50), (240, 52), (256, 84), (246, 112), (214, 104)], fill=255)
d.rectangle((0, 198, compass.width, compass.height), fill=0)
m = m.filter(ImageFilter.GaussianBlur(1.2))
compass.putalpha(Image.composite(compass.getchannel('A'), Image.new('L', compass.size, 0), m))
compass = compass.crop(compass.getbbox())
# The compass is drawn dark (brass in shadow), so on the navy nav it read as a dull blob: mean brightness 54, against
# 106-170 for the other nav icons. Lift the shadows with a gamma curve, then a little extra colour and contrast so the
# brass reads as gold (mean about 110 afterwards, inside that range).
GAMMA, SAT, CONTRAST = 0.5, 1.25, 1.08
lut = [min(255, round(255 * (v / 255) ** GAMMA)) for v in range(256)]
rgb = compass.convert('RGB').point(lut * 3)
rgb = ImageEnhance.Contrast(ImageEnhance.Color(rgb).enhance(SAT)).enhance(CONTRAST)
compass = Image.merge('RGBA', (*rgb.split(), compass.getchannel('A')))
square(compass).save(os.path.join(OUT, 'nav-expeditions-2.webp'), lossless=True, method=6)

# The Lapis currency icon: the game's own image/icon/icon_lapis.png (Ver172_resources_common_tutorial.cpk; extract it
# into menu-art/ with tools/cpk.py ... "icon_lapis"). The gem sits small in a 112 px canvas, so crop to it and square it.
# Replaces the blurry 16 px lapis.webp from the wiki; game.json currency.premium.icon points at lapis-icon.webp.
lapis = Image.open(os.path.join(SRC, 'icon_lapis.png')).convert('RGBA')
lapis = lapis.crop(lapis.getchannel('A').point(lambda v: 255 if v > 8 else 0).getbbox())
square(lapis, 64).save(os.path.join(OUT, 'lapis-icon.webp'), lossless=True, method=6)

# Page backgrounds, from the game's own full-screen menu backgrounds (640 px wide; extract into menu-art/ with
# tools/cpk.py from Ver273_resources_common.cpk "common_bg_rtgrank_x"). It sits behind every page, darkened by
# theme.css, so lossy WebP is plenty.
# (The owner chose the stars over mission_bg, a crystal hall, on 2026-12-08.)
for src, out in [('common_bg_rtgrank_x.png', 'bg-stars.webp')]:
    if os.path.exists(os.path.join(SRC, src)):
        Image.open(os.path.join(SRC, src)).convert('RGB').save(os.path.join(OUT, out), quality=70, method=6)
print('nav-events.webp, nav-expeditions-2.webp, lapis-icon.webp, bg-stars.webp')
