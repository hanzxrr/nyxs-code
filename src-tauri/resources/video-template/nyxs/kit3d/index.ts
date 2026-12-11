// "@nyxs/3d": cartoon people in a realistic 3D world, for a project's scenes. The guide's "3d" section
// (src/lib/video/skill/video.md in Nyxs) documents it.
export { World, useWorld } from "./World";
export type { CharacterShadows, WorldProps, WorldState } from "./World";
export { cameraAt, frameOn } from "./camera";
export type { CameraKey, CameraState, Shake } from "./camera";
export { direct, issuesAt, planLines } from "./direct";
export type { Act, ActorState, Beat, Cue, Height, Issue, Pace, Place, Role, Scene, SceneSpec, ShotKey, Side, Size, Target } from "./direct";
export { chair, joined, moved, project, routeRound, seatHeight, stage, SAFE_TALL, SAFE_WIDE, SEAT } from "./place";
export type { Lens, Mark, Safe, Solid, Stage, Thing, Walls } from "./place";
export { Actor, Directed, Marks, overview, useScene } from "./Directed";
export type { ActorProps, DirectedProps } from "./Directed";
export { LIGHTS, lightAt, mixHex, mixLight, resolveLight, sunDirection } from "./light";
export type { Light, LightKey, LightLook, LightName, LightPlan } from "./light";
export { windAt } from "./wind";
export type { Wind, WindKey, WindPlan } from "./wind";
export { NO_INK } from "./pipeline";
export type { InkOptions } from "./pipeline";
export { ContactShadow } from "./shadow";
export type { ExpressionKey, PoseKey } from "./poses";
export { EXPRESSIONS, POSES } from "./poses";
export type { Expression, Face, Limb, Plant, Pose, PoseName, Reach } from "./poses";
export { heldBook, heldBouquet, heldBox, heldBriefcase, heldDrink, heldHammer, heldHandbag, heldLetter, heldNewspaper, heldPhone, heldRemote, heldSheet, heldTablet, heldUpright, heldTool, heldUmbrella, heldClosedUmbrella, heldPan, heldFlashlight, heldSuitcase, heldCutlery } from "./held";
export type { Drink, Sheet } from "./held";
export { INK, shade } from "./puppet";
// The drawn character on a canvas (the card), for prints and cut-outs: `drawPuppet` on a canvas scaled to design units,
// `CARD_W` x `CARD_H` with `PAD_X` each side and `PAD_TOP` over it; `BODY_UNITS` is the character's height in them.
export { BODY_UNITS, CARD_H, CARD_W, PAD_TOP, PAD_X, drawPuppet } from "./puppet";
export type { Beard, Design, Drawing, ExtraAt, Hair, Hat, Held, HeldAt, Outfit, Worn, WornAt } from "./puppet";
export { paint } from "./paint";
export type { Paint } from "./paint";
export {
  Ball, Barrel, Block, Chair, Cloud, Crate, Cutout, Fence, Ground, Halo, Hills, House, Lamp, Post, Rock, Room, Sign, Strip, Table, Toon, Water,
  toonRamp,
} from "./stage";
export type { CutoutProps, HouseProps, RoomProps, ToonProps } from "./stage";
export { Bush, Grass, Pine, Tree } from "./plants";
export { Cactus, Flower, FlowerBed, Palm, PottedPlant } from "./flora";
export type { CactusKind, FlowerKind, PotPlant } from "./flora";
export type { GrassProps } from "./plants";
export { flashAt } from "./lightning";
export type { Strike } from "./lightning";
export { Puddle, Rain, StormClouds } from "./storm";
export type { Dry, RainProps } from "./storm";
export { Animal } from "./animals/Animal";
export type { ActionKey, AnimalProps } from "./animals/Animal";
export { Bird } from "./animals/Bird";
export type { BirdKind, BirdProps } from "./animals/Bird";
export type { AnimalKind } from "./animals/species";
export { Rigged } from "./animals/rigged";
export type { Doing, RiggedProps, RiggedSpec, Tint } from "./animals/rigged";
export { Burst, Dust, Fade, Flash, Floaters, Smoke, Sparks, SpeedLines, Trail, Weather } from "./fx";
export { Campfire, Fire, Fireworks, Mist, Splash, Steam } from "./fxreal";
export { clamp, dist3, glide, lerp, lerp3, pathAt, pathDistance, rnd, rnd1, smoother } from "./math";
export type { PathKey, Point, Vec2, Vec3 } from "./math";
export { FINISHES, glossMaterial, useGlossLight } from "./gloss";
export type { Finish, FinishName } from "./gloss";
export { axles, bodyShape, BODIES, Car } from "./vehicles";
export type { Body, CarDamage, CarKind, CarProps } from "./vehicles";
export { drivePath, Vehicle, VEHICLE_KINDS, VEHICLE_SIZE } from "./fleet";
export type { FleetModel, VehicleKind, VehicleProps } from "./fleet";
export { Gantry, Guardrail, laneX, Poles, Road, roadWidth, SoundWall } from "./road";
export type { PolesProps, RoadProps } from "./road";
export { Environment, Lawn, Model, Surface } from "./realism";
export type { ModelPart, ModelProps, SurfaceMaps } from "./realism";
export type { WorldLook } from "./World";
export { ConcreteWall, Home, metreUV } from "./realhome";
export { WoodTable } from "./propsreal";
export type { HomeProps } from "./realhome";
export { Figure, Prop, FIGURE_AT, FIGURE_UNITS, headFront } from "./Figure";
export {
  Apron, Bib, BowTie, Braid, ChinBeard, CrossedOut, Drips, Eyelashes, Freckles, HairBand, HairBow, HairPuffs, HandlebarMoustache, Medal,
  PocketScissors, Shorts, Sweat, Walrus, WatchChain, hairLines, onFace, taperTube, useWearFrame, wearOnBody,
} from "./figurewear";
export type { BodyAt, FigureHands, FigureProps, Placed, PropKind } from "./Figure";
export { Rope, heldCamera, heldObject, heldPlank, heldRopeEnd, heldTape, heldYarn } from "./handtools";
export { CAMERA, PLANK, TAPE } from "./objects3d";
export { METRE, graspBar, graspBox, graspCylinder, graspFlat, leftOf } from "./objects3d";
export type { HeldObject, HeldObjectAt } from "./objects3d";
export { FruitBowl, MarketCrate, MarketStall, Produce, PRODUCE_KINDS } from "./produce";
export type { Cut, FruitBowlProps, MarketCrateProps, MarketStallProps, ProduceKind, ProduceProps } from "./produce";
export { Crop } from "./crops";
export type { CropKind, CropProps, Laid } from "./crops";
export { Picture, WallClock } from "./walldecor";
export type { ClockTime, FrameKind, PictureProps, WallClockProps } from "./walldecor";
export { clock } from "./clock";
export type { Clock, SpokenWord } from "./clock";
export { asset, ASSET_MARK } from "./library";
