/**
 * Every shortcut of the editor, in one place: the panel draws these rows and the keyboard
 * handlers ask `shortcutAction` which action an event is, so what the panel shows and what the
 * editor does can't drift apart.
 */

import type { LangCode, Translations } from "@/locales/types";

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
  for (const row of SHORTCUTS) {
    for (const binding of row.bindings) {
      if (binding.key !== key) continue;
      if (!!binding.mod !== mod || !!binding.shift !== e.shiftKey || !!binding.alt !== e.altKey) continue;
      return binding.action;
    }
  }
  return null;
}

/** The labels the panel needs that the timeline's own texts don't have yet, in the ten
 *  languages the app speaks. The rest come from `videoTimeline`. */
type ExtraRowLabel = "scPlay" | "scShuttle" | "scTenFrames" | "scStartEnd" | "scFullscreen" | "scHelp";
type ExtraGroupLabel = "scGroupPlayback" | "scGroupEdit" | "scGroupTimeline";
type ExtraLabel = ExtraRowLabel | ExtraGroupLabel;

const EXTRA: Record<ExtraLabel, Record<LangCode, string>> = {
  scPlay: { "en-US": "Play / pause", "es-ES": "Reproducir / pausa", "de-DE": "Abspielen / pausa", "fr-FR": "Lecture / pause", "it-IT": "Riproduci / pausa", "pt-BR": "Reproduzir / pausa", "id-ID": "Putar / jeda", "hi-IN": "चलाएँ / रोकें", "ja-JP": "再生 / 一時停止", "ko-KR": "재생 / 일시정지" },
  scShuttle: { "en-US": "Speed down / stop / up", "es-ES": "Velocidad atrás / parar / adelante", "de-DE": "Langsamer / Stopp / schneller", "fr-FR": "Ralenti / pause / avance", "it-IT": "Rallenta / stop / accelera", "pt-BR": "Mais lento / parar / mais rápido", "id-ID": "Perlambat / berhenti / percepat", "hi-IN": "धीमा / रोकें / तेज़", "ja-JP": "減速 / 停止 / 加速", "ko-KR": "감속 / 정지 / 가속" },
  scTenFrames: { "en-US": "Ten frames", "es-ES": "Diez fotogramas", "de-DE": "Zehn Bilder", "fr-FR": "Dix images", "it-IT": "Dieci fotogrammi", "pt-BR": "Dez quadros", "id-ID": "Sepuluh bingkai", "hi-IN": "दस फ़्रेम", "ja-JP": "10 フレーム", "ko-KR": "10 프레임" },
  scStartEnd: { "en-US": "Start / end", "es-ES": "Principio / final", "de-DE": "Anfang / Ende", "fr-FR": "Début / fin", "it-IT": "Inizio / fine", "pt-BR": "Início / fim", "id-ID": "Awal / akhir", "hi-IN": "शुरुआत / अंत", "ja-JP": "先頭 / 末尾", "ko-KR": "처음 / 끝" },
  scFullscreen: { "en-US": "Full screen", "es-ES": "Pantalla completa", "de-DE": "Vollbild", "fr-FR": "Plein écran", "it-IT": "Schermo intero", "pt-BR": "Tela cheia", "id-ID": "Layar penuh", "hi-IN": "फ़ुल स्क्रीन", "ja-JP": "全画面", "ko-KR": "전체 화면" },
  scHelp: { "en-US": "These shortcuts", "es-ES": "Estos atajos", "de-DE": "Diese Tastenkürzel", "fr-FR": "Ces raccourcis", "it-IT": "Queste scorciatoie", "pt-BR": "Estes atalhos", "id-ID": "Pintasan ini", "hi-IN": "ये शॉर्टकट", "ja-JP": "このショートカット", "ko-KR": "이 단축키" },
  scGroupPlayback: { "en-US": "Playback", "es-ES": "Reproducción", "de-DE": "Wiedergabe", "fr-FR": "Lecture", "it-IT": "Riproduzione", "pt-BR": "Reprodução", "id-ID": "Pemutaran", "hi-IN": "प्लेबैक", "ja-JP": "再生", "ko-KR": "재생" },
  scGroupEdit: { "en-US": "Selection and editing", "es-ES": "Selección y edición", "de-DE": "Auswahl und Bearbeitung", "fr-FR": "Sélection et montage", "it-IT": "Selezione e montaggio", "pt-BR": "Seleção e edição", "id-ID": "Pilihan dan penyuntingan", "hi-IN": "चयन और संपादन", "ja-JP": "選択と編集", "ko-KR": "선택 및 편집" },
  scGroupTimeline: { "en-US": "Timeline", "es-ES": "Línea de tiempo", "de-DE": "Zeitleiste", "fr-FR": "Chronologie", "it-IT": "Timeline", "pt-BR": "Linha do tempo", "id-ID": "Garis waktu", "hi-IN": "टाइमलाइन", "ja-JP": "タイムライン", "ko-KR": "타임라인" },
};

export function extraShortcutText(label: ExtraLabel, lang: LangCode): string {
  return EXTRA[label][lang] ?? EXTRA[label]["en-US"];
}

function isExtraRow(label: ShortcutLabel): label is ExtraRowLabel {
  return label in EXTRA;
}

/** A row's label: the extra ones from here, the rest from the timeline's own texts. */
export function shortcutText(label: ShortcutLabel, t: Translations["videoTimeline"], lang: LangCode): string {
  return isExtraRow(label) ? extraShortcutText(label, lang) : t[label];
}

/** The rows the panel draws, grouped in the order it shows them. */
export function shortcutGroups(): { group: ShortcutGroup; label: "scGroupPlayback" | "scGroupEdit" | "scGroupTimeline"; rows: ShortcutRow[] }[] {
  return SHORTCUT_GROUPS.map(({ group, label }) => ({
    group,
    label,
    rows: SHORTCUTS.filter((row) => row.group === group && !row.hidden),
  }));
}
