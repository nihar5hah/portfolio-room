"""Turn city.py's traces into the pictures the site loads (World/WindowView.ts).

    python3 scripts/view/pack.py <traces> <sky.hdr as .npy, or -> static/room

view-color   the town under a plain white sky, as sRGB
view-suns    how much stronger the morning sun (R) and the afternoon sun (G)
             are than that sky, square roots over 8; B only helps the codec
view-night   lamps and lit windows, half their light, as sRGB
view-depth   0 is sky, then .12 far to 1 near: air perspective
view-clouds  how much cloud (R) and how bright (G), all round the sky

Columns are finer ahead and rows finer above -30 degrees: `column` and `row`
in WindowView.ts are the same sums. Needs numpy, Pillow and cwebp.
The sky is Poly Haven's kloofendal_48d_partly_cloudy_puresky (CC0) at 2k;
OpenImageIO, which Blender's Python has, reads the .hdr for numpy to save.
"""

import os
import subprocess
import sys

import numpy as np
from PIL import Image

SRC, SKY, OUT = sys.argv[1:4]
W, H, HALF = 2560, 1280, 1536
TOP, BEND, BOTTOM, SHARE = 14, -30, -86, 0.625
QUALITY = {"color": 48, "suns": 26, "night": 60, "depth": 70}


def load(name):
    return np.load(f"{SRC}/{name}.npy").astype(np.float32)


def blur(a, n):
    """Box blur along both axes, n pixels each way."""
    for axis in (0, 1):
        pad = [(n + 1, n) if i == axis else (0, 0) for i in range(a.ndim)]
        c = np.cumsum(np.pad(a, pad, "edge").astype(np.float64), axis)
        take = lambda lo, hi: np.take(c, np.arange(lo, hi), axis)
        size = a.shape[axis]
        a = ((take(2 * n + 1, size + 2 * n + 1) - take(0, size)) / (2 * n + 1)).astype(np.float32)
    return a


def spread(a, solid):
    """Carry the town's colours a little way into the sky, or its edges fringe."""
    out = a * solid
    weight = solid.copy()
    for n in (1, 4, 16, 64):
        near, w = blur(a * solid, n), blur(solid, n)
        fill = near / np.maximum(w, 1e-4)
        hole = (weight < 0.5) & (w > 1e-3)
        out = np.where(hole, fill, out)
        weight = np.where(hole, 1, weight)
    return out


def resample(a, w, h):
    """From the trace's even degrees to the picture's own columns and rows,
    each pixel the mean of all it covers."""
    rows, cols = a.shape[:2]
    s = np.linspace(-1, 1, w + 1)
    t = np.sign(s) * (1.5 - np.sqrt(2.25 - 2 * np.abs(s)))
    x = (t + 1) / 2 * cols
    v = np.linspace(0, 1, h + 1)
    up = np.where(v < SHARE, TOP - v / SHARE * (TOP - BEND), BEND - (v - SHARE) / (1 - SHARE) * (BEND - BOTTOM))
    y = (TOP - up) / (TOP - BOTTOM) * rows
    for axis, at in ((0, y), (1, x)):
        a = np.moveaxis(a, axis, 0)
        c = np.concatenate([np.zeros_like(a[:1], np.float64), np.cumsum(a, 0, np.float64)])
        i = np.minimum(at.astype(int), len(a) - 1)
        f = (at - i).reshape(-1, *[1] * (a.ndim - 1))
        c = c[i] * (1 - f) + c[i + 1] * f
        # Less than a pixel to a step: plain interpolation is the same sum.
        a = np.moveaxis((np.diff(c, axis=0) / np.diff(at).reshape(-1, *[1] * (a.ndim - 1))).astype(np.float32), 0, axis)
    return a


def sharpen(a, k=0.35):
    return np.clip(a + k * (a - blur(a, 1)), 0, None)


def srgb(x):
    x = np.clip(x, 0, 1)
    return np.where(x < 0.0031308, x * 12.92, 1.055 * x ** (1 / 2.4) - 0.055)


def save(name, a, quality, *more):
    picture = Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))
    temp = f"{SRC}/view-{name}.png"
    picture.save(temp)
    subprocess.run(["cwebp", "-quiet", "-m", "6", "-sharp_yuv", "-q", str(quality), *more, temp, "-o", f"{OUT}/view-{name}.webp"], check=True)
    print(name, picture.size, os.path.getsize(f"{OUT}/view-{name}.webp") // 1024, "KB")


ambient = load("ambient")
alpha = np.clip(ambient[..., 3:], 0, 1)
solid = (alpha > 0.5).astype(np.float32)
true = lambda a: spread(a[..., :3] / np.maximum(alpha, 0.05), solid)
sky = true(ambient)
light = sky @ np.array([0.2126, 0.7152, 0.0722], np.float32)
ratio = lambda n: true(load(n)) @ np.array([0.2126, 0.7152, 0.0722], np.float32) / np.maximum(light, 0.004)
far = load("depth")[..., None]
near = np.where(alpha > 0.02, 0.12 + 0.88 * np.exp(-far / 1500), 0) * alpha
suns = np.stack([ratio("morning"), ratio("afternoon")], -1)
night = true(load("night"))
for size, end, less in ((W, "", 0), (HALF, "-half", 4)):
    h = round(size * H / W)
    small = lambda a: resample(a, size, h)
    save(f"color{end}", srgb(sharpen(small(sky))), QUALITY["color"] + less)
    s = np.sqrt(np.clip(small(suns) / 8, 0, 1))
    save(f"suns{end}", np.concatenate([s, s.mean(-1, keepdims=True)], -1), QUALITY["suns"] + less)
    save(f"night{end}", srgb(sharpen(small(np.minimum(night, 6))) / 2), QUALITY["night"] + less)
    save(f"depth{end}", np.repeat(small(near), 3, -1), QUALITY["depth"])
if SKY != "-":
    a = np.load(SKY)[..., :3].astype(np.float32)
    # Grey is cloud, blue is not.
    grey = a[..., 0] / np.maximum(a[..., 2], 1e-4)
    base = np.percentile(grey, 20, axis=1, keepdims=True)  # paler lower down
    base = np.minimum(blur(base, 20), 0.62)
    d = np.clip((grey - base - 0.03) / (0.86 - base), 0, 1)
    b = a @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    # The camera's own sun is taken out: ours moves.
    b = np.clip(b / np.maximum(blur(b, 60), np.percentile(b, 50)) / 1.6, 0, 1) ** 0.8
    save("clouds", np.stack([d, b, (d + b) / 2], -1), 55)
