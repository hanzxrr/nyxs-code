import { useState, useEffect, useRef } from "react";
import { invoke } from "@/lib/ipc";
import { useTranslations } from "@/lib/i18n";
import { type Settings } from "@/lib/settings";
import { type PermissionRule } from "@/lib/permissions";
import { getAllOutputStyles, DEFAULT_OUTPUT_STYLE } from "@/lib/outputStyles";
import { consumePendingHighlight, onSettingHighlight, requestSettingHighlight } from "@/lib/settingsHighlight";
import { userSettingsFile } from "@/lib/paths";
import { useSettings } from "@/lib/useSettings";
import { INACTIVE_DAY_OPTIONS, inactiveDaysOf } from "@/lib/inactiveArchive";
import type { FeatureSettings } from "@/lib/featureSettings";
import { setTranscriptView, useTranscriptView, type TranscriptView } from "@/lib/transcriptView";
import { SectionTitle, SegmentedControl, SelectRow, SettingGroup, SettingRow, SettingsToggle } from "./settingsControls";
import { useSettingAnchor } from "./useSettingAnchor";
import { fieldInputClass } from "./fieldClasses";
import { SettingSelect } from "./SettingSelect";
import { ComputerUseSetting } from "./ComputerUseSetting";
import { TitleGenerationRow } from "./TitleGenerationRow";
import { PermissionRulesSection } from "./PermissionRulesSection";
import { CloudSettingsSection } from "./CloudSettingsSection";
import { useSavedField } from "./useSaveOnLeave";
import type { SectionId } from "./settingsNav";

const settingsButtonClass =
  "shrink-0 h-8 px-3 rounded-[6px] border border-bg-300 bg-bg-100 text-[13px] text-text-100 hover:bg-bg-200 transition-colors";

/** Opens the user's settings.json in the system's editor, creating it first when there's none
 *  (an empty object), so "Edit" always has a file to open. */
async function editUserSettingsFile(): Promise<void> {
  const raw = await invoke<string>("nyxs_read_settings", { source: "user", workspace: null });
  if (!raw.trim()) await invoke("nyxs_write_settings", { source: "user", workspace: null, json: "{}\n" });
  await invoke("agent_open_path", { path: await userSettingsFile() });
}

/** Settings › Nyxs Code, grouped as Claude's desktop app groups its Code settings. Options that
 *  aren't shown (language servers, the number of parallel agents, isolating sub-agents…) are
 *  still read from settings.json, which the "Edit" row opens. */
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
  const cs = useTranslations().codeSettings;
  const ka = useTranslations().keepAwakeWork;
  const rc = useTranslations().sessionRecap;
  const wu = useTranslations().wrapUp;
  const g = t.generalPage;
  const mi = useTranslations().chatInput;
  const tv = useTranslations().transcriptView;
  const rs = useTranslations().ragSettings;
  const { settings, update } = useSettings();
  type Patch = Parameters<typeof update>[0];
  const set = (patch: Record<string, unknown>) => update(patch as Patch, "user");
  const fs = settings as FeatureSettings;
  const raw = settings as {
    allowPermissionBypass?: boolean; allowPreview?: boolean; allowComputerUse?: boolean;
    classifySessionStates?: boolean; promptSuggestions?: boolean; enterNewline?: boolean;
    worktree?: { location?: string; branchPrefix?: string };
    pullRequests?: { autoCreate?: boolean; autoFix?: boolean; autoArchive?: boolean };
    rag?: { enabled?: boolean }; workflow?: { enabled?: boolean };
  };
  // Only the change goes in, under its own key: settings.json is deep-merged, and the merged
  // view also holds the project's values, which mustn't be copied into the user's file.
  type Section = "chat" | "files" | "sessions" | "permissions" | "pullRequests" | "worktree" | "rag" | "workflow";
  const setIn = (section: Section, patch: Record<string, unknown>) => set({ [section]: patch });
  const wt = raw.worktree ?? {};
  const pr = raw.pullRequests ?? {};
  // The fields show the defaults as text; passing through them must not save those.
  const locationField = useSavedField(wt.location || "~/.nyxs/worktree", (location) => setIn("worktree", { location }));
  const prefixField = useSavedField(wt.branchPrefix || "Nyxs", (branchPrefix) => setIn("worktree", { branchPrefix }));
  const view = useTranscriptView();
  const defaultMode = fs.permissions?.defaultMode ?? "unset";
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

  const toggle = (title: string, desc: string, checked: boolean, onChange: (v: boolean) => void) => (
    <SettingRow title={title} desc={desc}>
      <SettingsToggle checked={checked} onChange={onChange} label={title} />
    </SettingRow>
  );

  return (
    <div className="space-y-8">
      <SectionTitle>{t.code}</SectionTitle>

      <SettingGroup title={cs.yourConfigTitle}>
        <SelectRow title={t.outputStyle} desc={t.outputStyleDesc}>
          <SettingSelect
            ariaLabel={t.outputStyle}
            value={settings.outputStyle ?? DEFAULT_OUTPUT_STYLE}
            options={getAllOutputStyles().map((s) => ({
              id: s.id,
              label: t.outputStyles[s.id as keyof typeof t.outputStyles]?.name ?? s.name,
            }))}
            onChange={(id) => set({ outputStyle: id })}
          />
        </SelectRow>
        <div className="flex items-center justify-between gap-6 py-3.5">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <p className="text-sm font-medium text-text-100">settings.json</p>
              <span className="rounded-[6px] bg-bg-200 px-1.5 py-0.5 text-[11px] text-text-400">{cs.localOnly}</span>
            </div>
            <p className="text-[12px] text-text-400 mt-0.5">{cs.settingsJsonDesc}</p>
          </div>
          <button type="button" onClick={() => void editUserSettingsFile().catch(() => undefined)} className={settingsButtonClass}>
            {cs.settingsJsonEdit}
          </button>
        </div>
      </SettingGroup>

      <SettingGroup title={t.code}>
        <SettingRow title={cs.branchPrefixTitle} desc={cs.branchPrefixDesc}>
          <input type="text" aria-label={cs.branchPrefixTitle} className={`${fieldInputClass} w-52`} placeholder="Nyxs" {...prefixField} />
        </SettingRow>
        {toggle(cs.classifyStatesTitle, cs.classifyStatesDesc, raw.classifySessionStates ?? false, (v) => set({ classifySessionStates: v }))}
        <SettingRow title={cs.chatViewTitle} desc={cs.chatViewDesc}>
          <SegmentedControl<TranscriptView>
            value={view}
            onChange={(v) => setTranscriptView(v)}
            options={[
              { id: "normal", label: tv.normal },
              { id: "thinking", label: tv.thinking },
              { id: "verbose", label: tv.verbose },
            ]}
          />
        </SettingRow>
        <SettingRow title={cs.codeLookTitle} desc={cs.codeLookDesc}>
          <button
            type="button"
            onClick={() => {
              requestSettingHighlight("codeAppearance");
              onOpenSection?.("apariencia");
            }}
            className={settingsButtonClass}
          >
            {cs.openAppearance}
          </button>
        </SettingRow>
        {toggle(t.capabilitiesPage.workflowTitle, t.capabilitiesPage.workflowDesc, raw.workflow?.enabled ?? false, (v) => setIn("workflow", { enabled: v }))}
        {toggle(g.promptSuggestionsTitle, g.promptSuggestionsDesc, raw.promptSuggestions ?? true, (v) => set({ promptSuggestions: v }))}
        {toggle(rc.settingTitle, rc.settingDesc, fs.chat?.sessionRecap ?? true, (v) => setIn("chat", { sessionRecap: v }))}
        {toggle(wu.settingTitle, wu.settingDesc, fs.chat?.turnWrapUp ?? true, (v) => setIn("chat", { turnWrapUp: v }))}
        <TitleGenerationRow />
        {toggle(g.enterNewlineTitle, g.enterNewlineDesc, raw.enterNewline ?? false, (v) => set({ enterNewline: v }))}
        {toggle(cs.clickablePathsTitle, cs.clickablePathsDesc, fs.chat?.clickablePaths ?? true, (v) => setIn("chat", { clickablePaths: v }))}
        {toggle(cs.splitViewTitle, cs.splitViewDesc, fs.chat?.splitView ?? true, (v) => setIn("chat", { splitView: v }))}
        {toggle(cs.planWarningTitle, cs.planWarningDesc, fs.chat?.planLimitWarning ?? true, (v) => setIn("chat", { planLimitWarning: v }))}
        {toggle(cs.autoSaveTitle, cs.autoSaveDesc, fs.files?.autoSave ?? true, (v) => setIn("files", { autoSave: v }))}
      </SettingGroup>

      <SettingGroup title={cs.pullRequestsTitle}>
        {toggle(cs.prCreateTitle, cs.prCreateDesc, pr.autoCreate ?? false, (v) => setIn("pullRequests", { autoCreate: v }))}
        {toggle(cs.prFixTitle, cs.prFixDesc, pr.autoFix ?? false, (v) => setIn("pullRequests", { autoFix: v }))}
        {toggle(cs.prArchiveTitle, cs.prArchiveDesc, pr.autoArchive ?? false, (v) => setIn("pullRequests", { autoArchive: v }))}
      </SettingGroup>

      <SettingGroup title={cs.toolsTitle}>
        {toggle(cs.previewTitle, cs.previewDesc, raw.allowPreview ?? true, (v) => set({ allowPreview: v }))}
        {toggle(rs.title, rs.desc, raw.rag?.enabled ?? true, (v) => setIn("rag", { enabled: v }))}
        <ComputerUseSetting checked={raw.allowComputerUse ?? false} onChange={(v) => set({ allowComputerUse: v })} />
      </SettingGroup>

      <SettingGroup title={cs.localDevTitle}>
        <div
          ref={bypassRef}
          className={`rounded-[8px] transition-all duration-500 ${bypassFlash ? "animate-pulse ring-2 ring-accent bg-accent/10 px-2 -mx-2" : ""}`}
        >
          <SettingRow title={cs.permissionBypassTitle} desc={cs.permissionBypassDesc}>
            <SettingsToggle
              checked={raw.allowPermissionBypass ?? false}
              onChange={(v) => {
                if (v) { window.clearTimeout(bypassTimer.current); setBypassFlash(false); }
                set({ allowPermissionBypass: v });
              }}
              label={cs.permissionBypassTitle}
            />
          </SettingRow>
        </div>
        <SettingRow title={cs.defaultModeTitle} desc={cs.defaultModeDesc}>
          <SettingSelect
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
        </SettingRow>
        {toggle(cs.modePerFolderTitle, cs.modePerFolderDesc, fs.permissions?.rememberModePerFolder ?? true, (v) => setIn("permissions", { rememberModePerFolder: v }))}
        {toggle(cs.readOnlyAutoTitle, cs.readOnlyAutoDesc, fs.permissions?.autoApproveReadOnly ?? true, (v) => setIn("permissions", { autoApproveReadOnly: v }))}
        {toggle(cs.archiveWarnTitle, cs.archiveWarnDesc, fs.sessions?.warnUncommittedArchive ?? true, (v) => setIn("sessions", { warnUncommittedArchive: v }))}
        <SettingRow title={cs.archiveInactiveTitle} desc={cs.archiveInactiveDesc}>
          <SettingSelect
            value={String(inactiveDaysOf(fs))}
            ariaLabel={cs.archiveInactiveTitle}
            onChange={(v) => setIn("sessions", { archiveInactiveDays: Number(v) })}
            options={INACTIVE_DAY_OPTIONS.map((d) => ({
              id: String(d),
              label: d === 0 ? cs.archiveNever : d === 1 ? cs.dayOne : cs.daysMany.replace("{count}", String(d)),
            }))}
          />
        </SettingRow>
        <SettingRow title={cs.worktreeLocationTitle} desc={cs.worktreeLocationDesc}>
          <input type="text" aria-label={cs.worktreeLocationTitle} className={`${fieldInputClass} w-52`} placeholder="~/.nyxs/worktree" {...locationField} />
        </SettingRow>
      </SettingGroup>

      <PermissionRulesSection rules={rules} onDeleteRule={onDeleteRule} onClearRules={onClearRules} />

      <SettingGroup title={cs.sleepTitle}>
        {toggle(ka.title, ka.desc, fs.sessions?.keepAwakeWhileWorking ?? true, (v) => setIn("sessions", { keepAwakeWhileWorking: v }))}
      </SettingGroup>

      <div ref={cloud}>
        {providerSettings && <CloudSettingsSection settings={providerSettings} />}
      </div>
    </div>
  );
}
