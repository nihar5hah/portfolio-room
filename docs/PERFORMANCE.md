# Performance

How the room and the desktop in the Mac stay smooth, from a gaming desktop
down to a budget Android phone. Measured on the previous build (`d322087`)
and this one, same machine, same camera views, night (`?time=21:00`).

## What the audit found

| Problem | Where | Cost |
| --- | --- | --- |
| 462–561 draw calls, each drawn again in the shadow pass | hundreds of separate boxes and cylinders (slats, shelves, speaker parts, record grooves) | CPU time per frame, worst on phones |
| Shadow map (2048², 551 draw calls, 530k triangles) redrawn 20 times a second, always | `Renderer.update` | a second render of the room every third frame |
| 12 lights in every lit shader, even at zero intensity | lamps, strips, picture lights, TV glow | per-pixel cost everywhere |
| A second full-screen WebGL canvas for 4.5% film grain, blended with `mix-blend-mode` | `Renderer` overlay | a whole extra context and composite |
| 4096² baked textures downloaded and decoded for nothing: every part of `environment.glb` was hidden, and `decor.glb` only showed a mug | `Environment`, `Decor` | ~1.7 MB download, ~180 MB of decoded image and GPU memory |
| All album covers and vinyl labels for every album fetched after load | `Resources` | several MB nobody sees |
| Ambience and effect sounds preloaded while sound is off | `AudioManager` | ~0.9 MB |
| The desktop app loaded in the Mac's iframe at start-up, even on phones (which open `/desktop/` directly) | `MonitorScreen` | 540 KB JS, a 954 KB wallpaper, icons, React mounting during the intro |
| Uncompressed, unsimplified models (12 MB): 112k-triangle MacBook, 49k triangles of controllers, 56k of plant leaves | `static/models` | load time, memory, triangles |
| No compression from the server; code compiled to ES5; no shared chunks; CSS not minified | `server/index.mjs`, `bundler/` | 1.6 MB of JS over the wire |
| Hover raycast on every mouse event; per-frame style writes on the Mac's screen | `Interactables`, `MonitorScreen` | main-thread work |
| Desktop app: no code splitting, framer-motion for one game, full-size images, blur on phones, re-render on every click | `desktop/` | see below |

## Before → after

| | Before | After |
| --- | --- | --- |
| Draw calls, wide view / bed view / desk | 500 / 561 / 216 | 292 / 276 / 109 |
| Shadow pass | 551 calls, 530k tris, 20×/s always | 356 calls (high) or 276 (low), only when Begu or the ball moves (low: drawn once) |
| Lights in the shader | 12 | 12 high · 7 medium · 5 low |
| WebGL contexts | 2 | 1 |
| Texture memory (estimate) | ~407 MB | ~159 MB high, less on low |
| Models | 10.4 MB + 1.7 MB unused bakes | 4.9 MB (3.8 MB Brotli) |
| Room JS over the wire | 1,089 KB uncompressed | 227 KB Brotli (room 61 + three 129 + React 37) |
| Room page, first visit (encoded bytes) | 20.9 MB | 9.6 MB before compression of models/JS |
| Desktop JS at start-up | 540 KB / 172 KB gz | 82 KB + shared React = 71 KB gz |
| Desktop images at start-up | ~1.15 MB | ~166 KB (phones ~52 KB) |

## Second audit, on the live site

Measured on www.niharshah.me (`?debug&time=21:00`, M4 MacBook, Chrome,
1280×800 at 2×), then on this build. Frame times are CPU + GPU for one
render, synchronised with a 1-pixel read-back; compare within a row.

| Problem | Where | Cost |
| --- | --- | --- |
| Shaders compiled, textures uploaded and (on Metal: Macs, iPhones) GPU pipelines built the first time something came into view | three.js prepares only what is on screen | first look at the lounge: 5 shaders, a 456 ms freeze on an M4; the orbit start and doorway 80–95 ms |
| 4× MSAA on top of a 1.75× resolution on Retina screens | high tier | 8.3 ms a frame vs 6.8 ms at a sharper native 2× without it; ~75 MB of multisample buffers |
| Models and textures (4.4 MB) revalidated on every visit | Vercel default for unhashed files | ~35 conditional requests before a returning visitor sees the room |
| Album covers, record labels and the Messi shirt as JPEG | `room/` | 3.2 MB (11 covers load with the room) |
| 1024² colour and normal maps on a palm-sized football | `Football/brazuca.glb` | 424 KB file, 11 MB of GPU memory |
| MacBook: 60 parts, a draw call each (and again in the shadow pass) | `Computer.ts` | the most draw calls of anything in view |

| | Before | After |
| --- | --- | --- |
| New shaders when turning to the lounge / TV | 5 | 0 (all 49 compiled while loading) |
| First frame looking at the lounge, doorway, orbit start | 456 / 95 / 83 ms | 27 / 15 / 15 ms (steady state 10–13 ms) |
| Retina high tier | 1.75× + MSAA, 8.3 ms | 2× native, 6.8 ms |
| Draw calls: loading view / desk / lounge / doorway | 266 / 163 / 211 / 274 | 233 / 112 / 144 / 225 |
| MacBook draw calls | 60 | 38 |
| Returning visit: model and texture requests | ~35 revalidations | 0 (cached, `immutable`) |
| Album art + labels + shirt | 3.2 MB JPEG | 1.7 MB WebP |
| Football | 424 KB, 11 MB GPU | 229 KB, 2.8 MB GPU |

## Third pass, December 2026

Measured locally: the live version (`fd6a16d`) against this one. Lighthouse
mobile (simulated slow phone), five runs each, medians; frame times on an M4
at 2560×1600, 21:00, CPU + GPU for one render.

| | Before | After |
| --- | --- | --- |
| Lighthouse score | 42 | 74 |
| Largest paint (the loading drawing) | 25.0 s | 2.6 s |
| Main thread blocked | 9.5 s | 0.8 s |
| Frame: opening / TV wall / bed / desk | 8.4 / 7.1 / 6.4 / 6.3 ms | 6.2 / 5.6 / 4.8 / 5.6 ms |
| Shadow pass | up to 30×/s while Begu walks | once |
| Shader programs compiled for the mirror | a second copy of each | 0 |
| Blueprint on phones | 118 KB | 44 KB |

- The blueprint is painted before the models start (`Utils/Resources.ts`), with
  a time limit for tabs that never paint.
- Blankets and bean bags drape with an index of the triangles under each point
  (`Lounge.ts surfaceAt`): same shape, a fifth of the time.
- The floor and walls read traced light (docs/LIGHTING.md).
- The mirror's snapshot shares the screen's shaders.
- A 30 fps cap (iOS Low Power Mode, Energy Saver) is recognised and no longer
  drags the resolution down to 0.6×.
- The Graduation Bear downloads when he is earned.
- Only the sounds needed now are fetched; the match board polls every 20 s only
  around a live match; the room rests while the PS5 or TV view covers it.

## Fourth pass: the rebuilt room

The room was remodelled for looks: Blender furniture with scanned materials,
light traced for everything, a real mirror, fur. Measured locally against the
live version (`1027b2c`), on an M4; frame times at 2560×1600, 21:00, CPU + GPU
for one render.

| | Before | After |
| --- | --- | --- |
| First visit, no shaders cached: room ready | 10.9 s | 6.1 s |
| Longest freeze on that visit | 7.3 s | 0.9 s |
| Frame: opening / TV wall / bed / desk | 5.7 / 4.3 / 5.0 / 5.1 ms | 7.8 / 5.3 / 5.7 / 5.9 ms |
| Lighthouse mobile score (five runs each, median) | 74 | 74 |
| Largest paint / main thread blocked | 2.6 s / 0.79 s | 2.7 s / 0.84 s |
| Downloaded for the room (gzip) | 5.1 MB | 8.3 MB |
| Triangles in the opening view (high / low) | 223k / 223k | 452k / 261k |
| Lights worked out per pixel, on furniture | 12 | 0 |

- **The cold start was never measured before.** Drivers keep built shaders, so
  every test after the first looks fast. `warmUp()` now has them all built side
  by side (see Rendering). To repeat the test, make each shader unique before
  the page loads: wrap `shaderSource` and add a random constant to `main()`.
- Frames cost more: scanned relief, the room drawn again for the mirror, and
  the fur. It stays at 60 fps with half the frame to spare on an M4; slower
  machines trade resolution (the governor, below).
- See-through, two-sided materials on the MacBook were drawn twice, and their
  shaders looked up again each time, every frame. They are one-sided now.

## Fifth pass: phones and browsers

Measured locally against the live version (`c2a0334`), old and new in turns.
Phone: a real iPhone 14 Pro (Safari 27), one run each; memory on a simulated
iPhone 17 Pro. Computer: Chrome at 1920×1069 on the same
M4, high tier, 21:00, CPU + GPU for one render, medians of four runs. First
visits have no shaders cached.

| | Before | After |
| --- | --- | --- |
| Phone, first visit: longest freeze | 4.3 s | 1.2 s |
| Phone, first visit: room ready | 16.5 s | 14.0 s |
| Phone, already warm: frames a second (mean of 30 s / 75 s) | 21 | 57 |
| Phone, already warm: slowest frame | 179 ms | 43 ms |
| Phone: tier, pixel ratio, antialiasing | low, 1×, none | medium, 1.5× (warm: about 1.15×), 4× |
| Phone: memory (page + GPU) | 497 MB | 449 MB |
| Computer, first visit: longest freeze | 1.0 s | 0.15 s |
| Computer, first visit: room ready | 6.5 s | 5.2 s |
| Frame: opening / TV wall / bed / desk / mirror | 6.7 / 4.6 / 4.8 / 4.9 / 4.3 ms | 6.3 / 4.1 / 4.5 / 4.7 / 4.0 ms |
| Shader programs | 68 | 56 |
| Lighthouse mobile score (five runs each, median) | 75 | 78 |
| Largest paint / main thread blocked | 2.7 s / 0.81 s | 2.8 s / 0.67 s |

- **iPhones were on the low tier**: Safari reports 4 cores whatever the phone.
  Tiers now go by the GPU where the core count says nothing.
- The room is built in steps that let the page breathe, and the GPU pipelines
  a few at a time. One long freeze became many short ones.
- **A phone slows down as it warms.** The iPhone held 60 fps at 2× for a few
  seconds, then fell towards 30. So phones stay at 1.5×, and the mirror is
  redrawn every other frame.
- **Asking whether something hides a floating label** took 8 ms on the phone,
  five times a second: one late frame in twelve. `Utils/Occlusion.ts` now
  skips triangles by the boxful (same answers, a tenth of the work).
- A simulator draws with the Mac's GPU: it shows neither of these. The
  "first visit" trick above (a line added to every shader) must not time
  frames on an iPhone when the line can `discard`: its GPU then draws what is
  hidden, too.
- Lamp highlights and relief are about 30% of a phone's drawing time. They
  stay: without them the leather chair looks like cardboard, while 1.15×
  instead of 1.5× is hard to see.
- Not measured: Safari on a Mac, Firefox, Android.

## Sixth pass: the refurnished room

The version before (`e1be63b`) and the new one, both open in the same browser
on the same Mac and measured in turns: 21:00, 2560×1600, CPU + GPU for one
render, the quarter-way time of 72 frames (other work on the Mac only ever
adds). Begu is left out: he walks, and is in the picture or not.

| | Before | After |
| --- | --- | --- |
| Frame, high: opening | 7.4 to 9.2 ms | 6.2 to 6.6 ms |
| Frame, high: TV wall | 5.7 to 5.8 ms | 4.4 to 4.5 ms |
| Frame, high: desk | 5.9 to 6.2 ms | 4.7 to 4.8 ms |
| Frame, high: bed | 4.8 to 4.9 ms | 4.0 to 4.1 ms |
| Frame, high: mirror | 4.4 to 5.1 ms | 3.8 to 3.9 ms |
| Shader programs | 56 | 46 |
| First start, shaders unknown to the driver (two runs) | 9.4 to 9.6 s | 8.1 to 8.4 s |
| Downloaded for the room, high | 8.1 MB | 7.3 MB |
| Light of the room, GPU memory (calculated) | 8.7 MB | 17.3 MB |
| Steps on the TV wall, 21:00 (99th percentile, of 255) | 2.0 | 1.0 |

- **Light.** The blocks on the walls were 8-bit light, squeezed by lossy WebP.
  The room's picture now holds 16 bits in red and green, and WebP keeps every
  one.
- **Fewer shaders.** A material that differs from its neighbours by one switch
  (two-sided, no relief, sheen, a missing picture) is a shader of its own, and
  a first visitor waits for it. Cloth has no sheen any more, and scans get
  blanks for the pictures they lack (`alike` in `BakedLight.ts`). Count
  `renderer.info.programs` after adding a surface.
- **Nothing worked out that cannot show.** Matt things skip the room's
  reflection, highlights too weak to see are skipped lamp by lamp, and so is
  relief on a smooth stretch.
- **Still furniture is drawn a quarter of the room at a time** (`batchRoom` in
  `StaticBatch.ts`); the pieces stay for clicks and sight lines, on a layer no
  camera draws.
- **Smaller files.** Sharper compression, no tangents, small scans at 256 to
  768 px, album covers at 512 px, and fewer triangles in things nobody holds.
- Not measured: a phone.

## Seventh pass: the dark room on a phone

The refurnished room was faster on an M4 and slower on an iPhone 14 Pro. An
M4 shares out its shader memory as it runs and hardly notices a draw call; an
A16 does neither. Standing in the room it sent 209 draws a frame, mirror
included, where the version before the rebuild sent 174. Draws and thousands
of triangles in the same six views, portrait, without the mirror:

| | Before the rebuild | Now |
| --- | --- | --- |
| Opening | 138 / 169 | 104 / 170 |
| From the right | 165 / 205 | 116 / 206 |
| Desk | 94 / 102 | 53 / 77 |
| Library | 55 / 38 | 29 / 38 |
| Bed | 48 / 43 | 46 / 72 |
| TV wall | 55 / 97 | 55 / 98 |

- **Finishes are mixed.** Brass, steel, lacquer and rubber were a draw each in
  every part of the room, some for 40 triangles. What shares its pictures (or
  has none) is now one draw; each corner carries its colour, gloss, metal and
  depth of relief (`batchRoom`, `userData.finish`). The picture is the same to
  the eye: under 0.4% of pixels differ by more than 12 of 255.
- **The room is cut in nine, not four**, so a look at the bed does not draw
  the wardrobe's neighbours.
- **Phones get a shorter shader** (`BakedLight`, `plain`): relief is guessed
  from the way a surface leans instead of read from the air twelve times, and
  only the reading lamp glints. Without any glints an M4 drew a phone's frame
  6 to 24% faster than with the full shader.
- **The mirror** is redrawn every third frame on phones, and a little past the
  screen's edge, so glass that runs off it no longer means every frame.

## Eighth pass: a phone's first visit

A visitor from a link in another app arrives with nothing saved. Measured so
on a simulated iPhone 17 Pro (Safari 26), every shader new to the driver, over
12 Mbps with 70 ms of delay, two visits each in turns:

| | Before | After |
| --- | --- | --- |
| Something to see and to press | 13.0 to 14.2 s | 0.5 s |
| The room itself is up | 13.0 to 14.2 s | 7.3 to 7.7 s |
| Shaders | 51 | 38 |
| Downloaded | 7.1 MB | 6.5 MB |

- **A phone has no loading screen.** The page holds a picture of the room
  (`room/cover.webp`, 48 KB) from just where the camera starts, a name, the
  way in, filling as the room loads, and a link to the work that is there from
  the start. The room takes the picture's place when it is up
  (`PhoneScreen.tsx`). Inside, a few words over the things in sight say what a
  tap does (`World/Signs.ts`): three at most, one look through the room for
  them every 120 ms.
- **The page's size is watched, not only `resize`** (`Utils/Sizes.ts`): Safari
  on an iPhone starts a page as tall as the screen, and the room could keep
  that size, a fifth more to draw and too low on the screen.
- **Shaders are built while the files load** (`Utils/Rehearsal.ts`), from a
  recording of them, 30 KB (`scripts/record-shaders.js`; a test says when to
  make it again). A computer's first visit is about a quarter shorter too.
  In a worker with a canvas of its own it took twice as long in Safari; drawing
  with each while others were still building held the page for 3 s.
- **Fewer of them**: every plain finish is mixed (`StaticBatch.ts`), small
  things share the scans' shader, and pieces a batch stands in for no longer
  have theirs built for nothing.
- **Phones** take the walls' light at half the size (`scripts/half-light.py`)
  and the view from the window once the room is up.
- What repaints the page while the room is built slows that down: an animated
  background made it 2.5 s longer, a `transform` costs nothing.
- To measure a first visit, end the last one on an empty page: Safari brings
  back the old tab beside the new one, and both load. And use an address it has
  not seen: `no-store` does not empty what it saved before.

## How it works

### Quality tiers and the governor (`src/Application/Utils/Quality.ts`)

`detectTier` picks a starting tier from what the device reports: WebGL 2,
data saver, device memory, CPU cores, touch/screen size and the GPU name
(SwiftShader, older Mali/Adreno/PowerVR and Intel HD are low; other phones
and integrated GPUs medium; the rest high). Browsers hide things: Safari says
4 cores on every iPhone and "Apple GPU" on every Mac (ASTC textures give Apple
silicon away), and Firefox gives stand-in names ending in "or similar".

| | high | medium | low |
| --- | --- | --- | --- |
| Antialiasing (not on Retina laptops and monitors) | yes | yes | phones and tablets |
| Pixel ratio (start / floor) | ≤1.75 (2 Retina) / 0.85 | ≤1.35 (1.5 Retina; phones and tablets 1.5) / 0.75 | ≤1 / 0.6 |
| Shadow map | 2048, redrawn ≤30×/s while things move | 1024, ≤15×/s | 1024, drawn once; Begu gets a contact shadow |
| Practical lights | all | fan, TV, floor and desk lamps | fan and floor lamp (the rest keep glowing; their light goes to the sky fill) |
| Small shadow casters (< 5–8 cm) | yes | no | no |
| Relief in the traced light, lamp highlights | yes | yes | no |
| Textures | full | full; phones ≤ 1024 px colour, ≤ 512 px relief | ≤ 512 px colour, ≤ 256 px relief, no anisotropy |
| Mirror | 512×1024 | 512×1024; phones and tablets 256×512, every third frame | 256×512, every third frame |
| Begu's fur (shells) | 18 | 9 | none |
| Dust motes, fast rain beads | yes | yes | no |
| Desktop in the Mac | preloaded when idle | preloaded on desktops | on demand |

The governor watches frame times in 2-second windows once the intro has
settled, except while the room is covered or the visitor sits at the Mac.
Averaging under ~50 fps it lowers the resolution in steps (bigger steps the
further behind); at the floor it drops a tier. Above ~58 fps for three windows
it raises the resolution again, up to the tier's highest. A step up that turns
out too slow is taken back and not tried again for a minute, then two, then
four, so it settles. A steady 30 to 50 fps that fewer pixels do not help is a
cap (Low Power Mode, a 48 Hz screen), and keeps its resolution. Changes that
recompile shaders (how many lights run, materials) are only made at start-up: a
mid-visit recompile froze the room for 1.6 s on a fast Mac. Later drops trade
resolution, shadow updates, casters and effects.

`?quality=low|medium|high` forces a tier (the resolution still adapts).
`document.documentElement.dataset.quality` shows the tier in use.

### Rendering (`src/Application/Renderer.ts`)

- The shadow map is redrawn only when something under the key light
  changes (`World.shadowsChanged`: Begu's position, heading, pose and clip,
  the ball; the blind, the MacBook lid and the gold record on every tier).
- Seated at the Mac, the room behind the screen is drawn at a quarter of
  the frame rate; the CSS3D screen is skipped while the lid is shut.
- Phones and tablets at 120 Hz draw every second refresh, to stay cool, except
  under a finger and for a second after (`Application.skips`).
- There is no film grain any more: it was a second full-screen WebGL canvas
  redrawing noise every frame, then briefly a CSS noise layer, and is gone.
- A lost WebGL context (memory pressure on phones) pauses drawing. When it is
  restored the room stays dark until `warmUp()` has built it again.
- `warmUp()` runs once the room is built, behind the loading screen. It asks
  the driver for every shader at once (`KHR_parallel_shader_compile`) and
  uploads the textures a few milliseconds at a time while they build. Then it
  draws everything once, a few shaders at a time, on the screen and in the
  mirror: that builds the GPU pipelines, which compiling alone does not on
  Metal. The loading drawing stops at 90% until the GPU is through. Nothing
  compiles or uploads when the visitor looks around.
- Retina laptops and monitors (2×, not phones) render at their own density
  without MSAA on the high and medium tiers: sharper and cheaper than a
  lower resolution with MSAA. Phones keep MSAA, which their tiled GPUs
  resolve on-chip.
- The MacBook's parts are merged by material (`mergeModel` in
  `StaticBatch.ts`): the base into the model's root, the lid into its
  hinge, so it still opens. Same-material see-through parts merge too: one
  colour blends the same in any order.
- The mirror draws the room a second time, cropped to the glass and at the
  size the glass has on screen (`World/Mirror.ts`): about 1 ms on an M4, and
  only while it is in view.

### Fewer draw calls (`src/Application/Utils/StaticBatch.ts`)

After the room is built, each group's unnamed pieces that share a material
and shadow flags are merged into one mesh in that group's space: 331
pieces become 63. Groups keep their names, bounds and transforms, so moving
groups still move and clicks still land on the right object. Named,
skinned, transparent, multi-material, mirrored and custom-raycast meshes are
never merged.

### Loading

- Models: `scripts/optimize-models.mjs` welds, simplifies the heavy ones,
  resizes textures to WebP and Meshopt-compresses them. `Utils/Dequantize.ts`
  expands quantized attributes to floats on load (raycasts, bounds and
  Begu's floor plan read them). Props whose geometry is reused without its
  node keep float positions.
- The low tier downloads 512 px copies of the big pictures (`small` in
  `sources.ts`). Run `sh scripts/small-textures.sh` after changing one.
- A dropped request is made once more before the room gives up.
- The unused `environment.glb` and its bake are no longer loaded.
- Album art: only what is on screen (the room's sleeves, the record on the
  turntable) is fetched, decoded off the main thread; other covers load
  when their album plays.
- Sound: Enter fetches the room's ambience and the song; the Mac's sounds wait
  for the Mac, thunder for a storm, and with data saver on nothing plays until
  the visitor asks.
- The desktop iframe loads when the visitor heads for the Mac (the lid
  starting to open, an app link), or when the room is idle on capable
  devices; never on phones.
- `/api/weather` is fetched once for the lock screen and the window.
- Caching: models and room textures are requested as `path?v=<hash>`
  (`Utils/assetUrl.ts`; the hashes are computed by the build in
  `bundler/webpack.common.js`). `vercel.json` caches those URLs for a year
  (`immutable`); a changed file gets a new hash. Project pictures and album
  thumbnails are kept for a week; other unversioned requests keep
  revalidating.
- Album covers, record labels and the Messi shirt ship as WebP (45%
  smaller); their JPEG originals stay in `static/` as sources for the
  desktop's thumbnails and are left out of `dist/`.

### Build and server

- `bundler/webpack.common.js`: modern JS (no ES5), three.js from source for
  tree shaking, React and three.js in their own long-cached chunks, hashed
  asset names, unused static files (old bakes, videos, spare models) left
  out of `dist/`. `webpack.prod.js` minifies CSS.
- `scripts/compress-dist.mjs` (part of `npm run build`) writes Brotli and
  gzip copies; `server/index.mjs` serves the best one the browser accepts
  (whole-file requests; byte ranges use the original), with `Vary`.
  Browsers only send `br` over HTTPS, so locally you will see gzip.

### Desktop app (`desktop/`)

- Apps load on demand (`lazyApp`), with a matching placeholder window and a
  retry on failure; hovering a dock icon preloads it. framer-motion is gone
  (the word game uses the Web Animations API).
- WebP wallpaper sized to the screen, 128 px dock icons, 96/264 px album
  thumbnails in Music (`desktop/scripts/optimize-images.mjs`).
- Window state transitions return the same object when nothing changes,
  apps are memoised: a click on the front window renders nothing.
- No backdrop blur on phones and touch screens; window dragging uses
  transforms once per frame; mouse moves to the room are posted once per
  frame; the clock and weather pause while hidden.

## Checking

- `tests/performance.test.mjs`: tier detection, tier settings (Retina
  without MSAA), the governor, forced tiers and static batching.
- `tests/asset-caching.test.mjs`: content-hashed URLs, every loaded file
  exists and is hashed, the year-long cache rule, the warm-up's textures.
- `tests/texture-memory.test.mjs`: smaller pictures on phones only, and
  Chrome's decoded bitmaps let go after their upload.
- `tests/laptop.test.mjs`: the merged MacBook matches the original's shape
  closed and open, in a fraction of the draw calls.
- `tests/media-serving.test.mjs`: compressed serving.
- `tests/audio-mix.test.mjs`, `tests/entry-resilience.test.mjs`: deferred
  sound and album art.
- In a dev or `npm run build:debug` build (never production), `?debug` shows an FPS meter and exposes `__app`
  (`__app.quality`, `__app.renderer.instance.info`, `__app.world.batching`).

## Next steps, if needed

- The bed is built from separate copies of identical materials, so its pieces
  never merge; sharing them would save about 8 draw calls.
- KTX2/Basis textures would cut GPU memory further (needs the transcoder).
- A deploy removes the previous build's chunks (`output.clean`); a tab left
  open across a deploy gets a "Try again" window for apps it had not opened
  yet. Keeping the previous chunks for a day would avoid that.
