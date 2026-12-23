# The room's scanned materials, from Poly Haven (CC0) to static/room/materials.
#
#   python3 scripts/assets/textures.py <folder with <id>/Diffuse.jpg, nor_gl.jpg, Rough.jpg> [name ...]
#
# Fabrics are stored as neutral weave around mid grey, so one scan serves every
# colour (materials.json tints it). Needs numpy, Pillow and cwebp.
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

SOURCE = Path(sys.argv[1])
ONLY = sys.argv[2:]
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
    "boards": ("wood_floor", 1024, ("normal",), False, 1.0),
    "oak": ("oak_veneer_01", 1024, ("color", "normal"), False, 1.1),
    "jute": ("hessian_230", 512, ("color", "normal"), True, 1.3),
    "soil": ("farm_soil", 256, ("color", "normal"), False, 2.0),
    "limewash": ("plastered_wall_04", 1024, ("color",), True, 1.0),
    "floor-oak": ("wood_floor", 1024, ("color",), False, 1.35),
}
#: A veneer's scan is all but flat; its pores need to catch the light.
SLOPE = {"walnut": 4.2, "boards": 4.8, "oak": 3.6}
#: The mean of a picture that is not the scan's own: potting soil, and the
#: same boards in natural oak.
MEAN = {"soil": "#3a2a1e", "floor-oak": "#a08468"}
#: Scans whose grain runs up the picture; the models' runs across.
TURNED = {"oak"}
#: Pictures smaller than their colour.
SMALLER = {"oak-normal": 512, "walnut-normal": 512, "limewash-color": 256, "jute-color": 256, "jute-normal": 256}
#: 0: lossless. Clouds this soft show the blocks of a compressed picture.
QUALITY = {"limewash-color": 0, "plaster-normal": 82, "boards-normal": 60, "floor-oak-color": 70, "jute-normal": 70, "jute-color": 70}
#: Not `<name>-<kind>.webp` among the materials.
NAMED = {"limewash-color": "limewash.webp", "floor-oak-color": "../floor-oak.webp"}
FILES = {"color": "Diffuse.jpg", "normal": "nor_gl.jpg"}


def save(picture, path, quality):
    with tempfile.NamedTemporaryFile(suffix=".png") as file:
        picture.save(file.name)
        subprocess.run(["cwebp", "-quiet", *(["-q", str(quality), "-sharp_yuv"] if quality else ["-lossless"]), "-m", "6", file.name, "-o", path], check=True)


OUT.mkdir(parents=True, exist_ok=True)
for name, (scan, pixels, maps, neutral, contrast) in PLAN.items():
    if ONLY and name not in ONLY:
        continue
    for kind in maps:
        size = SMALLER.get(f"{name}-{kind}", pixels)
        picture = Image.open(SOURCE / scan / FILES[kind]).convert("RGB").resize((size, size), Image.LANCZOS)
        if name in TURNED:
            picture = picture.transpose(Image.ROTATE_90)
            if kind == "normal":
                x, y, z = picture.split()
                picture = Image.merge("RGB", (y.point(lambda k: 255 - k), x, z))
        # The scanner's own noise would cost more than the grain.
        if name in SLOPE and kind == "normal":
            picture = picture.filter(ImageFilter.GaussianBlur(0.8))
        if kind == "normal" and name in SLOPE:
            a = np.asarray(picture, np.float64) / 127.5 - 1
            a[..., :2] = (a[..., :2] - a[..., :2].mean((0, 1))) * SLOPE[name]
            a /= np.linalg.norm(a, axis=2, keepdims=True)
            picture = Image.fromarray(((a + 1) * 127.5 + 0.5).astype(np.uint8))
        if kind == "color":
            a = np.asarray(picture, np.float64) / 255
            mean = a.mean((0, 1))
            if name in MEAN:
                a = (a / mean) ** contrast
                a *= [int(MEAN[name][i : i + 2], 16) / 255 for i in (1, 3, 5)] / a.mean((0, 1))
            elif name == "limewash":
                # Clouds, not dirt: near white, a few per cent either way.
                # The scan's own knocks and stains would repeat along the wall.
                far = np.hypot(np.fft.fftfreq(size)[:, None], np.fft.rfftfreq(size))
                soft = np.exp(-2 * (np.pi * far * size / 40) ** 2)
                grey = np.fft.irfft2(np.fft.rfft2(a.mean(2)) * soft, (size, size))[..., None]
                a = np.repeat(0.88 + np.clip((grey - grey.mean()) * 1.7, -0.09, 0.09), 3, 2)
            elif neutral:
                grey = a.mean(2, keepdims=True)
                a = np.repeat(0.8 + (grey - grey.mean()) * contrast * 0.8 / grey.mean(), 3, 2)
            else:
                a = mean + (a - mean) * contrast
            picture = Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))
        target = OUT / NAMED.get(f"{name}-{kind}", f"{name}-{kind}.webp")
        save(picture, target, QUALITY.get(f"{name}-{kind}", {"color": 72, "normal": 74}[kind]))
        print(target.name, target.stat().st_size // 1024, "KB")
