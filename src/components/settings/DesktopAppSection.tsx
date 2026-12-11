import { useTranslations } from "@/lib/i18n";
import { resetOnboarding } from "@/lib/onboarding";
import { useSettings } from "@/lib/useSettings";
import type { FeatureSettings } from "@/lib/featureSettings";
import { DEFAULT_SEARCH_ENGINE, SEARCH_ENGINES, isValidSearchTemplate, type SearchEngineId } from "@/lib/searchEngines";
import { AboutPage } from "./AboutPage";
import { SettingSelect } from "./SettingSelect";
import { SectionTitle, SegmentedControl, SettingGroup, SettingRow, SettingsToggle } from "./settingsControls";
import { fieldInputClass } from "./fieldClasses";
import { useSavedField } from "./useSaveOnLeave";
import { SessionWorktreesRow } from "./worktrees/SessionWorktreesRow";

/** Settings › Desktop app: this computer's copy of Nyxs (version and updates, the welcome pages,
 *  the built-in browser, and the space its history and worktrees take). */
export function DesktopAppSection({ onWhatsNew }: { onWhatsNew?: () => void }) {
  const t = useTranslations().settings;
  const cs = useTranslations().codeSettings;
  const o = useTranslations().onboarding;
  const { settings, update } = useSettings();
  const fs = settings as FeatureSettings;
  // Only the change goes in: settings.json is deep-merged with the project's layers.
  const setBrowser = (patch: Record<string, unknown>) => update({ browser: patch } as Parameters<typeof update>[0], "user");
  const searchUrlField = useSavedField(fs.browser?.customSearchUrl ?? "", (customSearchUrl) => setBrowser({ customSearchUrl }));
  const cleanupDays = ((settings as Record<string, unknown>).cleanupPeriodDays as number | undefined) ?? 30;
  const engine = (SEARCH_ENGINES.some((e) => e.id === fs.browser?.searchEngine) || fs.browser?.searchEngine === "custom"
    ? fs.browser?.searchEngine
    : DEFAULT_SEARCH_ENGINE) as SearchEngineId;

  return (
    <div className="space-y-8">
      <SectionTitle>{t.desktopApp}</SectionTitle>
      <AboutPage onWhatsNew={onWhatsNew} />

      <SettingGroup title={cs.generalTitle}>
        <SettingRow title={o.replayTitle} desc={o.replayDesc}>
          <button
            type="button"
            onClick={() => void resetOnboarding().then(() => window.location.reload())}
            className="shrink-0 h-8 px-3 rounded-[6px] border border-bg-300 bg-bg-100 text-[13px] text-text-100 hover:bg-bg-200 transition-colors"
          >
            {o.replayAction}
          </button>
        </SettingRow>
      </SettingGroup>

      <SettingGroup title={cs.browserTitle}>
        <SettingRow title={cs.browserThemeTitle} desc={cs.browserThemeDesc}>
          <SettingsToggle
            checked={fs.browser?.followTheme ?? true}
            onChange={(v) => setBrowser({ followTheme: v })}
            label={cs.browserThemeTitle}
          />
        </SettingRow>
        <SettingRow title={cs.searchEngineTitle} desc={cs.searchEngineDesc}>
          <SettingSelect<SearchEngineId>
            value={engine}
            ariaLabel={cs.searchEngineTitle}
            onChange={(v) => setBrowser({ searchEngine: v })}
            options={[...SEARCH_ENGINES.map((e) => ({ id: e.id, label: e.name })), { id: "custom" as const, label: cs.searchEngineCustom }]}
          />
        </SettingRow>
        {fs.browser?.searchEngine === "custom" && (
          <SettingRow title={cs.customSearchTitle} desc={cs.customSearchDesc}>
            <input
              type="text"
              spellCheck={false}
              aria-label={cs.customSearchTitle}
              aria-invalid={!!fs.browser?.customSearchUrl && !isValidSearchTemplate(fs.browser.customSearchUrl)}
              className={`${fieldInputClass} w-64 aria-[invalid=true]:border-red-500/70`}
              placeholder="https://example.com/search?q=%s"
              {...searchUrlField}
            />
          </SettingRow>
        )}
      </SettingGroup>

      <SettingGroup title={cs.storageTitle}>
        <SettingRow title={t.capabilitiesPage.cleanupTitle} desc={t.capabilitiesPage.cleanupDesc}>
          <SegmentedControl
            value={String(cleanupDays)}
            options={[
              { id: "7", label: t.capabilitiesPage.cleanupWeekly },
              { id: "15", label: t.capabilitiesPage.cleanupBiweekly },
              { id: "30", label: t.capabilitiesPage.cleanupMonthly },
            ]}
            onChange={(v) => void update({ cleanupPeriodDays: parseInt(v, 10) } as Parameters<typeof update>[0], "user")}
          />
        </SettingRow>
        <SessionWorktreesRow />
      </SettingGroup>
    </div>
  );
}
