import { useState } from "react";
import { useTranslations } from "@/lib/i18n";
import {
  deleteProjectMemoryFile,
  isMemoryIndex,
  projectMemory,
  readProjectMemoryFile,
  useProjectMemory,
  writeProjectMemoryFile,
} from "@/lib/projects/projectStore";
import { PROJECT_MEMORY_MAX } from "@/lib/projects/types";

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
