"""Synthesize the sound of finding every record (World/Finale.ts, BEATS).

Run: python3 scripts/make-finale.py   (requires numpy, scipy and ffmpeg)

Made from scratch with a fixed seed, no samples. It has no key, so it sits
over whichever song the last record plays. Writes
static/audio/atmosphere/finale.mp3 (~15 s stereo, 128 kbps).
"""
import subprocess, tempfile
from pathlib import Path
import numpy as np
from scipy import signal
from scipy.io import wavfile

SR, LONG, REVEAL, ROOM, BEAR = 44_100, 15.0, 5.6, 8.1, 12.5
OUT = Path(__file__).resolve().parents[1] / "static/audio/atmosphere/finale.mp3"
rng = np.random.default_rng(20_261_227)
n = int(SR * LONG)
t = np.arange(n) / SR
mix = np.zeros((2, n))


def add(wave, at, pan=0.0, level=1.0):
    i = int(at * SR)
    wave = wave[: n - i]
    for side, gain in enumerate((np.sqrt((1 - pan) / 2), np.sqrt((1 + pan) / 2))):
        mix[side, i : i + len(wave)] += wave * gain * level


def low(x, hz, order=2):
    return signal.sosfilt(signal.butter(order, hz, "low", fs=SR, output="sos"), x)


# Out of focus: a soft breath down.
s = np.arange(int(SR * 1.4)) / SR
add(low(rng.standard_normal(len(s)), 420) * np.sin(np.pi * np.clip(s / 1.4, 0, 1)) ** 2, 0, level=1.6)

# The lines: air that opens and rises to the reveal, wider and brighter.
up = np.clip((t - 0.5) / (REVEAL - 0.62), 0, 1)
swell = up**2.4 * (t < REVEAL - 0.1)
swell = np.convolve(swell, np.ones(1200) / 1200, "same")
for side in (0, 1):
    noise = rng.standard_normal(n)
    out = np.zeros(n)
    for hz, open_at in ((300, 0.0), (700, 0.2), (1500, 0.42), (3200, 0.62), (6500, 0.8)):
        band = signal.sosfilt(signal.butter(2, [hz / 1.5, hz * 1.5], "band", fs=SR, output="sos"), noise)
        out += band * np.clip((up - open_at) / 0.25, 0, 1) * (420 / hz) ** 0.35
    mix[side] += out * swell * 0.75
# Low tones gliding up, a little apart from each other.
for k, pan in ((1.0, 0), (1.498, -0.5), (2.003, 0.5)):
    glide = 46 * k * 2 ** (up * 1.0)
    add(np.sin(2 * np.pi * np.cumsum(glide) / SR) * swell, 0, pan, 0.3 / k)


# A line lighting up: a tiny glass tick, more and more of them.
def tick(hz, ring):
    s = np.arange(int(SR * ring * 5)) / SR
    return sum(np.sin(2 * np.pi * hz * m * s) * np.exp(-s / ring * m) / m for m in (1, 2.76, 5.4))


for at in np.sort(0.75 + (REVEAL - 1.0) * rng.random(120) ** 0.62):
    add(tick(rng.uniform(1900, 5200), rng.uniform(0.02, 0.07)), at, rng.uniform(-0.9, 0.9), 0.03 + 0.05 * (at / REVEAL) ** 2)

# The reveal: a deep drop, a burst of air, and gold falling.
s = np.arange(int(SR * 4)) / SR
drop = np.sin(2 * np.pi * np.cumsum(31 + 62 * np.exp(-s * 7)) / SR) * np.exp(-s * 1.25)
add(np.tanh(drop * 2.2), REVEAL, level=0.95)
burst = rng.standard_normal(len(s))
for pan in (-0.8, 0.8):
    add(low(rng.standard_normal(len(s)), 5200) * np.exp(-s * 5) + low(burst, 900) * np.exp(-s * 2.2) * 0.8, REVEAL, pan, 0.55)
for at in REVEAL + 0.04 + rng.exponential(0.85, 170):
    if at < LONG - 0.5:
        add(tick(rng.uniform(2400, 7600), rng.uniform(0.04, 0.2)), at, rng.uniform(-1, 1), 0.055 * np.exp(-(at - REVEAL) / 1.8))
# The rest of the room comes back: a wave going by, from right to left.
s = np.arange(int(SR * 2.6)) / SR
rise = np.sin(np.pi * np.clip(s / 2.6, 0, 1) ** 0.75) ** 2
for hz, pan, late in ((500, 0.6, 0.0), (1100, 0.1, 0.12), (2600, -0.5, 0.25)):
    band = signal.butter(2, [hz / 1.8, hz * 1.8], "band", fs=SR, output="sos")
    add(signal.sosfilt(band, rng.standard_normal(len(s))) * rise * (500 / hz) ** 0.3, ROOM + late, pan, 0.55)
for at in np.sort(ROOM + 0.2 + 2.1 * rng.random(70)):
    add(tick(rng.uniform(2400, 6800), rng.uniform(0.04, 0.16)), at, 0.8 - 1.5 * (at - ROOM) / 2.3, 0.04)
# The bear's shades come on.
for k, hz in enumerate((1318, 1975, 2637)):
    add(tick(hz, 0.28), BEAR + 0.07 * k, (k - 1) * 0.4, 0.07)

# A big, soft room round all of it.
s = np.arange(int(SR * 2.6)) / SR
for side in (0, 1):
    tail = low(rng.standard_normal(len(s)), 5000) * np.exp(-s * 2.3)
    wet = signal.fftconvolve(mix[side], tail / np.sqrt((tail**2).sum()))[:n]
    mix[side] = mix[side] + wet * 0.32
mix *= np.clip((LONG - t) / 1.2, 0, 1)
mix = np.tanh(mix / np.abs(mix).max() * 1.5) * 0.84
with tempfile.NamedTemporaryFile(suffix=".wav") as wav:
    wavfile.write(wav.name, SR, (mix.T * 32767).astype(np.int16))
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", wav.name, "-b:a", "128k", "-map_metadata", "-1", str(OUT)], check=True)
print(OUT.name, OUT.stat().st_size // 1024, "KB")
for a, b in ((0, 1), (1, 3), (3, 5.4), (5.6, 6.6), (6.6, 8), (8.1, 10.6), (10.6, 14)):
    part = mix[:, int(a * SR) : int(b * SR)]
    print(f"{a}-{b}s  rms {20 * np.log10(np.sqrt((part**2).mean()) + 1e-9):.1f} dB")
