import { ALBUMS } from './Audio/AlbumAudio';

const sources: Resource[] = [
    ...Object.keys(ALBUMS).flatMap((slug): Resource[] => [
        {
            name: `poster_${slug}`,
            type: 'texture',
            path: `room/albums/${slug}.webp`,
            optional: true,
            lazy: true,
        },
        {
            name: `${slug}Vinyl`,
            type: 'texture',
            path: `room/${slug}-vinyl.webp`,
            optional: true,
            lazy: true,
        },
    ]),
    {
        name: 'messiJersey',
        type: 'texture',
        path: 'room/messi-10.webp',
        small: true,
    },
    {
        name: 'argentinaJersey',
        type: 'texture',
        path: 'room/argentina-messi-10.webp',
        small: true,
    },
    {
        name: 'graduationRug',
        type: 'texture',
        path: 'room/graduation-rug.webp',
        small: true,
    },
    { name: 'barcaCrest', type: 'texture', path: 'room/fc-barcelona.svg' },
    // The room's traced light (World/BakedLight.ts).
    {
        name: 'lightRoom',
        type: 'texture',
        path: 'room/light-room.webp',
        optional: true,
        half: true,
    },
    {
        name: 'lightThings',
        type: 'texture',
        path: 'room/light-things.webp',
        optional: true,
    },
    // The view from the window (World/WindowView.ts, scripts/view).
    ...['color', 'suns', 'night', 'depth', 'clouds'].map(
        (name): Resource => ({
            name: `view${name[0].toUpperCase()}${name.slice(1)}`,
            type: 'texture',
            path: `room/view-${name}.webp`,
            optional: true,
            half: name !== 'clouds',
            later: true,
        }),
    ),
    {
        name: 'floorboards',
        type: 'texture',
        path: 'room/floor-oak.webp',
        optional: true,
        small: true,
    },
    // Scanned wood, cloth and leather (scripts/assets/textures.py).
    ...[
        'books-color',
        'walnut-color',
        'walnut-normal',
        'boards-normal',
        'plaster-normal',
        'limewash',
        'oak-color',
        'oak-normal',
        'jute-color',
        'jute-normal',
        'soil-color',
        'soil-normal',
        'foliage-color',
        'foliage-normal',
        'leather-color',
        'leather-normal',
        'linen-color',
        'linen-normal',
        'wool-color',
        'wool-normal',
        'teddy-color',
        'teddy-normal',
        'terry-color',
        'terry-normal',
    ].map(
        (name): Resource => ({
            name,
            type: 'texture',
            path: `room/materials/${name}.webp`,
            optional: true,
            // Spines and leaves: a phone never comes close enough.
            far: /^(books|foliage-color)/.test(name),
            // The others are 512 px already, or fine as they are.
            small: /^(books|walnut-color|boards|oak-color|foliage-color)/.test(
                name,
            ),
        }),
    ),
    // Everything built for the room (scripts/assets), and three scans.
    {
        name: 'furniture',
        type: 'gltfModel',
        path: 'models/Room/furniture.glb',
    },
    { name: 'scans', type: 'gltfModel', path: 'models/Room/scans.glb' },
    {
        name: 'macbookModel',
        type: 'gltfModel',
        path: 'models/MacBook/macbook-pro-m3.glb',
    },
    { name: 'beguModel', type: 'gltfModel', path: 'models/Begu/husky.glb' },
    { name: 'duneModel', type: 'gltfModel', path: 'models/Dune/dune-sofa.glb' },
    {
        name: 'loungeProps',
        type: 'gltfModel',
        path: 'models/Lounge/lounge-props.glb',
    },
    {
        name: 'spezialModel',
        type: 'gltfModel',
        path: 'models/Spezial/spezial-night-indigo.glb',
    },
    {
        name: 'roomProps',
        type: 'gltfModel',
        path: 'models/Room/room-props.glb',
    },
    { name: 'ps5Model', type: 'gltfModel', path: 'models/PS5/ps5.glb' },
    {
        name: 'footballModel',
        type: 'gltfModel',
        path: 'models/Football/brazuca.glb',
    },
    {
        name: 'dualSenseModel',
        type: 'gltfModel',
        path: 'models/PS5/dualsense.glb',
    },
];

export default sources;
