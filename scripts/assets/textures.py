# The room's scanned materials, from Poly Haven (CC0) to static/room/materials.
#
#   python3 scripts/assets/textures.py <folder with <id>/Diffuse.jpg, nor_gl.jpg, Rough.jpg>
#
# Fabrics are stored as neutral weave around mid grey, so one scan serves every
# colour (materials.json tints it). Needs numpy, Pillow and cwebp.
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image

SOURCE = Path(sys.argv[1])
OUT = Path(__file__).resolve().parents[2] / "static/room/materials"
# name: (scan, pixels, maps, neutral, contrast)
PLAN = {
    "walnut": ("walnut_veneer_02", 1024, ("color", "normal"), False, 1.15),
    "leather": ("brown_leather", 512, ("color", "normal"), True, 1.0),
    "linen": ("rough_linen", 512, ("color", "normal"), True, 1.5),
    "wool": ("poly_wool_herringbone", 512, ("color", "normal"), True, 1.2),
    "teddy": ("curly_teddy_natural", 512, ("color", "normal"), True, 1.2),
    "terry": ("terry_cloth", 512, ("color", "normal"), True, 1.2),
    "plaster": ("white_stucco", 512, ("normal",), True, 1.0),
    "boards": ("wood_floor", 1024, ("normal", "rough"), False, 1.0),
}
FILES = {"color": "Diffuse.jpg", "normal": "nor_gl.jpg", "rough": "Rough.jpg"}


def save(picture, path, quality):
    with tempfile.NamedTemporaryFile(suffix=".png") as file:
        picture.save(file.name)
        subprocess.run(["cwebp", "-quiet", "-q", str(quality), "-m", "6", "-sharp_yuv", file.name, "-o", path], check=True)


OUT.mkdir(parents=True, exist_ok=True)
for name, (scan, size, maps, neutral, contrast) in PLAN.items():
    for kind in maps:
        picture = Image.open(SOURCE / scan / FILES[kind]).convert("RGB").resize((size, size), Image.LANCZOS)
        if kind == "rough":
            picture = picture.convert("L").convert("RGB")
        if kind == "color":
            a = np.asarray(picture, np.float64) / 255
            mean = a.mean((0, 1))
            if neutral:
                grey = a.mean(2, keepdims=True)
                a = np.repeat(0.8 + (grey - grey.mean()) * contrast * 0.8 / grey.mean(), 3, 2)
            else:
                a = mean + (a - mean) * contrast
            picture = Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))
        target = OUT / f"{name}-{kind}.webp"
        save(picture, target, {"color": 80, "normal": 82, "rough": 70}[kind])
        print(target.name, target.stat().st_size // 1024, "KB")
