# The room's light at half the size, for phones: python3 scripts/half-light.py
# (after bake-light-pack.py; needs numpy, Pillow and cwebp). Its walls hold soft
# light only, and a phone shows them small. Same coding: 16 bits, high byte red.
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image

#: Rounded to so many of 65535: finer than an eye tells apart in the dark.
STEP = int(sys.argv[1]) if len(sys.argv) > 1 else 128
room = Path(__file__).resolve().parents[1] / "static/room"
pixels = np.asarray(Image.open(room / "light-room.webp").convert("RGB")).astype(np.int64)
codes = pixels[..., 0] << 8 | pixels[..., 1]
half = (codes[::2, ::2] + codes[1::2, ::2] + codes[::2, 1::2] + codes[1::2, 1::2]) / 4
half = np.minimum((half / STEP + 0.5).astype(np.int64) * STEP, 65535)
picture = np.stack([half >> 8, half & 255, np.zeros_like(half)], -1).astype(np.uint8)
with tempfile.TemporaryDirectory() as folder:
    Image.fromarray(picture).save(f"{folder}/half.png")
    target = room / "light-room-half.webp"
    subprocess.run(["cwebp", "-quiet", "-lossless", "-z", "9", f"{folder}/half.png", "-o", target], check=True)
print(target.name, target.stat().st_size // 1024, "KB")
