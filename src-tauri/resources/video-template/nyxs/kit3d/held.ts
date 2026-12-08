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

/** Something flat held up in one hand to be looked at: a phone, a closed book, a tablet, a remote or a letter. */
export function heldFlat(kind: "phone" | "book" | "tablet" | "remote" | "letter", hand: "L" | "R" = "R"): Held {
  const [w, h] = ({ phone: [36, 72], book: [50, 66], tablet: [74, 108], remote: [24, 100], letter: [116, 64] } as const)[kind];
  return {
    hand,
    grip: "wrap",
    shape: kind,
    // In 2D: its front, upright in the hand.
    draw: (c) => {
      c.lineJoin = "round";
      c.fillStyle = ({ phone: "#1d1d26", book: "#b23a3a", tablet: "#b9bcc2", remote: "#2a2b30", letter: "#f1e9d6" } as const)[kind];
      c.strokeStyle = INK;
      c.lineWidth = 10;
      c.beginPath();
      c.roundRect(-w / 2, -h, w, h, kind === "phone" ? 8 : 3);
      c.fill();
      c.stroke();
      if (kind === "phone" || kind === "tablet") {
        c.fillStyle = "#7fc4ff";
        c.fillRect(-w / 2 + 5, -h + 8, w - 10, h - 16);
      }
    },
  };
}

/** A phone held up in one hand to look at. */
export const heldPhone = (hand: "L" | "R" = "R") => heldFlat("phone", hand);
/** A closed book held up in one hand. */
export const heldBook = (hand: "L" | "R" = "R") => heldFlat("book", hand);
/** A tablet held up in one hand to look at. */
export const heldTablet = (hand: "L" | "R" = "R") => heldFlat("tablet", hand);
/** A TV remote held up in one hand, the thumb on its keys. */
export const heldRemote = (hand: "L" | "R" = "R") => heldFlat("remote", hand);
/** A letter in its envelope held up in one hand to read the address. */
export const heldLetter = (hand: "L" | "R" = "R") => heldFlat("letter", hand);

/** Something taken with both hands: an open newspaper held up to read, or a box carried before the body. */
export function heldBoth(kind: "newspaper" | "box"): Held {
  const w = kind === "newspaper" ? 224 : 128;
  const h = kind === "newspaper" ? 152 : 92;
  return {
    hand: "R",
    grip: "wrap",
    shape: kind,
    // In 2D: its front, between the hands.
    draw: (c) => {
      c.fillStyle = kind === "newspaper" ? "#f2eee4" : "#c89a5e";
      c.strokeStyle = INK;
      c.lineWidth = 10;
      c.beginPath();
      c.roundRect(-w / 2, -h / 2, w, h, 4);
      c.fill();
      c.stroke();
    },
  };
}
/** An open newspaper held up in both hands to read. */
export const heldNewspaper = () => heldBoth("newspaper");
/** A cardboard box carried in both hands before the body. */
export const heldBox = () => heldBoth("box");

/** A briefcase carried by its handle at the side, the arm hanging with its weight. */
export function heldBriefcase(hand: "L" | "R" = "R", shape: "briefcase" | "handbag" = "briefcase"): Held {
  return {
    hand,
    grip: "wrap",
    shape,
    // In 2D: the case under its handle.
    draw: (c) => {
      c.lineJoin = c.lineCap = "round";
      c.strokeStyle = INK;
      c.lineWidth = 22;
      c.beginPath();
      c.arc(0, 12, 26, Math.PI, 0);
      c.stroke();
      c.strokeStyle = "#5c3818";
      c.lineWidth = 10;
      c.stroke();
      c.fillStyle = "#8a5229";
      c.strokeStyle = INK;
      c.lineWidth = 14;
      c.beginPath();
      c.roundRect(-78, 14, 156, 112, 14);
      c.fill();
      c.stroke();
    },
  };
}

/** A handbag carried by its strap at the side, like the briefcase. */
export const heldHandbag = (hand: "L" | "R" = "R") => heldBriefcase(hand, "handbag");

/**
 * Something taken round its handle or stems and carried before the waist, upright: a bunch of flowers or
 * a hammer. In 3D the fingers close on it (`grasp.ts`); the drawing is for 2D.
 */
export function heldUpright(kind: "bouquet" | "hammer", hand: "L" | "R" = "R"): Held {
  return {
    hand,
    grip: "wrap",
    shape: kind,
    draw: (c) => {
      c.lineJoin = c.lineCap = "round";
      c.strokeStyle = INK;
      c.lineWidth = 10;
      if (kind === "bouquet") {
        c.fillStyle = "#c9a271";
        c.beginPath();
        c.moveTo(-9, 70);
        c.lineTo(9, 70);
        c.lineTo(40, -70);
        c.lineTo(-40, -70);
        c.closePath();
        c.fill();
        c.stroke();
        for (const [x, y, col] of [[-22, -80, "#e8475c"], [0, -92, "#f6cf45"], [22, -80, "#f39ac0"]] as const) {
          c.fillStyle = col;
          c.beginPath();
          c.ellipse(x, y, 13, 17, 0, 0, Math.PI * 2);
          c.fill();
          c.stroke();
        }
      } else {
        c.fillStyle = "#d4a868";
        c.beginPath();
        c.roundRect(-7, -80, 14, 160, 6);
        c.fill();
        c.stroke();
        c.fillStyle = "#8e96a2";
        c.beginPath();
        c.roundRect(-40, -104, 80, 26, 6);
        c.fill();
        c.stroke();
      }
    },
  };
}
/** A bunch of flowers carried before the waist. */
export const heldBouquet = (hand: "L" | "R" = "R") => heldUpright("bouquet", hand);
/** A hammer carried upright by its handle. */
export const heldHammer = (hand: "L" | "R" = "R") => heldUpright("hammer", hand);

/**
 * Held in a way of its own (Figure.tsx): an open umbrella up over the head, a closed one hanging by its
 * crook, a pan held out level, a torch aimed ahead, a suitcase pulled behind. Real look only.
 */
export function heldTool(kind: "umbrella" | "umbrellaClosed" | "pan" | "knife" | "fork" | "flashlight" | "suitcase", hand: "L" | "R" = "R"): Held {
  return {
    hand,
    grip: "wrap",
    shape: kind,
    // In 2D: a plain silhouette of it from the hand.
    draw: (c) => {
      c.lineJoin = c.lineCap = "round";
      c.strokeStyle = INK;
      c.lineWidth = 10;
      c.fillStyle = kind === "umbrella" || kind === "umbrellaClosed" ? "#1c3354" : kind === "suitcase" ? "#2b5f7f" : "#2c2d31";
      c.beginPath();
      if (kind === "umbrella") {
        c.moveTo(-150, -300);
        c.quadraticCurveTo(0, -420, 150, -300);
        c.closePath();
        c.moveTo(0, -300);
        c.lineTo(0, 40);
      } else if (kind === "umbrellaClosed") c.roundRect(-14, 0, 28, 220, 12);
      else if (kind === "suitcase") c.roundRect(-90, 60, 180, 240, 20);
      else if (kind === "pan") c.ellipse(0, -140, 70, 22, 0, 0, Math.PI * 2);
      else c.roundRect(-6, -80, 12, 120, 5);
      c.fill();
      c.stroke();
    },
  };
}
/** An open umbrella held up over the head. */
export const heldUmbrella = (hand: "L" | "R" = "R") => heldTool("umbrella", hand);
/** A closed umbrella hanging by its crook at the side. */
export const heldClosedUmbrella = (hand: "L" | "R" = "R") => heldTool("umbrellaClosed", hand);
/** A frying pan held out level by its handle. */
export const heldPan = (hand: "L" | "R" = "R") => heldTool("pan", hand);
/** A torch aimed ahead, lit: it lights what it points at. */
export const heldFlashlight = (hand: "L" | "R" = "R") => heldTool("flashlight", hand);
/** A wheeled suitcase pulled behind by its handle. */
export const heldSuitcase = (hand: "L" | "R" = "R") => heldTool("suitcase", hand);
/** A knife in the right hand and a fork in the left, as one eats: pass both to `hold`. */
export const heldCutlery = (): Held[] => [heldTool("fork", "L"), heldTool("knife", "R")];

export type Drink = {
  kind?: "glass" | "mug" | "bottle" | "can" | "waterBottle" | "thermos" | "coffeeCup";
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
  // In 2D the tall ones are drawn as the bottle, the paper cup as the glass.
  const form = kind === "waterBottle" || kind === "thermos" ? "bottle" : kind === "coffeeCup" || kind === "can" ? "glass" : kind;
  const half = form === "bottle" ? 27 : 37;
  /** From the middle of the hand up to what touches the lips. */
  const top = form === "bottle" ? 128 : 66;
  const up = clamp(sip);
  // Its upper end comes to the lips, so it leans away from the hand's side.
  const lean = -k * lerp(0.04, 0.2, up);
  const lips: P = { x: -k * half, y: -top };
  const at: P = { x: lips.x * Math.cos(lean) - lips.y * Math.sin(lean), y: lips.x * Math.sin(lean) + lips.y * Math.cos(lean) };
  return {
    hand,
    // A mug or a bottle is taken round its side, not by a paper edge.
    grip: "wrap",
    // In 3D each one is a real object the fingers close on (`grasp.ts`); the drawing is for 2D.
    shape: kind,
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
        form === "bottle"
          ? "M-13 -128L13 -128L13 -78C13 -58 27 -58 27 -36L27 62Q27 70 19 70L-19 70Q-27 70 -27 62L-27 -36C-27 -58 -13 -58 -13 -78Z"
          : form === "mug"
            ? "M-37 -66L37 -66L37 40Q37 50 27 50L-27 50Q-37 50 -37 40Z"
            : "M-40 -66L40 -66L33 52L-33 52Z",
      );
      if (form === "mug") {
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
      c.fillStyle = form === "mug" ? "#f4efe6" : form === "bottle" ? color : "#eef6ff";
      c.fill(body);
      c.save();
      c.clip(body);
      if (form === "glass") {
        c.fillStyle = color;
        // What is in it stays level.
        c.translate(0, lerp(52, -56, clamp(full)));
        c.rotate(-lean);
        c.fillRect(-90, 0, 180, 200);
        c.rotate(lean);
        c.translate(0, -lerp(52, -56, clamp(full)));
      }
      c.fillStyle = "rgba(255,255,255,0.5)";
      c.fillRect(form === "bottle" ? -19 : -26, -60, 9, 120);
      c.fillStyle = "rgba(52,24,84,0.12)";
      c.fillRect(12, -140, 40, 220);
      c.restore();
    },
  };
}
