import { Code2, FlaskConical, GraduationCap, PenTool, Sparkles, Target, type LucideIcon } from "lucide-react";
import { GoogleIcon } from "@/components/LoginScreen";
import { SettingSelect } from "@/components/settings/SettingSelect";
import { DEFAULT_LANG, LANGUAGES, setLanguage, useLanguageSetting, useTranslations, type LangCode } from "@/lib/i18n";
import { WORK_ROLES, type WorkRole } from "@/lib/onboarding";
import { cn } from "@/lib/utils";
import { StepColumn, StepIntro } from "./StepIntro";

const ROLE_ICON: Record<WorkRole, LucideIcon> = {
  engineering: Code2,
  design: PenTool,
  product: Target,
  research: FlaskConical,
  education: GraduationCap,
  other: Sparkles,
};

/** Page 1: the name the agent calls the user, their work and the app's language. The agent reads
 *  the first two (prompts/userProfile.ts). */
export function ProfileStep({
  name,
  fromAccount,
  onName,
  role,
  onRole,
}: {
  name: string;
  /** The name is still the one read from the Google account. */
  fromAccount: boolean;
  onName: (name: string) => void;
  role: WorkRole | undefined;
  onRole: (role: WorkRole | undefined) => void;
}) {
  const tr = useTranslations();
  const t = tr.onboarding;
  const roles = tr.settings.generalPage.workRoles;
  // From the hook, not getLanguage(): the React Compiler would keep a plain call's first answer.
  const stored = useLanguageSetting();
  const language = LANGUAGES.find((l) => l.code === stored)?.code ?? DEFAULT_LANG;

  return (
    <StepColumn>
      <StepIntro step={1} title={t.profileTitle} subtitle={t.profileSubtitle} />

      <label className="mt-8 block">
        <span className="mb-2 block text-[13px] font-medium text-text-100">{t.nameLabel}</span>
        <span className="flex h-11 items-center gap-2.5 rounded-[6px] border border-bg-300 bg-bg-100 px-3 shadow-input transition-shadow focus-within:border-accent focus-within:shadow-input-focus">
          <input
            value={name}
            onChange={(e) => onName(e.target.value.slice(0, 40))}
            placeholder={t.namePlaceholder}
            autoFocus
            className="min-w-0 flex-1 bg-transparent text-[15px] text-text-100 outline-none placeholder:text-text-500"
          />
          {fromAccount && name && (
            <span className="flex shrink-0 items-center gap-1.5 text-[11px] text-text-500">
              <GoogleIcon />
              {t.nameFromAccount}
            </span>
          )}
        </span>
      </label>

      <fieldset className="mt-6">
        <legend className="mb-2 text-[13px] font-medium text-text-100">{t.roleLabel}</legend>
        <div role="radiogroup" aria-label={t.roleLabel} className="flex flex-wrap gap-2">
          {WORK_ROLES.map((id) => {
            const Icon = ROLE_ICON[id];
            const on = role === id;
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => onRole(on ? undefined : id)}
                className={cn(
                  "inline-flex h-9 items-center gap-2 rounded-[6px] border px-3 text-[13px] transition-colors",
                  on
                    ? "border-accent bg-accent/10 font-medium text-text-100 shadow-[inset_0_0_0_1px_var(--accent)]"
                    : "border-bg-300 bg-bg-100 text-text-200 hover:border-text-500",
                )}
              >
                <Icon className={cn("h-4 w-4", on ? "text-accent" : "text-text-400")} aria-hidden />
                {roles[id]}
              </button>
            );
          })}
        </div>
      </fieldset>

      <div className="mt-6">
        <p className="mb-2 text-[13px] font-medium text-text-100">{t.languageLabel}</p>
        <SettingSelect<LangCode>
          ariaLabel={t.languageLabel}
          align="left"
          value={language}
          options={LANGUAGES.map((l) => ({ id: l.code, label: l.label }))}
          onChange={(code) => void setLanguage(code)}
        />
      </div>
    </StepColumn>
  );
}
