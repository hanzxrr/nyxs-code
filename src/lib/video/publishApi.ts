/** Typed wrappers for the publish backend (`src-tauri/src/video/publish.rs`). */
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { invoke } from "@/lib/ipc";

export type Visibility = "private" | "scheduled" | "unlisted" | "public";
export type PublishStatus = "draft" | "uploading" | "uploaded" | "failed" | "unconfirmed";

/** YouTube's ids of the categories offered for a video (the backend's `Category`). */
export const PUBLISH_CATEGORIES = ["27", "1", "2", "10", "15", "17", "19", "20", "22", "23", "24", "25", "26", "28"] as const;
export type PublishCategory = (typeof PUBLISH_CATEGORIES)[number];

export interface PublishSource {
  title: string;
  url: string;
}

/** A date and time as the user wrote them, in their time zone (IANA name). */
export interface PublishSlot {
  /** YYYY-MM-DD */
  date: string;
  /** HH:MM */
  time: string;
  timeZone: string;
}

export interface PublishPackage {
  /** Empty for a new one. */
  id: string;
  revision: number;
  project: string | null;
  videoPath: string;
  title: string;
  description: string;
  sources: PublishSource[];
  /** What goes before the sources, in the video's language. */
  sourcesLabel: string;
  /** What goes before the credits of the library's CC BY models the video shows, in its language.
   *  The credits themselves are added by the backend from the render's `<video>.assets.json`. */
  creditsLabel: string;
  language: string;
  category: PublishCategory;
  realisticAi: boolean | null;
  madeForKids: boolean | null;
  visibility: Visibility;
  publishAt: PublishSlot | null;
  status: PublishStatus;
  videoId: string | null;
  answeredPrivacy: string | null;
  error: string | null;
  createdAt: number;
  updatedAt: number;
  uploadedAt: number | null;
  /** The file that went up: a new export over the same path is another video. */
  uploadedStamp: string | null;
}

export interface PublishIssue {
  code: string;
  level: "error" | "warning";
  /** In English, for the agent. */
  message: string;
  params?: Record<string, string | number>;
}

export interface PublishFileFacts {
  size: number;
  stamp: string;
  durationSecs: number;
  pictureSecs: number;
  readSecs: number;
  width: number;
  height: number;
  hasAudio: boolean;
  loudnessLufs: number | null;
  peakDb: number | null;
  readErrors: string | null;
}

export interface PublishCheck {
  facts: PublishFileFacts | null;
  issues: PublishIssue[];
  description: string;
}

/** What the publish dialog showed when the user pressed its button. */
export interface PublishConfirmation {
  id: string;
  revision: number;
  fileStamp: string;
  publishAtUtc: string | null;
}

export const emptyPackage = (): PublishPackage => ({
  id: "",
  revision: 0,
  project: null,
  videoPath: "",
  title: "",
  description: "",
  sources: [],
  sourcesLabel: "",
  creditsLabel: "",
  language: "",
  category: "27",
  realisticAi: null,
  madeForKids: null,
  visibility: "private",
  publishAt: null,
  status: "draft",
  videoId: null,
  answeredPrivacy: null,
  error: null,
  createdAt: 0,
  updatedAt: 0,
  uploadedAt: null,
  uploadedStamp: null,
});

export const listPackages = (workspace: string) => invoke<PublishPackage[]>("video_publish_list", { workspace });

/** A finished MP4 of a project. */
export interface VideoExport {
  path: string;
  name: string;
  modifiedAt: number;
}

/** A project's MP4 files in `out/`, newest first. */
export const listExports = (workspace: string, slug: string) => invoke<VideoExport[]>("video_publish_exports", { workspace, slug });

/** The path of a picture of the video, in the app's data folder, for `convertFileSrc`. */
export const videoFrame = (workspace: string, path: string) => invoke<string>("video_publish_frame", { workspace, path });

type PackageSaved = (workspace: string, pkg: PublishPackage) => unknown;

const savedListeners = new Set<PackageSaved>();

/** Told after each save that worked. Nothing waits for it, and its errors stay with it. */
export function onPackageSaved(cb: PackageSaved): () => void {
  savedListeners.add(cb);
  return () => void savedListeners.delete(cb);
}

/** Refused when the stored package changed since `revision`. */
export async function savePackage(workspace: string, pkg: PublishPackage): Promise<PublishPackage> {
  const saved = await invoke<PublishPackage>("video_publish_save", { workspace, package: pkg });
  for (const cb of savedListeners) void Promise.resolve().then(() => cb(workspace, { ...saved })).catch(() => undefined);
  return saved;
}

export const deletePackage = (workspace: string, id: string) => invoke<void>("video_publish_delete", { workspace, id });

/** Needs the video runtime installed: it reads the whole file with its ffmpeg. */
export const checkPackage = (pkg: PublishPackage, publishAtUtc: string | null) => invoke<PublishCheck>("video_publish_check", { package: pkg, publishAtUtc });

/** Sends the video. Only the publish dialog's button may call it (a test checks nothing else does). */
export const uploadConfirmedPackage = (workspace: string, confirmed: PublishConfirmation, accessToken: string) =>
  invoke<PublishPackage>("video_publish_upload", { workspace, confirmed, accessToken });

export const cancelUpload = (id: string) => invoke<void>("video_publish_cancel", { id });

export const onUploadProgress = (cb: (p: { id: string; sent: number; total: number }) => void): Promise<UnlistenFn> =>
  listen<{ id: string; sent: number; total: number }>("video-publish-progress", (e) => cb(e.payload));
