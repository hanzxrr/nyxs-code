import { useRef, useState } from "react";
import { Folder, FolderPlus, Plus, Shuffle, X } from "lucide-react";
import { open } from "@tauri-apps/plugin-dialog";
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { SettingSelect } from "@/components/settings/SettingSelect";
import { LiveMascot } from "@/components/mascot/LiveMascot";
import { Mascot, MascotEyesArt } from "@/components/mascot/Mascot";
import { useTranslations } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { EFFORT_LEVELS, type EffortLevel } from "@/lib/effort";
import { DARK_BUTTON, FIELD, LABEL, TEXTAREA } from "@/lib/projects/projectUi";
import { MASCOT_EYES, MASCOT_PALETTE, MASCOT_SHAPES, mascotOf, randomMascot, tipFor } from "@/lib/projects/threadMascot";
import { relativeToRoots, threadRoots } from "@/lib/projects/threadScope";
import type { ThreadEntry } from "@/lib/projects/projectDirectory";
import { THREAD_FOCUS_MAX, THREAD_INSTRUCTIONS_MAX, type ThreadMascot, type ThreadSettings } from "@/lib/projects/types";

const SUB = "mb-1.5 text-[12px] text-text-400";

const sameColors = (a: [string, string], b: readonly [string, string]) => a[0].toLowerCase() === b[0] && a[1].toLowerCase() === b[1];

/** A thread's settings: its mascot, title, focus tag, own instructions, the folders it may
 *  change, and its model and effort. */
export function ThreadSettingsDialog({
  thread,
  models,
  onClose,
  onSave,
  onDelete,
}: {
  thread: ThreadEntry;
  models: { id: string; name: string }[];
  onClose: () => void;
  onSave: (threadId: string, next: { title: string; settings?: ThreadSettings }) => Promise<unknown>;
  onDelete: () => void;
}) {
  const t = useTranslations().projects;
  const tm = useTranslations().modals;
  const ci = useTranslations().chatInput;
  const s = thread.settings;
  const [mascot, setMascot] = useState<ThreadMascot>(() => mascotOf(thread.id, s));
  const [title, setTitle] = useState(thread.title);
  const [focus, setFocus] = useState(s?.focus ?? "");
  const [instructions, setInstructions] = useState(s?.instructions ?? "");
  const [paths, setPaths] = useState<string[]>(s?.allowedPaths ?? []);
  const [model, setModel] = useState(s?.model ?? "");
  const [effort, setEffort] = useState<EffortLevel | "">(s?.effort ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pathError, setPathError] = useState("");
  const colorInput = useRef<HTMLInputElement>(null);
  const roots = threadRoots(thread);
  const custom = !MASCOT_PALETTE.some((c) => sameColors(mascot.colors, c));
  const effortLabel: Record<EffortLevel, string> = { low: ci.effortLow, medium: ci.effortMedium, high: ci.effortHigh, extra: ci.effortExtra, max: ci.effortMax };

  const addFolder = async () => {
    setPathError("");
    const picked = await open({ directory: true, defaultPath: roots[0] }).catch(() => null);
    if (typeof picked !== "string") return;
    const rel = relativeToRoots(picked, roots);
    if (!rel) {
      setPathError(t.folderOutside);
      return;
    }
    setPaths((prev) => (prev.includes(rel) ? prev : [...prev, rel]));
  };

  const save = async () => {
    setBusy(true);
    setError("");
    const settings: ThreadSettings = {
      mascot,
      ...(focus.trim() ? { focus: focus.trim().slice(0, THREAD_FOCUS_MAX) } : {}),
      ...(instructions.trim() ? { instructions: instructions.trim() } : {}),
      ...(paths.length ? { allowedPaths: paths } : {}),
      ...(model ? { model } : {}),
      ...(effort ? { effort } : {}),
      // Set from the thread's menu, not here: kept as it is.
      ...(s?.remindAt ? { remindAt: s.remindAt } : {}),
    };
    try {
      await onSave(thread.id, { title: title.trim() || thread.title, settings });
      onClose();
    } catch (e) {
      console.warn("[projects] saving the thread's settings failed:", e);
      setError(t.threadSaveFailed);
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={onClose} className="max-w-[520px] max-h-[min(720px,100%)] overflow-hidden flex flex-col">
      <DialogHeader className="px-5 pt-4 pb-2">
        <Mascot mascot={mascot} size={18} />
        <DialogTitle className="text-[14px] font-semibold">{t.threadSettings}</DialogTitle>
      </DialogHeader>
      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-5 pb-4">
        <p className={LABEL}>{t.mascot}</p>
        <div className="grid grid-cols-[112px_minmax(0,1fr)] gap-4">
          <div className="flex flex-col items-center gap-2">
            <div className="flex h-[112px] w-[112px] items-center justify-center rounded-[8px] bg-bg-200">
              <LiveMascot mascot={mascot} size={84} />
            </div>
            <Button variant="ghost" className="h-7 px-2 text-[12px]" onClick={() => setMascot((m) => randomMascot(m))}>
              <Shuffle className="h-3.5 w-3.5 text-text-400" />
              {t.shuffle}
            </Button>
          </div>
          <div className="min-w-0">
            <p className={SUB}>{t.shape}</p>
            <div role="radiogroup" aria-label={t.shape} className="flex flex-wrap gap-1.5">
              {MASCOT_SHAPES.map((shape) => {
                const on = mascot.shape === shape;
                return (
                  <button
                    key={shape}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    aria-label={t.mascotShapes[shape]}
                    onClick={() => setMascot((m) => ({ ...m, shape }))}
                    className={cn("flex h-11 w-11 items-center justify-center rounded-[6px] border transition-colors", on ? "border-accent bg-bg-200" : "border-transparent hover:bg-bg-200/70")}
                  >
                    <Mascot mascot={{ ...mascot, shape }} size={30} />
                  </button>
                );
              })}
            </div>

            <p className={cn(SUB, "mt-3")}>{t.color}</p>
            <div role="radiogroup" aria-label={t.color} className="flex flex-wrap items-center gap-2">
              {MASCOT_PALETTE.map((c, i) => {
                const on = sameColors(mascot.colors, c);
                return (
                  <button
                    key={c[0]}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    aria-label={t.colorN.replace("{n}", String(i + 1))}
                    onClick={() => setMascot((m) => ({ ...m, colors: [c[0], c[1]] }))}
                    className="h-6 w-6 rounded-full"
                    style={{ background: `radial-gradient(circle at 50% 35%, ${c[1]}, ${c[0]} 80%)`, boxShadow: on ? "0 0 0 2px var(--bg-100), 0 0 0 4px var(--text-100)" : undefined }}
                  />
                );
              })}
              <button
                type="button"
                role="radio"
                aria-checked={custom}
                aria-label={t.customColor}
                onClick={() => colorInput.current?.click()}
                className="flex h-6 w-6 items-center justify-center rounded-full"
                style={{
                  background: "conic-gradient(#fc3b2f, #f0bc14, #32b763, #14b8a6, #2e7ed6, #a88cf0, #e26a9d, #fc3b2f)",
                  boxShadow: custom ? "0 0 0 2px var(--bg-100), 0 0 0 4px var(--text-100)" : undefined,
                }}
              >
                <Plus className="h-3.5 w-3.5 text-white drop-shadow-[0_0_1px_rgba(0,0,0,0.6)]" strokeWidth={2.5} />
              </button>
              <input
                ref={colorInput}
                type="color"
                tabIndex={-1}
                aria-hidden
                value={mascot.colors[0]}
                onChange={(e) => {
                  const root = e.target.value.toLowerCase();
                  setMascot((m) => ({ ...m, colors: [root, tipFor(root)] }));
                }}
                className="sr-only"
              />
            </div>

            <p className={cn(SUB, "mt-3")}>{t.eyes}</p>
            <div role="radiogroup" aria-label={t.eyes} className="flex flex-wrap gap-1.5">
              {MASCOT_EYES.map((eyes) => {
                const on = mascot.eyes === eyes;
                return (
                  <button
                    key={eyes}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    aria-label={t.mascotEyes[eyes]}
                    onClick={() => setMascot((m) => ({ ...m, eyes }))}
                    className={cn("relative h-[30px] w-11 rounded-[6px] border bg-bg-200 transition-colors", on ? "border-accent" : "border-transparent hover:border-bg-300")}
                  >
                    <MascotEyesArt eyes={eyes} unit={70} className="[&>span]:shadow-[0_0_0_0.5px_rgba(0,0,0,0.22)]" />
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <label className={cn(LABEL, "mt-5")} htmlFor="thread-title">{t.titleLabel}</label>
        <input id="thread-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} className={FIELD} />

        <label className={cn(LABEL, "mt-4")} htmlFor="thread-focus">
          {t.focusLabel} <span className="text-text-400">· {t.focusHint}</span>
        </label>
        <input id="thread-focus" value={focus} onChange={(e) => setFocus(e.target.value.slice(0, THREAD_FOCUS_MAX))} placeholder={t.focusPlaceholder} className={FIELD} />
        <div className="mt-2 flex flex-wrap gap-1.5">
          {t.focusSuggestions.map((label) => {
            const on = focus.trim().toLowerCase() === label.toLowerCase();
            return (
              <button
                key={label}
                type="button"
                aria-pressed={on}
                onClick={() => setFocus(label)}
                className={cn(
                  "h-6 rounded-[6px] border px-2 text-[12px] transition-colors",
                  on ? "border-text-500 bg-bg-300 text-text-100" : "border-transparent bg-bg-200 text-text-300 hover:text-text-100",
                )}
              >
                {label}
              </button>
            );
          })}
        </div>

        <label className={cn(LABEL, "mt-4")} htmlFor="thread-instructions">
          {t.threadInstructions} <span className="text-text-400">{t.optional}</span>
        </label>
        <textarea
          id="thread-instructions"
          value={instructions}
          onChange={(e) => setInstructions(e.target.value.slice(0, THREAD_INSTRUCTIONS_MAX))}
          placeholder={t.threadInstructionsPlaceholder}
          rows={5}
          className={TEXTAREA}
        />

        <p className={cn(LABEL, "mt-4")}>
          {t.canTouch} <span className="text-text-400">{t.optional}</span>
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          {paths.map((p) => (
            <span key={p} className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-[6px] border border-bg-300 pl-2 pr-1 font-mono text-[12px] text-text-200">
              <Folder className="h-[13px] w-[13px] shrink-0 text-text-400" />
              <span className="truncate">{p}</span>
              <button
                type="button"
                aria-label={`${t.removeFolder}: ${p}`}
                onClick={() => setPaths((prev) => prev.filter((x) => x !== p))}
                className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[4px] text-text-400 hover:bg-bg-200 hover:text-text-100"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
          <Button variant="ghost" className="h-7 px-2 text-[12px]" disabled={!roots.length} onClick={() => void addFolder()}>
            <FolderPlus className="h-3.5 w-3.5 text-text-400" />
            {t.addAllowedFolder}
          </Button>
        </div>
        {pathError ? (
          <p role="alert" className="mt-1.5 text-[12px] text-red-400">{pathError}</p>
        ) : (
          <p className="mt-1.5 text-[12px] leading-relaxed text-text-400">{t.canTouchHint}</p>
        )}

        <div className="mt-4 flex items-center gap-3">
          <span className="flex-1 text-[13px] text-text-200">{t.threadModel}</span>
          <SettingSelect<string> pill ariaLabel={t.threadModel} value={model} options={[{ id: "", label: t.projectDefault }, ...models.map((m) => ({ id: m.id, label: m.name }))]} onChange={setModel} />
        </div>
        <div className="mt-3 flex items-center gap-3">
          <span className="flex-1 text-[13px] text-text-200">{t.threadEffort}</span>
          <SettingSelect<EffortLevel | "">
            pill
            ariaLabel={t.threadEffort}
            value={effort}
            options={[{ id: "", label: t.projectDefault }, ...EFFORT_LEVELS.map((l) => ({ id: l, label: effortLabel[l] }))]}
            onChange={setEffort}
          />
        </div>
        <p className="mt-1.5 text-[12px] leading-relaxed text-text-400">{t.threadModelHint}</p>

        {error && <p role="alert" className="mt-3 text-[13px] text-red-400">{error}</p>}
      </div>
      <DialogFooter>
        <Button variant="ghost" className="mr-auto text-red-400 hover:text-red-300" onClick={onDelete}>{t.deleteThreadShort}</Button>
        <Button variant="ghost" className="bg-bg-200 text-text-100 hover:bg-bg-300" onClick={onClose}>{tm.cancel}</Button>
        <Button className={DARK_BUTTON} disabled={busy} onClick={() => void save()}>{t.save}</Button>
      </DialogFooter>
    </Dialog>
  );
}
