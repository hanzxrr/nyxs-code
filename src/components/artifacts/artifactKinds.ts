import type { ComponentType } from "react";
import { ChartColumn, File, Palette, Presentation, Shapes, Sheet, Sparkles } from "lucide-react";
import type { Translations } from "@/locales/types";
import type { ArtifactType } from "@/lib/artifacts/types";

type Icon = ComponentType<{ className?: string; strokeWidth?: number }>;

/** Each kind's icon and colors, as Claude's tiles: a soft fill and a deep icon of one hue, darker
 *  fill and lighter icon in the dark theme. */
export const ARTIFACT_LOOK: Record<ArtifactType, { icon: Icon; tile: string; ink: string }> = {
  document: { icon: File, tile: "bg-[#d6e6fb] dark:bg-[#1f3a63]", ink: "text-[#2b62c6] dark:text-[#a9c8f5]" },
  slides: { icon: Presentation, tile: "bg-[#f8dccd] dark:bg-[#5a2a17]", ink: "text-[#9c3c11] dark:text-[#f4bfa6]" },
  sheet: { icon: Sheet, tile: "bg-[#d3ecd0] dark:bg-[#1f4826]", ink: "text-[#1c7a2e] dark:text-[#a7dcae]" },
  design: { icon: Palette, tile: "bg-[#e5defb] dark:bg-[#382b69]", ink: "text-[#5a3fc6] dark:text-[#cdbffa]" },
  data: { icon: ChartColumn, tile: "bg-[#f9d9d9] dark:bg-[#5c1f23]", ink: "text-[#b1262c] dark:text-[#f3b0b3]" },
  whiteboard: { icon: Shapes, tile: "bg-[#f8d7e8] dark:bg-[#581f3c]", ink: "text-[#a2215e] dark:text-[#f1b2d2]" },
  other: { icon: Sparkles, tile: "bg-bg-200", ink: "text-text-300" },
};

/** The same colors as values, light then dark, for where the app's mode isn't the one shown (an
 *  artifact in the user's own theme while a plugin's theme puts the app in the other). */
export const ARTIFACT_HUES: Record<ArtifactType, { light: [string, string]; dark: [string, string] } | null> = {
  document: { light: ["#d6e6fb", "#2b62c6"], dark: ["#1f3a63", "#a9c8f5"] },
  slides: { light: ["#f8dccd", "#9c3c11"], dark: ["#5a2a17", "#f4bfa6"] },
  sheet: { light: ["#d3ecd0", "#1c7a2e"], dark: ["#1f4826", "#a7dcae"] },
  design: { light: ["#e5defb", "#5a3fc6"], dark: ["#382b69", "#cdbffa"] },
  data: { light: ["#f9d9d9", "#b1262c"], dark: ["#5c1f23", "#f3b0b3"] },
  whiteboard: { light: ["#f8d7e8", "#a2215e"], dark: ["#581f3c", "#f1b2d2"] },
  other: null,
};

type ArtifactsT = Translations["artifacts"];

/** The plural name, on the tiles and the New menu. */
export function typeName(t: ArtifactsT, type: ArtifactType): string {
  const names: Record<ArtifactType, string> = {
    document: t.typeDocument,
    slides: t.typeSlides,
    sheet: t.typeSheet,
    design: t.typeDesign,
    data: t.typeData,
    whiteboard: t.typeWhiteboard,
    other: t.typeOther,
  };
  return names[type];
}

/** The singular name, on a card ("Diseño · hace 10 min"). */
export function kindName(t: ArtifactsT, type: ArtifactType): string {
  const names: Record<ArtifactType, string> = {
    document: t.kindDocument,
    slides: t.kindSlides,
    sheet: t.kindSheet,
    design: t.kindDesign,
    data: t.kindData,
    whiteboard: t.kindWhiteboard,
    other: t.kindOther,
  };
  return names[type];
}

export function typeAbout(t: ArtifactsT, type: ArtifactType): string {
  const about: Partial<Record<ArtifactType, string>> = {
    document: t.aboutDocument,
    slides: t.aboutSlides,
    sheet: t.aboutSheet,
    design: t.aboutDesign,
    data: t.aboutData,
    whiteboard: t.aboutWhiteboard,
  };
  return about[type] ?? "";
}

/** The line over a new artifact's empty chat. */
export function startLine(t: ArtifactsT, type: ArtifactType): string {
  const lines: Record<ArtifactType, string> = {
    document: t.startDocument,
    slides: t.startSlides,
    sheet: t.startSheet,
    design: t.startDesign,
    data: t.startData,
    whiteboard: t.startWhiteboard,
    other: t.startDesign,
  };
  return lines[type];
}

/** What a new artifact's empty page says, and its button. */
export function blankText(t: ArtifactsT, type: ArtifactType): { text: string; action: string } {
  const pages: Record<ArtifactType, [string, string]> = {
    document: [t.blankDocument, t.blankDocumentAction],
    slides: [t.blankSlides, t.blankSlidesAction],
    sheet: [t.blankSheet, t.blankSheetAction],
    design: [t.blankDesign, t.blankDesignAction],
    data: [t.blankData, t.blankDataAction],
    whiteboard: [t.blankWhiteboard, t.blankWhiteboardAction],
    other: [t.blankDesign, t.blankDesignAction],
  };
  const [text, action] = pages[type];
  return { text, action };
}

/** A tile's right-click item that makes one ("New presentation"). */
export function newLabel(t: ArtifactsT, type: ArtifactType): string {
  const labels: Record<ArtifactType, string> = {
    document: t.newDocument,
    slides: t.newSlides,
    sheet: t.newSheet,
    design: t.newDesign,
    data: t.newData,
    whiteboard: t.newWhiteboard,
    other: t.newDesign,
  };
  return labels[type];
}
