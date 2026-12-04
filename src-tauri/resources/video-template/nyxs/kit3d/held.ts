import { clamp, lerp } from "./math";
import { INK, type Held } from "./puppet";
import type { P } from "./rig";

type Ctx = CanvasRenderingContext2D;
type Places = Parameters<Exclude<NonNullable<Held["to"]>, string>>[0];

export type Sheet = {
  /** Design units: a character is about 900 tall and its head 300 wide. */
  width: number;
  height: number;
  /** Draws what is on it, from its top left corner. */
  draw?: (c: Ctx, width: number, height: number) => void;
  paper?: string;
  /** Its middle (default: in front of the chest, under the chin). */
  at?: P | ((places: Places) => P);
  /** "both" (default): one hand at each side. One hand takes it by its lower edge. */
  hands?: "both" | "L" | "R";
  /** Degrees, clockwise. */
  tilt?: number;
  /** 0..1 how much the arms go there, to bring it up and down. */
  reach?: number;
  /** Where the hands take it, from its upper edge (-1) to its lower one (1). Default: as high as the chest, so the arms stay bent. */
  low?: number;
};

/** Ink around a sheet, as heavy as the character's own. */
function page(c: Ctx, s: Sheet) {
  c.save();
  c.lineJoin = "round";
  c.lineWidth = 16;
  c.strokeStyle = INK;
  c.strokeRect(0, 0, s.width, s.height);
  c.fillStyle = s.paper ?? "#fff6e4";
  c.fillRect(0, 0, s.width, s.height);
  c.beginPath();
  c.rect(0, 0, s.width, s.height);
  c.clip();
  s.draw?.(c, s.width, s.height);
  c.restore();
}

/**
 * A newspaper, a photo, a letter or a picture, really held: its edge is in the hand, with the fingers over
 * it and the thumb behind. It follows the hands, so it never floats nor gets pierced by them.
 */
export function heldSheet(s: Sheet): Held[] {
  const tilt = ((s.tilt ?? 0) * Math.PI) / 180;
  const middle = (places: Places): P => (typeof s.at === "function" ? s.at(places) : s.at ?? { x: places.chest.x, y: Math.max(places.chest.y + 30, places.chest.y - 66 + s.height / 2) });
  /** How far under its middle the hands take it. */
  const low = (places: Places): number =>
    s.low === undefined ? clamp(places.chest.y + 44 - middle(places).y, -s.height * 0.38, s.height * 0.38) : clamp(s.low, -1, 1) * s.height * 0.5;
  // The drawing only knows the hands: it takes it from where they were sent in this same frame.
  let taken = 0;
  const from = (places: Places, x: number, y: number): P => {
    const m = middle(places);
    return { x: m.x + x * Math.cos(tilt) - y * Math.sin(tilt), y: m.y + x * Math.sin(tilt) + y * Math.cos(tilt) };
  };
  // The arms stay under the head: the sheet covers them, and over it their shoulders would show on the chin.
  const common = { grip: "edge" as const, over: false, ...(s.reach === undefined ? {} : { reach: s.reach }) };
  if (s.hands === "L" || s.hands === "R") {
    const k = s.hands === "L" ? -1 : 1;
    const x = k * s.width * 0.16;
    return [
      {
        ...common,
        hand: s.hands,
        to: (places) => from(places, x, s.height * 0.5),
        into: tilt - Math.PI / 2,
        draw: (c) => {
          c.rotate(tilt);
          c.translate(-s.width / 2 - x, -s.height);
          page(c, s);
        },
      },
    ];
  }
  return [
    { ...common, hand: "L", to: (places) => from(places, -s.width / 2, low(places)), into: tilt - 0.08, draw: () => {} },
    {
      ...common,
      hand: "R",
      to: (places) => {
        taken = low(places);
        return from(places, s.width / 2, taken);
      },
      into: tilt + Math.PI + 0.08,
      draw: (c, { other }) => {
        // Between the hands wherever they got: an arm that can't reach makes it a little smaller, not float.
        const apart = Math.hypot(other.x, other.y) || 1;
        const going = clamp(s.reach ?? 1);
        const k = lerp(1, clamp(apart / s.width, 0.6, 1.2), going);
        c.translate(other.x / 2, other.y / 2);
        c.rotate(Math.atan2(-other.y, -other.x));
        c.scale(k, k);
        c.translate(-s.width / 2, -s.height / 2 - taken);
        page(c, s);
      },
    },
  ];
}

export type Drink = {
  kind?: "glass" | "mug" | "bottle";
  hand?: "L" | "R";
  /** Of what is in it. */
  color?: string;
  /** 0..1 how full. */
  full?: number;
  /** 0 where the pose has the hand .. 1 at the mouth. */
  sip?: number;
};

/** A glass, a mug or a bottle, taken by its side with the fingers round it, and to the mouth. */
export function heldDrink({ kind = "glass", hand = "R", color = "#d98a34", full = 0.7, sip = 1 }: Drink = {}): Held {
  const k = hand === "L" ? -1 : 1;
  const half = kind === "bottle" ? 27 : 37;
  /** From the middle of the hand up to what touches the lips. */
  const top = kind === "bottle" ? 128 : 66;
  const up = clamp(sip);
  // Its upper end comes to the lips, so it leans away from the hand's side.
  const lean = -k * lerp(0.04, 0.2, up);
  const lips: P = { x: -k * half, y: -top };
  const at: P = { x: lips.x * Math.cos(lean) - lips.y * Math.sin(lean), y: lips.x * Math.sin(lean) + lips.y * Math.cos(lean) };
  return {
    hand,
    grip: "edge",
    over: false,
    reach: up,
    to: ({ mouth }) => ({ x: mouth.x - at.x, y: mouth.y + 8 - at.y }),
    into: (k > 0 ? Math.PI : 0) + lean,
    span: half * 1.36,
    draw: (c) => {
      c.rotate(lean);
      c.translate(-k * half, 0);
      c.lineJoin = c.lineCap = "round";
      const body = new Path2D(
        kind === "bottle"
          ? "M-13 -128L13 -128L13 -78C13 -58 27 -58 27 -36L27 62Q27 70 19 70L-19 70Q-27 70 -27 62L-27 -36C-27 -58 -13 -58 -13 -78Z"
          : kind === "mug"
            ? "M-37 -66L37 -66L37 40Q37 50 27 50L-27 50Q-37 50 -37 40Z"
            : "M-40 -66L40 -66L33 52L-33 52Z",
      );
      if (kind === "mug") {
        // Its handle is on the other side: the hand is round the mug.
        const ear = new Path2D(`M${-k * 34} -38C${-k * 78} -40 ${-k * 78} 26 ${-k * 34} 22`);
        c.strokeStyle = INK;
        c.lineWidth = 30;
        c.stroke(ear);
        c.strokeStyle = "#f4efe6";
        c.lineWidth = 14;
        c.stroke(ear);
      }
      c.strokeStyle = INK;
      c.lineWidth = 16;
      c.stroke(body);
      c.fillStyle = kind === "mug" ? "#f4efe6" : kind === "bottle" ? color : "#eef6ff";
      c.fill(body);
      c.save();
      c.clip(body);
      if (kind === "glass") {
        c.fillStyle = color;
        // What is in it stays level.
        c.translate(0, lerp(52, -56, clamp(full)));
        c.rotate(-lean);
        c.fillRect(-90, 0, 180, 200);
        c.rotate(lean);
        c.translate(0, -lerp(52, -56, clamp(full)));
      }
      c.fillStyle = "rgba(255,255,255,0.5)";
      c.fillRect(kind === "bottle" ? -19 : -26, -60, 9, 120);
      c.fillStyle = "rgba(52,24,84,0.12)";
      c.fillRect(12, -140, 40, 220);
      c.restore();
    },
  };
}
