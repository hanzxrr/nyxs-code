import { useState } from "react";
import { Info } from "lucide-react";
import { useTranslations } from "@/lib/i18n";
import { useSettings } from "@/lib/useSettings";
import { useConfirm } from "@/lib/useConfirm";
import { EFFORT_LEVELS, type EffortLevel } from "@/lib/effort";
import { getActiveModels } from "@/lib/models";
import type { Settings } from "@/lib/settings";
import { globalProjectModels, resetActiveThreadsToDefault, type ProjectModelSettings } from "@/lib/projects/projectModelDefaults";
import { PaneGroup, PaneRow } from "./settingsControls";
import { SettingSelect } from "./SettingSelect";

/** A model no longer offered still shows as itself, as in the project settings. */
function modelOptions(models: { id: string; name: string }[], value: string, defaultLabel: string) {
  const options = [{ id: "", label: defaultLabel }, ...models.map((m) => ({ id: m.id, label: m.name }))];
  return value && !models.some((m) => m.id === value) ? [...options, { id: value, label: value }] : options;
}

/** Settings › Nyxs Code › Projects: the model a new project's coordinator starts on, the model and
 *  effort threads run on when their project names none (settings.json `projects`), and a way to
 *  put every active thread back on its default. */
export function ProjectDefaultsGroup({ providerSettings }: { providerSettings?: Settings }) {
  const t = useTranslations().settings.projectDefaultsPane;
  const ci = useTranslations().chatInput;
  const cancel = useTranslations().modals.cancel;
  const { settings, update } = useSettings();
  const [confirm, confirmElement] = useConfirm();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const current = globalProjectModels(settings);
  const models = providerSettings ? getActiveModels(providerSettings) : [];
  // Only the changed key goes in: settings.json is deep-merged, and unset removes it.
  const set = (patch: { [K in keyof ProjectModelSettings]: ProjectModelSettings[K] | undefined }) =>
    void update({ projects: patch } as Parameters<typeof update>[0], "user");

  const effortLabel: Record<EffortLevel, string> = { low: ci.effortLow, medium: ci.effortMedium, high: ci.effortHigh, extra: ci.effortExtra, max: ci.effortMax };
  const effortOptions = [{ id: "" as const, label: t.effortDefault }, ...EFFORT_LEVELS.map((l) => ({ id: l, label: effortLabel[l] }))];
  const coordinatorModel = current.coordinatorModel ?? "";
  const threadModel = current.threadModel ?? "";

  const reset = async () => {
    const ok = await confirm({ title: t.resetConfirmTitle, message: t.resetConfirmMessage, confirmLabel: t.resetConfirm, cancelLabel: cancel });
    if (!ok) return;
    setBusy(true);
    setResult(null);
    const changed = await resetActiveThreadsToDefault().catch(() => -1);
    setBusy(false);
    setResult(changed < 0 ? t.resetFailed : changed === 0 ? t.resetNone : t.resetDone.replace("{count}", String(changed)));
  };

  return (
    <PaneGroup title={t.title}>
      <PaneRow label={t.coordinatorModel}>
        <SettingSelect<string>
          pane
          ariaLabel={t.coordinatorModel}
          value={coordinatorModel}
          options={modelOptions(models, coordinatorModel, t.appModel)}
          onChange={(m) => set({ coordinatorModel: m || undefined })}
        />
      </PaneRow>
      <PaneRow label={t.threadModel}>
        <SettingSelect<string>
          pane
          ariaLabel={`${t.threadModel}: ${t.model}`}
          value={threadModel}
          options={modelOptions(models, threadModel, t.coordinatorsModel)}
          onChange={(m) => set({ threadModel: m || undefined })}
        />
        <SettingSelect<EffortLevel | "">
          pane
          ariaLabel={`${t.threadModel}: ${t.effort}`}
          value={current.threadEffort ?? ""}
          options={effortOptions}
          onChange={(e) => set({ threadEffort: e || undefined })}
        />
      </PaneRow>
      <div className="py-3">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => void reset()}
            className="rounded-[6px] text-[14px] leading-5 text-text-300 underline decoration-text-100/20 underline-offset-[3px] transition-colors hover:text-text-100 hover:decoration-text-100/50 disabled:opacity-50"
          >
            {t.resetThreads}
          </button>
          <span tabIndex={0} aria-label={t.resetInfo} data-tooltip={t.resetInfo} className="inline-flex rounded-[6px] text-text-400 outline-none hover:text-text-200 focus-visible:text-text-100">
            <Info className="size-3.5" aria-hidden />
          </span>
        </div>
        {result && <p role="status" className="mt-1 text-[13px] leading-5 text-text-400">{result}</p>}
      </div>
      {confirmElement}
    </PaneGroup>
  );
}
