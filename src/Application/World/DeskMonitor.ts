import * as THREE from 'three';
import { METRE } from './Layout';
import { codeScreen } from './Prints';

const touch = () => matchMedia('(pointer: coarse)').matches;

/** The picture on it: its name, and its size in the room. */
export const LCD = 'Picture on the Kreo monitor';
export const PICTURE = [0.776 * METRE, 0.4368 * METRE] as const;

/** The game's screen, in its own pixels, and where the ground is. */
const [W, H, GROUND] = [320, 180, 150];
const [GRAVITY, LEAP] = [1050, 330];
/** Where Begu runs, and how much of him counts when he hits something. */
const DOG = { x: 40, w: 32 };

/** Begu runs, whatever comes his way: `jump` is all there is to it. */
export class BeguRun {
    /** Pixels run, pixels off the ground and how fast that grows. */
    distance = 0;
    up = 0;
    rise = 0;
    over = false;
    things: { x: number; w: number; h: number; ball: boolean }[] = [];

    constructor(private random = Math.random) {}

    get speed() {
        return Math.min(280, 130 + this.distance * 0.02);
    }
    get metres() {
        return Math.floor(this.distance / 20);
    }

    jump() {
        if (!this.up && !this.over) this.rise = LEAP;
    }

    step(seconds: number) {
        if (this.over) return;
        const far = this.speed * seconds;
        this.distance += far;
        this.up = Math.max(0, this.up + this.rise * seconds);
        this.rise = this.up ? this.rise - GRAVITY * seconds : 0;
        for (const thing of this.things) thing.x -= far;
        this.things = this.things.filter(({ x, w }) => x + w > 0);
        // Always room to land and leap again before the next one.
        const last = this.things[this.things.length - 1]?.x ?? 0;
        const room = this.speed * ((2 * LEAP) / GRAVITY) + 70;
        if (last + room < W && this.random() < seconds * 2.5) {
            const ball = this.random() < 0.4;
            this.things.push(
                ball
                    ? { x: W, w: 14, h: 14, ball }
                    : { x: W, w: 18, h: this.random() < 0.5 ? 14 : 21, ball },
            );
        }
        this.over = this.things.some(
            ({ x, w, h }) =>
                x < DOG.x + DOG.w && x + w > DOG.x + 4 && this.up < h - 3,
        );
    }
}

/** Begu, two canvas pixels to a letter; his legs, stride about. */
const BEGU = [
    '...............k..k...',
    '...............kkkkk..',
    'kk.............kkwbk..',
    'kwk...........kkkwwwwk',
    'kwk..........kkkwwwww.',
    '.kkk..kkkkkkkkkkwww...',
    '..kkkkkkkkkkkkkkww....',
    '...kkkkkkkkkkkkwww....',
    '...kkgggggggggwwww....',
    '...kkwwwwwwwwwwww.....',
];
const LEGS = [
    [
        '..kkkw......kwww......',
        '.kk..w.....kw..ww.....',
        'kk....w...kw.....w....',
    ],
    [
        '...kkw.......kww......',
        '....kkw.....kww.......',
        '.....kw.....kw........',
    ],
];
const FUR: Record<string, string> = {
    k: '#59606f',
    g: '#99a1b0',
    w: '#eef1f6',
    b: '#7cc4ff',
};
const BOOKS = ['#a8324a', '#d9a441', '#3d64b8'];

function paint(ctx: CanvasRenderingContext2D, run: BeguRun, best: number) {
    const { distance, things, over, metres } = run;
    const box = (color: string, x: number, y: number, w: number, h: number) => {
        ctx.fillStyle = color;
        ctx.fillRect(Math.round(x), Math.round(y), w, h);
    };
    box('#0b1022', 0, 0, W, H);
    // A crescent, row by row.
    for (let j = -8; j < 8; j++) {
        const half = Math.round(Math.sqrt(64 - (j + 0.5) ** 2));
        const bite = Math.round(Math.sqrt(Math.max(0, 49 - (j + 2) ** 2)));
        const from = bite ? Math.max(-half, bite - 4) : -half;
        box('#e9dfc4', 268 + from, 34 + j, half - from, 1);
    }
    // Two rows of houses, the far one slower; some are still up.
    for (const [pace, wide, tall, wall] of [
        [0.12, 34, 62, '#141b33'],
        [0.3, 46, 40, '#1b2440'],
    ] as const) {
        const from = Math.floor((distance * pace) / wide);
        for (let i = from; i * wide - distance * pace < W; i++) {
            const some = Math.abs(Math.sin(i * 12.9898 + wide) * 43758.5);
            const x = i * wide - distance * pace;
            const high = Math.round(tall * (0.45 + 0.55 * (some % 1)));
            box(wall, x, GROUND - high, wide - 3, high);
            for (let k = 0; k < 8; k++)
                if ((some * (k + 3)) % 1 < 0.3)
                    box(
                        '#e8a94e',
                        x + 5 + (k % 4) * 7,
                        GROUND - high + 6 + (k >> 2) * 9,
                        3,
                        4,
                    );
        }
    }
    box('#5a3a22', 0, GROUND, W, 2);
    box('#22160e', 0, GROUND + 2, W, H - GROUND);
    for (let x = -(distance % 40); x < W; x += 40)
        box('#3a2616', x, GROUND + 9, 22, 1);
    for (const { x, w, h, ball } of things)
        if (ball) {
            box('#e8e8ea', x + 2, GROUND - h, w - 4, h);
            box('#e8e8ea', x, GROUND - h + 2, w, h - 4);
            box('#2a2f3d', x + 5, GROUND - h + 5, 4, 4);
            for (const [i, j] of [
                [6, 0],
                [0, 6],
                [12, 6],
                [3, 11],
                [9, 11],
            ])
                box('#2a2f3d', x + i, GROUND - h + j, 2, 2);
        } else
            for (let k = 0; k * 7 < h; k++)
                box(BOOKS[k], x + (k % 2) * 2, GROUND - 7 * (k + 1), w - 2, 6);
    const stride = run.up ? 0 : Math.floor(distance / 14) % 2;
    [...BEGU, ...LEGS[stride]].forEach((row, j) =>
        [...row].forEach((c, i) => {
            if (FUR[c])
                box(
                    FUR[c],
                    DOG.x - 4 + i * 2,
                    GROUND - 26 - run.up + j * 2,
                    2,
                    2,
                );
        }),
    );
    ctx.fillStyle = '#cdd3e0';
    ctx.font = '700 11px Menlo, Consolas, monospace';
    ctx.fillText(`${metres} m`, 10, 18);
    if (best) ctx.fillText(`best ${best} m`, 10, 32);
    if (!over && distance < 260)
        ctx.fillText(
            touch() ? 'tap to jump' : 'click or space: jump',
            touch() ? 120 : 92,
            70,
        );
    if (over)
        ctx.fillText(
            `Bonk. ${touch() ? 'Tap' : 'Click'} to run again.`,
            78,
            70,
        );
}

/**
 * The monitor beside the Mac. It shows the code that lights this room, until
 * someone clicks it: then Begu runs.
 */
export default class DeskMonitor {
    run: BeguRun | null = null;
    best = 0;
    private code = codeScreen();
    private canvas = document.createElement('canvas');
    private game = new THREE.CanvasTexture(this.canvas);
    /** Seconds since he ran into something. */
    private rest = 0;

    constructor(private material: THREE.MeshBasicMaterial) {
        material.map = this.code;
        this.canvas.width = W;
        this.canvas.height = H;
        this.game.encoding = THREE.sRGBEncoding;
        this.game.magFilter = THREE.NearestFilter;
        this.game.generateMipmaps = false;
        this.game.minFilter = THREE.LinearFilter;
        document.addEventListener('keydown', (event) => {
            if (event.code !== 'Space' || !this.run) return;
            if ((event.target as Element)?.closest?.('input, textarea, button'))
                return;
            event.preventDefault();
            if (this.playing) this.run.jump();
            else if (!event.repeat) this.start();
        });
    }

    get playing() {
        return !!this.run && !this.run.over;
    }

    /**
     * Whoever plays has the keyboard. The page on the Mac may still hold it,
     * and would scroll at every jump.
     */
    private takeKeys() {
        const holder = document.activeElement as HTMLElement | null;
        if (holder?.tagName === 'IFRAME') holder.blur();
    }

    jump() {
        this.takeKeys();
        this.run?.jump();
    }

    start() {
        // Not by the jump that came a moment too late.
        if (this.playing || (this.run && this.rest < 0.5)) return;
        this.takeKeys();
        this.run = new BeguRun();
        this.rest = 0;
        this.material.map = this.game;
    }

    update(ms: number) {
        if (!this.run) return;
        const seconds = Math.min(ms, 50) / 1000;
        this.run.step(seconds);
        if (this.run.over) {
            this.best = Math.max(this.best, this.run.metres);
            this.rest += seconds;
            if (this.rest > 8) {
                this.run = null;
                this.material.map = this.code;
                return;
            }
        }
        const ctx = this.canvas.getContext('2d');
        if (ctx) paint(ctx, this.run, this.best);
        this.game.needsUpdate = true;
    }
}
