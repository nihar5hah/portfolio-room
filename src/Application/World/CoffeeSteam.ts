import * as THREE from 'three';
import Application from '../Application';
import Resources from '../Utils/Resources';
import Time from '../Utils/Time';

// @ts-ignore
import fragmentShader from '../Shaders/coffee/fragment.glsl';
// @ts-ignore
import vertexShader from '../Shaders/coffee/vertex.glsl';

export default class CoffeeSteam {
    model: any;
    application: Application;
    resources: Resources;
    scene: THREE.Scene;
    time: Time;

    constructor() {
        this.application = new Application();
        this.resources = this.application.resources;
        this.scene = this.application.scene;
        this.time = this.application.time;

        this.setModel();
    }

    setModel() {
        this.model = {};

        this.model.color = '#c9c9c9';

        // Material
        this.model.material = new THREE.ShaderMaterial({
            transparent: true,
            depthWrite: false,
            vertexShader,
            fragmentShader,
            uniforms: {
                uTime: { value: 0 },
                uTimeFrequency: { value: 0.001 },
                uUvFrequency: { value: new THREE.Vector2(3, 5) },
                uColor: { value: new THREE.Color(this.model.color) },
            },
        });

        this.model.mesh = new THREE.Mesh(
            new THREE.PlaneGeometry(280, 700),
            this.model.material,
        );

        // Out of the mug, wherever that stands.
        const mug = this.scene.getObjectByName('Desk mug');
        if (mug) this.model.mesh.position.copy(mug.position);
        this.model.mesh.position.y += 642;

        this.scene.add(this.model.mesh);
    }

    update() {
        if (!this.application.reducedMotion.matches)
            this.model.material.uniforms.uTime.value = this.time.elapsed;
        // Steam only shows where light catches it.
        const asleep = this.application.world?.environment?.sleep ?? 0;
        this.model.material.uniforms.uColor.value
            .set(this.model.color)
            .multiplyScalar(1 - 0.92 * asleep);
    }
}
