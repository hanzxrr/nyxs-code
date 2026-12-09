/**
 * Hides WebView2's own page menu (Back, Refresh, Save as, Print, More tools) on right-click.
 * It stays where it is useful: in text fields and over selected text (Cut, Copy, Paste).
 * The app's own menus already cancel the event before it gets here.
 * In dev builds, Shift+right-click still opens it, for "Inspect".
 */
export function installNativeContextMenuGuard(): void {
  window.addEventListener("contextmenu", (e) => {
    if (e.defaultPrevented) return;
    if (import.meta.env.DEV && e.shiftKey) return;
    const target = e.target instanceof Element ? e.target : null;
    if (target?.closest("input, textarea, [contenteditable]:not([contenteditable='false'])")) return;
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed && selection.toString().trim()) return;
    e.preventDefault();
  });
}
