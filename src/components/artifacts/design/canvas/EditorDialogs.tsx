import { editDesign } from "@/lib/artifacts/design/designStore";
import { deletePage, renamePage } from "@/lib/artifacts/design/ops";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { keys } from "@/lib/artifacts/design/keys";
import { NameDialog } from "../../NameDialog";
import { ExportPicker } from "../ExportPicker";
import { pageContents } from "@/lib/artifacts/design/pageText";
import type { DesignDoc } from "@/lib/artifacts/design/model";
import type { DesignScope } from "./scope";

/** Renaming and deleting a page. */
export function PageDialogs({ renaming, t, doc, setRenaming, confirmDelete, setConfirmDelete, flash, setPageId }: Pick<DesignScope, "renaming" | "t" | "doc" | "setRenaming" | "confirmDelete" | "setConfirmDelete" | "flash" | "setPageId"> & { doc: DesignDoc }) {
  return (
    <>
      {renaming?.kind === "page" && (
        <NameDialog
          title={t.renamePage}
          label={t.pageName}
          initial={doc.pages.find((p) => p.id === renaming.id)?.name ?? ""}
          confirmLabel={t.rename}
          cancelLabel={t.cancel}
          onCancel={() => setRenaming(null)}
          onSubmit={(name) => {
            editDesign((d) => renamePage(d, renaming.id, name));
            setRenaming(null);
          }}
        />
      )}
      {confirmDelete && (() => {
        const p = doc.pages.find((x) => x.id === confirmDelete);
        if (!p) return null;
        const held = pageContents(p, t as unknown as Record<string, string>);
        return (
          <ConfirmDialog
            title={t.deletePageTitle.replace("{name}", p.name)}
            message={held ? (held.many ? t.deletePageWhat : t.deletePageWhatOne).replace("{what}", held.what).replace("{undoKey}", keys("cmd+z")) : undefined}
            confirmLabel={t.deletePage}
            cancelLabel={t.cancel}
            danger
            focusCancel
            onCancel={() => setConfirmDelete(null)}
            onConfirm={() => {
              setConfirmDelete(null);
              // The page may have become the only one while the dialog was open (Nyxs works too).
              if (doc.pages.length < 2) return flash(t.onlyPageNow.replace("{name}", p.name));
              const r = deletePage(doc, p.id);
              if (!r) return;
              editDesign(() => r.doc);
              setPageId(r.next);
              flash(held ? t.pageDeletedWith.replace("{name}", p.name).replace("{what}", held.what) : t.pageDeleted.replace("{name}", p.name));
            }}
          />
        );
      })()}
    </>
  );
}

/** Pasting artboards that run code, and choosing what to export. */
export function PasteAndExportDialogs({ pasteAsk, t, setPasteAsk, exportPick, pickable, exportPicked, setExportPick }: Pick<DesignScope, "pasteAsk" | "t" | "setPasteAsk" | "exportPick" | "pickable" | "exportPicked" | "setExportPick">) {
  return (
    <>
      {pasteAsk && (
        <ConfirmDialog
          title={t.pasteWithCodeTitle}
          message={(pasteAsk.count === 1 ? t.pasteCodeTrustOne : t.pasteCodeTrustMany).replace("{count}", String(pasteAsk.count))}
          confirmLabel={t.pasteWithCode}
          cancelLabel={t.cancel}
          alternative={{
            label: t.pasteWithoutCode,
            onClick: () => {
              pasteAsk.resolve("plain");
              setPasteAsk(null);
            },
          }}
          onConfirm={() => {
            pasteAsk.resolve("code");
            setPasteAsk(null);
          }}
          onCancel={() => {
            pasteAsk.resolve(null);
            setPasteAsk(null);
          }}
        />
      )}
      {exportPick && <ExportPicker format={exportPick} boards={pickable} onExport={(list, scale) => void exportPicked(exportPick, list, scale)} onClose={() => setExportPick(null)} t={t} />}
    </>
  );
}
