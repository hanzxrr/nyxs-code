import { type PermissionRule } from "@/lib/permissions";
import { useTranslations, type Translations } from "@/lib/i18n";
import { Trash2 } from "@/components/artifacts/design/claudeIcons";
import { PaneGroup, paneButtonClass, paneIconButtonClass } from "./settingsControls";

function ruleLabel(r: PermissionRule, t: Translations["settings"]): string {
  const verb = r.behavior === "allow" ? t.ruleAllow : t.ruleBlock;
  const tmpl = r.ruleContent ? t.ruleWithContent : t.ruleAlways;
  return tmpl
    .replace("{verb}", verb)
    .replace("{tool}", r.toolName)
    .replace("{content}", r.ruleContent ?? "");
}

/** The permission rules saved from "Always allow" / "Always block": a list under its heading,
 *  each with a remove button, and "Clear all" at the heading's right. */
export function PermissionRulesSection({
  rules,
  onDeleteRule,
  onClearRules,
}: {
  rules: PermissionRule[];
  onDeleteRule?: (index: number) => void;
  onClearRules?: () => void;
}) {
  const t = useTranslations().settings;
  return (
    <PaneGroup
      title={t.permissionRules}
      action={rules.length > 0 ? <button type="button" onClick={onClearRules} className={paneButtonClass}>{t.clearAll}</button> : undefined}
    >
      <div className="py-3">
        <p className="text-[14px] leading-5 text-text-300">{t.permissionRulesDesc}</p>
        {rules.length === 0 ? (
          <p className="mt-3 text-[14px] leading-5 text-text-400">{t.noSavedRules}</p>
        ) : (
          <ul className="mt-3 overflow-hidden rounded-[8px] ring-1 ring-inset ring-text-100/[0.08] divide-y divide-text-100/[0.07]">
            {rules.map((r, i) => (
              <li key={i} className="flex items-center justify-between gap-2 pl-3 pr-1 py-1">
                <span className="min-w-0 truncate font-mono text-[13px] text-text-200">{ruleLabel(r, t)}</span>
                <button type="button" onClick={() => onDeleteRule?.(i)} className={paneIconButtonClass} aria-label={t.deleteRule}>
                  <Trash2 className="size-4 text-text-300" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </PaneGroup>
  );
}
