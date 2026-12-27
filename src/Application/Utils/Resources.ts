import * as THREE from 'three';
import {
    GLTF,
    GLTFLoader,
    GLTFParser,
} from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import Application from '../Application';
import UIEventBus from '../UI/EventBus';
import { blueprintUrl } from '../UI/blueprint';
import EventEmitter from './EventEmitter';
import Loading from './Loading';
import { dequantize } from './Dequantize';
import assetUrl from './assetUrl';

export default class Resources extends EventEmitter {
    sources: Resource[];
    // Not sure about this one
    items: {
        texture: { [name: string]: LoadedTexture };
        cubeTexture: { [name: string]: LoadedCubeTexture };
        gltfModel: { [name: string]: LoadedModel };
    };
    toLoad: number;
    loaded: number;
    failed = false;
    loaders: {
        gltfLoader: GLTFLoader;
        textureLoader: THREE.TextureLoader;
        cubeTextureLoader: THREE.CubeTextureLoader;
    };
    application: Application;
    loading: Loading;
    /** Lazy textures by name, fetched only once something asks for them. */
    lazySources = new Map<string, TextureResource>();
    wanted = new Set<string>();
    fillReady = false;

    constructor(sources: Resource[]) {
        super();

        this.sources = sources;

        this.items = { texture: {}, cubeTexture: {}, gltfModel: {} };
        this.toLoad = this.sources.length;
        this.loaded = 0;
        this.application = new Application();
        this.loading = this.application.loading;

        this.setLoaders();
        // The loading screen's blueprint first: started together, the
        // ~4 MB of models share the connection with it and it shows last
        // (Lighthouse's throttled-phone largest paint: 25 s → 3 s).
        // Once it has painted, the models have the line to themselves. A
        // tab nobody sees never paints, even one that says it is visible,
        // so neither the frame nor the image is waited for without a limit.
        let started = false;
        const start = () => {
            if (started) return;
            started = true;
            this.startLoading();
        };
        setTimeout(start, 4000);
        const blueprint = new Image();
        blueprint.src = blueprintUrl();
        void blueprint
            .decode()
            .catch(() => undefined)
            .then(() => {
                // The second frame: by then the first is on the screen.
                requestAnimationFrame(() => requestAnimationFrame(start));
                setTimeout(start, 1500);
            });
    }

    setLoaders() {
        this.loaders = {
            gltfLoader: new GLTFLoader()
                .setMeshoptDecoder(MeshoptDecoder)
                .register(releaseBitmaps),
            textureLoader: new THREE.TextureLoader(),
            cubeTextureLoader: new THREE.CubeTextureLoader(),
        };
        // three.js (r137) reports nothing when a download is cut half way,
        // and the loading screen would wait for ever: fetch the file here.
        const { gltfLoader } = this.loaders;
        gltfLoader.load = (url, done, _progress, failed) =>
            void fetch(url)
                .then((response) => {
                    if (!response.ok) throw new Error(`${response.status}`);
                    return response.arrayBuffer();
                })
                .then((file) => gltfLoader.parse(file, '', done, failed))
                .catch(failed);
    }

    startLoading() {
        this.lazySources ??= new Map();
        this.wanted ??= new Set();
        const { tier, device } = this.application?.quality ?? {};
        const low = tier === 'low';
        // Phones have neither the pixels nor the memory, nor the time.
        const phone = !!device?.touch && device.screen < 700;
        // Load each source
        for (const source of this.sources) {
            if (
                source.type === 'texture' &&
                (source.lazy || (source.later && phone))
            ) {
                // Materials keep this exact object; its image is swapped in later.
                const placeholder = new THREE.Texture(this.swatch());
                placeholder.encoding = THREE.sRGBEncoding;
                placeholder.needsUpdate = true;
                this.lazySources.set(source.name, {
                    ...source,
                    path: pathFor(source, low, phone),
                });
                if (!source.lazy) this.wanted.add(source.name);
                this.sourceLoaded(source, placeholder);
            } else if (source.type === 'gltfModel') {
                this.request(
                    this.loaders.gltfLoader,
                    source,
                    source.path,
                    (file) => {
                        // Models ship Meshopt-quantized (scripts/
                        // optimize-models.mjs); raycasts, bounds and the
                        // floor plan need plain floats (Utils/Dequantize.ts).
                        dequantize(file.scene);
                        // glTF colours are linear already (World.ts).
                        file.scene.traverse((part) => {
                            const { material } = part as THREE.Mesh;
                            for (const m of [material ?? []].flat()) {
                                m.userData.linearColor = true;
                                // Solid things need no inside, nor a second
                                // set of shaders for it. The scanned chairs
                                // have thin parts seen from both sides.
                                if (source.name !== 'scans' && !m.alphaTest)
                                    m.side = THREE.FrontSide;
                            }
                        });
                        // It holds the whole file: 15 MB over all models.
                        (file as { parser?: unknown }).parser = undefined;
                        this.sourceLoaded(source, file);
                    },
                );
            } else if (source.type === 'texture') {
                this.request(
                    this.loaders.textureLoader,
                    source,
                    pathFor(source, low, phone),
                    (file) => {
                        file.encoding = THREE.sRGBEncoding;
                        this.sourceLoaded(source, file);
                    },
                );
            } else if (source.type === 'cubeTexture') {
                this.loaders.cubeTextureLoader.load(
                    source.path,
                    (file) => {
                        this.sourceLoaded(source, file);
                    },
                    undefined,
                    () => this.sourceFailed(source),
                );
            }
        }
        // Album art streams in once the room is usable, and only the art
        // something shows (the sleeves in the room, the record on the
        // turntable): the other albums' covers load when they play.
        const fill = () => {
            this.fillReady = true;
            this.wanted.forEach((name) => this.fetchLazy(name));
        };
        if (this.loaded === this.toLoad) setTimeout(fill);
        else this.on('ready', fill);
    }

    /** Load a file; one dropped request is made again before it counts. */
    request<T>(
        loader: {
            load(
                url: string,
                done: (file: T) => void,
                progress: undefined,
                failed: () => void,
            ): unknown;
        },
        source: Resource,
        path: string,
        done: (file: T) => void,
    ) {
        const attempt = (last: boolean) => {
            // An error in `done` is ours, not the network's: no second try.
            let arrived = false;
            loader.load(
                assetUrl(path),
                (file) => {
                    arrived = true;
                    done(file);
                },
                undefined,
                () => {
                    if (last || arrived) this.sourceFailed(source);
                    else setTimeout(attempt, 1000, true);
                },
            );
        };
        attempt(false);
    }

    /** Ask for a lazy texture's real image (once); a failure keeps the swatch. */
    want(name: string) {
        if (this.wanted.has(name) || !this.lazySources.has(name)) return;
        this.wanted.add(name);
        if (this.fillReady) this.fetchLazy(name);
    }

    fetchLazy(name: string) {
        const source = this.lazySources.get(name);
        if (!source) return;
        new THREE.ImageLoader().load(assetUrl(source.path), (image) => {
            // Decode off the main thread before the upload where supported.
            const ready = image.decode ? image.decode() : Promise.resolve();
            void ready
                .catch(() => undefined)
                .then(() => {
                    const texture = this.items.texture[source.name];
                    // WebGL2 storage is immutable at 1×1: free it so the
                    // real size is allocated on the next upload.
                    texture.dispose();
                    texture.image = image;
                    texture.needsUpdate = true;
                });
        });
    }

    swatch() {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 1;
        const context = canvas.getContext('2d');
        if (context) {
            context.fillStyle = '#202124';
            context.fillRect(0, 0, 1, 1);
        }
        return canvas;
    }

    sourceFailed(source: Resource) {
        if (source.type === 'texture' && source.optional) {
            const fallback = new THREE.DataTexture(
                new Uint8Array([32, 33, 36, 255]),
                1,
                1,
            );
            fallback.encoding = THREE.sRGBEncoding;
            fallback.needsUpdate = true;
            this.sourceLoaded(source, fallback);
        } else {
            this.failed = true;
            UIEventBus.dispatch('resourceError', {});
        }
    }

    sourceLoaded(source: Resource, file: LoadedResource) {
        this.items[source.type][source.name] = file;

        this.loaded++;

        this.loading.trigger('loadedSource', [
            source.name,
            this.loaded,
            this.toLoad,
        ]);

        if (this.loaded === this.toLoad) {
            this.trigger('ready');
        }
    }
}

/** The full picture, or the smaller one a small device asks for. */
const pathFor = (source: TextureResource, low: boolean, phone: boolean) =>
    source.path.replace(
        '.webp',
        source.small && (low || (phone && source.far))
            ? '-512.webp'
            : source.half && (low || phone)
              ? '-half.webp'
              : '.webp',
    );

/**
 * Chrome keeps every model's pictures decoded in memory (78 MB) beside the
 * GPU's copy. Once one is uploaded, an <img> of the same file, not decoded,
 * takes its place: enough for three.js to upload it again after a lost
 * context. Safari and Firefox load an <img> in the first place.
 */
export function releaseBitmaps(parser: GLTFParser) {
    const stills = new WeakMap<ImageBitmap, HTMLImageElement>();
    const loader = parser.textureLoader as THREE.ImageBitmapLoader;
    if (loader.isImageBitmapLoader) {
        const load = loader.load;
        loader.load = (url, done, progress, failed) => {
            const still = new Image();
            const settled = new Promise((resolve) => {
                still.onload = still.onerror = resolve;
            });
            still.src = url;
            // GLTFLoader revokes the URL after `done`: have both by then.
            const both = (bitmap: ImageBitmap) =>
                void settled.then(() => {
                    if (still.naturalWidth) stills.set(bitmap, still);
                    done?.(bitmap);
                });
            return load.call(loader, url, both, progress, failed);
        };
    }
    return {
        name: 'releaseBitmaps',
        afterRoot(result: GLTF) {
            for (const texture of result.parser.associations.keys()) {
                if (!(texture instanceof THREE.Texture)) continue;
                const bitmap = texture.image;
                const still = stills.get(bitmap);
                if (!still) continue;
                texture.onUpdate = () => {
                    // Already swapped, or shrunk for a phone (World.ts).
                    if (texture.image !== bitmap) return;
                    texture.image = still;
                    bitmap.close();
                };
            }
            return null;
        },
    };
}
