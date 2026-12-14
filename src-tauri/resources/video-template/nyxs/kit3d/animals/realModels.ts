// The models behind the real look's animals and birds (Sketchfab, CC BY 4.0: credited in CREDITOS.md, each
// with its LICENSE.txt beside it). Which clip does what, which bones the kit moves itself, and how big each is.
import type { RiggedSpec, Tint } from "./rigged";

/** Birds by kind. A kind without a model is drawn as before. */
export const BIRD_MODELS: Record<string, RiggedSpec> = {
  sparrow: {
    src: "media/song_sparrow/scene.gltf",
    length: 0.16,
    clips: {},
    bones: { neck: "Bone_5", head: "Bone.001_4", tail: "Bone.002_7" },
    hops: true,
    // Its own model made in flight, by the same author: it flaps there.
    flight: { src: "media/song_sparrow_in_flight/scene.gltf", length: 0.16, clips: { fly: "Wings Flapping" } },
  },
  robin: {
    src: "media/eurasian_robin/scene.gltf",
    length: 0.14,
    // It comes on a branch over a ground of its own.
    hide: /Cylinder|Plane/,
    clips: { stand: "Bird|land_idle_A1", walk: "Bird|land_hop_1", fly: "Bird|air_fly_A0", glide: "Bird|air_fly_A2" },
    bones: { head: "Head_0370", tail: "Tail_010" },
  },
  bluebird: {
    src: "media/eastern_blue_bird/scene.gltf",
    length: 0.17,
    clips: { stand: "Animation" },
    bones: { neck: "Neck_M_6", head: "Head_M_5", tail: "Tail1_M_3" },
    hops: true,
  },
  pigeon: {
    src: "media/pigeon/scene.gltf",
    length: 0.33,
    clips: { stand: "Animation" },
    bones: { neck: "Chicken_Neck_01_02SHJnt_49", head: "Chicken_Head_JawSHJnt_47", tail: "Chicken_Tail_01_01SHJnt_44" },
    legs: {
      legs: [
        { chain: ["Chicken_l_Leg_HipSHJnt_19", "Chicken_l_Leg_KneeSHJnt_18", "Chicken_l_Leg_AnkleSHJnt_17"], tip: "Chicken_l_Toe_01_01SHJnt_4", leg: "HL" },
        { chain: ["Chicken_r_Leg_HipSHJnt_39", "Chicken_r_Leg_KneeSHJnt_38", "Chicken_r_Leg_AnkleSHJnt_37"], tip: "Chicken_r_Toe_01_01SHJnt_36", leg: "HR" },
      ],
    },
  },
  crow: {
    src: "media/crow/scene.gltf",
    length: 0.46,
    // Its one clip: some seconds on the ground looking round and pecking, then it takes off and flies.
    clips: { stand: "root|TakeOff", fly: "root|TakeOff" },
    ranges: { stand: [0, 5], fly: [8.7, 10.4] },
    pin: "CROW__01",
    bones: { neck: "CROW_ Neck_04", head: "CROW_ Head_05" },
    legs: {
      legs: [
        { chain: ["CROW_ L Thigh_040", "CROW_ L Calf_041", "CROW_ L HorseLink_042"], tip: "CROW_ L Foot_043", leg: "HL" },
        { chain: ["CROW_ R Thigh_050", "CROW_ R Calf_051", "CROW_ R HorseLink_052"], tip: "CROW_ R Foot_053", leg: "HR" },
      ],
    },
  },
  hen: {
    src: "media/chicken/scene.gltf",
    length: 0.45,
    // Its clip runs, jumps and flaps by turns: it stands in one moment of it and the kit does the rest.
    clips: { stand: "Take 001" },
    ranges: { stand: [6.9, 6.91] },
    once: ["stand"],
    bones: { neck: "CHICKEN_-Neck1_03", head: "CHICKEN_-Head_05", tail: "CHICKEN_-Tail_015" },
    legs: {
      legs: [
        { chain: ["CHICKEN_-L-Thigh_028", "CHICKEN_-L-Calf_029", "CHICKEN_-L-HorseLink_030"], tip: "CHICKEN_-L-Foot_031", leg: "HL" },
        { chain: ["CHICKEN_-R-Thigh_016", "CHICKEN_-R-Calf_017", "CHICKEN_-R-HorseLink_018"], tip: "CHICKEN_-R-Foot_019", leg: "HR" },
      ],
    },
  },
  duck: {
    src: "media/duck_walk/scene.gltf",
    length: 0.58,
    clips: { stand: "walk", walk: "walk" },
    ranges: { stand: [0, 0.01] },
    once: ["stand"],
    bones: { neck: "Bip01_Neck_029_030", head: "Bip01_Head_031_032", tail: "Bip01_Tail_033_034" },
  },
  gull: {
    src: "media/seagull/scene.gltf",
    length: 0.56,
    clips: { stand: "ArmatureAction.006", fly: "ArmatureAction.006" },
    bones: { neck: "Bn-Neck_3", head: "Bn-Head_2", tail: "Bn-Tail_14" },
  },
};

/** Dogs and cats by kind. */
export const ANIMAL_MODELS: Record<string, RiggedSpec> = {
  dog: {
    src: "media/labrador_dog/scene.gltf",
    length: 1.0,
    height: 0.72,
    clips: { stand: "Animation" },
    bones: { neck: "Neck2_13", head: "Head_1", tail: "Tail2_36" },
    legs: {
      legs: [
        { chain: ["FrontUpperLeg.L_17", "FrontLowerLeg.L_16"], ik: "IKFrontLeg.L_47", leg: "FL" },
        { chain: ["FrontUpperLeg.R_20", "FrontLowerLeg.R_19"], ik: "IKFrontLeg.R_51", leg: "FR" },
        { chain: ["BackLeg.L_26", "BackUpperLeg.L_25", "BackLowerLeg.L_24"], ik: "IKBackLeg.L_45", leg: "HL" },
        { chain: ["BackLeg.R_30", "BackUpperLeg.R_29", "BackLowerLeg.R_28"], ik: "IKBackLeg.R_49", leg: "HR" },
      ],
      long: 1.25,
      spine: ["Torso_23", "Torso2_22", "Torso3_15"],
      loose: { bone: "neutral_bone_52", to: ["FFB.L_44", "FFB.R_48"] },
    },
  },
};

const wolfLeg = (side: "l" | "r", n: { hip: number; knee: number; ankle: number; ball: number }, front: boolean) =>
  front
    ? [`Wolf_${side}_FrontLeg_HipSHJnt_${n.hip}`, `Wolf_${side}_FrontLeg_KneeSHJnt_${n.knee}`, `Wolf_${side}_FrontLeg_AnkleSHJnt_${n.ankle}`]
    : [`Wolf_${side}_HindLeg_HipSHJnt_${n.hip}`, `Wolf_${side}_HindLeg_Knee1SHJnt_${n.knee}`, `Wolf_${side}_HindLeg_Knee2SHJnt_${n.ankle}`, `Wolf_${side}_HindLeg_AnkleSHJnt_${n.ball}`];

ANIMAL_MODELS.cat = {
  src: "media/bicolor_cat/scene.gltf",
  length: 0.75,
  height: 0.3,
  clips: { stand: "Animation" },
  bones: { neck: "Wolf_Neck_02SHJnt_15", head: "Wolf_Neck_TopSHJnt_14", tail: "Wolf_Tail_01_02SHJnt_37" },
  legs: {
    legs: [
      { chain: wolfLeg("l", { hip: 4, knee: 3, ankle: 2, ball: 1 }, true), tip: "Wolf_l_FrontLeg_BallSHJnt_1", leg: "FL" },
      { chain: wolfLeg("r", { hip: 10, knee: 9, ankle: 8, ball: 7 }, true), tip: "Wolf_r_FrontLeg_BallSHJnt_7", leg: "FR" },
      { chain: wolfLeg("l", { hip: 27, knee: 26, ankle: 25, ball: 24 }, false), tip: "Wolf_l_HindLeg_BallSHJnt_23", leg: "HL" },
      { chain: wolfLeg("r", { hip: 33, knee: 32, ankle: 31, ball: 30 }, false), tip: "Wolf_r_HindLeg_BallSHJnt_29", leg: "HR" },
    ],
    long: 1.15,
    spine: ["Wolf_Spine_01SHJnt_21", "Wolf_Spine_02SHJnt_20", "Wolf_Spine_03SHJnt_19", "Wolf_Spine_04SHJnt_18"],
  },
};

/** The dog's coats over its own (a yellow labrador's) colours. */
export const ANIMAL_TINTS: Record<string, Record<string, Tint | undefined>> = {
  dog: {
    golden: { color: "#f7e2c8", saturation: 0.85, gamma: 1.05 },
    shepherd: { color: "#d9a777", saturation: 0.95, gamma: 1.12, saddle: { color: "#1f1a18", amount: 0.95, from: 0.4 } },
    white: { color: "#fff9f0", saturation: 0.15, gamma: 0.6 },
    black: { color: "#4a4440", saturation: 0.2, gamma: 1.9 },
  },
  cat: {
    orange: undefined,
    grey: { color: "#c4c4ca", saturation: 0, gamma: 1.1 },
    black: { color: "#4a4648", saturation: 0, gamma: 2.2 },
    white: { color: "#fffaf4", saturation: 0.05, gamma: 0.55 },
  },
};
