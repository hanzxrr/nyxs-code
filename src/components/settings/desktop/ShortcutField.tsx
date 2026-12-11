import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { CircleX } from "lucide-react";
import { useTranslations } from "@/lib/i18n";
import { setRecordingShortcut } from "@/lib/keyBindings";

/** A field that records a key combination: click it (or focus it) and press the keys. Escape
 *  stops, Tab moves on, Backspace or the ✕ clears it. `read` turns a key event into the value
 *  (null while it isn't a usable shortcut yet, `"modifier"` when it needs Ctrl or similar);
 *  `save` may refuse it by rejecting with the message to show. */
export function ShortcutField({
  value,
  label,
  describedBy,
  read,
  display,
  save,
  clearable = true,
}: {
  value: string | null;
  label: string;
  describedBy?: string;
  read: (e: KeyboardEvent<HTMLElement>) => string | "modifier" | null;
  display: (value: string) => string;
  save: (value: string | null) => Promise<void>;
  clearable?: boolean;
}) {
  const tp = useTranslations().settings.desktopAppPane;
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLButtonElement>(null);

  // The app's own shortcuts wait while the keys are recorded.
  useEffect(() => {
    if (!recording) return;
    setRecordingShortcut(true);
    return () => setRecordingShortcut(false);
  }, [recording]);

  const commit = (next: string | null) => {
    setRecording(false);
    save(next).then(
      () => setError(null),
      (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
    );
  };

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (!recording) {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        setRecording(true);
      }
      return;
    }
    if (e.key === "Tab") return;
    e.preventDefault();
    e.stopPropagation();
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey;
    if (plain && e.key === "Escape") return setRecording(false);
    if (plain && clearable && (e.key === "Backspace" || e.key === "Delete")) return commit(null);
    const next = read(e);
    if (next === "modifier") {
      setError(tp.needsModifier.replace("{modifier}", "Ctrl"));
      return;
    }
    if (next) commit(next);
  };

  return (
    <div className="flex w-[220px] flex-col items-stretch gap-1">
      <div
        className={`flex h-[27px] items-center rounded-[8px] bg-text-100/[0.05] ring-1 ring-inset transition-shadow ${recording ? "ring-accent" : error ? "ring-red-500/70" : "ring-text-100/[0.08] hover:ring-text-100/15"}`}
      >
        <button
          ref={ref}
          type="button"
          aria-label={label}
          aria-describedby={describedBy}
          aria-pressed={recording}
          onClick={() => setRecording((r) => !r)}
          onKeyDown={onKeyDown}
          onBlur={() => setRecording(false)}
          className="h-full min-w-0 flex-1 truncate px-2 text-center text-[14px] text-text-100 outline-none"
        >
          {recording ? <span className="text-text-400">{tp.pressShortcut}</span> : value ? display(value) : <span className="text-text-400">{tp.noShortcut}</span>}
        </button>
        {clearable && value && !recording && (
          <button
            type="button"
            aria-label={tp.clearShortcut}
            onClick={() => commit(null)}
            className="mr-1 grid size-5 shrink-0 place-items-center rounded-[6px] text-text-300 hover:text-text-100"
          >
            <CircleX className="size-3.5" />
          </button>
        )}
      </div>
      {error && <p role="alert" className="text-right text-[13px] text-red-500">{error}</p>}
    </div>
  );
}
