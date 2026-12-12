import { useEffect, useRef, type RefObject } from "react";

/** Something open over the chat that Escape closes or Ctrl+Enter belongs to. */
const ABOVE = "[role='dialog'], [aria-modal='true'], [data-composer-menu], [data-mod-menu]";

/** Whether the key was typed in a field that keeps it: any but an empty chat box (a written
 *  message's Ctrl+Enter sends it). */
function typingElsewhere(target: EventTarget | null, key: string): boolean {
  const field = target instanceof HTMLElement ? target.closest("input, textarea, select, [contenteditable='true']") : null;
  if (!field) return false;
  const composer = field.closest("[data-composer]");
  if (!composer) return true;
  return key === "Enter" && composer.hasAttribute("data-composer-draft");
}

/** The permission card's keys: Escape rejects, Ctrl/⌘+Enter allows once. They work from anywhere
 *  in the chat while the card is on screen. */
export function usePermissionKeys(card: RefObject<HTMLElement | null>, reject: () => void, allow: () => void): void {
  const latest = useRef({ reject, allow });
  useEffect(() => {
    latest.current = { reject, allow };
  });
  useEffect(() => {
    let blocked = false;
    const usable = (e: KeyboardEvent) =>
      // A held key answers one card, never the next one in the queue.
      !e.repeat && !e.isComposing && !blocked && card.current?.checkVisibility?.() !== false && !typingElsewhere(e.target, e.key);
    // On the way down: what is open is read before the key closes it, and Ctrl+Enter is taken
    // before the focused button or the empty chat box does.
    const onDown = (e: KeyboardEvent) => {
      blocked = !!document.querySelector(ABOVE);
      if (e.key !== "Enter" || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || !usable(e)) return;
      e.preventDefault();
      e.stopPropagation();
      latest.current.allow();
    };
    // On the way up: a suggestion list or a field that used Escape has already claimed it.
    const onUp = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || !usable(e)) return;
      e.preventDefault();
      latest.current.reject();
    };
    window.addEventListener("keydown", onDown, true);
    window.addEventListener("keydown", onUp);
    return () => {
      window.removeEventListener("keydown", onDown, true);
      window.removeEventListener("keydown", onUp);
    };
  }, [card]);
}
