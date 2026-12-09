import "./lib/zodSetup";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter/index.css";
import "./index.css";
import App from "./App";
import { AuthGate } from "./components/AuthGate";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { WorkGuard } from "./components/WorkGuard";
import { MissedRoutines } from "./components/scheduled/MissedRoutines";
import { OnboardingGate } from "./components/onboarding/OnboardingGate";
import { invoke } from "@/lib/ipc";
import { initTheme, restorePersistedTheme } from "./lib/theme";
import { installFrontendLogging } from "./lib/logs";
import { splashGone } from "./lib/splash";
import { initAppearance } from "./lib/appearance";
import { installMacKeyGuard } from "./lib/macKeyGuard";
import { installNativeContextMenuGuard } from "./lib/nativeContextMenu";
import { hydrateProviderKeys } from "./lib/settings";
import { getCurrentUserId, getToken } from "./lib/auth";
import { adoptLegacyAccountData } from "./lib/accountScope";
import { runMigrations } from "./lib/migrations";
import { refreshNotificationPrefs } from "./lib/notificationPrefs";
import { runHeadless, type HeadlessArgs } from "./headless";
import { installWhatsAppAutoStart } from "./lib/whatsapp";
import { getLanguage, loadLanguage } from "./lib/i18n";

installFrontendLogging();
initTheme();
initAppearance();
installNativeContextMenuGuard();
if (/Mac/i.test(navigator.platform || navigator.userAgent)) installMacKeyGuard();

function mount(): void {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <ErrorBoundary>
        <AuthGate>
          <OnboardingGate>
            <App />
            <WorkGuard />
            <MissedRoutines />
          </OnboardingGate>
        </AuthGate>
      </ErrorBoundary>
    </StrictMode>,
  );
}

(async () => {
  // Only the language shown is loaded; everything drawn reads it synchronously.
  const language = loadLanguage(getLanguage());
  // Asked now, answered by the time the rest is ready.
  const headlessArgs = invoke<HeadlessArgs | null>("nyxs_headless_args").catch(() => null);
  // First, alone: 001 moves the API keys to the keychain the next step reads, and 002 has always
  // written the settings before the account is set.
  try {
    await runMigrations();
  } catch (err) {
    console.error("Las migraciones de configuración fallaron", err);
  }
  // The provider keys and the account's setup don't wait for each other. The account comes from
  // the session token, which `hydrateProviderKeys` also reads first.
  const account = (async () => {
    try {
      await getToken().catch(() => null);
      await invoke("nyxs_set_account", { account: getCurrentUserId() });
      await adoptLegacyAccountData();
      restorePersistedTheme();
    } catch (err) {
      console.error("No se pudo inicializar el aislamiento por cuenta", err);
    }
    // The account's settings, once its data is in place.
    try {
      await refreshNotificationPrefs();
    } catch (err) {
      console.error("No se pudieron cargar las preferencias de notificación", err);
    }
  })();
  const keys = hydrateProviderKeys().catch((err) => {
    console.error("No se pudieron cargar las API keys del keychain", err);
  });
  const [headless] = await Promise.all([headlessArgs, account, keys, language]);
  if (headless) {
    await runHeadless(headless);
    return;
  }
  mount();
  installWhatsAppAutoStart();
  // The quick-prompt window (its own entry, quick.html) is built once this one is drawn and
  // idle, not alongside it at start-up; the shortcut builds it if it comes first.
  const prewarmQuick = () => void invoke("quick_prewarm").catch(() => undefined);
  // A typeof check: with `in`, TypeScript narrows `window` to never in the else branch.
  if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(prewarmQuick, { timeout: 5000 });
  else window.setTimeout(prewarmQuick, 2000);
})();

const SPLASH_MIN_MS = 1900;
const splash = document.getElementById("nyxs-splash");
if (splash) {
  window.setTimeout(() => {
    splash.classList.add("nyxs-hide");
    // The browser's websites, drawn over everything, show once it has faded out (splash.ts).
    let gone = false;
    const remove = () => {
      if (gone) return;
      gone = true;
      splash.remove();
      splashGone();
    };
    splash.addEventListener("transitionend", remove, { once: true });
    window.setTimeout(remove, 700);
  }, SPLASH_MIN_MS);
}
