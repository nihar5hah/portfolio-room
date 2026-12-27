type Resource = TextureResource | CubeTextureResource | ModelResource;

declare interface StyleSheetCSS {
    [key: string]: React.CSSProperties;
}

type TextureResource = {
    name: string;
    type: 'texture';
    path: string;
    optional?: boolean;
    /** Placeholder at once, real image after the room is ready: never blocks Enter. */
    lazy?: boolean;
    /** Has a 512 px copy, `-512.webp`, for the low tier (scripts/small-textures.sh). */
    small?: boolean;
    /** Has a smaller copy, `-half.webp`, for phones and the low tier (scripts/view, scripts/half-light.py). */
    half?: boolean;
    /** Never seen close by on a phone: it takes the 512 px copy too. */
    far?: boolean;
    /** Out of a phone's first sight: there it comes once the room is up. */
    later?: boolean;
};

type CubeTextureResource = {
    name: string;
    type: 'cubeTexture';
    path: string[];
};

type ModelResource = {
    name: string;
    type: 'gltfModel';
    path: string;
};

type EnclosingPlane = {
    size: THREE.Vector2;
    position: THREE.Vector3;
    rotation: THREE.Euler;
};

type CameraKeyframe = {
    position: THREE.Vector3;
    focalPoint: THREE.Vector3;
};

type LoadedResource = LoadedTexture | LoadedCubeTexture | LoadedModel;

type LoadedTexture = THREE.Texture;

type LoadedModel = import('three/examples/jsm/loaders/GLTFLoader').GLTF;

type LoadedCubeTexture = THREE.CubeTexture;

type ResourceType = 'texture' | 'cubeTexture' | 'gltfModel';
