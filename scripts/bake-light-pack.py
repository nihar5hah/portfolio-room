# Step 3 of 3 for the room's traced light; see scripts/bake-light-export.js.
#
#   python3 scripts/bake-light-pack.py <folder of .npy files from bake-light.py>
#
# Packs all twelve lights, in grey, into
# static/room/light-room.webp and light-things.webp. How bright each tile's
# white is, and what stood where, go to src/Application/World/light-*.json.
#
# The room's square roots have 16 bits, the high byte in red and the low one
# in green, and the file is lossless: a smooth wall shows every step, and the
# blocks a lossy codec makes of one. Cloth and grain hide both, so the things
# stay in 8 bits, lossy.
# Needs numpy, Pillow and cwebp.
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image

#: The order of TILES in src/Application/World/BakedLight.ts.
TILES = ["screen", "floorLamp", "deskLamp", "picture", "glow", "bedside", "tv", "neon", "sky", "sunLow", "sunMid", "fill"]
QUALITY = {
    "room": ["-lossless", "-z", "9"],
    "things": ["-q", "75", "-m", "6", "-sns", "0", "-f", "10"],
}
#: sheet: width, height, columns, rows (SHEETS there).
SHEETS = {"room": (1024, 704, 3, 4), "things": (1024, 1691, 4, 3)}
PAGES = 1536
AIR = (44, 17, 31)
ACROSS = 1024 // AIR[0]
CLOTH = ("Duvet", "Bed throw", "Pillows", "Mattress", "Seat cushions")
#: How bright each light is in the scenes that show the most: a rough copy of
#: Environment.ts `lightRoom`. What a light may be rounded by depends on what
#: else is lit. Only worth changing when a lamp's level changes a lot.
SCENES = [
    # 21:00
    {"screen": 2, "floorLamp": 3, "deskLamp": 18, "picture": 1, "glow": 5, "bedside": 5, "tv": 4, "neon": 3, "sky": 0.2, "fill": 0.06},
    # 16:58, 12:00
    {"screen": 2, "floorLamp": 3, "deskLamp": 18, "glow": 3, "picture": 0.7, "bedside": 5, "tv": 4, "neon": 2, "sky": 7, "sunLow": 15, "fill": 0.1},
    {"screen": 2, "floorLamp": 3, "deskLamp": 18, "glow": 3, "picture": 0.7, "bedside": 5, "tv": 4, "neon": 2, "sky": 7, "fill": 0.1},
    # after Good Night
    {"sky": 0.05, "sunMid": 0.05, "fill": 0.36},
]  # fmt: skip
#: A light is rounded by no more than FINE of all the light on the spot (the
#: boards' grain hides more), or EDGE of the difference beside it, and never
#: by more than COARSE of 65535. In light dimmer than GLOOM nobody can tell.
GLOOM = 0.05
FINE, FINE_FLOOR, EDGE, COARSE = 0.012, 0.03, 0.12, 1024
FLOOR = (slice(0, 500), slice(0, 720))
source = Path(sys.argv[1])
site = Path(__file__).resolve().parents[1]


def neighbours(a, reach):
    padded = np.pad(a, reach, mode="edge")
    h, w = a.shape
    for i in range(2 * reach + 1):
        for j in range(2 * reach + 1):
            yield i - reach, j - reach, padded[i : i + h, j : j + w]


def fireflies(a):
    middle = np.median([b for *_, b in neighbours(a, 1)], axis=0)
    return np.where(a > 1.35 * middle + 1e-4, middle, a).astype(np.float32)


def steps(name, codes, lights, whites):
    """How coarsely each square root of `name` may be rounded: powers of two."""
    light = lights[name]
    span = np.ptp([b for *_, b in neighbours(light, 1)], axis=0)
    share = np.full_like(light, FINE)
    share[FLOOR] = FINE_FLOOR
    allowed = np.full_like(light, np.inf)
    for scene in SCENES:
        if not scene.get(name):
            continue
        total = sum(lights[k] * level for k, level in scene.items())
        allowed = np.minimum(allowed, share * (total + GLOOM) / scene[name])
    allowed = np.maximum(allowed, EDGE * span) / whites[name]
    step = np.sqrt(codes.astype(np.float64) ** 2 + allowed * 65535**2) - codes
    return 2 ** np.floor(np.log2(np.clip(step, 1, COARSE))).astype(np.int64)


def air(a):
    """The grid of light: a point inside a wall or a cupboard sees nothing,
    and would darken what stands beside it. It takes its neighbours' light."""
    cells = np.zeros((6, AIR[1], AIR[2], AIR[0]), np.float32)
    for side in range(6):
        for level in range(AIR[1]):
            n = side * AIR[1] + level
            y, x = n // ACROSS * AIR[2], n % ACROSS * AIR[0]
            cells[side, level] = a[y : y + AIR[2], x : x + AIR[0]]
    yield cells
    out = np.zeros_like(a)
    for side in range(6):
        for level in range(AIR[1]):
            n = side * AIR[1] + level
            y, x = n // ACROSS * AIR[2], n % ACROSS * AIR[0]
            out[y : y + AIR[2], x : x + AIR[0]] = cells[side, level]
    yield out


def load(name, sheet):
    rgb = np.nan_to_num(np.load(source / f"{name}-{sheet}.npy"))
    return (0.2126 * rgb[..., 0] + 0.7152 * rgb[..., 1] + 0.0722 * rgb[..., 2]).astype(np.float32)


plan = json.loads((source / "plan.json").read_text())
# Buried points: hardly open on at least four of six sides.
openness = next(air(load("fill", "things")[PAGES:]))
buried = (openness < 0.03).sum(0) >= 4
buried |= np.load(source / "blind.npy")
print(f"{buried.mean():.0%} of the air is inside something")

atlases = {k: np.zeros((h * r, w * c), np.float32) for k, (w, h, c, r) in SHEETS.items()}
whites = {}
lights = {}
for number, name in enumerate(TILES):
    light = {sheet: load(name, sheet) for sheet in SHEETS}
    for sheet, a in light.items():
        if sheet == "things":
            pages = fireflies(a[:PAGES])
            # A blanket's own edge, facing away from every lamp, is one pixel
            # of black: an ink line round the cloth. Real edges are lit
            # through and round; they get a share of the light beside them.
            for piece in plan:
                if piece.startswith(CLOTH):
                    x, y, size = map(int, piece.split(" @")[0].split(" ")[-1].split(","))
                    page = pages[y : y + size, x : x + size]
                    page[:] = np.maximum(page, 0.45 * np.max([b for *_, b in neighbours(page, 2)], axis=0))
            grid = air(a[PAGES:])
            cells = next(grid)
            for side in cells:
                for level in side:
                    level[:] = fireflies(level)
            known = ~buried
            for _ in range(8):
                filled = np.zeros_like(cells)
                count = np.zeros(known.shape, np.float32)
                for axis in range(3):
                    for step in (-1, 1):
                        near = np.roll(known, step, axis)
                        # Not round the end, from the wall across the room.
                        edge = [slice(None)] * 3
                        edge[axis] = 0 if step > 0 else -1
                        near[tuple(edge)] = False
                        filled += np.roll(cells, step, axis + 1) * near
                        count += near
                fresh = ~known & (count > 0)
                cells[:, fresh] = filled[:, fresh] / count[fresh]
                known |= fresh
            if name.startswith("sun"):
                # The grid knows no chair back to keep the sun off the seat:
                # at full strength everything in it is lit from all sides.
                cells *= 0.45
            a = np.concatenate([pages, next(grid)])
        light[sheet] = np.maximum(a, 0)
    if name == "fill":
        white = 1.0
    else:
        every = np.concatenate([a.ravel() for a in light.values()])
        white = float(np.percentile(every[every > 0], 99.7)) * 1.5
    whites[name] = float(f"{white:.4g}")
    for sheet, a in light.items():
        w, h, columns, _ = SHEETS[sheet]
        row, column = divmod(number, columns)
        # What sits right against a lamp rolls off; clipped, it left patches.
        x = a / white
        x = np.where(x < 0.6, x, 0.6 + 0.4 * (1 - np.exp(-(x - 0.6) / 0.4)))
        if sheet == "room":
            lights[name] = a
        # Square roots: bits spent where the eye sees them, in the dark.
        atlases[sheet][row * h :, column * w :][:h, :w] = np.sqrt(np.clip(x, 0, 1))
    print(name, whites[name], flush=True)

for sheet, atlas in atlases.items():
    picture = source / f"{sheet}.png"
    if sheet == "room":
        w, h, columns, _ = SHEETS[sheet]
        codes = (atlas * 65535 + 0.5).astype(np.int64)
        for number, name in enumerate(TILES):
            row, column = divmod(number, columns)
            tile = codes[row * h :, column * w :][:h, :w]
            step = steps(name, tile, lights, whites)
            tile[:] = np.minimum((tile + step // 2) // step * step, 65535)
        pixels = np.stack([codes >> 8, codes & 255, np.zeros_like(codes)], -1)
    else:
        pixels = atlas * 255 + 0.5
    Image.fromarray(pixels.astype(np.uint8)).save(picture)
    target = site / f"static/room/light-{sheet}.webp"
    subprocess.run(["cwebp", "-quiet", *QUALITY[sheet], picture, "-o", target], check=True)
    print(target.name, target.stat().st_size // 1024, "KB")
world = site / "src/Application/World"
(world / "light-whites.json").write_text(json.dumps(whites, indent=4) + "\n")
(world / "light-plan.json").write_text(json.dumps(plan, indent=4, ensure_ascii=False) + "\n")
