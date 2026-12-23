import * as THREE from 'three';

/**
 * A real mirror: the room drawn again from behind the glass. With traced
 * light the room is cheap enough to draw twice: before the room itself
 * (Renderer.ts), only while the glass is in view, only the part of the room
 * it shows, at the size it is on screen, and every other frame when nobody
 * moves. Phones draw it every third frame, moving or not, and a little past
 * the edge of the screen: that keeps them cool, and a picture of 33 ms ago is
 * a few pixels off.
 *
 * After three.js's Reflector, but stored as the screen shows it: a linear
 * target would make three.js compile every material a second time.
 */
export default class Mirror {
    readonly material: THREE.ShaderMaterial;
    private target: THREE.WebGLRenderTarget;
    private eye = new THREE.PerspectiveCamera();
    private matrix = new THREE.Matrix4();
    private frame = 0;
    /** The glass ran past the last picture, right beside the visitor. */
    private cut = false;

    constructor(
        private glass: THREE.Mesh,
        private renderer: THREE.WebGLRenderer,
        /** Phones, and what starts on the low tier: fewer pixels and frames. */
        private small: boolean,
        smooth: boolean,
    ) {
        const [width, height] = small ? [256, 512] : [512, 1024];
        const options = {
            generateMipmaps: false,
            stencilBuffer: true, // Begu's shadow keeps off his paws
        };
        // Smoothed as the canvas is: a mirror full of stair-steps gives
        // itself away, and the GPU can use the same pipelines for both.
        this.target = smooth
            ? Object.assign(
                  new THREE.WebGLMultisampleRenderTarget(
                      width,
                      height,
                      options,
                  ),
                  { samples: 4 },
              )
            : new THREE.WebGLRenderTarget(width, height, options);
        this.target.texture.encoding = renderer.outputEncoding;
        (this.target as { isXRRenderTarget?: boolean }).isXRRenderTarget = true;
        this.material = new THREE.ShaderMaterial({
            toneMapped: false,
            uniforms: {
                view: { value: this.target.texture },
                matrix: { value: this.matrix },
            },
            vertexShader: /* glsl */ `
                uniform mat4 matrix;
                varying vec4 at;
                varying vec2 spot;
                void main() {
                    at = matrix * vec4(position, 1.0);
                    spot = uv;
                    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                }`,
            fragmentShader: /* glsl */ `
                uniform sampler2D view;
                varying vec4 at;
                varying vec2 spot;
                void main() {
                    // Silver takes a little of the light, and a ground edge
                    // catches some.
                    vec2 rim = min(spot, 1.0 - spot) * vec2(0.552, 1.772);
                    float edge = 1.0 - smoothstep(0.004, 0.006, min(rim.x, rim.y));
                    vec3 seen = texture2DProj(view, at).rgb * vec3(0.9, 0.925, 0.92);
                    gl_FragColor = vec4(seen + edge * 0.05, 1.0);
                }`,
        });
        glass.material = this.material;
    }

    /** What the glass shows this visitor; their camera's matrices are set. */
    draw(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
        const { glass, renderer } = this;
        const moved = this.moved(camera);
        this.frustum.setFromProjectionMatrix(this.seen);
        if (!this.frustum.intersectsObject(glass)) {
            // Drawn at once when it comes back into view.
            this.frame = 0;
            return;
        }
        const from = new THREE.Vector3().setFromMatrixPosition(
            camera.matrixWorld,
        );
        // Glass that runs past its picture has none yet of what comes into
        // view next.
        const rest = !moved || (this.small && !this.cut);
        if (this.frame++ % (this.small ? 3 : 2) && rest) return;
        const at = new THREE.Vector3().setFromMatrixPosition(glass.matrixWorld);
        const normal = new THREE.Vector3(0, 0, 1).transformDirection(
            glass.matrixWorld,
        );
        const view = at.clone().sub(from);
        if (view.dot(normal) > 0) return;
        const { eye } = this;
        // The visitor, reflected.
        view.reflect(normal).negate().add(at);
        const ahead = new THREE.Vector3(0, 0, -1)
            .transformDirection(camera.matrixWorld)
            .add(from);
        const target = at.clone().sub(ahead).reflect(normal).negate().add(at);
        eye.position.copy(view);
        eye.up
            .set(0, 1, 0)
            .transformDirection(camera.matrixWorld)
            .reflect(normal);
        eye.lookAt(target);
        eye.updateMatrixWorld();
        eye.projectionMatrix.copy(camera.projectionMatrix);
        // As many pixels as the glass covers on screen, up to all there are.
        const { width, height, viewport } = this.target;
        const share = this.crop(glass, eye);
        const screen = renderer.getDrawingBufferSize(new THREE.Vector2());
        viewport.z = Math.min(width, Math.ceil(share.x * screen.x));
        viewport.w = Math.min(height, Math.ceil(share.y * screen.y));
        const u = viewport.z / width / 2,
            v = viewport.w / height / 2;
        this.matrix
            .set(u, 0, 0, u, 0, v, 0, v, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
            .multiply(eye.projectionMatrix)
            .multiply(eye.matrixWorldInverse)
            .multiply(glass.matrixWorld);
        // Nothing behind the glass gets into the picture (Lengyel's oblique
        // near plane).
        const plane = new THREE.Plane()
            .setFromNormalAndCoplanarPoint(normal, at)
            .applyMatrix4(eye.matrixWorldInverse);
        const clip = new THREE.Vector4(
            plane.normal.x,
            plane.normal.y,
            plane.normal.z,
            plane.constant,
        );
        const p = eye.projectionMatrix.elements;
        const q = new THREE.Vector4(
            (Math.sign(clip.x) + p[8]) / p[0],
            (Math.sign(clip.y) + p[9]) / p[5],
            -1,
            (1 + p[10]) / p[14],
        );
        clip.multiplyScalar(2 / clip.dot(q));
        p[2] = clip.x;
        p[6] = clip.y;
        p[10] = clip.z + 1;
        p[14] = clip.w;
        this.picture(scene, eye);
    }

    /** The room into the mirror's picture, all but the glass itself. */
    picture(scene: THREE.Scene, eye: THREE.Camera) {
        const { glass, renderer } = this;
        const before = renderer.getRenderTarget();
        const { autoUpdate, needsUpdate } = renderer.shadowMap;
        renderer.shadowMap.autoUpdate = renderer.shadowMap.needsUpdate = false;
        glass.visible = false;
        try {
            renderer.setRenderTarget(this.target);
            renderer.render(scene, eye);
        } finally {
            renderer.setRenderTarget(before);
            glass.visible = true;
            renderer.shadowMap.autoUpdate = autoUpdate;
            renderer.shadowMap.needsUpdate = needsUpdate;
        }
    }

    /**
     * Narrow the view to the glass, so its picture is all glass. Returns the
     * share of the screen that is.
     */
    private crop(glass: THREE.Mesh, eye: THREE.PerspectiveCamera) {
        const share = new THREE.Vector2(1, 1);
        this.cut = true;
        const toScreen = eye.projectionMatrix
            .clone()
            .multiply(eye.matrixWorldInverse)
            .multiply(glass.matrixWorld);
        const { position } = glass.geometry.attributes;
        const lo = new THREE.Vector2(1, 1),
            hi = new THREE.Vector2(-1, -1);
        const corner = new THREE.Vector4();
        for (let i = 0; i < position.count; i++) {
            corner
                .set(position.getX(i), position.getY(i), position.getZ(i), 1)
                .applyMatrix4(toScreen);
            // Beside the visitor: the glass runs off the screen.
            if (corner.w <= 0) return share;
            const spot = new THREE.Vector2(corner.x, corner.y).divideScalar(
                corner.w,
            );
            lo.min(spot);
            hi.max(spot);
        }
        // How far past the screen's edge a phone draws, to be ahead of it.
        const edge = this.small ? 1.3 : 1;
        this.cut = !this.small && Math.max(-lo.x, -lo.y, hi.x, hi.y) > 1;
        lo.clampScalar(-edge, edge);
        hi.clampScalar(-edge, edge);
        const w = hi.x - lo.x,
            h = hi.y - lo.y;
        if (w < 1e-3 || h < 1e-3) return share;
        eye.projectionMatrix.premultiply(
            // prettier-ignore
            new THREE.Matrix4().set(
                2 / w, 0, 0, -(hi.x + lo.x) / w,
                0, 2 / h, 0, -(hi.y + lo.y) / h,
                0, 0, 1, 0,
                0, 0, 0, 1,
            ),
        );
        return share.set(w / 2, h / 2);
    }

    private frustum = new THREE.Frustum();
    private seen = new THREE.Matrix4();
    private last = new THREE.Matrix4();
    /** Has the visitor's view changed since the last picture? */
    private moved(camera: THREE.Camera) {
        this.seen.multiplyMatrices(
            camera.projectionMatrix,
            camera.matrixWorldInverse,
        );
        if (this.seen.equals(this.last)) return false;
        this.last.copy(this.seen);
        return true;
    }
}
