import { useState, useEffect, useRef, type ReactNode } from "react";
import { open as openFolderDialog } from "@tauri-apps/plugin-dialog";
import { invoke } from "@/lib/ipc";
import { getLanguage, useTranslations } from "@/lib/i18n";
import { type Settings } from "@/lib/settings";
import { type PermissionRule } from "@/lib/permissions";
import { getAllOutputStyles, DEFAULT_OUTPUT_STYLE } from "@/lib/outputStyles";
import { consumePendingHighlight, onSettingHighlight, requestSettingHighlight } from "@/lib/settingsHighlight";
import { userSettingsFile } from "@/lib/paths";
import { useSettings } from "@/lib/useSettings";
import { INACTIVE_DAY_OPTIONS, inactiveDaysOf } from "@/lib/inactiveArchive";
import type { FeatureSettings } from "@/lib/featureSettings";
import type { MemorySettings } from "@/lib/memorySettings";
import { openPersonalMemory } from "@/lib/personalMemory";
import { setBrowserPrefs, useBrowserPrefs, type CookieMode } from "@/lib/browserPrefs";
import { setTranscriptView, useTranscriptView, type TranscriptView } from "@/lib/transcriptView";
import { openExternalUrl } from "@/lib/openExternal";
import { siteUrl } from "@/lib/siteLinks";
import { PaneBadge, PaneGroup, PaneRow, PaneSegmented, SettingsToggle, paneButtonClass, paneFieldClass } from "./settingsControls";
import { useSettingAnchor } from "./useSettingAnchor";
import { SettingSelect } from "./SettingSelect";
import { ComputerUseSetting } from "./ComputerUseSetting";
import { TitleGenerationRow } from "./TitleGenerationRow";
import { PermissionRulesSection } from "./PermissionRulesSection";
import { CloudSettingsSection } from "./CloudSettingsSection";
import { ProjectDefaultsGroup } from "./ProjectDefaultsGroup";
import { useSavedField } from "./useSaveOnLeave";
import type { SectionId } from "./settingsNav";

/** Opens the user's settings.json in the system's editor, creating it first when there's none
 *  (an empty object), so "Edit" always has a file to open. */
async function editUserSettingsFile(): Promise<void> {
  const raw = await invoke<string>("nyxs_read_settings", { source: "user", workspace: null });
  if (!raw.trim()) await invoke("nyxs_write_settings", { source: "user", workspace: null, json: "{}\n" });
  await invoke("agent_open_path", { path: await userSettingsFile() });
}

/** A text with one `<link>…</link>` part, that part drawn as a link. */
function withLink(text: string, onClick: () => void): ReactNode {
  const m = /^(.*)<link>(.*)<\/link>(.*)$/s.exec(text);
  if (!m) return text;
  return (
    <>
      {m[1]}
      <button type="button" onClick={onClick} className="text-accent underline-offset-2 hover:underline">{m[2]}</button>
      {m[3]}
    </>
  );
}

const CHOOSE_FOLDER = "\u0000choose";

/** Settings › Nyxs Code: your configuration, the sessions, pull requests, the tools the agent
 *  may use, local development, sleep, cloud environments and projects, each in its group.
 *  Options that aren't shown (language servers, the number of parallel agents, isolating
 *  sub-agents…) are still read from settings.json, which the "Edit" row opens. */
export function CodeSettingsSection({
  providerSettings,
  rules = [],
  onDeleteRule,
  onClearRules,
  onOpenSection,
}: {
  providerSettings?: Settings;
  rules?: PermissionRule[];
  onDeleteRule?: (index: number) => void;
  onClearRules?: () => void;
  onOpenSection?: (id: SectionId) => void;
}) {
  const t = useTranslations().settings;
  const p = t.codePane;
  const cs = useTranslations().codeSettings;
  const rc = useTranslations().sessionRecap;
  const g = t.generalPage;
  const mi = useTranslations().chatInput;
  const rs = useTranslations().ragSettings;
  const tv = useTranslations().transcriptView;
  const { settings, update } = useSettings();
  type Patch = Parameters<typeof update>[0];
  const set = (patch: Record<string, unknown>) => update(patch as Patch, "user");
  const fs = settings as FeatureSettings;
  const raw = settings as {
    allowPermissionBypass?: boolean; allowPreview?: boolean; allowComputerUse?: boolean;
    classifySessionStates?: boolean; promptSuggestions?: boolean; enterNewline?: boolean;
    worktree?: { location?: string; branchPrefix?: string };
    pullRequests?: { autoCreate?: boolean; autoFix?: boolean; autoArchive?: boolean; draft?: boolean };
    rag?: { enabled?: boolean }; workflow?: { enabled?: boolean };
    memory?: MemorySettings;
  };
  // Only the change goes in, under its own key: settings.json is deep-merged, and the merged
  // view also holds the project's values, which mustn't be copied into the user's file.
  type Section = "chat" | "files" | "sessions" | "permissions" | "pullRequests" | "worktree" | "rag" | "workflow" | "memory";
  const setIn = (section: Section, patch: Record<string, unknown>) => set({ [section]: patch });
  const wt = raw.worktree ?? {};
  const pr = raw.pullRequests ?? {};
  // The field shows the default as text; passing through it must not save that.
  const prefixField = useSavedField(wt.branchPrefix || "Nyxs", (branchPrefix) => setIn("worktree", { branchPrefix }));
  const view = useTranscriptView();
  const browser = useBrowserPrefs();
  const previewOn = raw.allowPreview ?? true;
  const keepAwake = fs.sessions?.keepAwakeWhileWorking ?? true;
  const defaultMode = fs.permissions?.defaultMode ?? "unset";
  const unrelated = (fs.sessions as { unrelatedTask?: string } | undefined)?.unrelatedTask ?? "ask";
  const cloud = useSettingAnchor("cloud");

  const bypassRef = useRef<HTMLDivElement>(null);
  const bypassTimer = useRef<number | undefined>(undefined);
  const [bypassFlash, setBypassFlash] = useState(false);
  useEffect(() => {
    const flash = () => {
      setBypassFlash(true);
      bypassRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      window.clearTimeout(bypassTimer.current);
      bypassTimer.current = window.setTimeout(() => setBypassFlash(false), 6000);
    };
    if (consumePendingHighlight("permissionBypass")) flash();
    const off = onSettingHighlight("permissionBypass", flash);
    return () => { off(); window.clearTimeout(bypassTimer.current); };
  }, []);

  const toggle = (label: ReactNode, name: string, desc: ReactNode, checked: boolean, onChange: (v: boolean) => void, sub = false, disabled = false) => (
    <PaneRow label={label} desc={desc} sub={sub}>
      <SettingsToggle checked={checked} onChange={onChange} label={name} disabled={disabled} />
    </PaneRow>
  );
  const local = (name: string) => <>{name}<PaneBadge>{p.localOnly}</PaneBadge></>;

  // The worktree folder: Nyxs' data folder (the default) or one the user picked.
  const location = wt.location?.trim() ?? "";
  const chooseWorktreeFolder = async () => {
    const picked = await openFolderDialog({ directory: true, title: p.worktreeLocation, defaultPath: location || undefined }).catch(() => null);
    if (typeof picked === "string" && picked) setIn("worktree", { location: picked });
  };

  return (
    <div>
      {/* The pane names its page in the menu, not over the content. */}
      <h2 className="sr-only">{t.code}</h2>

      <PaneGroup title={p.yourSetup}>
        <PaneRow label={local(p.personalInstructions)} desc={p.personalInstructionsDesc}>
          <button type="button" aria-label={`${p.edit} ${p.personalInstructions}`} className={paneButtonClass} onClick={() => void openPersonalMemory().catch(() => undefined)}>
            {p.edit}
          </button>
        </PaneRow>
        {toggle(local(p.autoMemory), p.autoMemory, p.autoMemoryDesc, raw.memory?.autoMemory ?? true, (v) => setIn("memory", { autoMemory: v }))}
        <PaneRow label={t.outputStyle} desc={p.outputStyleDesc}>
          <SettingSelect
            pane
            ariaLabel={t.outputStyle}
            value={settings.outputStyle ?? DEFAULT_OUTPUT_STYLE}
            options={getAllOutputStyles().map((s) => ({
              id: s.id,
              label: t.outputStyles[s.id as keyof typeof t.outputStyles]?.name ?? s.name,
            }))}
            onChange={(id) => set({ outputStyle: id })}
          />
        </PaneRow>
        <PaneRow label={local("settings.json")} desc={cs.settingsJsonDesc}>
          <button type="button" aria-label={`${p.edit} settings.json`} className={paneButtonClass} onClick={() => void editUserSettingsFile().catch(() => undefined)}>
            {p.edit}
          </button>
        </PaneRow>
      </PaneGroup>

      <PaneGroup title={t.code}>
        <PaneRow label={p.branchPrefix} desc={p.branchPrefixDesc}>
          <input type="text" aria-label={p.branchPrefix} className={`${paneFieldClass} w-[220px]`} placeholder="Nyxs" spellCheck={false} {...prefixField} />
        </PaneRow>
        {toggle(p.tagSessions, p.tagSessions, p.tagSessionsDesc, raw.classifySessionStates ?? true, (v) => set({ classifySessionStates: v }))}
        <PaneRow label={p.transcriptView} desc={p.transcriptViewDesc}>
          <PaneSegmented<TranscriptView>
            ariaLabel={p.transcriptView}
            value={view}
            onChange={(v) => setTranscriptView(v)}
            options={[
              { id: "normal", label: p.normal },
              { id: "focus", label: tv.focus },
              { id: "thinking", label: p.thinking },
              { id: "verbose", label: p.verbose },
            ]}
          />
        </PaneRow>
        <PaneRow label={p.codeTheme} desc={p.codeThemeDesc}>
          <button
            type="button"
            className={paneButtonClass}
            onClick={() => {
              requestSettingHighlight("codeAppearance");
              onOpenSection?.("apariencia");
            }}
          >
            {p.openAppearance}
          </button>
        </PaneRow>
        {toggle(local(p.dynamicWorkflows), p.dynamicWorkflows, p.dynamicWorkflowsDesc, raw.workflow?.enabled ?? false, (v) => setIn("workflow", { enabled: v }))}
        {toggle(local(p.promptSuggestions), p.promptSuggestions, p.promptSuggestionsDesc, raw.promptSuggestions ?? true, (v) => set({ promptSuggestions: v }))}
        {toggle(local(p.summary), p.summary, p.summaryDesc, fs.chat?.turnWrapUp ?? true, (v) => setIn("chat", { turnWrapUp: v }))}
        <PaneRow label={local(p.unrelated)} desc={p.unrelatedDesc}>
          <SettingSelect
            pane
            ariaLabel={p.unrelated}
            value={unrelated === "here" || unrelated === "newSession" ? unrelated : "ask"}
            options={[
              { id: "ask", label: p.unrelatedAsk },
              { id: "here", label: p.unrelatedHere },
              { id: "newSession", label: p.unrelatedNew },
            ]}
            onChange={(v) => setIn("sessions", { unrelatedTask: v })}
          />
        </PaneRow>
        {toggle(rc.settingTitle, rc.settingTitle, rc.settingDesc, fs.chat?.sessionRecap ?? true, (v) => setIn("chat", { sessionRecap: v }))}
        <TitleGenerationRow />
        {toggle(g.enterNewlineTitle, g.enterNewlineTitle, g.enterNewlineDesc, raw.enterNewline ?? false, (v) => set({ enterNewline: v }))}
        {toggle(cs.clickablePathsTitle, cs.clickablePathsTitle, cs.clickablePathsDesc, fs.chat?.clickablePaths ?? true, (v) => setIn("chat", { clickablePaths: v }))}
        {toggle(cs.splitViewTitle, cs.splitViewTitle, cs.splitViewDesc, fs.chat?.splitView ?? true, (v) => setIn("chat", { splitView: v }))}
        {toggle(cs.planWarningTitle, cs.planWarningTitle, cs.planWarningDesc, fs.chat?.planLimitWarning ?? true, (v) => setIn("chat", { planLimitWarning: v }))}
        {toggle(cs.autoSaveTitle, cs.autoSaveTitle, cs.autoSaveDesc, fs.files?.autoSave ?? true, (v) => setIn("files", { autoSave: v }))}
      </PaneGroup>

      <PaneGroup title={p.pullRequests}>
        <div>
          {toggle(p.prOpen, p.prOpen, p.prOpenDesc, pr.autoCreate ?? false, (v) => setIn("pullRequests", { autoCreate: v }))}
          {toggle(p.prDraft, p.prDraft, p.prDraftDesc, pr.draft ?? true, (v) => setIn("pullRequests", { draft: v }), true, !(pr.autoCreate ?? false))}
        </div>
        {toggle(p.prFix, p.prFix, p.prFixDesc, pr.autoFix ?? false, (v) => setIn("pullRequests", { autoFix: v }))}
        {toggle(p.prArchive, p.prArchive, p.prArchiveDesc, pr.autoArchive ?? false, (v) => setIn("pullRequests", { autoArchive: v }))}
      </PaneGroup>

      <PaneGroup title={local(p.tools)}>
        <div>
          {toggle(p.browserTools, p.browserTools, p.browserToolsDesc, previewOn, (v) => set({ allowPreview: v }))}
          {previewOn && toggle(p.autoOpen, p.autoOpen, p.autoOpenDesc, browser.autoOpenFiles, (autoOpenFiles) => setBrowserPrefs({ autoOpenFiles }), true)}
          {previewOn && (
            <PaneRow sub label={p.keepCookies} desc={p.keepCookiesDesc}>
              <SettingSelect<CookieMode>
                pane
                ariaLabel={p.keepCookies}
                value={browser.cookies}
                options={[
                  { id: "shared", label: p.cookiesShared },
                  { id: "project", label: p.cookiesProject },
                  { id: "private", label: p.cookiesUntilQuit },
                ]}
                onChange={(cookies) => setBrowserPrefs({ cookies })}
              />
            </PaneRow>
          )}
        </div>
        {toggle(rs.title, rs.title, rs.desc, raw.rag?.enabled ?? true, (v) => setIn("rag", { enabled: v }))}
        <ComputerUseSetting checked={raw.allowComputerUse ?? false} onChange={(v) => set({ allowComputerUse: v })} />
      </PaneGroup>

      <PaneGroup title={local(p.localDev)}>
        <div
          ref={bypassRef}
          className={`rounded-[8px] transition-all duration-500 ${bypassFlash ? "animate-pulse ring-2 ring-accent bg-accent/10 px-2 -mx-2" : ""}`}
        >
          <PaneRow label={p.bypass} desc={withLink(p.bypassDesc, () => openExternalUrl(siteUrl("permissionModes", getLanguage())))}>
            <SettingsToggle
              checked={raw.allowPermissionBypass ?? false}
              onChange={(v) => {
                if (v) { window.clearTimeout(bypassTimer.current); setBypassFlash(false); }
                set({ allowPermissionBypass: v });
              }}
              label={p.bypass}
            />
          </PaneRow>
        </div>
        <PaneRow label={p.archiveInactive} desc={p.archiveInactiveDesc}>
          <SettingSelect
            pane
            value={String(inactiveDaysOf(fs))}
            ariaLabel={p.archiveInactive}
            onChange={(v) => setIn("sessions", { archiveInactiveDays: Number(v) })}
            options={INACTIVE_DAY_OPTIONS.map((d) => ({
              id: String(d),
              label: d === 0 ? p.never : d === 1 ? cs.dayOne : cs.daysMany.replace("{count}", String(d)),
            }))}
          />
        </PaneRow>
        <PaneRow label={p.worktreeLocation} desc={p.worktreeLocationDesc}>
          <SettingSelect<string>
            pane
            ariaLabel={p.worktreeLocation}
            value={location}
            options={[
              { id: "", label: p.worktreeNyxsFolder, description: "~/.nyxs/worktree" },
              ...(location ? [{ id: location, label: location.split(/[\\/]/).filter(Boolean).pop() ?? location, description: location }] : []),
              { id: CHOOSE_FOLDER, label: p.chooseFolder },
            ]}
            onChange={(v) => {
              if (v === CHOOSE_FOLDER) void chooseWorktreeFolder();
              else setIn("worktree", { location: v });
            }}
          />
        </PaneRow>
        <PaneRow label={cs.defaultModeTitle} desc={cs.defaultModeDesc}>
          <SettingSelect
            pane
            value={defaultMode}
            ariaLabel={cs.defaultModeTitle}
            onChange={(v) => setIn("permissions", { defaultMode: v === "unset" ? undefined : v })}
            options={[
              { id: "unset", label: cs.defaultModeUnset },
              { id: "ask", label: mi.modeAsk },
              { id: "auto", label: mi.modeAuto },
              { id: "acceptEdits", label: mi.modeAcceptEdits },
              { id: "plan", label: mi.modePlan },
            ]}
          />
        </PaneRow>
        {toggle(cs.modePerFolderTitle, cs.modePerFolderTitle, cs.modePerFolderDesc, fs.permissions?.rememberModePerFolder ?? true, (v) => setIn("permissions", { rememberModePerFolder: v }))}
        {toggle(cs.readOnlyAutoTitle, cs.readOnlyAutoTitle, cs.readOnlyAutoDesc, fs.permissions?.autoApproveReadOnly ?? true, (v) => setIn("permissions", { autoApproveReadOnly: v }))}
        {toggle(cs.archiveWarnTitle, cs.archiveWarnTitle, cs.archiveWarnDesc, fs.sessions?.warnUncommittedArchive ?? true, (v) => setIn("sessions", { warnUncommittedArchive: v }))}
      </PaneGroup>

      <PermissionRulesSection rules={rules} onDeleteRule={onDeleteRule} onClearRules={onClearRules} />

      <PaneGroup title={p.sleep}>
        <div>
          {toggle(local(p.keepAwake), p.keepAwake, p.keepAwakeDesc, keepAwake, (v) => setIn("sessions", { keepAwakeWhileWorking: v }))}
          {keepAwake && toggle(p.keepAwakeBattery, p.keepAwakeBattery, undefined, fs.sessions?.keepAwakeOnBattery ?? true, (v) => setIn("sessions", { keepAwakeOnBattery: v }), true)}
        </div>
      </PaneGroup>

      <div ref={cloud}>
        {providerSettings && <CloudSettingsSection settings={providerSettings} />}
      </div>

      <div className="mt-8">
        <ProjectDefaultsGroup providerSettings={providerSettings} />
      </div>
    </div>
  );
}
