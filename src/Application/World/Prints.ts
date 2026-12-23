import * as THREE from 'three';
import {
    DOOR,
    DUNE_AT,
    METRE,
    PIT,
    RUG_AT,
    SPOTS,
    WINDOW,
    type Spot,
} from './Layout';

const picture = (
    width: number,
    height: number,
    draw: (ctx: CanvasRenderingContext2D) => void,
) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx) draw(ctx);
    const map = new THREE.CanvasTexture(canvas);
    map.encoding = THREE.sRGBEncoding;
    map.anisotropy = 4;
    // Never painted again: phones may halve it (World.ts shrinkTextures).
    map.userData.still = true;
    return map;
};

/** The print over the reading chair: this room, drawn to scale from above. */
export function floorPlanPrint() {
    return picture(728, 1000, (ctx) => {
        ctx.fillStyle = '#15171c';
        ctx.fillRect(0, 0, 728, 1000);
        // Ten metres and a bit across the sheet, the TV wall at the foot.
        const k = 560 / 36000;
        const X = (x: number) => 364 + x * k;
        const Y = (z: number) => 250 + (z + 6500) * k;
        ctx.strokeStyle = ctx.fillStyle = '#c4c0b6';
        ctx.lineJoin = 'miter';
        const box = (
            x: number,
            z: number,
            w: number,
            d: number,
            line = 1.6,
            turn = 0,
        ) => {
            ctx.lineWidth = line;
            ctx.save();
            ctx.translate(X(x), Y(z));
            // The room turns the other way, seen from above.
            ctx.rotate(-turn);
            ctx.strokeRect((-w / 2) * k, (-d / 2) * k, w * k, d * k);
            ctx.restore();
        };
        const ring = (x: number, z: number, r: number, line = 1.4) => {
            ctx.lineWidth = line;
            ctx.beginPath();
            ctx.arc(X(x), Y(z), r * k, 0, Math.PI * 2);
            ctx.stroke();
        };
        box(0, 6000, 36600, 25600, 7);
        // Openings: the window on the left, the door on the right.
        ctx.fillStyle = '#15171c';
        ctx.fillRect(
            X(-18900),
            Y(WINDOW.z - WINDOW.w / 2),
            1500 * k,
            WINDOW.w * k,
        );
        ctx.fillRect(X(17400), Y(DOOR.z - DOOR.w / 2), 1500 * k, DOOR.w * k);
        ctx.fillStyle = '#c4c0b6';
        box(-18300, WINDOW.z, 500, WINDOW.w, 1.2);
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        const [hinge, latch] = [DOOR.z + DOOR.w / 2, X(18000 - DOOR.w)];
        ctx.moveTo(X(18000), Y(hinge));
        ctx.lineTo(latch, Y(hinge));
        ctx.arc(X(18000), Y(hinge), DOOR.w * k, Math.PI, Math.PI * 1.5);
        ctx.stroke();
        // Everything that stands in it, where it stands; rugs in a finer line.
        for (const [name, spot] of Object.entries<Spot>(SPOTS)) {
            if (!spot.size) continue;
            const line = / rug$|mat$/.test(name) ? 0.7 : 1.5;
            if (typeof spot.size === 'number')
                ring(spot.x, spot.z, (spot.size / 2) * METRE, line);
            else {
                const [w, d] = spot.size;
                box(spot.x, spot.z, w * METRE, d * METRE, line, spot.turn);
            }
        }
        box(RUG_AT.x, RUG_AT.z, 4860, 7290, 0.7);
        for (const side of [-1, 1]) {
            box(17150, SPOTS['Bed ledge'].z + side * 4100, 1518, 1518);
            box(side * 6400, 17450, 900, 1000);
        }
        box(PIT.x, PIT.z + PIT.length / 2, PIT.width + 300, PIT.length + 300);
        for (let i = 0; i < 4; i++)
            for (let j = 0; j < 4; j++)
                box(
                    DUNE_AT.x + (i - 1.5) * 2068,
                    DUNE_AT.z + (j - 1.5) * 2083,
                    2068,
                    2083,
                    0.8,
                );
        ctx.font = '500 17px -apple-system, "Helvetica Neue", sans-serif';
        ctx.fillText('Bengaluru', 84, 760);
        ctx.fillStyle = '#8b8a86';
        ctx.font = '400 13px -apple-system, "Helvetica Neue", sans-serif';
        ctx.fillText('Ground plan, 1:50', 84, 782);
    });
}

/**
 * The hall's light through reeded glass (the fanlight over the door): bright
 * near the lamp, brown where the hall goes on, drawn into lines by the reeds.
 */
export function hallThroughReeds() {
    const map = picture(512, 128, (ctx) => {
        const fall = ctx.createLinearGradient(0, 0, 0, 128);
        fall.addColorStop(0, '#fff0d6');
        fall.addColorStop(1, '#8a6238');
        ctx.fillStyle = fall;
        ctx.fillRect(0, 0, 512, 128);
        const lamp = ctx.createRadialGradient(317, 38, 0, 317, 38, 120);
        lamp.addColorStop(0, 'rgba(255,250,236,0.95)');
        lamp.addColorStop(1, 'rgba(255,240,214,0)');
        ctx.fillStyle = lamp;
        ctx.fillRect(0, 0, 512, 128);
        for (let x = 0; x < 512; x++) {
            const reed = Math.abs(Math.sin((x / 512) * 40 * Math.PI));
            ctx.fillStyle = `rgba(20,12,4,${0.22 * (1 - reed)})`;
            ctx.fillRect(x, 0, 1, 128);
        }
    });
    // The models count pictures from the top.
    map.flipY = false;
    return map;
}

/** The records with a poster in the room, and what is on them. */
const POSTERS = {
    graduation: [
        'Graduation',
        'Kanye West',
        'Good Morning, Champion, Stronger, I Wonder, Good Life, Can’t Tell Me Nothing, Barry Bonds, Drunk and Hot Girls, Flashing Lights, Everything I Am, The Glory, Homecoming, Big Brother',
    ],
    yeezus: [
        'Yeezus',
        'Kanye West',
        'On Sight, Black Skinhead, I Am a God, New Slaves, Hold My Liquor, I’m In It, Blood on the Leaves, Guilt Trip, Send It Up, Bound 2',
    ],
    astroworld: [
        'ASTROWORLD',
        'Travis Scott',
        'STARGAZING, CAROUSEL, SICKO MODE, R.I.P. SCREW, STOP TRYING TO BE GOD, NO BYSTANDERS, SKELETONS, WAKE UP, 5% TINT, NC-17, ASTROTHUNDER, YOSEMITE, CAN’T SAY, WHO? WHAT!, BUTTERFLY EFFECT, HOUSTONFORNICATION, COFFEE BEAN',
    ],
    blonde: [
        'Blonde',
        'Frank Ocean',
        'Nikes, Ivy, Pink + White, Be Yourself, Solo, Skyline To, Self Control, Good Guy, Nights, Solo (Reprise), Pretty Sweet, Facebook Story, Close to You, White Ferrari, Seigfried, Godspeed, Futura Free',
    ],
    currents: [
        'Currents',
        'Tame Impala',
        'Let It Happen, Nangs, The Moment, Yes I’m Changing, Eventually, Gossip, The Less I Know the Better, Past Life, Disciples, ’Cause I’m a Man, Reality in Motion, Love/Paranoia, New Person, Same Old Mistakes',
    ],
} as const;
export type Poster = keyof typeof POSTERS;

/**
 * A record's poster: its cover, its name, its songs, on a dark sheet in the
 * cover's own colour. The covers come after the room (Resources.ts `want`), so
 * `paint` is asked until it says it is done.
 */
export function albumPoster(album: Poster, cover: THREE.Texture) {
    const [title, artist, songs] = POSTERS[album];
    const [W, H] = [448, 632];
    const map = picture(W, H, (ctx) => {
        ctx.fillStyle = '#141418';
        ctx.fillRect(0, 0, W, H);
    });
    // The models count pictures from the top.
    map.flipY = false;
    const paint = () => {
        const image = cover.image as HTMLImageElement | undefined;
        if (!image || !(image.width > 8)) return false;
        const ctx = (map.image as HTMLCanvasElement).getContext('2d');
        if (!ctx) return true;
        // One pixel of the cover is its average colour.
        ctx.drawImage(image, 0, 0, 1, 1);
        const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
        ctx.fillStyle = `rgb(${[r, g, b].map((v) => Math.round(14 + v * 0.2))})`;
        ctx.fillRect(0, 0, W, H);
        ctx.drawImage(image, 28, 28, W - 56, W - 56);
        ctx.fillStyle = '#ece8e0';
        ctx.font = '700 34px -apple-system, "Helvetica Neue", sans-serif';
        ctx.fillText(title, 28, 462);
        ctx.font = '500 17px -apple-system, "Helvetica Neue", sans-serif';
        ctx.fillStyle = '#b5b0a8';
        ctx.fillText(artist, 28, 488);
        ctx.fillRect(28, 502, W - 56, 1);
        ctx.font = '400 9.5px -apple-system, "Helvetica Neue", sans-serif';
        songs.split(/, (?=\S)/).forEach((song, i) => {
            const column = Math.floor(i / 6);
            ctx.fillText(song, 28 + column * 134, 522 + (i % 6) * 15, 126);
        });
        map.needsUpdate = true;
        return true;
    };
    return { map, paint };
}

/** What is open on the code monitor: how this very room is lit. */
export function codeScreen() {
    const code = `
/** The room as it is lit now. */
lightRoom(level, now, afresh) {
    const baked = this.baked;
    if (!baked) return;
    const { day, golden, flash } = now;

    // Every lamp has a traced tile of its own;
    // its colour and its switch come in here.
    for (const [tile, group, color, full]
        of TRACED_LAMPS)
        baked.set(
            tile,
            color,
            GAIN * full * level[group],
        );

    // The city's sky, behind the blind.
    const sky = mixColor(
        '#33406a',
        '#eff2f7',
        day,
    ).lerp(ember, golden * 0.6);
    baked.set('sky', sky, window);

    // Only what changed is drawn again.
    if (!baked.render(renderer)) return;
    if (afresh || changed) this.reflect();
}

$ npm test
# tests 173
# pass 173
# fail 0

$ git status
On branch main
nothing to commit, working tree clean

$ _`
        .trim()
        .split('\n');
    return picture(560, 960, (ctx) => {
        ctx.fillStyle = '#0c0e13';
        ctx.fillRect(0, 0, 560, 960);
        ctx.fillStyle = '#161922';
        ctx.fillRect(0, 0, 560, 34);
        ctx.font = '500 14px -apple-system, "Helvetica Neue", sans-serif';
        ctx.fillStyle = '#c9cedb';
        ctx.fillText('Environment.ts', 22, 22);
        ctx.font = '15px Menlo, Consolas, monospace';
        const wide = ctx.measureText('m').width;
        code.forEach((line, i) => {
            const y = 66 + i * 21;
            ctx.fillStyle = '#3c4354';
            ctx.fillText(String(i + 1).padStart(2), 14, y);
            let at = 0;
            const note = /^\s*(\/\/|\/\*)/.test(line);
            const shell = /^[$#]/.test(line);
            for (const word of line.split(/(\s+|'[^']*'|\b)/)) {
                ctx.fillStyle = note
                    ? '#66708a'
                    : shell
                      ? '#e9b45c'
                      : /^'/.test(word)
                        ? '#e9b45c'
                        : /^(const|for|of|if|return|this)$/.test(word)
                          ? '#8fb1ff'
                          : /^[\d.]+$/.test(word)
                            ? '#d99a6c'
                            : '#cdd3e0';
                ctx.fillText(word, 50 + at * wide, y);
                at += word.length;
            }
        });
    });
}

/** The desk mat: the contour lines of hills that are nowhere. */
export function contours() {
    const [W, H] = [896, 343];
    const map = picture(W, H, (ctx) => {
        const sheet = ctx.createImageData(W, H);
        // How high the hills are, every fourth pixel; straight between.
        const STEP = 4;
        const across = Math.ceil(W / STEP) + 2;
        const grid = Float32Array.from(
            { length: across * (Math.ceil(H / STEP) + 2) },
            (_, k) => {
                const x = ((k % across) * STEP) / 120;
                const y = (Math.floor(k / across) * STEP) / 120;
                return (
                    3.2 *
                    (Math.sin(x * 1.7 + 0.6 * Math.sin(y * 2.3)) +
                        Math.sin(y * 2.1 + 1.3 + 0.8 * Math.sin(x * 1.1)) +
                        0.6 * Math.sin((x + y) * 2.9 + 2) +
                        0.35 * Math.sin(x * 5.3 - y * 3.7))
                );
            },
        );
        for (let j = 0; j < H; j++)
            for (let i = 0; i < W; i++) {
                const at = Math.floor(j / STEP) * across + Math.floor(i / STEP);
                const [u, v] = [(i % STEP) / STEP, (j % STEP) / STEP];
                const right = grid[at + 1] - grid[at];
                const down = grid[at + across] - grid[at];
                const twist = grid[at + across + 1] - grid[at] - right - down;
                const here = grid[at] + right * u + down * v + twist * u * v;
                // As wide everywhere, however steep it is there.
                const steep =
                    Math.hypot(right + twist * v, down + twist * u) / STEP +
                    1e-4;
                const off = Math.abs(here - Math.round(here)) / steep;
                const line = Math.max(0, 1 - off / 1.25);
                const k = (j * W + i) * 4;
                for (let c = 0; c < 3; c++)
                    sheet.data[k + c] = 17 + line * (128 - 10 * c);
                sheet.data[k + 3] = 255;
            }
        ctx.putImageData(sheet, 0, 0);
    });
    map.flipY = false;
    return map;
}

/** A small brass plate with a caption cut into it. */
export function engraved(caption: string) {
    return new THREE.MeshStandardMaterial({
        map: picture(1024, 150, (ctx) => {
            ctx.fillStyle = '#b08a4e';
            ctx.fillRect(0, 0, 1024, 150);
            ctx.fillStyle = '#2a2013';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.font = '500 46px -apple-system, "Helvetica Neue", sans-serif';
            ctx.fillText(caption, 512, 78, 960);
        }),
        roughness: 0.36,
        metalness: 0.85,
    });
}
