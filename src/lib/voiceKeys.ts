import { getCurrentUserId } from "@/lib/auth";
import { invoke } from "@/lib/ipc";

// The user's own keys for the voice services. Rust checks, keeps and uses them
// (src-tauri/src/video/voice_keys.rs): once typed, a key never comes back to the interface.

export type VoiceService = "cartesia" | "elevenlabs";

export const VOICE_SERVICES: { id: VoiceService; name: string; keysUrl: string }[] = [
  { id: "cartesia", name: "Cartesia", keysUrl: "https://play.cartesia.ai/keys" },
  { id: "elevenlabs", name: "ElevenLabs", keysUrl: "https://elevenlabs.io/app/settings/api-keys" },
];

/** Which services have a key saved. */
export const connectedVoiceServices = () => invoke<VoiceService[]>("video_voice_connected", { userId: getCurrentUserId() });

/** Checks the key with the service, without spending credits, and keeps it. */
export const connectVoiceService = (service: VoiceService, key: string) => invoke<void>("video_voice_connect", { service, key, userId: getCurrentUserId() });

export const disconnectVoiceService = (service: VoiceService) => invoke<void>("video_voice_disconnect", { service, userId: getCurrentUserId() });
