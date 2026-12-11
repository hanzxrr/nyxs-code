import { useEffect, useState } from "react";
import { Folder } from "lucide-react";
import { Dialog, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { readTrustedFolders, untrustFolder } from "@/lib/desktopStorage";
import { useTranslations } from "@/lib/i18n";
import { paneButtonClass } from "../settingsControls";

/** The last part of a path, for the row's name. */
function folderName(path: string): string {
  const parts = path.replace(/[\\/]+$/, "").split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

/** Settings › Desktop app › Trusted folders › Manage: the trusted folders, each with Remove. */
export function TrustedFoldersDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const tp = useTranslations().settings.desktopAppPane;
  const [folders, setFolders] = useState<string[] | null>(null);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    void readTrustedFolders().then((f) => { if (alive) setFolders(f); }, () => { if (alive) setFolders([]); });
    return () => { alive = false; };
  }, [open]);

  const remove = (path: string) => {
    setFolders((f) => f?.filter((p) => p !== path) ?? null);
    void untrustFolder(path).catch(() => void readTrustedFolders().then(setFolders, () => undefined));
  };

  return (
    <Dialog open={open} onClose={onClose} stacked className="max-w-[560px]">
      <DialogHeader>
        <DialogTitle>{tp.trustedFolders}</DialogTitle>
      </DialogHeader>
      <p className="px-4 text-[14px] text-text-300">{tp.trustedFoldersDesc}</p>
      <div className="px-4 pt-2 pb-4">
        {folders && folders.length === 0 && <p className="py-3 text-[14px] text-text-400">{tp.noTrustedFolders}</p>}
        <ul className="max-h-[50vh] overflow-y-auto divide-y divide-text-100/[0.07] custom-scrollbar">
          {folders?.map((path) => (
            <li key={path} className="flex items-center gap-3 py-2.5">
              <Folder className="size-4 shrink-0 text-text-300" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[14px] text-text-100">{folderName(path)}</p>
                <p className="truncate text-[13px] text-text-400">{path}</p>
              </div>
              <button
                type="button"
                className={paneButtonClass}
                aria-label={tp.removeFolder.replace("{name}", folderName(path))}
                onClick={() => remove(path)}
              >
                {tp.remove}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Dialog>
  );
}
