import { BackendError, invoke } from "@/lib/ipc";
import { connectorCallbackPage } from "@/lib/oauthPage";

// The user's YouTube channel, signed in with their own Google project ("Personal" user type). The
// sign-in, its tokens and every request with them are in Rust (src-tauri/src/connectors/youtube.rs):
// from here it's connected, asked and disconnected, and no token ever comes.

export type YouTubePermissionId = "upload" | "channel" | "results";

interface YouTubePermission {
  id: YouTubePermissionId;
  /** Without it there is nothing to connect for. The user may leave the others unticked. */
  required: boolean;
  /** Only looks: it can't upload or change anything. */
  readOnly: boolean;
}

/** What Google asks the user for, all at once (the scopes are in Rust). The connect dialog has a
 *  line for each. */
export const YOUTUBE_PERMISSIONS: readonly YouTubePermission[] = [
  { id: "upload", required: true, readOnly: false },
  // To show which channel a video goes to, as YouTube's policies require.
  { id: "channel", required: true, readOnly: true },
  // Reports ask for this one and the channel's.
  { id: "results", required: false, readOnly: true },
];

export interface YouTubeClient {
  clientId: string;
  clientSecret: string;
}

export interface YouTubeChannel {
  id: string;
  title: string;
  thumbnail: string | null;
}

const AUTH_CODES = ["notConnected", "signInExpired", "missingScope", "noRefreshToken", "noChannel", "badClient", "webClient", "notSaved", "cancelled", "google"] as const;
export type YouTubeAuthCode = (typeof AUTH_CODES)[number];

export class YouTubeAuthError extends Error {
  readonly code: YouTubeAuthCode;
  constructor(code: YouTubeAuthCode, message: string) {
    super(message);
    this.name = "YouTubeAuthError";
    this.code = code;
  }
}

/** Reads the file Google gives for a "Desktop app" client. */
export function parseClientFile(text: string): YouTubeClient {
  let json: { installed?: Record<string, unknown>; web?: unknown } | null;
  try {
    json = JSON.parse(text) as typeof json;
  } catch {
    throw new YouTubeAuthError("badClient", "That isn't the JSON file Google gives for an OAuth client.");
  }
  if (json?.web) throw new YouTubeAuthError("webClient", "That client is of type Web: create one of type Desktop app.");
  return checkClient({ clientId: String(json?.installed?.client_id ?? ""), clientSecret: String(json?.installed?.client_secret ?? "") });
}

export function checkClient(client: YouTubeClient): YouTubeClient {
  const clientId = client.clientId.trim();
  const clientSecret = client.clientSecret.trim();
  if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(clientId) || !clientSecret) {
    throw new YouTubeAuthError("badClient", "The client ID ends in .apps.googleusercontent.com, and it needs its client secret.");
  }
  return { clientId, clientSecret };
}

/** One of Rust's `youtube_` commands, with the sign-in's problems as a `YouTubeAuthError`. */
async function ask<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(cmd, args);
  } catch (e) {
    const code = e instanceof BackendError ? AUTH_CODES.find((c) => c === e.code) : undefined;
    throw code ? new YouTubeAuthError(code, (e as Error).message) : e;
  }
}

export const isYouTubeConnected = () => ask<boolean>("youtube_connected").catch(() => false);

/** Signs in through the user's own browser (Google refuses sign-ins inside an app's window). */
export async function connectYouTube(input: YouTubeClient, signal?: AbortSignal): Promise<YouTubeChannel> {
  const client = checkClient(input);
  const page = await connectorCallbackPage("YouTube", { color: "#FF0033" });
  const cancelled = () => new YouTubeAuthError("cancelled", "The sign-in was cancelled.");
  if (signal?.aborted) throw cancelled();
  const flow = crypto.randomUUID();
  const cancel = () => void invoke("connector_sign_in_cancel", { flow }).catch(() => undefined);
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    return await ask<YouTubeChannel>("youtube_connect", { flow, ...client, page });
  } catch (e) {
    throw signal?.aborted ? cancelled() : e;
  } finally {
    signal?.removeEventListener("abort", cancel);
  }
}

/** Resolves when the sign-in can upload right now: it's renewed if it was about to lapse. */
export const youtubeReady = () => ask<void>("youtube_ready");

/** Whether the user let Nyxs read the channel's results (they may leave it unticked). */
export const canReadYouTubeResults = () => ask<boolean>("youtube_can_read").catch(() => false);

/** The channel videos would go to, for the publish dialog. Asked each time, so it isn't kept. */
export const youtubeChannel = () => ask<YouTubeChannel>("youtube_channel", { reading: false });

/** The channel, asked with the token that can only look. Whatever reads the channel uses this and
 *  `youtubeRead`, never the sign-in that can upload. */
export const youtubeReadChannel = () => ask<YouTubeChannel>("youtube_channel", { reading: true });

/** YouTube's answer to a list of videos (Data API) or a report (Analytics API), with the token
 *  that can only look. Rejects when it couldn't be reached. */
export const youtubeRead = (report: "videos" | "analytics", params: Record<string, string>) =>
  ask<{ status: number; body: Record<string, unknown> }>("youtube_read", { report, params });

export interface Disconnected {
  /** False when Google couldn't be told: the user can take the access back in their account. */
  told: boolean;
  /** False when what was read from YouTube couldn't all be deleted. */
  forgotten: boolean;
}

/** Forgets the sign-in here, deletes what was read with it and takes the access back at Google. */
export const disconnectYouTube = () => ask<Disconnected>("youtube_disconnect");
