// "@nyxs/3d": flat drawn characters in a 3D world, for a project's scenes. The guide's "3d" section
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
export { clock } from "./clock";
export type { Clock, SpokenWord } from "./clock";
export { LIGHTS, lightAt, mixHex, mixLight, resolveLight, sunDirection } from "./light";
export type { Light, LightKey, LightLook, LightName, LightPlan } from "./light";
export { windAt } from "./wind";
export type { Wind, WindKey, WindPlan } from "./wind";
export { NO_INK } from "./pipeline";
export type { InkOptions } from "./pipeline";
export { Character, ContactShadow } from "./Character";
export type { CharacterProps, ExpressionKey, PoseKey } from "./Character";
export { EXPRESSIONS, POSES } from "./poses";
export type { Expression, Face, Limb, Pose, PoseName, Reach } from "./poses";
export { heldDrink, heldSheet } from "./held";
export type { Drink, Sheet } from "./held";
export { shade } from "./puppet";
export type { Beard, Design, Drawing, ExtraAt, Hair, Hat, Held, HeldAt, Outfit, Worn, WornAt } from "./puppet";
export { paint } from "./paint";
export type { Paint } from "./paint";
export {
  Ball, Barrel, Block, Chair, Cloud, Crate, Cutout, Fence, Ground, Halo, Hills, House, Lamp, Post, Rock, Room, Sign, Strip, Table, Toon, Water,
  toonRamp,
} from "./stage";
export type { CutoutProps, HouseProps, RoomProps, ToonProps } from "./stage";
export { Bush, Grass, Pine, Tree } from "./plants";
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
export { Burst, Dust, Fade, Flash, Floaters, Smoke, Sparks, SpeedLines, Trail, Weather } from "./fx";
export { clamp, dist3, glide, lerp, lerp3, pathAt, pathDistance, rnd, rnd1, smoother } from "./math";
export type { PathKey, Point, Vec2, Vec3 } from "./math";
export { asset, ASSET_MARK } from "./library";
