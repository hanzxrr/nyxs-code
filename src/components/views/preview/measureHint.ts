import { accountKey } from "@/lib/accountScope";

const MEASURED_KEY = "nyxs.pickMeasured.v1";
const isMac = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform || navigator.userAgent);

/** "Hold Alt to measure" in its three parts, the key in the middle, for the picker to show beside
 *  an element's name; null once the user has measured something and knows it. */
export function measureHint(text: string): [string, string, string] | null {
  try {
    if (localStorage.getItem(accountKey(MEASURED_KEY))) return null;
  } catch { /* no storage: shown again */ }
  const [before = "", after = ""] = text.split("{key}");
  return [before, isMac ? "\u2325" : "Alt", after];
}

export function markMeasured(): void {
  try { localStorage.setItem(accountKey(MEASURED_KEY), "1"); } catch { /* storage full: shown again */ }
}
