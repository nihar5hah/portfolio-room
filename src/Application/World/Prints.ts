import * as THREE from 'three';
import { DUNE_AT, PIT } from './Layout';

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
        ctx.fillStyle = '#ece6d8';
        ctx.fillRect(0, 0, 728, 1000);
        // Ten metres and a bit across the sheet, the TV wall at the foot.
        const k = 560 / 36000;
        const X = (x: number) => 364 + x * k;
        const Y = (z: number) => 250 + (z + 6500) * k;
        ctx.strokeStyle = ctx.fillStyle = '#2c3140';
        ctx.lineJoin = 'miter';
        const box = (
            x: number,
            z: number,
            w: number,
            d: number,
            line = 1.6,
        ) => {
            ctx.lineWidth = line;
            ctx.strokeRect(X(x - w / 2), Y(z - d / 2), w * k, d * k);
        };
        const ring = (x: number, z: number, r: number, line = 1.4) => {
            ctx.lineWidth = line;
            ctx.beginPath();
            ctx.arc(X(x), Y(z), r * k, 0, Math.PI * 2);
            ctx.stroke();
        };
        box(0, 6000, 36600, 25600, 7);
        // Openings: the window on the left, the door on the right.
        ctx.fillStyle = '#ece6d8';
        ctx.fillRect(X(-18900), Y(2750), 1500 * k, 6900 * k);
        ctx.fillRect(X(17400), Y(10900), 1500 * k, 3000 * k);
        ctx.fillStyle = '#2c3140';
        box(-18300, 6200, 500, 6900, 1.2);
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(X(18000), Y(13900));
        ctx.lineTo(X(15000), Y(13900));
        ctx.arc(X(18000), Y(13900), 3000 * k, Math.PI, Math.PI * 1.5);
        ctx.stroke();
        box(-550, -4430, 6300, 2920); // desk
        ring(1300, -1450, 900);
        box(-7850, -5840, 4000, 1100); // bookcase
        box(-13250, -5560, 5600, 1750); // records
        ring(-12150, -5480, 500);
        box(13700, -5440, 5346, 1980); // wardrobe
        ring(7750, -4250, 1500);
        ring(5900, -4750, 720);
        ring(9750, -5350, 430);
        box(14237, 5520, 7326, 6435); // bed
        box(17000, 5520, 1500, 5600, 1);
        for (const z of [1420, 9620]) box(17150, z, 1518, 1518);
        box(-17150, 6200, 1584, 6400); // window seat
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
        box(0, 17100, 11000, 1750);
        ring(-9290, 13750, 1700);
        ring(9600, 13750, 1600);
        ring(-15700, 12700, 900);
        ctx.font = '500 17px -apple-system, "Helvetica Neue", sans-serif';
        ctx.fillText('Bengaluru', 84, 760);
        ctx.fillStyle = '#6d7180';
        ctx.font = '400 13px -apple-system, "Helvetica Neue", sans-serif';
        ctx.fillText('Ground plan, 1:50', 84, 782);
    });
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
