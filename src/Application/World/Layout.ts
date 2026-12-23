/**
 * Room staging. The desk, laptop, chair, desk props, Begu's corner and walk,
 * and the desk/monitor camera stops were all authored around a desk in the
 * middle of the room. They move together by DESK_Z so the desk sits under
 * the flag; setting this to 0 restores the original island layout.
 */
export const DESK_Z = -4650;

/** Room units per metre. */
export const METRE = 3300;

/**
 * The Dune ensemble (static/models/Dune/dune-sofa.glb, authored in inches,
 * Z-up): 16 modules, 2.79 × 2.81 m and 0.55 m to the backrest crests as
 * authored, shown at 90% (2.51 × 2.53 m). Sizes below are its bounding box
 * in room units.
 */
export const DUNE_SHRINK = 0.9;
export const DUNE_SCALE = 0.0254 * METRE * DUNE_SHRINK;
export const DUNE_SIZE = {
    x: 109.928 * DUNE_SCALE,
    z: 110.683 * DUNE_SCALE,
    y: 21.517 * DUNE_SCALE,
};

/**
 * Leather tatami: the flat Dune module Paulin paired with the ensemble. Here
 * it lines the pit's TV side at seat height, as the step down and as the
 * surface the round table stands on.
 */
export const TATAMI = { depth: 2310, height: Math.round(900 * DUNE_SHRINK) };

/** The media console under the TV: its depth and centre line. */
export const MEDIA_CONSOLE = { depth: 1750, z: 17100 };

/**
 * Conversation pit sized to the Dune: 40 units of clearance on every side
 * plus the tatami. Deep enough that the backrests crest ~3 cm above the
 * floor the way pit seating does. `z` is the back (desk-side) edge; the pit
 * runs `length` toward the TV, centred on it, and its TV-side nosing meets
 * the front of the media console (its doors and handles stand 120 proud of
 * the carcass), so the seating starts right under the screen.
 */
const CLEAR = 30.7;
const NOSING = 150;
const CONSOLE_FRONT = MEDIA_CONSOLE.z - MEDIA_CONSOLE.depth / 2 - 120;
const PIT_LENGTH = Math.ceil(DUNE_SIZE.z + 2 * CLEAR) + TATAMI.depth;
export const PIT = {
    x: 0,
    z: CONSOLE_FRONT - 20 - NOSING - PIT_LENGTH,
    width: Math.ceil(DUNE_SIZE.x + 2 * CLEAR),
    length: PIT_LENGTH,
    drop: Math.round(DUNE_SIZE.y) - 90,
};
/** Centre of the Dune's footprint, in front of the tatami. */
export const DUNE_AT = {
    x: PIT.x,
    z: PIT.z + (PIT.length - TATAMI.depth) / 2,
};
/** Ink wool, tinting the model's fabric. */
export const DUNE_COLOR = '#2c2c31';

/** The Graduation rug furnishes the window nook, beside the reading bench. */
export const RUG_AT = { x: -13300, z: 6200 };

/** Holes in the walls: the window at x -18000, the door at x 18000. */
export const WINDOW = { z: 6200, y: 2215, w: 9900, h: 6369 };
export const DOOR = { z: 12400, w: 3000, top: 5585 };
/** The picture rail's middle: wall paint below it, chalk above. */
export const RAIL = 5895;

/** Where a piece stands. `size` puts it on the drawn plan (Prints.ts). */
export interface Spot {
    x: number;
    z: number;
    /** About the vertical; 0 faces the TV wall. */
    turn?: number;
    /** Metres above the floor. */
    up?: number;
    /** Width and depth in metres before the turn; one number if round. */
    size?: number | readonly [number, number];
}
const quarter = Math.PI / 2;
const spots = <Name extends string>(all: Record<Name, Spot>) => all;
/**
 * The room, piece by piece, by the names they have in it. Environment.ts
 * furnishes from this, LightLayout.ts hangs the lamps by it and the framed
 * plan over the reading chair is drawn from it; tests/room-camera.test.mjs
 * holds the models to these sizes.
 */
export const SPOTS = spots({
    // Desk wall, from the window to the bed.
    Bookshelf: { x: -14800, z: -5900, size: [1.8, 0.33] },
    'Display cabinet': { x: -8700, z: -5560, size: [1.7, 0.53] },
    'Record ledge': { x: -8700, z: -6500, up: 1.27 },
    // Before the cabinet's end door, clear of the player.
    'Record crate': { x: -10900, z: -3860, turn: 0.12, size: [0.37, 0.39] },
    'Walnut record player': { x: -7400, z: -5480 },
    'Globe lamp': { x: -10900, z: -5560, turn: 0.65 },
    'Desk rug': { x: -550, z: -2440, size: [3.3, 2.4] },
    'Walnut studio desk': { x: -550, z: -4430, size: [1.91, 0.886] },
    'Embody chair': {
        x: 1300,
        z: -1450,
        turn: Math.PI + 0.5,
        size: 0.68,
    },
    // Smaller than it is made (1.8), so that it clears the bed's rug.
    'Reading rug': { x: 8000, z: -3760, size: 1.6 },
    'Lounge chair': { x: 8050, z: -4150, turn: -0.42, size: [1.01, 1.19] },
    // As far from the chair as its foot can be on the rug.
    'Reading table': { x: 6050, z: -4500, size: 0.44 },
    // Its lead is made for a wall this far behind (power.py).
    'Floor lamp': { x: 10800, z: -5450, size: 0.4 },
    'Framed print': { x: 8800, z: -6500, up: 1.76 },
    'Walnut wardrobe': { x: 15230, z: -5440, size: [1.62, 0.6] },
    'Travel suitcase': { x: 14500, z: -5440, turn: 0.06 },
    'Cane basket': { x: 16700, z: -5440, turn: 0.2 },
    // Begu's corner.
    'Begu bed': { x: -8050, z: -250, turn: 0.2, size: [0.95, 0.8] },
    'Begu bowl': { x: -10950, z: -300, turn: 0.1, size: [0.6, 0.35] },
    // The bedroom, along the wall at x 18000.
    'Standing full length mirror': { x: 18000, z: -2855, turn: -quarter },
    'Bed rug': { x: 12050, z: 4000, size: [2.2, 2.8] },
    'Bed and walnut headboard': {
        x: 14237,
        z: 3600,
        turn: -quarter,
        size: [2.16, 2.3],
    },
    'Bed bench': { x: 9350, z: 3600, turn: quarter, size: [1.3, 0.38] },
    'Bed ledge': { x: 18000, z: 3600, turn: -quarter, up: 1.668 },
    'Ledge books': { x: 17985, z: 1230, turn: -quarter, up: 1.668 },
    'Ledge plant': { x: 17690, z: 5730, turn: 1.77, up: 1.668 },
    'Slat screen': { x: 15700, z: 9650, size: [1.35, 0.05] },
    // The way in.
    'Entry door': { x: 18000, z: DOOR.z, turn: -quarter },
    'Doorway transom': { x: 18000, z: DOOR.z, turn: -quarter },
    'Door mat': {
        x: 16700,
        z: DOOR.z,
        turn: -quarter,
        size: [0.75, 0.45],
    },
    'Hook rail': { x: 18000, z: 16250, turn: -quarter, up: 1.66 },
    'Entry bench': { x: 17300, z: 16200, turn: -quarter, size: [1, 0.38] },
    'Rubber plant': { x: 14500, z: 17100, size: 0.4 },
    // Round the pit.
    'Jute rug': { x: 9400, z: 13500, size: 2 },
    'Burgundy match night bean bag': { x: 9100, z: 13700, size: 1 },
    'Drum table': { x: 11450, z: 14950, size: 0.4 },
    'Pit table': { x: 0, z: 14780, size: 0.62 },
    'Media console': {
        x: 0,
        z: MEDIA_CONSOLE.z,
        turn: Math.PI,
        size: [3.33, 0.53],
    },
    'Blue match night bean bag': { x: -9450, z: 12700, size: 1.07 },
    'Lounge side table': {
        x: -12100,
        z: 14450,
        turn: 0.12,
        size: [0.55, 0.45],
    },
    // Behind the plants, shining into the corner.
    'Corner light': { x: -16650, z: 17150, turn: (3 * quarter) / 2 },
    // Turned so their leaves stay out of the walls and the drape.
    'Tall palm': { x: -15650, z: 16130, turn: 5.67, size: 0.42 },
    'Poster: astroworld': { x: -12700, z: 18500, turn: Math.PI, up: 1.6 },
    'Poster: blonde': { x: 11700, z: 18500, turn: Math.PI, up: 1.5 },
    'Poster: currents': { x: 13700, z: 18500, turn: Math.PI, up: 1.5 },
    // Right of the flag, one over the other.
    'Poster: graduation': { x: 4830, z: -6500, up: 1.98 },
    'Poster: yeezus': { x: 4830, z: -6500, up: 1.5 },
    // The window nook.
    'Window corner plant': { x: -16790, z: 14660, turn: 5.5, size: 0.38 },
    'Window seat': { x: -17150, z: WINDOW.z, turn: quarter, size: [2.6, 0.48] },
    'Seat cushions': { x: -17150, z: WINDOW.z, turn: quarter },
    Pouf: { x: -9700, z: 7500, size: 0.52 },
});
