import { getLanguage, getTranslations } from "@/lib/i18n";
import type { PreviewController } from "@/lib/previewControl";
import type { AskUserFn } from "@/tools/AskUserQuestion/types";

/** What Rust read from the browser about a page's password fields (preview_passwords.rs). The
 *  values themselves never reach the app. */
export interface PasswordState {
  /** Password fields that hold a value, in the page and its frames. */
  filled: number;
  /** False where the page couldn't be read (no DevTools protocol, or the browser didn't answer). */
  checked: boolean;
  /** The text asked about, with every filled password replaced by "••••". */
  text?: string | null;
}

const isWindows = typeof navigator !== "undefined" && /Windows/i.test(navigator.userAgent);
const CODE_SHOWN = 400;

/** Only on Windows does the browser fill in saved passwords; there a page that couldn't be read
 *  is asked about as if it had one. A local page (a dev server) never has saved ones filled in. */
function mustAsk(state: PasswordState, page: PreviewController): boolean {
  return state.filled > 0 || (!state.checked && isWindows && page.info().kind === "external");
}

/** The page's password fields, read now; none when the page can't tell (a file, no page). */
export async function passwordState(page: PreviewController, text?: string): Promise<PasswordState> {
  if (!page.passwords) return { filled: 0, checked: false, text };
  return page.passwords(text).catch(() => ({ filled: 0, checked: false, text }));
}

/** `text` without the passwords filled in on the page; as it was when there are none. */
export async function hidePasswords(page: PreviewController, text: string): Promise<string> {
  const state = await passwordState(page, text);
  return typeof state.text === "string" ? state.text : text;
}

function siteOf(url: string): string {
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
}

/**
 * Before the agent runs code in a page (`eval`), asks the user when a password is filled in
 * there, in every permission mode: the code could read it, and the request may come from text a
 * website wrote. Whether one is there comes from the browser, not from the page. Returns null
 * when the code may run, or what to tell the agent when it may not.
 */
export async function askBeforeCodeNearPassword(page: PreviewController, code: string, ask: AskUserFn | undefined): Promise<string | null> {
  const state = await passwordState(page);
  if (!mustAsk(state, page)) return null;
  if (!ask) {
    return "Not run: the page has a password filled in that this code could read, and this chat can't ask the user to allow it. Don't try to read the password another way.";
  }
  const t = getTranslations(getLanguage()).consent;
  const site = siteOf(page.info().url);
  const shown = code.length > CODE_SHOWN ? `${code.slice(0, CODE_SHOWN)}…` : code;
  const question = `${(state.filled > 0 ? t.passwordQuestion : t.passwordUnchecked).replace("{site}", site)}\n\n${shown}`;
  const answers = await ask([{ question, header: t.passwordHeader, options: [{ label: t.passwordRun }, { label: t.passwordDontRun }] }]);
  if (answers?.[0]?.answer === t.passwordRun) return null;
  return "Not run: the user didn't allow code to run in a page with a password filled in. Don't try to read the password another way; ask the user if you need to sign in.";
}
