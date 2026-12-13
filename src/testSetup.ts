import { afterEach } from "vitest";
import { loadAllLanguages } from "@/lib/i18nLocales";

// The app loads only the language it shows (i18n.ts); tests read any of them synchronously.
await loadAllLanguages();

// jsdom has no canvas and prints a long "not implemented" for each one asked: what draws gets no context, quietly.
if (typeof HTMLCanvasElement !== "undefined") HTMLCanvasElement.prototype.getContext = () => null;

// Nor has it ResizeObserver: nothing is laid out, so nothing ever changes size.
if (typeof window !== "undefined") globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

// React only warns of a store read that gives a new value every time, and in the built app it renders
// forever and takes the interface down (v0.8.102, the room's view): here it fails the test.
const unstableReads: string[] = [];
const printError = console.error;
console.error = (...args: unknown[]) => {
  if (typeof args[0] === "string" && args[0].includes("getSnapshot should be cached")) unstableReads.push(args.map(String).join(" "));
  printError(...args);
};
afterEach(() => {
  const found = unstableReads.splice(0);
  if (found.length) throw new Error(`A useSyncExternalStore read gives a new value every time: ${found[0]}`);
});
