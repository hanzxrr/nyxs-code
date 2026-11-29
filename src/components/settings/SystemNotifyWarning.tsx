import { useEffect, useState } from "react";
import { BellOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTranslations } from "@/lib/i18n";
import { invoke } from "@/lib/ipc";
import { systemNotifySetting, type NotifySetting } from "@/lib/notify";

/** Over the notification switches: Windows isn't showing Nyxs' notifications (turned off for the
 *  app, for every app, or by policy), so the switches below can't take effect. Read again each
 *  time the window comes back, as the user may have just changed it. */
export function SystemNotifyWarning() {
  const t = useTranslations().systemNotify;
  const [setting, setSetting] = useState<NotifySetting>("unknown");
  useEffect(() => {
    let alive = true;
    const read = () => void systemNotifySetting().then((s) => { if (alive) setSetting(s); });
    read();
    window.addEventListener("focus", read);
    return () => {
      alive = false;
      window.removeEventListener("focus", read);
    };
  }, []);
  if (setting === "enabled" || setting === "unknown") return null;
  const text = setting === "disabledForApp" ? t.offForApp : setting === "disabledForUser" ? t.offForAll : t.offByPolicy;
  return (
    <div role="status" className="mb-3 flex items-center gap-2.5 rounded-[8px] bg-amber-500/10 px-3 py-2 text-[13px] text-amber-800 dark:text-amber-300">
      <BellOff className="h-4 w-4 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">{text}</span>
      {setting !== "disabledByPolicy" && (
        <Button onClick={() => void invoke("nyxs_open_notify_settings").catch(() => {})} className="h-7 px-2.5 text-[12.5px]">
          {t.openSettings}
        </Button>
      )}
    </div>
  );
}
