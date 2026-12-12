import { type Translations } from "@/lib/i18n";
import { PROVIDERS, PROVIDER_ORDER } from "@/lib/models";
import { desktopOs } from "@/lib/desktopOs";
import { NAV, SECTION_LABEL_KEY, fold, type SectionId } from "./settingsNav";

/** One row (or group heading) of a Settings page that the search box can find. */
export interface SettingsSearchEntry {
  section: SectionId;
  /** The row's title, read from the same translation the row shows, so both stay in step. */
  label: (t: Translations) => string;
  /** Other texts that find it without being shown (usually its description). */
  hints?: (t: Translations) => (string | undefined)[];
  /** Names that aren't translated ("MCP", "worktree", "settings.json"). */
  terms?: string[];
  /** The row lit up instead when this one isn't on screen (a theme's colours show only for the
   *  mode in use: the Theme row beside them is). */
  near?: (t: Translations) => string;
}

type T = Translations;
const row = (
  section: SectionId,
  label: (t: T) => string,
  hints?: (t: T) => (string | undefined)[],
  terms?: string[],
  near?: (t: T) => string,
): SettingsSearchEntry => ({ section, label, hints, terms, near });

/** Every visible row of every page, in the order the pages show them. */
export const SETTINGS_SEARCH_INDEX: SettingsSearchEntry[] = [
  // Account
  row("cuenta", (t) => t.settings.generalPage.profile),
  row("cuenta", (t) => t.settings.generalPage.avatar, undefined, ["avatar", "foto", "photo"]),
  row("cuenta", (t) => t.settings.generalPage.fullName),
  row("cuenta", (t) => t.settings.generalPage.displayName),
  row("cuenta", (t) => t.settings.generalPage.workRole),
  row("cuenta", (t) => t.settings.accountPage.orgId),
  row("cuenta", (t) => t.settings.accountPage.activeSessions, (t) => [t.settings.accountPage.signOutAllRow]),
  row("cuenta", (t) => t.settings.accountPage.deleteAccount, (t) => [t.settings.accountPage.deleteRow]),

  // Providers
  row("providers", (t) => t.settings.providersPane.codingAgents, undefined, ["claude code", "codex", "cli"]),
  row("providers", (t) => t.settings.connectedProviders),
  row("providers", (t) => t.settings.providersPane.addProvider, undefined, ["api key"]),
  // The Nyxs provider is left out: most accounts don't have it, and the search would point them to nothing.
  ...PROVIDER_ORDER.filter((id) => id !== "custom" && id !== "nyxs").map((id) => row("providers", () => PROVIDERS[id].name)),

  // Usage
  row("uso", (t) => t.usage.yourLimits),
  row("uso", (t) => t.usage.yourActivity, (t) => [t.usage.apiCost, t.usage.activeDays, t.usage.longestStreak]),
  row("uso", (t) => t.usage.byProviderShort),
  row("uso", (t) => t.usage.byModelShort),

  // Appearance
  row("apariencia", (t) => t.codeSettings.generalTitle),
  row("apariencia", (t) => t.settings.appearancePane.theme, (t) => [t.settings.appearance.light, t.settings.appearance.dark], ["dark mode", "light mode"]),
  row("apariencia", (t) => t.codeSettings.lightThemeTitle, (t) => [t.codeSettings.themeAccent, t.codeSettings.themeBackground], undefined, (t) => t.settings.appearancePane.theme),
  row("apariencia", (t) => t.codeSettings.darkThemeTitle, (t) => [t.codeSettings.themeAccent, t.codeSettings.themeBackground], undefined, (t) => t.settings.appearancePane.theme),
  row("apariencia", (t) => t.settings.appearancePane.interfaceFont, (t) => [t.settings.appearancePane.interfaceFontDesc]),
  row("apariencia", (t) => t.settings.appearancePane.responseFont),
  row("apariencia", (t) => t.settings.appearancePane.transcriptWidth, (t) => [t.settings.appearancePane.transcriptWidthDesc]),
  row("apariencia", (t) => t.codeSettings.transcriptSizeTitle, (t) => [t.codeSettings.transcriptSizeDesc]),
  row("apariencia", (t) => t.codeSettings.themeSoundTitle, (t) => [t.codeSettings.themeSoundDesc]),
  row(
    "apariencia",
    (t) => t.codeSettings.serverFillTitle,
    (t) => [t.codeSettings.serverFillDesc, t.codeSettings.serverFillSparks, t.codeSettings.serverFillLiquid, t.codeSettings.serverFillSwarm, t.codeSettings.serverFillSand],
    ["particles", "partículas", "animation", "animación", "dev server"],
  ),
  row("apariencia", (t) => t.codeSettings.accessibilityTitle),
  row("apariencia", (t) => t.settings.appearancePane.motion, (t) => [t.settings.appearancePane.motionDesc]),
  row("apariencia", (t) => t.settings.appearancePane.contrast, (t) => [t.settings.appearancePane.contrastDesc]),
  row("apariencia", (t) => t.settings.appearancePane.popups, (t) => [t.settings.appearancePane.popupsDesc]),
  row("apariencia", (t) => t.settings.appearancePane.dynamicTitle, (t) => [t.codeSettings.dynamicChatsDesc]),
  row("apariencia", (t) => t.settings.appearancePane.scrollOnSend, (t) => [t.settings.appearancePane.scrollOnSendDesc]),
  row("apariencia", (t) => t.codeSettings.codeGroupTitle),
  row("apariencia", (t) => t.settings.appearancePane.codeFont, (t) => [t.settings.appearancePane.codeFontDesc]),
  row("apariencia", (t) => t.settings.appearancePane.codeFontSize, (t) => [t.settings.appearancePane.codeFontSizeDesc]),

  // Your Nyxs
  row("tunyxs", (t) => t.settings.yourNyxsPane.instructions, (t) => [t.settings.generalPage.customInstructions, t.settings.generalPage.customInstructionsDesc]),
  row("tunyxs", (t) => t.settings.yourNyxsPane.memory),
  row("tunyxs", (t) => t.settings.yourNyxsPane.searchChats, (t) => [t.settings.yourNyxsPane.searchChatsDesc]),
  row("tunyxs", (t) => t.settings.yourNyxsPane.generateMemory, (t) => [t.settings.yourNyxsPane.generateMemoryDesc]),
  row("tunyxs", (t) => t.settings.yourNyxsPane.nyxsMemory, (t) => [t.settings.yourNyxsPane.nyxsMemoryDesc]),

  // Capabilities
  row("capacidades", (t) => t.settings.capabilitiesPane.artifacts, (t) => [t.settings.capabilitiesPane.artifactsDesc]),
  row("capacidades", (t) => t.settings.capabilitiesPane.inlineVisuals, (t) => [t.settings.capabilitiesPane.inlineVisualsDesc]),
  row("capacidades", (t) => t.settings.capabilitiesPane.voice),
  row("capacidades", (t) => t.settings.capabilitiesPane.voiceCalls),
  row("capacidades", (t) => t.settings.capabilitiesPane.spokenLanguage),
  row("capacidades", (t) => t.settings.capabilitiesPane.style),
  row("capacidades", (t) => t.settings.capabilitiesPane.speed),
  row("capacidades", (t) => t.settings.capabilitiesPane.voiceServices),
  row("capacidades", (t) => t.voiceSettings.nyxsVoice, (t) => [t.voiceSettings.nyxsVoiceDesc]),
  row("capacidades", (t) => t.settings.music, undefined, ["spotify"]),
  row("capacidades", () => "YouTube Music"),
  row("capacidades", (t) => t.music.otherApps, (t) => [t.music.otherAppsDesc], ["spotify"]),
  row("capacidades", (t) => t.music.thisComputer),
  row("capacidades", (t) => t.codeSettings.advancedTitle),
  row("capacidades", (t) => t.codeSettings.connectorsInChatsTitle, (t) => [t.settings.toolAccessDesc], ["mcp"]),

  // Notifications
  row("notificaciones", (t) => t.settings.notificationsPane.sessions),
  row("notificaciones", (t) => t.settings.notificationsPane.permission, (t) => [t.settings.notificationsPane.permissionDesc]),
  row("notificaciones", (t) => t.settings.notificationsPane.question, (t) => [t.settings.notificationsPane.questionDesc]),
  row("notificaciones", (t) => t.settings.notificationsPane.taskComplete, (t) => [t.settings.notificationsPane.taskCompleteDesc]),
  row("notificaciones", (t) => t.settings.notificationsPane.codeUpdates, (t) => [t.settings.notificationsPane.codeUpdatesDesc]),
  row("notificaciones", (t) => t.settings.generalPage.notifOtherSessionsTitle, (t) => [t.settings.generalPage.notifOtherSessionsDesc]),
  row("notificaciones", (t) => t.settings.notificationsPane.activity),
  row("notificaciones", (t) => t.settings.notificationsPane.scheduledTasks, (t) => [t.settings.notificationsPane.scheduledTasksDesc]),
  row("notificaciones", (t) => t.settings.notificationsPane.projects, (t) => [t.settings.notificationsPane.projectsDesc]),
  row("notificaciones", (t) => t.settings.notificationsPane.sound, (t) => [t.settings.notificationsPane.soundDesc]),
  row("notificaciones", (t) => t.settings.notificationsPane.drawAttention),

  // Privacy
  row("privacidad", (t) => t.settings.privacyPane.preferences),
  row("privacidad", (t) => t.settings.privacyPage.chatTitlesTitle, (t) => [t.settings.privacyPage.chatTitlesDesc]),
  row("privacidad", (t) => t.settings.privacyPage.suggestionsTitle, (t) => [t.settings.privacyPage.suggestionsDesc]),
  row("privacidad", (t) => t.settings.privacyPage.imagesTitle, (t) => [t.settings.privacyPage.imagesDesc]),
  row("privacidad", (t) => t.settings.privacyPage.semanticTitle, (t) => [t.settings.privacyPage.semanticDesc], ["rag"]),
  row("privacidad", (t) => t.settings.privacyPage.deviceTitle, (t) => [t.settings.privacyPage.deviceDesc]),
  row("privacidad", (t) => t.settings.privacyPage.errorReportsTitle, (t) => [t.settings.privacyPage.errorReportsDesc], ["crash", "telemetry", "telemetría"]),
  row("privacidad", (t) => t.settings.privacyPage.yourData),
  row("privacidad", (t) => t.settings.privacyPage.exportTitle, (t) => [t.settings.privacyPage.exportDesc]),
  row("privacidad", (t) => t.settings.privacyPage.dataFolderTitle, undefined, ["~/.nyxs"]),

  // Plugins
  row("extensiones", (t) => t.settings.pluginsPane.active, (t) => [t.settings.pluginsPane.filterPlaceholder]),
  row("extensiones", (t) => t.settings.pluginsPane.inactive),
  row("extensiones", (t) => t.settings.pluginsPane.browseMore),
  // Each marketplace's switch is named "Update automatically"; the search takes you to the group.
  row("extensiones", (t) => t.settings.pluginsPane.marketplaces, (t) => [t.settings.pluginsPane.marketplacesDesc, t.settings.pluginsPane.autoUpdate]),

  // Nyxs Code
  row("code", (t) => t.settings.codePane.yourSetup),
  row("code", (t) => t.settings.codePane.personalInstructions, (t) => [t.settings.codePane.personalInstructionsDesc], ["claude.md", "nyxs.md"]),
  row("code", (t) => t.settings.codePane.autoMemory, (t) => [t.settings.codePane.autoMemoryDesc]),
  row("code", (t) => t.settings.outputStyle, (t) => [t.settings.codePane.outputStyleDesc]),
  row("code", () => "settings.json", (t) => [t.codeSettings.settingsJsonDesc]),
  row("code", (t) => t.settings.codePane.branchPrefix, (t) => [t.settings.codePane.branchPrefixDesc], ["git", "branch"]),
  row("code", (t) => t.settings.codePane.tagSessions, (t) => [t.settings.codePane.tagSessionsDesc]),
  row("code", (t) => t.settings.codePane.transcriptView, (t) => [t.settings.codePane.transcriptViewDesc]),
  row("code", (t) => t.settings.codePane.codeTheme, (t) => [t.settings.codePane.codeThemeDesc]),
  row("code", (t) => t.settings.codePane.dynamicWorkflows, (t) => [t.settings.codePane.dynamicWorkflowsDesc]),
  row("code", (t) => t.settings.codePane.promptSuggestions, (t) => [t.settings.codePane.promptSuggestionsDesc]),
  row("code", (t) => t.settings.codePane.summary, (t) => [t.settings.codePane.summaryDesc]),
  row("code", (t) => t.settings.codePane.unrelated, (t) => [t.settings.codePane.unrelatedDesc]),
  row("code", (t) => t.sessionRecap.settingTitle, (t) => [t.sessionRecap.settingDesc]),
  row("code", (t) => t.settings.generalPage.titleGenTitle, (t) => [t.settings.generalPage.titleGenDesc]),
  row("code", (t) => t.settings.generalPage.enterNewlineTitle, (t) => [t.settings.generalPage.enterNewlineDesc]),
  row("code", (t) => t.codeSettings.clickablePathsTitle, (t) => [t.codeSettings.clickablePathsDesc]),
  row("code", (t) => t.codeSettings.splitViewTitle, (t) => [t.codeSettings.splitViewDesc]),
  row("code", (t) => t.codeSettings.planWarningTitle, (t) => [t.codeSettings.planWarningDesc]),
  row("code", (t) => t.codeSettings.autoSaveTitle, (t) => [t.codeSettings.autoSaveDesc]),
  row("code", (t) => t.settings.codePane.pullRequests, undefined, ["pr", "github"]),
  row("code", (t) => t.settings.codePane.prOpen, (t) => [t.settings.codePane.prOpenDesc]),
  row("code", (t) => t.settings.codePane.prDraft, (t) => [t.settings.codePane.prDraftDesc]),
  row("code", (t) => t.settings.codePane.prFix, (t) => [t.settings.codePane.prFixDesc]),
  row("code", (t) => t.settings.codePane.prArchive, (t) => [t.settings.codePane.prArchiveDesc]),
  row("code", (t) => t.settings.codePane.tools),
  row("code", (t) => t.settings.codePane.browserTools, (t) => [t.settings.codePane.browserToolsDesc]),
  row("code", (t) => t.settings.codePane.autoOpen, (t) => [t.settings.codePane.autoOpenDesc]),
  row("code", (t) => t.settings.codePane.keepCookies, (t) => [t.settings.codePane.keepCookiesDesc]),
  row("code", (t) => t.ragSettings.title, (t) => [t.ragSettings.desc], ["rag"]),
  row("code", (t) => t.codeSettings.computerUseTitle, (t) => [t.codeSettings.computerUseDesc]),
  row("code", (t) => t.settings.codePane.localDev),
  row("code", (t) => t.settings.codePane.bypass, (t) => [t.settings.codePane.bypassDesc]),
  row("code", (t) => t.settings.codePane.archiveInactive, (t) => [t.settings.codePane.archiveInactiveDesc]),
  row("code", (t) => t.settings.codePane.worktreeLocation, (t) => [t.settings.codePane.worktreeLocationDesc], ["worktree"]),
  row("code", (t) => t.codeSettings.defaultModeTitle, (t) => [t.codeSettings.defaultModeDesc]),
  row("code", (t) => t.codeSettings.modePerFolderTitle, (t) => [t.codeSettings.modePerFolderDesc]),
  row("code", (t) => t.codeSettings.readOnlyAutoTitle, (t) => [t.codeSettings.readOnlyAutoDesc]),
  row("code", (t) => t.codeSettings.archiveWarnTitle, (t) => [t.codeSettings.archiveWarnDesc]),
  row("code", (t) => t.settings.permissionRules, (t) => [t.settings.permissionRulesDesc]),
  row("code", (t) => t.settings.codePane.sleep),
  row("code", (t) => t.settings.codePane.keepAwake, (t) => [t.settings.codePane.keepAwakeDesc]),
  row("code", (t) => t.settings.codePane.keepAwakeBattery),
  row("code", (t) => t.codeSettings.cloudTitle),
  row("code", (t) => t.github.account, undefined, ["github"]),
  row("code", (t) => t.cloud.providersHeading),
  row("code", (t) => t.cloud.accountsHeading),
  row("code", (t) => t.settings.projectDefaultsPane.title),
  row("code", (t) => t.settings.projectDefaultsPane.coordinatorModel),
  row("code", (t) => t.settings.projectDefaultsPane.threadModel),

  // Desktop app
  row("escritorio", (t) => t.settings.desktopAppPane.version, undefined, ["update"]),
  row("escritorio", (t) => t.settings.desktopAppPane.runOnStartup, (t) => [t.settings.desktopAppPane.runOnStartupDesc]),
  row("escritorio", (t) => t.settings.desktopAppPane.quickEntry, (t) => [t.settings.desktopAppPane.quickEntryDesc]),
  row("escritorio", (t) => t.settings.desktopAppPane.dictation, (t) => [t.settings.desktopAppPane.dictationDesc]),
  row("escritorio", (t) => t.settings.desktopAppPane.keyboardShortcuts, (t) => [t.settings.desktopAppPane.keyboardShortcutsDesc]),
  // macOS names it the menu bar, as the row does there.
  row("escritorio", (t) => (desktopOs() === "macos" ? t.settings.desktopAppPane.menuBar : t.settings.desktopAppPane.tray), (t) => [desktopOs() === "macos" ? t.settings.desktopAppPane.menuBarDesc : t.settings.desktopAppPane.trayDesc]),
  row("escritorio", (t) => t.settings.desktopAppPane.keepAwake, (t) => [t.settings.desktopAppPane.keepAwakeDesc]),
  row("escritorio", (t) => t.settings.desktopAppPane.storage, (t) => [t.settings.desktopAppPane.storageDesc]),
  row("escritorio", (t) => t.settings.desktopAppPane.storageFolder),
  row("escritorio", (t) => t.settings.desktopAppPane.trustedFolders, (t) => [t.settings.desktopAppPane.trustedFoldersDesc]),
  row("escritorio", (t) => t.onboarding.replayTitle, (t) => [t.onboarding.replayDesc]),
  row("escritorio", (t) => t.settings.desktopAppPane.browserUse),
  row("escritorio", (t) => t.settings.desktopAppPane.openLinks, (t) => [t.settings.desktopAppPane.openLinksDesc]),
  row("escritorio", (t) => t.codeSettings.browserThemeTitle, (t) => [t.codeSettings.browserThemeDesc]),
  row("escritorio", (t) => t.codeSettings.searchEngineTitle, (t) => [t.codeSettings.searchEngineDesc], ["google", "bing", "duckduckgo"]),
  row("escritorio", (t) => t.settings.desktopAppPane.extensions, (t) => [t.settings.desktopAppPane.extensionsDesc]),
];

/** A text split into the part that matched the query and the parts around it. */
export interface Highlighted {
  text: string;
  /** Where the match starts and ends in `text`; absent when it was found another way. */
  match?: [number, number];
}

export interface SettingsSearchRow {
  label: Highlighted;
  /** The row to light up when this one isn't on screen. */
  near?: string;
}

export interface SettingsSearchGroup {
  section: SectionId;
  page: Highlighted;
  /** True when the query is in the page's own name. */
  pageMatches: boolean;
  rows: SettingsSearchRow[];
}

/** Where `query` (already folded) is in `text`, ignoring case and accents, in `text`'s own
 *  positions. Each character is folded alone, so a removed accent doesn't shift the rest. */
export function findFolded(text: string, query: string): [number, number] | undefined {
  if (!query) return undefined;
  let folded = "";
  const starts: number[] = [];
  for (let i = 0; i < text.length; ) {
    const ch = String.fromCodePoint(text.codePointAt(i)!);
    const f = fold(ch);
    for (let k = 0; k < f.length; k++) starts.push(i);
    folded += f;
    i += ch.length;
  }
  starts.push(text.length);
  const at = folded.indexOf(query);
  if (at < 0) return undefined;
  const end = at + query.length;
  // The end is the start of the next original character after the last matched one.
  const lastStart = starts[end - 1];
  const lastLen = String.fromCodePoint(text.codePointAt(lastStart)!).length;
  return [starts[at], lastStart + lastLen];
}

/** Whether `query` starts a word in `text` (descriptions only count from a word's start, so
 *  "or" doesn't find every row that says "for"). */
function startsWord(text: string, query: string): boolean {
  const f = fold(text);
  for (let at = f.indexOf(query); at >= 0; at = f.indexOf(query, at + 1)) {
    if (at === 0 || !/[\p{L}\p{N}]/u.test(f[at - 1])) return true;
  }
  return false;
}

/** The pages and rows that match `query`, grouped by page: pages whose name matches first, then
 *  pages with a row whose title matches, then the rest, each set in menu order. Within a page,
 *  rows whose title matches come before rows found by their description. */
export function searchSettings(query: string, t: Translations, index: SettingsSearchEntry[] = SETTINGS_SEARCH_INDEX): SettingsSearchGroup[] {
  const q = fold(query.trim());
  if (!q) return [];
  const order = NAV.flatMap((g) => g.items.map((it) => it.id));
  const groups: (SettingsSearchGroup & { rank: number; pos: number })[] = [];
  for (const section of order) {
    const pageName = t.settings[SECTION_LABEL_KEY[section]] as string;
    const pageMatch = findFolded(pageName, q);
    const byTitle: SettingsSearchRow[] = [];
    const byHint: SettingsSearchRow[] = [];
    const seen = new Set<string>([fold(pageName)]);
    for (const entry of index) {
      if (entry.section !== section) continue;
      const label = entry.label(t);
      if (!label || seen.has(fold(label))) continue;
      const m = findFolded(label, q);
      if (m) {
        seen.add(fold(label));
        byTitle.push({ label: { text: label, match: m }, near: entry.near?.(t) });
        continue;
      }
      const hinted =
        (q.length >= 3 && (entry.hints?.(t) ?? []).some((h) => !!h && startsWord(h, q))) ||
        (entry.terms ?? []).some((term) => fold(term).includes(q));
      if (hinted) {
        seen.add(fold(label));
        byHint.push({ label: { text: label }, near: entry.near?.(t) });
      }
    }
    const rows = [...byTitle, ...byHint];
    if (!pageMatch && rows.length === 0) continue;
    groups.push({
      section,
      page: { text: pageName, match: pageMatch },
      pageMatches: !!pageMatch,
      rows,
      rank: pageMatch ? 0 : byTitle.length ? 1 : 2,
      pos: groups.length,
    });
  }
  return groups
    .sort((a, b) => a.rank - b.rank || a.pos - b.pos)
    .map(({ rank: _rank, pos: _pos, ...g }) => g);
}

/** One choice of the results list. A page with a single matching row (and a name that doesn't
 *  match) is one choice showing the page and the row under it; otherwise the page is a choice of
 *  its own followed by one per row. */
export type SettingsSearchOption =
  | { kind: "page"; section: SectionId; page: Highlighted }
  | { kind: "row"; section: SectionId; page: Highlighted; label: Highlighted; single: boolean; near?: string };

export function searchOptions(groups: SettingsSearchGroup[]): SettingsSearchOption[] {
  return groups.flatMap((g): SettingsSearchOption[] => {
    if (g.rows.length === 1 && !g.pageMatches) {
      return [{ kind: "row", section: g.section, page: g.page, label: g.rows[0].label, single: true, near: g.rows[0].near }];
    }
    return [
      { kind: "page", section: g.section, page: g.page },
      ...g.rows.map((r): SettingsSearchOption => ({ kind: "row", section: g.section, page: g.page, label: r.label, single: false, near: r.near })),
    ];
  });
}
