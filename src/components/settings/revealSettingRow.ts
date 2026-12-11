import { fold } from "./settingsNav";

const FLASH_CLASS = "setting-flash";
const FLASH_MS = 1600;

/** Briefly lights up a row (or group heading) so the eye finds it after a jump. */
export function flashSettingRow(el: HTMLElement): void {
  el.classList.remove(FLASH_CLASS);
  // Restarts the animation when the same row is asked for twice in a row.
  void el.offsetWidth;
  el.classList.add(FLASH_CLASS);
  window.setTimeout(() => el.classList.remove(FLASH_CLASS), FLASH_MS);
}

/** The row in `root` titled `label`: a row's or heading's title (`data-setting-label`, set by
 *  the pane's row and group components) that is the label, or starts with it and goes on with a
 *  tag ("Local only") or a description drawn inside the title. Headings of pages built without
 *  those components are tried next, and last a button or link with exactly that text. */
export function findSettingRow(root: ParentNode, label: string): HTMLElement | null {
  const want = fold(label).trim();
  if (!want) return null;
  const titles = [...root.querySelectorAll<HTMLElement>("[data-setting-label]")];
  const text = (el: HTMLElement) => fold(el.textContent ?? "").trim();
  const title = titles.find((el) => text(el) === want) ?? titles.find((el) => text(el).startsWith(want));
  if (title) return title.closest<HTMLElement>("[data-setting-row]") ?? title;
  const heading = [...root.querySelectorAll<HTMLElement>("h3")].find((el) => text(el).startsWith(want));
  // A link on a page standing for a setting ("Browse and add more plugins").
  return heading ?? [...root.querySelectorAll<HTMLElement>("button, a")].find((el) => text(el) === want) ?? null;
}

/** Waits for the row titled `label` to appear in `root` (a page that just opened may still be
 *  loading), then scrolls it to the middle and lights it up; once the page is there without it,
 *  the `near` row stands in. Returns a function that stops waiting. */
export function revealSettingRow(root: () => HTMLElement | null, label: string, near?: string, timeoutMs = 2000): () => void {
  let frame = 0;
  const until = Date.now() + timeoutMs;
  const tick = () => {
    const container = root();
    // The stand-in only once the page has had a moment: a row still loading shouldn't lose to it.
    const late = Date.now() > until - timeoutMs / 2;
    const row = container && (findSettingRow(container, label) ?? (near && late ? findSettingRow(container, near) : null));
    if (row) {
      row.scrollIntoView?.({ block: "center" });
      flashSettingRow(row);
      return;
    }
    if (Date.now() < until) frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(frame);
}
