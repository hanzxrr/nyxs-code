import { invoke } from "@/lib/ipc";
import { userNyxsDir } from "@/lib/paths";

/** Opens the personal instructions every project reads (~/.nyxs/NYXS.md) in the system's
 *  editor, creating the file empty first when there is none. */
export async function openPersonalMemory(): Promise<void> {
  const path = `${await userNyxsDir()}/NYXS.md`;
  const text = await invoke<string>("nyxs_read_text", { path }).catch(() => "");
  if (!text) await invoke("agent_write_file", { path, content: "" });
  await invoke("agent_open_path", { path });
}
