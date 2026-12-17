import type { StandingTheme } from "@/lib/mods/types";

export const inkTheme: StandingTheme = {
  plugin: "tinta-y-arce",
  root: "",
  args: {
    overrideColorScheme: "light",
    backdrop: { glass: { tint: "#fbf8f6", opacity: 0.92, blur: 10 } },
    colors: {
      v: 1,
      label: "Tinta y Arce",
      codeTheme: { light: "github-light" },
      inputs: {
        light: {
          "surface-0": "#fbf8f6",
          "surface-2": "#fffdfb",
          "text-primary": "#172328",
          "text-secondary": "#36474c",
          "text-muted": "#536268",
          accent: "#b41920",
          danger: "#a03a00",
        },
      },
    },
  },
};
