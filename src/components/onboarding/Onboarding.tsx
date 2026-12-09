import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, Check, Loader2, Settings2 } from "lucide-react";
import { TitleBar } from "@/components/TitleBar";
import type { PermissionMode } from "@/components/ui/claude-style-chat-input";
import { getSession } from "@/lib/auth";
import { updateGeneralPreferences } from "@/lib/globalConfig";
import { useTranslations } from "@/lib/i18n";
import type { ProviderId } from "@/lib/models";
import { finishOnboarding, openSettingsAfterOnboarding, type WorkRole } from "@/lib/onboarding";
import { cn } from "@/lib/utils";
import { savePermissionMode } from "@/lib/workspace";
import { connectAgents } from "./connectAgents";
import { ProfileStep } from "./ProfileStep";
import { StyleStep } from "./StyleStep";
import { ToolsStep, type AgentFound } from "./ToolsStep";

const STEPS = 3;

/** The welcome a new account sees once, before the app: who they are (name, work, language),
 *  how the app looks (theme, accent, text size) and what it works with (the coding agents found
 *  on the computer, how free the agent is, notifications). Theme and language apply as they're
 *  picked; the rest is saved on "Start using Nyxs". */
export function Onboarding({ onDone }: { onDone: () => void }) {
  const t = useTranslations().onboarding;
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [nameFromAccount, setNameFromAccount] = useState(false);
  const [role, setRole] = useState<WorkRole | undefined>(undefined);
  const [agents, setAgents] = useState<Partial<Record<ProviderId, boolean>>>({});
  const [found, setFound] = useState<Partial<Record<ProviderId, AgentFound>>>({});
  // An agent found signed in starts on; the user's own switch wins after that.
  const onFound = useCallback((id: ProviderId, state: AgentFound) => {
    setFound((f) => ({ ...f, [id]: state }));
    if (state.installed && state.signedIn) setAgents((a) => (id in a ? a : { ...a, [id]: true }));
  }, []);
  const [mode, setMode] = useState<PermissionMode>("acceptEdits");
  const [notify, setNotify] = useState(true);
  const [wantsKeys, setWantsKeys] = useState(false);
  const [saving, setSaving] = useState(false);

  const typed = useRef(false);

  // The first name on the Google account, unless the user already typed their own.
  useEffect(() => {
    let alive = true;
    void getSession()
      .then((user) => {
        const first = user?.name?.trim().split(/\s+/)[0] ?? "";
        if (!alive || !first || typed.current) return;
        setName(first);
        setNameFromAccount(true);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const skip = async () => {
    await finishOnboarding(true).catch(() => undefined);
    onDone();
  };

  const finish = async () => {
    setSaving(true);
    try {
      await updateGeneralPreferences({
        displayName: name.trim() || undefined,
        workRole: role,
        notifications: { responseCompletions: notify },
      });
      savePermissionMode(mode, null);
      await connectAgents(Object.entries(agents).filter(([, on]) => on).map(([id]) => id as ProviderId));
      if (wantsKeys) openSettingsAfterOnboarding("providers");
      await finishOnboarding(false);
    } catch (err) {
      console.error("No se pudo guardar la configuración inicial", err);
    } finally {
      onDone();
    }
  };

  const labels = [t.stepProfile, t.stepStyle, t.stepTools];
  const last = step === STEPS - 1;

  return (
    <div className="flex h-full w-full flex-col bg-bg-0 text-text-100">
      <div className="relative shrink-0">
        <TitleBar minimal />
        <ol
          aria-label={t.stepsLabel}
          className="pointer-events-none absolute inset-y-0 left-1/2 z-[61] flex -translate-x-1/2 items-center gap-2.5 text-[12.5px]"
        >
          {labels.map((label, i) => (
            <li key={label} className="flex items-center gap-2.5" aria-current={i === step ? "step" : undefined}>
              {i > 0 && <span className={cn("h-px w-9 rounded-full", i <= step ? "bg-success" : "bg-bg-300")} aria-hidden />}
              <span className={cn("flex items-center gap-1.5", i === step ? "font-medium text-text-100" : i < step ? "text-text-300" : "text-text-400")}>
                <span
                  className={cn(
                    "flex h-5 w-5 items-center justify-center rounded-full border text-[11px] font-medium",
                    i === step && "border-text-100 bg-text-100 text-bg-0",
                    i < step && "border-success bg-success text-white",
                    i > step && "border-bg-300",
                  )}
                >
                  {i < step ? <Check className="h-3 w-3" strokeWidth={3} /> : i + 1}
                </span>
                {label}
              </span>
            </li>
          ))}
        </ol>
      </div>

      <main className="flex min-h-0 flex-1">
        {step === 0 && (
          <ProfileStep
            name={name}
            fromAccount={nameFromAccount}
            onName={(v) => {
              typed.current = true;
              setName(v);
              setNameFromAccount(false);
            }}
            role={role}
            onRole={setRole}
          />
        )}
        {step === 1 && <StyleStep />}
        {step === 2 && (
          <ToolsStep
            agents={agents}
            found={found}
            onFound={onFound}
            onAgent={(id, on) => setAgents((a) => ({ ...a, [id]: on }))}
            mode={mode}
            onMode={setMode}
            notify={notify}
            onNotify={setNotify}
            wantsKeys={wantsKeys}
            onWantsKeys={() => setWantsKeys(true)}
          />
        )}
      </main>

      <footer className="flex h-16 shrink-0 items-center gap-2 border-t border-bg-300 pl-7 pr-6">
        <p className="flex min-w-0 flex-1 items-center gap-1.5 truncate text-[12px] text-text-400">
          <Settings2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
          {t.changeLater}
        </p>
        {!last && (
          <button type="button" onClick={() => void skip()} className="h-9 rounded-[6px] px-3 text-[13px] text-text-300 transition-colors hover:bg-bg-200 hover:text-text-100">
            {t.skip}
          </button>
        )}
        {step > 0 && (
          <button
            type="button"
            onClick={() => setStep((s) => s - 1)}
            disabled={saving}
            className="h-9 rounded-[6px] border border-bg-300 bg-bg-100 px-4 text-[13px] font-medium text-text-100 transition-colors hover:bg-bg-200 disabled:opacity-50"
          >
            {t.back}
          </button>
        )}
        <button
          type="button"
          onClick={() => (last ? void finish() : setStep((s) => s + 1))}
          disabled={saving}
          className="inline-flex h-9 items-center gap-1.5 rounded-[6px] bg-text-100 px-4 text-[13px] font-medium text-bg-0 transition-opacity hover:opacity-90 disabled:opacity-60"
        >
          {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}
          {last ? t.finish : t.next}
          {!saving && <ArrowRight className="h-3.5 w-3.5" aria-hidden />}
        </button>
      </footer>
    </div>
  );
}
