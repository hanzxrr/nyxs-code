import { useRef, useState } from "react";
import { save as saveDialog } from "@tauri-apps/plugin-dialog";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { NameDialog } from "./NameDialog";
import { useTranslations } from "@/lib/i18n";
import { stripKeyChars } from "@/lib/macKeyGuard";
import {
  artifactById,
  artifactLink,
  createArtifactFolder,
  deleteArtifact,
  duplicateArtifact,
  exportArtifact,
  saveArtifact,
} from "@/lib/artifacts/artifactStore";
import { ARTIFACT_NAME_MAX, type Artifact } from "@/lib/artifacts/types";
import { setPanelVisual, usePanelVisual } from "@/lib/visualPanel";

export type ArtifactAction = "pin" | "rename" | "duplicate" | "copyLink" | "share" | "delete";

/** The letter that runs each action while an artifact's menu is open, as in Claude's app. */
export const ARTIFACT_KEYS: Partial<Record<ArtifactAction, string>> = { pin: "P", rename: "R", copyLink: "C" };

function fileNameOf(name: string): string {
  const slug = name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `${slug || "artifact"}.html`;
}

/** What an artifact's menu does, wherever it opens (the page, the sidebar, the side panel), and
 *  the dialogs it needs. Render `element` once where the hook is used. */
export function useArtifactActions() {
  const t = useTranslations().artifacts;
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState<Artifact | null>(null);
  const [folderFor, setFolderFor] = useState<{ artifactId?: string; name: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const panelVisual = usePanelVisual();

  const flash = (text: string) => {
    setNotice(text);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setNotice(null), 1800);
  };

  const run = async (a: Artifact, action: ArtifactAction) => {
    if (action === "pin") await saveArtifact(a.pinned ? withoutKey(a, "pinned") : { ...a, pinned: true });
    else if (action === "rename") setRenaming({ id: a.id, name: a.name });
    else if (action === "duplicate") await duplicateArtifact(a.id, t.copyName.replace("{name}", a.name));
    else if (action === "copyLink") {
      await navigator.clipboard.writeText(artifactLink(a.id)).then(() => flash(t.linkCopied), () => {});
    } else if (action === "share") {
      // Nyxs has no server to share through yet: sharing is a standalone file to send.
      const path = await saveDialog({ defaultPath: fileNameOf(a.name), filters: [{ name: "HTML", extensions: ["html"] }] }).catch(() => null);
      if (path) await exportArtifact(a.id, path).then(() => flash(t.exported), () => flash(t.exportFailed));
    } else setDeleting(a);
  };

  const moveToFolder = (a: Artifact, folderId: string | null) => saveArtifact(folderId ? { ...a, folderId } : withoutKey(a, "folderId"));
  const moveToProject = (a: Artifact, projectId: string | null) => saveArtifact(projectId ? { ...a, projectId } : withoutKey(a, "projectId"));

  /** The New folder dialog; with an artifact, it goes into the folder made. */
  const newFolder = (artifactId?: string, name = "") => setFolderFor({ artifactId, name });

  const commitRename = (name: string) => {
    const a = renaming && artifactById(renaming.id);
    const clean = stripKeyChars(name).trim().slice(0, ARTIFACT_NAME_MAX);
    if (a && clean && clean !== a.name) void saveArtifact({ ...a, name: clean });
    setRenaming(null);
  };

  const commitFolder = async (name: string) => {
    const clean = stripKeyChars(name).trim();
    const target = folderFor;
    setFolderFor(null);
    if (!clean) return;
    const folder = await createArtifactFolder(clean);
    const a = target?.artifactId ? artifactById(target.artifactId) : undefined;
    if (a) await saveArtifact({ ...a, folderId: folder.id });
  };

  const confirmDelete = async () => {
    const a = deleting;
    setDeleting(null);
    if (!a) return;
    if (panelVisual?.artifactId === a.id) setPanelVisual(null);
    await deleteArtifact(a.id);
    flash(t.deleted);
  };

  const element = (
    <>
      {renaming && (
        <NameDialog title={t.renameTitle} label={t.nameLabel} initial={renaming.name} confirmLabel={t.save} cancelLabel={t.cancel} onSubmit={commitRename} onCancel={() => setRenaming(null)} />
      )}
      {folderFor && (
        <NameDialog
          title={t.newFolderTitle}
          label={t.folderNameLabel}
          initial={folderFor.name}
          confirmLabel={t.create}
          cancelLabel={t.cancel}
          onSubmit={(n) => void commitFolder(n)}
          onCancel={() => setFolderFor(null)}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title={t.deleteTitle}
          message={t.deleteBody.replace("{name}", deleting.name)}
          confirmLabel={t.delete}
          cancelLabel={t.cancel}
          danger
          onConfirm={() => void confirmDelete()}
          onCancel={() => setDeleting(null)}
        />
      )}
      {notice && (
        <div role="status" className="pointer-events-none fixed bottom-6 left-1/2 z-[210] -translate-x-1/2 rounded-[8px] bg-text-100 px-3 py-1.5 text-[13px] text-bg-0 shadow-lg animate-fade-in">
          {notice}
        </div>
      )}
    </>
  );

  return { run, moveToFolder, moveToProject, newFolder, flash, element };
}

export type ArtifactActions = ReturnType<typeof useArtifactActions>;

function withoutKey<K extends keyof Artifact>(a: Artifact, key: K): Artifact {
  const next = { ...a };
  delete next[key];
  return next;
}
