import { useState } from "react";
import { ChevronLeft, ChevronRight, FileText, Plus, Trash2 } from "lucide-react";
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { getLanguage, useTranslations } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import {
  deleteProjectMemoryFile,
  isMemoryIndex,
  memoryPathError,
  projectMemory,
  readProjectMemoryFile,
  useProjectMemory,
  useProjectMemoryFiles,
  writeProjectMemoryFile,
} from "@/lib/projects/projectStore";
import { DARK_BUTTON, FIELD, LABEL, TEXTAREA } from "@/lib/projects/projectUi";
import { MEMORY_INDEX_PATH, PROJECT_MEMORY_MAX } from "@/lib/projects/types";

/** The memory file open in the settings' Memory section, kept by the dialog so switching sections
 *  or pressing the dialog's Save doesn't lose a draft. */
export interface MemoryEditor {
  /** The open file's path, `/MEMORY.md` for the index; null on the list. */
  path: string | null;
  /** Not saved yet: made with "New file". */
  isNew: boolean;
  draft: string;
  loading: boolean;
  error: string;
  dirty: boolean;
  tooLong: boolean;
  open(path: string, isNew?: boolean): void;
  setDraft(text: string): void;
  /** Back to the list, dropping the draft. */
  close(): void;
  save(): Promise<boolean>;
  remove(): Promise<void>;
  /** Runs `then` now, or after the user agrees to drop unsaved changes. */
  leave(then: () => void): void;
  pendingLeave: (() => void) | null;
  cancelLeave(): void;
}

export function useMemoryEditor(projectId: string): MemoryEditor {
  const t = useTranslations().projects.memory;
  const index = useProjectMemory(projectId);
  const [path, setPath] = useState<string | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [base, setBase] = useState("");
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [pendingLeave, setPendingLeave] = useState<(() => void) | null>(null);
  const editingIndex = path !== null && isMemoryIndex(path);
  // A session rewrote the index while it was open here, and nothing was typed: show the new one.
  if (editingIndex && index !== base && draft === base) {
    setBase(index);
    setDraft(index);
  }
  const dirty = path !== null && draft !== base;
  const tooLong = editingIndex && draft.trim().length > PROJECT_MEMORY_MAX;

  const open = (next: string, fresh = false) => {
    setPath(next);
    setIsNew(fresh);
    setError("");
    if (fresh || isMemoryIndex(next)) {
      const text = fresh ? "" : projectMemory(projectId);
      setBase(text);
      setDraft(text);
      return;
    }
    setBase("");
    setDraft("");
    setLoading(true);
    readProjectMemoryFile(projectId, next)
      .then((text) => {
        setBase(text);
        setDraft(text);
      })
      .catch((e) => {
        console.warn("[projects] couldn't read a memory file:", e);
        setError(t.loadFailed);
      })
      .finally(() => setLoading(false));
  };

  const close = () => {
    setPath(null);
    setIsNew(false);
    setBase("");
    setDraft("");
    setError("");
  };

  const save = async () => {
    if (path === null || loading) return false;
    if (tooLong) {
      setError(t.tooLong.replace("{max}", String(PROJECT_MEMORY_MAX)));
      return false;
    }
    setError("");
    try {
      await writeProjectMemoryFile(projectId, path, draft);
      const kept = editingIndex ? projectMemory(projectId) : draft;
      setBase(kept);
      setDraft(kept);
      setIsNew(false);
      return true;
    } catch (e) {
      console.warn("[projects] couldn't save a memory file:", e);
      setError(t.saveFailed);
      return false;
    }
  };

  const remove = async () => {
    if (path === null || editingIndex) return;
    try {
      if (!isNew) await deleteProjectMemoryFile(projectId, path);
      close();
    } catch (e) {
      console.warn("[projects] couldn't delete a memory file:", e);
      setError(t.deleteFailed);
    }
  };

  const leave = (then: () => void) => {
    if (dirty) setPendingLeave(() => then);
    else then();
  };

  return {
    path,
    isNew,
    draft,
    loading,
    error,
    dirty,
    tooLong,
    open,
    setDraft,
    close,
    save,
    remove,
    leave,
    pendingLeave,
    cancelLeave: () => setPendingLeave(null),
  };
}

const nameOf = (path: string) => path.split("/").pop() || path;

/** "Unsaved changes" when leaving a memory file with edits: the dialog shows it once, whatever
 *  section is open, so closing the whole dialog asks too. */
export function MemoryUnsavedConfirm({ editor }: { editor: MemoryEditor }) {
  const t = useTranslations().projects.memory;
  const then = editor.pendingLeave;
  if (!then || editor.path === null) return null;
  return (
    <ConfirmDialog
      title={t.unsavedTitle}
      message={t.unsavedMessage.replace("{name}", nameOf(editor.path))}
      confirmLabel={t.discard}
      cancelLabel={t.keepEditing}
      danger
      onConfirm={() => {
        editor.cancelLeave();
        editor.close();
        then();
      }}
      onCancel={editor.cancelLeave}
    />
  );
}

/** Settings › Memory's automatic memory, as Claude's memory store: the index every thread reads,
 *  the other memory files, and the editor of one of them. */
export function ProjectMemoryPanel({ projectId, editor }: { projectId: string; editor: MemoryEditor }) {
  const t = useTranslations().projects.memory;
  const index = useProjectMemory(projectId);
  const files = useProjectMemoryFiles(projectId);
  const [creating, setCreating] = useState(false);
  if (editor.path !== null) return <MemoryFileEditor editor={editor} />;
  const indexLength = index.length;
  const over = indexLength > PROJECT_MEMORY_MAX;
  const locale = getLanguage();
  const size = (bytes: number) => new Intl.NumberFormat(locale, { style: "unit", unit: bytes < 1024 ? "byte" : "kilobyte", unitDisplay: "short", maximumFractionDigits: 1 }).format(bytes < 1024 ? bytes : bytes / 1024);
  const date = (ms: number) => (ms ? new Date(ms).toLocaleDateString(locale, { day: "numeric", month: "short" }) : "");
  return (
    <>
      <p className="mt-2 mb-1.5 text-[12px] text-text-400">{t.readByAll}</p>
      <div className="overflow-hidden rounded-[8px] border border-bg-300">
        <FileRow name="MEMORY.md" meta={`${indexLength} / ${PROJECT_MEMORY_MAX}`} metaDanger={over} onOpen={() => editor.open(MEMORY_INDEX_PATH)} />
      </div>
      {over && (
        <p role="alert" className="mt-1.5 text-[12px] leading-relaxed text-red-500">
          {t.tooLong.replace("{max}", String(PROJECT_MEMORY_MAX))}
        </p>
      )}
      <p className="mt-5 mb-1.5 text-[12px] text-text-400">{t.files}</p>
      {files.length ? (
        <div className="overflow-hidden rounded-[8px] border border-bg-300">
          {files.map((f) => (
            <FileRow key={f.path} name={f.path} meta={[size(f.size), date(f.modifiedMs)].filter(Boolean).join(" · ")} onOpen={() => editor.open(f.path)} />
          ))}
        </div>
      ) : (
        <p className="text-[13px] text-text-400">{t.noFiles}</p>
      )}
      <Button variant="ghost" className="mt-2 -ml-2" onClick={() => setCreating(true)}>
        <Plus className="h-3.5 w-3.5" />
        {t.newFile}
      </Button>
      {creating && (
        <NewMemoryFileDialog
          taken={(p) => isMemoryIndex(p) || files.some((f) => f.path.toLowerCase() === p.toLowerCase())}
          onClose={() => setCreating(false)}
          onCreate={(p) => {
            setCreating(false);
            editor.open(p, true);
          }}
        />
      )}
    </>
  );
}

function FileRow({ name, meta, metaDanger, onOpen }: { name: string; meta: string; metaDanger?: boolean; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className="flex w-full items-center gap-2 border-b border-bg-300 px-3 py-2 text-left transition-colors last:border-b-0 hover:bg-bg-200/60">
      <FileText className="h-4 w-4 shrink-0 text-text-400" />
      <span className="min-w-0 flex-1 truncate font-mono text-[13px] text-text-100">{name}</span>
      <span className={cn("shrink-0 text-[12px] tabular-nums", metaDanger ? "text-red-500" : "text-text-400")}>{meta}</span>
      <ChevronRight className="h-4 w-4 shrink-0 text-text-400" />
    </button>
  );
}

function MemoryFileEditor({ editor }: { editor: MemoryEditor }) {
  const t = useTranslations().projects.memory;
  const tp = useTranslations().projects;
  const tm = useTranslations().modals;
  const [confirmDelete, setConfirmDelete] = useState(false);
  const path = editor.path!;
  const index = isMemoryIndex(path);
  const name = index ? "MEMORY.md" : path;
  return (
    <>
      <div className="mb-3 flex items-center gap-2">
        <Button variant="ghost" className="-ml-2" onClick={() => editor.leave(editor.close)}>
          <ChevronLeft className="h-3.5 w-3.5" />
          {t.back}
        </Button>
        <span className="min-w-0 flex-1 truncate font-mono text-[13px] text-text-200">{name}</span>
        {!index && (
          <Button variant="ghost" onClick={() => setConfirmDelete(true)}>
            <Trash2 className="h-3.5 w-3.5" />
            {t.delete}
          </Button>
        )}
        <Button className={DARK_BUTTON} disabled={editor.loading || !editor.dirty || editor.tooLong} onClick={() => void editor.save()}>
          {tp.save}
        </Button>
      </div>
      {index && <p className="mb-2 text-[12px] leading-relaxed text-text-400">{t.indexHint}</p>}
      <div className="relative">
        <textarea
          aria-label={t.contents.replace("{name}", name)}
          value={editor.draft}
          onChange={(e) => editor.setDraft(e.target.value)}
          disabled={editor.loading}
          placeholder={index ? tp.memoryPlaceholder : t.filePlaceholder}
          rows={14}
          spellCheck={false}
          className={cn(TEXTAREA, "pb-7 font-mono text-[12px] leading-relaxed")}
        />
        {index && (
          <span className={cn("pointer-events-none absolute bottom-2 right-3 text-[11px] tabular-nums", editor.tooLong ? "text-red-500" : "text-text-400")}>
            {editor.draft.trim().length} / {PROJECT_MEMORY_MAX}
          </span>
        )}
      </div>
      {editor.tooLong && !editor.error && (
        <p role="alert" className="mt-1.5 text-[12px] leading-relaxed text-red-500">
          {t.tooLong.replace("{max}", String(PROJECT_MEMORY_MAX))}
        </p>
      )}
      {editor.error && (
        <p role="alert" className="mt-1.5 text-[12px] leading-relaxed text-red-500">
          {editor.error}
        </p>
      )}
      {confirmDelete && (
        <ConfirmDialog
          title={t.deleteConfirm.replace("{name}", nameOf(path))}
          message={t.deleteMessage}
          confirmLabel={t.delete}
          cancelLabel={tm.cancel}
          danger
          onConfirm={() => {
            setConfirmDelete(false);
            void editor.remove();
          }}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </>
  );
}

function NewMemoryFileDialog({ taken, onClose, onCreate }: { taken: (path: string) => boolean; onClose: () => void; onCreate: (path: string) => void }) {
  const t = useTranslations().projects.memory;
  const tm = useTranslations().modals;
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const path = value.trim() && !value.trim().startsWith("/") ? `/${value.trim()}` : value.trim();
  const create = () => {
    if (!path) return;
    if (memoryPathError(path)) return setError(t.pathInvalid);
    if (taken(path)) return setError(t.pathTaken);
    onCreate(path);
  };
  return (
    <Dialog open onClose={onClose} stacked className="max-w-md">
      <DialogHeader>
        <DialogTitle>{t.newFileTitle}</DialogTitle>
      </DialogHeader>
      <form
        className="px-4"
        onSubmit={(e) => {
          e.preventDefault();
          create();
        }}
      >
        <label htmlFor="memory-file-path" className={LABEL}>
          {t.path}
        </label>
        <input
          id="memory-file-path"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setError("");
          }}
          placeholder="/notes/deploys.md"
          spellCheck={false}
          aria-describedby="memory-file-path-hint"
          className={cn(FIELD, "font-mono text-[13px]")}
        />
        <p id="memory-file-path-hint" className={cn("mt-1.5 text-[12px]", error ? "text-red-500" : "text-text-400")} role={error ? "alert" : undefined}>
          {error || t.pathHint}
        </p>
      </form>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>
          {tm.cancel}
        </Button>
        <Button className={DARK_BUTTON} disabled={!path} onClick={create}>
          {t.create}
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
