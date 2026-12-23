import * as THREE from 'three';
import type BakedLight from './BakedLight';

/** Where the room is seen from: standing in the middle of the floor. */
const EYE = new THREE.Vector3(-1500, 900, 3500);
const SIZE = 128;

/**
 * What shiny things reflect: this room, not a photo studio. A box with the
 * traced walls and floor on it and every lamp, screen and window as a plain
 * bright shape, at their real strength, is drawn into a small cube map and
 * blurred for rough surfaces. Redone only when the lighting changes.
 */
export default class RoomReflection {
    private scene = new THREE.Scene();
    private target = new THREE.WebGLCubeRenderTarget(SIZE, {
        type: THREE.HalfFloatType,
        generateMipmaps: false,
    });
    private camera = new THREE.CubeCamera(50, 60000, this.target);
    private pmrem: THREE.PMREMGenerator;
    private blurred: THREE.WebGLRenderTarget | null = null;
    private shapes: Record<string, THREE.MeshBasicMaterial> = {};

    constructor(
        private renderer: THREE.WebGLRenderer,
        baked: BakedLight,
    ) {
        this.pmrem = new THREE.PMREMGenerator(renderer);
        this.camera.position.copy(EYE);
        const shell = new THREE.Mesh(
            new THREE.BoxGeometry(36000, 13900, 25000),
            baked.shellPicture(),
        );
        shell.position.set(0, -3015 + 6950, 6000);
        this.scene.add(shell);
        const shape = (
            name: string,
            geometry: THREE.BufferGeometry,
            at: [number, number, number],
            turn = 0,
        ) => {
            this.shapes[name] ??= new THREE.MeshBasicMaterial({
                toneMapped: false,
                side: THREE.DoubleSide,
            });
            const mesh = new THREE.Mesh(geometry, this.shapes[name]);
            mesh.position.set(...at);
            mesh.rotation.y = turn;
            this.scene.add(mesh);
        };
        const pane = (w: number, h: number) => new THREE.PlaneGeometry(w, h);
        shape('window', pane(6700, 5200), [-17900, 2900, 6200], Math.PI / 2);
        shape('tv', pane(7800, 4400), [0, 1400, 18300]);
        shape('neon', pane(5400, 700), [0, 5000, 18400]);
        shape('hall', pane(2800, 1900), [17900, 5450, 12400], Math.PI / 2);
        shape(
            'floorLamp',
            new THREE.CylinderGeometry(545, 710, 870, 16),
            [9750, 1763, -5350],
        );
        // The line of light along the picture rail.
        for (const [w, x, z, turn] of [
            [35600, 0, -6350, 0],
            [35600, 0, 18350, 0],
            [24600, -17850, 6000, Math.PI / 2],
            [24600, 17850, 6000, Math.PI / 2],
        ])
            shape('cove', pane(w, 160), [x, 7050, z], turn);
    }

    compile() {
        this.renderer.compile(
            this.scene,
            this.camera.children[0] as THREE.Camera,
        );
        this.pmrem.compileCubemapShader();
    }

    /** How bright one of the shapes is; whether that is new. */
    set(name: string, color: THREE.Color, strength: number) {
        const own = this.shapes[name].color;
        const before = own.clone();
        return !own.copy(color).multiplyScalar(strength).equals(before);
    }

    /** The room as it is lit now, for `scene.environment`. */
    render() {
        const before = this.renderer.getRenderTarget();
        this.camera.update(this.renderer, this.scene);
        // The same target every time: a new texture would touch every material.
        this.blurred = this.pmrem.fromCubemap(
            this.target.texture,
            this.blurred,
        );
        this.renderer.setRenderTarget(before);
        return this.blurred.texture;
    }
}
