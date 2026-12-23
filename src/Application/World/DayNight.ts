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
    sun: { elevation: number; hourAngle: number; declination: number };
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
