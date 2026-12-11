import { type ToolAccessMode } from "@/lib/configSchema";
import { useTranslations } from "@/lib/i18n";
import { useSettings } from "@/lib/useSettings";
import { MusicSettingsSection } from "./MusicSettingsSection";
import { VoiceSettingsSection } from "./VoiceSettingsSection";
import { SettingSelect } from "./SettingSelect";
import { SectionTitle, SelectRow, SettingGroup } from "./settingsControls";
import { useSettingAnchor } from "./useSettingAnchor";

/** Settings › Capabilities: what Nyxs can do besides chatting (voice, music) and how it gets
 *  connectors ready in a new chat. */
export function CapabilitiesSection() {
  const t = useTranslations().settings;
  const cs = useTranslations().codeSettings;
  const { settings, update } = useSettings();
  const voice = useSettingAnchor("voice");
  const music = useSettingAnchor("music");

  return (
    <div className="space-y-10">
      <SectionTitle>{t.capabilities}</SectionTitle>
      <div ref={voice} className="space-y-3">
        <h3 className="text-base font-semibold text-text-100">{t.voice}</h3>
        <VoiceSettingsSection />
      </div>
      <div ref={music} className="space-y-3">
        <h3 className="text-base font-semibold text-text-100">{t.music}</h3>
        <MusicSettingsSection />
      </div>
      <SettingGroup title={cs.advancedTitle}>
        <SelectRow title={cs.connectorsInChatsTitle} desc={t.toolAccessDesc}>
          <SettingSelect<ToolAccessMode>
            ariaLabel={cs.connectorsInChatsTitle}
            value={settings.toolAccessMode === "preloaded" ? "preloaded" : "onDemand"}
            options={[
              { id: "onDemand", label: t.toolAccessOnDemand, description: t.toolAccessOnDemandDesc },
              { id: "preloaded", label: t.toolAccessPreloaded, description: t.toolAccessPreloadedDesc },
            ]}
            onChange={(toolAccessMode) => void update({ toolAccessMode }, "user")}
          />
        </SelectRow>
      </SettingGroup>
    </div>
  );
}
