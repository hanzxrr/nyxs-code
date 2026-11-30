import { useState, useEffect, type ReactNode } from "react";
import { Check, Loader2, Download, Lock, Server, HardDrive, FolderOpen } from "lucide-react";
import { invoke } from "@/lib/ipc";
import { save } from "@tauri-apps/plugin-dialog";
import { userNyxsDir, userSettingsFile } from "@/lib/paths";
import { getRagConsent, loadGlobalConfig, setRagConsent } from "@/lib/globalConfig";
import { askRagConsent, notifyRagConsentChanged, onRagConsentChanged } from "@/lib/ragConsentAsk";
import { ragStats } from "@/lib/rag";
import { onRagRunStatusChanged, ragRunStatus, requestRagIndex, type RagRunStatus } from "@/lib/ragStatus";
import { workspaceName } from "@/lib/workspace";
import { useTranslations } from "@/lib/i18n";
import { DEFAULT_SETTINGS } from "@/lib/configSchema";
import type { PrivacySettings } from "@/lib/privacySettings";
import { useSettings } from "@/lib/useSettings";
import { SectionTitle, SettingsToggle } from "./settingsControls";

function PrivacyInfoCard({ icon, title, desc }: { icon: ReactNode; title: string; desc: string }) {
  return (
    <div className="flex items-start gap-3 p-4 rounded-lg border border-bg-300 bg-bg-100">
      <span className="shrink-0 w-9 h-9 rounded-md bg-accent/15 text-accent flex items-center justify-center">
        {icon}
      </span>
      <div className="min-w-0">
        <p className="text-sm font-medium text-text-100">{title}</p>
        <p className="text-[12px] text-text-400 mt-0.5 leading-relaxed">{desc}</p>
      </div>
    </div>
  );
}

/** One row of what goes to the Nyxs service: a switch, or a tag saying when it's sent. */
function ServiceRow({ title, desc, extra, children }: { title: string; desc: string; extra?: ReactNode; children: ReactNode }) {
  return (
    <li className="flex items-start justify-between gap-4 py-4">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-text-100">{title}</p>
        <p className="text-[12px] text-text-400 mt-0.5">{desc}</p>
        {extra}
      </div>
      {children}
    </li>
  );
}

const lineButton =
  "h-7 px-2.5 rounded-[6px] border border-bg-300 text-[12px] text-text-200 hover:bg-bg-200 hover:text-text-100";

/**
 * Whether the open project is indexed, with the way to change it: "Not now" in the dialog keeps
 * the switch on (it's for every project) and leaves this one out, until "Index now" here.
 * "Indexed" means the index is on disk (ragStats), not just that the user agreed: from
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

  if (consent === null || (consent === "granted" && hasIndex === null && !run)) return null;
  const name = workspaceName(workspace);
  const stop = () => void setRagConsent(workspace, "declined").then(notifyRagConsentChanged);

  let dot = "bg-text-500";
  let text = p.semanticNotIndexed.replace("{name}", name);
  let action: ReactNode = (
    <button type="button" onClick={() => askRagConsent(workspace)} className={lineButton}>
      {p.semanticIndexNow}
    </button>
  );
  if (consent === "granted") {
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

function SentTag({ children }: { children: ReactNode }) {
  return (
    <span className="shrink-0 rounded-[6px] border border-bg-300 px-2 py-0.5 text-[11px] text-text-400">{children}</span>
  );
}

export function PrivacySection({ title, workspace }: { title: ReactNode; workspace?: string | null }) {
  const p = useTranslations().settings.privacyPage;
  const { settings, perSource, update } = useSettings();
  // The user's own choices: the privacy switches are read from that layer only (privacySettings).
  const privacy: PrivacySettings = {
    ...DEFAULT_SETTINGS.privacy,
    ...((perSource.user as { privacy?: Partial<PrivacySettings> } | undefined)?.privacy ?? {}),
  };
  const setPrivacy = (key: keyof PrivacySettings, value: boolean) =>
    void update({ privacy: { [key]: value } } as Parameters<typeof update>[0], "user").catch(() => {});
  const promptSuggestions = (settings as { promptSuggestions?: boolean }).promptSuggestions ?? true;
  const [dataDir, setDataDir] = useState("");
  const [exporting, setExporting] = useState(false);
  const [exported, setExported] = useState(false);

  useEffect(() => {
    void userNyxsDir().then(setDataDir).catch(() => {});
  }, []);

  const openPath = async () => {
    if (!dataDir) return;
    await invoke("agent_open_path", { path: dataDir }).catch(() => {});
  };

  const exportData = async () => {
    setExporting(true);
    try {
      const cfg = await loadGlobalConfig();
      let settings = "";
      try {
        settings = await invoke<string>("nyxs_read_text", { path: await userSettingsFile() });
      } catch {
        /* no settings file yet */
      }
      const payload = {
        exportedAt: new Date().toISOString(),
        app: "Nyxs",
        globalConfig: cfg,
        settings: settings.trim() ? JSON.parse(settings) : null,
      };
      const target = await save({
        defaultPath: "nyxs-data-export.json",
        filters: [{ name: "JSON", extensions: ["json"] }],
      });
      if (!target) return;
      await invoke("agent_write_file", {
        path: target,
        content: JSON.stringify(payload, null, 2) + "\n",
      });
      setExported(true);
      setTimeout(() => setExported(false), 2500);
    } catch {
      /* ignore — keep the button usable for a retry */
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-10">
      <SectionTitle>{title}</SectionTitle>

      <section className="space-y-3">
        <p className="text-sm text-text-300 leading-relaxed">{p.intro}</p>
        <div className="grid grid-cols-1 gap-3">
          <PrivacyInfoCard icon={<HardDrive className="w-[18px] h-[18px]" />} title={p.localFirstTitle} desc={p.localFirstDesc} />
          <PrivacyInfoCard icon={<Server className="w-[18px] h-[18px]" />} title={p.byokTitle} desc={p.byokDesc} />
          <PrivacyInfoCard icon={<Lock className="w-[18px] h-[18px]" />} title={p.noTrainingTitle} desc={p.noTrainingDesc} />
        </div>
      </section>

      <section>
        <h3 className="text-sm font-semibold text-text-100">{p.serviceHeading}</h3>
        <p className="text-[12px] text-text-400 mt-0.5 mb-2">{p.serviceIntro}</p>
        <ul className="divide-y divide-bg-300 border-t border-bg-300">
          <ServiceRow title={p.chatTitlesTitle} desc={p.chatTitlesDesc}>
            <SettingsToggle label={p.chatTitlesTitle} checked={privacy.chatTitles} onChange={(v) => setPrivacy("chatTitles", v)} />
          </ServiceRow>
          <ServiceRow title={p.suggestionsTitle} desc={p.suggestionsDesc}>
            <SettingsToggle
              label={p.suggestionsTitle}
              checked={promptSuggestions}
              onChange={(v) => void update({ promptSuggestions: v } as Parameters<typeof update>[0], "user").catch(() => {})}
            />
          </ServiceRow>
          <ServiceRow title={p.imagesTitle} desc={p.imagesDesc}>
            <SettingsToggle label={p.imagesTitle} checked={privacy.imageDescriptions} onChange={(v) => setPrivacy("imageDescriptions", v)} />
          </ServiceRow>
          <ServiceRow
            title={p.semanticTitle}
            desc={p.semanticDesc}
            extra={privacy.semanticSearch && workspace ? <SemanticProjectLine workspace={workspace} /> : undefined}
          >
            <SettingsToggle
              label={p.semanticTitle}
              checked={privacy.semanticSearch}
              onChange={(v) => {
                setPrivacy("semanticSearch", v);
                // Turning it on asks about the open project right away, over Settings.
                if (v && workspace) {
                  void getRagConsent(workspace).then((c) => {
                    if (c !== "granted") askRagConsent(workspace);
                  });
                }
              }}
            />
          </ServiceRow>
          <ServiceRow title={p.deviceTitle} desc={p.deviceDesc}>
            <SettingsToggle label={p.deviceTitle} checked={privacy.deviceDetails} onChange={(v) => setPrivacy("deviceDetails", v)} />
          </ServiceRow>
          <ServiceRow title={p.dictationTitle} desc={p.dictationDesc}>
            <SentTag>{p.whenUsed}</SentTag>
          </ServiceRow>
          <ServiceRow title={p.cloudTitle} desc={p.cloudDesc}>
            <SentTag>{p.whenUsed}</SentTag>
          </ServiceRow>
          <ServiceRow title={p.usageTitle} desc={p.usageDesc}>
            <SentTag>{p.always}</SentTag>
          </ServiceRow>
        </ul>
      </section>

      <section>
        <h3 className="text-sm font-semibold text-text-100 mb-2">{p.yourData}</h3>
        <div className="rounded-lg border border-bg-300 bg-bg-100 divide-y divide-bg-300">
          <div className="flex items-center justify-between gap-4 p-4">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-text-100">{p.exportTitle}</p>
              <p className="text-[12px] text-text-400 mt-0.5">{p.exportDesc}</p>
            </div>
            <button
              onClick={exportData}
              disabled={exporting}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-bg-300 text-text-100 hover:bg-bg-200 disabled:opacity-60 transition-colors shrink-0"
            >
              {exporting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : exported ? (
                <Check className="w-3.5 h-3.5 text-green-400" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              {exporting ? p.exporting : exported ? p.exportDone : p.exportButton}
            </button>
          </div>
          <div className="flex items-center justify-between gap-4 p-4">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-text-100">{p.dataFolderTitle}</p>
              <p className="text-[12px] text-text-400 mt-0.5 font-mono truncate">{dataDir || "~/.nyxs"}</p>
            </div>
            <button
              onClick={openPath}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-bg-300 text-text-100 hover:bg-bg-200 transition-colors shrink-0"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              {p.openPath}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
