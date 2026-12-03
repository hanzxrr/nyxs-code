import { useSyncExternalStore } from "react";
import { isVideoChatOnScreen } from "./videoControl";

/** The video whose publish dialog is open: a package of the list, or an MP4 (its package is found,
 *  or made when the user saves or uploads). */
export interface PublishReview {
  workspace: string;
  id?: string;
  videoPath?: string;
  /** The video project the MP4 came from, and its name for the first title. */
  project?: string;
  projectName?: string;
}

let current: PublishReview | null = null;
let hosts = 0;
const listeners = new Set<() => void>();

function set(next: PublishReview | null): void {
  current = next;
  for (const l of [...listeners]) l();
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}

export const currentReview = (): PublishReview | null => current;

export function usePublishReview(): PublishReview | null {
  return useSyncExternalStore(subscribe, currentReview, currentReview);
}

/** The app's window says it can show the dialog. */
export function registerPublishHost(): () => void {
  hosts++;
  return () => void hosts--;
}

/** The user's own buttons. The dialog is modal, so there is never another one open. */
export function openPublishReview(review: PublishReview): void {
  set(review);
}

export function closePublishReview(): void {
  set(null);
}

/** Why the agent's request didn't open the dialog. */
export type ReviewAnswer = "opened" | "otherChat" | "busy" | "unavailable";

/** The agent asks for the dialog. It only shows it: uploading takes the user's own press there. */
export function requestPublishReview(request: { chat?: string; workspace: string; id: string }): ReviewAnswer {
  if (!hosts) return "unavailable";
  if (!isVideoChatOnScreen(request.chat)) return "otherChat";
  if (current) return "busy";
  set({ workspace: request.workspace, id: request.id });
  return "opened";
}
