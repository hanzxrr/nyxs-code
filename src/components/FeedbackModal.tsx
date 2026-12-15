import { useEffect, useRef, useState } from "react";
import { X, Loader2, Check, Bug, Lightbulb, Gauge, MessageSquare, ImagePlus } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { FEEDBACK_MAX_SCREENSHOTS, sendFeedback } from "@/lib/telemetry";
import { getSession } from "@/lib/auth";
import { useTranslations } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogFooter, DialogTitle } from "@/components/ui/dialog";

function compressImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const max = 1400;
        let { width, height } = img;
        if (width > max || height > max) {
          const s = max / Math.max(width, height);
          width = Math.round(width * s);
          height = Math.round(height * s);
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) return reject(new Error("no-canvas"));
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", 0.7));
      };
      img.onerror = () => reject(new Error("bad-image"));
      img.src = reader.result as string;
    };
    reader.onerror = () => reject(new Error("read-failed"));
    reader.readAsDataURL(file);
  });
}

type TypeId = "bug" | "feature" | "performance" | "general";
const TYPE_IDS: TypeId[] = ["bug", "feature", "performance", "general"];
const TYPE_ICONS: Record<TypeId, LucideIcon> = { bug: Bug, feature: Lightbulb, performance: Gauge, general: MessageSquare };

/** Enough to say what happened; the hint under the field asks for the rest, nothing more is required. */
const DESC_MIN = 10;
const MAX = 4000;

const isImage = (f: File) => f.type.startsWith("image/");

const carriesFiles = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes("Files");

export function FeedbackModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const fb = useTranslations().feedback;
  const TYPE_META: Record<TypeId, { label: string; placeholder: string; hint: string }> = {
    bug: { label: fb.typeBug, placeholder: fb.bugPlaceholder, hint: fb.bugHint },
    feature: { label: fb.typeFeature, placeholder: fb.featurePlaceholder, hint: fb.featureHint },
    performance: { label: fb.typePerformance, placeholder: fb.performancePlaceholder, hint: fb.performanceHint },
    general: { label: fb.typeGeneral, placeholder: fb.generalPlaceholder, hint: fb.generalHint },
  };
  const [type, setType] = useState<TypeId>("bug");
  const [description, setDescription] = useState("");
  const [includeDiag, setIncludeDiag] = useState(true);
  const [screenshots, setScreenshots] = useState<string[]>([]);
  const [email, setEmail] = useState<string>("");
  const [state, setState] = useState<"idle" | "sending" | "done">("idle");
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const descriptionRef = useRef<HTMLTextAreaElement>(null);
  /** dragenter/dragleave fire for every child crossed: the highlight goes only when all are left. */
  const dragDepth = useRef(0);

  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setType("bug");
      setDescription("");
      setIncludeDiag(true);
      setScreenshots([]);
      setState("idle");
      setError(null);
      setDragging(false);
    }
  }

  useEffect(() => {
    if (!open) return;
    void getSession().then((u) => setEmail(u?.email ?? ""));
  }, [open]);

  if (!open) return null;

  const current = TYPE_META[type];
  const canSubmit = description.trim().length >= DESC_MIN && state !== "sending";

  const submit = async () => {
    if (!canSubmit) return;
    setState("sending");
    setError(null);
    let msg = `[${current.label}]\n\n${description.trim()}`;
    if (includeDiag) {
      const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
      msg += `\n\n${fb.diagLabel}\n${ua}`;
    }
    try {
      await sendFeedback(msg.slice(0, MAX), 0, screenshots);
      setState("done");
      setTimeout(onClose, 1600);
    } catch (e) {
      setError((e as Error).message || fb.errSend);
      setState("idle");
    }
  };

  const room = FEEDBACK_MAX_SCREENSHOTS - screenshots.length;
  const tooMany = fb.errTooManyScreenshots.replace("{max}", String(FEEDBACK_MAX_SCREENSHOTS));

  /** Adds the images among `files`, as many as there's room for. */
  const attach = async (files: File[]) => {
    const images = files.filter(isImage);
    if (!images.length) {
      if (files.length) setError(fb.errImageType);
      return;
    }
    const taken = images.slice(0, Math.max(0, room));
    const done = await Promise.allSettled(taken.map(compressImage));
    const ok = done.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
    setScreenshots((prev) => [...prev, ...ok].slice(0, FEEDBACK_MAX_SCREENSHOTS));
    setError(images.length > taken.length ? tooMany : ok.length < taken.length ? fb.errImageProcess : files.length > images.length ? fb.errImageType : null);
  };

  const removeScreenshot = (index: number) => {
    setScreenshots((prev) => prev.filter((_, i) => i !== index));
    setError(null);
  };

  // The whole form takes the drop, so the image doesn't have to land on the zone itself.
  const dropHandlers = {
    onDragEnter: (e: React.DragEvent) => {
      if (!carriesFiles(e)) return;
      e.preventDefault();
      dragDepth.current++;
      setDragging(true);
    },
    onDragOver: (e: React.DragEvent) => {
      if (!carriesFiles(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!carriesFiles(e)) return;
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setDragging(false);
    },
    onDrop: (e: React.DragEvent) => {
      if (!carriesFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      dragDepth.current = 0;
      setDragging(false);
      void attach(Array.from(e.dataTransfer.files));
    },
  };

  const [browseBefore, browseAfter] = fb.dropHint.split("{browse}");

  return (
    // A click outside must not throw away what was typed: only the thank-you closes that way.
    // Escape still closes the form, so the wrapper handles it while the dialog isn't dismissible
    // (the wrapper takes the focus on a click on the panel's text, so Escape always reaches it).
    <Dialog
      open
      onClose={onClose}
      stacked
      dismissible={state === "done"}
      label={state === "done" ? fb.thanksTitle : undefined}
      initialFocus={descriptionRef}
      className="max-w-xl"
    >
      <div
        tabIndex={-1}
        className="flex min-h-0 flex-col outline-none"
        onKeyDown={(e) => {
          if (e.key === "Escape" && state !== "done") {
            e.stopPropagation();
            e.preventDefault();
            onClose();
          }
        }}
        onPaste={(e) => {
          // A screenshot pasted anywhere in the form is attached; text still goes into the field.
          const files = Array.from(e.clipboardData.files).filter(isImage);
          if (!files.length) return;
          e.preventDefault();
          void attach(files);
        }}
        {...(state === "done" ? {} : dropHandlers)}
      >
        {state === "done" ? (
          <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-accent/15">
              <Check className="h-6 w-6 text-accent" />
            </span>
            <p className="text-base font-medium text-text-100">{fb.thanksTitle}</p>
            <p className="text-sm text-text-400">{fb.thanksDesc}</p>
          </div>
        ) : (
          <>
            <header className="flex shrink-0 items-center justify-between gap-3 px-5 pb-1 pt-4">
              <DialogTitle className="text-base font-semibold">{fb.title}</DialogTitle>
              <Button variant="ghost" icon data-dialog-close onClick={onClose} aria-label={fb.close} className="-mr-1.5">
                <X className="h-4 w-4" />
              </Button>
            </header>

            <div className="min-h-0 space-y-4 overflow-y-auto custom-scrollbar px-5 pb-5 pt-3">
              <fieldset>
                <legend className="sr-only">{fb.typeLabel}</legend>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {TYPE_IDS.map((id) => {
                    const Icon = TYPE_ICONS[id];
                    return (
                      <label
                        key={id}
                        className={cn(
                          "flex cursor-pointer flex-col items-start gap-2 rounded-[6px] border px-3 py-2.5 text-[13px] leading-tight transition-colors",
                          "has-focus-visible:ring-2 has-focus-visible:ring-accent",
                          type === id
                            ? "border-accent bg-accent/10 text-text-100"
                            : "border-bg-300 text-text-300 hover:bg-bg-200 hover:text-text-100",
                        )}
                      >
                        <input type="radio" name="fbtype" checked={type === id} onChange={() => setType(id)} className="sr-only" />
                        <Icon className={cn("h-4 w-4", type === id ? "text-accent" : "text-text-400")} aria-hidden />
                        {TYPE_META[id].label}
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              <div>
                <label htmlFor="fb-description" className="text-sm font-medium text-text-100">
                  {fb.description}
                </label>
                <p id="fb-description-hint" className="mb-2 mt-0.5 text-[13px] leading-relaxed text-text-400">
                  {current.hint}
                </p>
                <textarea
                  id="fb-description"
                  ref={descriptionRef}
                  value={description}
                  onChange={(e) => setDescription(e.target.value.slice(0, MAX))}
                  rows={6}
                  placeholder={current.placeholder}
                  aria-describedby="fb-description-hint"
                  className="w-full resize-none rounded-[6px] border border-bg-300 bg-bg-0 px-3 py-2.5 text-sm text-text-100 outline-none placeholder:text-text-500 focus:border-accent transition-colors"
                />
              </div>

              <div>
                <div className="mb-2 flex items-baseline justify-between gap-2">
                  <p className="text-sm font-medium text-text-100">{fb.attachLabel}</p>
                  {screenshots.length > 0 && (
                    <span className="text-[12px] tabular-nums text-text-400">
                      {screenshots.length}/{FEEDBACK_MAX_SCREENSHOTS}
                    </span>
                  )}
                </div>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    const files = Array.from(e.target.files ?? []);
                    e.target.value = "";
                    void attach(files);
                  }}
                />
                {screenshots.length > 0 ? (
                  <div className="grid grid-cols-5 gap-2">
                    {screenshots.map((src, i) => (
                      <div key={i} className="group relative aspect-[4/3] overflow-hidden rounded-[6px] border border-bg-300 bg-bg-0">
                        <img src={src} alt={`${fb.screenshotAlt} ${i + 1}`} className="h-full w-full object-cover" />
                        <button
                          type="button"
                          onClick={() => removeScreenshot(i)}
                          aria-label={`${fb.removeScreenshot} ${i + 1}`}
                          className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-[4px] bg-black/60 text-white opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                    {room > 0 && (
                      <button
                        type="button"
                        onClick={() => fileRef.current?.click()}
                        aria-label={fb.addScreenshot}
                        className={cn(
                          "flex aspect-[4/3] items-center justify-center rounded-[6px] border border-dashed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                          dragging ? "border-accent bg-accent/10 text-accent" : "border-bg-300 text-text-400 hover:bg-bg-200 hover:text-text-100",
                        )}
                      >
                        <ImagePlus className="h-5 w-5" aria-hidden />
                      </button>
                    )}
                  </div>
                ) : (
                  <div
                    className={cn(
                      "flex flex-col items-center justify-center gap-1.5 rounded-[6px] border border-dashed px-4 py-5 text-center transition-colors",
                      dragging ? "border-accent bg-accent/10" : "border-bg-300 bg-bg-0",
                    )}
                  >
                    <ImagePlus className={cn("h-5 w-5", dragging ? "text-accent" : "text-text-400")} aria-hidden />
                    {dragging ? (
                      <p className="text-[13px] text-text-100">{fb.dropActive}</p>
                    ) : (
                      <p className="text-[13px] text-text-400">
                        {browseBefore}
                        <button
                          type="button"
                          onClick={() => fileRef.current?.click()}
                          className="rounded-[4px] text-accent underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                        >
                          {fb.browse}
                        </button>
                        {browseAfter}
                      </p>
                    )}
                  </div>
                )}
              </div>

              <label className="flex cursor-pointer items-center gap-2.5 text-[13px] text-text-300">
                <input type="checkbox" checked={includeDiag} onChange={(e) => setIncludeDiag(e.target.checked)} className="accent-accent" />
                {fb.includeDiag}
              </label>

              {error && <p className="text-sm text-red-400">{error}</p>}
            </div>

            <DialogFooter className="border-t border-bg-300 px-5 py-3">
              {email && <p className="mr-auto min-w-0 truncate text-[12px] text-text-400">{fb.sentAs.replace("{email}", email)}</p>}
              <Button variant="ghost" onClick={onClose}>
                {fb.cancel}
              </Button>
              <Button variant="primary" onClick={() => void submit()} disabled={!canSubmit}>
                {state === "sending" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {state === "sending" ? fb.sending : fb.send}
              </Button>
            </DialogFooter>
          </>
        )}
      </div>
    </Dialog>
  );
}

export default FeedbackModal;
