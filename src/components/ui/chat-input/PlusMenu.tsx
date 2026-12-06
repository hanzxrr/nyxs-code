import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { ClaudeIcon } from "@/components/ui/ClaudeIcon";
import { useTranslations } from "@/lib/i18n";
import { useSettings } from "@/lib/useSettings";
import { desktopOs } from "@/lib/desktopOs";
import { isRemotePath } from "@/lib/remote";
import { openSection } from "@/lib/sections";
import { addSessionFolder } from "@/lib/sessionFolders";
import { listInstalled, type InstalledPlugin } from "@/lib/plugins";
import { getEnabledPlugins } from "@/lib/plugins/pluginSettings";
import { readManifest } from "@/lib/plugins/manifestFile";
import type { PluginManifest } from "@/lib/plugins/schema";
import { PLUGINS_CHANGED_EVENT, type PluginItem } from "@/components/customize/usePluginsData";
import { usePluginActions } from "@/components/customize/usePluginActions";

/** A row of the Plugins submenu: one of Nyxs' own tools behind a setting, or an installed plugin. */
interface PluginRow {
    key: string;
    label: string;
    on: boolean;
    toggle: () => void;
}

const row = "w-full flex items-center gap-2 px-2 py-1 rounded-[5px] text-left whitespace-nowrap text-[13px] leading-5 text-text-100 transition-colors hover:bg-bg-200";
const panel = "bg-bg-100 border border-bg-300 rounded-[5px] shadow-2xl p-1";

/** The installed plugins as the Plugins page lists them, without its catalog and update checks. */
function useInstalledPlugins(active: boolean): PluginItem[] {
    const [items, setItems] = useState<PluginItem[]>([]);
    useEffect(() => {
        if (!active) return;
        let live = true;
        const load = async () => {
            const [installed, enabled] = await Promise.all([
                listInstalled().catch(() => [] as InstalledPlugin[]),
                getEnabledPlugins().catch(() => [] as string[]),
            ]);
            const manifests = await Promise.all(installed.map((p) => readManifest(p.installLocation).catch(() => null as PluginManifest | null)));
            if (!live) return;
            setItems(installed.map((p, i) => ({
                key: `plugin:${p.id}`,
                kind: "plugin",
                name: manifests[i]?.name ?? p.plugin,
                description: manifests[i]?.description ?? "",
                keywords: [],
                group: p.marketplace,
                enabled: enabled.includes(p.id),
                installed: p,
                manifest: manifests[i],
            })));
        };
        void load();
        const reload = () => void load();
        window.addEventListener(PLUGINS_CHANGED_EVENT, reload);
        return () => {
            live = false;
            window.removeEventListener(PLUGINS_CHANGED_EVENT, reload);
        };
    }, [active]);
    return items;
}

/** Turns a plugin on or off as its row on the Plugins page does: turning one on asks first, and
 *  for its settings when it needs them. Kept out of the menu, so its dialogs outlive it. */
function PluginToggle({ item }: { item: PluginItem }) {
    const actions = usePluginActions(item, () => undefined);
    const started = useRef(false);
    useEffect(() => {
        if (started.current) return;
        started.current = true;
        void actions.toggle();
    }, [actions]);
    return createPortal(actions.dialogs, document.body);
}

/**
 * The composer's + menu, as Claude's: add files or a folder, record a skill (`/demo`), open the
 * slash commands, and turn Nyxs' tools and the installed plugins on or off.
 */
export const PlusMenu: React.FC<{
    /** The session the composer writes in (its draft key): an added folder becomes its own. */
    sessionKey: string;
    workspace?: string | null;
    onPickFiles: () => void;
    onRecordSkill: () => void;
    onSlashCommands: () => void;
}> = ({ sessionKey, workspace, onPickFiles, onRecordSkill, onSlashCommands }) => {
    const t = useTranslations().chatInput;
    const { settings, update } = useSettings();
    const [open, setOpen] = useState(false);
    const [sub, setSub] = useState(false);
    const [query, setQuery] = useState("");
    const [toggling, setToggling] = useState<{ item: PluginItem; n: number } | null>(null);
    const ref = useRef<HTMLDivElement>(null);
    const plugins = useInstalledPlugins(sub);

    const close = useCallback(() => {
        setOpen(false);
        setSub(false);
        setQuery("");
    }, []);

    useEffect(() => {
        if (!open) return;
        const onDown = (e: MouseEvent) => {
            if (ref.current && !ref.current.contains(e.target as Node)) close();
        };
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== "Escape") return;
            e.stopPropagation();
            close();
        };
        document.addEventListener("mousedown", onDown);
        document.addEventListener("keydown", onKey, true);
        return () => {
            document.removeEventListener("mousedown", onDown);
            document.removeEventListener("keydown", onKey, true);
        };
    }, [open, close]);

    // A folder only on this PC, beside a project folder: a remote session's tools can't reach one here.
    const canAddFolder = !!workspace && !isRemotePath(workspace);
    const addFolder = async () => {
        close();
        const picked = await openDialog({ directory: true, multiple: false }).catch(() => null);
        if (typeof picked === "string" && picked) addSessionFolder(sessionKey, picked, workspace);
    };
    const run = (action: () => void) => () => {
        close();
        action();
    };

    const s = settings as { allowPreview?: boolean; allowComputerUse?: boolean; allowVideoTools?: boolean };
    const setTool = (key: "allowPreview" | "allowComputerUse" | "allowVideoTools", on: boolean) =>
        update({ [key]: on } as Parameters<typeof update>[0], "user");
    const rows: PluginRow[] = [
        { key: "tool:preview", label: t.toolBrowser, on: s.allowPreview !== false, toggle: () => setTool("allowPreview", s.allowPreview === false) },
        ...(desktopOs() === "linux" ? [] : [{ key: "tool:computer", label: t.toolComputerUse, on: s.allowComputerUse === true, toggle: () => setTool("allowComputerUse", s.allowComputerUse !== true) }]),
        { key: "tool:video", label: t.toolVideoEditor, on: s.allowVideoTools !== false, toggle: () => setTool("allowVideoTools", s.allowVideoTools === false) },
        ...plugins.map((p) => ({ key: p.key, label: p.name, on: p.enabled, toggle: () => setToggling((cur) => ({ item: p, n: (cur?.n ?? 0) + 1 })) })),
    ];
    const q = query.trim().toLowerCase();
    const shown = q ? rows.filter((r) => r.label.toLowerCase().includes(q)) : rows;

    return (
        <div className="relative shrink-0 mb-0.5" ref={ref}>
            <button
                type="button"
                onClick={() => (open ? close() : setOpen(true))}
                aria-label={t.plusMenu}
                aria-haspopup="menu"
                aria-expanded={open}
                className={`inline-flex items-center justify-center shrink-0 transition-colors duration-[120ms] ease-[cubic-bezier(.32,.72,0,1)] h-7 w-7 rounded-[7px] active:scale-95 ${open ? "bg-bg-200 text-text-200" : "text-text-400 hover:text-text-200 hover:bg-bg-200"}`}
            >
                <ClaudeIcon name="Add" className="w-4 h-4" />
            </button>
            {open && (
                <div data-mod-menu data-composer-menu role="menu" className={`absolute bottom-full left-0 mb-2 w-64 z-50 ${panel}`}>
                    <button type="button" role="menuitem" onMouseEnter={() => setSub(false)} onClick={run(onPickFiles)} className={row}>
                        <ClaudeIcon name="Attachment" className="w-4 h-4 shrink-0 text-text-400" />
                        <span className="flex-1">{t.addFilesOrPhotos}</span>
                        <span className="text-[12px] text-text-500">Ctrl+U</span>
                    </button>
                    {canAddFolder && (
                        <button type="button" role="menuitem" onMouseEnter={() => setSub(false)} onClick={() => void addFolder()} className={row}>
                            <ClaudeIcon name="Folder" className="w-4 h-4 shrink-0 text-text-400" />
                            <span className="flex-1">{t.addFolder}</span>
                        </button>
                    )}
                    <button type="button" role="menuitem" onMouseEnter={() => setSub(false)} onClick={run(onRecordSkill)} className={row}>
                        <ClaudeIcon name="Recording" className="w-4 h-4 shrink-0 text-text-400" />
                        <span className="flex-1">{t.recordSkill}</span>
                    </button>
                    <div className="my-1 h-px bg-bg-300 dark:bg-[#30302E]" />
                    <button type="button" role="menuitem" onMouseEnter={() => setSub(false)} onClick={run(onSlashCommands)} className={row}>
                        <ClaudeIcon name="SlashShortcutCommand" className="w-4 h-4 shrink-0 text-text-400" />
                        <span className="flex-1">{t.slashCommands}</span>
                    </button>
                    <button
                        type="button"
                        role="menuitem"
                        aria-haspopup="menu"
                        aria-expanded={sub}
                        onMouseEnter={() => setSub(true)}
                        onClick={() => setSub(true)}
                        className={`${row} ${sub ? "bg-bg-200" : ""}`}
                    >
                        <ClaudeIcon name="Plugin" className="w-4 h-4 shrink-0 text-text-400" />
                        <span className="flex-1">{t.plugins}</span>
                        <ClaudeIcon name="CaretRight" className="w-4 h-4 shrink-0 text-text-400" />
                    </button>
                    {sub && (
                        <div data-mod-menu role="menu" aria-label={t.plugins} className={`absolute left-full bottom-0 ml-1.5 w-[272px] ${panel}`}>
                            <input
                                autoFocus
                                value={query}
                                onChange={(e) => setQuery(e.target.value)}
                                placeholder={t.searchPlugins}
                                aria-label={t.searchPlugins}
                                className="w-full bg-transparent border-0 outline-none px-2 py-1.5 text-[13px] leading-5 text-text-100 placeholder:text-text-500"
                            />
                            <div className="my-1 h-px bg-bg-300 dark:bg-[#30302E]" />
                            <div className="max-h-64 overflow-y-auto custom-scrollbar">
                                {shown.map((r) => (
                                    <button key={r.key} type="button" role="menuitemcheckbox" aria-checked={r.on} onClick={r.toggle} className={row}>
                                        <span aria-hidden className="w-4 h-4 shrink-0 rounded-[4px] border border-bg-300 inline-flex items-center justify-center text-[9.5px] font-medium text-text-300">
                                            {r.label.charAt(0).toUpperCase()}
                                        </span>
                                        <span className="flex-1 min-w-0 truncate">{r.label}</span>
                                        <span aria-hidden className={`w-8 h-[18px] shrink-0 rounded-full transition-colors relative ${r.on ? "bg-accent" : "bg-bg-300"}`}>
                                            <span className={`absolute top-[2px] w-[14px] h-[14px] rounded-full bg-bg-0 transition-all ${r.on ? "left-4" : "left-[2px]"}`} />
                                        </span>
                                    </button>
                                ))}
                                {!shown.length && <p className="px-2 py-1 text-[12px] text-text-400">{t.noPluginsMatch}</p>}
                            </div>
                            <div className="my-1 h-px bg-bg-300 dark:bg-[#30302E]" />
                            <button type="button" role="menuitem" onClick={run(() => openSection("customize"))} className={row}>
                                <ClaudeIcon name="Plugin" className="w-4 h-4 shrink-0 text-text-400" />
                                <span className="flex-1">{t.managePlugins}</span>
                                <ClaudeIcon name="ArrowUpRight" className="w-4 h-4 shrink-0 text-text-400" />
                            </button>
                        </div>
                    )}
                </div>
            )}
            {toggling && <PluginToggle key={`${toggling.item.key}:${toggling.n}`} item={toggling.item} />}
        </div>
    );
};
