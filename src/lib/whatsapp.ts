import { invoke } from "@/lib/ipc";
import { listen } from "@tauri-apps/api/event";
import { useSyncExternalStore } from "react";
import { whatsappEnabled } from "@/lib/featureSettings";
import { getMergedSettings, subscribeSettings } from "@/lib/settingsRuntime";

// The WhatsApp connector's page side: calls to the helper (src-tauri/src/whatsapp.rs) and the live
// link state Settings draws (the pairing QR code, connected or not, how much is synced).

export type WhatsAppStatus = {
  paired: boolean;
  connected: boolean;
  connecting: boolean;
  phone: string;
  name: string;
  chats: number;
  messages: number;
};

export type WhatsAppChat = { jid: string; name: string; is_group: boolean; last_message: number; preview?: string };

export type WhatsAppMessage = {
  id: string;
  chat_jid: string;
  chat_name?: string;
  sender: string;
  from_me: boolean;
  time: number;
  text: string;
  media?: string;
};

/** Where the link stands, as Settings shows it. `qr` (the code to scan: its rows of modules,
 *  "1" dark, quiet zone included) is set only while pairing. */
export type WhatsAppLink = {
  state: "unknown" | "off" | "pairing" | "connecting" | "connected" | "disconnected" | "qr_timeout" | "logged_out" | "stopped";
  qr: string[] | null;
  phone: string;
  name: string;
  chats: number;
  messages: number;
  error: string | null;
};

type Event = { event: string; state?: string; code?: string; matrix?: string[]; phone?: string; name?: string; chats?: number; messages?: number; error?: string };

export const whatsappCall = <T>(method: string, params?: Record<string, unknown>) => invoke<T>("whatsapp_call", { method, params: params ?? {} });

let link: WhatsAppLink = { state: "unknown", qr: null, phone: "", name: "", chats: 0, messages: 0, error: null };
const listeners = new Set<() => void>();

function update(patch: Partial<WhatsAppLink>) {
  link = { ...link, ...patch };
  for (const l of listeners) l();
}

let listening: Promise<unknown> | null = null;

function listenOnce() {
  listening ??= listen<Event>("whatsapp-event", ({ payload }) => {
    if (payload.event === "qr" && payload.matrix?.length) update({ state: "pairing", qr: payload.matrix, error: null });
    else if (payload.event === "sync") update({ chats: payload.chats ?? link.chats, messages: payload.messages ?? link.messages });
    else if (payload.event === "state") {
      const s = payload.state;
      if (s === "connected") update({ state: "connected", qr: null, error: null, phone: payload.phone || link.phone, name: payload.name || link.name });
      else if (s === "paired") update({ state: "connecting", qr: null, phone: payload.phone || link.phone });
      else if (s === "logged_out") update({ state: "logged_out", qr: null, phone: "", name: "", chats: 0, messages: 0 });
      else if (s === "pairing" || s === "connecting" || s === "disconnected" || s === "qr_timeout" || s === "stopped") {
        update({ state: s, error: payload.error ?? null, ...(s === "pairing" ? {} : { qr: null }) });
      }
    }
  }).catch(() => undefined);
}

function fromStatus(s: WhatsAppStatus): Partial<WhatsAppLink> {
  const state: WhatsAppLink["state"] = s.connected ? "connected" : s.connecting ? (s.paired ? "connecting" : "pairing") : s.paired ? "disconnected" : "off";
  return { state, phone: s.phone, name: s.name, chats: s.chats, messages: s.messages };
}

/** Starts the helper (a linked device reconnects by itself) and reads where the link stands. */
export async function refreshWhatsApp(): Promise<WhatsAppStatus | null> {
  listenOnce();
  try {
    const s = await whatsappCall<WhatsAppStatus>("status");
    update({ ...fromStatus(s), error: null });
    return s;
  } catch (e) {
    update({ state: "stopped", error: e instanceof Error ? e.message : String(e) });
    return null;
  }
}

/** Opens the link: the QR code to scan arrives in the state, or it reconnects if already paired. */
export async function connectWhatsApp(): Promise<void> {
  listenOnce();
  update({ state: "connecting", qr: null, error: null });
  try {
    await whatsappCall("connect");
  } catch (e) {
    update({ state: "stopped", error: e instanceof Error ? e.message : String(e) });
  }
}

/** Unlinks this computer and deletes everything copied here. */
export async function forgetWhatsApp(): Promise<void> {
  await invoke("whatsapp_forget");
  update({ state: "off", qr: null, phone: "", name: "", chats: 0, messages: 0, error: null });
}

/** Stops the helper; the phone keeps this computer linked for next time. */
export async function stopWhatsApp(): Promise<void> {
  await invoke("whatsapp_stop").catch(() => undefined);
  update({ state: "off", qr: null });
}

let running = false;

async function followSetting() {
  const on = whatsappEnabled();
  if (on === running) return;
  running = on;
  if (on) await refreshWhatsApp();
  else await stopWhatsApp();
}

/** Keeps the helper running while the connector is on, so a linked phone's messages keep arriving
 *  while Nyxs is open (WhatsApp holds the ones sent meanwhile for when it reconnects), and stops it
 *  when the user turns the connector off. Called once at startup. */
export function installWhatsAppAutoStart(): void {
  void getMergedSettings().then(followSetting, () => undefined);
  subscribeSettings(() => void followSetting());
}

/** The SVG path of a QR matrix: one unit square per dark module, merged along each row. */
export function qrPath(matrix: string[]): string {
  let d = "";
  matrix.forEach((row, y) => {
    for (let x = 0; x < row.length; ) {
      if (row[x] !== "1") {
        x++;
        continue;
      }
      let w = 1;
      while (row[x + w] === "1") w++;
      d += `M${x} ${y}h${w}v1h-${w}z`;
      x += w;
    }
  });
  return d;
}

export function useWhatsAppLink(): WhatsAppLink {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => link,
  );
}
