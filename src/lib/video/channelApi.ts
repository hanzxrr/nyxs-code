/** Typed wrappers for the channel's store (`src-tauri/src/video/channel.rs`). */
import { invoke } from "@/lib/ipc";

export interface Stored {
  revision: number;
  data: unknown;
}

export const readChannel = (workspace: string) => invoke<{ memory: Stored; youtube: Stored }>("video_channel_read", { workspace });

/** Refused when the stored one isn't at `revision`. Null deletes it. Answers the new revision. */
export const writeChannel = (workspace: string, part: "memory" | "youtube", revision: number, data: unknown) =>
  invoke<number>("video_channel_write", { workspace, part, revision, data });

/** Deletes what YouTube's API answered, of every project. False when something couldn't be deleted. */
export const forgetYouTubeData = async (): Promise<boolean> =>
  invoke<void>("video_channel_forget_youtube").then(
    () => true,
    () => false,
  );
