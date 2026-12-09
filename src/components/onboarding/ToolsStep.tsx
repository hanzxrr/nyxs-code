import { useEffect } from "react";
import { Check, KeyRound, Loader2 } from "lucide-react";
import { ProviderIcon } from "@/components/settings/ProviderApiKeyModal";
import { SettingsToggle } from "@/components/settings/settingsControls";
import type { PermissionMode } from "@/components/ui/claude-style-chat-input";
import { agentCliOf } from "@/lib/agentCli";
import { useTranslations } from "@/lib/i18n";
import { PROVIDERS, PROVIDER_ORDER, type ProviderId } from "@/lib/models";
import { useAgentCliStatus } from "@/lib/useAgentCliStatus";
import { useClaudeCodeStatus } from "@/lib/useClaudeCodeStatus";
import { cn } from "@/lib/utils";
import { StepColumn, StepIntro } from "./StepIntro";

/** The coding agents that run on the user's own sign-in. DeepSeek Harness needs an API key to
 *  connect, which belongs in Settings rather than here. */
const AGENTS = PROVIDER_ORDER.filter((id) => id === "claude-code" || (!!agentCliOf(id) && id !== "deepseek-cli"));

const MODES: PermissionMode[] = ["ask", "acceptEdits", "auto"];

/** What a row knows about its CLI: null while it's being checked. */
export interface AgentFound {
  installed: boolean | null;
  signedIn: boolean | null;
  version: string | null;
}

/** Page 3: the coding agents found on the computer (each on by default when it's signed in),
 *  API keys for later, how free the agent is and notifications. */
export function ToolsStep({
  agents,
  found,
  onFound,
  onAgent,
  mode,
  onMode,
  notify,
  onNotify,
  wantsKeys,
  onWantsKeys,
}: {
  agents: Partial<Record<ProviderId, boolean>>;
  found: Partial<Record<ProviderId, AgentFound>>;
  onFound: (id: ProviderId, state: AgentFound) => void;
  onAgent: (id: ProviderId, on: boolean) => void;
  mode: PermissionMode;
  onMode: (mode: PermissionMode) => void;
  notify: boolean;
  onNotify: (on: boolean) => void;
  wantsKeys: boolean;
  onWantsKeys: () => void;
}) {
  const tr = useTranslations();
  const t = tr.onboarding;
  const searching = AGENTS.some((id) => found[id]?.installed == null);
  const present = AGENTS.filter((id) => found[id]?.installed);

  return (
    <StepColumn wide>
      <div className="flex gap-10">
        <div className="min-w-0 flex-1">
          <StepIntro step={3} title={t.toolsTitle} subtitle={t.toolsSubtitle} />

          {/* Every row checks its CLI; only the installed ones show. */}
          <div className="mt-5 space-y-2.5">
            {AGENTS.map((id) =>
              id === "claude-code" ? (
                <ClaudeCodeRow key={id} on={!!agents[id]} found={found[id]} onFound={onFound} onToggle={(on) => onAgent(id, on)} />
              ) : (
                <CliRow key={id} id={id} on={!!agents[id]} found={found[id]} onFound={onFound} onToggle={(on) => onAgent(id, on)} />
              ),
            )}
            {searching && (
              <p className="flex items-center gap-2 py-2 text-[13px] text-text-400">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                {t.toolsSearching}
              </p>
            )}
            {!searching && present.length === 0 && (
              <p className="rounded-[8px] border border-dashed border-bg-300 px-4 py-3 text-[13px] text-text-300">{t.toolsNone}</p>
            )}

            <div className="flex items-center gap-3 rounded-[8px] border border-bg-300 bg-bg-100 px-4 py-3.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] bg-bg-200 text-text-200">
                <KeyRound className="h-4 w-4" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[14px] font-medium text-text-100">{t.apiKeysTitle}</p>
                <p className="mt-0.5 text-[12px] text-text-400">{wantsKeys ? t.apiKeysLater : t.apiKeysDesc}</p>
              </div>
              {wantsKeys ? (
                <Check className="h-4 w-4 shrink-0 text-success" aria-label={t.apiKeysLater} />
              ) : (
                <button
                  type="button"
                  onClick={onWantsKeys}
                  className="h-8 shrink-0 rounded-[6px] border border-bg-300 bg-bg-100 px-3 text-[12px] font-medium text-text-100 transition-colors hover:bg-bg-200"
                >
                  {t.apiKeysAction}
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="w-[340px] shrink-0 pt-6">
          <p className="text-[14px] font-medium text-text-100">{t.freedomTitle}</p>
          <p className="mb-3 mt-0.5 text-[12px] text-text-400">{t.freedomDesc}</p>
          <div role="radiogroup" aria-label={t.freedomTitle} className="space-y-2">
            {MODES.map((m) => {
              const on = m === mode;
              const title = m === "ask" ? tr.chatInput.modeAsk : m === "acceptEdits" ? tr.chatInput.modeAcceptEdits : tr.chatInput.modeAuto;
              const desc = m === "ask" ? t.modeAskDesc : m === "acceptEdits" ? t.modeEditsDesc : t.modeAutoDesc;
              return (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => onMode(m)}
                  className={cn(
                    "flex w-full gap-3 rounded-[8px] border bg-bg-100 px-3.5 py-3 text-left transition-colors",
                    on ? "border-accent shadow-[inset_0_0_0_1px_var(--accent)]" : "border-bg-300 hover:border-text-500",
                  )}
                >
                  <span className={cn("mt-0.5 h-4 w-4 shrink-0 rounded-full border-[1.5px]", on ? "border-[5px] border-accent" : "border-bg-300")} aria-hidden />
                  <span className="min-w-0">
                    <span className="flex items-center gap-2 text-[13px] font-medium text-text-100">
                      {title}
                      {m === "acceptEdits" && <span className="rounded-[4px] bg-accent/15 px-1.5 py-0.5 text-[11px] font-medium text-accent">{t.recommended}</span>}
                    </span>
                    <span className="mt-0.5 block text-[12px] leading-snug text-text-400">{desc}</span>
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mt-4 flex items-start gap-3 border-t border-bg-300 pt-4">
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-medium text-text-100">{t.notifyLabel}</p>
              <p className="mt-0.5 text-[12px] text-text-400">{t.notifyDesc}</p>
            </div>
            <SettingsToggle label={t.notifyLabel} checked={notify} onChange={onNotify} />
          </div>
        </div>
      </div>
    </StepColumn>
  );
}

interface RowProps {
  on: boolean;
  found: AgentFound | undefined;
  onFound: (id: ProviderId, state: AgentFound) => void;
  onToggle: (on: boolean) => void;
}

function ClaudeCodeRow(props: RowProps) {
  const { status, phase } = useClaudeCodeStatus(undefined, true);
  const known = phase !== "checking" && phase !== "error";
  const state: AgentFound = {
    installed: phase === "error" ? false : known ? !!status?.installed : null,
    signedIn: status ? !!status.loggedIn : null,
    version: status?.version ?? null,
  };
  return <AgentRow id="claude-code" state={state} note={useTranslations().onboarding.claudeCodeNote} {...props} />;
}

function CliRow({ id, ...props }: RowProps & { id: ProviderId }) {
  const { status, error } = useAgentCliStatus(id);
  const state: AgentFound = {
    installed: status ? status.installed : error ? false : null,
    signedIn: status ? status.loggedIn : null,
    version: status?.version ?? null,
  };
  return <AgentRow id={id} state={state} note={useTranslations().onboarding.cliNote} {...props} />;
}

/** One installed agent: its icon, version and sign-in, and the switch that will connect it. It
 *  tells the page what it found, so the page can say it's still looking or found none. */
function AgentRow({ id, state, note, on, found, onFound, onToggle }: RowProps & { id: ProviderId; state: AgentFound; note: string }) {
  const t = useTranslations().onboarding;
  const { installed, signedIn, version } = state;
  useEffect(() => {
    if (found?.installed === installed && found?.signedIn === signedIn && found?.version === version) return;
    onFound(id, { installed, signedIn, version });
  }, [id, installed, signedIn, version, found, onFound]);
  if (!installed) return null;
  const name = PROVIDERS[id].name;
  return (
    <div className="animate-[fadeIn_200ms_ease-out] rounded-[8px] border border-bg-300 bg-bg-100 px-4 py-3.5">
      <div className="flex items-center gap-3">
        <ProviderIcon id={id} />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate text-[14px] font-medium text-text-100">{name}</span>
            {signedIn !== null && (
              <span
                className={cn(
                  "inline-flex shrink-0 items-center gap-1 rounded-[4px] px-1.5 py-0.5 text-[11px] font-medium",
                  signedIn ? "bg-success/15 text-success" : "bg-bg-200 text-text-400",
                )}
              >
                {signedIn && <Check className="h-3 w-3" strokeWidth={3} aria-hidden />}
                {signedIn ? t.signedIn : t.notSignedIn}
              </span>
            )}
          </div>
          <p className="mt-0.5 truncate text-[12px] text-text-400">
            {version ? `v${version} · ` : ""}
            {note}
          </p>
        </div>
        <span className="hidden text-[12px] text-text-300 sm:inline">{t.useAsAgent}</span>
        <SettingsToggle label={`${t.useAsAgent}: ${name}`} checked={on} onChange={onToggle} />
      </div>
    </div>
  );
}
