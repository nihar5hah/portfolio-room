# Lived-in lounge

The floor around the pit's TV end is furnished in `src/Application/World/Lounge.ts`
(`furnishLounge`, called from `Environment.ts` after the Dune is built). The aim is
a room someone actually watches matches in: nothing on a grid, nothing mirrored
across the TV axis, every angle a little off, and the everyday mess left out.

## What is there

Window side:

- **Blue bean bag**, dragged close to the pit and twisted off the screen.
- **Side table**, set a little crooked, with a half-drunk coffee and the
  succulent (Poly Haven); a stack of hardbacks on its lower shelf. A light
  bar stands in the corner behind it, shining at the wall.

Bed side, on the jute rug:

- **Burgundy bean bag**, turned in toward the sofa, with a cushion sunk in
  its seat, and a drum table beside it.

By the door, a pair of **adidas Handball Spezials** in Night Indigo, kicked off
in front of the entry bench.

On the Dune, three cushions and a grey throw lie where they fell: they were
simulated on that very sofa (`scripts/assets/pieces/pit_soft.py`), so make them
again if it changes.

## How it is built

- The bean bags, tables and mugs are Blender models
  (`scripts/assets/pieces/lounge.py`, `reading.py`, `desk_props.py`), in the
  materials of `scripts/assets/materials.json`.
- `rest(object, supports, …)`: drops an object until its footprint touches the
  highest surface below; with `soft`, until its middle settles into a cushion.
  Mugs, plants, books, pillows and shoes are all placed this way.
- The Spezials are a CC BY 4.0 photoscan (Tigertigertiger, Sketchfab) of the red
  and gum colourway. Its base-colour texture was recoloured to Night Indigo /
  Cream White (IF7087): each texel is classed softly as suede, white leather,
  gum or gold by hue and saturation, laces, tongue label, heel tab and lining are
  told apart by their 3D position on the shoe, and each class is re-tinted in
  linear light to the colour measured from the IF7087 product photo, keeping
  the scan's brightness variation (nap, creases, stitching, serrations). The
  scan is a right shoe; the left is it mirrored, lying on its outer side so the
  mirrored lettering faces the floor. The scan's outsole was captured as a
  blotchy, half-lit patch, so the downward-facing texels below 12 mm are
  repainted as dark rubber with a herringbone tread and pivot circle, with a
  flat normal and even occlusion there. `static/models/Spezial/spezial-night-indigo.glb`
  (690 KB): welded, simplified to ~11k triangles, 1024 px WebP textures.

## Assets

`static/models/Lounge/lounge-props.glb` holds Poly Haven's Potted Plant 04 (CC0;
credits in the Credits app and `static/licenses/models.txt`), 122 KB, with
textures of 256 px. `scripts/room-props.mjs` took it out of a larger file.
three r137 reads the WebP textures through `EXT_texture_webp`.

## Validation

`tests/room-camera.test.mjs` loads the shipped props (geometry only, since Node
cannot decode WebP) and checks that the bags rest on the floor and face the TV
askew, not squared up or mirrored; that every lounge item is above the floor
(or on the sofa, for its pillow), inside the walls, clear of the pit, media
console, bed and doorway; and that the mug and plant stand on the side table and
the cushion sits in the bag.
