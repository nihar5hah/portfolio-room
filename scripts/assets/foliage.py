# One picture for every plant: static/room/materials/foliage-color.webp and
# foliage-normal.webp, used by scripts/assets/pieces/plants.py.
#
#   python3 scripts/assets/foliage.py <folder with the Poly Haven models>
#
# Pachira leaves and bark, and the ledge plant's leaves and pot, are Poly
# Haven's scans (CC0). The rubber plant and the palm are painted here: a leaf
# is drawn flat, midrib up the middle, and takes its outline from the model.
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

SOURCE = Path(sys.argv[1])
OUT = Path(__file__).resolve().parents[2] / "static/room/materials"
SIZE = 1024
rng = np.random.default_rng(7)


def noise(w, h, across, up):
    """Soft blotches, about -1..1."""
    small = Image.fromarray(rng.normal(size=(max(2, up), max(2, across))).astype(np.float32))
    return np.asarray(small.resize((w, h), Image.BICUBIC))


def relief(height, depth):
    """A normal map (Y up) from a height in pixels."""
    dy, dx = np.gradient(height * depth)
    n = np.dstack((-dx, dy, np.ones_like(dx)))
    return (n / np.linalg.norm(n, axis=2, keepdims=True) + 1) * 127.5


def tint(rgb, light):
    return np.clip(np.array(rgb, float) * light[..., None], 0, 255)


def mix(a, b, k):
    k = np.clip(k, 0, 1)[..., None]
    return a * (1 - k) + np.array(b, float) * k


def leaf(w, h, base, rib, veins, lean, yellow=0.0):
    """A broad leaf: s across (-1..1), t from the stalk (bottom) to the tip."""
    s, t = np.meshgrid(np.linspace(-1, 1, w), np.linspace(1, 0, h))
    out = np.abs(s)
    wander = noise(w, h, 3, 9) * 0.1
    phase = (t * veins - lean * out**0.85 * veins / 10 + wander) % 1
    vein = np.exp(-(((phase - 0.5) / 0.09) ** 2)) * (1 - out**6)
    middle = np.exp(-((s / (0.034 * (1.25 - t))) ** 2))
    groove = np.exp(-((s / 0.07) ** 2))
    light = 1 + 0.10 * noise(w, h, 5, 9) + 0.06 * noise(w, h, 24, 48) + 0.04 * noise(w, h, 110, 220)
    light *= 1 + 0.14 * vein + 0.1 * groove - 0.12 * np.exp(-(((phase - 0.34) / 0.12) ** 2)) * (1 - out)
    color = tint(base, light)
    color = mix(color, (150, 148, 62), yellow * np.clip(out * 1.3 - 0.2 + 0.35 * noise(w, h, 5, 8), 0, 1))
    color = mix(color, rib, 0.85 * middle)
    color = mix(color, np.array(base) * 1.7 + 14, 0.5 * np.exp(-(((1 - out) / 0.018) ** 2)))
    height = 3.2 * np.sqrt(np.clip(1 - np.exp(-((s / 0.1) ** 2)), 0, 1)) - 0.9 * vein + 1.1 * middle + 1.5 * noise(w, h, 5, 12)
    return color, relief(height, 1.0)


def blade(w, h):
    """A palm's leaflet: ribs run its whole length."""
    s, t = np.meshgrid(np.linspace(-1, 1, w), np.linspace(1, 0, h))
    ribs = 0.5 + 0.5 * np.cos(s * 34)
    middle = np.exp(-((s / 0.07) ** 2))
    light = 1 + 0.1 * (ribs - 0.5) + 0.1 * noise(w, h, 2, 6) + 0.05 * noise(w, h, 40, 5)
    color = tint((66, 96, 44), light)
    color = mix(color, (128, 142, 74), 0.8 * middle)
    color = mix(color, (140, 112, 66), np.clip((t - 0.955 + 0.02 * noise(w, h, 6, 2)) / 0.03, 0, 1))
    return color, relief(1.0 * ribs + 2.2 * middle + 0.6 * noise(w, h, 3, 10), 1.0)


def stalk(w, h, base, rings, streaks):
    s, t = np.meshgrid(np.linspace(-1, 1, w), np.linspace(1, 0, h))
    scar = np.exp(-((((t * rings + 0.12 * noise(w, h, 3, 2)) % 1 - 0.5) / 0.07) ** 2)) if rings else 0 * t
    grain = noise(w, h, w // 2, 7)
    light = 1 + streaks * grain + 0.12 * noise(w, h, 4, 10) - 0.28 * scar
    return tint(base, light), relief(0.9 * grain * (streaks / 0.1) + 2.0 * scar, 0.8)


def scan(path, w, h, fill=False):
    color = Image.open(SOURCE / path.format("diff")).convert("RGB")
    normal = Image.open(SOURCE / path.format("nor_gl")).convert("RGB")
    if fill:
        # The scan's sheet is black between the leaves: grow them into it, or
        # their edges darken with distance.
        a = np.asarray(color.resize((512, 512), Image.LANCZOS), np.float64)
        known = (a.max(2) > 26).astype(np.float64)
        known = np.asarray(Image.fromarray((known * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(3)), np.float64) / 255
        out = a * known[..., None]
        for radius in (2, 5, 12, 30, 90):
            weight = np.asarray(Image.fromarray((known * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(radius)), np.float64) / 255
            soft = np.asarray(Image.fromarray(out.astype(np.uint8)).filter(ImageFilter.GaussianBlur(radius)), np.float64)
            new = (known < 0.5) & (weight > 0.02)
            out[new] = (soft / np.maximum(weight, 1e-3)[..., None])[new]
            known = np.maximum(known, new)
        color = Image.fromarray(np.clip(out, 0, 255).astype(np.uint8))
    return np.asarray(color.resize((w, h), Image.LANCZOS), float), np.asarray(normal.resize((w, h), Image.LANCZOS), float)


# x, y, width, height from the top left; plants.py has the same table.
SHEET = {
    "pachira": (0, 0, 512, 512, lambda w, h: scan("pachira_aquatica_01/textures/pachira_aquatica_01_leaves_{}_1k.jpg", w, h)),
    "ledge": (512, 0, 256, 256, lambda w, h: scan("potted_plant_02/textures/potted_plant_02_leaves_{}_1k.jpg", w, h, True)),
    "pot": (768, 0, 256, 256, lambda w, h: scan("potted_plant_02/textures/potted_plant_02_pot_{}_1k.jpg", w, h)),
    "bark": (512, 256, 256, 256, lambda w, h: scan("pachira_aquatica_01/textures/pachira_aquatica_01_bark_{}_1k.jpg", w, h)),
    "rubber": (768, 256, 256, 512, lambda w, h: leaf(w, h, (42, 62, 34), (146, 152, 90), 26, 3.4)),
    "rubber old": (0, 512, 256, 512, lambda w, h: leaf(w, h, (44, 70, 38), (156, 158, 90), 24, 3.0, 0.35)),
    "rubber young": (256, 512, 256, 512, lambda w, h: leaf(w, h, (66, 98, 48), (160, 146, 92), 28, 3.8)),
    "blade": (512, 512, 128, 512, blade),
    "petiole": (640, 512, 64, 512, lambda w, h: stalk(w, h, (104, 122, 62), 0, 0.09)),
    "trunk": (704, 512, 64, 512, lambda w, h: stalk(w, h, (112, 98, 80), 16, 0.14)),
}  # fmt: skip

color = np.full((SIZE, SIZE, 3), (60, 84, 44), float)
normal = np.full((SIZE, SIZE, 3), (127.5, 127.5, 255), float)
for name, (x, y, w, h, paint) in SHEET.items():
    look, normal[y : y + h, x : x + w] = paint(w, h)
    # Leaves let half of their light through; the room's shader gives none
    # back from behind, so they start brighter.
    through = 1.6 if name.startswith(("pachira", "ledge", "rubber", "blade")) else 1
    color[y : y + h, x : x + w] = look * through
for name, picture, quality in (("color", color, 78), ("normal", normal, 72)):
    target = OUT / f"foliage-{name}.webp"
    with tempfile.NamedTemporaryFile(suffix=".png") as file:
        sheet = Image.fromarray(np.clip(picture + 0.5, 0, 255).astype(np.uint8))
        # Relief this small is felt, not seen.
        (sheet.resize((512, 512), Image.LANCZOS) if name == "normal" else sheet).save(file.name)
        subprocess.run(["cwebp", "-quiet", "-q", str(quality), "-m", "6", "-sharp_yuv", file.name, "-o", target], check=True)
    print(target.name, target.stat().st_size // 1024, "KB")
