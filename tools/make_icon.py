"""Draws the app icon (assets/icon.ico and docs/icon.png). Needs Pillow."""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
S = 1024


def diamond(r):
    c = S // 2
    return [(c, c - r), (c + r, c), (c, c + r), (c - r, c)]


def gold():
    g = Image.new("RGB", (1, S))
    stops = [(0, (246, 230, 184)), (.55, (201, 158, 88)), (1, (110, 79, 34))]
    for y in range(S):
        t = y / S
        for (a, ca), (b, cb) in zip(stops, stops[1:]):
            if a <= t <= b:
                g.putpixel((0, y), tuple(round(x + (z - x) * (t - a) / (b - a)) for x, z in zip(ca, cb)))
                break
    return g.resize((S, S))


mask = Image.new("L", (S, S), 0)
d = ImageDraw.Draw(mask)
d.polygon(diamond(500), fill=255)
d.polygon(diamond(436), fill=0)
d.polygon(diamond(300), fill=255)
d.polygon(diamond(244), fill=0)
d.polygon(diamond(140), fill=255)
base = Image.new("RGBA", (S, S), (0, 0, 0, 0))
ImageDraw.Draw(base).polygon(diamond(500), fill=(20, 17, 14, 255))
glow = Image.new("RGBA", (S, S), (230, 180, 90, 0))
glow.putalpha(mask.filter(ImageFilter.GaussianBlur(28)).point(lambda v: v // 3))
inside = Image.new("L", (S, S), 0)
ImageDraw.Draw(inside).polygon(diamond(500), fill=255)
base.paste(glow, (0, 0), Image.composite(glow.getchannel("A"), Image.new("L", (S, S), 0), inside))
base.putalpha(inside)
base.paste(gold(), (0, 0), mask)
(ROOT / "assets").mkdir(exist_ok=True)
base.resize((256, 256), Image.LANCZOS).save(ROOT / "docs" / "icon.png")
base.resize((256, 256), Image.LANCZOS).save(ROOT / "assets" / "icon.ico", sizes=[(n, n) for n in (16, 24, 32, 48, 64, 128, 256)])
