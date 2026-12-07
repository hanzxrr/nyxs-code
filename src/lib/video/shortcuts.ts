/**
 * Every shortcut of the editor, in one place: the panel draws these rows and the keyboard
 * handlers ask `shortcutAction` which action an event is, so what the panel shows and what the
 * editor does can't drift apart.
 */

export type ShortcutGroup = "playback" | "edit" | "timeline";

export type ShortcutAction =
  | "play"
  | "shuttle-back"
  | "shuttle-stop"
  | "shuttle-forward"
  | "frame-back"
  | "frame-forward"
  | "frame-back-ten"
  | "frame-forward-ten"
  | "start"
  | "end"
  | "fullscreen"
  | "split"
  | "delete"
  | "ripple-delete"
  | "undo"
  | "redo"
  | "copy"
  | "cut"
  | "paste"
  | "duplicate"
  | "select-all"
  | "in"
  | "out"
  | "marker"
  | "escape"
  | "help";

/** Label keys in `videoTimeline`. */
export type ShortcutLabel =
  | "scPlay"
  | "scShuttle"
  | "scNudge"
  | "scTenFrames"
  | "scStartEnd"
  | "scFullscreen"
  | "scSplit"
  | "scDelete"
  | "scRippleDelete"
  | "scUndo"
  | "scRedo"
  | "scClipboard"
  | "scDuplicate"
  | "scSelectAll"
  | "scInOut"
  | "scMarker"
  | "scZoom"
  | "scMultiSelect"
  | "scNoSnap"
  | "scResizeTrack"
  | "scHelp";

/** One key of a row: lowercased `event.key` (" " for Space), with the modifiers it needs. */
export interface ShortcutBinding {
  action: ShortcutAction;
  key: string;
  mod?: boolean;
  shift?: boolean;
  alt?: boolean;
}

export interface ShortcutRow {
  group: ShortcutGroup;
  /** The keys as the user reads them; also the tooltip's hint. */
  keys: string;
  label: ShortcutLabel;
  bindings: ShortcutBinding[];
  /** Not drawn in the panel (Escape has no row of its own). */
  hidden?: boolean;
}

export const SHORTCUTS: readonly ShortcutRow[] = [
  { group: "playback", keys: "Space", label: "scPlay", bindings: [{ action: "play", key: " " }] },
  {
    group: "playback",
    keys: "J K L",
    label: "scShuttle",
    bindings: [
      { action: "shuttle-back", key: "j" },
      { action: "shuttle-stop", key: "k" },
      { action: "shuttle-forward", key: "l" },
    ],
  },
  {
    group: "playback",
    keys: "← / →",
    label: "scNudge",
    bindings: [
      { action: "frame-back", key: "arrowleft" },
      { action: "frame-forward", key: "arrowright" },
    ],
  },
  {
    group: "playback",
    keys: "Shift+← / →",
    label: "scTenFrames",
    bindings: [
      { action: "frame-back-ten", key: "arrowleft", shift: true },
      { action: "frame-forward-ten", key: "arrowright", shift: true },
    ],
  },
  {
    group: "playback",
    keys: "Home / End",
    label: "scStartEnd",
    bindings: [
      { action: "start", key: "home" },
      { action: "end", key: "end" },
    ],
  },
  { group: "playback", keys: "F", label: "scFullscreen", bindings: [{ action: "fullscreen", key: "f" }] },

  { group: "edit", keys: "S", label: "scSplit", bindings: [{ action: "split", key: "s" }] },
  {
    group: "edit",
    keys: "Del",
    label: "scDelete",
    bindings: [
      { action: "delete", key: "delete" },
      { action: "delete", key: "backspace" },
    ],
  },
  {
    group: "edit",
    keys: "Shift+Del",
    label: "scRippleDelete",
    bindings: [
      { action: "ripple-delete", key: "delete", shift: true },
      { action: "ripple-delete", key: "backspace", shift: true },
    ],
  },
  { group: "edit", keys: "Ctrl+Z", label: "scUndo", bindings: [{ action: "undo", key: "z", mod: true }] },
  {
    group: "edit",
    keys: "Ctrl+Shift+Z",
    label: "scRedo",
    bindings: [
      { action: "redo", key: "z", mod: true, shift: true },
      { action: "redo", key: "y", mod: true },
    ],
  },
  {
    group: "edit",
    keys: "Ctrl+C / X / V",
    label: "scClipboard",
    bindings: [
      { action: "copy", key: "c", mod: true },
      { action: "cut", key: "x", mod: true },
      { action: "paste", key: "v", mod: true },
    ],
  },
  { group: "edit", keys: "Ctrl+D", label: "scDuplicate", bindings: [{ action: "duplicate", key: "d", mod: true }] },
  { group: "edit", keys: "Ctrl+A", label: "scSelectAll", bindings: [{ action: "select-all", key: "a", mod: true }] },
  {
    group: "edit",
    keys: "I / O",
    label: "scInOut",
    bindings: [
      { action: "in", key: "i" },
      { action: "out", key: "o" },
    ],
  },
  { group: "edit", keys: "M", label: "scMarker", bindings: [{ action: "marker", key: "m" }] },

  { group: "timeline", keys: "Ctrl+Wheel", label: "scZoom", bindings: [] },
  { group: "timeline", keys: "Shift+Click", label: "scMultiSelect", bindings: [] },
  { group: "timeline", keys: "Alt", label: "scNoSnap", bindings: [] },
  { group: "timeline", keys: "↕", label: "scResizeTrack", bindings: [] },
  { group: "timeline", keys: "?", label: "scHelp", bindings: [{ action: "help", key: "?" }] },

  { group: "edit", keys: "Esc", label: "scDelete", bindings: [{ action: "escape", key: "escape" }], hidden: true },
];

export const SHORTCUT_GROUPS: readonly { group: ShortcutGroup; label: "scGroupPlayback" | "scGroupEdit" | "scGroupTimeline" }[] = [
  { group: "playback", label: "scGroupPlayback" },
  { group: "edit", label: "scGroupEdit" },
  { group: "timeline", label: "scGroupTimeline" },
];

export interface ShortcutEvent {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/** The action an event is, or null. Ctrl and Cmd are the same key. */
export function shortcutAction(e: ShortcutEvent): ShortcutAction | null {
  const key = e.key.toLowerCase();
  const mod = e.ctrlKey || e.metaKey;
  // A symbol like "?" already is the shifted key, and which keys need Shift for it depends on the
  // layout (Shift+/ in English, Shift+' in Spanish): its Shift says nothing.
  const symbol = key.length === 1 && key !== " " && key.toUpperCase() === key;
  for (const row of SHORTCUTS) {
    for (const binding of row.bindings) {
      if (binding.key !== key) continue;
      if (!!binding.mod !== mod || (!symbol && !!binding.shift !== e.shiftKey) || !!binding.alt !== e.altKey) continue;
      return binding.action;
    }
  }
  return null;
}

/** The rows the panel draws, grouped in the order it shows them. */
export function shortcutGroups(): { group: ShortcutGroup; label: "scGroupPlayback" | "scGroupEdit" | "scGroupTimeline"; rows: ShortcutRow[] }[] {
  return SHORTCUT_GROUPS.map(({ group, label }) => ({
    group,
    label,
    rows: SHORTCUTS.filter((row) => row.group === group && !row.hidden),
  }));
}
