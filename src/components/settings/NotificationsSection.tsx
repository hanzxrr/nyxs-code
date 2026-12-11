import { useEffect, useState } from "react";
import { Play } from "@/components/artifacts/design/claudeIcons";
import { loadGlobalConfig, updateGeneralPreferences, type GeneralPreferences } from "@/lib/globalConfig";
import {
  notificationEnabledIn,
  notificationLevelIn,
  resolveNotificationSound,
  type LevelKind,
  type NotificationKind,
  type NotificationLevel,
} from "@/lib/notificationPrefs";
import { NOTIFICATION_SOUND_IDS, playNotificationSound } from "@/lib/notificationSounds";
import { useAppearance, setAppearance } from "@/lib/appearance";
import { useTranslations } from "@/lib/i18n";
import { SystemNotifyWarning } from "./SystemNotifyWarning";
import { SettingSelect } from "./SettingSelect";
import { PaneGroup, PaneRow, SettingsToggle, paneIconButtonClass } from "./settingsControls";

/** The taskbar flash is named after what the system flashes: the Dock icon, the taskbar button,
 *  or the app's icon. */
function platformAttentionDesc(p: { drawAttentionDescWin: string; drawAttentionDescMac: string; drawAttentionDescLinux: string }): string {
  const ua = typeof navigator === "undefined" ? "" : navigator.userAgent;
  if (/Windows/i.test(ua)) return p.drawAttentionDescWin;
  if (/Mac/i.test(ua)) return p.drawAttentionDescMac;
  return p.drawAttentionDescLinux;
}

/** Settings › Notifications: how permission requests, questions and finished tasks reach you,
 *  which other events notify, the sound, and whether the taskbar button flashes. */
export function NotificationsSection() {
  const t = useTranslations().settings;
  const g = t.generalPage;
  const p = t.notificationsPane;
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
      notificationLevels: partial.notificationLevels
        ? { ...prev.notificationLevels, ...partial.notificationLevels }
        : prev.notificationLevels,
    }));
    void updateGeneralPreferences(partial);
  };

  const enabled = (kind: NotificationKind) => notificationEnabledIn(prefs, kind);
  const setEnabled = (kind: NotificationKind, v: boolean) => patch({ notifications: { [kind]: v } });
  const sound = resolveNotificationSound(prefs.notificationSound);

  const levelOptions: { id: NotificationLevel; label: string }[] = [
    { id: "off", label: p.levelOff },
    { id: "badge", label: p.levelBadge },
    { id: "banner", label: p.levelBanner },
  ];
  const levelRow = (kind: LevelKind, label: string, desc: string) => (
    <PaneRow label={label} desc={desc}>
      <SettingSelect<NotificationLevel>
        pane
        ariaLabel={p.levelAria.replace("{type}", label)}
        value={notificationLevelIn(prefs, kind)}
        options={levelOptions}
        onChange={(v) => patch({ notificationLevels: { [kind]: v } })}
      />
    </PaneRow>
  );
  const switchRow = (kind: NotificationKind, label: string, desc: string) => (
    <PaneRow label={label} desc={desc}>
      <SettingsToggle checked={enabled(kind)} onChange={(v) => setEnabled(kind, v)} label={label} />
    </PaneRow>
  );

  // The flash is for what needs you: with both of those off there's nothing to flash for.
  const attentionUnavailable = notificationLevelIn(prefs, "permission") === "off" && notificationLevelIn(prefs, "question") === "off";

  return (
    <div>
      {/* The pane names its page in the menu, not over the content. */}
      <h2 className="sr-only">{t.notificationsNav}</h2>
      <SystemNotifyWarning />
      <PaneGroup title={p.sessions}>
        {levelRow("permission", p.permission, p.permissionDesc)}
        {levelRow("question", p.question, p.questionDesc)}
        <PaneRow label={p.taskComplete} desc={p.taskCompleteDesc}>
          <SettingSelect<"off" | "banner">
            pane
            ariaLabel={p.levelAria.replace("{type}", p.taskComplete)}
            value={enabled("responseCompletions") ? "banner" : "off"}
            options={[
              { id: "off", label: p.levelOff },
              { id: "banner", label: p.levelBanner },
            ]}
            onChange={(v) => setEnabled("responseCompletions", v === "banner")}
          />
        </PaneRow>
        {switchRow("codeUpdates", p.codeUpdates, p.codeUpdatesDesc)}
        {switchRow("otherSessions", g.notifOtherSessionsTitle, g.notifOtherSessionsDesc)}
      </PaneGroup>
      <PaneGroup title={p.activity}>
        {switchRow("scheduledTasks", p.scheduledTasks, p.scheduledTasksDesc)}
        {switchRow("projects", p.projects, p.projectsDesc)}
      </PaneGroup>
      <PaneGroup title={p.thisComputer}>
        <PaneRow label={p.sound} desc={p.soundDesc}>
          <button
            type="button"
            onClick={() => playNotificationSound(sound)}
            disabled={sound === "none"}
            aria-label={g.notifSoundPreview}
            className={`${paneIconButtonClass} disabled:opacity-40 disabled:pointer-events-none`}
          >
            <Play className="size-4" />
          </button>
          <SettingSelect<string>
            pane
            ariaLabel={p.sound}
            value={sound}
            options={NOTIFICATION_SOUND_IDS.map((id) => ({ id, label: g.notifSounds[id] }))}
            onChange={(picked) => {
              const id = resolveNotificationSound(picked);
              playNotificationSound(id);
              patch({ notificationSound: id });
            }}
          />
        </PaneRow>
        <PaneRow label={p.drawAttention} desc={platformAttentionDesc(p)}>
          {attentionUnavailable ? (
            <span data-tooltip={p.drawAttentionOff} className="opacity-50">
              <span inert className="block">
                <SettingsToggle checked={appearance.requestAttention} onChange={() => {}} label={p.drawAttention} />
              </span>
            </span>
          ) : (
            <SettingsToggle
              checked={appearance.requestAttention}
              onChange={(v) => setAppearance({ requestAttention: v })}
              label={p.drawAttention}
            />
          )}
        </PaneRow>
      </PaneGroup>
    </div>
  );
}
