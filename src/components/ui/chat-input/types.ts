import type { PickedElement } from "@/lib/pickedElement";
import type { VideoSelection } from "@/lib/video/editorSelection";

export interface AttachedFile {
    id: string;
    file: File;
    type: string;
    preview: string | null;
    uploadStatus: string;
}

export interface PastedSnippet {
    id: string;
    content: string;
    timestamp: Date;
}

export interface Model {
    id: string;
    name: string;
    description: string;
    badge?: string;
    context?: number;
    logo?: string;
    logoMono?: boolean;
    /** Where the model comes from: the model menu groups by it. */
    provider?: string;
    providerName?: string;
    providerLogo?: string;
    providerLogoMono?: boolean;
}

export type PermissionMode = "ask" | "acceptEdits" | "plan" | "auto" | "skip";

export interface SendPayload {
    message: string;
    files: AttachedFile[];
    pastedContent: PastedSnippet[];
    model: string;
    isThinkingEnabled: boolean;
    elements?: PickedElement[];
    /** Sent from the video editor's "Ask Nyxs…": what was selected there (src/lib/video/editorSelection). */
    video?: VideoSelection;
    /** Said in a voice call (the sentence that opens a new session): sent as the call's other
     *  sentences are (src/lib/claudeVoice). */
    voice?: boolean;
}

export interface SessionUsage {
    inputTokens: number;
    outputTokens: number;
    readTokens: number;
    costUsd: number;
}
