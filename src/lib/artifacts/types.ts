/** The kinds of artifact, in the order Claude's Artifacts page shows them ("Crea algo nuevo"). */
export const ARTIFACT_TYPES = ["document", "slides", "sheet", "design", "data", "whiteboard"] as const;

export type ArtifactKind = (typeof ARTIFACT_TYPES)[number];
/** "other": anything the agent made that isn't one of the kinds (a page, a tool, a game). */
export type ArtifactType = ArtifactKind | "other";

/** The kinds Claude still marks as Beta. */
export const BETA_TYPES: ReadonlySet<ArtifactType> = new Set(["sheet", "whiteboard"]);

export const isArtifactType = (v: unknown): v is ArtifactType => v === "other" || (ARTIFACT_TYPES as readonly unknown[]).includes(v);

export const ARTIFACT_NAME_MAX = 120;

/** An artifact as the app keeps it (`agent/artifacts.rs` stores it whole as JSON). */
export interface Artifact {
  id: string;
  name: string;
  type: ArtifactType;
  createdAt: number;
  /** When its page last changed. */
  updatedAt: number;
  /** When the user last opened it; Claude sorts by this by default. */
  openedAt: number;
  /** The page's current version (each write is one). */
  version: number;
  description?: string;
  /** Pinned in the sidebar ("Fijar en la barra lateral"). */
  pinned?: boolean;
  folderId?: string;
  projectId?: string;
  /** The session that made it or last changed it, where opening it continues. */
  sessionId?: string;
  workspace?: string | null;
  /** Set by the list, not saved: it has a thumbnail, taken at `thumbAt`. */
  thumb?: boolean;
  thumbAt?: number;
}

export interface ArtifactFolder {
  id: string;
  name: string;
  createdAt: number;
}
