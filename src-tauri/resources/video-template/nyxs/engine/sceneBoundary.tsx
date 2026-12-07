// Kept apart from sceneClip.tsx (and free of remotion) so Nyxs can test it directly: one scene's
// failure must never reach the Player, which would stop the whole video.
import React from "react";
import { sceneModuleName } from "./schema";
import type { SceneClip } from "./schema";

/** The player page carries these on the window; renders and the app's own timeline don't. */
type SceneWindow = Window & {
  __nyxsBoot?: { post?: (msg: Record<string, unknown>) => void };
  __nyxsUi?: { sceneUnavailable?: string };
};

function report(type: "sceneError" | "sceneOk", clip: SceneClip, error?: Error) {
  if (typeof window === "undefined") return;
  const win = window as SceneWindow;
  const message = error ? error.message : undefined;
  win.__nyxsBoot?.post?.({
    type,
    clipId: clip.id,
    file: sceneModuleName(clip.file),
    exportName: clip.exportName,
    ...(message ? { message, ...(error?.stack ? { stack: error.stack } : {}) } : {}),
  });
}

function unavailableText(): string {
  if (typeof window === "undefined") return "Scene unavailable";
  return (window as SceneWindow).__nyxsUi?.sceneUnavailable ?? "Scene unavailable";
}

/** What the clip shows instead of the scene, inside its own frame: quiet, not an error screen. */
export const SceneUnavailable: React.FC = () => (
  <div
    style={{
      position: "absolute",
      inset: 0,
      display: "flex",
      flexDirection: "column",
      alignItems: "center",
      justifyContent: "center",
      gap: 16,
      background: "rgba(16, 16, 18, 0.5)",
      color: "rgba(255, 255, 255, 0.72)",
      // Composition pixels: at a 1080p composition shown in the panel this reads as ~14 px.
      font: "500 36px/1.35 system-ui, -apple-system, Segoe UI, sans-serif",
      textAlign: "center",
      padding: "0 8%",
    }}
  >
    <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="2.5" y="5" width="19" height="14" rx="2" />
      <path d="M7 5v14M17 5v14M2.5 9.5H7M2.5 14.5H7M17 9.5h4.5M17 14.5h4.5" />
      <path d="M10 12h4" />
    </svg>
    <span>{unavailableText()}</span>
  </div>
);

/**
 * One scene's own error boundary: a scene that fails to render shows the quiet frame above and
 * the rest of the video keeps playing, instead of the whole Player stopping on the error.
 */
export class SceneBoundary extends React.Component<{ clip: SceneClip; children: React.ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidMount() {
    if (!this.state.error) report("sceneOk", this.props.clip);
  }

  componentDidCatch(error: Error) {
    report("sceneError", this.props.clip, error);
  }

  componentDidUpdate(prev: { clip: SceneClip }) {
    // New props for the same clip (the agent fixed it, or an edit changed its data) get a fresh try.
    if (this.state.error && prev.clip.props !== this.props.clip.props) this.setState({ error: null });
  }

  render() {
    return this.state.error ? <SceneUnavailable /> : this.props.children;
  }
}