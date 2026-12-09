import { Settings2, CircleUser, Plug, Shield, CreditCard, Gauge, Sparkles, Cable, Code2, Puzzle, Music, AudioLines, Info, Cloud, type LucideIcon } from "lucide-react";
import { type Translations } from "@/lib/i18n";

export type SectionId =
  | "general" | "cuenta" | "providers" | "privacidad" | "facturacion" | "uso" | "capacidades"
  | "conectores" | "code"
  | "extensiones" | "musica" | "voz" | "acerca" | "nube";

export const NAV: { group?: string; items: { id: SectionId; label: string; badge?: string }[] }[] = [
  {
    items: [
      { id: "general", label: "General" },
      { id: "cuenta", label: "Account" },
      { id: "providers", label: "Providers" },
      { id: "uso", label: "Usage" },
      { id: "privacidad", label: "Privacy" },
      { id: "nube", label: "Cloud" },
      { id: "code", label: "Code" },
      { id: "musica", label: "Music" },
      { id: "voz", label: "Voice" },
      { id: "acerca", label: "About" },
    ],
  },
];

export const SECTION_LABEL_KEY: Record<SectionId, keyof Translations["settings"]> = {
  general: "general",
  cuenta: "account",
  providers: "providers",
  privacidad: "privacy",
  facturacion: "billing",
  uso: "usage",
  capacidades: "capabilities",
  conectores: "connectors",
  code: "code",
  extensiones: "extensions",
  musica: "music",
  voz: "voice",
  acerca: "about",
  nube: "cloud",
};

export const NAV_ICON: Record<SectionId, LucideIcon> = {
  general: Settings2,
  cuenta: CircleUser,
  providers: Plug,
  privacidad: Shield,
  facturacion: CreditCard,
  uso: Gauge,
  capacidades: Sparkles,
  conectores: Cable,
  code: Code2,
  extensiones: Puzzle,
  musica: Music,
  voz: AudioLines,
  acerca: Info,
  nube: Cloud,
};

/** Lower case without accents, so "configuracion" finds "Configuración". */
export const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
