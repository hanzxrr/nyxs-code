import type { EffortLevel } from "@/lib/effort";

/** Where a project's threads run: a worktree of its folder on this computer, or the Nyxs cloud
 *  (Phase 3 of docs/proyectos-nube-spec.md; shown but not offered yet). */
export type ThreadWhere = "local" | "cloud";

/** A thread's state as stored in its session's meta. `working` while a turn runs on it, the rest
 *  set by its `report` tool, its turn ending (`review`) or the coordinator (`resolved`, `idle`). */
export type ThreadStatus = "working" | "needs_input" | "review" | "resolved" | "failed" | "idle";

export const THREAD_STATUSES: readonly ThreadStatus[] = ["working", "needs_input", "review", "resolved", "failed", "idle"];

/** A folder on this computer, a remote URL, or both. */
export interface ProjectRepo {
  path?: string;
  gitUrl?: string;
  branch?: string;
}

export interface ProjectDefaults {
  /** The model new threads run on; the coordinator's when unset. */
  model?: string;
  effort?: EffortLevel;
  where: ThreadWhere;
}

export interface Project {
  id: string;
  name: string;
  createdAt: number;
  repos: ProjectRepo[];
  /** Instructions for every session of the project (at most PROJECT_INSTRUCTIONS_MAX chars). */
  instructions: string;
  defaults: ProjectDefaults;
  /** The session the user talks to: it answers quick questions and opens threads. */
  coordinatorChatId: string;
  /** The memory file, relative to the app's data folder. */
  memoryPath: string;
  /** Every folder its sessions were saved in, its coordinator's first: they stay listed (and
   *  deleted with it) after the linked folder changes. */
  sessionFolders?: string[];
  /** Unpinned projects leave the sidebar and the page's Pinned section. Projects saved before
   *  pinning existed have no flag and count as pinned, so none left the sidebar. */
  pinned?: boolean;
  /** Archived projects leave the sidebar and go last on the Projects page. */
  archivedAt?: number;
  /** Which of its sessions' notifications reach the user; "coordinator" when unset. */
  notify?: ProjectNotify;
  /** Its icon and colour (projectLook.ts); the tray in grey when unset. */
  icon?: string;
  color?: string;
  /** "What do you want to work on?" (at most PROJECT_GOAL_MAX chars): the project's aim, apart
   *  from its instructions, as in Claude's General settings. */
  goal?: string;
  /** Paused (Settings › Advanced): none of its sessions starts a turn until it is resumed. */
  paused?: boolean;
  /** A thread cut by the usage limit goes on by itself once the limit resets; on when unset. */
  continueAfterLimits?: boolean;
}

export const PROJECT_GOAL_MAX = 8_000;

/** As Claude's project notifications, with "only @mentions" (Nyxs has no mentions) as "only what
 *  needs you": questions and permission requests. */
export type ProjectNotify = "all" | "coordinator" | "needsYou" | "none";

export const PROJECT_NOTIFY: readonly ProjectNotify[] = ["all", "coordinator", "needsYou", "none"];

export const isPinned = (p: Pick<Project, "pinned">) => p.pinned !== false;

export const PROJECT_INSTRUCTIONS_MAX = 16_000;
/** MEMORY.md is meant to stay short: every project session reads it in its system prompt. A
 *  longer one isn't saved (as Claude's memory index), so nothing is cut without the writer knowing. */
export const PROJECT_MEMORY_MAX = 16_384;
/** The index's path among the memory files; the others live in the project's `memory/` folder. */
export const MEMORY_INDEX_PATH = "/MEMORY.md";
/** As the backend's limits (agent/project_hubs.rs). */
export const MEMORY_FILE_MAX_BYTES = 64 * 1024;
export const MEMORY_FILES_MAX = 200;

/** Where a thread's session works. */
export type ThreadLocation = { kind: "local"; workspace: string; worktree?: string } | { kind: "cloud"; cloudThreadId: string; branch?: string };

export type ProjectRole = "coordinator" | "thread";

/** The project fields a session carries (Chat and its saved meta). */
export interface ProjectSessionFields {
  projectId?: string;
  projectRole?: ProjectRole;
  threadStatus?: ThreadStatus;
  /** The title the coordinator gave it: cards find the thread by it, even once renamed. */
  threadTitle?: string;
  threadLocation?: ThreadLocation;
  /** The coordinator message that opened it. */
  parentMessageId?: string;
  /** The text of its last report (or its last reply), for its row and card. */
  threadPreview?: string;
  /** When its status last changed. */
  threadUpdatedAt?: number;
  /** A cloud thread: the last event of the events API already in its transcript. */
  threadCloudSeq?: number;
  /** The pull request a cloud thread opened. */
  threadPrUrl?: string;
  /** A cloud thread reported its turn already: the turn's end doesn't report again. */
  threadCloudReported?: boolean;
  /** What the user set in the thread's settings panel. */
  threadSettings?: ThreadSettings;
}

export type MascotShape = "cloud" | "flower" | "cube" | "triangle" | "bean" | "puff";
export type MascotEyes = "pills" | "short" | "dashes" | "big";

/** A thread's fuzzy creature: its body, its [root, tip] fur colours and its eyes. */
export interface ThreadMascot {
  shape: MascotShape;
  colors: [string, string];
  eyes: MascotEyes;
}

/** A thread's own settings. Every field is optional: a thread without them takes its mascot from
 *  its id and everything else from its project. */
export interface ThreadSettings {
  mascot?: ThreadMascot;
  /** The short tag shown next to its title ("Bug", "Diseño"). */
  focus?: string;
  /** Added to the project's instructions in its prompt. */
  instructions?: string;
  /** Folders (relative to its worktree or the project's folder, `/` separated) its agent may
   *  change files in; all of the project when empty. */
  allowedPaths?: string[];
  /** The model and effort it runs on; the project's when unset. */
  model?: string;
  effort?: EffortLevel;
  /** "Add reminder": when the thread comes back to the user (a notification and an unread
   *  mark); cleared once it fires. */
  remindAt?: number;
}

export const THREAD_FOCUS_MAX = 24;
export const THREAD_INSTRUCTIONS_MAX = 8_000;
