# Step 3 of 3 for the room's traced light; see scripts/bake-light-export.js.
#
#   python3 scripts/bake-light-pack.py <folder of .npy files from bake-light.py>
#
# Packs all twelve lights, in grey, into
# static/room/light-room.webp and light-things.webp. How bright each tile's
# white is, and what stood where, go to src/Application/World/light-*.json.
# Needs numpy, Pillow and cwebp.
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image

#: The order of TILES in src/Application/World/BakedLight.ts.
TILES = ["ceiling", "floorLamp", "deskLamp", "picture", "glow", "bedside", "tv", "neon", "sky", "sunLow", "sunMid", "fill"]
#: sheet: width, height, columns, rows (SHEETS there).
QUALITY = {"room": "97", "things": "91"}
SHEETS = {"room": (1024, 704, 3, 4), "things": (1024, 1691, 4, 3)}
PAGES = 1536
AIR = (44, 17, 31)
ACROSS = 1024 // AIR[0]
CLOTH = ("Duvet", "Bed throw", "Pillows", "Mattress", "Seat cushions")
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
print(f"{buried.mean():.0%} of the air is inside something")

atlases = {k: np.zeros((h * r, w * c), np.float32) for k, (w, h, c, r) in SHEETS.items()}
whites = {}
for number, name in enumerate(TILES):
    light = {sheet: load(name, sheet) for sheet in SHEETS}
    for sheet, a in light.items():
        if sheet == "things":
            pages = a[:PAGES].copy()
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
            for _ in range(6):
                filled = np.zeros_like(cells)
                count = np.zeros(known.shape, np.float32)
                for axis in range(3):
                    for step in (-1, 1):
                        near = np.roll(known, step, axis)
                        filled += np.roll(cells * known, step, axis + 1)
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
        # Square roots: eight bits, spent where the eye sees them, in the dark.
        atlases[sheet][row * h :, column * w :][:h, :w] = np.sqrt(np.clip(x, 0, 1))
    print(name, whites[name], flush=True)

for sheet, atlas in atlases.items():
    picture = source / f"{sheet}.png"
    Image.fromarray((atlas * 255 + 0.5).astype(np.uint8)).save(picture)
    target = site / f"static/room/light-{sheet}.webp"
    subprocess.run(["cwebp", "-quiet", "-q", QUALITY[sheet], "-m", "6", "-sns", "0", "-f", "10", picture, "-o", target], check=True)
    print(target.name, target.stat().st_size // 1024, "KB")
world = site / "src/Application/World"
(world / "light-whites.json").write_text(json.dumps(whites, indent=4) + "\n")
(world / "light-plan.json").write_text(json.dumps(plan, indent=4, ensure_ascii=False) + "\n")
