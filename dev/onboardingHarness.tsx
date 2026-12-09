import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter/index.css";
import "@/index.css";
import { LANGUAGES, getLanguage, loadLanguage, setLanguage, type LangCode } from "@/lib/i18n";
import { initAppearance } from "@/lib/appearance";
import { initTheme } from "@/lib/theme";
import { Onboarding } from "@/components/onboarding/Onboarding";

/**
 * The welcome pages on their own, to look at them without a new account (dev only: `npm run dev`,
 * then /dev/onboarding.html, optionally `?lang=ja-JP`). Outside the app nothing is detected, so
 * the last page shows no agents; finishing only logs.
 */
initTheme();
initAppearance();
const asked = new URLSearchParams(location.search).get("lang");
const lang = LANGUAGES.find((l) => l.code === asked)?.code as LangCode | undefined;
await (lang ? setLanguage(lang) : loadLanguage(getLanguage()));

createRoot(document.getElementById("root")!).render(<Onboarding onDone={() => console.info("[onboarding] done")} />);
