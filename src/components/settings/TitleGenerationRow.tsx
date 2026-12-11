import { useTranslations } from "@/lib/i18n";
import { useSettings } from "@/lib/useSettings";
import { resolveTitleGenerator, TITLE_GENERATORS, type TitleGenerator } from "@/lib/titles";
import { SettingSelect } from "./SettingSelect";
import { PaneRow } from "./settingsControls";

/** Settings › Nyxs Code › "Title generation": who names new sessions. */
export function TitleGenerationRow() {
  const g = useTranslations().settings.generalPage;
  const { settings, update } = useSettings();
  const value = resolveTitleGenerator((settings as { titleGeneration?: unknown }).titleGeneration);
  return (
    <PaneRow label={g.titleGenTitle} desc={g.titleGenDesc}>
      <SettingSelect<TitleGenerator>
        pane
        ariaLabel={g.titleGenTitle}
        value={value}
        options={TITLE_GENERATORS.map((id) => ({ id, label: g.titleGenOptions[id] }))}
        onChange={(id) => update({ titleGeneration: id } as Parameters<typeof update>[0], "user")}
      />
    </PaneRow>
  );
}
