import { loadAllLanguages } from "@/lib/i18nLocales";

// The app loads only the language it shows (i18n.ts); tests read any of them synchronously.
await loadAllLanguages();
