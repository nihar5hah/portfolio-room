import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import Application from '../Application';
import { ALBUMS } from '../Audio/AlbumAudio';
import MatchBoard from './MatchBoard';
import bus from '../UI/EventBus';
import {
    DUNE_AT,
    DUNE_COLOR,
    DUNE_SCALE,
    DUNE_POSES,
    MEDIA_CONSOLE,
    PIT,
    RUG_AT,
    TATAMI,
} from './Layout';
import { bakeDune, shadeCreases, splitDune } from './DuneSofa';
import { furnishLounge, rest } from './Lounge';
import { bangaloreHour, paintSky, skyState, SkyState } from './DayNight';
import Weather from './Weather';
import BakedLight, { type BakedTile } from './BakedLight';
import Furniture, { type Surface } from './Furniture';
import RoomReflection from './RoomReflection';
import Mirror from './Mirror';
import { LAMPS } from './LightLayout';
import type { QualitySettings } from '../Utils/Quality';
import { confidoNeon, wallClock } from './Fixtures';
import { engraved, floorPlanPrint } from './Prints';
/** Brightness groups for the room's own lights (see `lighting`). */
type Practical =
    | 'picture'
    | 'strip'
    | 'ceiling'
    | 'tv'
    | 'floorLamp'
    | 'deskLamp'
    | 'bedside'
    | 'neon';
/** The lamps a visitor can switch by clicking them. */
export type LampSwitch = 'floorLamp' | 'deskLamp' | 'bedside';
/** The traced watts, to the brightness the camera is set for. */
const GAIN = 2.6;
/** Lamps in the traced light: tile, switch, colour and share of full power. */
const TRACED_LAMPS = (
    [
        ['ceiling', 'ceiling', '#ffe0be', 1],
        ['floorLamp', 'floorLamp', '#ffd3a0', 1],
        ['deskLamp', 'deskLamp', '#ffdfb8', 1],
        ['picture', 'picture', '#ffe6c8', 0.42],
        ['glow', 'strip', '#ffcb96', 1],
        ['bedside', 'bedside', '#ffd2a0', 1],
        ['tv', 'tv', '#a9c4f0', 1],
        ['neon', 'neon', '#ffcc78', 1],
    ] as [BakedTile, Practical, string, number][]
).map(
    ([tile, group, color, full]) =>
        [
            tile,
            group,
            new THREE.Color(color).convertSRGBToLinear(),
            full,
        ] as const,
);
/** Where the curtains hang, open and drawn, and how far they spread. */
const CURTAIN = { open: 4130, drawn: 2330, spread: 1.45 };
const SUN_LOW = new THREE.Color('#ff9a52').convertSRGBToLinear();
const mixColor = (a: string, b: string, t: number) =>
    new THREE.Color(a).lerp(new THREE.Color(b), THREE.MathUtils.clamp(t, 0, 1));

export default class Environment {
    /** The room's traced light; null where the lights run live. */
    baked: BakedLight | null | undefined;
    /** What shiny things reflect; only with traced light. */
    reflection: RoomReflection | undefined;
    furniture: Furniture;
    /** Repaints the window view for a sky state. */
    paintSky: (sky: SkyState) => void = () => undefined;
    sky: SkyState;
    skyMinute = -1;
    moon: THREE.SpotLight;
    lamp: THREE.PointLight;
    hemisphere: THREE.HemisphereLight;
    key: THREE.DirectionalLight;
    /** The room's own lights and glowing surfaces, at their full level. */
    practicals: { light: THREE.Light; full: number; group: Practical }[];
    glows: {
        material: THREE.MeshBasicMaterial | THREE.MeshStandardMaterial;
        base: THREE.Color;
        full: number;
        group: Practical;
    }[];
    curtains: { mesh: THREE.Object3D; side: number; open: number }[];
    fanBlades: THREE.Object3D | undefined;
    /** Good Night: 0 awake, 1 asleep, eased in `update`. */
    sleep = 0;
    sleepTarget = 0;
    mirror: THREE.MeshBasicMaterial | undefined;
    mirrorGlass: THREE.Mesh | undefined;
    reflector: Mirror | undefined;
    /** Walls and ceiling: lifted a little by daylight. */
    walls: THREE.MeshStandardMaterial | undefined;
    wallNight: THREE.Color | undefined;
    wallDay: THREE.Color | undefined;
    reflections = new WeakMap<THREE.Material, number>();
    reflectionLevel = -1;
    /** The room's reflection is behind the light, until that settles. */
    reflectionDue = false;
    /** Something in `lighting` is still on its way. */
    fading = false;
    lightingKey = '';
    flagLights: { light: THREE.Light; full: number }[] = [];
    flagLightScale = 1;
    flagLightTarget = 1;
    matchBoard: MatchBoard;
    clockMap: THREE.CanvasTexture;
    clockMinute = -1;
    record: THREE.Group;
    recordLabel: THREE.Mesh<THREE.CircleGeometry, THREE.MeshStandardMaterial>;
    sleeveCover: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>;
    recordMaterial: THREE.MeshStandardMaterial;
    recordAlbum: string;
    recordArtwork: Record<
        string,
        { sleeve: THREE.Texture; label: THREE.Texture; color: string }
    >;
    dust: THREE.Points;
    dustTime = 0;
    /**
     * Lamp switches. `manual` is null while a lamp follows the room (on
     * after dark, off at Good Night); a click sets it on or off. `level`
     * eases toward it so the bulb warms up and fades rather than blinking.
     */
    switches: Record<LampSwitch, { manual: boolean | null; level: number }> = {
        floorLamp: { manual: null, level: 0 },
        deskLamp: { manual: null, level: 0 },
        bedside: { manual: null, level: 0 },
    };
    clock: ReturnType<typeof wallClock> | undefined;
    overrideFrom: number | undefined;
    /** Bangalore's weather, for the window (Weather.ts). */
    weather: Weather | undefined;
    /** Rain on the window: falling streaks and beads on the glass. */
    rainLayers:
        | {
              streaks: THREE.MeshBasicMaterial;
              beads: THREE.MeshBasicMaterial;
              beadCanvas: HTMLCanvasElement;
              runs: { x: number; y: number; speed: number; r: number }[];
              drawn: number;
          }
        | undefined;
    skyMaterial: THREE.MeshBasicMaterial | undefined;
    skyWeather = { overcast: 0, rain: 0 };
    constructor() {
        const app = new Application();
        // The original baked room (environment.glb) is gone: every part of
        // it was hidden under the new desk, chair and floor, yet its 4096²
        // bake was still downloaded and decoded.
        app.scene.background = new THREE.Color('#101218');
        app.scene.fog = null;
        this.weather = new Weather();
        const renderer = app.renderer?.instance;
        this.baked =
            renderer &&
            BakedLight.create(
                renderer,
                app.resources.items.texture.lightRoom,
                app.resources.items.texture.lightThings,
                app.quality.tier === 'low',
            );
        app.scene.add(this.buildRoom());
        // Hemisphere fill is free per-fragment; it replaces the room-wide
        // "Ceiling fill" point light that cost a full light loop everywhere.
        // Colour and strength follow Bangalore's sky (see `lighting`).
        this.hemisphere = new THREE.HemisphereLight('#c1cad8', '#6a584d', 0.72);
        app.scene.add(this.hemisphere);
        const light = (this.key = new THREE.DirectionalLight('#bad5ff', 1.05));
        light.name = 'Cool doorway key';
        light.position.set(16800, 6200, 12400);
        light.target.position.set(-4000, -1800, 1500);
        light.castShadow = true;
        light.shadow.mapSize.set(2048, 2048);
        // Cover the full room: the old desk-sized frustum sliced the TV-area shadows.
        Object.assign(light.shadow.camera, {
            left: -26000,
            right: 26000,
            top: 22000,
            bottom: -22000,
            near: 100,
            far: 60000,
        });
        light.shadow.normalBias = 8;
        light.shadow.bias = -0.0002;
        light.shadow.radius = 7;
        app.scene.add(light, light.target);
    }
    // Furniture surrounds the desk while preserving the husky’s route.
    buildRoom() {
        const app = new Application();
        const FLOOR = -3015;
        const BACK = -6500;
        const room = new THREE.Group();
        room.name = 'Nihar’s Barça den';
        this.practicals = [];
        this.glows = [];
        this.curtains = [];
        const practical = <T extends THREE.Light>(
            light: T,
            group: Practical,
        ) => {
            this.practicals.push({ light, full: light.intensity, group });
            return light;
        };
        /** Room units per metre. */
        const M = 3300;
        // Surfaces that share the floor's or a wall's light (BakedLight.ts).
        const shell = (
            object: THREE.Object3D,
            surface: 'floor' | 'walls' | 'trim',
            varnish = false,
        ) =>
            object.traverse((part) => {
                part.userData.page = undefined;
                part.userData.shell = surface;
                part.userData.varnish = varnish;
            });
        // Scanned plants and the ceiling fan (Poly Haven, CC0).
        const roomProps = app.resources.items.gltfModel.roomProps?.scene;
        const scanned = (names: string[], scale: number) => {
            const plant = new THREE.Group();
            for (const name of names) {
                const part = roomProps?.getObjectByName(name);
                if (!part) continue;
                const copy = part.clone(true);
                copy.position.multiplyScalar(scale);
                copy.scale.multiplyScalar(scale);
                copy.traverse((o) => (o.castShadow = o.receiveShadow = true));
                plant.add(copy);
            }
            return plant;
        };
        const glowing = <
            T extends THREE.MeshBasicMaterial | THREE.MeshStandardMaterial,
        >(
            material: T,
            group: Practical,
        ) => {
            const standard = material instanceof THREE.MeshStandardMaterial;
            this.glows.push({
                material,
                base: (standard ? material.emissive : material.color).clone(),
                full: standard ? material.emissiveIntensity : 1,
                group,
            });
            return material;
        };
        const material = (color: string, roughness = 0.8) =>
            new THREE.MeshStandardMaterial({ color, roughness });
        const black = material('#14171e', 0.55);
        const textures = app.resources.items.texture;
        const models = app.resources.items.gltfModel;
        const furniture = (this.furniture = new Furniture(textures, [
            models.furniture?.scene,
            models.scans?.scene,
        ]));
        /**
         * Stand a piece of furniture `up` metres above the floor, turned to
         * face `turn` (0: the TV, half a turn: the desk wall).
         */
        const place = (
            model: string,
            x: number,
            up: number,
            z: number,
            turn = 0,
            name = model,
            into: THREE.Object3D = room,
        ) => {
            const piece = furniture.piece(model, name);
            piece.position.set(x, (into === room ? FLOOR : 0) + up * M, z);
            piece.rotation.y = turn;
            into.add(piece);
            return piece;
        };
        /** Give a piece's bulb (or glass) a switch. */
        const lit = (
            piece: THREE.Object3D,
            group: Practical,
            strength: number,
            surface: Surface = 'bulb',
        ) => {
            const glow = furniture.own(piece, surface);
            glow.emissiveIntensity = strength;
            return glowing(glow, group);
        };
        const quarter = Math.PI / 2;
        const box = (
            w: number,
            h: number,
            d: number,
            mat: THREE.Material,
            x: number,
            y: number,
            z: number,
            radius = 0,
        ) => {
            const mesh = new THREE.Mesh(
                radius
                    ? new RoundedBoxGeometry(w, h, d, 3, radius)
                    : new THREE.BoxGeometry(w, h, d),
                mat,
            );
            mesh.position.set(x, y, z);
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            room.add(mesh);
            return mesh;
        };
        const glow = (color: string) =>
            new THREE.MeshBasicMaterial({ color, toneMapped: false });

        // Conversation pit sized to the Dune (Layout.ts PIT): the boards stop
        // at a walnut nosing around the opening; veneered walls, a carpeted
        // base and a leather tatami step on the TV side sit below.
        // Floor spans x ±18000, z -11000..22000.
        const PIT_FLOOR = FLOOR - PIT.drop;
        const NOSING = 150;
        const pitX0 = PIT.x - PIT.width / 2;
        const pitX1 = PIT.x + PIT.width / 2;
        const pitZ0 = PIT.z;
        const pitZ1 = PIT.z + PIT.length;
        const [holeX0, holeX1] = [pitX0 - NOSING, pitX1 + NOSING];
        const [holeZ0, holeZ1] = [pitZ0 - NOSING, pitZ1 + NOSING];
        // A failed download leaves a 1×1 stand-in (Resources sourceFailed).
        const loaded = app.resources.items.texture.floorboards;
        const boards =
            loaded && !(loaded as THREE.DataTexture).isDataTexture
                ? loaded
                : null;
        const floor = new THREE.MeshStandardMaterial({
            map: boards,
            // The boards' own colour comes from the texture.
            color: boards ? '#ffffff' : '#513b2c',
            roughness: 1,
        });
        if (boards) {
            boards.wrapS = boards.wrapT = THREE.RepeatWrapping;
            boards.anisotropy = 8;
            // Pores and joints catch the light; feet have polished the middle
            // of each board.
            for (const [slot, kind] of [
                ['normalMap', 'normal'],
                ['roughnessMap', 'rough'],
            ] as const) {
                const scan = textures[`boards-${kind}`];
                if (!scan || (scan as THREE.DataTexture).isDataTexture)
                    continue;
                scan.encoding = THREE.LinearEncoding;
                scan.wrapS = scan.wrapT = THREE.RepeatWrapping;
                scan.anisotropy = 8;
                floor[slot] = scan;
            }
            floor.normalScale.set(0.9, 0.9);
        }
        const slab = (x0: number, x1: number, z0: number, z1: number) => {
            const piece = box(
                x1 - x0,
                100,
                z1 - z0,
                floor,
                (x0 + x1) / 2,
                FLOOR - 50,
                (z0 + z1) / 2,
            );
            piece.name = 'Wood floor';
            // One run of boards across all four pieces: 1.7 m to a repeat.
            const { position, uv } = piece.geometry.attributes;
            for (let i = 0; i < uv.count; i++)
                uv.setXY(
                    i,
                    (position.getX(i) + piece.position.x) / (1.7 * M),
                    (position.getZ(i) + piece.position.z) / (1.7 * M),
                );
            shell(piece, 'floor', true);
        };
        slab(-18000, holeX0, -11000, 22000);
        slab(holeX1, 18000, -11000, 22000);
        slab(holeX0, holeX1, -11000, holeZ0);
        slab(holeX0, holeX1, holeZ1, 22000);
        const surround = place(
            'Pit surround',
            PIT.x,
            -PIT.drop / M,
            PIT.z + PIT.length / 2,
        );
        surround.updateMatrixWorld(true);
        const tatamiZ0 = pitZ1 - TATAMI.depth;
        const tatamiTop = PIT_FLOOR + TATAMI.height;
        // Four leather pads along the TV side, one per Dune column: the step
        // down, and a surface for the table.
        const tatami = new THREE.Group();
        tatami.name = 'Dune tatami';
        for (let i = 0; i < 4; i++) {
            const pad = furniture.piece('Tatami pad');
            pad.position.set(
                pitX0 + (PIT.width / 4) * (i + 0.5),
                PIT_FLOOR,
                tatamiZ0 + TATAMI.depth / 2,
            );
            // Turned about, so no two show the same creases.
            pad.rotation.y = i % 2 ? Math.PI : 0;
            tatami.add(pad);
        }
        room.add(tatami);

        // The camera is constrained inside these four walls and ceiling:
        // deep blue-grey eggshell, with the roller's faint stipple.
        const paint = (this.walls = new THREE.MeshStandardMaterial({
            color: '#4b4f5a',
            roughness: 0.82,
        }));
        const stipple = textures['plaster-normal'];
        if (stipple && !(stipple as THREE.DataTexture).isDataTexture) {
            stipple.encoding = THREE.LinearEncoding;
            stipple.wrapS = stipple.wrapT = THREE.RepeatWrapping;
            stipple.anisotropy = 4;
            paint.normalMap = stipple;
            paint.normalScale.set(0.5, 0.5);
        }
        const plaster = (
            name: string,
            geometry: THREE.BufferGeometry,
            surface: THREE.Material = paint,
        ) => {
            // Two metres of wall to a repeat of the stipple.
            const { position, uv } = geometry.attributes;
            for (let i = 0; i < uv.count; i++)
                uv.setXY(
                    i,
                    position.getX(i) / (2 * M),
                    position.getY(i) / (2 * M),
                );
            const wall = new THREE.Mesh(geometry, surface);
            wall.name = name;
            wall.receiveShadow = true;
            room.add(wall);
            shell(wall, 'walls');
            return wall;
        };
        const high = FLOOR + 8000;
        plaster(
            'Back wall',
            new THREE.PlaneGeometry(36000, 16000),
        ).position.set(0, high, BACK);
        const front = plaster(
            'Front wall',
            new THREE.PlaneGeometry(36000, 16000),
        );
        front.position.set(0, high, 18500);
        front.rotation.y = Math.PI;
        // The window and the doorway are real openings.
        const WINDOW = { x: 6200, y: 2900, w: 6900, h: 5400 };
        for (const side of [-1, 1]) {
            const outline = new THREE.Shape();
            outline.moveTo(-16500, -8000);
            outline.lineTo(16500, -8000);
            outline.lineTo(16500, 8000);
            outline.lineTo(-16500, 8000);
            if (side < 0) {
                const [cx, cy] = [5500 - WINDOW.x, WINDOW.y - high];
                const hole = new THREE.Path();
                hole.moveTo(cx - WINDOW.w / 2, cy - WINDOW.h / 2);
                hole.lineTo(cx - WINDOW.w / 2, cy + WINDOW.h / 2);
                hole.lineTo(cx + WINDOW.w / 2, cy + WINDOW.h / 2);
                hole.lineTo(cx + WINDOW.w / 2, cy - WINDOW.h / 2);
                outline.holes.push(hole);
            }
            const wall = plaster(
                side < 0 ? 'Window wall' : 'Bed wall',
                new THREE.ShapeGeometry(outline),
            );
            wall.position.set(side * 18000, high, 5500);
            wall.rotation.y = -side * quarter;
        }
        const CEILING = FLOOR + 13900;
        const matt = new THREE.MeshStandardMaterial({
            color: '#77756f',
            roughness: 0.95,
        });
        const ceiling = plaster(
            'Ceiling',
            new THREE.PlaneGeometry(36000, 25000),
            matt,
        );
        // Just above the highest authored camera point (loading shot, y 10000):
        // lower would cut through the original camera sweep.
        ceiling.position.set(0, CEILING, 6000);
        ceiling.rotation.x = quarter;
        for (const name of ['Skirting', 'Picture rail', 'Cornice', 'Slat wall'])
            shell(place(name, 0, 0, 0), 'trim');

        // --- The desk, under the flag ---------------------------------
        const DESK = 0.7765;
        shell(place('Desk rug', -700, 0, -3120), 'floor');
        place('Walnut studio desk', -550, 0, -4430);
        place('Desk plant', 1940, DESK, -5330, 0.6);
        place('Desk mug', 1480, DESK, -4080, -0.5);
        place('Notebook', -2330, DESK, -4900, -0.22);
        place('Pencil', -2280, DESK + 0.021, -4930, 0.5);
        // Herman Miller's Embody Chair with Arms (their published 3D model),
        // pushed back about a third of a metre and swivelled toward the left,
        // the way it is left when someone stands up and walks off that side.
        const chair = place('Embody chair', 1300, 0.0125, -1450, Math.PI + 0.5);
        for (const [part, roughness] of [
            ['Graphite frame', 0.46],
            ['Rhythm fabric', 0.85],
            ['Back pixel mat', 0.78],
        ] as const)
            chair.traverse((object) => {
                const { material } = object as THREE.Mesh;
                const skin = material as THREE.MeshStandardMaterial | undefined;
                if (skin?.name === part) skin.roughness = roughness;
            });
        // The twill's own weave is too fine to see from the room; its folds
        // and the club's crest are what reads.

        const flagCanvas = document.createElement('canvas');
        flagCanvas.width = 1024;
        flagCanvas.height = 640;
        const ctx = flagCanvas.getContext('2d')!;
        for (let i = 0; i < 5; i++) {
            ctx.fillStyle = i % 2 ? '#8d1235' : '#12346c';
            ctx.fillRect(i * 205, 0, 205, 640);
        }
        ctx.drawImage(
            app.resources.items.texture.barcaCrest.image,
            326,
            112,
            372,
            380,
        );
        const flagMap = new THREE.CanvasTexture(flagCanvas);
        flagMap.encoding = THREE.sRGBEncoding;
        flagMap.flipY = false;
        flagMap.anisotropy = 8;
        // Clear of the slats behind, on a brass pole.
        const FLAG = { up: 2.279, z: BACK + 180 };
        const flag = place('FC Barcelona flag', -550, FLAG.up, FLAG.z);
        const twill = furniture.own(flag, 'flag');
        twill.map = flagMap;
        place('Flag pole', -550, FLAG.up, FLAG.z);
        place('Picture light', -550, 2.42, BACK + 100);
        lit(
            place('Desk flag accent light', -550, 2.42, BACK + 100),
            'picture',
            3.2,
        );
        // An architect's lamp on the desk's back corner, over the notebook.
        // Click it (or any lamp) to switch it.
        const desked = new THREE.Group();
        desked.name = 'Desk lamp';
        desked.position.set(-3250, FLOOR + DESK * M, -5480);
        desked.rotation.y = -0.55;
        desked.add(furniture.piece('Desk lamp', ''));
        const deskBulb = furniture.piece('Desk lamp bulb', '');
        lit(deskBulb, 'deskLamp', 6);
        desked.add(deskBulb);
        room.add(desked);
        const [task] = LAMPS.deskLamp;
        const deskLight = new THREE.SpotLight(
            '#ffcf95',
            2.4,
            6500,
            0.72,
            0.75,
            2,
        );
        deskLight.name = 'Desk lamp light';
        deskLight.castShadow = false;
        deskLight.position.set(...task.at);
        deskLight.target.position.set(...task.to!);
        room.add(practical(deskLight, 'deskLamp'), deskLight.target);
        const wallWash = new THREE.PointLight('#ffbb77', 0.65, 9500, 2);
        wallWash.position.set(-3500, 4300, -4800);
        room.add(practical(wallWash, 'picture'));

        const memorabilia = new THREE.SpotLight(
            '#ffebcb',
            1.8,
            15000,
            0.85,
            0.6,
            1.5,
        );
        memorabilia.position.set(1000, 5800, -1500);
        memorabilia.target.position.set(500, 1600, BACK);
        room.add(practical(memorabilia, 'picture'), memorabilia.target);
        // A wall clock on Bangalore time, just right of the flag.
        const clock = (this.clock = wallClock(620));
        clock.group.name = 'Bangalore wall clock';
        clock.group.position.set(5350, 2500, BACK + 6);
        room.add(clock.group);
        // The flag sits right behind the laptop: its lights ease down while the
        // visitor is on the Mac so the crest stops competing with the screen.
        const flagLights = [memorabilia, wallWash].map((light) => ({
            light,
            full: light.intensity,
        }));
        this.flagLightScale = 1;
        this.flagLightTarget = 1;
        this.flagLights = flagLights;
        bus.on('enterMonitor', () => (this.flagLightTarget = 0.25));
        bus.on('leftMonitor', () => (this.flagLightTarget = 1));
        // Good night: every lamp, strip and screen fades out and the curtains
        // close (see `lighting`). Lights only ever change intensity, never
        // visibility: toggling a light recompiles every shader in the room,
        // which was the second-long freeze.
        this.sleep = this.sleepTarget = 0;
        bus.on('goodNight', (asleep: boolean) => {
            this.sleepTarget = asleep ? 1 : 0;
            // Good Night puts every lamp out and morning hands them back to
            // the room; a click in between still switches one on to read by.
            for (const lamp of Object.values(this.switches ?? {}))
                lamp.manual = null;
        });

        // --- The bookcase and the records ------------------------------
        const bookcase = place('Bookshelf', -7850, 0, -5840);
        place('Shelf books', 0, 0, 0, 0, 'Shelf books', bookcase);
        place('Bottle vase', -250, 1.436, -60, 0.4, 'Bottle vase', bookcase);
        lit(bookcase, 'strip', 2.6);
        place('Display cabinet', -13250, 0, -5560);
        place('Record ledge', -13500, 1.123, BACK);
        place('Record crate', -16950, 0, -5450, 0.12);
        const turntable = new THREE.Group();
        turntable.name = 'Walnut record player';
        turntable.position.set(-11950, FLOOR + 0.8 * M, -5480);
        turntable.add(furniture.piece('Record player deck', ''));
        // The record itself: 30 cm of vinyl with its bands of grooves.
        this.record = new THREE.Group();
        this.record.name = 'Spinning vinyl';
        this.record.position.set(-0.062 * M, 0.091 * M, 0);
        this.recordMaterial = material('#08090b', 0.24);
        const grooves = document.createElement('canvas');
        grooves.width = grooves.height = 512;
        const gc = grooves.getContext('2d')!;
        gc.fillStyle = '#808080';
        gc.fillRect(0, 0, 512, 512);
        for (let r = 92; r < 250; r += 1.6) {
            // Quieter between the songs.
            const band = Math.sin(r * 0.17) > 0.86;
            gc.strokeStyle = band
                ? '#8a8a8a'
                : r % 3.2 < 1.6
                  ? '#5a5a5a'
                  : '#b0b0b0';
            gc.beginPath();
            gc.arc(256, 256, r, 0, Math.PI * 2);
            gc.stroke();
        }
        this.recordMaterial.bumpMap = new THREE.CanvasTexture(grooves);
        this.recordMaterial.bumpScale = 3;
        const vinyl = new THREE.Mesh(
            new THREE.CylinderGeometry(0.15 * M, 0.15 * M, 7, 72),
            this.recordMaterial,
        );
        vinyl.position.y = 3.5;
        this.record.add(vinyl);

        this.recordArtwork = Object.fromEntries(
            Object.keys(ALBUMS).map((id) => [
                id,
                {
                    sleeve: textures[`poster_${id}`],
                    label: textures[`${id}Vinyl`],
                    color: id === 'jackboys' ? '#008fcf' : '#08090b',
                },
            ]),
        );
        const albumMap = this.recordArtwork.mbdtf.sleeve;
        app.resources.want?.('poster_mbdtf');
        app.resources.want?.('mbdtfVinyl');
        const recordLabel = (this.recordLabel = new THREE.Mesh(
            new THREE.CircleGeometry(0.05 * M, 48),
            new THREE.MeshStandardMaterial({
                map: this.recordArtwork.mbdtf.label,
                roughness: 0.8,
            }),
        ));
        recordLabel.name = 'Current vinyl label';
        recordLabel.rotation.x = -Math.PI / 2;
        recordLabel.position.y = 8;
        this.record.add(recordLabel);
        turntable.add(this.record);
        room.add(turntable);
        // The sleeve of whatever is playing, flat beside the player.
        const sleeve = new THREE.Group();
        sleeve.name = 'Current album sleeve';
        sleeve.position.set(-14750, FLOOR + 0.8 * M + 10, -5420);
        sleeve.rotation.set(-quarter, 0, 0.09);
        const LP = 0.315 * M;
        sleeve.add(box(LP, LP, 20, black, 0, 0, 0, 4));
        const cover = (this.sleeveCover = new THREE.Mesh(
            new THREE.PlaneGeometry(LP, LP),
            new THREE.MeshStandardMaterial({ map: albumMap, roughness: 0.7 }),
        ));
        cover.position.z = 11;
        sleeve.add(cover);
        room.add(sleeve);

        // --- A place to read, between the desk and the wardrobe ---------
        shell(place('Reading rug', 7700, 0, -3950), 'floor');
        /** What stands on the rug stands on its pile. */
        const RUG = 0.0145;
        place('Lounge chair', 7750, RUG, -4250, -0.42);
        place('Reading table', 5900, RUG, -4750);
        place('Yellow mug', 6120, 0.5075 + RUG, -4930, 2.2);
        const floorLamp = new THREE.Group();
        floorLamp.name = 'Floor lamp';
        const LAMP = { x: 9750, z: -5350 };
        floorLamp.position.set(LAMP.x, FLOOR + RUG * M, LAMP.z);
        floorLamp.add(furniture.piece('Floor lamp', ''));
        const shade = furniture.piece(
            'Warm linen lampshade',
            'Warm linen lampshade',
        );
        const linen = furniture.own(shade, 'linen_white');
        linen.emissive = new THREE.Color('#ffd2a0').convertSRGBToLinear();
        linen.emissiveIntensity = 0.85;
        // The weave shows against the light inside.
        linen.emissiveMap = linen.map;
        glowing(linen, 'floorLamp');
        floorLamp.add(shade);
        const bulb = furniture.piece('Lamp bulb', 'Lamp diffuser');
        lit(bulb, 'floorLamp', 9);
        floorLamp.add(bulb);
        room.add(floorLamp);
        const lamp = (this.lamp = new THREE.PointLight(
            '#ffb877',
            3.2,
            14500,
            2,
        ));
        lamp.name = 'Warm floor lamp';
        // Where the bulb is, a little off the pole.
        lamp.position.set(100, 1.43 * M, 40);
        // No shadow: a point-light shadow is a 6-face cubemap, i.e. six extra
        // full-scene passes per shadow update.
        lamp.castShadow = false;
        floorLamp.add(practical(lamp, 'floorLamp'));

        const mote = document.createElement('canvas');
        mote.width = mote.height = 32;
        const mc = mote.getContext('2d')!;
        const fade = mc.createRadialGradient(16, 16, 0, 16, 16, 16);
        fade.addColorStop(0, '#fff2d5');
        fade.addColorStop(1, 'rgba(255,242,213,0)');
        mc.fillStyle = fade;
        mc.fillRect(0, 0, 32, 32);
        this.dust = new THREE.Points(
            new THREE.BufferGeometry().setAttribute(
                'position',
                new THREE.Float32BufferAttribute(new Float32Array(96 * 3), 3),
            ),
            new THREE.PointsMaterial({
                map: new THREE.CanvasTexture(mote),
                color: '#ffd3a1',
                size: 28,
                transparent: true,
                opacity: 0.32,
                depthWrite: false,
            }),
        );
        this.dust.name = 'Dust in the lamp light';
        this.dust.frustumCulled = false;
        // Motes are atmosphere: never let them catch a click meant for
        // something behind them.
        this.dust.raycast = () => undefined;
        room.add(this.dust);
        // The room's own plan, drawn to scale and framed.
        const print = place('Framed print', 7600, 1.76, BACK);
        const drawing = new THREE.Mesh(
            new THREE.PlaneGeometry(0.535 * M, 0.735 * M),
            new THREE.MeshStandardMaterial({
                map: floorPlanPrint(),
                roughness: 0.95,
            }),
        );
        drawing.name = 'Plan of the room';
        drawing.position.z = 0.0065 * M;
        print.add(drawing);

        // --- Wardrobe, suitcase, mirror ---------------------------------
        place('Walnut wardrobe', 15230, 0, -5440);
        // Packed, by the door.
        place('Travel suitcase', 17280, 0, 17750, Math.PI + 0.25);

        const mirror = new THREE.Group();
        mirror.name = 'Standing full length mirror';
        mirror.position.set(18000, FLOOR, -1550);
        mirror.rotation.y = -quarter;
        mirror.add(furniture.piece('Mirror frame', ''));
        // The room itself, drawn from behind the glass (Mirror.ts, set up in
        // `applyQuality`). Without traced light that costs too much: the
        // glass reflects the generic studio, dimmed with the room.
        this.mirror = new THREE.MeshBasicMaterial({
            color: 0x9aa3ab,
            reflectivity: 1,
        });
        const glass = new THREE.Mesh(
            new THREE.PlaneGeometry(0.552 * M, 1.772 * M),
            this.mirror,
        );
        glass.position.set(0, 0.922 * M, 74);
        mirror.add(glass);
        room.add(mirror);
        this.mirrorGlass = glass;

        // --- The bed ----------------------------------------------------
        const bed = new THREE.Group();
        bed.name = 'Bed and walnut headboard';
        bed.position.set(14237, FLOOR, 5520);
        bed.rotation.y = -quarter;
        const bedding = [
            'Bed frame',
            'Mattress',
            'Duvet',
            'Pillows',
            'Bed throw',
        ].map((name) => place(name, 0, 0, 0, 0, name, bed));
        const TABLE = { x: 4100, z: -2913, up: 0.48 };
        for (const side of [-1, 1]) {
            place(
                'Bedside table',
                side * TABLE.x,
                0,
                TABLE.z,
                0,
                side < 0 ? 'Bedside table' : 'Second bedside table',
                bed,
            );
            const arm = place(
                'Bedside lamp',
                side * TABLE.x - side * 400,
                1.12,
                -3738,
                side * -0.12,
                'Bedside lamp',
                bed,
            );
            lit(arm, 'bedside', 7);
        }
        place(
            'Catchall tray',
            3900,
            TABLE.up,
            -2700,
            0.2,
            'Catchall tray',
            bed,
        );
        const tee = new THREE.Group();
        tee.name = 'Folded tee and tablet';
        tee.position.set(1350, 2200, 1100);
        tee.rotation.y = 0.12;
        tee.add(furniture.piece('Folded tee', ''));
        const tablet = furniture.piece('Tablet', '');
        tablet.position.set(40, 0.05 * M, 10);
        tablet.rotation.y = -0.16;
        tee.add(tablet);
        bed.add(tee);
        const clockCase = box(600, 290, 250, black, -4250, 0, 0, 30);
        clockCase.position.set(-4250, TABLE.up * M + 145, -2750);
        clockCase.name = 'Bedside clock';
        bed.add(clockCase);

        const clockCanvas = document.createElement('canvas');
        clockCanvas.width = 512;
        clockCanvas.height = 220;
        this.clockMap = new THREE.CanvasTexture(clockCanvas);
        this.clockMap.encoding = THREE.sRGBEncoding;
        const clockFace = new THREE.Mesh(
            new THREE.PlaneGeometry(530, 216),
            new THREE.MeshBasicMaterial({
                map: this.clockMap,
                toneMapped: false,
            }),
        );
        clockFace.position.set(-4250, TABLE.up * M + 145, -2624);
        bed.add(clockFace);
        bed.add(clockFace);
        room.add(bed);
        room.updateMatrixWorld(true);
        rest(tee, bedding.slice(1), FLOOR, 50);
        const bedLedge = place('Bed ledge', 18000, 1.668, 5520, -quarter);
        lit(bedLedge, 'strip', 2.6);
        place('Ledge books', 18000, 1.668, 3150, -quarter);
        const ledgePlant = scanned(
            ['potted_plant_02_pot', 'potted_plant_02_leaves'],
            0.34 * M,
        );
        ledgePlant.name = 'Ledge plant';
        ledgePlant.position.set(17680, FLOOR + 1.668 * M, 7650);
        ledgePlant.rotation.y = -1.9;
        room.add(ledgePlant);
        const eveningGlow = new THREE.PointLight('#ffb876', 1.1, 9000, 2);
        eveningGlow.position.set(16700, 900, 5400);
        room.add(practical(eveningGlow, 'bedside'));

        // --- The door, and somewhere to hang a bag ------------------------
        place('Entry door', 18000, 0, 12400, -quarter);
        const transom = place('Doorway transom', 18000, 2.565, 12400, -quarter);
        // Someone always leaves the hall light on.
        lit(transom, 'strip', 0.5, 'hall_glass');
        place('Hook rail', 18000, 1.66, 16250, -quarter);
        place(
            'Backpack',
            17760,
            1.655,
            16250,
            -quarter,
            'Backpack on its hook',
        );

        // --- The window seat ---------------------------------------------
        // A window onto Bangalore. The view follows the real time there
        // (DayNight.ts): the sun and moon at their actual height, a skyline
        // that lights up through the evening. It stands well outside the
        // glass, so it slides past the frame as you move.
        const window = new THREE.Group();
        window.name = 'Bangalore window';
        window.position.set(-18000, WINDOW.y, WINDOW.x);
        window.rotation.y = quarter;
        window.add(furniture.piece('Bangalore window', ''));
        const sky = document.createElement('canvas');
        sky.width = 1024;
        sky.height = 512;
        const skyContext = sky.getContext('2d')!;
        const skyMap = new THREE.CanvasTexture(sky);
        this.paintSky = (state: SkyState) => {
            paintSky(skyContext, sky.width, sky.height, state, this.skyWeather);
            skyMap.needsUpdate = true;
        };
        skyMap.encoding = THREE.sRGBEncoding;
        this.skyMaterial = new THREE.MeshBasicMaterial({ map: skyMap });
        const view = new THREE.Mesh(
            new THREE.PlaneGeometry(26 * M, 13 * M),
            this.skyMaterial,
        );
        view.name = 'Bangalore';
        // The horizon (46% up the picture) level with someone standing.
        view.position.set(0, 1800, -8 * M);
        view.raycast = () => undefined;
        window.add(view);
        // Rain on the window when it is raining in Bangalore (Weather.ts):
        // a sheet of falling streaks beyond the glass and beads on it, a few
        // running down. Both are invisible (opacity 0) in dry weather.
        const streakCanvas = document.createElement('canvas');
        streakCanvas.width = streakCanvas.height = 512;
        const sc = streakCanvas.getContext('2d');
        if (sc) {
            for (let i = 0; i < 320; i++) {
                const x = Math.random() * 512,
                    y = Math.random() * 512,
                    length = 18 + Math.random() * 42;
                sc.strokeStyle = `rgba(215,225,238,${0.18 + Math.random() * 0.4})`;
                sc.lineWidth = 0.8 + Math.random() * 1.1;
                sc.beginPath();
                sc.moveTo(x, y);
                sc.lineTo(x - length * 0.12, y + length);
                sc.stroke();
                // Wrap streaks that run off the bottom onto the top.
                if (y + length > 512) {
                    sc.beginPath();
                    sc.moveTo(x, y - 512);
                    sc.lineTo(x - length * 0.12, y - 512 + length);
                    sc.stroke();
                }
            }
        }
        const streakMap = new THREE.CanvasTexture(streakCanvas);
        streakMap.wrapS = streakMap.wrapT = THREE.RepeatWrapping;
        streakMap.repeat.set(3, 2.2);
        const streaks = new THREE.MeshBasicMaterial({
            map: streakMap,
            transparent: true,
            opacity: 0,
            depthWrite: false,
        });
        const rainSheet = new THREE.Mesh(
            new THREE.PlaneGeometry(9000, 7000),
            streaks,
        );
        rainSheet.name = 'Rain outside the window';
        rainSheet.position.z = -900;
        rainSheet.raycast = () => undefined;
        window.add(rainSheet);
        const beadCanvas = document.createElement('canvas');
        beadCanvas.width = 512;
        beadCanvas.height = 400;
        const beadMap = new THREE.CanvasTexture(beadCanvas);
        const beads = new THREE.MeshBasicMaterial({
            map: beadMap,
            transparent: true,
            opacity: 0,
            depthWrite: false,
        });
        const glassBeads = new THREE.Mesh(
            new THREE.PlaneGeometry(6900, 5400),
            beads,
        );
        glassBeads.name = 'Raindrops on the glass';
        glassBeads.position.z = -445;
        glassBeads.raycast = () => undefined;
        window.add(glassBeads);
        this.rainLayers = {
            streaks,
            beads,
            beadCanvas,
            runs: Array.from({ length: 14 }, () => ({
                x: Math.random() * 512,
                y: Math.random() * 400,
                speed: 25 + Math.random() * 60,
                r: 1.6 + Math.random() * 1.6,
            })),
            drawn: -1,
        };
        // The panes: a ghost of the room at night, next to nothing by day.
        const pane = new THREE.Mesh(
            new THREE.PlaneGeometry(6500, 5000),
            furniture.material('glass'),
        );
        pane.name = 'Window glass';
        pane.position.z = -440;
        pane.raycast = () => undefined;
        window.add(pane);
        room.add(window);
        place('Curtain rod', -18000, 2.785, WINDOW.x, quarter);
        // Floor-length linen on brass rings.
        for (const side of [-1, 1]) {
            const curtain = place(
                side < 0 ? 'Curtain left' : 'Curtain right',
                -18000 + 0.155 * M,
                0.012,
                WINDOW.x,
                quarter,
                'Curtain',
            );
            const hung = new THREE.Group();
            hung.position.copy(curtain.position);
            hung.rotation.copy(curtain.rotation);
            curtain.position.set(side * CURTAIN.open, 0, 0);
            curtain.rotation.set(0, 0, 0);
            hung.add(curtain);
            room.add(hung);
            this.curtains.push({ mesh: curtain, side, open: CURTAIN.open });
        }
        place('Window seat', -17150, 0, WINDOW.x, quarter);
        place('Seat cushions', -17150, 0, WINDOW.x, quarter);
        // Moonlight through the window: a cool, narrow spill across the bench and
        // floor so the left wall reads as an opening, not a painted rectangle.
        const moon = new THREE.SpotLight(
            '#9fb8e6',
            1.4,
            26000,
            Math.PI / 5,
            0.6,
            1.4,
        );
        // Sunlight by day, moonlight by night (see `lighting`).
        moon.name = 'Window moonlight';
        moon.position.set(-20500, 9800, 6200);
        moon.target.position.set(-9500, FLOOR, 7200);
        room.add(moon, moon.target);
        this.moon = moon;

        // --- The TV wall -------------------------------------------------
        const media = new THREE.Group();
        media.name = 'Match night media wall';
        media.position.set(0, 1400, 18500);
        media.rotation.y = Math.PI;
        media.add(furniture.piece('Wall mounted TV frame'));
        this.matchBoard = new MatchBoard();
        const screen = new THREE.Mesh(
            new THREE.PlaneGeometry(2.392 * M, 1.342 * M),
            glowing(
                new THREE.MeshBasicMaterial({
                    map: this.matchBoard.map,
                    toneMapped: false,
                }),
                'tv',
            ),
        );
        screen.position.set(0, 0.0045 * M, 0.0625 * M);
        media.add(screen);
        room.add(media);
        // Confido Health's new logo above the TV, lit like a neon sign: it shares
        // the TV's switch, so it goes dark for Good night.
        const neon = confidoNeon();
        glowing(neon.material, 'neon');
        neon.position.set(0, 5000, 18440);
        neon.rotation.y = Math.PI;
        room.add(neon);
        // A lit TV spills cool light onto the console and the floor before it.
        const tvGlow = new THREE.PointLight('#8fb7ff', 0.9, 9000, 2);
        tvGlow.name = 'TV glow';
        tvGlow.position.set(0, 1400, 16200);
        room.add(practical(tvGlow, 'tv'));
        const sideboard = place(
            'Media console',
            0,
            0,
            MEDIA_CONSOLE.z,
            Math.PI,
        );
        sideboard.add(furniture.piece('Tambour doors', '', false));
        for (const side of [-1, 1]) {
            place(
                'Tower speaker',
                side * 6400,
                0,
                17450,
                Math.PI + side * 0.2,
                `Tower speaker (${side < 0 ? 'left' : 'right'})`,
            );
            // Felt takes the echo off the bare wall beside the shirts.
            for (const x of [11250, 13850])
                place('Felt panel', side * x, 1.4, 18500, Math.PI);
        }

        // Matching shadow boxes flank the TV on a shared centerline.
        for (const [x, texture, name, caption, outline] of [
            [
                7600,
                app.resources.items.texture.messiJersey,
                'Barcelona',
                'BARCELONA  ·  MESSI 10',
                [
                    [0.40527, 0.1543],
                    [0.42773, 0.15332],
                    [0.45996, 0.16406],
                    [0.5, 0.16602],
                    [0.53516, 0.16504],
                    [0.56641, 0.15918],
                    [0.58887, 0.14941],
                    [0.60547, 0.1543],
                    [0.65527, 0.1709],
                    [0.70801, 0.19043],
                    [0.74121, 0.20996],
                    [0.75488, 0.22949],
                    [0.76367, 0.24902],
                    [0.77051, 0.26855],
                    [0.77637, 0.28809],
                    [0.78223, 0.30762],
                    [0.78809, 0.32715],
                    [0.79395, 0.34668],
                    [0.80078, 0.36621],
                    [0.80762, 0.38574],
                    [0.81543, 0.40527],
                    [0.82129, 0.4248],
                    [0.82812, 0.44434],
                    [0.83301, 0.46387],
                    [0.83984, 0.4834],
                    [0.84766, 0.50293],
                    [0.8291, 0.5127],
                    [0.79883, 0.52246],
                    [0.78418, 0.53223],
                    [0.78613, 0.54199],
                    [0.78613, 0.55664],
                    [0.78711, 0.57617],
                    [0.78613, 0.63477],
                    [0.78418, 0.69336],
                    [0.78027, 0.75195],
                    [0.77734, 0.81055],
                    [0.77539, 0.86914],
                    [0.77734, 0.92773],
                    [0.78027, 0.94727],
                    [0.77148, 0.95605],
                    [0.75195, 0.95996],
                    [0.73242, 0.95996],
                    [0.71289, 0.96191],
                    [0.69336, 0.96387],
                    [0.67383, 0.96582],
                    [0.6543, 0.96777],
                    [0.63477, 0.96973],
                    [0.61523, 0.96777],
                    [0.5957, 0.96582],
                    [0.57617, 0.96387],
                    [0.55664, 0.96191],
                    [0.53711, 0.96094],
                    [0.51758, 0.96094],
                    [0.49805, 0.96387],
                    [0.47852, 0.96875],
                    [0.45898, 0.97168],
                    [0.43945, 0.97168],
                    [0.41992, 0.96582],
                    [0.40039, 0.95996],
                    [0.38086, 0.95898],
                    [0.36133, 0.95898],
                    [0.3418, 0.95801],
                    [0.32227, 0.95801],
                    [0.30273, 0.95801],
                    [0.2832, 0.95996],
                    [0.26367, 0.95898],
                    [0.24414, 0.95703],
                    [0.22656, 0.94727],
                    [0.22754, 0.92773],
                    [0.22559, 0.86914],
                    [0.22754, 0.81055],
                    [0.22656, 0.75195],
                    [0.22168, 0.69336],
                    [0.21777, 0.63477],
                    [0.2168, 0.57617],
                    [0.22168, 0.55664],
                    [0.22754, 0.54199],
                    [0.2207, 0.53223],
                    [0.20117, 0.52246],
                    [0.18164, 0.5127],
                    [0.1582, 0.50293],
                    [0.15723, 0.4834],
                    [0.16406, 0.46387],
                    [0.16992, 0.44434],
                    [0.17871, 0.4248],
                    [0.1875, 0.40527],
                    [0.19336, 0.38574],
                    [0.2002, 0.36621],
                    [0.20801, 0.34668],
                    [0.21484, 0.32715],
                    [0.2207, 0.30762],
                    [0.22754, 0.28809],
                    [0.23438, 0.26855],
                    [0.24219, 0.24902],
                    [0.25195, 0.22949],
                    [0.26855, 0.20996],
                    [0.29688, 0.19043],
                    [0.35645, 0.1709],
                ],
            ],
            [
                -7600,
                app.resources.items.texture.argentinaJersey,
                'Argentina',
                'ARGENTINA  ·  MESSI 10',
                [
                    [0.411, 0.044],
                    [0.464, 0.047],
                    [0.532, 0.047],
                    [0.575, 0.046],
                    [0.614, 0.053],
                    [0.696, 0.083],
                    [0.798, 0.123],
                    [0.985, 0.257],
                    [0.957, 0.326],
                    [0.915, 0.427],
                    [0.868, 0.41],
                    [0.82, 0.388],
                    [0.814, 0.544],
                    [0.807, 0.71],
                    [0.804, 0.79],
                    [0.794, 0.884],
                    [0.807, 0.928],
                    [0.793, 0.94],
                    [0.71, 0.95],
                    [0.621, 0.955],
                    [0.487, 0.955],
                    [0.355, 0.952],
                    [0.268, 0.948],
                    [0.187, 0.933],
                    [0.178, 0.918],
                    [0.189, 0.788],
                    [0.185, 0.679],
                    [0.183, 0.53],
                    [0.182, 0.388],
                    [0.133, 0.407],
                    [0.081, 0.416],
                    [0.047, 0.333],
                    [0.015, 0.25],
                    [0.196, 0.104],
                    [0.243, 0.082],
                    [0.325, 0.059],
                    [0.392, 0.044],
                ],
            ],
        ] as const) {
            const frame = new THREE.Group();
            frame.name = `${name} jersey frame`;
            // Their tops line up with the TV's.
            frame.position.set(x, 1770, 18500);
            frame.rotation.y = Math.PI;
            frame.add(furniture.piece('Jersey frame', ''));
            // Trace the garment silhouette in photo UVs; original image pixels stay intact.
            const ys = outline.map((point) => point[1]);
            const centerY = (Math.min(...ys) + Math.max(...ys)) / 2;
            const xs = outline.map((point) => point[0]);
            const scale = Math.min(
                2380 / (Math.max(...ys) - Math.min(...ys)),
                2180 / (Math.max(...xs) - Math.min(...xs)),
            );
            const silhouette = new THREE.ShapeGeometry(
                new THREE.Shape(
                    outline.map(
                        ([u, v]) =>
                            new THREE.Vector2(
                                (u - 0.5) * scale,
                                (centerY - v) * scale,
                            ),
                    ),
                ),
            );
            const vertices = silhouette.attributes.position;
            const uv = silhouette.attributes.uv;
            for (let i = 0; i < vertices.count; i++)
                uv.setXY(
                    i,
                    vertices.getX(i) / scale + 0.5,
                    1 - centerY + vertices.getY(i) / scale,
                );
            // The cloth lies in soft waves over its board.
            const relief = silhouette.attributes.position;
            const shirt = new THREE.Mesh(
                silhouette,
                new THREE.MeshStandardMaterial({
                    map: texture,
                    roughness: 0.9,
                }),
            );
            for (let i = 0; i < relief.count; i++)
                relief.setZ(
                    i,
                    14 * Math.cos((relief.getX(i) / 1100) * quarter),
                );
            shirt.name = `${name} Messi 10 jersey`;
            shirt.position.set(0, 230, 62);
            frame.add(shirt);
            const plate = new THREE.Mesh(
                new THREE.PlaneGeometry(820, 120),
                engraved(caption),
            );
            plate.name = `${name} caption`;
            plate.position.set(0, -0.454 * M, 0.0215 * M);
            frame.add(plate);
            room.add(frame);
        }

        // The collection is left around the room rather than framed on the
        // walls: singles propped where someone put them down, for anyone who
        // looks twice. Each stands on the surface named beside it.
        const SLEEVE = 0.18 * M;
        const stood = (up: number) => FLOOR + up * M + SLEEVE / 2 - 4;
        for (const [texture, x, y, z, turn, lean] of [
            ['poster_yeezus', -6560, stood(0.512), -5870, 0.12, -0.14], // bookcase, beside the big books
            ['poster_honestly', -9250, stood(1.436), -6080, 0.1, -0.14], // bookcase, on top
            ['poster_rodeo', -14500, stood(1.123), -6390, 0, -0.12], // the record ledge
            ['poster_mbdtf', -12300, stood(1.123), -6390, 0, -0.12], // the record ledge
            ['poster_tlop', -4700, stood(0.4925), 17700, Math.PI, -0.13], // media console, left end
            [
                'poster_currents',
                4900,
                stood(0.4925),
                17700,
                Math.PI - 0.15,
                -0.13,
            ], // media console, right end
            [
                'poster_melodicblue',
                -17560,
                stood(0.445),
                3650,
                quarter - 0.3,
                -0.16,
            ], // the window seat
            ['poster_blonde', 17830, stood(1.668), 5650, -quarter, -0.12], // the ledge over the bed
            ['poster_808s', 17720, stood(0.48), 9950, -quarter - 0.2, -0.14], // the far bedside table
            [
                'poster_jackboys',
                5760,
                FLOOR + 0.522 * M + 10,
                -4640,
                0.5,
                -quarter,
            ], // flat on the reading table
            [
                'poster_astroworld',
                pitX0 + 420,
                tatamiTop + SLEEVE / 2,
                tatamiZ0 + TATAMI.depth / 2,
                quarter,
                -0.18,
            ], // leather tatami, against the pit's window-side wall
        ] as const) {
            const sleeve = box(SLEEVE, SLEEVE, 14, black, x, y, z, 3);
            sleeve.name = `Album sleeve: ${texture}`;
            app.resources.want?.(texture);
            sleeve.rotation.order = 'YXZ';
            sleeve.rotation.set(lean, turn, 0);
            const cover = new THREE.Mesh(
                new THREE.PlaneGeometry(SLEEVE - 4, SLEEVE - 4),
                new THREE.MeshStandardMaterial({
                    map: app.resources.items.texture[texture],
                    roughness: 0.7,
                }),
            );
            cover.position.z = 7.6;
            sleeve.add(cover);
        }

        // --- Graduation, on the floor by the window ------------------------
        const rugMap = app.resources.items.texture.graduationRug;
        rugMap.anisotropy = 8;
        // Nihar's real rug is a thin printed pile mat: the whole poster, a dark
        // bound edge and softened corners, no fringe. Square corners on a flat
        // plane over a cream box read as paper lying on the floor.
        const rugW = 4860;
        const rugD = 7290;
        const corner = 90;
        const outline = new THREE.Shape();
        outline.moveTo(-rugW / 2 + corner, -rugD / 2);
        outline.lineTo(rugW / 2 - corner, -rugD / 2);
        outline.quadraticCurveTo(
            rugW / 2,
            -rugD / 2,
            rugW / 2,
            -rugD / 2 + corner,
        );
        outline.lineTo(rugW / 2, rugD / 2 - corner);
        outline.quadraticCurveTo(
            rugW / 2,
            rugD / 2,
            rugW / 2 - corner,
            rugD / 2,
        );
        outline.lineTo(-rugW / 2 + corner, rugD / 2);
        outline.quadraticCurveTo(
            -rugW / 2,
            rugD / 2,
            -rugW / 2,
            rugD / 2 - corner,
        );
        outline.lineTo(-rugW / 2, -rugD / 2 + corner);
        outline.quadraticCurveTo(
            -rugW / 2,
            -rugD / 2,
            -rugW / 2 + corner,
            -rugD / 2,
        );
        const rugGeometry = new THREE.ExtrudeGeometry(outline, {
            depth: 8,
            bevelEnabled: true,
            bevelThickness: 20,
            bevelSize: 42,
            bevelSegments: 3,
            curveSegments: 6,
        });
        // The top face samples the complete print once; the rolled bevel and
        // sides (material group 1) are the stitched binding.
        const rugUv = rugGeometry.getAttribute('uv');
        const rugPosition = rugGeometry.getAttribute('position');
        for (let i = 0; i < rugUv.count; i++)
            rugUv.setXY(
                i,
                rugPosition.getX(i) / rugW + 0.5,
                rugPosition.getY(i) / rugD + 0.5,
            );
        // Soft tufts at a ~5 mm pitch (18 units) catch grazing light like pile.
        const tuftData = new Uint8Array(64 * 64 * 4);
        for (let y = 0; y < 64; y++)
            for (let x = 0; x < 64; x++) {
                let seed =
                    Math.imul((x >> 3) + 1, 73856093) ^
                    Math.imul((y >> 3) + 1, 19349663);
                seed = Math.imul(seed ^ (seed >>> 13), 1274126177);
                const lift = 0.65 + ((seed >>> 24) / 255) * 0.35;
                const dx = (x & 7) - 3.5 + (((seed >>> 8) & 3) - 1.5) * 0.4;
                const dy = (y & 7) - 3.5 + (((seed >>> 12) & 3) - 1.5) * 0.4;
                const height =
                    255 * lift * Math.max(0, 1 - (dx * dx + dy * dy) / 14);
                tuftData.set([height, height, height, 255], (y * 64 + x) * 4);
            }
        const tufts = new THREE.DataTexture(tuftData, 64, 64, THREE.RGBAFormat);
        tufts.wrapS = tufts.wrapT = THREE.RepeatWrapping;
        tufts.repeat.set(rugW / 144, rugD / 144);
        tufts.magFilter = THREE.LinearFilter;
        tufts.minFilter = THREE.LinearMipmapLinearFilter;
        tufts.generateMipmaps = true;
        tufts.needsUpdate = true;
        const graduation = new THREE.Mesh(rugGeometry, [
            new THREE.MeshPhysicalMaterial({
                map: rugMap,
                roughness: 1,
                bumpMap: tufts,
                bumpScale: 16,
                sheen: 0.7,
                sheenRoughness: 0.85,
                sheenColor: new THREE.Color('#8f8579'),
            }),
            // Matte serged binding; room reflections would turn it grey at grazing angles.
            new THREE.MeshStandardMaterial({
                color: '#181614',
                roughness: 1,
                envMapIntensity: 0.25,
            }),
        ]);
        graduation.name = 'Graduation album rug';
        graduation.rotation.x = -Math.PI / 2;
        // Underside sits 2 units over the boards; the mat is ~13 mm thick.
        // In the window nook beside the reading bench; the pit takes the centre.
        graduation.position.set(RUG_AT.x, FLOOR + 22, RUG_AT.z);
        graduation.receiveShadow = true;
        room.add(graduation);
        shell(graduation, 'floor');

        // The Dune (qasimroy, CC BY 4.0; static/licenses/models.txt), sunk into
        // the conversation pit. Its continuous backrest runs along the desk and
        // window sides and a double-backed spine splits the seating, so the
        // front row faces the TV across the tatami. Authored Z-up in inches.
        const S = 3300;
        const lounge = new THREE.Group();
        lounge.name = 'Dune sofa';
        lounge.position.set(DUNE_AT.x, PIT_FLOOR, DUNE_AT.z);
        const duneModel = app.resources.items.gltfModel.duneModel;
        if (duneModel) {
            const sofa = duneModel.scene;
            // The GLB is Meshopt-quantized (normalized ints). This three.js
            // reads those raw in raycasts and precise bounds, so expand them
            // to floats once; the node transforms still scale them correctly.
            sofa.traverse((part: THREE.Object3D) => {
                if (!(part instanceof THREE.Mesh)) return;
                const geometry = part.geometry as THREE.BufferGeometry;
                for (const name of Object.keys(geometry.attributes)) {
                    const source = geometry.getAttribute(name);
                    if (!source.normalized) continue;
                    const array = (source as THREE.BufferAttribute).array;
                    const data =
                        'data' in source
                            ? (source as THREE.InterleavedBufferAttribute).data
                                  .array
                            : array;
                    const max =
                        data instanceof Int8Array
                            ? 127
                            : data instanceof Uint8Array
                              ? 255
                              : data instanceof Int16Array
                                ? 32767
                                : 65535;
                    const size = source.itemSize;
                    const out = new Float32Array(source.count * size);
                    const read = ['getX', 'getY', 'getZ', 'getW'] as const;
                    for (let i = 0; i < source.count; i++)
                        for (let c = 0; c < size; c++)
                            out[i * size + c] = Math.max(
                                source[read[c]](i) / max,
                                -1,
                            );
                    geometry.setAttribute(
                        name,
                        new THREE.BufferAttribute(out, size),
                    );
                }
                geometry.computeBoundingBox();
                geometry.computeBoundingSphere();
            });
            sofa.rotation.x = -Math.PI / 2;
            sofa.scale.setScalar(DUNE_SCALE);
            sofa.updateMatrixWorld(true);
            // Centre the footprint on DUNE_AT and stand the hem on the pit floor.
            const extent = new THREE.Box3().setFromObject(sofa);
            const centre = extent.getCenter(new THREE.Vector3());
            sofa.position.set(-centre.x, -extent.min.y, -centre.z);
            // Backrests to the desk (-Z) and window (-X); open toward TV and
            // bed. The turn is baked in so modules below are room-aligned.
            const turned = new THREE.Group();
            turned.rotation.y = Math.PI;
            turned.add(sofa);
            const baked = bakeDune(turned);
            // Upholstery: folds and seams sink into shadow (~7 cm reach).
            shadeCreases(baked, 0.07 * S, 0.55);
            // The same scanned wool as the rug's, a shade lighter. The model's
            // UVs span the ensemble (2.5 m) once.
            const wool = furniture.material('wool_navy');
            const { uv } = baked.attributes;
            for (let i = 0; i < uv.count; i++)
                uv.setXY(i, uv.getX(i) * 9.3, uv.getY(i) * 9.3);
            const duneFabric = wool.clone();
            duneFabric.userData = {};
            duneFabric.color.set(DUNE_COLOR);
            duneFabric.vertexColors = true;
            lounge.add(splitDune(baked, duneFabric, DUNE_POSES));
        }
        room.add(lounge);
        // Poly Haven's Modern Coffee Table 01 (CC0, concrete and oak) on the
        // tatami in front of the TV-facing seats: turned so its 0.6 m depth
        // sits inside the 0.7 m tatami, a touch off square.
        const tableX = DUNE_AT.x + 450;
        const tableZ = tatamiZ0 + TATAMI.depth / 2;
        const oasis = new THREE.Group();
        oasis.name = 'Match night controller table';
        oasis.position.set(tableX, tatamiTop, tableZ);
        oasis.rotation.y = Math.PI / 2 + 0.035;
        const coffeeScan =
            app.resources.items.gltfModel.loungeProps?.scene.getObjectByName(
                'modern_coffee_table_01',
            ) as THREE.Mesh | undefined;
        if (coffeeScan) {
            const coffee = new THREE.Mesh(
                coffeeScan.geometry,
                coffeeScan.material,
            );
            coffee.name = 'Concrete and oak coffee table';
            coffee.scale.setScalar(S);
            coffee.castShadow = coffee.receiveShadow = true;
            oasis.add(coffee);
        }
        room.add(oasis);
        oasis.updateMatrixWorld(true);
        const tableTop = coffeeScan
            ? new THREE.Box3().setFromObject(oasis, true).max.y - tatamiTop
            : 0.39 * S;
        // Two DualSense controllers (AHarmlessPotato, CC BY 4.0) put down on
        // the table, face up, grips toward the sofa, never quite square.
        const dualSense = app.resources.items.gltfModel.dualSenseModel?.scene;
        for (const [x, z, yaw] of [
            [-420, -60, -0.28],
            [360, 90, 0.41],
        ]) {
            const pad = new THREE.Group();
            pad.name = 'Match night gamepad';
            if (dualSense) {
                const model = dualSense.clone(true);
                model.traverse((part) => {
                    const mesh = part as THREE.Mesh;
                    if (!mesh.isMesh) return;
                    mesh.castShadow = mesh.receiveShadow = true;
                    const skin = mesh.material as THREE.MeshStandardMaterial;
                    // Switched off: no light bar glow.
                    if (skin.emissiveMap) {
                        mesh.material = skin.clone();
                        (
                            mesh.material as THREE.MeshStandardMaterial
                        ).emissiveIntensity = 0;
                    }
                });
                // The scan stands upright, face to +Z and 2 units wide: lay it
                // face up and size it to a real DualSense (160 mm across).
                model.rotation.x = -Math.PI / 2;
                model.scale.setScalar((0.16 * S) / 2);
                pad.add(model);
            }
            pad.position.set(
                tableX + x,
                tatamiTop + tableTop + 400,
                tableZ + z,
            );
            pad.rotation.y = Math.PI + yaw;
            room.add(pad);
            if (coffeeScan) rest(pad, [oasis], FLOOR - 2 * S, 0, false, true);
        }
        // The lived-in lounge around the pit's TV end (Lounge.ts).
        const lounging = furnishLounge({
            room,
            floor: FLOOR,
            props: app.resources.items.gltfModel.loungeProps?.scene,
            shoes: app.resources.items.gltfModel.spezialModel?.scene,
            sofa: lounge,
            furniture,
        });
        const globe = lounging.getObjectByName('Globe lamp');
        if (globe) lit(globe, 'strip', 3);

        // A PlayStation 5 (rtql8d, CC BY 4.0) lying flat on the console under
        // the TV, front to the room. The scan stands upright on its base
        // stand (a separate, very short part), which is removed.
        const ps5 = new THREE.Group();
        ps5.name = 'Match night game console';
        const ps5Scan = app.resources.items.gltfModel.ps5Model?.scene;
        if (ps5Scan) {
            const model = ps5Scan.clone(true);
            model.updateMatrixWorld(true);
            const whole = new THREE.Box3().setFromObject(model, true);
            const height = whole.max.y - whole.min.y;
            const parts: THREE.Mesh[] = [];
            model.traverse((part) => {
                if ((part as THREE.Mesh).isMesh) parts.push(part as THREE.Mesh);
            });
            for (const part of parts) {
                const b = new THREE.Box3().setFromObject(part, true);
                if (b.max.y - b.min.y < 0.15 * height) part.removeFromParent();
                else part.castShadow = part.receiveShadow = true;
            }
            const lying = new THREE.Group();
            lying.add(model);
            // Upright height becomes length along +X; the front (+Z) stays.
            lying.rotation.z = -Math.PI / 2;
            lying.updateMatrixWorld(true);
            const flat = new THREE.Box3().setFromObject(lying, true);
            // A PS5 is 390 mm tall standing up.
            lying.scale.setScalar((0.39 * S) / (flat.max.x - flat.min.x));
            lying.updateMatrixWorld(true);
            flat.setFromObject(lying, true);
            const centre = flat.getCenter(new THREE.Vector3());
            lying.position.set(-centre.x, -flat.min.y, -centre.z);
            ps5.add(lying);
        }
        // Front toward the room (-Z), a little off square.
        ps5.rotation.y = Math.PI + 0.04;
        ps5.position.set(3000, FLOOR + 1627, 16950);
        room.add(ps5);

        // A real-size ceiling fan (Poly Haven, CC0; 1.46 m across) with a
        // light kit, turning slowly. Its bowl light is the room's main light
        // after dark (see `lighting`).
        const fan = new THREE.Group();
        fan.name = 'Ceiling fan';
        fan.position.set(1300, CEILING, 5500);
        const fanBody = roomProps?.getObjectByName('ceiling_fan');
        const fanBlades = roomProps?.getObjectByName('ceiling_fan_blades');
        if (fanBody && fanBlades) {
            for (const part of [fanBody, fanBlades]) {
                const copy = part.clone(true);
                copy.traverse((o) => {
                    o.castShadow = false;
                    o.receiveShadow = true;
                });
                // Keep the scan's own placement (quantized nodes carry it).
                copy.position.multiplyScalar(M);
                copy.scale.multiplyScalar(M);
                fan.add(copy);
                if (part === fanBlades) this.fanBlades = copy;
            }
        }
        const bowl = new THREE.Mesh(
            new THREE.SphereGeometry(
                300,
                32,
                12,
                0,
                Math.PI * 2,
                Math.PI / 2,
                Math.PI / 2,
            ),
            glowing(glow('#ffe2b8'), 'ceiling'),
        );
        bowl.scale.y = 0.45;
        bowl.position.y = -0.47 * M;
        fan.add(bowl);
        const fanLight = new THREE.PointLight('#ffd9a8', 1.8, 28000, 2);
        fanLight.name = 'Ceiling fan light';
        fanLight.position.y = -0.62 * M;
        fan.add(practical(fanLight, 'ceiling'));
        room.add(fan);
        // A real potted plant (Poly Haven, CC0; 1.35 m) in the window corner.
        const floorPlant = scanned(
            [
                'potted_plant_01_pot',
                'potted_plant_01_stem',
                'potted_plant_01_leaves',
            ],
            M,
        );
        floorPlant.name = 'Window corner plant';
        floorPlant.position.set(-15700, FLOOR, 12700);
        floorPlant.rotation.y = 0.7;
        room.add(floorPlant);

        // --- Begu's corner ---------------------------------------------
        // Beside the desk, on the rug: a bolster bed he can step into, his
        // bowl on the boards where he can stand to eat.
        const beguBed = place('Begu bed', -4590, 0.0125, -2170, 0.1);
        beguBed.traverse((part) => {
            if (!(part as THREE.Mesh).isMesh) return;
            part.name = 'Begu bed';
            // He lies on the pad, not the bolster.
            part.userData.surface = FLOOR + 0.1 * M;
        });
        place('Begu bowl', -6460, 0, -2600);
        return room;
    }

    /** Rain on the window and lightning, each frame. */
    rain() {
        const weather = this.weather;
        const layers = this.rainLayers;
        if (!weather || !layers) return;
        const app = new Application();
        const dt = Math.min(app.time?.delta ?? 16, 100) / 1000;
        if (weather.update(dt)) bus.dispatch('lightning', {});
        const still = !!app.reducedMotion?.matches;
        const rain = weather.level.rain;
        layers.streaks.opacity = rain * (0.5 + 0.3 * weather.flash);
        layers.beads.opacity = Math.min(1, rain * 1.3);
        // Two sheets the size of the window, mixed in pixel by pixel.
        layers.streaks.visible = layers.beads.visible = rain > 0;
        if (rain <= 0 || document.hidden) return;
        const map = layers.streaks.map!;
        if (!still) {
            map.offset.y += dt * (1.1 + 0.9 * rain);
            map.offset.x += dt * 0.15;
        }
        // Beads on the glass, a few of them running: redrawn ~12 times a second.
        const t = app.time?.elapsed ?? 0;
        const every = this.ambientDetail === false ? 250 : 80;
        if (layers.drawn >= 0 && (still || t - layers.drawn < every)) return;
        const since = layers.drawn < 0 ? 0 : (t - layers.drawn) / 1000;
        layers.drawn = t;
        const ctx = layers.beadCanvas.getContext('2d');
        if (!ctx) return;
        const W = layers.beadCanvas.width,
            H = layers.beadCanvas.height;
        ctx.clearRect(0, 0, W, H);
        const bead = (x: number, y: number, r: number) => {
            ctx.fillStyle = 'rgba(160,175,195,0.32)';
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = 'rgba(255,255,255,0.55)';
            ctx.beginPath();
            ctx.arc(x - r * 0.35, y - r * 0.35, r * 0.35, 0, Math.PI * 2);
            ctx.fill();
        };
        const count = Math.round(80 + 220 * rain);
        for (let i = 0; i < count; i++) {
            const s = Math.sin(i * 91.7 + 13.1) * 43758.5453;
            const u = s - Math.floor(s);
            const v = Math.sin(i * 37.3 + 71.9) * 12543.1;
            bead(u * W, (v - Math.floor(v)) * H, 0.9 + ((i * 7) % 5) * 0.35);
        }
        ctx.strokeStyle = 'rgba(190,205,225,0.3)';
        for (const run of layers.runs) {
            run.y += run.speed * since * (0.6 + rain);
            run.x += Math.sin(run.y * 0.05 + run.speed) * 0.4;
            if (run.y > H + 10) {
                run.y = -10;
                run.x = Math.random() * W;
            }
            ctx.lineWidth = run.r * 0.9;
            ctx.beginPath();
            ctx.moveTo(run.x, Math.max(0, run.y - 40 - run.speed * 0.4));
            ctx.lineTo(run.x, run.y);
            ctx.stroke();
            bead(run.x, run.y, run.r * 1.3);
        }
        layers.beads.map!.needsUpdate = true;
    }

    /**
     * Quality tier (Utils/Quality.ts): how many of the room's practical
     * lights run in the shader, the key light's shadow map, and small
     * ambient effects. Every light a forward shader knows about costs every
     * lit pixel, even at zero intensity, so lower tiers take the minor ones
     * out (their fixtures keep glowing) and lift the sky fill instead.
     */
    applyQuality(settings: QualitySettings, initial = true) {
        const keep: Record<QualitySettings['lights'], Practical[]> = {
            all: [
                'picture',
                'strip',
                'ceiling',
                'tv',
                'floorLamp',
                'deskLamp',
                'bedside',
                'neon',
            ],
            key: ['ceiling', 'tv', 'floorLamp', 'deskLamp'],
            // The fan light is the room's evening fill; the reading lamp
            // is the one a visitor can switch.
            minimal: ['ceiling', 'floorLamp'],
        };
        // The light count is fixed after start-up (a change recompiles every
        // lit shader); later tiers keep the lights they started with.
        if (initial) {
            const on = new Set(keep[settings.lights]);
            for (const { light, group } of this.practicals ?? [])
                light.visible = on.has(group);
            // Traced light needs none of them, nor a shadow map.
            if (this.baked)
                for (const light of [
                    this.hemisphere,
                    this.key,
                    this.moon,
                    ...(this.practicals ?? []).map((p) => p.light),
                ])
                    if (light) light.visible = false;
        }
        if (initial)
            this.fillBoost =
                settings.lights === 'all'
                    ? 0
                    : settings.lights === 'key'
                      ? 0.2
                      : 0.4;
        this.ambientDetail = settings.ambientDetail;
        const renderer = new Application().renderer?.instance;
        if (initial && this.baked && this.mirrorGlass && renderer) {
            const small =
                settings.tier === 'low' ||
                new Application().quality.device.touch;
            this.reflector = new Mirror(
                this.mirrorGlass,
                renderer,
                small,
                settings.antialias || !small,
            );
        }
        const size = settings.shadowMapSize;
        if (this.key) {
            if (initial) this.key.castShadow = size > 0;
            if (size && this.key.shadow.mapSize.x !== size) {
                this.key.shadow.mapSize.set(size, size);
                // Reallocated at the new size on the next shadow pass.
                this.key.shadow.map?.dispose();
                (this.key.shadow as { map: unknown }).map = null;
            }
        }
        this.lightingKey = '';
    }
    /** What shiny things reflect without traced light: a photo studio. */
    studio() {
        const app = new Application();
        const room = new RoomEnvironment();
        const pmrem = new THREE.PMREMGenerator(app.renderer.instance);
        const { texture } = pmrem.fromScene(room, 0.04);
        app.scene.environment = texture;
        if (this.mirror) this.mirror.envMap = texture;
        room.traverse((part) => {
            if (part instanceof THREE.Mesh) {
                part.geometry.dispose();
                (part.material as THREE.Material).dispose();
            }
        });
        pmrem.dispose();
    }

    /**
     * Ask for the shaders behind the light maps and the reflection, so that
     * they too are built side by side (Renderer.ts `buildPrograms`).
     */
    prepare() {
        const renderer = new Application().renderer.instance;
        this.baked?.compile(renderer, () => {
            this.reflection ??= new RoomReflection(renderer, this.baked!);
            this.reflection.compile();
        });
    }

    fillBoost = 0;
    ambientDetail = true;

    /** Whether a switchable lamp is (heading) on. */
    lampOn(lamp: LampSwitch) {
        const { manual, level } = this.switches[lamp];
        return manual ?? level > 0.5;
    }

    /** Click on a lamp: flip it, whatever the room was doing with it. */
    toggleLamp(lamp: LampSwitch) {
        this.switches[lamp].manual = !this.lampOn(lamp);
        return this.switches[lamp].manual;
    }

    /**
     * Now, or a Bangalore time given as `?time=HH:MM` (for checking how the
     * room looks at any hour).
     */
    now() {
        const query =
            typeof location !== 'undefined'
                ? new URLSearchParams(location.search).get('time')
                : null;
        const match = query && /^(\d{1,2})(?::(\d{2}))?$/.exec(query);
        if (!match) return new Date();
        // The override is where the clock starts; it keeps running from there.
        this.overrideFrom ??= Date.now();
        const ist = 5.5 * 3600e3;
        const today = new Date(Date.now() + ist);
        const midnight =
            Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                today.getUTCDate(),
            ) - ist;
        return new Date(
            midnight +
                (Number(match[1]) * 60 + Number(match[2] ?? 0)) * 60e3 +
                (Date.now() - this.overrideFrom),
        );
    }

    /**
     * Light the room for Bangalore's time of day and for Good Night.
     * Daylight comes through the west window (direct sun in the afternoon,
     * warm at sunset) and the transom; after dark the lamps, ceiling light,
     * picture lights and LED strips take over. Asleep, everything the room
     * can switch off fades out, the curtains close and only a little
     * moonlight or daylight leaks past them. Only intensities change.
     */
    lighting() {
        const app = new Application();
        const dt = Math.min(app.time?.delta ?? 16, 100) / 1000;
        const ease = (from: number, to: number, rate: number) => {
            const next = from + (to - from) * Math.min(1, dt * rate);
            if (Math.abs(to - next) < 0.001) return to;
            this.fading = true;
            return next;
        };
        this.fading = false;
        // Good Night fades over about a second and a half.
        this.sleep = ease(this.sleep ?? 0, this.sleepTarget ?? 0, 2.6);
        this.flagLightScale = ease(
            this.flagLightScale,
            this.flagLightTarget,
            3.6,
        );
        if (this.fanBlades && !app.reducedMotion?.matches && !document.hidden)
            this.fanBlades.rotation.y -= dt * 1.9;
        const now = this.now();
        const minute = Math.floor(now.getTime() / 60000);
        this.skyWeather ??= { overcast: 0, rain: 0 };
        const weather = this.weather?.level ?? { rain: 0, overcast: 0 };
        const flash = this.weather?.flash ?? 0;
        // Repaint the view as a shower rolls in, not only on the minute.
        if (
            Math.abs(weather.overcast - this.skyWeather.overcast) > 0.04 ||
            Math.abs(weather.rain - this.skyWeather.rain) > 0.04 ||
            (weather.overcast !== this.skyWeather.overcast &&
                (weather.overcast === 0 || weather.overcast === 1))
        ) {
            this.skyWeather = { ...weather };
            this.skyMinute = -1;
        }
        if (!this.sky || minute !== this.skyMinute) {
            this.skyMinute = minute;
            this.sky = skyState(now);
            this.paintSky(this.sky);
            this.lightingKey = '';
        }
        const cloud = weather.overcast;
        // Cloud cover dims the daylight and hides the sun and moon.
        const day = this.sky.day * (1 - 0.35 * cloud);
        const golden = this.sky.golden * (1 - 0.8 * cloud);
        const moonlight = this.sky.moonlight * (1 - 0.85 * cloud);
        const westSun = this.sky.westSun * (1 - cloud);
        const asleep = this.sleep,
            awake = 1 - asleep;
        const dark = 1 - THREE.MathUtils.smoothstep(day, 0.25, 0.8);
        for (const lamp of Object.values(this.switches ?? {})) {
            const target =
                lamp.manual === null ? dark * awake : lamp.manual ? 1 : 0;
            lamp.level = ease(lamp.level, target, 9);
        }
        const switches = this.switches ?? {
            floorLamp: { level: dark * awake },
            deskLamp: { level: dark * awake },
            bedside: { level: dark * awake },
        };
        const key = `${cloud.toFixed(2)}|${flash.toFixed(3)}|${this.sleep.toFixed(3)}|${this.flagLightScale.toFixed(3)}|${switches.floorLamp.level.toFixed(3)}|${switches.deskLamp.level.toFixed(3)}|${switches.bedside.level.toFixed(3)}`;
        if (key === this.lightingKey || !this.practicals) return;
        // A first look, a new sky, a lost context: all of it, at once.
        const afresh = !this.lightingKey;
        this.lightingKey = key;
        const level: Record<Practical, number> = {
            floorLamp: switches.floorLamp.level,
            deskLamp: switches.deskLamp.level,
            bedside: switches.bedside.level,
            picture: (0.3 + 0.7 * dark) * awake * this.flagLightScale,
            strip: (0.2 + 0.8 * dark) * awake,
            ceiling: dark * awake,
            tv: awake,
            // A sign bright enough for the evening is too much by day.
            neon: awake * (0.35 + 0.45 * dark),
        };
        for (const { light, full, group } of this.practicals)
            light.intensity =
                full * level[group] * (group === 'tv' ? 0.55 + 0.45 * dark : 1);
        for (const glow of this.glows) {
            const v = level[glow.group];
            if (glow.material instanceof THREE.MeshStandardMaterial)
                glow.material.emissiveIntensity = glow.full * v;
            // The TV drops to a standby black, not a hole.
            else
                glow.material.color
                    .copy(glow.base)
                    .multiplyScalar(glow.group === 'tv' ? 0.03 + 0.97 * v : v);
        }
        // Curtains draw across the window.
        const closed = asleep * asleep * (3 - 2 * asleep);
        for (const c of this.curtains) {
            c.mesh.position.x =
                c.side * (c.open - (c.open - CURTAIN.drawn) * closed);
            c.mesh.scale.x = 1 + CURTAIN.spread * closed;
        }
        const through = 1 - 0.85 * closed;
        // Sun or moon through the west window.
        if (this.skyMaterial) this.skyMaterial.color.setScalar(1 + 1.8 * flash);
        if (this.moon) {
            this.moon.intensity =
                (0.2 +
                    1.4 * moonlight +
                    day * (1.5 + 2.4 * westSun) +
                    golden * westSun +
                    7 * flash) *
                through;
            this.moon.color
                .copy(mixColor('#9fb8e6', '#fff1dc', day))
                .lerp(new THREE.Color('#ffae6b'), golden * 0.8);
        }
        if (this.hemisphere) {
            // Lights a lower quality tier leaves out of the shader still
            // count: their share of the evening fill goes to the sky light.
            this.hemisphere.intensity =
                (0.38 + 1.45 * day + 0.1 * golden + 0.5 * flash) *
                (1 - 0.8 * closed) *
                (1 + (this.fillBoost ?? 0) * dark * awake);
            this.hemisphere.color
                .copy(mixColor('#46557a', '#dbe6f4', day))
                .lerp(new THREE.Color('#f0b890'), golden * 0.3)
                .lerp(new THREE.Color('#b9c0c9'), cloud * 0.4 * day);
            this.hemisphere.groundColor.copy(
                mixColor('#2d2622', '#8c7663', day),
            );
        }
        // The charcoal walls barely answer to light, so by day they lighten
        // a little themselves: midday reads as day, not as the same dark
        // room with a bright window. Drawn curtains keep them dark.
        if (this.walls && !this.baked) {
            this.wallNight ??= this.walls.color.clone();
            this.wallDay ??= new THREE.Color('#353a45').convertSRGBToLinear();
            this.walls.color
                .copy(this.wallNight)
                .lerp(this.wallDay, day * (1 - closed));
        }
        if (this.key) {
            this.key.intensity = (0.42 + 1.35 * day) * (1 - 0.7 * asleep);
            this.key.color.copy(mixColor('#8fb0ff', '#fff3e0', day));
        }
        this.lightRoom(
            level,
            { day, golden, moonlight, westSun, flash, through, dark },
            afresh,
        );
        const renderer = app.renderer as
            | {
                  roomExposure: number;
                  targetExposure: number;
                  monitor?: boolean;
              }
            | undefined;
        if (renderer) {
            // Live lights have no corners to fall off into: less of them.
            renderer.roomExposure =
                (1.65 - 0.3 * day) *
                (1 - 0.1 * asleep) *
                (this.baked ? 1 : 0.65);
            if (!renderer.monitor)
                renderer.targetExposure = renderer.roomExposure;
        }
        // With live lights, reflections come from a (bright) studio: they
        // follow the light level, or a dark room still gleams.
        const reflections =
            (0.35 + 0.65 * day + 0.25 * dark * awake) * (1 - 0.7 * closed);
        if (
            app.scene &&
            !this.baked &&
            Math.abs(reflections - this.reflectionLevel) > 0.01
        ) {
            this.reflectionLevel = reflections;
            // The fallback only: a snapshot already carries the room's light.
            this.mirror?.color
                .setRGB(0.42, 0.45, 0.48)
                .multiplyScalar(reflections);
            app.scene.traverse((object) => {
                const material = (object as THREE.Mesh).material;
                if (!material) return;
                for (const m of Array.isArray(material)
                    ? material
                    : [material]) {
                    if (!(m instanceof THREE.MeshStandardMaterial)) continue;
                    if (!this.reflections.has(m))
                        this.reflections.set(m, m.envMapIntensity);
                    m.envMapIntensity = this.reflections.get(m)! * reflections;
                }
            });
        }
    }

    /**
     * The same evening from traced light (BakedLight.ts): each lamp's tile
     * at that lamp's level, for everything in the room.
     */
    lightRoom(
        level: Record<Practical, number>,
        now: {
            day: number;
            golden: number;
            moonlight: number;
            westSun: number;
            flash: number;
            through: number;
            dark: number;
        },
        afresh: boolean,
    ) {
        const baked = this.baked;
        if (!baked) return;
        const { day, golden, moonlight, westSun, flash, through, dark } = now;
        for (const [tile, group, color, full] of TRACED_LAMPS)
            baked.set(tile, color, GAIN * full * level[group]);
        const sky = mixColor('#33406a', '#eff2f7', day)
            .lerp(new THREE.Color('#ff9f6b'), golden * 0.6)
            .convertSRGBToLinear();
        const window =
            (0.1 + 0.5 * moonlight + 15 * day + 4 * golden + 24 * flash) *
            through;
        baked.set('sky', sky, window);
        // The sun's patch: high and pale after lunch, low and amber later.
        const low =
            1 - THREE.MathUtils.smoothstep(this.sky.sun.elevation, 14, 28);
        baked.set('sunLow', SUN_LOW, 15 * westSun * low * through);
        baked.set(
            'sunMid',
            mixColor('#a9bfe8', '#ffe6c4', day).convertSRGBToLinear(),
            (17 * westSun * (1 - low) + 0.3 * moonlight * dark) * through,
        );
        // The last tile, how open each spot is, is kept for reflections; a
        // trace of it keeps the darkest corners from going to nothing, and
        // after Good Night it is what your eyes get used to.
        baked.set(
            'fill',
            mixColor('#6a7390', '#e6ecf4', day).convertSRGBToLinear(),
            (0.03 + 0.2 * day + 0.05 * golden) * (0.4 + 0.6 * through) +
                0.4 * (1 - through) * (1 - day),
        );
        // The sky's panel spreads its watts over 46 m² (LightLayout.ts).
        const pane = 0.75 * window;
        baked.uniforms.bakedWindow.value.copy(sky).multiplyScalar(pane);
        baked.uniforms.bakedScreen.value
            .set('#9fc0ea')
            .multiplyScalar(0.5 * level.tv);
        const renderer = new Application().renderer?.instance;
        if (!renderer || !baked.render(renderer) || !this.reflection) return;
        // Bulbs glint by themselves (BakedLight.ts); what else is bright?
        const shine = this.reflection;
        const warm = new THREE.Color('#ffd3a0').convertSRGBToLinear();
        const changed = [
            shine.set('window', sky, pane),
            shine.set('tv', new THREE.Color('#5f7fa8'), 1.2 * level.tv),
            shine.set('neon', new THREE.Color('#ffc062'), 5 * level.neon),
            shine.set('hall', warm, 6 * level.strip),
            shine.set('floorLamp', warm, 14 * level.floorLamp),
            shine.set('cove', warm, 9 * level.strip),
        ].includes(true);
        // The other lamps only light its walls: redrawing it on every step
        // of their fades shows nothing, so `update` does it at the end.
        this.reflectionDue = true;
        if (afresh || changed) this.reflect();
    }

    private reflect() {
        this.reflectionDue = false;
        const { scene } = new Application();
        if (scene) scene.environment = this.reflection!.render();
    }

    update() {
        this.matchBoard?.update();
        if (this.dust) {
            const app = new Application();
            this.dust.visible =
                !app.reducedMotion.matches &&
                this.ambientDetail !== false &&
                (this.switches?.floorLamp.level ?? 1) > 0;
            if (this.dust.visible && !document.hidden) {
                this.dustTime =
                    (this.dustTime || 0) + Math.min(app.time.delta, 50) / 1000;
                const positions = this.dust.geometry.attributes.position;
                for (let i = 0; i < positions.count; i++) {
                    const height = (i * 331 + this.dustTime * 18) % 2600;
                    const radius =
                        (350 + (2600 - height) * 0.28) *
                        Math.sqrt(((i * 73) % 97) / 97);
                    const angle =
                        i * 2.39996 + Math.sin(this.dustTime * 0.1 + i) * 0.08;
                    positions.setXYZ(
                        i,
                        9750 + Math.cos(angle) * radius,
                        -1400 + height,
                        -5350 + Math.abs(Math.sin(angle)) * radius,
                    );
                }
                positions.needsUpdate = true;
            }
        }
        if (this.record) {
            const app = new Application();
            const album = app.world?.audioManager?.album;
            const id = album?.tracks[album.index]?.album;
            if (id && id !== this.recordAlbum && this.recordArtwork[id]) {
                const art = this.recordArtwork[id];
                app.resources.want?.(`poster_${id}`);
                app.resources.want?.(`${id}Vinyl`);
                this.sleeveCover.material.map = art.sleeve;
                this.recordLabel.material.map = art.label;
                this.recordMaterial.color.set(art.color).convertSRGBToLinear();
                this.recordAlbum = id;
            }
            if (
                !app.reducedMotion.matches &&
                !document.hidden &&
                (!album?.tracks.length || (!album.audio.paused && !album.error))
            )
                this.record.rotation.y -=
                    ((Math.min(app.time.delta, 50) / 1000) * Math.PI * 10) / 9;
        }
        this.rain();
        this.lighting();
        if (this.reflectionDue && !this.fading) this.reflect();
        const now = this.now();
        if (this.clock) this.clock.set(bangaloreHour(now));
        if (this.dust)
            (this.dust.material as THREE.PointsMaterial).opacity =
                0.32 * (this.switches?.floorLamp.level ?? 1);
        const minute = Math.floor(now.getTime() / 60000);
        if (this.clockMap && this.clockMinute !== minute) {
            this.clockMinute = minute;
            const ctx = (this.clockMap.image as HTMLCanvasElement).getContext(
                '2d',
            )!;
            ctx.fillStyle = '#10222c';
            ctx.fillRect(0, 0, 512, 220);
            ctx.fillStyle = '#9fe3fa';
            ctx.font = '130px monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(
                new Intl.DateTimeFormat('en-GB', {
                    timeZone: 'Asia/Kolkata',
                    hour: '2-digit',
                    minute: '2-digit',
                }).format(now),
                256,
                110,
            );
            this.clockMap.needsUpdate = true;
        }
    }
}
