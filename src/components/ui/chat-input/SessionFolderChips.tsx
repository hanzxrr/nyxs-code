import React from "react";
import { FolderPlus, X } from "lucide-react";
import { useTranslations } from "@/lib/i18n";
import { removeSessionFolder, useSessionFolders } from "@/lib/sessionFolders";

const nameOf = (path: string) => path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || path;

/** The folders added to the session with the + menu's "Add folder", beside the folder chip;
 *  each one's × takes it away. */
export const SessionFolderChips: React.FC<{ sessionKey: string }> = ({ sessionKey }) => {
    const t = useTranslations().chatInput;
    const folders = useSessionFolders(sessionKey);
    if (!folders.length) return null;
    return (
        <>
            {folders.map((f) => (
                <span key={f} data-fold-box className="group inline-flex items-center gap-1.5 max-w-[160px] h-6 pl-1.5 pr-1 rounded-[5px] text-[12px] text-text-300 hover:text-text-100 hover:bg-bg-200 transition-colors">
                    <FolderPlus className="w-3.5 h-3.5 shrink-0" />
                    <span data-fold="added" className="truncate">{nameOf(f)}</span>
                    <button
                        type="button"
                        onClick={() => removeSessionFolder(sessionKey, f)}
                        aria-label={t.removeFolder.replace("{name}", nameOf(f))}
                        className="shrink-0 p-0.5 rounded-[4px] text-text-400 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:text-text-100 hover:bg-bg-300 transition-all"
                    >
                        <X className="w-3 h-3" />
                    </button>
                </span>
            ))}
        </>
    );
};
