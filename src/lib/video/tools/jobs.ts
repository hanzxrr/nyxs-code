// The video runtime, installed on first use, and its slow jobs.

import { reportToolProgress } from "@/lib/toolProgress";
import { VideoToolError } from "@/lib/video/agentEdits";
import { cancelTool, onRuntimeProgress, onToolProgress, runtimeInstall, runtimeStatus } from "@/lib/video/videoApi";
import type { VideoCallContext } from "@/lib/video/videoControl";
import { errText } from "./shared";

const RUNTIME_STAGES: Record<string, string> = {
  copying: "Preparing the video runtime",
  installing: "Installing the video runtime",
  browser: "Downloading the render browser",
};

/** Installs the shared video runtime (Remotion, React, the engine) once per app, with its
 *  progress on the calling tool's chip. Whatever bundles or renders needs it. */
export async function ensureRuntime(toolCallId?: string): Promise<void> {
  const status = await runtimeStatus();
  if (status.installed) return;
  reportToolProgress(toolCallId, `${RUNTIME_STAGES.installing}…`);
  const unlisten = await onRuntimeProgress((p) => {
    const label = RUNTIME_STAGES[p.stage];
    if (!label) return;
    const pct = typeof p.progress === "number" ? ` ${Math.round(p.progress * 100)}%` : "";
    reportToolProgress(toolCallId, `${label}…${pct}`);
  });
  try {
    await runtimeInstall();
  } catch (e) {
    throw new VideoToolError(`Couldn't install the video runtime (first use only): ${errText(e)}. Check that Node.js is installed and the network is reachable, then try again.`);
  } finally {
    unlisten();
  }
}

let jobSeq = 0;

/** Runs a slow runtime job with its progress on the chip; stopping the turn cancels it. */
export async function withJob<T>(ctx: VideoCallContext, run: (jobId: string) => Promise<T>): Promise<T> {
  const jobId = `agent-${Date.now().toString(36)}-${++jobSeq}`;
  const off = await onToolProgress((p) => {
    if (p.jobId === jobId) reportToolProgress(ctx.toolCallId, `${p.stage}${typeof p.progress === "number" ? ` ${Math.round(p.progress * 100)}%` : ""}`);
  }).catch(() => () => undefined);
  const cancel = () => void cancelTool(jobId).catch(() => undefined);
  ctx.signal?.addEventListener("abort", cancel, { once: true });
  try {
    return await run(jobId);
  } finally {
    ctx.signal?.removeEventListener("abort", cancel);
    off();
  }
}
