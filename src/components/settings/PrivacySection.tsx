import { useState, useEffect, type ReactNode } from "react";
import { Check, Loader2 } from "lucide-react";
import { ChevronDown } from "@/components/artifacts/design/claudeIconsBasic";
import { openExternalUrl } from "@/lib/openExternal";
import { siteUrl } from "@/lib/siteLinks";
import { describeError, invoke } from "@/lib/ipc";
import { save } from "@tauri-apps/plugin-dialog";
import { userNyxsDir } from "@/lib/paths";
import { getRagConsent, setRagConsent } from "@/lib/globalConfig";
import { notifyRagConsentChanged, onRagConsentChanged } from "@/lib/ragConsentEvents";
import { ragStats } from "@/lib/rag";
import { onRagRunStatusChanged, ragRunStatus, requestRagIndex, type RagRunStatus } from "@/lib/ragStatus";
import { workspaceName } from "@/lib/workspace";
import { getLanguage, useTranslations } from "@/lib/i18n";
import { DEFAULT_SETTINGS } from "@/lib/configSchema";
import type { PrivacySettings } from "@/lib/privacySettings";
import { useSettings } from "@/lib/useSettings";

/** What `nyxs_export_data` put in the zip. */
type ExportSummary = { projects: number; sessions: number; artifacts: number; configFiles: number };
import { PaneGroup, PaneRow, SettingsToggle, paneButtonClass } from "./settingsControls";
import { localDate } from "@/lib/localDate";

/** One of the explanations under the intro: a row that opens to its points. */
function Disclosure({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between gap-4 rounded-[8px] py-3 text-left text-[14px] leading-5 text-text-100"
      >
        {title}
        <ChevronDown className={`size-4 shrink-0 text-text-300 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && <ul className="list-disc space-y-1.5 pb-3 pl-5 text-[14px] leading-5 text-text-300">{children}</ul>}
    </div>
  );
}

/** A point of a {@link Disclosure}: what it is, then how. */
function Point({ title, children, tag }: { title: string; children: ReactNode; tag?: string }) {
  return (
    <li>
      <span className="text-text-100">{title}.</span> {children}
      {tag && <span className="ml-1.5 rounded-[6px] bg-text-100/[0.07] px-1.5 py-0.5 text-[12px] text-text-300">{tag}</span>}
    </li>
  );
}

const lineButton = paneButtonClass;

/**
 * Whether the open project is indexed, with the way to change it: the switch is for every
 * project, and "Stop indexing" leaves this one out until "Index now" here.
 * "Indexed" means the index is on disk (ragStats), not just that it's allowed: from
 * 2026-08-25 to 2026-11-30 the service failed every pass while this line said "indexed".
 */
function SemanticProjectLine({ workspace }: { workspace: string }) {
  const p = useTranslations().settings.privacyPage;
  const [consent, setConsent] = useState<"granted" | "declined" | undefined | null>(null);
  const [run, setRun] = useState<RagRunStatus | undefined>(() => ragRunStatus(workspace));
  const [hasIndex, setHasIndex] = useState<boolean | null>(null);

  useEffect(() => {
    let alive = true;
    const read = () => void getRagConsent(workspace).then((c) => { if (alive) setConsent(c); });
    read();
    const off = onRagConsentChanged(read);
    return () => {
      alive = false;
      off();
    };
  }, [workspace]);

  useEffect(() => {
    let alive = true;
    const read = () => {
      const now = ragRunStatus(workspace);
      setRun(now);
      // The index only changes size while indexing: its stats are read again once a pass ends.
      if (now?.state !== "indexing") {
        void ragStats(workspace)
          .then((s) => { if (alive) setHasIndex(s.exists && s.chunks > 0); })
          .catch(() => { if (alive) setHasIndex(false); });
      }
    };
    read();
    const off = onRagRunStatusChanged(read);
    return () => {
      alive = false;
      off();
    };
  }, [workspace]);

  if (consent === null || (consent !== "declined" && hasIndex === null && !run)) return null;
  const name = workspaceName(workspace);
  const stop = () => void setRagConsent(workspace, "declined").then(notifyRagConsentChanged);
  const putBack = () =>
    void setRagConsent(workspace, "granted").then(() => {
      notifyRagConsentChanged();
      requestRagIndex(workspace);
    });

  let dot = "bg-text-500";
  let text = p.semanticNotIndexed.replace("{name}", name);
  let action: ReactNode = (
    <button type="button" onClick={putBack} className={lineButton}>
      {p.semanticIndexNow}
    </button>
  );
  if (consent !== "declined") {
    const stopButton = (
      <button type="button" onClick={stop} className={lineButton}>
        {p.semanticStop}
      </button>
    );
    const indexNow = (label: string) => (
      <button type="button" onClick={() => requestRagIndex(workspace)} className={lineButton}>
        {label}
      </button>
    );
    if (run?.state === "indexing") {
      dot = "";
      text = p.semanticIndexing.replace("{name}", name) + (run.total > 0 ? ` ${run.done}/${run.total}` : "");
      action = stopButton;
    } else if (run?.state === "failed") {
      dot = "bg-red-400";
      text = p.semanticFailed.replace("{name}", name);
      action = <>{indexNow(p.semanticRetry)}{stopButton}</>;
    } else if (hasIndex) {
      dot = "bg-green-500";
      text = p.semanticIndexed.replace("{name}", name);
      action = stopButton;
    } else {
      action = <>{indexNow(p.semanticIndexNow)}{stopButton}</>;
    }
  }
  return (
    <div className="mt-2 flex items-center gap-3 flex-wrap">
      <span className="inline-flex items-center gap-1.5 text-[12px] text-text-300">
        {dot ? <span className={`w-1.5 h-1.5 rounded-full ${dot}`} /> : <Loader2 className="w-3 h-3 animate-spin" />}
        {text}
      </span>
      <span className="inline-flex items-center gap-2">{action}</span>
    </div>
  );
}

export function PrivacySection({ title, workspace }: { title: ReactNode; workspace?: string | null }) {
  const p = useTranslations().settings.privacyPage;
  const pp = useTranslations().settings.privacyPane;
  const { settings, perSource, update } = useSettings();
  // The user's own choices: the privacy switches are read from that layer only (privacySettings).
  const privacy: PrivacySettings = {
    ...DEFAULT_SETTINGS.privacy,
    ...((perSource.user as { privacy?: Partial<PrivacySettings> } | undefined)?.privacy ?? {}),
  };
  const setPrivacy = (key: keyof PrivacySettings, value: boolean) =>
    update({ privacy: { [key]: value } } as Parameters<typeof update>[0], "user");
  const promptSuggestions = (settings as { promptSuggestions?: boolean }).promptSuggestions ?? true;
  const [dataDir, setDataDir] = useState("");
  const [exporting, setExporting] = useState(false);
  const [exported, setExported] = useState(false);
  /** Why the last export failed, until the next try. */
  const [exportError, setExportError] = useState<string | null>(null);
  const t = useTranslations();

  useEffect(() => {
    void userNyxsDir().then(setDataDir).catch(() => {});
  }, []);

  const openPath = async () => {
    if (!dataDir) return;
    await invoke("agent_open_path", { path: dataDir }).catch(() => {});
  };

  // Sessions, artifacts and settings in one zip, written by the backend (`nyxs_export_data`),
  // which leaves out caches and indexes and takes every key and token out.
  const exportData = async () => {
    setExportError(null);
    const day = localDate();
    let target: string | null;
    try {
      target = await save({
        defaultPath: `nyxs-export-${day}.zip`,
        filters: [{ name: "Zip", extensions: ["zip"] }],
      });
    } catch (e) {
      setExportError(describeError(e, t));
      return;
    }
    if (!target) return;
    setExporting(true);
    try {
      await invoke<ExportSummary>("nyxs_export_data", { dest: target });
      setExported(true);
      setTimeout(() => setExported(false), 2500);
    } catch (e) {
      // Kept until the next try, so the button stays usable for a retry.
      setExportError(describeError(e, t));
    } finally {
      setExporting(false);
    }
  };

  return (
    <div>
      <section className="mb-8 flex flex-col gap-3">
        <h2 className="text-[15px] leading-5 font-[580] text-text-100">{title}</h2>
        <p className="text-[14px] leading-5 text-text-300">
          {p.intro}{" "}
          <button type="button" className="underline underline-offset-2 hover:text-text-100" onClick={() => void openExternalUrl(siteUrl("privacy", getLanguage()))}>
            {pp.privacyPolicy}
          </button>
          .
        </p>
        <div className="divide-y divide-text-100/[0.07]">
          <Disclosure title={pp.howProtect}>
            <Point title={p.localFirstTitle}>{p.localFirstDesc}</Point>
            <Point title={p.byokTitle}>{p.byokDesc}</Point>
          </Disclosure>
          <Disclosure title={pp.howUse}>
            <Point title={p.noTrainingTitle}>{p.noTrainingDesc}</Point>
            <Point title={p.dictationTitle} tag={p.whenUsed}>{p.dictationDesc}</Point>
            <Point title={p.cloudTitle} tag={p.whenUsed}>{p.cloudDesc}</Point>
            <Point title={p.usageTitle} tag={p.always}>{p.usageDesc}</Point>
          </Disclosure>
        </div>
      </section>

      <PaneGroup title={pp.preferences}>
        <p className="py-3 text-[14px] leading-5 text-text-300">{p.serviceIntro}</p>
        <PaneRow label={p.chatTitlesTitle} desc={p.chatTitlesDesc}>
          <SettingsToggle label={p.chatTitlesTitle} checked={privacy.chatTitles} onChange={(v) => void setPrivacy("chatTitles", v).catch(() => {})} />
        </PaneRow>
        <PaneRow label={p.suggestionsTitle} desc={p.suggestionsDesc}>
          <SettingsToggle
            label={p.suggestionsTitle}
            checked={promptSuggestions}
            onChange={(v) => void update({ promptSuggestions: v } as Parameters<typeof update>[0], "user").catch(() => {})}
          />
        </PaneRow>
        <PaneRow label={p.imagesTitle} desc={p.imagesDesc}>
          <SettingsToggle label={p.imagesTitle} checked={privacy.imageDescriptions} onChange={(v) => void setPrivacy("imageDescriptions", v).catch(() => {})} />
        </PaneRow>
        <div>
          <PaneRow label={p.semanticTitle} desc={p.semanticDesc}>
            <SettingsToggle
              label={p.semanticTitle}
              checked={privacy.semanticSearch}
              onChange={(v) => {
                // Turning it on indexes the open project right away, once the setting is saved:
                // indexing reads it, and skips a project that was left out.
                void setPrivacy("semanticSearch", v)
                  .then(() => { if (v && workspace) requestRagIndex(workspace); })
                  .catch(() => {});
              }}
            />
          </PaneRow>
          {privacy.semanticSearch && workspace && (
            <div className="-mt-1 pb-3">
              <SemanticProjectLine workspace={workspace} />
            </div>
          )}
        </div>
        <PaneRow label={p.deviceTitle} desc={p.deviceDesc}>
          <SettingsToggle label={p.deviceTitle} checked={privacy.deviceDetails} onChange={(v) => void setPrivacy("deviceDetails", v).catch(() => {})} />
        </PaneRow>
        <PaneRow label={p.errorReportsTitle} desc={p.errorReportsDesc}>
          <SettingsToggle label={p.errorReportsTitle} checked={privacy.errorReports} onChange={(v) => void setPrivacy("errorReports", v).catch(() => {})} />
        </PaneRow>
      </PaneGroup>

      <PaneGroup title={p.yourData}>
        <PaneRow label={p.exportTitle} desc={exportError ?? p.exportDesc}>
          <button type="button" onClick={exportData} disabled={exporting} className={paneButtonClass}>
            {exporting ? <Loader2 className="size-3.5 animate-spin" /> : exported ? <Check className="size-3.5 text-green-500" /> : null}
            {exporting ? p.exporting : exported ? p.exportDone : p.exportButton}
          </button>
        </PaneRow>
        <PaneRow label={p.dataFolderTitle} desc={<span className="block truncate font-mono text-[13px]">{dataDir || "~/.nyxs"}</span>}>
          <button type="button" onClick={openPath} className={paneButtonClass}>
            {p.openPath}
          </button>
        </PaneRow>
      </PaneGroup>
    </div>
  );
}
