import type { StandingTheme } from "@/lib/mods/types";

export const lunaTheme: StandingTheme = {
  plugin: "luna-carmesi",
  root: "",
  args: {
    overrideColorScheme: "dark",
    backdrop: { glass: { tint: "#0d080e", opacity: 0.76, blur: 14 } },
    colors: {
      v: 1,
      label: "Luna Carmesí",
      inputs: {
        dark: {
          "surface-0": "#0a080d",
          "surface-1": "#1c1119",
          "surface-2": "#311922",
          "text-primary": "#fff3f3",
          "text-secondary": "#dbbfc5",
          "text-muted": "#bea1aa",
          accent: "#fa4052",
          danger: "#ff865e",
        },
      },
    },
  },
};
