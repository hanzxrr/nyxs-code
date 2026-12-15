import { type ReactNode } from "react";
import { Download, Loader2 } from "lucide-react";
import { ChevronRight } from "@/components/artifacts/design/claudeIconsBasic";
import { PROVIDERS, type ModelInfo, type ProviderId } from "@/lib/models";
import { agentCliOf } from "@/lib/agentCli";
import { isMultiAccountCli, type MultiAccountCli } from "@/lib/cliAccounts";
import { useTranslations } from "@/lib/i18n";
import { useAgentCliPlanUsage, useAgentCliStatus } from "@/lib/useAgentCliStatus";
import { useClaudeCodeStatus, useClaudePlanUsage } from "@/lib/useClaudeCodeStatus";
import { ClaudeCodeAccount, ClaudeCodeCompaction, ClaudeCodeConnectors } from "./ClaudeCodeConnect";
import { ClaudeCodeSandbox } from "./ClaudeCodeSandbox";
import { isWindows } from "@/lib/plugins/paths";
import { AgentCliAccount } from "./AgentCliConnect";
import { CliAccountsPanel } from "./CliAccountsPanel";
import { ProviderIcon } from "./ProviderApiKeyModal";
import { ModelsGroup, ProviderDetailHeader } from "./ProviderDetail";
import { PaneGroup, PaneRow, paneButtonClass, paneIconButtonClass } from "./settingsControls";

// The coding agents (Claude Code and the other CLIs) in Settings › Providers: in the list, a row
// with the step each one needs; opened, its version, its accounts (several, for the CLIs that keep
// them), its models and what only that agent has.

/** Which saved-accounts store a provider's CLI uses, when it keeps several. */
function accountsCli(id: ProviderId): MultiAccountCli | null {
  const cli = id === "claude-code" ? "claude-code" : agentCliOf(id);
  return isMultiAccountCli(cli) ? cli : null;
}

/** What the list and the detail need to know about an agent's CLI, from whichever check fits. */
interface AgentState {
  installed: boolean | null;
  version: string | null;
  signedIn: boolean | null;
  onInstall: () => void;
  installing: boolean;
  cancelInstall: () => void;
  /** What went wrong installing it (what the installer said). */
  error: string;
  recheck: () => void;
}

function ClaudeCodeState({ children }: { children: (state: AgentState) => ReactNode }) {
  const { status, phase, waiting, error, check, open, cancelInstall } = useClaudeCodeStatus(undefined, true);
  return children({
    cancelInstall,
    error,
    installed: phase === "checking" || phase === "error" ? null : !!status?.installed,
    version: status?.version ?? null,
    signedIn: status ? !!status.loggedIn : null,
    onInstall: () => void open("install"),
    installing: waiting === "install",
    recheck: () => void check(),
  });
}

function CliState({ id, children }: { id: ProviderId; children: (state: AgentState) => ReactNode }) {
  const { status, waiting, error, check, open, cancelInstall } = useAgentCliStatus(id);
  return children({
    installed: status ? status.installed : null,
    version: status?.version ?? null,
    signedIn: status ? status.loggedIn : null,
    onInstall: () => void open("install"),
    installing: waiting === "install",
    cancelInstall,
    error,
    recheck: () => void check(),
  });
}

function WithState({ id, children }: { id: ProviderId; children: (state: AgentState) => ReactNode }) {
  return id === "claude-code" ? <ClaudeCodeState>{children}</ClaudeCodeState> : <CliState id={id}>{children}</CliState>;
}

/** An agent in Settings › Providers' list: its icon, name and state, and the one step it needs:
 *  Manage (connected), Connect, or Install when its CLI isn't on this computer. */
export function AgentRow({
  id,
  on,
  busy,
  detail,
  onManage,
  onConnect,
}: {
  id: ProviderId;
  on: boolean;
  busy: boolean;
  /** What a connected agent says under its name (its models). */
  detail?: string;
  onManage: () => void;
  onConnect: () => void;
}) {
  const tr = useTranslations();
  const t = tr.settings;
  const name = PROVIDERS[id].name;
  return (
    <WithState id={id}>
      {(state) => {
        const missing = state.installed === false && !on;
        const desc = on ? (
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="size-1.5 shrink-0 rounded-full bg-green-500" aria-hidden />
            <span className="truncate">{[t.providerConnected, state.version && `v${state.version}`, detail].filter(Boolean).join(" · ")}</span>
          </span>
        ) : missing ? (
          state.installing ? t.agents.installingHint.replace("{name}", name) : t.agents.installToEnable.replace("{name}", name)
        ) : (
          t.providerDesc[id] ?? PROVIDERS[id].description
        );
        return (
          <PaneRow
            label={
              <span className="flex min-w-0 items-center gap-3">
                <span className={missing ? "opacity-60" : undefined}><ProviderIcon id={id} /></span>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="truncate">{name}</span>
                  <span className="truncate text-text-300">{desc}</span>
                </span>
              </span>
            }
          >
            {state.installing ? (
              <span className="inline-flex items-center gap-1.5 text-[14px] text-text-300">
                <Loader2 className="size-3.5 animate-spin" /> {t.agents.installing}
              </span>
            ) : busy ? (
              <Loader2 className="size-4 animate-spin text-text-400" aria-label={tr.models.loading} />
            ) : on ? (
              <button type="button" className={paneButtonClass} onClick={onManage} aria-label={t.agents.details.replace("{name}", name)}>
                {t.providersPane.manage}
              </button>
            ) : missing ? (
              <button type="button" className={paneButtonClass} onClick={state.onInstall}>
                {t.providersPane.install}
              </button>
            ) : (
              <>
                <button type="button" className={paneIconButtonClass} onClick={onManage} aria-label={t.agents.details.replace("{name}", name)}>
                  <ChevronRight className="size-4 text-text-300" />
                </button>
                <button type="button" className={paneButtonClass} onClick={onConnect} disabled={state.installed === null}>
                  {t.connect}
                </button>
              </>
            )}
          </PaneRow>
        );
      }}
    </WithState>
  );
}

/** The saved accounts of a CLI that keeps several, with the limits of the one in use. */
function AccountsFor({ id, cli, ready, onChanged }: { id: ProviderId; cli: MultiAccountCli; ready: boolean; onChanged: () => void }) {
  const claude = useClaudePlanUsage(cli === "claude-code" && ready);
  const other = useAgentCliPlanUsage(id, cli !== "claude-code" && ready);
  const plan = cli === "claude-code" ? claude : other;
  return (
    <CliAccountsPanel
      cli={cli}
      name={PROVIDERS[id].name}
      limits={plan.usage?.limits ?? null}
      refreshing={plan.refreshing}
      onRefreshLimits={() => plan.load(true)}
      onChanged={() => {
        // Another account is in use: its limits aren't the last one's.
        plan.load(true);
        onChanged();
      }}
    />
  );
}

/** A picked agent: its version and the way to connect it, its accounts and its models. */
export function AgentDetail({
  id,
  on,
  busy,
  refreshing,
  firstRead,
  error,
  models,
  enabled,
  onConnect,
  onDisconnect,
  onToggleModel,
  onReloadModels,
}: {
  id: ProviderId;
  on: boolean;
  busy: boolean;
  /** A read the user started (connecting, switching account): the models heading spins. */
  refreshing: boolean;
  /** A quiet read is under way: an empty list says it's loading rather than empty. */
  firstRead: boolean;
  error?: string;
  models: ModelInfo[];
  enabled: Set<string>;
  onConnect: () => void;
  onDisconnect: () => void;
  onToggleModel: (modelId: string) => void;
  /** The account in use changed, or the CLI was just signed in: its models are read again. */
  onReloadModels: () => void;
}) {
  const tr = useTranslations();
  const t = tr.settings;
  const name = PROVIDERS[id].name;
  const multi = accountsCli(id);
  return (
    <WithState id={id}>
      {(state) => {
        const missing = state.installed === false;
        return (
          <>
            <ProviderDetailHeader
              id={id}
              desc={
                missing && !on
                  ? state.installing ? t.agents.installingHint.replace("{name}", name) : t.agents.installToEnable.replace("{name}", name)
                  : [t.providerDesc[id] ?? PROVIDERS[id].description, state.version && `v${state.version}`].filter(Boolean).join(" · ")
              }
              tag={id === "claude-code" ? t.claudeCode.subscription : t.agentCli.account}
            >
              {missing && !on ? (
                state.installing ? (
                  <>
                    <span className="inline-flex items-center gap-1.5 text-[14px] text-text-300">
                      <Loader2 className="size-3.5 animate-spin" /> {t.agents.installing}
                    </span>
                    <button type="button" className={paneButtonClass} onClick={state.cancelInstall}>{tr.modals.cancel}</button>
                  </>
                ) : (
                  <button type="button" className={paneButtonClass} onClick={state.onInstall}>
                    <Download className="size-3.5" />
                    {t.agentCli.install}
                  </button>
                )
              ) : on ? (
                <button type="button" className={paneButtonClass} onClick={onDisconnect}>{t.disconnect}</button>
              ) : (
                <button type="button" className={paneButtonClass} onClick={onConnect} disabled={busy || state.installed === null}>
                  {busy && <Loader2 className="size-3.5 animate-spin" />}
                  {t.connect}
                </button>
              )}
            </ProviderDetailHeader>

            <div>
              {!missing &&
                (multi && state.installed ? (
                  <AccountsFor
                    id={id}
                    cli={multi}
                    ready={state.signedIn !== false}
                    onChanged={() => {
                      state.recheck();
                      if (on) onReloadModels();
                    }}
                  />
                ) : (
                  <PaneGroup title={t.account}>
                    <div className="py-3">
                      {id === "claude-code" ? <ClaudeCodeAccount /> : <AgentCliAccount provider={id} onSignedIn={on ? onReloadModels : undefined} />}
                    </div>
                  </PaneGroup>
                ))}
              {(error || (missing && state.error)) && (
                <p className="mb-6 text-[13px] text-red-400 break-words whitespace-pre-line">{error || state.error}</p>
              )}
              {on && (
                <ModelsGroup models={models} enabled={enabled} refreshing={refreshing} firstRead={firstRead} onToggle={onToggleModel} />
              )}
              {on && id === "claude-code" && <ClaudeCodeConnectors />}
              {on && id === "claude-code" && <ClaudeCodeCompaction />}
              {on && id === "claude-code" && isWindows() && <ClaudeCodeSandbox />}
            </div>
          </>
        );
      }}
    </WithState>
  );
}
