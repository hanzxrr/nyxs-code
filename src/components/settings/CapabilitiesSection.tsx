import { useEffect, useMemo, useRef } from "react";
import { type ToolAccessMode } from "@/lib/configSchema";
import { getLanguage, useTranslations } from "@/lib/i18n";
import { useSettings } from "@/lib/useSettings";
import { VOICE_CATALOG, resolveVoice, type CapabilitySettings, type VoiceOption, type VoiceSettings, type VoiceSpeed } from "@/lib/capabilitySettings";
import { playVoicePreview, stopVoicePreview, usePlayingVoice } from "@/lib/voicePreview";
import { AudioLines } from "@/components/artifacts/design/claudeIcons";
import { MusicSettingsSection } from "./MusicSettingsSection";
import { VoiceSettingsSection } from "./VoiceSettingsSection";
import { VoiceCallAccessRow } from "./VoiceCallAccessRow";
import { SettingSelect } from "./SettingSelect";
import { PaneGroup, PaneRow, SettingsToggle } from "./settingsControls";
import { useSettingAnchor } from "./useSettingAnchor";

/** The sound wave at the right of a voice in the menu: pointing at it plays the voice's sample
 *  (after a short pause, so passing over doesn't), leaving it stops it. */
function VoicePreviewButton({ voice }: { voice: VoiceOption }) {
  const playing = usePlayingVoice() === voice.id;
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <span
      className="grid size-6 place-items-center"
      onMouseEnter={() => {
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => playVoicePreview(voice.id, voice.preview), 150);
      }}
      onMouseLeave={() => {
        window.clearTimeout(timer.current);
        if (playing) stopVoicePreview();
      }}
    >
      <AudioLines className={`size-4 text-text-300 transition-opacity ${playing ? "opacity-100 animate-pulse" : "opacity-0 group-hover:opacity-100"}`} />
    </span>
  );
}

/** Settings › Capabilities: what the agent may do in the chat (artifacts, visuals), the voice
 *  call's voice, Nyxs' voice services and music, and how it gets connectors ready. */
export function CapabilitiesSection() {
  const t = useTranslations().settings;
  const cp = t.capabilitiesPane;
  const cs = useTranslations().codeSettings;
  const { settings, update } = useSettings();
  type Patch = Parameters<typeof update>[0];
  const caps = ((settings as { capabilities?: CapabilitySettings }).capabilities ?? {}) as CapabilitySettings;
  const voice = ((settings as { voice?: VoiceSettings }).voice ?? {}) as VoiceSettings;
  // Only the change goes in: settings.json is deep-merged with the project's layers.
  const setCaps = (patch: CapabilitySettings) => update({ capabilities: patch } as Patch, "user");
  const setVoice = (patch: VoiceSettings) => update({ voice: patch } as Patch, "user");
  const voiceAnchor = useSettingAnchor("voice");
  const spoken = resolveVoice(voice, getLanguage());
  // A voice just chosen plays its sample after a moment.
  const chosenTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => {
    window.clearTimeout(chosenTimer.current);
    stopVoicePreview();
  }, []);
  const music = useSettingAnchor("music");

  // Each language named in the app's own language ("español", "inglés (Reino Unido)").
  const languages = useMemo(() => {
    let names: Intl.DisplayNames | null = null;
    try {
      names = new Intl.DisplayNames([getLanguage()], { type: "language" });
    } catch {
      names = null;
    }
    const label = (code: string) => {
      const n = names?.of(code) ?? code;
      return n.charAt(0).toLocaleUpperCase() + n.slice(1);
    };
    return VOICE_CATALOG.map(({ code }) => ({ id: code, label: label(code) }));
  }, []);

  return (
    <div>
      {/* The pane names its page in the menu, not over the content. */}
      <h2 className="sr-only">{t.capabilities}</h2>
      <PaneGroup title={t.capabilities}>
        <PaneRow label={cp.artifacts} desc={cp.artifactsDesc}>
          <SettingsToggle checked={caps.artifacts ?? true} onChange={(v) => setCaps({ artifacts: v })} label={cp.artifacts} />
        </PaneRow>
        <PaneRow label={cp.inlineVisuals} desc={cp.inlineVisualsDesc}>
          <SettingsToggle checked={caps.inlineVisuals ?? true} onChange={(v) => setCaps({ inlineVisuals: v })} label={cp.inlineVisuals} />
        </PaneRow>
      </PaneGroup>

      <div ref={voiceAnchor} className="mb-8">
        <PaneGroup title={cp.voice}>
          <VoiceCallAccessRow />
          <PaneRow label={cp.spokenLanguage}>
            <SettingSelect<string>
              pane
              ariaLabel={cp.spokenLanguage}
              value={spoken.language}
              options={languages}
              onChange={(language) => {
                stopVoicePreview();
                setVoice({ language });
              }}
            />
          </PaneRow>
          <PaneRow label={cp.style}>
            <SettingSelect<string>
              pane
              ariaLabel={cp.style}
              value={spoken.voice.id}
              options={spoken.voices.map((x) => ({ id: x.id, label: x.name }))}
              trailing={(o) => {
                const v = spoken.voices.find((x) => x.id === o.id);
                return v ? <VoicePreviewButton voice={v} /> : null;
              }}
              // Closing stops a sample that is playing; a voice just chosen still plays its own.
              onOpenChange={(open) => {
                if (!open) stopVoicePreview();
              }}
              onChange={(style) => {
                setVoice({ style });
                const v = spoken.voices.find((x) => x.id === style);
                window.clearTimeout(chosenTimer.current);
                if (v && v.id !== spoken.voice.id) chosenTimer.current = window.setTimeout(() => playVoicePreview(v.id, v.preview), 800);
              }}
            />
          </PaneRow>
          <PaneRow label={cp.speed}>
            <SettingSelect<VoiceSpeed>
              pane
              ariaLabel={cp.speed}
              value={voice.speed === "slow" || voice.speed === "fast" ? voice.speed : "normal"}
              options={[
                { id: "slow", label: cp.speedSlow },
                { id: "normal", label: cp.speedNormal },
                { id: "fast", label: cp.speedFast },
              ]}
              onChange={(speed) => setVoice({ speed })}
            />
          </PaneRow>
        </PaneGroup>
      </div>

      <VoiceSettingsSection title={cp.voiceServices} />

      <div ref={music} className="mb-8">
        <MusicSettingsSection title={t.music} />
      </div>

      <PaneGroup title={cs.advancedTitle}>
        <PaneRow label={cs.connectorsInChatsTitle} desc={t.toolAccessDesc}>
          <SettingSelect<ToolAccessMode>
            pane
            ariaLabel={cs.connectorsInChatsTitle}
            value={settings.toolAccessMode === "preloaded" ? "preloaded" : "onDemand"}
            options={[
              { id: "onDemand", label: t.toolAccessOnDemand, description: t.toolAccessOnDemandDesc },
              { id: "preloaded", label: t.toolAccessPreloaded, description: t.toolAccessPreloadedDesc },
            ]}
            onChange={(toolAccessMode) => void update({ toolAccessMode }, "user")}
          />
        </PaneRow>
      </PaneGroup>
    </div>
  );
}
