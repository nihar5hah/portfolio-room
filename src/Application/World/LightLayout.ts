/**
 * Where everything sits in the traced light (BakedLight.ts, scripts/
 * bake-light.py). Two pictures, each with one tile per light:
 *
 * - the room: floor, walls and ceiling, flattened;
 * - the things in it: a square page for every piece of furniture, and under
 *   the pages a coarse grid of light through the air, for whatever moves or
 *   is too small to have a page.
 */

/** Room units per metre, as everywhere (Layout.ts). */
const METRE = 3300;
/** Light map pixels per metre of furniture (scripts/assets/kit.py). */
export const DENSITY = 80;
/**
 * Smaller pieces than this (square metres) get no page: a lamp's rods would
 * share a pixel with the gap beside them. The light in the air does.
 */
export const SMALLEST = 0.45;
/**
 * Sharper light where people look and things lie about; coarser on what is
 * big, plain or mostly hidden.
 */
export const SHARE: Record<string, number> = {
    'Walnut studio desk': 2.2,
    'Shelf books': 2.4,
    'Ledge books': 2,
    Bookshelf: 1.3,
    'Lounge chair': 1.4,
    'Reading table': 2,
    'Tatami pad': 1.4,
    'Embody chair': 1.6,
    'Bed frame': 0.35,
    'Pit surround': 0.55,
    'Display cabinet': 0.6,
    'Walnut wardrobe': 0.5,
    'Entry door': 0.5,
    'Doorway transom': 0.4,
    'Bangalore window': 0.6,
    'Wall mounted TV frame': 0.15,
    'Felt panel': 0.4,
    Curtain: 0.5,
};
/** The share of a page its islands cover. */
const FILLED = 0.6;

export const ROOM = { width: 1024, height: 704 };
export const PAGES = { width: 1024, height: 1536 };

/**
 * Light through the air: for each point of a 25 cm grid, what arrives from
 * +X, -X, +Y, -Y, +Z and -Z. Slices of constant height, laid out in rows.
 */
export const AIR = {
    counts: [44, 17, 31] as const,
    from: [-18000, -4548, -6500] as const,
    to: [18000, 10885, 18500] as const,
};
const ACROSS = Math.floor(PAGES.width / AIR.counts[0]);
export const AIR_ROWS = Math.ceil((6 * AIR.counts[1]) / ACROSS);
export const AIR_ACROSS = ACROSS;
export const THINGS = {
    width: PAGES.width,
    height: PAGES.height + AIR_ROWS * AIR.counts[2],
};

export interface Page {
    x: number;
    y: number;
    size: number;
}

/**
 * Square pages for pieces of these areas (square metres), biggest first in
 * rows. Too much for the sheet, and all of them shrink alike.
 */
export function layPages(areas: number[]): Page[] {
    const order = areas
        .map((area, i) => ({ area, i }))
        .sort((a, b) => b.area - a.area || a.i - b.i);
    const attempt = (scale: number) => {
        const pages: Page[] = [];
        let x = 0,
            y = 0,
            row = 0;
        for (const { area, i } of order) {
            const size = Math.max(
                6,
                Math.round(DENSITY * scale * Math.sqrt(area / FILLED)),
            );
            if (x + size > PAGES.width) {
                x = 0;
                y += row;
                row = 0;
            }
            pages[i] = { x, y, size };
            x += size;
            row = Math.max(row, size);
        }
        return { pages, height: y + row };
    };
    let low = 0.2,
        high = 3;
    for (let k = 0; k < 24; k++) {
        const middle = (low + high) / 2;
        if (attempt(middle).height <= PAGES.height) low = middle;
        else high = middle;
    }
    return attempt(low).pages;
}

/** Square metres of a piece, from its triangles in room units. */
export const squareMetres = (area: number) => area / (METRE * METRE);

/**
 * Every light in the room, as traced: where its glowing part is (room
 * units), its size and its power in watts. scripts/bake-light.py reads them
 * from the page (bake-light-export.js), so a lamp is moved in one place.
 * Colour and dimming come later, on the site (Environment.ts `lightRoom`).
 */
export interface Lamp {
    kind: 'bulb' | 'panel' | 'shade' | 'sun';
    at: [number, number, number];
    /** What a panel faces, or a lamp points at. Suns: elevation, southing. */
    to?: [number, number, number];
    /** A bulb's radius; a panel's width and height; a shade's radius and height. */
    size: number | [number, number];
    watts: number;
    /** Panels: how wide they throw, degrees. */
    spread?: number;
}

const bulb = (
    x: number,
    y: number,
    z: number,
    watts: number,
    size: number,
): Lamp => ({ kind: 'bulb', at: [x, y, z], watts, size });
const panel = (
    at: Lamp['at'],
    to: Lamp['at'],
    size: [number, number],
    watts: number,
    spread = 180,
): Lamp => ({ kind: 'panel', at, to, size, watts, spread });

export const LAMPS: Record<string, Lamp[]> = {
    // The fan's bowl is open below only; its motor shades the ceiling.
    ceiling: [panel([1300, 9180, 5500], [1300, 0, 5500], [560, 560], 74)],
    // Light spills out of the shade above and below, and glows through it.
    floorLamp: [
        bulb(9750, 1750, -5350, 34, 100),
        {
            kind: 'shade',
            at: [9750, 1763, -5350],
            size: [735, 880],
            watts: 7,
        },
    ],
    // A bare bulb: the brass and enamel round it shape the pool.
    deskLamp: [
        { ...bulb(-2434, 420, -4759, 26, 45), to: [-2275, -452, -4882] },
    ],
    // The brass hood over the flag throws its light back at the cloth.
    picture: [
        panel([-550, 4930, -5700], [-550, 2100, -6350], [4100, 110], 30, 150),
    ],
    // Hidden lines of light: the picture rail, the bookcase, the ledge over
    // the bed, the pit's nosing, and the hall behind the glass over the door.
    glow: [
        panel([0, 6965, -6420], [0, 9200, -6470], [35600, 60], 30, 170),
        panel([0, 6965, 18420], [0, 9200, 18470], [35600, 60], 30, 170),
        panel([-17920, 6965, 6000], [-17970, 9200, 6000], [60, 24600], 21, 170),
        panel([17920, 6965, 6000], [17970, 9200, 6000], [60, 24600], 21, 170),
        panel([-7850, 1620, -5400], [-7850, -500, -5600], [3500, 40], 3.2, 160),
        panel([17500, 2370, 5520], [17700, 0, 5520], [40, 5600], 5, 160),
        panel([0, -3110, 5250], [0, -4500, 5400], [8000, 30], 2.6, 170),
        panel(
            [-4140, -3110, 10574],
            [-4000, -4500, 10574],
            [30, 10400],
            3.2,
            170,
        ),
        panel(
            [4140, -3110, 10574],
            [4000, -4500, 10574],
            [30, 10400],
            3.2,
            170,
        ),
        panel(
            [-12500, 655, -6300],
            [-12100, -375, -5350],
            [2400, 40],
            3.6,
            150,
        ),
        panel([17900, 5450, 12400], [0, 2000, 12400], [2800, 1900], 6),
        // The globe on the side table, by the window.
        bulb(-12380, -828, 12950, 24, 285),
    ],
    // The brass arms either side of the headboard.
    bedside: [bulb(16960, 560, 1820, 9, 70), bulb(16960, 560, 9220, 9, 70)],
    tv: [panel([0, 1400, 18240], [0, 1400, 0], [7840, 4410], 36, 170)],
    neon: [
        panel([0, 5000, 18250], [0, 5000, 18500], [5400, 500], 14),
        panel([0, 5000, 18240], [0, 5000, 0], [5400, 500], 11),
    ],
    sky: [panel([-18850, 2900, 6200], [0, 2900, 6200], [7600, 6100], 110)],
    // Through the west window; in winter the sun sets south of west (+Z).
    sunLow: [
        { kind: 'sun', at: [0, 0, 0], to: [11, 0.3, 0], size: 1.2, watts: 4 },
    ],
    sunMid: [
        { kind: 'sun', at: [0, 0, 0], to: [36, 0.22, 0], size: 0.9, watts: 4 },
    ],
};
