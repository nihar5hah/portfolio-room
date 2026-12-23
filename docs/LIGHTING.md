# Light and time of day

The room keeps Bangalore time. `src/Application/World/DayNight.ts` works out,
for the current moment in Asia/Kolkata:

- the sun's elevation and hour angle over Bengaluru (NOAA low-precision
  formulae), and the moon's from its phase;
- `day` (0 at night to 1 in daylight), `golden` (sunrise and sunset warmth),
  `night` (full dark, stars out), `cityLights` (share of skyline windows lit,
  busiest in the evening and thinning after midnight), `moonlight`, and
  `westSun` (direct sun through the west-facing window, afternoons only).

`WindowView.ts` puts the view outside the window under that sky. The view is a
neighbourhood modelled and traced in Blender (`scripts/view`), in separate
lights: plain sky, morning sun, afternoon sun, and lamps with lit windows. One
pane just outside the opening asks, for each pixel, which way the eye is
looking, and mixes those lights for the minute; the sky, drifting clouds,
stars, and the sun and moon at their real place and phase are worked out in the
same shader. So the view shifts as you walk, and is right in the mirror. If the
pictures fail to load, the sky and haze are still there.

`Environment.lighting()` works out how bright each lamp is from the same
state every frame, but only does anything when something changed:

| Light | Day | Night |
| --- | --- | --- |
| Sky through the window | bright, daylight colours | city glow and moonlight |
| Sun through the window | warm white after lunch, amber only below about 14° | off |
| Ceiling fan, floor lamp, desk lamp, bedside arms | off | on |
| Picture light over the flag | low | on (dimmed while on the Mac) |
| Hidden lines of light: picture rail, bookcase, ledges, pit, globe lamp, hall | faint | on |
| TV | softer | full |
| Neon sign | a third | four fifths |

## A dark room

It is lit from low down and from out of sight, in one warm yellow: the desk's
lamp and a line behind the desk, the shelves, the edges of the TV, the corner
behind the plants, the pit, the picture rail. The screens are the only cool
light, and the big light on the ceiling stays off. By day the blind hangs two
thirds of the way down (`BLIND_BY_DAY` in `Environment.ts`) and the lamps stay
on; the light is traced with it there. Colours and strengths are `TRACED_LAMPS`
in `Environment.ts`, places and watts `LAMPS` in `LightLayout.ts`.

## Traced light

Nothing in the room is lit by a live light. Every lamp was path-traced on its
own in Blender, with soft shadows and bounces, and the site only adds the
results up (`src/Application/World/BakedLight.ts`). `LightLayout.ts` describes
it all in one place: every lamp (`LAMPS`), and two pictures with a grey tile
per lamp.

- **The room** (`static/room/light-room.webp`): floor, walls and ceiling,
  flattened to 1024×704. Rugs, mouldings and the slatted wall share it. A bare
  wall shows every step, so its values have 16 bits, across red and green, and
  the file is lossless. `bake-light-pack.py` rounds each one as far as the eye
  would not notice, which is what keeps it small.
- **The things in it** (`static/room/light-things.webp`): a square page for
  each piece of furniture over 0.45 m², at about 80 pixels a metre, and below
  the pages a 25 cm grid of light through the air: what arrives from each of
  six directions at 23,000 points. Begu, the ball, the plants, the sofa and
  anything small take their light from there, so they darken in a shadow and
  warm up beside a lamp. Things that glow are lit from there too: a lamp
  traced from inside its own shade leaves a black or a burnt page.

`Environment.lightRoom` gives each tile its lamp's colour and level, and the
GPU adds the tiles up into two half-float maps, only when something changed:
a lamp clicked, Good Night, the time of day, lightning. Materials read their
light from those once per pixel instead of looping over a dozen lamps.

- **Relief.** The map knows how much light arrives, the air which way it comes
  from; together they show the weave of a cloth and the grain of a board.
- **Contact.** The maps' alpha is how open each spot is. It darkens a little
  more under furniture and in its joints.
- **Surfaces** vary without pictures of their own: each floorboard has its own
  tone, dark grain is duller than the wood beside it, and one soft scan
  (`limewash`) clouds the painted walls.
- **Highlights.** Leather, brass and varnish glint where the lamps really are
  (`GLINTS`), except in their shadow.
- **Reflections** are of this room, not a studio: a box with the traced walls
  on it and the window, TV and lamps as bright shapes, redrawn when the light
  changes (`RoomReflection.ts`).
- **The mirror** draws the room again from behind the glass (`Mirror.ts`):
  only what the glass shows, at the size it has on screen.
- **The camera** sees through AgX (`Renderer.ts`): bright things lose their
  colour gently, so lamp light on wood does not turn orange. White needs about
  ten times the light of a sheet of paper: a lit bulb or shade is that strong,
  hottest in its middle.
- Without WebGL 2, 4,096 px textures or the pictures themselves, the room falls
  back to live lights and one shadow map.

**Moved or added furniture keeps its old shadow until the light is traced
again.** `scripts/bake-light-export.js` lists the three steps (about 15
minutes at full quality); the room test fails until it is done.

## Furniture

The furniture is modelled in Blender by `scripts/assets` (`build.py`, one file
per piece in `pieces/`, in metres) and exported without textures. The site
brings the materials: `scripts/assets/materials.json` names each one's scan
(`static/room/materials`), tint, gloss and relief, for the site and for
Blender's previews alike. Faces nobody can see are dropped, wood grain runs
along each board, and every piece carries a second unwrap for its page of
light. Where things stand is in `Environment.buildRoom`.

## Good Night

Clicking the bed eases `sleep` from 0 to 1 over about a second and a half.
Every lamp, strip, the lampshade glow and the TV fade to
nothing, the linen blind comes down in the window (the drapes hang still), and only a little moonlight or
daylight leaks past them: enough to find the bed, once your eyes adjust. Clicking again reverses it.

The old version hid the floor lamp with `visible = false`. Changing the number
of lights makes three.js recompile every lit shader, which was the one-second
freeze, and only that lamp went out. Now no light ever changes visibility, only
intensity.

## Lamp switches

Click the floor lamp, the desk lamp or either bedside arm (they share a
switch) to switch it. Each lamp follows the room
until clicked (on after dark, off at Good Night); a click turns it the other
way whatever the hour, so a lamp can be read by during the day or in bed after
Good Night. Good Night and waking hand both lamps back to the room. The bulb
warms up and fades over about a quarter of a second, by intensity only.

## Weather

The window shows Bangalore's actual weather: `Weather.ts` reads the same
Open-Meteo feed as the lock screen (`/api/weather`, Bengaluru). Rain, drizzle
and thunderstorms put falling rain beyond the glass and beads on it (a few
running down), and grey the sky (`WindowView.set` takes an overcast/rain amount):
the sun, moon and stars fade behind cloud, the skyline hazes over. Cloud cover
dims daylight through the window, so lamps come on earlier on a dark rainy
afternoon. In a storm, lightning flickers every 12–35 s (the sky, window light
and room fill flash briefly) and distant thunder follows a second or two later.
Rain plays as a soft loop under the music while it rains, quieter at the Mac.
Changes ease in over several seconds.

`?weather=rain` (or `drizzle`, `storm`, `cloudy`, `clear`) forces a look.

## Clocks

A wall clock right of the flag and the bedside clock both show Bangalore time
(the wall clock's second hand ticks like a quartz movement). Both follow
`?time=`, which now runs on from the given time instead of standing still.

## Quality tiers

With traced light every tier sees the same room; lower tiers save on
resolution, fur and extras, and a device that starts on low goes without the
relief and the highlights (docs/PERFORMANCE.md). On the live-light
fallback, medium keeps the fan light, TV glow and the two lamps, low the fan
light and the floor lamp, and the others' share goes to the sky fill.

## Checking a time

Add `?time=HH:MM` (Bangalore time) to the URL, e.g. `/?time=18:10` for sunset
or `/?time=21:30` for night.

## Validation

`tests/room-camera.test.mjs` checks that 9 pm IST is dark with city lights on,
noon has a high sun, about 6 pm is golden; that at 9 pm the lamps are on, Good
Night turns every practical light and glow off, brings the blind down, shuts out
most moonlight and changes no light's visibility; that waking restores them;
and that in the afternoon the lamps are off and the sun comes through the
window. In the browser, the longest frame after clicking Good Night was 90 ms
(it was about a second before).
