import { lazy, useSyncExternalStore, type ComponentType, type LazyExoticComponent } from "react";
import type { StandingTheme } from "@/lib/mods/types";
import { normalizeHex, PRESETS, type ModeTheme, type ThemeColors, type ThemeMode } from "@/lib/themeColors";
import { lunaTheme } from "./luna-carmesi/theme";
import { inkTheme } from "./tinta-y-arce/theme";
import { InkLeaves } from "./tinta-y-arce/InkLeaves";
import lunaThumb from "./luna-carmesi/thumb.jpg";
import inkThumb from "./tinta-y-arce/thumb.jpg";
import { cherryTheme, eclipseTheme, shrineTheme } from "./nocturnos/themes";
import { NightParticles } from "./nocturnos/NightParticles";
import eclipseThumb from "./nocturnos/eclipse.jpg";
import shrineThumb from "./nocturnos/santuario.jpg";
import cherryThumb from "./nocturnos/cerezos.jpg";

export type CustomThemeId = "luna-carmesi" | "tinta-y-arce" | "eclipse-de-plata" | "santuario-de-oro" | "cerezos-de-medianoche";

/** One of Nyxs' own themes: its palette, its background and the picture Settings shows for it. */
export interface CustomTheme {
  id: CustomThemeId;
  label: string;
  thumb: string;
  theme: StandingTheme;
  Backdrop: LazyExoticComponent<ComponentType>;
  Particles?: ComponentType;
}

export const CUSTOM_THEMES: readonly CustomTheme[] = [
  { id: "luna-carmesi", label: "Luna Carmesí", thumb: lunaThumb, theme: lunaTheme, Backdrop: lazy(() => import("./luna-carmesi/LunaBackdrop")) },
  { id: "tinta-y-arce", label: "Tinta y Arce", thumb: inkThumb, theme: inkTheme, Backdrop: lazy(() => import("./tinta-y-arce/InkBackdrop")), Particles: InkLeaves },
  {
    id: "eclipse-de-plata", label: "Eclipse de Plata", thumb: eclipseThumb, theme: eclipseTheme,
    Backdrop: lazy(() => import("./nocturnos/NightBackdrop").then((m) => ({ default: m.EclipseBackdrop }))),
    Particles: NightParticles,
  },
  {
    id: "santuario-de-oro", label: "Santuario de Oro", thumb: shrineThumb, theme: shrineTheme,
    Backdrop: lazy(() => import("./nocturnos/NightBackdrop").then((m) => ({ default: m.ShrineBackdrop }))),
    Particles: NightParticles,
  },
  {
    id: "cerezos-de-medianoche", label: "Cerezos de Medianoche", thumb: cherryThumb, theme: cherryTheme,
    Backdrop: lazy(() => import("./nocturnos/NightBackdrop").then((m) => ({ default: m.CherryBackdrop }))),
    Particles: NightParticles,
  },
];

/** The theme every user starts with until they pick another, or "None", in Settings › Appearance. */
export const DEFAULT_CUSTOM_THEME: CustomThemeId = "cerezos-de-medianoche";

const KEY = "nyxs:custom-theme";
const listeners = new Set<() => void>();

export interface ActiveCustomTheme extends CustomTheme {
  mode: ThemeMode;
  palette: ModeTheme;
}

const colorKey = (id: CustomThemeId) => `${KEY}:colors:${id}`;

function withPalette(base: CustomTheme, edits: Partial<ThemeColors>): ActiveCustomTheme {
  const args = base.theme.args;
  const mode = args.overrideColorScheme!;
  const colors = args.colors!;
  const inputs = colors.inputs[mode]!;
  const background = normalizeHex(edits.background ?? "") ?? inputs["surface-0"].toUpperCase();
  const foreground = normalizeHex(edits.foreground ?? "") ?? inputs["text-primary"].toUpperCase();
  const accent = normalizeHex(edits.accent ?? "") ?? inputs.accent.toUpperCase();
  const bgChanged = background !== inputs["surface-0"].toUpperCase();
  const fgChanged = foreground !== inputs["text-primary"].toUpperCase();
  const palette: ModeTheme = { background, foreground, accent, preset: base.id };
  if (!bgChanged && !fgChanged && accent === inputs.accent.toUpperCase()) return { ...base, mode, palette };

  const match = PRESETS[mode].find((p) => p.background === background && p.foreground === foreground && p.accent === accent);
  palette.preset = match?.id ?? "custom";
  // Let the palette derive related shades only for the colors the user changed.
  const next: Record<string, string> = { ...inputs, "surface-0": background, "text-primary": foreground, accent };
  if (bgChanged) {
    delete next["surface-1"];
    delete next["surface-2"];
  }
  if (fgChanged || bgChanged) {
    delete next["text-secondary"];
    delete next["text-muted"];
  }
  const backdrop = args.backdrop;
  const theme = { ...base.theme, args: {
    ...args,
    colors: { ...colors, inputs: { [mode]: next } },
    backdrop: bgChanged && backdrop && backdrop.glass ? { ...backdrop, glass: { ...backdrop.glass, tint: background } } : backdrop,
  } };
  return { ...base, mode, palette, theme };
}

function loadTheme(id: string | null | undefined): ActiveCustomTheme | null {
  const base = CUSTOM_THEMES.find((t) => t.id === id);
  if (!base) return null;
  try {
    return withPalette(base, JSON.parse(localStorage.getItem(colorKey(base.id)) ?? "{}"));
  } catch {
    return withPalette(base, {});
  }
}

function initial(): ActiveCustomTheme | null {
  let id: string | null;
  try {
    id = localStorage.getItem(KEY);
  } catch {
    id = null;
  }
  // Nothing chosen yet, also for whoever had a /custom-theme look before: the default theme.
  return loadTheme(id ?? DEFAULT_CUSTOM_THEME);
}

let current = initial();

/** Applies a theme to the whole app at once (or none), and keeps the choice for the next start. */
export function setCustomTheme(id: CustomThemeId | null): void {
  current = loadTheme(id);
  try {
    localStorage.setItem(KEY, id ?? "none");
  } catch {
    /* the choice still holds until the app closes */
  }
  for (const l of listeners) l();
}

/** Null restores the artwork's own colors, leaving the ordinary light/dark presets alone. */
export function setCustomPalette(id: CustomThemeId, patch: Partial<ThemeColors> | null): void {
  if (!current || id !== current.id) return;
  const base = CUSTOM_THEMES.find((t) => t.id === id)!;
  current = withPalette(base, patch ? { ...current.palette, ...patch } : {});
  const { background, foreground, accent, preset } = current.palette;
  try {
    if (preset === id) localStorage.removeItem(colorKey(id));
    else localStorage.setItem(colorKey(id), JSON.stringify({ background, foreground, accent }));
  } catch {
    /* The active theme still updates if storage is unavailable. */
  }
  for (const l of listeners) l();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The theme in use, or null. */
export function useCustomTheme(): ActiveCustomTheme | null {
  return useSyncExternalStore(subscribe, () => current);
}
