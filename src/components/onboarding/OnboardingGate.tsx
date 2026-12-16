import { Suspense, useEffect, useState, type ReactNode } from "react";
import { setLanguage } from "@/lib/i18n";
import { languageChosen, onboardingNeeded, systemLanguage } from "@/lib/onboarding";
import { lazyRetry } from "@/lib/lazyRetry";

// Seen once per account: its pages load only when they show, not with the app.
const Onboarding = lazyRetry(() => import("./Onboarding").then((m) => ({ default: m.Onboarding })));

/** Shows the welcome pages before the app to an account that hasn't seen them, once. The app
 *  mounts after them, so what they save (providers, theme, profile) is what it starts with. */
export function OnboardingGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<"checking" | "show" | "done">("checking");

  useEffect(() => {
    let alive = true;
    void (async () => {
      const show = await onboardingNeeded().catch(() => false);
      // A new account starts in the system's language rather than English.
      if (show && !languageChosen()) {
        const lang = systemLanguage();
        if (lang) await setLanguage(lang).catch(() => undefined);
      }
      if (alive) setState(show ? "show" : "done");
    })();
    return () => {
      alive = false;
    };
  }, []);

  if (state === "checking") return null;
  if (state === "show") {
    return (
      <Suspense fallback={null}>
        <Onboarding onDone={() => setState("done")} />
      </Suspense>
    );
  }
  return <>{children}</>;
}
