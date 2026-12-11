import { type Translations } from "@/lib/i18n";

export type SectionId =
  | "cuenta" | "providers" | "uso"
  | "apariencia" | "tunyxs" | "capacidades" | "notificaciones" | "privacidad"
  | "extensiones" | "code"
  | "escritorio";

/** The menu, in groups split by a line, in the order Claude's desktop app uses: account, then
 *  how the assistant behaves, then plugins and code, then the desktop app itself. */
export const NAV: { items: { id: SectionId; badge?: string }[] }[] = [
  { items: [{ id: "cuenta" }, { id: "providers" }, { id: "uso" }] },
  { items: [{ id: "apariencia" }, { id: "tunyxs" }, { id: "capacidades" }, { id: "notificaciones" }, { id: "privacidad" }] },
  { items: [{ id: "extensiones" }, { id: "code" }] },
  { items: [{ id: "escritorio" }] },
];

/** Section ids from before the menu was regrouped, still used by links and saved navigation,
 *  and where their settings live now. */
export const LEGACY_SECTIONS: Record<string, { section: SectionId; anchor?: string }> = {
  general: { section: "apariencia" },
  nube: { section: "code", anchor: "cloud" },
  musica: { section: "capacidades", anchor: "music" },
  voz: { section: "capacidades", anchor: "voice" },
  acerca: { section: "escritorio" },
  conectores: { section: "capacidades" },
  facturacion: { section: "uso" },
};

export function resolveSection(id: string): { section: SectionId; anchor?: string } {
  if (NAV.some((g) => g.items.some((it) => it.id === id))) return { section: id as SectionId };
  return LEGACY_SECTIONS[id] ?? { section: "providers" };
}

export const SECTION_LABEL_KEY: Record<SectionId, keyof Translations["settings"]> = {
  cuenta: "account",
  providers: "providers",
  uso: "usage",
  apariencia: "appearanceNav",
  tunyxs: "yourNyxs",
  capacidades: "capabilities",
  notificaciones: "notificationsNav",
  privacidad: "privacy",
  extensiones: "pluginsNav",
  code: "code",
  escritorio: "desktopApp",
};

/** Lowercase without accents, so the search box finds "Apariencia" from "aparie". */
export function fold(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}
