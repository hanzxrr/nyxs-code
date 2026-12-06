const mac = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform);

/** A shortcut as the menus show it: ⌥⌘L on a Mac, Ctrl+Alt+L elsewhere. */
export function keys(spec: string): string {
  const parts = spec.split("+");
  const key = parts.pop() ?? "";
  const mods = new Set(parts);
  if (mac) return `${mods.has("ctrl") ? "⌃" : ""}${mods.has("alt") ? "⌥" : ""}${mods.has("shift") ? "⇧" : ""}${mods.has("cmd") ? "⌘" : ""}${key === "backspace" ? "⌫" : key.toUpperCase()}`;
  const names = [mods.has("cmd") || mods.has("ctrl") ? "Ctrl" : "", mods.has("alt") ? "Alt" : "", mods.has("shift") ? "Shift" : ""].filter(Boolean);
  return [...names, key === "backspace" ? "Backspace" : key.length === 1 ? key.toUpperCase() : key].join("+");
}
