import { createContext } from "react";
import { hexToHsv } from "./colors";

/** The colors the design's pages use, most used first (the color fields offer them). */
export const DesignColors = createContext<string[]>([]);

/** The fonts the design's pages use (the font field offers them first). */
export const DesignFonts = createContext<string[]>([]);

/** Fonts offered for any text, as Claude's "All fonts": the system's and Google Fonts' common ones. */
export const ALL_FONTS = [
  "Inter", "Roboto", "Open Sans", "Lato", "Montserrat", "Poppins", "DM Sans", "Manrope", "Space Grotesk", "IBM Plex Sans",
  "Work Sans", "Nunito", "Raleway", "Rubik", "Outfit", "Playfair Display", "Merriweather", "Lora", "Source Serif 4",
  "DM Serif Display", "Fraunces", "Libre Baskerville", "EB Garamond", "IBM Plex Mono", "JetBrains Mono", "Space Mono",
  "Arial", "Helvetica", "Georgia", "Times New Roman", "Verdana", "Trebuchet MS", "system-ui",
];

/** The fonts on that list served by Google Fonts (the page loads them when chosen). */
export const SYSTEM_FONTS = new Set(["Arial", "Helvetica", "Georgia", "Times New Roman", "Verdana", "Trebuchet MS", "system-ui"]);

/** One of the design's type styles: the computed type of the first text of a kind (its first
 *  heading 1, paragraph, button…), as Claude's design-system styles. */
export interface TypeStyle {
  kind: string;
  fontFamily: string;
  fontSize: string;
  lineHeight: string;
  fontWeight: string;
  fontStyle: string;
  letterSpacing: string;
  textTransform: string;
}

/** The design's type styles, merged across its artboards (the first of each kind wins). */
export const DesignTypeStyles = createContext<TypeStyle[]>([]);

export function mergeTypeStyles(lists: (TypeStyle[] | null | undefined)[]): TypeStyle[] {
  const seen = new Map<string, TypeStyle>();
  for (const l of lists) for (const s of l ?? []) if (!seen.has(s.kind)) seen.set(s.kind, s);
  return [...seen.values()];
}

const firstFamily = (family: string) => family.split(",")[0].replace(/["']/g, "").trim().toLowerCase();

/** The style a text's computed type matches, if any (family, size, weight and line height). */
export function matchingStyle(styles: TypeStyle[], c: Record<string, string>): TypeStyle | undefined {
  return styles.find((s) => firstFamily(s.fontFamily) === firstFamily(c.fontFamily ?? "") && s.fontSize === c.fontSize && String(s.fontWeight) === String(c.fontWeight) && s.lineHeight === c.lineHeight);
}

export type ColorRole = "background" | "surface" | "text" | "muted" | "lines" | "accent" | "other";

/** The roles of the colors a design uses, as Claude's Theme tab names them: the page's background,
 *  surfaces, text and muted text, lines, accents (vivid colors), other. */
export function colorRole(roles: Record<string, number>, hex: string): ColorRole {
  const { s, v } = hexToHsv(hex);
  const vivid = s > 0.35 && v > 0.3;
  if (roles.page) return "background";
  if (roles.text && !vivid) return v > 0.25 && v < 0.75 ? "muted" : "text";
  if (vivid) return "accent";
  if (roles.fill) return "surface";
  if (roles.line) return "lines";
  return "other";
}

/** The order Claude lists the roles in. */
export const ROLE_ORDER: ColorRole[] = ["background", "surface", "text", "muted", "lines", "accent", "other"];

