import { loadAllLanguages } from "@/lib/i18nLocales";

// The app loads only the language it shows (i18n.ts); tests read any of them synchronously.
await loadAllLanguages();

// jsdom has no canvas and prints a long "not implemented" for each one asked: what draws gets no context, quietly.
if (typeof HTMLCanvasElement !== "undefined") HTMLCanvasElement.prototype.getContext = () => null;

// Nor has it ResizeObserver: nothing is laid out, so nothing ever changes size.
if (typeof window !== "undefined") globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
