// What a video tool is: its definition, its answer and its input's schema.

import type { VideoCallContext } from "@/lib/video/videoControl";

export interface VideoToolResult {
  text: string;
  image?: { data: string; mediaType: string };
  /** A PNG the chat's chip shows (still, render). */
  thumbnail?: string;
}

export interface VideoToolDef {
  /** Short name: the MCP tool name, and "Video" + PascalCase for the built-in models. */
  name: string;
  description: string;
  inputSchema: { type: "object"; properties: Record<string, unknown>; required?: string[]; additionalProperties: false };
  /** Changes nothing in the project, so it never needs the user's permission and works in plan mode. */
  readOnly: boolean;
  /** A picture for the model, left out for one that can't see images. */
  image?: boolean;
  run(input: Record<string, unknown>, ctx: VideoCallContext): Promise<VideoToolResult>;
}

export type Json = Record<string, unknown>;
type Props = Record<string, unknown>;
export const schema = (properties: Props, required?: string[]): VideoToolDef["inputSchema"] => ({ type: "object", properties, ...(required ? { required } : {}), additionalProperties: false });
