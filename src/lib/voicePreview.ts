import { useSyncExternalStore } from "react";

/** Plays a voice's recorded sample to choose it, one at a time. */
let audio: HTMLAudioElement | null = null;
let playing: string | null = null;
const listeners = new Set<() => void>();

function set(next: string | null): void {
  playing = next;
  for (const l of listeners) l();
}

export function playVoicePreview(id: string, url: string): void {
  stopVoicePreview();
  const a = new Audio(url);
  audio = a;
  a.onended = a.onerror = () => {
    if (audio === a) {
      audio = null;
      set(null);
    }
  };
  set(id);
  void a.play().catch(() => {
    if (audio === a) {
      audio = null;
      set(null);
    }
  });
}

export function stopVoicePreview(): void {
  if (audio) {
    audio.pause();
    audio = null;
  }
  if (playing !== null) set(null);
}

/** The id of the voice whose sample is playing, if any. */
export function usePlayingVoice(): string | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => playing,
  );
}
