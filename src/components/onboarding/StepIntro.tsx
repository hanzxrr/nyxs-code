import type { ReactNode } from "react";
import { useTranslations } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** The top of a welcome page: which step it is, its title in the app's serif and one line under it. */
export function StepIntro({ step, title, subtitle }: { step: number; title: string; subtitle: string }) {
  const t = useTranslations().onboarding;
  return (
    <div>
      <p className="text-[12px] font-medium text-accent">{t.stepOf.replace("{n}", String(step))}</p>
      <h1 className="mt-2 font-serif text-[32px] font-light leading-[1.15] tracking-[-0.3px] text-text-100">{title}</h1>
      <p className="mt-2.5 text-[14px] leading-relaxed text-text-300">{subtitle}</p>
    </div>
  );
}

/** A welcome page's settings in one column centered in the window, both ways, scrolling on its
 *  own when the window is short. `wide` is for a page with two columns of its own. */
export function StepColumn({ wide = false, children }: { wide?: boolean; children: ReactNode }) {
  return (
    // Auto margins rather than justify-center: a page taller than the window then starts at its
    // top and scrolls, instead of being cut off above.
    <div className="flex min-w-0 flex-1 flex-col overflow-y-auto">
      <div className={cn("m-auto w-full px-10 py-10", wide ? "max-w-[960px]" : "max-w-[560px]")}>{children}</div>
    </div>
  );
}
