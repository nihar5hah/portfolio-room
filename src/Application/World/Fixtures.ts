import * as THREE from 'three';

/**
 * Hand-built fixtures for the parts of the room no free scan covers well:
 * floor-standing tower speakers and soft bed pillows. Room units (3300 per
 * metre); every piece stands on its own origin at floor level.
 */

const shade = (mesh: THREE.Mesh) => {
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
};

/**
 * A round wall clock: a black steel rim, a warm cream dial with minute
 * ticks, hour bars and numerals, and three hands on a brass cap. Faces +Z.
 * `set(hours)` turns the hands to a time given as hours since midnight
 * (fractional; the second hand ticks and settles like a quartz movement).
 */
export function wallClock(radius = 760) {
    const R = radius;
    const clock = new THREE.Group();
    const steel = new THREE.MeshStandardMaterial({
        color: '#17191d',
        metalness: 0.6,
        roughness: 0.35,
    });
    const brass = new THREE.MeshStandardMaterial({
        color: '#b08a55',
        metalness: 0.8,
        roughness: 0.32,
    });
    // Rim: a rolled lip standing proud of the dial.
    const rim = shade(
        new THREE.Mesh(
            new THREE.LatheGeometry(
                [
                    [R * 0.94, 0],
                    [R * 1.0, 0],
                    [R * 1.04, R * 0.05],
                    [R * 1.04, R * 0.1],
                    [R * 1.0, R * 0.14],
                    [R * 0.95, R * 0.13],
                    [R * 0.94, R * 0.06],
                ].map(([x, y]) => new THREE.Vector2(x, y)),
                96,
            ),
            steel,
        ),
    );
    rim.rotation.x = Math.PI / 2; // lathe axis (+Y) to the wall normal (+Z)
    clock.add(rim);
    const back = shade(
        new THREE.Mesh(new THREE.CylinderGeometry(R, R, R * 0.06, 64), steel),
    );
    back.rotation.x = Math.PI / 2;
    back.position.z = R * 0.03;
    clock.add(back);
    // Dial, painted once.
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1024;
    const ctx = canvas.getContext('2d');
    if (ctx) {
        ctx.fillStyle = '#ece4d3';
        ctx.fillRect(0, 0, 1024, 1024);
        ctx.fillStyle = '#1d1f23';
        ctx.strokeStyle = '#1d1f23';
        for (let i = 0; i < 60; i++) {
            const a = (i / 60) * Math.PI * 2;
            const hour = i % 5 === 0;
            const r0 = hour ? 392 : 430,
                r1 = 470;
            ctx.lineWidth = hour ? 16 : 5;
            ctx.beginPath();
            ctx.moveTo(512 + Math.sin(a) * r0, 512 - Math.cos(a) * r0);
            ctx.lineTo(512 + Math.sin(a) * r1, 512 - Math.cos(a) * r1);
            ctx.stroke();
        }
        ctx.font = '600 84px -apple-system, Helvetica, Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (let h = 1; h <= 12; h++) {
            const a = (h / 12) * Math.PI * 2;
            ctx.fillText(
                String(h),
                512 + Math.sin(a) * 318,
                512 - Math.cos(a) * 318 + 4,
            );
        }
        ctx.font = '600 34px -apple-system, Helvetica, Arial, sans-serif';
        ctx.fillStyle = '#6d5c45';
        ctx.fillText('BENGALURU', 512, 330);
        ctx.font = '500 28px -apple-system, Helvetica, Arial, sans-serif';
        ctx.fillText('IST · UTC+5:30', 512, 700);
    }
    const dialMap = new THREE.CanvasTexture(canvas);
    dialMap.encoding = THREE.sRGBEncoding;
    dialMap.anisotropy = 8;
    dialMap.userData.still = true;
    const dial = new THREE.Mesh(
        new THREE.CircleGeometry(R * 0.95, 96),
        new THREE.MeshStandardMaterial({ map: dialMap, roughness: 0.7 }),
    );
    dial.name = 'Wall clock dial';
    dial.position.z = R * 0.065;
    dial.receiveShadow = true;
    clock.add(dial);
    // Hands: thin tapered blades pivoting on the centre, stacked outward.
    const hand = (
        length: number,
        width: number,
        tail: number,
        material: THREE.Material,
        z: number,
    ) => {
        const shape = new THREE.Shape();
        shape.moveTo(-width / 2, -tail);
        shape.lineTo(width / 2, -tail);
        shape.lineTo(width * 0.3, length);
        shape.lineTo(-width * 0.3, length);
        shape.closePath();
        const mesh = shade(
            new THREE.Mesh(
                new THREE.ExtrudeGeometry(shape, {
                    depth: 8,
                    bevelEnabled: false,
                }),
                material,
            ),
        );
        const pivot = new THREE.Group();
        pivot.position.z = z;
        pivot.add(mesh);
        clock.add(pivot);
        return pivot;
    };
    const ink = new THREE.MeshStandardMaterial({
        color: '#141518',
        roughness: 0.5,
    });
    const garnet = new THREE.MeshStandardMaterial({
        color: '#a50044',
        roughness: 0.45,
    });
    const hours = hand(R * 0.5, 44, R * 0.12, ink, R * 0.075);
    const minutes = hand(R * 0.8, 30, R * 0.14, ink, R * 0.075 + 12);
    const seconds = hand(R * 0.86, 10, R * 0.24, garnet, R * 0.075 + 24);
    const cap = shade(
        new THREE.Mesh(new THREE.CylinderGeometry(34, 34, 40, 24), brass),
    );
    cap.rotation.x = Math.PI / 2;
    cap.position.z = R * 0.075 + 40;
    clock.add(cap);
    const turn = (pivot: THREE.Object3D, fraction: number) =>
        (pivot.rotation.z = -fraction * Math.PI * 2);
    const set = (h: number) => {
        const whole = Math.floor(h * 3600);
        const part = h * 3600 - whole;
        // Quartz tick: the second hand jumps and settles in a tenth of a second.
        const tick = Math.min(1, part / 0.12);
        const s = (whole % 60) - 1 + tick * tick * (3 - 2 * tick);
        turn(seconds, s / 60);
        turn(minutes, ((h * 60) % 60) / 60);
        turn(hours, (h % 12) / 12);
    };
    set(0);
    return { group: clock, set, hands: { hours, minutes, seconds } };
}

/**
 * Confido Health's primary logo (Confido-Logo-Primary-NoTM, 476 × 65) as SVG
 * path data, from the 2026 employee brand kit.
 */
const CONFIDO_LOGO: [CanvasFillRule, string][] = [
    [
        'nonzero',
        'M111.46 37.2599C111.55 36.9199 111.77 36.7899 112.07 36.8799L118.84 38.9099C119.15 38.9999 119.27 39.1899 119.18 39.4399C116.94 47.3499 110.79 54.6299 99.37 54.6299C86.54 54.6299 78.21 45.4399 78.21 31.6499C78.21 17.8599 86.69 8.66992 99.43 8.66992C110.18 8.66992 116.39 14.6999 118.57 21.6099C118.66 21.8899 118.54 22.0799 118.26 22.1699L111.58 24.3599C111.3 24.4499 111.09 24.3299 111 24.0799C109.93 20.5499 106.5 15.8299 99.55 15.8299C91.47 15.8299 86.9 21.4899 86.9 31.6199C86.9 41.7499 91.4 47.4399 99.52 47.4399C106.75 47.4399 110.08 42.2499 111.46 37.2499V37.2599Z',
    ],
    [
        'nonzero',
        'M145.33 37.7599C145.33 31.1299 142.73 27.4099 137.98 27.4099C133.23 27.4099 130.63 31.1299 130.63 37.7599C130.63 44.3899 133.26 48.0799 137.98 48.0799C142.7 48.0799 145.33 44.3899 145.33 37.7599ZM122.03 37.7599C122.03 27.5999 128.46 20.8799 137.95 20.8799C147.44 20.8799 153.93 27.5999 153.93 37.7599C153.93 47.9199 147.47 54.6399 137.95 54.6399C128.43 54.6399 122.03 47.8899 122.03 37.7599Z',
    ],
    [
        'nonzero',
        'M177.36 20.8801C184.13 20.8801 188.11 25.1901 188.11 32.3501V53.2301C188.11 53.4801 187.9 53.7001 187.65 53.7001H180.3C180.02 53.7001 179.84 53.4801 179.84 53.2301V33.9701C179.84 29.7201 178 27.4001 174.54 27.4001C171.08 27.4001 167.5 29.6201 167.5 35.7501V53.2301C167.5 53.4801 167.32 53.7001 167.04 53.7001H159.69C159.45 53.7001 159.23 53.4801 159.23 53.2301V22.2801C159.23 22.0001 159.44 21.8101 159.69 21.8101H165.05C165.63 21.8101 165.88 21.9701 166.15 22.3101L166.7 23.0301C167.4 23.9101 168.57 24.0901 169.64 23.3401C171.42 22.0301 173.74 20.8701 177.36 20.8701V20.8801Z',
    ],
    [
        'nonzero',
        'M198.26 18.4701C198.26 12.7501 201.57 9.62012 208 9.62012H213.57C213.85 9.62012 214 9.81012 214 10.0901V15.8401C214 16.0901 213.82 16.3101 213.54 16.3101H209.65C207.48 16.3101 206.4 17.4401 206.4 19.4101V20.4101C206.4 21.2201 207.01 21.8201 207.87 21.8201H214.33C214.6 21.8201 214.79 22.0101 214.79 22.2901V28.0701C214.79 28.3201 214.61 28.5401 214.33 28.5401H208.24C207.17 28.5401 206.4 29.3201 206.4 30.4201V53.2401C206.4 53.4901 206.19 53.7101 205.94 53.7101H198.59C198.31 53.7101 198.13 53.4901 198.13 53.2401V30.4201C198.13 29.3301 197.37 28.5401 196.29 28.5401H192.34C192.06 28.5401 191.88 28.3201 191.88 28.0701V22.2901C191.88 22.0101 192.06 21.8201 192.34 21.8201H196.32C197.45 21.8201 198.25 21.1001 198.25 19.9101V18.4701H198.26Z',
    ],
    [
        'nonzero',
        'M218.59 22.2799C218.59 22.0299 218.8 21.8099 219.05 21.8099H226.4C226.64 21.8099 226.86 22.0299 226.86 22.2799V53.2299C226.86 53.4799 226.65 53.6999 226.4 53.6999H219.05C218.8 53.6999 218.59 53.4799 218.59 53.2299V22.2799ZM218.38 16.8399V9.6199C218.38 9.3699 218.59 9.1499 218.84 9.1499H226.62C226.87 9.1499 227.08 9.3699 227.08 9.6199V16.8399C227.08 17.0899 226.87 17.3099 226.62 17.3099H218.84C218.6 17.3099 218.38 17.0899 218.38 16.8399Z',
    ],
    [
        'nonzero',
        'M246.13 20.8801C249.62 20.8801 251.43 22.0101 252.9 22.8801C254.25 23.6301 255.78 23.0101 255.78 21.4401L255.75 10.0901C255.75 9.84012 255.96 9.62012 256.21 9.62012H263.59C263.83 9.62012 264.05 9.84012 264.05 10.0901V53.2301C264.05 53.4801 263.84 53.7001 263.59 53.7001H258.02C257.71 53.7001 257.47 53.6401 257.25 53.3201L256.67 52.4101C255.97 51.3801 254.68 51.1901 253.67 52.0001C252.14 53.2501 249.9 54.6301 246.14 54.6301C237.81 54.6301 232.18 47.5301 232.18 37.8101C232.18 28.0901 237.87 20.8601 246.14 20.8601L246.13 20.8801ZM240.74 37.7301C240.74 44.3601 243.44 48.0801 248.27 48.0801C253.1 48.0801 255.83 44.3601 255.83 37.7301C255.83 31.1001 253.1 27.4101 248.27 27.4101C243.44 27.4101 240.74 31.1301 240.74 37.7301Z',
    ],
    [
        'nonzero',
        'M292.59 37.7599C292.59 31.1299 289.99 27.4099 285.24 27.4099C280.49 27.4099 277.89 31.1299 277.89 37.7599C277.89 44.3899 280.52 48.0799 285.24 48.0799C289.96 48.0799 292.59 44.3899 292.59 37.7599ZM269.29 37.7599C269.29 27.5999 275.72 20.8799 285.21 20.8799C294.7 20.8799 301.19 27.5999 301.19 37.7599C301.19 47.9199 294.73 54.6399 285.21 54.6399C275.69 54.6399 269.29 47.8899 269.29 37.7599Z',
    ],
    [
        'nonzero',
        'M334.63 28.3501C335.55 28.3501 336.22 27.6301 336.22 26.6901V10.0901C336.22 9.84009 336.44 9.62009 336.68 9.62009L341.43 9.59009C341.71 9.59009 341.89 9.78009 341.89 10.0601V53.2401C341.89 53.4901 341.67 53.7101 341.43 53.7101H336.68C336.44 53.7101 336.22 53.4901 336.22 53.2401V34.8901C336.22 33.9501 335.55 33.2601 334.63 33.2601H315.19C314.27 33.2601 313.57 33.9501 313.57 34.8901V53.2401C313.57 53.4901 313.35 53.7101 313.11 53.7101H308.36C308.12 53.7101 307.9 53.4901 307.9 53.2401V10.0901C307.9 9.84009 308.11 9.62009 308.36 9.62009H313.11C313.35 9.62009 313.57 9.84009 313.57 10.0901V26.6901C313.57 27.6301 314.27 28.3501 315.19 28.3501H334.63Z',
    ],
    [
        'nonzero',
        'M376.1 38.4499C376.1 38.6999 375.89 38.9199 375.64 38.9199H354.3C353.26 38.9199 352.71 39.7299 352.71 40.6099C352.71 45.2399 356.05 49.8599 361.89 49.8599C366.27 49.8599 368.81 47.2999 370.46 44.5799C370.61 44.3299 370.89 44.2999 371.1 44.4599L374.62 46.8399C374.83 46.9999 374.93 47.2499 374.77 47.4999C372.6 51.0599 368.46 54.6599 361.66 54.6599C352.57 54.6599 346.59 47.9999 346.59 37.7499C346.59 27.4999 352.77 20.8999 361.41 20.8999C370.05 20.8999 376.08 27.7199 376.08 36.4999V38.4699L376.1 38.4499ZM353.32 32.5999C353.32 33.5099 353.87 34.2599 354.88 34.2599H367.96C369 34.2599 369.52 33.4799 369.52 32.5999C369.52 28.7899 366.43 25.4999 361.47 25.4999C356.51 25.4999 353.32 28.8099 353.32 32.5999Z',
    ],
    [
        'nonzero',
        'M393.54 20.8799C400.8 20.8799 405.73 24.6899 405.79 31.9799L405.94 53.2399C405.94 53.5199 405.76 53.7099 405.48 53.7099H402.05C401.71 53.7099 401.47 53.6499 401.29 53.3699L400.8 52.6499C400.1 51.6199 399.02 51.5599 398.14 52.2399C396.64 53.3999 394.65 54.6499 390.58 54.6499C385.71 54.6499 380.14 51.5899 380.14 45.0799C380.14 39.5499 383.94 36.4499 389.79 35.2899L397.75 33.6999C399.46 33.3599 400.17 32.4499 400.17 30.8899V30.8599C400.17 28.5199 398.18 25.5099 393.56 25.5099C388.94 25.5099 387.22 27.7899 386.39 30.4199C386.3 30.6699 386.02 30.7999 385.78 30.6999L381.49 29.1099C381.25 29.0199 381.09 28.7699 381.21 28.4799C382.68 24.7599 386.51 20.8799 393.55 20.8799H393.54ZM385.92 45.0799C385.92 48.0499 388.61 50.0199 392.2 50.0199C397.07 50.0199 400.31 46.3899 400.31 41.7699V39.9599C400.31 38.6499 399.54 37.7999 397.92 38.1799L391.4 39.7099C387.57 40.6199 385.92 42.7699 385.92 45.0899V45.0799Z',
    ],
    [
        'nonzero',
        'M412.7 10.0901C412.7 9.84012 412.91 9.62012 413.16 9.62012H417.75C417.99 9.62012 418.21 9.84012 418.21 10.0901V53.2301C418.21 53.4801 418 53.7001 417.75 53.7001H413.16C412.92 53.7001 412.7 53.4801 412.7 53.2301V10.0901Z',
    ],
    [
        'nonzero',
        'M429.01 28.16C429.01 27.22 428.34 26.53 427.42 26.53H423.22C422.98 26.53 422.76 26.31 422.76 26.06V22.28C422.76 22.03 422.97 21.81 423.22 21.81H425.98C427.94 21.81 429.1 20.59 429.1 18.62V13.52C429.1 13.27 429.31 13.05 429.56 13.05H434.06C434.3 13.05 434.52 13.27 434.52 13.52V20.15C434.52 21.09 435.22 21.81 436.14 21.81H442.48C442.72 21.81 442.94 22.03 442.94 22.28V26.03C442.94 26.28 442.73 26.53 442.48 26.53H436.14C435.22 26.53 434.52 27.22 434.52 28.16V45.6101C434.52 47.4901 435.53 48.5201 437.76 48.5201H441.34C441.58 48.5201 441.8 48.7401 441.8 48.9901V53.2401C441.8 53.4901 441.59 53.71 441.34 53.71H436.87C431.76 53.71 429 51.24 429 45.89V28.16H429.01Z',
    ],
    [
        'nonzero',
        'M475.07 53.2401C475.07 53.4901 474.86 53.7101 474.61 53.7101H470.02C469.78 53.7101 469.56 53.4901 469.56 53.2401V33.1401C469.56 28.1701 467.39 25.5101 463.01 25.5101C458.39 25.5101 453.95 28.4501 453.95 35.4801V53.2401C453.95 53.4901 453.74 53.7101 453.49 53.7101H448.9C448.66 53.7101 448.44 53.4901 448.44 53.2401V10.0901C448.44 9.84012 448.65 9.62012 448.9 9.62012H453.49C453.74 9.62012 453.95 9.84012 453.95 10.0901V22.2201C453.95 23.1001 454.62 23.7501 455.54 23.7501C456.98 23.7501 458.82 20.8701 464.05 20.8701C471.03 20.8701 475.07 25.4301 475.07 32.3801V53.2301V53.2401Z',
    ],
    [
        'evenodd',
        'M27.92 50.23H55.89C56.98 50.23 57.86 49.34 57.86 48.24V44.58C57.86 43.49 56.98 42.59 55.89 42.59H27.92C26.83 42.59 25.95 41.7 25.95 40.6V37.48C25.95 36.38 25.07 35.49 23.98 35.49H1.97C0.88 35.49 0 36.38 0 37.48V41.14C0 42.24 0.88 43.13 1.97 43.13H23.44C24.53 43.13 25.41 44.02 25.41 45.12V47.71C25.41 48.81 24.53 49.7 23.44 49.7H11.43C10.34 49.7 9.46 50.59 9.46 51.69V55.35C9.46 56.44 10.34 57.34 11.43 57.34H23.44C24.53 57.34 25.41 58.23 25.41 59.33V62.45C25.41 63.55 26.29 64.44 27.38 64.44H55.88C56.97 64.44 57.85 63.55 57.85 62.45V58.79C57.85 57.69 56.97 56.8 55.88 56.8H27.91C26.82 56.8 25.94 55.91 25.94 54.81V52.22C25.94 51.13 26.82 50.23 27.91 50.23H27.92Z',
    ],
    [
        'evenodd',
        'M27.92 7.63H55.89C56.98 7.63 57.86 6.74 57.86 5.64V1.99C57.86 0.9 56.98 0 55.89 0H27.39C26.3 0 25.42 0.89 25.42 1.99V5.11C25.42 6.2 24.54 7.1 23.45 7.1H11.44C10.35 7.1 9.47 7.99 9.47 9.09V12.75C9.47 13.85 10.35 14.74 11.44 14.74H23.45C24.54 14.74 25.42 15.63 25.42 16.73V19.32C25.42 20.41 24.54 21.31 23.45 21.31H1.97C0.88 21.31 0 22.2 0 23.3V26.96C0 28.05 0.88 28.95 1.97 28.95H23.98C25.07 28.95 25.95 28.06 25.95 26.96V23.84C25.95 22.75 26.83 21.85 27.92 21.85H55.89C56.98 21.85 57.86 20.96 57.86 19.86V16.2C57.86 15.11 56.98 14.21 55.89 14.21H27.92C26.83 14.21 25.95 13.32 25.95 12.22V9.63C25.95 8.54 26.83 7.64 27.92 7.64V7.63Z',
    ],
];

/**
 * The Confido Health logo as a lit neon sign: ivory tubes (the reversed logo
 * colour) in a Solar Amber halo, drawn once onto a canvas. The room has no
 * bloom pass, so the halo is painted in and the plane blends additively over
 * the wall. Faces +Z; `width` is in room units, the plane is a quarter as tall.
 */
export function confidoNeon(width = 8000) {
    const canvas = document.createElement('canvas');
    canvas.width = 2048;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;
    const scale = 1760 / 476;
    ctx.translate((2048 - 476 * scale) / 2, (512 - 65 * scale) / 2);
    ctx.scale(scale, scale);
    const logo = CONFIDO_LOGO.map(
        ([rule, d]) => [rule, new Path2D(d)] as const,
    );
    // Blur is in canvas pixels (it ignores the scale above).
    for (const [color, blur] of [
        ['#ffa500', 90],
        ['#ffa500', 36],
        ['#f8f6f1', 10],
    ] as const) {
        ctx.fillStyle = ctx.shadowColor = color;
        ctx.shadowBlur = blur;
        for (const [rule, path] of logo) ctx.fill(path, rule);
    }
    const map = new THREE.CanvasTexture(canvas);
    map.encoding = THREE.sRGBEncoding;
    map.userData.still = true;
    const sign = new THREE.Mesh(
        new THREE.PlaneGeometry(width, width / 4),
        new THREE.MeshBasicMaterial({
            map,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            toneMapped: false,
        }),
    );
    sign.name = 'Confido Health neon sign';
    return sign;
}
