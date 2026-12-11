# `@nyxs/3d`: cartoon people in a realistic 3D world

The kit's names and props, for whoever writes scenes, the recipe or the pilot on top of it. A scene
is a normal component in `scenes/` that imports from `"@nyxs/3d"` and puts a `<World>` in it. The
working example is `examples/3d/` in the video template (a village, 7 s).

Units are metres and frames; y is up, the camera usually looks from +z towards -z, x grows to the
right. A person is 1.7 m tall. Frames are the clip's own (0 = the clip starts). Everything is a
pure function of the frame: never `Math.random`, `Date`, `useState` timers, fiber's `state.clock` or
CSS animation; use `rnd("seed", i)` (0..1) and `rnd1` (-1..1).

```tsx
import { World, Ground, House, Figure, Tree, Car, Dust, Flash, type CameraKey } from "@nyxs/3d";

const CAMERA: CameraKey[] = [
  { at: 0, pos: [2, 1.6, 10], look: [0.6, 1.4, 0], fov: 38 },
  { at: 60, pos: [0.4, 1.4, 4.6], look: [0, 1.25, 0], fov: 32, blur: 12 }, // glides in from frame 60
];

export const Opening: React.FC = () => (
  <>
    <World camera={CAMERA} light="day" shakes={[{ at: 90 }]}>
      <Ground paint="grass" />
      <House position={[0, 0, -5]} />
      <Tree position={[-4, 0, -3]} />
      <Car kind="suv" position={[4, 0, -1]} turn={-90} />
      <Figure
        name="ana"
        design={{ hair: "bob", outfit: "coat", top: "#c9772f" }}
        path={[{ at: 0, pos: [-4, 0, 0] }, { at: 60, pos: [0, 0, 0] }]}
        expression={[{ at: 0, expression: "happy" }, { at: 88, expression: "shock" }]}
        pose={[{ at: 0, pose: "stand" }, { at: 88, pose: "hide" }]}
        seed={1}
      />
      <Dust at={90} position={[0.5, 0, 0.4]} />
    </World>
    <Flash at={90} />
  </>
);
```

## World

`<World camera light shakes look ink shadowRange>`: fills the clip. Sky, sun, shadows, fog of the
horizon's colour, lens blur, glow and colour grade are inside. Captions and any other
HTML go on their own track or beside it, never inside.

- `look`: `"real"` (default) draws the set with physical materials lit by an HDR sky and no ink; every
  piece switches to its realistic form by itself (`useWorldLook()`), and `Model`, `Surface`, `Environment`
  and `Lawn` (in `realism.tsx`) are the real-only pieces. With no `<Environment>` in the scene, `World`
  adds the library's `polyhaven.kloofendal_48d_partly_cloudy_puresky` as a `fallback` sky, which steps
  aside when the scene mounts its own (`scene.userData.ownSky`). `"toon"` is the older painted world with
  ink, kept for drawn videos. People are `Figure` in both, always cartoon.

- `camera: CameraKey[]` = `{ at, pos, look, fov=34, roll=0, over=23, push=0.0015, focus=look, blur=0 }`.
  `at` is the frame the move STARTS and `over` how long it takes; `over: 0` is a hard cut. While it
  holds it pushes in slowly. `pos`, `look` and `focus` can be functions of the frame (to follow).
  `blur` is px at 1080 wide: 0 sharp, 6-8 medium shot, 12-14 close-up.
- `light`: a name, `{ preset, ...changes }`, or keys `[{ at, light, over=60 }]`. Names: `day`,
  `morning`, `sunset`, `night`, `overcast`, `indoor`. The sun, fog, stars, lit windows and lamps
  all follow.
- `shakes`: `[{ at, strength=0.06, over=8 }]`, one per impact.
- `ink`: `{ width=4.2, color }` (px at 1080 wide; the toon look's set, and the figures' outlines). `shadowRange=22`: metres with sharp shadows.

- `characterShadows`: `true` (default), `false`, or `"everything"` (characters also shade each other).
  The long shadow of a character falls on the ground, walls and set, never on its own body or another's.
  Its length comes with the light (`shadowLength`, in heights of the character: `sunset` 2.1, `day` 1.6,
  `indoor` 0.6, `overcast` 0); change it with `light={{ preset: "day", shadowLength: 1 }}`.

In the editor a new world gets ready before its first picture (`Pipeline.warm`): every program `render` will use
is built at once with `compileAsync`'s way of waiting (`KHR_parallel_shader_compile`), including the pipeline's
own materials and the shadow maps' (built as three draws them: the set's with a camera that sees no light, the
sun's in a stage with no fog and a light of no kind); its textures go to the card a few MB a frame; it is drawn a
few meshes a frame into 2 px; and again for what mounted meanwhile. Until then the last picture of the world before
stays. The player premounts every inner `<Sequence>` a second early (`defaultPremountInSeconds` in `player.tsx`),
so that happens before the change of scene. Renders skip all of it and draw at once (stills byte-identical).
Measured on shed-dulwich (2026-12-06, RTX 5070, Chrome, picture 420 px wide): the worst stop near a change went
from 360-410 ms on the cut to 100-205 ms a second before it, none on the cut.

`useWorld()` inside gives `{ frame, light, sun, camera }`. `frameOn(target, { size, fill, fov,
angle, height })` gives a `pos` that frames something `size` metres tall at `fill` of the height.

## Directing by name

Typed camera and character positions were where most corrections went (of the 31 made to one
short's scenes, 16 were camera numbers and 5 character positions; measured on 2026-12-04). A scene is
told instead as who is at which mark, what they do on which frame and how it is framed, and
`direct()` turns that into the `CameraKey[]` and the `Figure` props below. The agent's guide has
the full list of fields (`src/lib/video/skill/video.md`, "Direct a scene by name"); here is how it is
built.

- `place.ts`: `stage({ marks, things, solids, room })`, `moved`, `joined`, and the geometry (`project`,
  `routeRound`). A stage lives in the place's own file. `room` is the box the camera may stand in:
  the walls and the floor that was built.
- `direct.ts`: `direct(spec)` returns a `Scene`: `camera`, `shakes`, `actor(name, frame)`, `where`,
  `lens`, `cue`, `held`, `rests`, `shots`, `issues`, `describe()`. Pure, so `kit3dDirect.test.ts`
  measures framings by projecting points, with no browser.
  - **Framings.** `{ at, on, size, from, height, past }`: `at` is the frame the camera IS there (the
    move starts `over` frames earlier). The lens is found by projecting the subjects' boxes and
    stepping until their picture fills its share of the safe area (`SAFE_TALL`: 12 % top, 28 % bottom,
    4 % left, 15 % right). In a room it frames tighter, tries other sides, widens the lens, and last
    shoots a nearer size (`tighter`). A hold's slow push starts from further back, so the framing is
    right at the end of it. With no `from`, it keeps to the side of the last framing.
  - **Walks.** `go`, `enter`, `exit` become sampled `path` keys round the solids. An end inside a
    solid (a `seat` mark in its chair) is reached from that solid's side nearest the mark, round the
    rest, and only then in; before, no route was found and the walk went straight through. A seat that
    faces somewhere (a mark's `face`, from `chair()` or from where it sits in its solid) is walked to its
    front (`SEAT_FRONT`, 0.4 m); there the walker turns its back to it standing (`SEAT_TURN` frames) and
    goes back onto it as it sits (`SEAT_DOWN`), and while seated its body faces the seat's way whatever
    `look` and `turn` say (`seatYaw`). Gestures done seated keep the seated legs (`seatedAs`). A side
    (`"left"`, `"right"`) is found with the camera of that frame, which is found first from where
    people are going: somebody coming in counts as already there, somebody leaving as still there.
  - **Acting.** `do` becomes `PoseKey`s (a wind-up, the pose, the way back), `feel` `ExpressionKey`s,
    `look` a `gaze` (left or right as the picture shows it, up or down as it is in the world) and a
    turn of the body three frames later.
  - **Typed lenses** may say `lands: true`: their `at` is then where the camera gets there, like a
    framing's. **Zones**: `cameraOut` (ground the camera keeps out of: standing wheat, a pond) and
    `cameraIn` (the only ground it may stand on), as boxes, circles or strips, each with `below` (over
    that height the camera may fly over it). An actor's `yaw` is where it faces in the world when it is
    turned to someone or something; `face` is then only how that looks from the camera.
  - **The plan's check.** `issues` come from the same numbers: no frame is drawn. Frames inside
    their texts are written `@12`, and `issuesAt(issues, start)` moves them to the video's frames.
- `Directed.tsx`: `<Directed scene>` (a `<World>` with the scene's camera), `<Actor name as holding>` (a `Figure` unless `as` gives a library character),
  `<Marks stage>` and `overview(stage)` to look at a stage. Under a review (`NYXS_PLAN`, set by
  `nyxs/review.mjs`) each `Directed` logs its issues once with `[nyxs-plan]`; `review.mjs` keeps them
  in the frames' folder (`plan.json`) and `contact_sheet` and `check` answer them as `plan`.
- `clock.ts`: `clock(words, lines)`, the frames of a narrated scene from the voice's word times.

## Figure

The only person in the kit: a whole cartoon 3D body with bones (`Figure.tsx`, `rig.ts`, `poses.ts`),
lit like the set. `design`: `skin`, `hair` (none tuft short bob long bun curly spiky bald), `hairColor`,
`hat` (none cap beanie topHat crown helmet straw chef captain bandana), `hatColor`, `outfit` (tee coat
suit dress overalls robe uniform), `top`, `bottom`, `accent`, `boots`, `shoes` (boot sneaker dress
flat), `beard` (none moustache full stubble), `glasses`, `wide` (1), `headSize` (1), `noseSize` (1),
`noseColor`, `height` (1.7 m). Define each design once at the top of a file and reuse it in every scene.

| Prop | What it does |
|---|---|
| `name` | Who it is, for what `check` says. Draws nothing |
| `position` / `path` | Feet. `path: [{ at, pos, ease? }]` walks: the steps match the metres at any speed, so the feet don't slide; it goes from a walk to a run around `runFrom` m/s (2.6). `walk` walks from one place to another |
| `turn` / `face` | `turn`: degrees, 0 looks at the usual camera (+z), or `(frame) => degrees`. Without it, `face`: `"auto"` follows the walk, `"back"` |
| `expression` | A name, a partial face, or `[{ at, expression }]` |
| `pose` | A name, a partial pose, or `[{ at, pose, over=8 }]`. Arm poses to mix: `armForward armBack armAcross armHigh armElbowUp armWrist` |
| `talk` | `true` (made-up syllables), or `(frame) => 0..1` from the voice's word times. `mouth={false}` draws none |
| `gaze`, `blink`, `seed` | Where the pupils point `[x, y]` -1..1; blinks; its own rhythm of blinks and breath, one per person |
| `tilt`, `scale` | Lean of the whole body (radians), size |
| `still` | No breathing or shifting of weight: a statue, a waxwork, a mannequin (with `blink={false}`) |
| `seat` / `seatAt` | Height of the seat when it sits (0.45 is `Chair`), and the seat's anchor `[x, top, z]`; `direct()` sets both from a mark's `seat`. Seated, long clothes lie on the seat and fall over the knees |
| `hold` | Things held: the `held*` helpers below, or `heldObject` for a model of one's own |
| `onHead` / `onBody` | 3D pieces worn, in the head's or body's own space (`FIGURE_AT`, `FIGURE_UNITS`); `ears={false}` under hair that covers them |
| `wear`, `extra` | Accessories drawn on a canvas for the head, torso or hips, and extra details drawn on the figure |
| `shape` | `{ flare, shoulders }`: the torso's outline |
| `onHands` | Called each frame with where the palms and the head are in the world: to tie a `Rope` |

Expressions: `neutral happy laugh sad cry angry shout shock scared smug confused sleepy asleep
determined worried love out`. Poses: `stand point pointUp cheer shrug think hips crossed carry wave
facepalm hide sit crouch jump fall` (`walk` and `run` come from `path`).

### Things held and worn

- `held.ts` and `handtools.tsx`: `heldPhone heldBook heldTablet heldRemote heldLetter heldNewspaper
  heldBox heldBriefcase heldHandbag heldBouquet heldHammer heldTool heldUmbrella heldClosedUmbrella
  heldPan heldFlashlight heldSuitcase heldCutlery heldDrink heldSheet heldUpright heldPlank heldCamera
  heldTape heldYarn heldRopeEnd heldObject`. Each is a real 3D thing (`propsreal.tsx`, `carryreal.tsx`)
  with where the hand takes it (`grasp.ts`, `grip.ts`, `hand3d.ts`); big ones take both hands.
  `heldSheet({ width, height, draw })` is a paper, photo or letter taken by its edges.
- `figurewear.tsx`: `Apron Bib BowTie Braid ChinBeard HairBand HairBow HairPuffs HandlebarMoustache
  Walrus Medal Shorts WatchChain PocketScissors Eyelashes Freckles Sweat Drips CrossedOut`, for `onHead`
  and `onBody`.

## Animals

Whole bodies with bones: in the real look they are real models with fur and feathers (`animals/real*.ts`, from the library), in the toon look painted bodies. Any camera angle is fine.

- `<Animal kind="dog" | "cat" coat position path turn action look mouth mood size seed />`. Coats: dog `golden shepherd white
  black`, cat `orange grey black white`. `turn` is degrees (0 looks at the usual camera, 90 right). With
  `path` it walks, trots or gallops as fast as it has to, and its feet don't slide: a dog walks at 0.8 m/s, trots at 2 and gallops at 4; a cat,
  0.35, 0.9 and 1.8. `action`: `stand`, `sit`, `lie`, `eat`, or keys `[{ at, action, over? }]`.
  `look={[left, up]}` degrees, `mouth` 0..1 or `(frame) => 0..1` to bark, `mood` 0..1 wags the tail.
- `<Bird kind position path turn action look mouth glide swim size seed />`. Kinds: `sparrow robin bluebird pigeon crow gull`, the farm's
  `hen rooster chick duck "white duck" duckling goose`, and `owl parrot`. In the air it flies, on the ground it hops, walks or waddles,
  and it folds its wings where it stops. `action="eat"` pecks, `mouth` sings or crows, `glide` 0..1, `swim` floats on water at its `y`
  and paddles.
- Sizes are real (a dog is 0.75 m tall with its head, a hen 0.46 m long, a chick 0.11 m): come close with the camera, or give a bird `size` 2.

## Places and things

All take `position` and `turn` (degrees) and most `scale`, `color`, `seed`. In the real look each
draws its realistic form (`realset.tsx`, `realhome.tsx`, `roadreal.tsx`): `paint` picks a
photographed material.

- Real only: `Model src length front recolor contact replace` (a library model; its card's `hide`
  patterns, emissive maps off non-lamps, tyre and plate maps are taken off when it loads), `Surface size maps tile tint`
  (a photographed floor or wall), `Lawn` (blades that bend in the wind), `Environment src intensity background`
  (an HDR sky), `Home`, `ConcreteWall`.
- Vehicles: `Car kind (coupe suv wagon pickup) paint path brake lights plate steer damage simple`,
  `Vehicle kind` (bus schoolBus semi garbageTruck deliveryTruck mixer craneTruck ambulance fireTruck police
  taxi van minivan cityCar motorbike bicycle scooter tractor) with `color path lights beacons open trailer`,
  `Road length lanes laneWidth shoulder divider wet`, `Guardrail`, `Gantry`, `SoundWall`, `Poles`.
- Toon material: `<Toon color paint repeat upright glow>` inside any `<mesh>`. `paint`: `grass dirt sand
  snow cobble brick stone planks plaster tiles water carpet wood asphalt leaves`.
- Shapes: `Block size`, `Post radius topRadius height sides`, `Ball radius` (with `color`, `paint`,
  `glow`, `tile`).
- Ground: `Ground paint color`, `Strip size paint` (paths, roads, rugs), `Water size speed`.
- Wind: `<World wind={0.3} windTo={0}>` moves trees, pines, bushes, `Grass` and hair together, with gusts that cross the
  place. 0 still (indoors), 0.3 a breeze (default), 1 strong, 2 a storm, or keys `[{ at, strength, over? }]`. `windTo`: degrees,
  0 to the right, 180 to the left, 90 away from the camera.
- `Grass size={[14, 10]} position density height color clear={(x, z) => boolean}`: tufts over a grass `Ground`. `clear` leaves
  roads and floors empty; `height` over 0.35 is tall grass. Put it only where the camera is near.
- Outside: `Tree height`, `Pine height`, `Bush size`, `Rock size`, `Cloud size drift`, `Hills
  distance height`, `House size wall roof door shutters floors chimney`, `Fence length`, `Lamp`
  (lights up at night), `Halo` (a glow anywhere).
- Inside: `Room size wall floor window`, `Table size`, `Crate`, `Barrel`.
- Words and pictures: `Sign text width post` (`\n` for lines) and `Cutout`.
- `Cutout`: a flat picture, lit and with its shadow. `src` (a transparent PNG in `media/`) or
  `draw={(ctx, { w, h, frame }) => …}` on a canvas of `size={[512, 512]}` px. `position` is the
  bottom centre. `height` (1.5 m), `tilt` (degrees on its plane), `flip`, `shadow`.
  - It turns to the camera unless `billboard={false}`. Then it is a real cardboard cutout: `turn`
    (degrees; 0 looks at +z), `thickness` (metres, 0.012; the edge follows the outline; 0 is none),
    `back="#f4efe4"` (the plain reverse) and `edge="#d8cfbd"`.
  - From the front it is the drawing, from the side a line of `thickness`. 0.005 to 0.03 m suits a
    fairy of 0.3 to 0.5 m. At 2 m and `fov` 34, 0.01 m is about 16 px at 1080×1920.
  - Never a person or an animal: those are `Figure`, `Animal` and `Bird`.
- Anything else: a library `Model`, or plain `<mesh>` and `<group>`. Only `<pointLight>` as extra light, few.

## Effects

Inside the world: `Dust at position size count spread`, `Trail from to path`, `Smoke position from
to`, `Sparks at position power`, `Burst at position size` (comic impact star), `Floaters kind
(heart note star) position from to`, `Weather kind (rain snow leaves motes) amount`.

Weather, inside `World`: `light="storm"` (or `overcast`, or a dark `night`), `<StormClouds />`, `<Rain amount range ground dry />`
(0.4 drizzle, 1 rain, 2 downpour; it leans with the wind; `dry={[{ at: [x, z], size: [w, d], height }]}`, up to 4, is under a roof or
an umbrella) and `<Puddle position size turn rain />`. `<World lightning={[{ at, x?, distance?, strength?, bolt? }]}>`: the bolt falls at
`x` (-1 left, 1 right) behind the set and lights everything; `bolt: false` is only the light, for indoors or off screen. Put a `thunder`
sound 8 to 30 frames after `at` (sooner is nearer), and `rain` and `wind` as backgrounds. Leave over a second between two lightnings.
In the real look these are particles lit by the sky (`fxreal.tsx`), with `Fire`, `Campfire`, `Steam`,
`Mist`, `Splash` and `Fireworks` besides.

Beside `<World>`: `Flash at over strength`, `Fade from to out`, `SpeedLines from to center`.

An impact is: the thing lands on frame N, with `shakes: [{ at: N }]`, `Flash at={N}`, `Burst at={N}`,
`Dust at={N + 1}` and the sound on frame N.

## Asset library

Real models, textures and skies live in the user's `~/.nyxs/asset-library/items/<id>/` (an
`asset.json` card, `LICENSE.txt`, the files), shared by every project. `asset(id, file)` gives the URL
a scene loads (`library.ts`) and logs `[nyxs-asset] <id>`; the render writes the ids a video used to
`<video>.assets.json`, and publishing credits the CC BY ones. The kit's own pieces load their models
through `kitMedia`, which maps the older `media/<folder>/…` paths to library ids. A card still
`pending` review is flagged by `check`. How to find, import and review assets: the agent's guide,
"Real models, textures and skies".

## Cost

Only projects that import 3D get a graphics driver; without a GPU it draws in software, right but
slow. Review with `screenshot`, `contact_sheet` and a small `proxy` before rendering.

A render on a GPU draws each frame at twice its size (up to 2160 px on the short side) and averages it
down, so outlines, ink and shadow edges come out smooth; it costs about 0.45 GB of video memory per tab
at 1080 (0.5 at 1440) and no measurable time at 1080, at most a little at 1440. The editor and a CPU render draw at the real size: outlines are just as
smooth there, ink lines and path edges a little rougher. Judge edges on a full-size `still`.
