import { useEffect, useState } from "react";
import { Play } from "lucide-react";
import { loadGlobalConfig, updateGeneralPreferences, type GeneralPreferences } from "@/lib/globalConfig";
import { NOTIFICATION_DEFAULTS, resolveNotificationSound, type NotificationKind } from "@/lib/notificationPrefs";
import { NOTIFICATION_SOUND_IDS, playNotificationSound } from "@/lib/notificationSounds";
import { useAppearance, setAppearance } from "@/lib/appearance";
import { useTranslations, type Translations } from "@/lib/i18n";
import { SystemNotifyWarning } from "./SystemNotifyWarning";
import { SettingSelect } from "./SettingSelect";
import { SectionTitle, SettingGroup, SettingRow, SettingsToggle } from "./settingsControls";

type NotifKey = keyof NonNullable<GeneralPreferences["notifications"]>;
type GeneralKey = keyof Translations["settings"]["generalPage"];

const NOTIF_ITEMS: { key: NotifKey; title: GeneralKey; desc: GeneralKey }[] = [
  { key: "responseCompletions", title: "notifResponseCompletionsTitle", desc: "notifResponseCompletionsDesc" },
  { key: "codeUpdates", title: "notifCodeUpdatesTitle", desc: "notifCodeUpdatesDesc" },
  { key: "codePermissionRequests", title: "notifCodePermissionsTitle", desc: "notifCodePermissionsDesc" },
  { key: "otherSessions", title: "notifOtherSessionsTitle", desc: "notifOtherSessionsDesc" },
];

/** Settings › Notifications: which events alert you, with what sound, and whether the window
 *  asks for attention. */
export function NotificationsSection() {
  const t = useTranslations().settings;
  const g = t.generalPage;
  const cs = useTranslations().codeSettings;
  const appearance = useAppearance();
  const [prefs, setPrefs] = useState<GeneralPreferences>({});

  useEffect(() => {
    void loadGlobalConfig().then((cfg) => setPrefs(cfg.general ?? {}));
  }, []);

  const patch = (partial: Partial<GeneralPreferences>) => {
    setPrefs((prev) => ({
      ...prev,
      ...partial,
      notifications: partial.notifications ? { ...prev.notifications, ...partial.notifications } : prev.notifications,
    }));
    void updateGeneralPreferences(partial);
  };

  const sound = resolveNotificationSound(prefs.notificationSound);

  return (
    <div className="space-y-8">
      <SectionTitle>{t.notificationsNav}</SectionTitle>
      <SystemNotifyWarning />
      <SettingGroup title={g.notifications}>
        {NOTIF_ITEMS.map(({ key, title, desc }) => (
          <SettingRow key={key} title={g[title] as string} desc={g[desc] as string}>
            <SettingsToggle
              label={g[title] as string}
              checked={prefs.notifications?.[key] ?? NOTIFICATION_DEFAULTS[key as NotificationKind]}
              onChange={(v) => patch({ notifications: { [key]: v } })}
            />
          </SettingRow>
        ))}
        <SettingRow title={cs.attentionTitle} desc={cs.attentionDesc}>
          <SettingsToggle
            checked={appearance.requestAttention}
            onChange={(v) => setAppearance({ requestAttention: v })}
            label={cs.attentionTitle}
          />
        </SettingRow>
        <div className="flex items-start justify-between gap-4 py-3.5">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-text-100">{g.notifSoundTitle}</p>
            <p className="text-[12px] text-text-400 mt-0.5">{g.notifSoundDesc}</p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <SettingSelect<string>
              ariaLabel={g.notifSoundTitle}
              value={sound}
              options={NOTIFICATION_SOUND_IDS.map((id) => ({ id, label: g.notifSounds[id] }))}
              onChange={(picked) => {
                const id = resolveNotificationSound(picked);
                playNotificationSound(id);
                patch({ notificationSound: id });
              }}
            />
            <button
              type="button"
              onClick={() => playNotificationSound(sound)}
              disabled={sound === "none"}
              aria-label={g.notifSoundPreview}
              className="p-2.5 rounded-[8px] bg-bg-200 border border-bg-300 text-text-300 hover:text-text-100 disabled:opacity-40 disabled:pointer-events-none transition-colors"
            >
              <Play className="w-4 h-4" />
            </button>
          </div>
        </div>
      </SettingGroup>
    </div>
  );
}
