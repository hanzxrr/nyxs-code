import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { localizedError, useTranslations } from "@/lib/i18n";
import { useSettings } from "@/lib/useSettings";
import {
  CLAUDE_CODE_SANDBOX_MODES,
  claudeCodeSandboxMode,
  claudeCodeSandboxStatus,
  installClaudeCodeSandbox,
  sandboxUnavailable,
  type ClaudeCodeSandboxMode,
  type ClaudeCodeSandboxStatus,
} from "@/lib/claudeCodeSandbox";
import { PaneGroup, PaneRow, paneButtonClass } from "./settingsControls";
import { SettingSelect } from "./SettingSelect";

/** Claude Code's own sandbox for its commands on Windows (`claude sandbox`): whether the CLI
 *  has it and it's set up on this PC, setting it up, and how Nyxs' sessions run it. */
export function ClaudeCodeSandbox() {
  const tc = useTranslations().settings.claudeCode;
  const { settings, update } = useSettings();
  const mode = claudeCodeSandboxMode(settings);
  const [status, setStatus] = useState<ClaudeCodeSandboxStatus | null>(null);
  const [installing, setInstalling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    claudeCodeSandboxStatus()
      .then(setStatus)
      .catch((e: unknown) => setError(localizedError(e)));
  }, []);
  useEffect(() => load(), [load]);

  const install = async () => {
    setInstalling(true);
    setError(null);
    try {
      const out = await installClaudeCodeSandbox();
      if (out.status && out.status !== "ok") setError(out.message || out.status);
    } catch (e) {
      setError(localizedError(e));
    } finally {
      setInstalling(false);
      load();
    }
  };

  const labels: Record<ClaudeCodeSandboxMode, { label: string; description: string }> = {
    off: { label: tc.sandboxOff, description: tc.sandboxOffHint },
    on: { label: tc.sandboxOn, description: tc.sandboxOnHint },
    strict: { label: tc.sandboxStrict, description: tc.sandboxStrictHint },
  };
  const usable = !!status?.supported;
  const reason = status && sandboxUnavailable(status);

  return (
    <PaneGroup title={tc.sandboxSection}>
      <PaneRow label={tc.sandboxTitle} desc={tc.sandboxDesc}>
        {!status ? (
          <Loader2 className="h-4 w-4 animate-spin text-text-400" />
        ) : usable ? (
          <SettingSelect<ClaudeCodeSandboxMode>
            pane
            ariaLabel={tc.sandboxTitle}
            value={mode}
            options={CLAUDE_CODE_SANDBOX_MODES.map((id) => ({ id, ...labels[id] }))}
            onChange={(v) => update({ claudeCodeSandbox: v } as Parameters<typeof update>[0], "user")}
          />
        ) : null}
      </PaneRow>
      {status && (
        <div className="flex items-center gap-2 pb-3 text-[14px] leading-5 text-text-300">
          {status.missing ? (
            <span>{tc.sandboxMissing}</span>
          ) : !usable ? (
            <span>{tc.sandboxUnavailable.replace("{reason}", reason ?? "")}</span>
          ) : status.installed ? (
            <span>{tc.sandboxReady}</span>
          ) : (
            <>
              <span className="flex-1">{tc.sandboxNeedsInstall}</span>
              <button type="button" className={paneButtonClass} disabled={installing} onClick={() => void install()}>
                {installing ? tc.sandboxInstalling : tc.sandboxInstall}
              </button>
            </>
          )}
        </div>
      )}
      {error && <p className="pb-3 text-[13px] text-red-400 break-words">{error}</p>}
    </PaneGroup>
  );
}
