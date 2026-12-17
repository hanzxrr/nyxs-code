import type { StandingTheme } from "@/lib/mods/types";

function nightTheme(plugin: string, label: string, codeTheme: string, colors: Record<string, string>): StandingTheme {
  return {
    plugin,
    root: "",
    args: {
      overrideColorScheme: "dark",
      backdrop: { glass: { tint: colors["surface-0"], opacity: 0.9, blur: 10 } },
      colors: { v: 1, label, codeTheme: { dark: codeTheme }, inputs: { dark: colors } },
    },
  };
}

export const eclipseTheme = nightTheme("eclipse-de-plata", "Eclipse de Plata", "nord", {
  "surface-0": "#0b0d16",
  "surface-1": "#171b28",
  "surface-2": "#2a3043",
  "text-primary": "#f1f3ff",
  "text-secondary": "#c3cbe1",
  "text-muted": "#a7b0ca",
  accent: "#9baee6",
});

export const shrineTheme = nightTheme("santuario-de-oro", "Santuario de Oro", "nyxs-dark", {
  "surface-0": "#100f0e",
  "surface-1": "#201d19",
  "surface-2": "#373025",
  "text-primary": "#fff6e6",
  "text-secondary": "#dfcfb6",
  "text-muted": "#bfb299",
  accent: "#e5b461",
});

export const cherryTheme = nightTheme("cerezos-de-medianoche", "Cerezos de Medianoche", "github-dark", {
  "surface-0": "#110d12",
  "surface-1": "#22191f",
  "surface-2": "#392832",
  "text-primary": "#fff0f3",
  "text-secondary": "#e0c5cf",
  "text-muted": "#c3a4b0",
  accent: "#ef9cb2",
});
