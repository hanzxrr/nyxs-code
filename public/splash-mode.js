// Loaded in index.html's head, so it runs before the first paint: with a dark theme the start-up
// splash is the night one, and a light paper never flashes. A file of its own because the app's CSP
// allows no inline scripts. src/lib/theme.ts saves which mode the app wears.
(() => {
  try {
    const mode = localStorage.getItem("nyxs.splashMode.v1") ?? localStorage.getItem("nyxs.theme.v1") ?? "auto";
    const night = mode === "auto" ? matchMedia("(prefers-color-scheme: dark)").matches : mode.endsWith("dark");
    document.documentElement.toggleAttribute("data-splash-night", night);
  } catch {
    // No storage: the day's.
  }
})();
