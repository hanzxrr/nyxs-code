import React, { createContext, useContext, useEffect } from "react";
import * as Remotion from "remotion";
import type { CameraKey } from "./camera";
import { Character } from "./Character";
import { issuesAt, type Scene } from "./direct";
import type { Vec3 } from "./math";
import type { Stage } from "./place";
import type { Held } from "./puppet";
import { Post, Sign } from "./stage";
import { World, useWorld, type WorldProps } from "./World";

/** How the plan's issues start in the page's logs: nyxs/review.mjs reads them from there. */
export const PLAN_MARK = "[nyxs-plan]";

/** Set by nyxs/review.mjs when it draws frames to look at. */
const planning = () => Boolean((globalThis as { process?: { env?: Record<string, string> } }).process?.env?.NYXS_PLAN);
const internals = (Remotion as unknown as { Internals?: { useTimelinePosition?: () => number } }).Internals;

const SceneContext = createContext<Scene | null>(null);

/** The scene being played, inside `<Directed>`. */
export function useScene(): Scene {
  const scene = useContext(SceneContext);
  if (!scene) throw new Error("This has to be inside <Directed>.");
  return scene;
}

const Inside: React.FC<{ children: DirectedProps["children"] }> = ({ children }) => {
  const { frame } = useWorld();
  const list = Array.isArray(children) ? children : [children];
  return <>{list.map((child, i) => <React.Fragment key={i}>{typeof child === "function" ? child(frame) : child}</React.Fragment>)}</>;
};

type Child = React.ReactNode | ((frame: number) => React.ReactNode);

export type DirectedProps = Omit<WorldProps, "camera" | "children"> & {
  /** From `direct()`, made once at the top of the file and not inside a component. */
  scene: Scene;
  /** The place and the people; a function among them gets the frame, for what opens or lights up. */
  children?: Child | Child[];
};

/** A `<World>` whose camera comes from a directed scene. */
export const Directed: React.FC<DirectedProps> = ({ scene, shakes, children, ...world }) => {
  const frame = Remotion.useCurrentFrame();
  // A page is of a review or it isn't, so the hook is always called or never.
  const whole = planning() && internals?.useTimelinePosition ? internals.useTimelinePosition() : null;
  const start = whole === null ? 0 : whole - frame;
  useEffect(() => {
    if (whole === null || !scene.issues.length) return;
    console.log(PLAN_MARK + JSON.stringify(issuesAt(scene.issues, start)));
  }, [scene, start]);
  return (
    <World {...world} camera={scene.camera} shakes={shakes ? [...scene.shakes, ...shakes] : scene.shakes}>
      <SceneContext.Provider value={scene}>
        <Inside>{children}</Inside>
      </SceneContext.Provider>
    </World>
  );
};

export type ActorProps = {
  /** Its name in the scene's cast. */
  name: string;
  /** What draws it: a character of the library, or the kit's `Character` with a `design`. */
  as?: React.ElementType;
  /** The drawings of the props it may hold, by the names the scene uses. */
  holding?: Record<string, Held | readonly Held[]>;
  /** The prop `as` takes held things in (default `hold`, the kit's). */
  holdAs?: string;
  /** Degrees it sways on its feet, so nobody stands like a photo (default 1.2; 0 for none). */
  sway?: number;
  [prop: string]: unknown;
};

/** One of the scene's cast: where it is, what it does and what it holds on this frame. Nothing while it isn't in the scene. */
export const Actor: React.FC<ActorProps> = ({ name, as: Drawn = Character, holding, holdAs = "hold", sway = 1.2, ...rest }) => {
  const scene = useScene();
  const { frame } = useWorld();
  const now = scene.actor(name, frame);
  if (!now) return null;
  const held = scene.held(name, frame).flatMap((prop) => {
    const drawing = holding?.[prop];
    if (!drawing) throw new Error(`${name} holds "${prop}" at frame ${frame} and <Actor> has no drawing for it: give it in \`holding\`.`);
    return drawing;
  });
  return <Drawn tilt={sway * Math.sin(frame * 0.19 + now.seed * 1.7)} {...now} {...rest} {...(held.length ? { [holdAs]: held } : {})} />;
};

/**
 * The stage's marks and things drawn in the place, each with its name: one look tells whether they are
 * where the place's file says. For checking a place, never in a video.
 */
export const Marks: React.FC<{ stage: Stage }> = ({ stage }) => (
  <>
    {Object.entries(stage.marks).map(([name, m]) => (
      <group key={name}>
        <Post position={m.pos as [number, number, number]} radius={0.05} height={0.12} color={m.seat ? "#2f6fe0" : "#e0392f"} noShadow />
        <Sign text={name} position={m.pos as [number, number, number]} width={0.7} height={0.5} color="#fff3c4" />
      </group>
    ))}
    {Object.entries(stage.things).map(([name, t]) => (
      <group key={name} position={t.pos as [number, number, number]}>
        <mesh>
          <boxGeometry args={[t.size[0], t.size[1], 0.02]} />
          <meshBasicMaterial color="#19b36b" transparent opacity={0.35} depthTest={false} />
        </mesh>
        <Sign text={name} position={[0, t.size[1] / 2, 0.05]} width={0.6} post={false} color="#c8f7dc" />
      </group>
    ))}
    {Object.entries(stage.solids).map(([name, s]) => (
      <mesh key={name} position={[(s.min[0] + s.max[0]) / 2, (s.min[1] + s.max[1]) / 2, (s.min[2] + s.max[2]) / 2]}>
        <boxGeometry args={[s.max[0] - s.min[0], s.max[1] - s.min[1], s.max[2] - s.min[2]]} />
        <meshBasicMaterial color="#ffae00" transparent opacity={0.28} />
      </mesh>
    ))}
  </>
);

/** A camera from above and in front that sees a whole stage, to look at its marks. */
export function overview(stage: Stage): CameraKey[] {
  const points: Vec3[] = [...Object.values(stage.marks).map((m) => m.pos), ...Object.values(stage.things).map((t) => t.pos), ...Object.values(stage.solids).flatMap((s) => [s.min, s.max])];
  if (!points.length) return [{ at: 0, pos: [0, 5, 8], look: [0, 0.8, 0], fov: 40 }];
  const of = (i: 0 | 2) => [Math.min(...points.map((p) => p[i])), Math.max(...points.map((p) => p[i]))];
  const [x, z] = [of(0), of(2)];
  // Narrow pictures see little across: the width decides how far back.
  const span = Math.max((x[1] - x[0]) * 2.4, z[1] - z[0], 3);
  const centre: Vec3 = [(x[0] + x[1]) / 2, 0.6, (z[0] + z[1]) / 2];
  return [{ at: 0, pos: [centre[0], centre[1] + span * 0.95, centre[2] + span * 0.85], look: centre, fov: 44, push: 0 }];
}
