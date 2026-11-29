import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter/index.css";
import "./index.css";
import { QuickWindow } from "./components/QuickWindow";
import { initTheme } from "./lib/theme";
import { installFrontendLogging } from "./lib/logs";
import { initAppearance } from "./lib/appearance";
import { getLanguage, loadLanguage } from "./lib/i18n";
import { config as configureZod } from "zod";

// The quick-prompt window's own entry (quick.html): it used to load the whole app in a second
// WebView at start-up only to draw this box.
// As in main.tsx: the settings it reads are checked with zod, and the CSP has no `eval`.
configureZod({ jitless: true });
installFrontendLogging();
initTheme();
initAppearance();

void loadLanguage(getLanguage()).then(() => {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <QuickWindow />
    </StrictMode>,
  );
});
