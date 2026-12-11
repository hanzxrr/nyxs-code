import { useSyncExternalStore } from "react";
import { loadGlobalConfig, updateGeneralPreferences } from "@/lib/globalConfig";
import { parsePixelAvatar, pixelAvatarUrl } from "@/lib/pixelAvatars";
import { AUTH_CHANGED_EVENT, getAuthSnapshot, getMe, updateAvatar } from "@/lib/auth";

/** The profile picture the user chose in Settings › Account: a pixel avatar's id (`px-…`) or an
 *  uploaded photo as a small `data:` image. It lives on the account, so every device shows it;
 *  a copy on this computer shows it at once on start and keeps it while signed out or while the
 *  server doesn't keep avatars yet. Unset, the account's own picture (or the initials) shows. */
let chosen: string | undefined;
let started = false;
const listeners = new Set<() => void>();

function emit(next: string | undefined): void {
  chosen = next;
  for (const l of listeners) l();
}

/** Takes the account's avatar when the server keeps one (`avatar` present in /api/me). */
async function syncFromAccount(): Promise<void> {
  if (!getAuthSnapshot()) return;
  const me = await getMe().catch(() => null);
  if (!me || !("avatar" in me)) return;
  const fromAccount = me.avatar ?? undefined;
  if (fromAccount === chosen) return;
  emit(fromAccount);
  void updateGeneralPreferences({ avatar: fromAccount }).catch(() => {});
}

function start(): void {
  if (started) return;
  started = true;
  void loadGlobalConfig()
    .then((cfg) => {
      // A choice made meanwhile wins over the copy read from disk.
      if (chosen === undefined) emit(cfg.general?.avatar);
    })
    .catch(() => {})
    .finally(() => void syncFromAccount());
  if (typeof window !== "undefined") window.addEventListener(AUTH_CHANGED_EVENT, () => void syncFromAccount());
}

function subscribe(l: () => void): () => void {
  start();
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useChosenAvatar(): string | undefined {
  return useSyncExternalStore(subscribe, () => chosen);
}

/** Shows the choice at once, keeps it on this computer and saves it on the account. Throws when
 *  the account refused it (the copy here is then put back as it was). */
export async function setChosenAvatar(avatar: string | undefined): Promise<void> {
  const before = chosen;
  started = true;
  emit(avatar);
  await updateGeneralPreferences({ avatar }).catch(() => {});
  if (!getAuthSnapshot()) return;
  try {
    await updateAvatar(avatar ?? null);
  } catch (e) {
    emit(before);
    await updateGeneralPreferences({ avatar: before }).catch(() => {});
    throw e;
  }
}

/** What to draw for a chosen avatar: an image address, or null when none is chosen. */
export function chosenAvatarUrl(avatar: string | undefined): string | null {
  if (!avatar) return null;
  const px = parsePixelAvatar(avatar);
  if (px) return pixelAvatarUrl(px);
  return /^data:image\/(jpeg|png|webp);base64,/.test(avatar) ? avatar : null;
}

/** An uploaded photo, cropped to its centered square and scaled to 256 px, as a JPEG `data:`
 *  address small enough to keep on the account. */
export async function photoToAvatar(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("unreadable image"));
      el.src = url;
    });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    if (!side) throw new Error("unreadable image");
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no canvas");
    ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, 256, 256);
    return canvas.toDataURL("image/jpeg", 0.88);
  } finally {
    URL.revokeObjectURL(url);
  }
}
