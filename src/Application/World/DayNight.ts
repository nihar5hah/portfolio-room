/**
 * Bangalore's sky, worked out from the real clock: where the sun and moon
 * are, how much daylight there is, and what the room's lights should do
 * about it. Pure functions, so the room and its tests share one source.
 *
 * Solar position: the NOAA low-precision formulae (good to ~0.1°), for
 * Bengaluru (12.97° N, 77.59° E). The moon is approximated from its phase:
 * it trails the sun by `phase × 360°` of hour angle and sits on the equator,
 * which puts moonrise and moonset within the right hour or so.
 */
export const BANGALORE = { lat: 12.9716, lon: 77.5946 };

const rad = Math.PI / 180;
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const smoothstep = (x: number, a: number, b: number) => {
    const t = clamp((x - a) / (b - a));
    return t * t * (3 - 2 * t);
};

/**
 * Hours since midnight in Bangalore, to the millisecond (e.g. 21.5 for
 * 9:30 pm IST). Plain arithmetic: India is UTC+5:30 all year, and the wall
 * clock asks every frame, where a date formatter costs ~27 µs a call.
 */
export function bangaloreHour(date: Date) {
    return ((date.getTime() + 5.5 * 3.6e6) % 864e5) / 3.6e6;
}

/** Days since J2000.0. */
const j2000 = (date: Date) => date.getTime() / 86400000 + 2440587.5 - 2451545;

/** Sun's elevation and hour angle (degrees) over Bangalore. */
export function sunPosition(
    date: Date,
    lat = BANGALORE.lat,
    lon = BANGALORE.lon,
) {
    const n = j2000(date);
    const L = (280.46 + 0.9856474 * n) % 360;
    const g = ((357.528 + 0.9856003 * n) % 360) * rad;
    const lambda = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad;
    const epsilon = (23.439 - 0.0000004 * n) * rad;
    const declination = Math.asin(Math.sin(epsilon) * Math.sin(lambda));
    const ascension =
        Math.atan2(Math.cos(epsilon) * Math.sin(lambda), Math.cos(lambda)) /
        rad;
    const gmst = (280.46061837 + 360.98564736629 * n) % 360;
    let hourAngle = (gmst + lon - ascension) % 360;
    if (hourAngle > 180) hourAngle -= 360;
    if (hourAngle < -180) hourAngle += 360;
    return {
        elevation: elevationOf(hourAngle, declination / rad, lat),
        hourAngle,
        declination: declination / rad,
    };
}

function elevationOf(hourAngle: number, declination: number, lat: number) {
    return (
        Math.asin(
            Math.sin(lat * rad) * Math.sin(declination * rad) +
                Math.cos(lat * rad) *
                    Math.cos(declination * rad) *
                    Math.cos(hourAngle * rad),
        ) / rad
    );
}

/** Moon phase, 0 = new, 0.5 = full, 1 = new again. */
export function moonPhase(date: Date) {
    const synodic = 29.530588853;
    const newMoon = Date.UTC(2000, 0, 6, 18, 14) / 86400000;
    const days = date.getTime() / 86400000 - newMoon;
    return (((days / synodic) % 1) + 1) % 1;
}

export function moonPosition(date: Date) {
    const sun = sunPosition(date);
    const phase = moonPhase(date);
    let hourAngle = sun.hourAngle - phase * 360;
    hourAngle = ((((hourAngle + 180) % 360) + 360) % 360) - 180;
    return {
        elevation: elevationOf(hourAngle, 0, BANGALORE.lat),
        hourAngle,
        phase,
    };
}

export interface SkyState {
    /** Bangalore clock, hours. */
    hour: number;
    sun: { elevation: number; hourAngle: number };
    moon: { elevation: number; hourAngle: number; phase: number };
    /** 0 at night → 1 in full daylight. */
    day: number;
    /** Warm light of sunrise and sunset, 0–1. */
    golden: number;
    /** 1 in full dark, stars out. */
    night: number;
    /** Share of the city's windows lit, 0–1. */
    cityLights: number;
    /** Moonlight strength: moon up, sky dark, scaled by how full it is. */
    moonlight: number;
    /** Direct sun through the west-facing window (afternoon and sunset). */
    westSun: number;
}

export function skyState(date: Date): SkyState {
    const sun = sunPosition(date);
    const moon = moonPosition(date);
    const hour = bangaloreHour(date);
    const e = sun.elevation;
    const day = smoothstep(e, -4, 14);
    const golden = e > -8 ? Math.exp(-(((e - 2) / 6.5) ** 2)) : 0;
    const night = 1 - smoothstep(e, -14, -3);
    // Evenings are busiest; the city winds down after midnight.
    const late = smoothstep(hour, 0.5, 3) * (1 - smoothstep(hour, 4.5, 6));
    const cityLights = (1 - day) * (0.85 - 0.6 * late);
    const full = (1 - Math.cos(moon.phase * Math.PI * 2)) / 2;
    const moonlight =
        (1 - day) * smoothstep(moon.elevation, -2, 18) * (0.25 + 0.75 * full);
    // The window is on the room's west wall: the sun only shines straight in
    // after noon, strongest as it sinks, gone once it sets.
    const westSun =
        smoothstep(sun.hourAngle, 5, 40) *
        smoothstep(e, -1, 4) *
        (1 - smoothstep(e, 55, 75));
    return {
        hour,
        sun,
        moon,
        day,
        golden,
        night,
        cityLights,
        moonlight,
        westSun,
    };
}

/** Old name kept for the room's minute-by-minute checks. */
export type SkyPhase = 'day' | 'dusk' | 'night';
export function skyPhaseOf(state: SkyState): SkyPhase {
    if (state.day > 0.75) return 'day';
    if (state.night > 0.75) return 'night';
    return 'dusk';
}

type RGB = [number, number, number];
const hex = (h: string): RGB => [
    parseInt(h.slice(1, 3), 16),
    parseInt(h.slice(3, 5), 16),
    parseInt(h.slice(5, 7), 16),
];
const mix = (a: RGB, b: RGB, t: number): RGB => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
];
const css = (c: RGB, alpha = 1) =>
    `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${alpha})`;
/** Deterministic noise so the skyline and stars never flicker between repaints. */
const hash = (n: number) => {
    const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return s - Math.floor(s);
};

// One design pixel spans two output pixels at 2048 wide. The final downsample
// models a lens focused on the room. No dependency on CanvasFilter in Safari.
const W = 1024,
    H = 512,
    horizon = H * 0.54;
type Paint = CanvasRenderingContext2D;
function layer(w = W, h = H) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    return canvas.getContext('2d');
}

function disc(c: Paint, x: number, y: number, r: number, color: string) {
    c.fillStyle = color;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
}

// A bank of clouds projected toward the horizon. Store optical depth and the
// illuminated edge separately so their colour can follow the setting sun.
function clouds() {
    const w = 256,
        h = 84;
    const body = layer(w, h),
        light = layer(w, h),
        east = layer(w, h);
    if (!body || !light || !east) return;
    const shadow = body.createImageData(w, h),
        rim = light.createImageData(w, h),
        other = east.createImageData(w, h);
    const noise = Float32Array.from({ length: 8192 }, (_, i) => hash(i));
    const field = new Float32Array(w * h);
    // Each octave shares the same vertical interpolation across a scanline.
    for (let s = 1; s <= 32; s *= 2) {
        const weight = s ** -0.78;
        for (let y = 0; y < h; y++) {
            const v = (y * s) / (22 - y * 0.13);
            const row = 131 * Math.floor(v);
            const b = smoothstep(v - Math.floor(v), 0, 1);
            for (let x = 0; x < w; x++) {
                const u = (x * s) / 39;
                const n = (Math.floor(u) + row) & 8191;
                const a = smoothstep(u - Math.floor(u), 0, 1);
                const top = noise[n] * (1 - a) + noise[(n + 1) & 8191] * a;
                const bottom =
                    noise[(n + 131) & 8191] * (1 - a) +
                    noise[(n + 132) & 8191] * a;
                field[y * w + x] += (top * (1 - b) + bottom * b - 0.5) * weight;
            }
        }
    }
    for (let i = 0; i < field.length; i++) {
        const v = field[i],
            density =
                smoothstep(v, -0.025, 0.39) *
                (1 - smoothstep(i / field.length, 0.72, 1));
        shadow.data[4 * i + 3] = 255 * density;
        for (let side = -1; side <= 1; side += 2) {
            const sample = field[Math.min(i + w + side * 3, field.length - 1)];
            const mask = side === 1 ? rim : other;
            mask.data[4 * i + 3] =
                255 * density * clamp(0.35 + 2.4 * (v - sample));
        }
    }
    body.putImageData(shadow, 0, 0);
    light.putImageData(rim, 0, 0);
    east.putImageData(other, 0, 0);
    return [body, light, east];
}

const bulbs = ['#ffae65', '#ffdc9c', '#ffebcb', '#c7def7', '#fff1e2'];
function bokeh(c: Paint, x: number, y: number, r: number, color: string) {
    const g = c.createRadialGradient(x, y, 0, x, y, r * 2.6);
    const tint = hex(color);
    g.addColorStop(0, css(tint, 0.78));
    g.addColorStop(0.29, css(tint, 0.66));
    g.addColorStop(0.35, css(tint, 0.88));
    g.addColorStop(0.43, css(tint, 0.19));
    g.addColorStop(1, css(tint, 0));
    c.fillStyle = g;
    c.fillRect(x - r * 3, y - r * 3, r * 6, r * 6);
}

// Trim the unused sky above each layer to keep the cached bitmaps small.
function cityLayer(top: number) {
    const c = layer(W, H - top);
    c?.translate(0, -top);
    return c;
}

// Draw each depth once. A nearer building also erases the lights behind it.
// Two occupancy masks let the residential windows go dark after midnight.
function district(depth: number) {
    const start = [155, 170, 145, 295][depth];
    const day = cityLayer(start),
        night = cityLayer(start),
        late = cityLayer(start),
        evening = cityLayer(start);
    if (!day || !night || !late || !evening) return;
    let seed = 137 + depth * 1903;
    const rand = () => hash(++seed);
    const base = [290, 310, 350, 437][depth];
    const scale = [0.17, 0.32, 0.58, 0.93][depth];
    const faces = [false, true].map((glass) =>
        Array.from({ length: 24 }, (_, i) =>
            css(
                mix(
                    glass ? [52, 77, 93] : [71, 79, 86],
                    glass ? [175, 198, 211] : [244, 231, 210],
                    i / 23,
                ),
            ),
        ),
    );
    const dark = Array.from({ length: 24 }, (_, i) =>
        css(mix([5, 10, 18], [29, 38, 50], i / 32)),
    );
    const box = (
        x: number,
        y: number,
        w: number,
        h: number,
        value: number,
        glass = false,
    ) => {
        day.fillStyle = faces[+glass][Math.floor(value * 23)];
        night.fillStyle = dark[Math.floor(value * 23)];
        day.fillRect(x, y, w, h);
        night.fillRect(x, y, w, h);
    };
    for (let x = -30; x < W; ) {
        const office = rand() < 0.12,
            floors =
                depth === 3
                    ? 3 + Math.floor(rand() * 6)
                    : 10 + Math.floor(rand() * 16);
        const pitch = (8 + rand() * 2) * scale;
        const w = Math.round((office ? 134 : 46 + rand() * 61) * scale);
        const y = Math.round(
            base -
                pitch * floors +
                (rand() - 0.5) * 24 +
                (depth === 3 ? 10 : 0),
        );
        const side = Math.round(w * (0.16 + 0.32 * rand())),
            face = w - side;
        const shade = 0.26 + 0.62 * rand(),
            roof = w * (0.12 + 0.18 * rand());
        const stair = Math.floor(rand() * 5),
            cols = office ? 4 : 2 + Math.floor(rand() * 4);
        for (const mask of [late, evening]) mask.clearRect(x, y, w, H - y);
        box(x, y, w, H - y, shade, office);
        box(x + face, y, side, H - y, shade * 0.53, office);
        box(x + side, y - 7 * scale, roof, 8 * scale, shade * 0.82);
        box(x + side - 1, y - 8 * scale, roof + 2, 1.6 * scale, 0.9);
        if (rand() < 0.8) {
            box(x + w * 0.69, y - 5 * scale, 7 * scale, 5 * scale, 0.03);
            box(x + w * 0.68, y - 6 * scale, 8 * scale, 1.6 * scale, 0.12);
        }
        if (rand() < 0.38) {
            box(x + w * 0.53, y - 5, 1, 6, 0.23);
            for (const c of [day, night])
                disc(
                    c,
                    x + w * 0.53,
                    y - 5,
                    2 * scale,
                    c === day ? '#ccc8be' : '#20242f',
                );
        }
        if (rand() < 0.25) {
            const mast = (6 + rand() * 32) * (depth === 0 ? 0.32 : 0.74);
            box(x + face, y - mast, 1, mast, 0.15);
            if (rand() < 0.42)
                box(
                    x + face - 10,
                    y - mast + 4,
                    depth === 0 ? 11 : 35,
                    1.2,
                    0.5,
                );
            else bokeh(late, x + face, y - mast, 1.6, '#ff452d');
        }
        if (depth === 0 && x % 141 < 20) {
            box(x + 3, y - 32, w - 6, 34, 0.28, true);
            box(x + w * 0.28, y - 42, w * 0.4, 12, 0.42);
            box(x + w * 0.49, y - 58, 1, 19, 0.2);
        }
        if (depth >= 2) {
            const split = x + w * 0.31;
            box(split, y - 3, face * 0.23, 5, shade * 0.56);
            box(x + face - 1, y + 1, 1.5, base - y, shade * 0.34);
            for (let j = 0; j < 9; j++) {
                const left = x + (j * w) / 9,
                    top = base + hash(j + x) * 29;
                box(left, top, w * 0.2, 64, 0.27 + hash(j - x) * 0.61);
                box(left, top - 1, w * 0.2, 2, 0.85);
                box(left, top + 3, w * 0.14, 4, 0.17, true);
                if (hash(x * 3 + j) < 0.42)
                    bokeh(
                        evening,
                        left,
                        top + 5,
                        1.2 + hash(x - j) * 1.6,
                        bulbs[j % 5],
                    );
            }
        }
        if (depth > 0) {
            const cell = face / cols;
            for (let row = 0; row < floors; row++) {
                const top = y + pitch * (row + 0.24),
                    shut = rand() < 0.23;
                box(x, top, face, pitch * 0.57, 0.12, true);
                box(
                    x + face + side * 0.2,
                    top,
                    side * 0.65,
                    pitch * 0.44,
                    0.05,
                    true,
                );
                if (!office)
                    box(
                        x - 1,
                        top + pitch * 0.63,
                        face + 2,
                        1.6 * scale,
                        shade + 0.07,
                    );
                for (let k = 0; k < cols; k++) {
                    const left = x + k * cell,
                        core = k === stair && !office;
                    box(
                        left,
                        top - 0.4,
                        cell * (office ? 0.09 : core ? 0.5 : 0.3),
                        pitch * 0.83,
                        shade * 0.86,
                    );
                    if (
                        (shut && !core) ||
                        rand() > (core ? 0.71 : office ? 0.53 : 0.32)
                    )
                        continue;
                    const mask = core || rand() < 0.21 ? late : evening;
                    const colour =
                        bulbs[office ? 3 + (row % 2) : Math.floor(rand() * 5)];
                    mask.globalAlpha = 0.26 + rand() * 0.68;
                    mask.fillStyle = colour;
                    mask.fillRect(
                        left + cell * (office ? 0.07 : 0.28),
                        top,
                        cell * (office ? 0.89 : 0.22 + rand() * 0.47),
                        pitch * (0.27 + 0.29 * rand()),
                    );
                    mask.globalAlpha = 1;
                }
            }
            if (depth > 1) {
                const at = base - 14 - rand() * 20;
                if (hash(x + 9) < 0.6) {
                    const offset = hash(x + 17) * 13;
                    box(x + 2, y - offset, w * 0.55, offset, 0.35, true);
                    box(x + 4, y - offset - 2, w * 0.54, 2, 0.7);
                    evening.fillStyle = hash(x) > 0.5 ? '#d46647' : '#a7bcca';
                    evening.fillRect(x + 6, y - offset + 2, w * 0.24, 1.8);
                }
                box(x - 3, at, w + 6, 3, 0.8);
                box(x, at + 3, w, 20, 0.09, true);
                for (let j = 0; j < 5; j++) {
                    box(x + (w * j) / 5, at, 2, 22, 0.42);
                    if (rand() < 0.48)
                        bokeh(
                            evening,
                            x + (w * (j + 0.45)) / 5,
                            at + 6,
                            1.5 + rand() * 2,
                            bulbs[j],
                        );
                }
                if (rand() < 0.45) box(x + 3, y + 2, w * 0.12, base - y, 0.75);
            }
            if (rand() < 0.34)
                bokeh(evening, x + w * 0.48, base - 10, 3.3, '#ffe0a8');
        }
        x += w * (depth === 2 ? 0.96 + rand() * 2.2 : 0.78 + rand() * 0.42);
    }
    return { day, night, late, evening };
}

function foreground() {
    const day = cityLayer(275),
        night = cityLayer(275),
        traffic = cityLayer(275),
        wet = cityLayer(275);
    if (!day || !night || !traffic || !wet) return;
    let seed = 9823;
    const rand = () => hash(++seed);
    // Reuse clusters of foliage instead of stroking thousands of separate crowns.
    const canopy = layer(256, 96);
    if (!canopy) return;
    for (let i = 0; i < 4; i++) {
        for (let j = 0; j < 84; j++) {
            const x = 32 + 64 * i + (hash(i * 100 + j) - 0.5) * 52;
            const y =
                23 +
                (hash(i * 100 + j + 600) - 0.5) * 22 +
                Math.abs(x - 32 - 64 * i) * 0.26;
            const r = 1 + hash(i * 100 + j + 1000) * 5;
            disc(
                canopy,
                x,
                y,
                r,
                ['#415643', '#435d44', '#435940', '#596947', '#233e37'][j % 5],
            );
            disc(
                canopy,
                x,
                48 + y,
                r,
                ['#090e16', '#0c141b', '#101820'][j % 3],
            );
        }
    }
    function trees(start: number, end: number, base: number, count: number) {
        for (let i = 0; i < count; i++) {
            const x = start + rand() * (end - start),
                y = base + rand() * 43,
                r = 13 + rand() * 25;
            const u = 64 * (i % 4);
            day.drawImage(
                canopy.canvas,
                u,
                0,
                64,
                48,
                x - r,
                y - r * 0.75,
                2 * r,
                1.5 * r,
            );
            night.drawImage(
                canopy.canvas,
                u,
                48,
                64,
                48,
                x - r,
                y - r * 0.75,
                2 * r,
                1.5 * r,
            );
        }
    }
    for (const c of [day, night]) {
        c.fillStyle = c === day ? '#354d42' : '#080d15';
        c.fillRect(0, 375, W, H);
    }
    trees(0, W, 352, 83);
    // Road bends away between the roofs. Lamps stay on when the offices empty.
    const road = (t: number) => [
        618 - 285 * t + 32 * Math.sin(5 * t),
        330 + 199 * t,
    ];
    for (const c of [day, night]) {
        c.beginPath();
        for (const side of [-1, 1])
            for (let j = 0; j <= 60; j++) {
                const t = side < 0 ? j / 60 : 1 - j / 60;
                const [x, y] = road(t);
                c.lineTo(x + side * (4 + t * 78), y);
            }
        c.closePath();
        c.fillStyle = c === day ? '#716e69' : '#1d1d23';
        c.fill();
        for (const k of [-1, -0.5, 0, 0.5, 1]) {
            c.strokeStyle = c === day ? '#b1aca4' : '#4e433c';
            c.lineWidth = k === 0 ? 2.6 : 0.85;
            c.beginPath();
            for (let j = 0; j <= 70; j++) {
                const t = j / 70,
                    [x, y] = road(t);
                if (Math.abs(k) === 0.5 && j % 2)
                    c.moveTo(x + k * (4 + t * 78), y);
                else c.lineTo(x + k * (4 + t * 78), y);
            }
            c.stroke();
        }
    }
    for (let i = 0; i < 108; i++) {
        const t = i < 18 ? i / 18 : rand(),
            [x, y] = road(t),
            side = i % 2 ? 1 : -1;
        const lamp = i < 18,
            px = x + side * (4 + t * 78) * (lamp ? 0.95 : 0.15 + rand() * 0.56);
        const h = lamp ? 8 + 26 * t : 0;
        const color = lamp
            ? i % 3
                ? '#ffb35f'
                : '#dceeff'
            : side < 0
              ? '#ff5b38'
              : '#fff0cb';
        if (lamp)
            for (const c of [day, night]) {
                c.fillStyle = c === day ? '#50525a' : '#0c131c';
                c.fillRect(px, y - h, 1.1, h);
            }
        if (lamp) {
            const pool = night.createRadialGradient(
                px,
                y,
                1,
                px,
                y,
                12 + t * 29,
            );
            pool.addColorStop(0, css(hex(color), 0.23));
            pool.addColorStop(1, css(hex(color), 0));
            night.fillStyle = pool;
            night.fillRect(px - 42, y - 42, 84, 84);
        } else {
            day.fillStyle = ['#bdbcc0', '#464545', '#958477', '#e2e0d9'][i % 4];
            day.fillRect(px - 6 * t, y - 2, 4 + t * 9, 2 + t * 4);
            night.fillStyle = '#0b0c14';
            night.fillRect(px - 4 * t, y - 2, 4 + t * 8, 2 + t * 5);
        }
        bokeh(traffic, px, y - h, (lamp ? 2.9 : 1.4) + t * 1.5, color);
        if (!lamp) {
            traffic.fillStyle = css(hex(color), 0.45);
            const [tx, ty] = road(t + 0.02);
            traffic.strokeStyle = traffic.fillStyle;
            traffic.lineWidth = 1.7;
            traffic.beginPath();
            traffic.moveTo(px, y);
            traffic.lineTo(px + (tx - x) * t, y + (ty - y) * t);
            traffic.stroke();
        }
        for (let j = 0; j < 14; j++) {
            wet.fillStyle = css(hex(color), 0.55 * (1 - j / 15));
            wet.fillRect(
                px + rand() * 4 - 2,
                y + j * t * 2.6,
                2 + rand() * 3,
                1.65,
            );
        }
    }
    trees(0, 315, 423, 44);
    trees(567, W, 397, 63);
    trees(474, W, 462, 59);
    trees(615, 722, 328, 15);
    // Close terraces, parapets and dark rooftop water tanks.
    for (let i = 0; i < 21; i++) {
        const x = i < 10 ? rand() * 250 : 585 + rand() * 434;
        const y = 410 + rand() * 95,
            w = 42 + rand() * 76;
        for (const c of [day, night]) {
            const lit = c === day;
            c.fillStyle = lit ? '#867e72' : '#0e1320';
            c.fillRect(x, y, w, 80);
            c.fillStyle = lit ? '#bbb3a2' : '#252834';
            c.fillRect(x - 2, y, w + 4, 6);
            c.fillRect(x + 7, y - 10, w * 0.28, 12);
            c.fillStyle = lit ? '#363e43' : '#060b13';
            c.fillRect(x + w * 0.61, y - 13, 14, 14);
            for (let j = 0; j < 4; j++) {
                c.fillRect(x + 3, y + 12 + j * 17, w - 11, 9);
                for (let k = 0; k < 4; k++) {
                    c.fillStyle = lit
                        ? i % 2
                            ? '#988e82'
                            : '#827e77'
                        : '#111724';
                    c.fillRect(
                        x + (w * k) / 4,
                        y + 9 + j * 17,
                        3 + (i % 6),
                        13,
                    );
                }
                c.fillStyle = lit ? '#363e43' : '#060b13';
            }
        }
        for (let j = 0; j < 5; j++)
            bokeh(
                traffic,
                x + rand() * w,
                y + 15 + 17 * Math.floor(rand() * 4),
                1.7 + rand() * 2,
                bulbs[j],
            );
    }
    for (const x of [122, 207, 372, 757, 826, 941]) {
        const y = 330 + rand() * 74;
        for (const c of [day, night]) {
            c.fillStyle = c === day ? '#293d30' : '#060c13';
            c.fillRect(x - 2, y, 4, H - y);
            for (let i = -6; i <= 6; i++) {
                c.beginPath();
                c.moveTo(x, y);
                c.quadraticCurveTo(
                    x + i * 4,
                    y - 42 + Math.abs(i) * 3,
                    x + i * 8,
                    y + 12 * Math.sin(i * 4),
                );
                c.quadraticCurveTo(
                    x + i * 4,
                    y - 24 + Math.abs(i) * 3,
                    x,
                    y + 4,
                );
                c.fill();
            }
        }
    }
    return { day, night, traffic, wet };
}

function panorama() {
    const scene = layer(),
        soft = layer(382, 191),
        tint = layer(),
        cloud = clouds(),
        near = foreground();
    if (!scene || !soft || !tint || !cloud || !near) return;
    return { scene, soft, tint, cloud, near, city: [0, 1, 2, 3].map(district) };
}
let cached: ReturnType<typeof panorama>;

export function paintSky(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    sky: SkyState,
    weather: { overcast: number; rain: number } = { overcast: 0, rain: 0 },
) {
    const { day, night, sun, moon, cityLights } = sky;
    const rain = clamp(weather.rain),
        cloud = clamp(weather.overcast + 0.4 * rain);
    const gold = Math.sqrt(sky.golden) * (1 - cloud * 0.88),
        dusk = 1 - night;
    const top = mix(
        mix(mix(hex('#060c19'), hex('#334e78'), dusk), hex('#609ad4'), day),
        mix(hex('#101522'), hex('#8492a2'), day),
        cloud,
    );
    const low = mix(
        mix(
            mix(mix(hex('#463a3d'), hex('#a39eb4'), dusk), hex('#fff9ed'), day),
            hex('#ffac65'),
            gold,
        ),
        mix(hex('#353640'), hex('#c4cbd0'), day),
        cloud,
    );
    if (!ctx) return;
    if (typeof document !== 'undefined' && ctx.canvas) cached ??= panorama();
    const c = cached?.scene ?? ctx;
    const background = c.createLinearGradient(
        0,
        0,
        0,
        cached ? horizon : height * 0.54,
    );
    background.addColorStop(0, css(top));
    background.addColorStop(
        0.67,
        css(mix(mix(top, low, 0.46), hex('#ea8a83'), gold * 0.45)),
    );
    background.addColorStop(1, css(low));
    c.fillStyle = background;
    if (!cached) {
        c.fillRect(0, 0, width, height);
        return;
    }
    c.fillRect(0, 0, W, H);
    const { soft, tint, city, near } = cached;
    const up = (e: number) => horizon * (1 - e / 38);
    const across = (a: number) => W * (0.5 + a / 200);
    for (let i = 0; i < 19; i++)
        disc(
            c,
            W * hash(i),
            horizon * 0.73 * hash(i + 40),
            0.9,
            css([223, 226, 245], night * 0.42 * (1 - cloud)),
        );
    c.globalAlpha = clamp(1 - cloud * 1.15);
    if (sun.elevation > -4 && sun.hourAngle > 0) {
        const x = across(sun.hourAngle),
            y = up(sun.elevation);
        const glow = c.createRadialGradient(x, y, 6, x, y, 345);
        glow.addColorStop(0, '#fffde4');
        glow.addColorStop(0.19, 'rgba(255,210,131,.55)');
        glow.addColorStop(1, 'rgba(255,196,128,0)');
        c.fillStyle = glow;
        c.fillRect(0, 0, W, H);
        disc(c, x, y, 8, '#fffde4');
    }
    if (moon.elevation > -3 && moon.phase > 0.03 && moon.phase < 0.97) {
        const x = across(moon.hourAngle),
            y = up(moon.elevation);
        const sign = moon.phase < 0.5 ? 1 : -1;
        const shade = Math.cos(moon.phase * 2 * Math.PI);
        c.fillStyle = css([249, 241, 216], 1 - 0.72 * day);
        for (let j = -10; j <= 10; j++) {
            const r = sign * Math.sqrt(100 - j * j);
            c.fillRect(x + r * shade, y + j, r * (1 - shade), 1);
        }
    }
    function draw(source: Paint, alpha: number) {
        if (alpha <= 0) return;
        c.globalAlpha = clamp(alpha);
        c.drawImage(source.canvas, 0, H - source.canvas.height);
        c.globalAlpha = 1;
    }
    function haze(mask: Paint, color: RGB, opacity: number, isCloud = false) {
        if (opacity <= 0) return;
        tint.globalCompositeOperation = 'copy';
        if (isCloud) tint.drawImage(mask.canvas, 0, 0, W, horizon);
        else tint.drawImage(mask.canvas, 0, H - mask.canvas.height);
        tint.globalCompositeOperation = 'source-in';
        tint.fillStyle = css(color);
        tint.fillRect(0, 0, W, H);
        draw(tint, opacity);
    }
    c.globalAlpha = 1;
    for (let i = 0; i < 2; i++) {
        const color = i
            ? mix(
                  mix([62, 61, 71], [255, 255, 252], day),
                  [255, 174, 108],
                  gold,
              )
            : mix(mix([20, 26, 40], [153, 168, 189], day), [87, 72, 99], gold);
        if (!i) haze(cached.cloud[0], color, 0.76, true);
        else {
            const west = smoothstep(sun.hourAngle, -35, 35);
            const strength = 0.73 * (1 - cloud * 0.74);
            haze(cached.cloud[1], color, strength * west, true);
            haze(cached.cloud[2], color, strength * (1 - west), true);
        }
    }
    // Warm western glow lingers below the horizon after the disc sets.
    if (gold > 0 && sun.hourAngle > 0) {
        const glow = c.createRadialGradient(
            W * 0.84,
            horizon,
            0,
            W * 0.84,
            horizon,
            W * 0.65,
        );
        glow.addColorStop(0, css([255, 196, 114], gold * 0.6));
        glow.addColorStop(1, css([255, 151, 86], 0));
        c.fillStyle = glow;
        c.fillRect(0, 0, W, H);
    }
    const brightness = clamp(day + 0.24 * dusk + 0.05 * sky.moonlight);
    city.forEach((row, i) => {
        if (!row) return;
        draw(row.night, 1);
        draw(row.day, brightness);
        draw(row.late, Math.min(1, cityLights * 4) * (0.68 - 0.2 * rain));
        draw(row.evening, cityLights * 0.94);
        haze(
            row.day,
            low,
            clamp(
                [0.79, 0.56, 0.28, 0.14][i] +
                    0.12 * day +
                    0.21 * cloud +
                    0.08 * rain,
            ),
        );
    });
    draw(near.night, 1);
    draw(near.day, brightness);
    draw(near.wet, rain * cityLights);
    draw(near.traffic, Math.min(1, cityLights * 2.5));
    haze(near.day, low, 0.13 * day + 0.25 * rain + 0.07 * cloud + 0.08 * gold);
    // Offset taps soften small windows without relying on ctx.filter.
    soft.drawImage(c.canvas, 0, 0, soft.canvas.width, soft.canvas.height);
    soft.globalAlpha = 0.5;
    soft.drawImage(c.canvas, 1, 0.6, soft.canvas.width, soft.canvas.height);
    soft.globalAlpha = 0.33;
    soft.drawImage(c.canvas, -0.65, 0.8, soft.canvas.width, soft.canvas.height);
    soft.globalAlpha = 1;
    ctx.drawImage(soft.canvas, 0, 0, width, height);
}
