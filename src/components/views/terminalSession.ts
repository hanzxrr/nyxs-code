import { Channel } from "@tauri-apps/api/core";

/** What a terminal's channel carries (pty.rs): its output as bytes, then its exit code. */
export type TerminalMessage = ArrayBuffer | { exit: number | null };

/** A channel for one terminal, to pass to term_open or term_attach as `onOutput`. Only that
 *  terminal's output comes on it, from its first byte, and in order: the exit after the last
 *  output. */
export function terminalChannel(
  onData: (bytes: Uint8Array) => void,
  onExit: (code: number | null) => void = () => {},
): Channel<TerminalMessage> {
  return new Channel<TerminalMessage>((m) => {
    if (m instanceof ArrayBuffer) onData(new Uint8Array(m));
    else if (ArrayBuffer.isView(m)) onData(new Uint8Array(m.buffer, m.byteOffset, m.byteLength));
    else if (m && typeof m === "object" && "exit" in m) onExit(m.exit);
  });
}

type Invoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;

/** Opens a shell, or closes it again and answers null when the terminal was closed while it
 *  opened: nothing would close it later, and it would run on unseen. */
export async function openTerminal(
  invoke: Invoke,
  args: { cwd: string | null; rows: number; cols: number; onOutput?: Channel<TerminalMessage> },
  isDisposed: () => boolean,
): Promise<string | null> {
  const id = (await invoke("term_open", args)) as string;
  if (!isDisposed()) return id;
  void invoke("term_close", { id });
  return null;
}
