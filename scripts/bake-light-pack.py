# Step 3 of 3 for the room's traced light; see scripts/bake-light-export.js.
#
#   python3 scripts/bake-light-pack.py <folder of .npy files from bake-light.py>
#
# Cleans up each light's grain and packs all twelve, in grey, into
# static/room/light-atlas.webp. Needs numpy, Pillow and cwebp.
from pathlib import Path
import subprocess
import sys

import numpy as np
from PIL import Image

# The order and layout of TILES and RECTS in src/Application/World/BakedLight.ts.
# Beside each, the brightness stored as white: fixed, so a new bake is as bright
# as the last one and the strengths in Environment.ts still hold.
TILES = {
    "ceiling": 0.955,
    "floorLamp": 0.929,
    "deskLamp": 0.00888,
    "picture": 1.489,
    "cove": 1.254,
    "bedStrip": 0.1365,
    "tv": 0.2036,
    "neon": 0.935,
    "sky": 0.738,
    "sunLow": 0.2538,
    "sunMid": 0.732,
    "fill": 1,
}
COLUMNS, ROWS, WIDTH, HEIGHT = 3, 4, 1024, 704
FLOOR = np.s_[0:500, 0:720]
SURFACES = [
    np.s_[0:200, 728:1016],
    np.s_[208:368, 728:1016],
    np.s_[376:536, 728:1016],
    np.s_[508:704, 0:508],
    np.s_[544:704, 516:1024],
]
# These lights sit right against a wall. Their hot core rolls off smoothly;
# clipped, it left a hard-edged patch around the neon sign.
CLOSE = {"neon": 1.1, "cove": 2.2, "picture": 2.2}


def neighbours(a, reach):
    padded = np.pad(a, reach, mode="edge")
    h, w = a.shape
    for i in range(2 * reach + 1):
        for j in range(2 * reach + 1):
            yield i - reach, j - reach, padded[i : i + h, j : j + w]


def fireflies(a):
    middle = np.median([b for *_, b in neighbours(a, 1)], axis=0)
    return np.where(a > 1.35 * middle + 1e-4, middle, a)


def smooth(a, reach, spread, relative, absolute):
    """Average only neighbours of similar brightness: grain goes, edges stay."""
    root = np.sqrt(a)
    total = np.zeros_like(a)
    weight = np.zeros_like(a)
    for i, j, b in neighbours(root, reach):
        k = np.exp(-(i * i + j * j) / spread)
        k = k * np.exp(-(((b - root) / (relative * root + absolute)) ** 2))
        total += k * b
        weight += k
    return (total / weight) ** 2


atlas = np.zeros((HEIGHT * ROWS, WIDTH * COLUMNS))
for number, (name, white) in enumerate(TILES.items()):
    rgb = np.nan_to_num(np.load(f"{sys.argv[1]}/{name}.npy").astype(np.float64))
    light = 0.2126 * rgb[..., 0] + 0.7152 * rgb[..., 1] + 0.0722 * rgb[..., 2]
    if name != "fill":
        light = fireflies(fireflies(light))
    for _ in range(4):
        light = smooth(light, 1, 8, 0.09, 0.004)
    if not name.startswith("sun"):
        # Walls and ceiling only carry broad, soft light.
        for area in SURFACES:
            part = light[area]
            light[area] = smooth(part, 4, 14, 0.07, 0.012 * np.sqrt(part.max()))
    if name == "picture":
        # It is there for the flag; on the floor behind the desk it was a stripe.
        light[FLOOR] *= 0.22
    if name in CLOSE:
        light = light / (1 + light / CLOSE[name])
    row, column = divmod(number, COLUMNS)
    # Square roots: eight bits, spent where the eye sees them, in the dark.
    atlas[row * HEIGHT :, column * WIDTH :][:HEIGHT, :WIDTH] = np.sqrt(np.clip(light / white, 0, 1))

target = Path(__file__).resolve().parents[1] / "static/room/light-atlas.webp"
picture = Path(sys.argv[1]) / "atlas.png"
Image.fromarray((atlas * 255 + 0.5).astype(np.uint8)).save(picture)
subprocess.run(
    ["cwebp", "-quiet", "-q", "82", "-m", "6", "-sns", "0", "-f", "15", picture, "-o", target],
    check=True,
)
print(target, target.stat().st_size, "bytes")
