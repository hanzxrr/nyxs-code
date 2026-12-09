import { useEffect, useState } from "react";
import { useSettings } from "@/lib/useSettings";
import { connectWhatsApp, forgetWhatsApp, refreshWhatsApp, useWhatsAppLink, type WhatsAppLink } from "@/lib/whatsapp";

/** WhatsApp as the connectors page shows it: Nyxs' own, linked with a QR code, not an MCP URL. */
export const WHATSAPP_CONNECTOR = {
  name: "WhatsApp",
  logo: "/connector-icons/whatsapp.svg",
  color: "#25D366",
  // The catalog's own category for mail and chat (lib/mcp.ts), so it lists next to Gmail.
  category: "Correo y mensajes",
} as const;

export type WhatsAppConnector = {
  link: WhatsAppLink;
  /** The user turned it on (`allowWhatsApp`): linking, or linked. */
  enabled: boolean;
  /** Paired with a phone: connected, or reconnecting on its own. */
  linked: boolean;
  /** Showing (or fetching) the code to scan. */
  pairing: boolean;
  unlinking: boolean;
  linkPhone: () => void;
  cancel: () => void;
  unlink: () => Promise<void>;
};

/**
 * The WhatsApp connector's state and actions. Everything follows the helper's events live: the
 * pairing code renews itself when it expires (while `renewQr` is set, i.e. its page is open), a
 * dropped connection comes back on its own, and the counts move as messages arrive.
 */
export function useWhatsAppConnector({ renewQr = false }: { renewQr?: boolean } = {}): WhatsAppConnector {
  const { settings, update } = useSettings();
  const enabled = (settings as { allowWhatsApp?: boolean }).allowWhatsApp === true;
  const link = useWhatsAppLink();
  const [unlinking, setUnlinking] = useState(false);

  const setEnabled = (on: boolean) => update({ allowWhatsApp: on } as Parameters<typeof update>[0], "user");

  useEffect(() => {
    if (enabled && renewQr) void refreshWhatsApp();
  }, [enabled, renewQr]);

  // A code lasts about a minute; while its page is open the next one comes by itself.
  useEffect(() => {
    if (renewQr && enabled && link.state === "qr_timeout") void connectWhatsApp();
  }, [renewQr, enabled, link.state]);

  const linked = enabled && (link.state === "connected" || link.state === "connecting" || link.state === "disconnected") && !!link.phone;
  const pairing = enabled && !linked && (link.state === "pairing" || link.state === "qr_timeout" || link.state === "connecting" || link.state === "unknown");

  return {
    link,
    enabled,
    linked,
    pairing,
    unlinking,
    linkPhone: () => {
      setEnabled(true);
      void connectWhatsApp();
    },
    // Turning the setting off stops the helper (installWhatsAppAutoStart), which ends the pairing.
    cancel: () => setEnabled(false),
    unlink: async () => {
      setUnlinking(true);
      try {
        await forgetWhatsApp();
        setEnabled(false);
      } finally {
        setUnlinking(false);
      }
    },
  };
}
