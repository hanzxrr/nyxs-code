import { invoke } from "@/lib/ipc";

/** Whether the Claude Code login can make voice calls: they need the `user:voice` scope, which
 *  the backend adds with one renewal of the login (src-tauri/src/claude_voice_access.rs). */
export interface VoiceAccess {
  signedIn: boolean;
  voice: boolean;
}

export function readVoiceAccess(): Promise<VoiceAccess> {
  return invoke<VoiceAccess>("claude_voice_access");
}

/** Adds voice calls to the Claude login. A failure is a `BackendError` with a voice* code. */
export function enableVoiceAccess(): Promise<VoiceAccess> {
  return invoke<VoiceAccess>("claude_voice_enable");
}
