import { lazy, Suspense, useEffect, useId, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { invoke } from "@/lib/ipc";
import { useTranslations } from "@/lib/i18n";
import { resetOnboarding } from "@/lib/onboarding";
import { useSettings } from "@/lib/useSettings";
import { subscribeSettings } from "@/lib/settingsRuntime";
import { userNyxsDir } from "@/lib/paths";
import { desktopOs } from "@/lib/desktopOs";
import { setBrowserPrefs, useBrowserPrefs } from "@/lib/browserPrefs";
import type { FeatureSettings } from "@/lib/featureSettings";
import { DEFAULT_SEARCH_ENGINE, SEARCH_ENGINES, isValidSearchTemplate, type SearchEngineId } from "@/lib/searchEngines";
import {
  acceleratorLabel,
  acceleratorOf,
  keepAwakeEnabled,
  quickEntryShortcut,
  setDesktopSettings,
  trayEnabled,
} from "@/lib/desktopSettings";
import {
  DEFAULT_BINDINGS,
  chordOf,
  clashesWith,
  isModifierOnly,
  overridesFor,
  problemWith,
  useBindings,
} from "@/lib/keyBindings";
import type { NyxsSettings } from "@/lib/settingsRuntime";
import { useInstalledVersion } from "@/lib/useInstalledVersion";
import { TechnicalDetails, VersionRow } from "./AboutPage";
import { SettingSelect } from "./SettingSelect";
import type { SectionId } from "./settingsNav";
import { PaneGroup, PaneRow, SettingsToggle, paneButtonClass, paneFieldClass } from "./settingsControls";
import { useSavedField } from "./useSaveOnLeave";
import { ShortcutField } from "./desktop/ShortcutField";
import { StorageDialog } from "./desktop/StorageDialog";
import { TrustedFoldersDialog } from "./desktop/TrustedFoldersDialog";
import { reloadApp } from "@/lib/reloadCause";

const ShortcutsModal = lazy(() => import("@/components/ShortcutsModal").then((m) => ({ default: m.ShortcutsModal })));

const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** Whether Nyxs opens at sign-in, as the system holds it (nothing is kept in the app). */
function useRunOnStartup(): [boolean | null, (on: boolean) => void] {
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    if (!isTauri) return;
    let alive = true;
    const read = () => void invoke<boolean>("autostart_get").then((v) => { if (alive) setOn(v); }, () => {});
    read();
    // Changed meanwhile in the system's own list (Windows Settings › Apps › Startup).
    window.addEventListener("focus", read);
    return () => {
      alive = false;
      window.removeEventListener("focus", read);
    };
  }, []);
  const set = (next: boolean) => {
    setOn(next);
    void invoke<boolean>("autostart_set", { on: next }).then(setOn, () => setOn(!next));
  };
  return [on, set];
}

type DictationChoice = "default" | "custom" | "off";

/** Settings › Desktop app: this computer's copy of Nyxs — its version and updates, how it starts
 *  and stays (sign-in, tray, keeping the computer awake), its global and in-app shortcuts, the
 *  space it takes, the folders it trusts, the built-in browser, and the way to its extensions. */
export function DesktopAppSection({ onWhatsNew, onOpenSection }: { onWhatsNew?: () => void; onOpenSection?: (id: SectionId) => void }) {
  const tr = useTranslations();
  const t = tr.settings;
  const tp = t.desktopAppPane;
  const cs = tr.codeSettings;
  const o = tr.onboarding;
  const { settings, update } = useSettings();
  const fs = settings as FeatureSettings;
  const mac = desktopOs() === "macos";
  const version = useInstalledVersion();
  const [runOnStartup, setRunOnStartup] = useRunOnStartup();
  const tray = useSyncExternalStore(subscribeSettings, trayEnabled, trayEnabled);
  const keepAwake = useSyncExternalStore(subscribeSettings, keepAwakeEnabled, keepAwakeEnabled);
  const quick = useSyncExternalStore(subscribeSettings, quickEntryShortcut, quickEntryShortcut);
  const bindings = useBindings();
  const browserPrefs = useBrowserPrefs();
  const [dataDir, setDataDir] = useState("");
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [storageOpen, setStorageOpen] = useState(false);
  const [trustedOpen, setTrustedOpen] = useState(false);
  const [pickedCustom, setPickedCustom] = useState(false);
  const quickDescId = useId();
  const dictationDescId = useId();

  useEffect(() => {
    let alive = true;
    void userNyxsDir().then((d) => { if (alive) setDataDir(d); }, () => {});
    return () => { alive = false; };
  }, []);

  // Only the change goes in: settings.json is deep-merged with the project's layers.
  const setBrowser = (patch: Record<string, unknown>) => update({ browser: patch } as Parameters<typeof update>[0], "user");
  const searchUrlField = useSavedField(fs.browser?.customSearchUrl ?? "", (customSearchUrl) => setBrowser({ customSearchUrl }));
  const engine = (SEARCH_ENGINES.some((e) => e.id === fs.browser?.searchEngine) || fs.browser?.searchEngine === "custom"
    ? fs.browser?.searchEngine
    : DEFAULT_SEARCH_ENGINE) as SearchEngineId;

  // The Quick Entry shortcut: the backend tries it first, and only one it could register is saved.
  const saveQuick = async (accel: string | null) => {
    try {
      await invoke("quick_shortcut_set", { accelerator: accel });
    } catch {
      throw new Error(tp.shortcutInUse);
    }
    await setDesktopSettings({ quickEntryShortcut: accel });
  };

  // The dictation shortcut is one of the app's shortcuts (Keyboard shortcuts lists it too).
  const dictation = bindings.dictation;
  const dictationChoice: DictationChoice = dictation === null ? "off" : dictation === DEFAULT_BINDINGS.dictation && !pickedCustom ? "default" : "custom";
  const saveDictation = async (chord: string | null) => {
    await update({ shortcuts: overridesFor("dictation", chord) } as Partial<NyxsSettings>, "user");
  };
  const readChord = (e: KeyboardEvent<HTMLElement>) => {
    if (isModifierOnly(e.nativeEvent)) return null;
    const chord = chordOf(e.nativeEvent);
    if (!chord) return "modifier" as const;
    const problem = problemWith(chord);
    if (problem?.kind === "needsModifier") return "modifier" as const;
    return chord;
  };
  const saveCustomDictation = async (chord: string | null) => {
    if (chord) {
      const problem = problemWith(chord);
      if (problem?.kind === "reserved") throw new Error(tr.shortcutsModal.reserved);
      const clash = clashesWith("dictation", chord, bindings)[0];
      if (clash) {
        const name = (tr.shortcutsModal as Record<string, string>)[clash] ?? clash;
        throw new Error(tr.shortcutsModal.usedBy.replace("{name}", name));
      }
    }
    await saveDictation(chord);
  };

  return (
    <div>
      {/* The pane names its page in the menu, not over the content. */}
      <h2 className="sr-only">{t.desktopApp}</h2>

      <PaneGroup title={t.desktopApp}>
        {version && <VersionRow version={version} onWhatsNew={onWhatsNew} />}

        {isTauri && (
          <PaneRow label={tp.runOnStartup} desc={tp.runOnStartupDesc}>
            <SettingsToggle checked={runOnStartup === true} onChange={setRunOnStartup} label={tp.runOnStartup} />
          </PaneRow>
        )}

        {isTauri && (
          <PaneRow label={tp.quickEntry} desc={<span id={quickDescId}>{tp.quickEntryDesc}</span>}>
            <ShortcutField
              value={quick}
              label={tp.quickEntry}
              describedBy={quickDescId}
              read={(e) => {
                const accel = acceleratorOf(e);
                if (accel) return accel;
                if (["Control", "Shift", "Alt", "Meta", "AltGraph", "OS"].includes(e.key)) return null;
                return "modifier";
              }}
              display={(v) => acceleratorLabel(v, mac)}
              save={saveQuick}
            />
          </PaneRow>
        )}

        <PaneRow label={tp.dictation} desc={<span id={dictationDescId}>{tp.dictationDesc}</span>}>
          <div className="flex flex-col items-end gap-2">
            <div className="w-[220px]">
              <SettingSelect<DictationChoice>
                pane
                ariaLabel={tp.dictation}
                value={dictationChoice}
                options={[
                  { id: "default", label: mac ? "⌘D" : tp.shortcutCtrlD },
                  { id: "custom", label: tp.custom },
                  { id: "off", label: tp.noShortcut },
                ]}
                onChange={(v) => {
                  setPickedCustom(v === "custom");
                  if (v === "default") void saveDictation(DEFAULT_BINDINGS.dictation);
                  else if (v === "off") void saveDictation(null);
                  else if (dictation === null) void saveDictation(DEFAULT_BINDINGS.dictation);
                }}
              />
            </div>
            {dictationChoice === "custom" && (
              <ShortcutField
                value={dictation}
                label={tp.dictation}
                describedBy={dictationDescId}
                read={readChord}
                display={(v) => v}
                save={saveCustomDictation}
                clearable={false}
              />
            )}
          </div>
        </PaneRow>

        <PaneRow label={tp.keyboardShortcuts} desc={tp.keyboardShortcutsDesc}>
          <button type="button" className={paneButtonClass} onClick={() => setShortcutsOpen(true)}>{tp.manage}</button>
        </PaneRow>

        {isTauri && (
          <PaneRow label={mac ? tp.menuBar : tp.tray} desc={mac ? tp.menuBarDesc : tp.trayDesc}>
            <SettingsToggle checked={tray} onChange={(v) => void setDesktopSettings({ tray: v })} label={mac ? tp.menuBar : tp.tray} />
          </PaneRow>
        )}

        {isTauri && (
          <PaneRow label={tp.keepAwake} desc={tp.keepAwakeDesc}>
            <SettingsToggle checked={keepAwake} onChange={(v) => void setDesktopSettings({ keepAwake: v })} label={tp.keepAwake} />
          </PaneRow>
        )}

        {isTauri && (
          <PaneRow label={tp.storage} desc={tp.storageDesc}>
            <button type="button" className={paneButtonClass} onClick={() => setStorageOpen(true)}>{tp.manage}</button>
          </PaneRow>
        )}

        {dataDir && (
          <PaneRow
            label={tp.storageFolder}
            desc={(() => {
              const [before, after = ""] = tp.storageFolderDesc.split("{path}");
              return (
                <>
                  {before}
                  <button
                    type="button"
                    className="break-all text-left text-accent underline-offset-2 hover:underline"
                    onClick={() => void invoke("agent_open_path", { path: dataDir }).catch(() => undefined)}
                  >
                    {dataDir}
                  </button>
                  {after}
                </>
              );
            })()}
          />
        )}

        <PaneRow label={tp.trustedFolders} desc={tp.trustedFoldersDesc}>
          <button type="button" className={paneButtonClass} onClick={() => setTrustedOpen(true)}>{tp.manage}</button>
        </PaneRow>

        <PaneRow label={o.replayTitle} desc={o.replayDesc}>
          <button
            type="button"
            className={paneButtonClass}
            onClick={() => void resetOnboarding().then(() => reloadApp("setup started over"))}
          >
            {o.replayAction}
          </button>
        </PaneRow>
      </PaneGroup>

      <PaneGroup title={tp.browserUse}>
        <PaneRow label={tp.openLinks} desc={tp.openLinksDesc}>
          <SettingsToggle checked={browserPrefs.openLinksInApp} onChange={(v) => setBrowserPrefs({ openLinksInApp: v })} label={tp.openLinks} />
        </PaneRow>
        <PaneRow label={cs.browserThemeTitle} desc={cs.browserThemeDesc}>
          <SettingsToggle checked={fs.browser?.followTheme ?? true} onChange={(v) => setBrowser({ followTheme: v })} label={cs.browserThemeTitle} />
        </PaneRow>
        <PaneRow label={cs.searchEngineTitle} desc={cs.searchEngineDesc}>
          <SettingSelect<SearchEngineId>
            pane
            value={engine}
            ariaLabel={cs.searchEngineTitle}
            onChange={(v) => setBrowser({ searchEngine: v })}
            options={[...SEARCH_ENGINES.map((e) => ({ id: e.id, label: e.name })), { id: "custom" as const, label: cs.searchEngineCustom }]}
          />
        </PaneRow>
        {fs.browser?.searchEngine === "custom" && (
          <PaneRow label={cs.customSearchTitle} desc={cs.customSearchDesc}>
            <input
              type="text"
              spellCheck={false}
              aria-label={cs.customSearchTitle}
              aria-invalid={!!fs.browser?.customSearchUrl && !isValidSearchTemplate(fs.browser.customSearchUrl)}
              className={`${paneFieldClass} w-64 aria-[invalid=true]:ring-red-500/70`}
              placeholder="https://example.com/search?q=%s"
              {...searchUrlField}
            />
          </PaneRow>
        )}
      </PaneGroup>

      <PaneGroup>
        <PaneRow label={tp.extensions} desc={tp.extensionsDesc}>
          <button type="button" className={paneButtonClass} disabled={!onOpenSection} onClick={() => onOpenSection?.("extensiones")}>
            {tp.manage}
          </button>
        </PaneRow>
      </PaneGroup>

      {version && (
        <div className="mt-2">
          <TechnicalDetails version={version} />
        </div>
      )}

      {shortcutsOpen && (
        <Suspense fallback={null}>
          <ShortcutsModal open onClose={() => setShortcutsOpen(false)} />
        </Suspense>
      )}
      <StorageDialog open={storageOpen} onClose={() => setStorageOpen(false)} />
      <TrustedFoldersDialog open={trustedOpen} onClose={() => setTrustedOpen(false)} />
    </div>
  );
}

