// "@nyxs/3d": flat drawn characters in a 3D world, for a project's scenes. The guide's "3d" section
// (src/lib/video/skill/video.md in Nyxs) documents it.
export { World, useWorld } from "./World";
export type { CharacterShadows, WorldProps, WorldState } from "./World";
export { cameraAt, frameOn } from "./camera";
export type { CameraKey, CameraState, Shake } from "./camera";
export { LIGHTS, lightAt, mixHex, mixLight, resolveLight, sunDirection } from "./light";
export type { Light, LightKey, LightLook, LightName, LightPlan } from "./light";
export { NO_INK } from "./pipeline";
export type { InkOptions } from "./pipeline";
export { Character, ContactShadow } from "./Character";
export type { CharacterProps, ExpressionKey, PoseKey } from "./Character";
export { EXPRESSIONS, POSES } from "./poses";
export type { Expression, Face, Limb, Pose, PoseName, Reach } from "./poses";
export { shade } from "./puppet";
export type { Beard, Design, Drawing, ExtraAt, Hair, Hat, Held, HeldAt, Outfit, Worn, WornAt } from "./puppet";
export { paint } from "./paint";
export type { Paint } from "./paint";
export {
  Ball, Barrel, Block, Bush, Cloud, Crate, Cutout, Fence, Ground, Halo, Hills, House, Lamp, Pine, Post, Rock, Room, Sign, Strip, Table, Toon, Tree, Water,
  toonRamp,
} from "./stage";
export type { CutoutProps, HouseProps, RoomProps, ToonProps } from "./stage";
export { Burst, Dust, Fade, Flash, Floaters, Smoke, Sparks, SpeedLines, Trail, Weather } from "./fx";
export { clamp, dist3, glide, lerp, lerp3, pathAt, pathDistance, rnd, rnd1, smoother } from "./math";
export type { PathKey, Point, Vec2, Vec3 } from "./math";
