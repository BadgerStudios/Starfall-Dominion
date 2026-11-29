"""
Convert 4K beauty-render masters to the game's WebP copies (system Python + Pillow).

    python art/blender/to_webp.py [ids...]

Reads  %USERPROFILE%/starfall-art/masters/ships/<id>.png
Writes public/art/ships/<id>.webp (full 4K, alpha kept, quality 85)
       public/art/ships/<id>-1080.webp (1920 wide)
"""
import os
import sys
from PIL import Image

MASTERS = os.path.join(os.path.expanduser("~"), "starfall-art", "masters", "ships")
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "public", "art", "ships")


def main():
    os.makedirs(OUT, exist_ok=True)
    ids = sys.argv[1:] or [f[:-4] for f in os.listdir(MASTERS) if f.endswith(".png")]
    for i in ids:
        im = Image.open(os.path.join(MASTERS, i + ".png")).convert("RGBA")
        full = os.path.join(OUT, i + ".webp")
        im.save(full, "WEBP", quality=85, method=6)
        w = 1920
        small = im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)
        small.save(os.path.join(OUT, i + "-1080.webp"), "WEBP", quality=85, method=6)
        print(i, im.size, f"{os.path.getsize(full) / 1024:.0f} KB",
              f"{os.path.getsize(os.path.join(OUT, i + '-1080.webp')) / 1024:.0f} KB")


main()
