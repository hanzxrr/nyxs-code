import { PromptDialog } from "@/components/ui/prompt-dialog";
import { getLanguage, useTranslations } from "@/lib/i18n";
import type { ProjectTrustState, TrustFinding } from "@/lib/settingsRuntime";
import { trustKinds, type TrustKind } from "@/lib/trustKinds";
import { workspaceName } from "@/lib/workspace";

const LABELS = {
  permissions: "trustItemPermissions",
  hooks: "trustItemHooks",
  commands: "trustItemCommands",
  mcp: "trustItemMcp",
  env: "trustItemEnv",
  plugins: "trustItemPlugins",
  other: "trustItemOther",
} as const satisfies Record<TrustKind, string>;

/** Asks before a folder is used (`workspace`) or before its own configuration counts
 *  (`settings`), naming the kinds of things that configuration turns on. */
export function TrustWorkspaceModal({
  path,
  kind = "workspace",
  status,
  findings = [],
  onTrust,
  onCancel,
}: {
  path: string;
  kind?: "workspace" | "settings";
  status?: ProjectTrustState["status"];
  findings?: TrustFinding[];
  onTrust: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations().modals;
  const settingsPrompt = kind === "settings";
  const changed = status === "changed";
  const items = new Intl.ListFormat(getLanguage(), { type: "conjunction" }).format(trustKinds(findings).map((k) => t[LABELS[k]]));
  const text = settingsPrompt
    ? changed ? t.trustSettingsChangedDesc : t.trustSettingsDesc
    : items ? t.trustDescConfig : t.trustDesc;
  return (
    <PromptDialog
      role="alertdialog"
      title={settingsPrompt ? (changed ? t.trustSettingsChangedTitle : t.trustSettingsTitle) : t.trustTitle}
      body={text.replace("{items}", items).replace("{name}", () => workspaceName(path))}
      cancelLabel={settingsPrompt ? t.trustSettingsKeepOff : t.cancel}
      confirmLabel={settingsPrompt ? t.trustSettingsEnable : t.trustWorkspace}
      onCancel={onCancel}
      onConfirm={onTrust}
    />
  );
}

export default TrustWorkspaceModal;
