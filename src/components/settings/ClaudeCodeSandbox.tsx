import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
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
import { SettingRow } from "./settingsControls";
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
    <section>
      <h4 className="mb-1 text-[12px] text-text-400">{tc.sandboxSection}</h4>
      <SettingRow title={tc.sandboxTitle} desc={tc.sandboxDesc}>
        {!status ? (
          <Loader2 className="h-4 w-4 animate-spin text-text-400" />
        ) : usable ? (
          <SettingSelect<ClaudeCodeSandboxMode>
            ariaLabel={tc.sandboxTitle}
            value={mode}
            options={CLAUDE_CODE_SANDBOX_MODES.map((id) => ({ id, ...labels[id] }))}
            onChange={(v) => update({ claudeCodeSandbox: v } as Parameters<typeof update>[0], "user")}
          />
        ) : null}
      </SettingRow>
      {status && (
        <div className="mt-1 flex items-center gap-2 text-[12px] text-text-400">
          {status.missing ? (
            <span>{tc.sandboxMissing}</span>
          ) : !usable ? (
            <span>{tc.sandboxUnavailable.replace("{reason}", reason ?? "")}</span>
          ) : status.installed ? (
            <span>{tc.sandboxReady}</span>
          ) : (
            <>
              <span className="flex-1">{tc.sandboxNeedsInstall}</span>
              <Button variant="secondary" disabled={installing} onClick={() => void install()}>
                {installing ? tc.sandboxInstalling : tc.sandboxInstall}
              </Button>
            </>
          )}
        </div>
      )}
      {error && <p className="mt-1 text-[12px] text-red-400 break-words">{error}</p>}
    </section>
  );
}
