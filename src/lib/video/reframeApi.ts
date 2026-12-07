import { invoke } from "@/lib/ipc";
import type { ReframeAnalysis } from "./reframe";

/** Where the faces are in an asset, between two times, sampled at `fps`: the detector behind the
 *  editor's 9:16 dialog and the agent's `reframe`. Progress arrives as `video-tool-progress`. */
export interface ReframeDetectRequest {
  assetId: string;
  fromMs: number;
  toMs: number;
  fps: number;
}

export const detectFaces = (workspace: string, slug: string, request: ReframeDetectRequest, jobId: string) =>
  invoke<ReframeAnalysis>("video_reframe_detect", { workspace, slug, request, jobId });

/** Stops a running detection (and its model download). */
export const cancelReframe = (jobId: string) => invoke<void>("video_tool_cancel", { jobId });
