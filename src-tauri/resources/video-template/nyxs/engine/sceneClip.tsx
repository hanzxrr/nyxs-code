import React, { useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { continueRender, delayRender } from "remotion";
import { importScene } from "./sceneLoader";
import { loadLimit } from "./loadLimit";
import { SceneBoundary, SceneUnavailable } from "./sceneBoundary";
import { scenePreviews } from "./scenePreview";
import { PreviewedScene } from "./scenePreviewClip";
import { sceneModuleName } from "./schema";
import type { SceneClip } from "./schema";

type SceneModule = Record<string, unknown>;

const modules = new Map<string, Promise<SceneModule>>();

/** Bumped when the page swaps in rebuilt scenes (prebuild.mjs `reloadScenes`): every scene clip loads its file again. */
let scenesVersion = 0;
const onScenes = new Set<() => void>();
if (typeof window !== "undefined") {
  window.addEventListener("nyxs:scenes", () => {
    scenesVersion++;
    modules.clear();
    onScenes.forEach((f) => f());
  });
}
const subscribeScenes = (f: () => void) => {
  onScenes.add(f);
  return () => {
    onScenes.delete(f);
  };
};

function loadScene(file: string): Promise<SceneModule> {
  const name = sceneModuleName(file);
  let p = modules.get(name);
  if (!p) {
    p = importScene(name).catch((err: unknown) => {
      modules.delete(name);
      const reason = err instanceof Error ? err.message : String(err);
      throw new Error(`Could not load scene "scenes/${name}.tsx": ${reason}`);
    });
    modules.set(name, p);
  }
  return p;
}

type State = { key: string; component?: React.ComponentType<Record<string, unknown>>; error?: Error };

function pickExport(mod: SceneModule, clip: SceneClip): React.ComponentType<Record<string, unknown>> {
  const exported = mod[clip.exportName];
  const isComponent =
    typeof exported === "function" || (typeof exported === "object" && exported !== null && "$$typeof" in exported);
  if (!isComponent) {
    const names = Object.keys(mod).filter((k) => typeof mod[k] === "function" || (typeof mod[k] === "object" && mod[k] !== null));
    throw new Error(
      `Scene "scenes/${sceneModuleName(clip.file)}.tsx" has no component export "${clip.exportName}". Exports: ${names.join(", ") || "none"}.`,
    );
  }
  return exported as React.ComponentType<Record<string, unknown>>;
}

/** A scene clip: the scene itself, and in the player its smooth preview while it plays. */
export const SceneContent: React.FC<{ clip: SceneClip; visibleFrames: number }> = ({ clip, visibleFrames }) => {
  const previews = scenePreviews();
  if (!previews) return <LiveScene clip={clip} />;
  return <PreviewedScene clip={clip} visibleFrames={visibleFrames} previews={previews} scene={(onLoaded) => <LiveScene clip={clip} onLoaded={onLoaded} />} />;
};

/** Renders a scene (the project's scenes/ or a built-in one), holding the render until it is loaded. */
const LiveScene: React.FC<{ clip: SceneClip; onLoaded?: () => void }> = ({ clip, onLoaded }) => {
  const version = useSyncExternalStore(subscribeScenes, () => scenesVersion, () => 0);
  const key = `${sceneModuleName(clip.file)}#${clip.exportName}@${version}`;
  const [state, setState] = useState<State>({ key: "" });
  const [initialHandle] = useState(() => delayRender(`Loading scene ${clip.file}`, { timeoutInMilliseconds: loadLimit() }));
  const [initialUsed] = useState(() => ({ current: false }));

  useEffect(() => {
    const handle = initialUsed.current ? delayRender(`Loading scene ${clip.file}`, { timeoutInMilliseconds: loadLimit() }) : initialHandle;
    initialUsed.current = true;
    let cancelled = false;
    loadScene(clip.file)
      .then((mod) => {
        if (!cancelled) setState({ key, component: pickExport(mod, clip) });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const error = err instanceof Error ? err : new Error(String(err));
        setState({ key, error });
        if (typeof window !== "undefined") {
          (window as Window & { __nyxsBoot?: { post?: (msg: Record<string, unknown>) => void } }).__nyxsBoot?.post?.({
            type: "sceneError",
            clipId: clip.id,
            file: sceneModuleName(clip.file),
            exportName: clip.exportName,
            message: error.message,
            ...(error.stack ? { stack: error.stack } : {}),
          });
        }
      })
      .finally(() => continueRender(handle));
    return () => {
      cancelled = true;
    };
    // Reload only when the file or export changes, not when props change.
  }, [key]);

  const settled = state.key === key;
  useLayoutEffect(() => {
    if (settled) onLoaded?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled]);

  if (state.key === key && state.error) return <SceneUnavailable />;
  // While an edited version of the same scene loads, the one before stays on screen.
  const sameScene = state.key.replace(/@\d+$/, "") === key.replace(/@\d+$/, "");
  if (!state.component || (state.key !== key && !sameScene)) return null;
  const Component = state.component;
  return (
    <SceneBoundary clip={clip}>
      <Component {...(clip.props ?? {})} />
    </SceneBoundary>
  );
};
