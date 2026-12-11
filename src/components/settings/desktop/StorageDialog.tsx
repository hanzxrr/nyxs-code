import { useEffect, useState } from "react";
import { FolderOpen } from "lucide-react";
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { invoke } from "@/lib/ipc";
import { getLanguage, useTranslations } from "@/lib/i18n";
import { useSettings } from "@/lib/useSettings";
import { formatBytes } from "@/lib/worktreeCleanup";
import { storageSlices, type StorageUsage } from "@/lib/desktopStorage";
import { SettingSelect } from "../SettingSelect";
import { PaneRow, paneButtonClass } from "../settingsControls";
import { SessionWorktreesRow } from "../worktrees/SessionWorktreesRow";

/** The bar's colors, one per folder shown; the rest share the last one. */
const COLORS = ["bg-[#4a8fe4]", "bg-[#e5803a]", "bg-[#2fa98c]", "bg-[#a77de0]", "bg-text-100/25"];
/** Settings › Desktop app › Storage › Manage: how much space Nyxs' folder takes and by what, how
 *  long session history is kept, and the worktrees sessions left behind. */
export function StorageDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useTranslations().settings;
  const tp = t.desktopAppPane;
  const lang = getLanguage();
  const { settings, update } = useSettings();
  const [usage, setUsage] = useState<StorageUsage | null>(null);
  const [failed, setFailed] = useState(false);
  const cleanupDays = ((settings as Record<string, unknown>).cleanupPeriodDays as number | undefined) ?? 30;

  useEffect(() => {
    if (!open) return;
    let alive = true;
    invoke<StorageUsage>("storage_usage").then(
      (u) => {
        if (!alive) return;
        setUsage(u);
        setFailed(false);
      },
      () => { if (alive) setFailed(true); },
    );
    return () => { alive = false; };
  }, [open]);

  const slices = usage ? storageSlices(usage, tp.storageOther, tp.storageLooseFiles) : [];

  return (
    <Dialog open={open} onClose={onClose} stacked className="max-w-[560px]">
      <DialogHeader>
        <DialogTitle>{tp.storage}</DialogTitle>
      </DialogHeader>
      <p className="px-4 text-[14px] text-text-300">{tp.storageDialogDesc}</p>
      <div className="px-4 pt-2 divide-y divide-text-100/[0.07]">
        <div className="py-3">
          <div className="flex items-center justify-between gap-4">
            <span className="text-[14px] text-text-100">{tp.diskUsed}</span>
            <span className="text-[14px] tabular-nums text-text-100" aria-live="polite">
              {usage ? formatBytes(usage.total, lang) : failed ? "—" : "…"}
            </span>
          </div>
          {usage && usage.total > 0 && (
            <>
              <div className="mt-2.5 flex h-1.5 overflow-hidden rounded-[6px] bg-text-100/10" aria-hidden>
                {slices.map((s, i) => (
                  <span key={s.name} className={COLORS[Math.min(i, COLORS.length - 1)]} style={{ width: `${(s.bytes / usage.total) * 100}%` }} />
                ))}
              </div>
              <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-text-300">
                {slices.map((s, i) => (
                  <li key={s.name} className="flex items-center gap-1.5">
                    <span className={`size-2 rounded-[2px] ${COLORS[Math.min(i, COLORS.length - 1)]}`} aria-hidden />
                    <span>{s.name}</span>
                    <span className="tabular-nums">{formatBytes(s.bytes, lang)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
        <PaneRow label={t.capabilitiesPage.cleanupTitle} desc={t.capabilitiesPage.cleanupDesc}>
          <SettingSelect<string>
            pane
            ariaLabel={t.capabilitiesPage.cleanupTitle}
            value={String(cleanupDays)}
            options={[
              { id: "7", label: t.capabilitiesPage.cleanupWeekly },
              { id: "15", label: t.capabilitiesPage.cleanupBiweekly },
              { id: "30", label: t.capabilitiesPage.cleanupMonthly },
            ]}
            onChange={(v) => void update({ cleanupPeriodDays: parseInt(v, 10) } as Parameters<typeof update>[0], "user")}
          />
        </PaneRow>
        <SessionWorktreesRow />
      </div>
      <DialogFooter>
        <button
          type="button"
          className={paneButtonClass}
          disabled={!usage}
          onClick={() => usage && void invoke("agent_open_path", { path: usage.path }).catch(() => undefined)}
        >
          <FolderOpen className="size-3.5" />
          {tp.openFolder}
        </button>
      </DialogFooter>
    </Dialog>
  );
}
