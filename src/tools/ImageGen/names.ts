export const IMAGE_GEN_MCP_SERVER = "nyxs-image";
export const IMAGE_GEN_MCP_TOOL = "generate_image";
/** The built-in models' name for it; the chat draws its row as an image being made. */
export const IMAGE_GEN_TOOL = "GenerateImage";

/** The image tool under any agent's name: the built-in one, or the MCP one a CLI agent calls
 *  ("mcp__nyxs-image__generate_image"). */
export function isImageGenTool(name: string): boolean {
  return name === IMAGE_GEN_TOOL || name.endsWith(`__${IMAGE_GEN_MCP_TOOL}`) || name === IMAGE_GEN_MCP_TOOL;
}
