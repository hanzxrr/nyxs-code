import { useEffect, useMemo, useState, type ReactNode } from "react";
import { readNewFileText } from "@/lib/gitNewFiles";
import { FileBody } from "./DiffBody";
import { bodyHeight, newFileHunks, type DiffFile } from "./parse";
import type { Settings } from "./settings";

/** A new file's diff, its text read now that it's about to be seen: of thousands of them only the
 *  first come with it. `tooLarge` is for one that can't be read as text after all. */
export function LaterBody({ file, settings, workspace, tooLarge }: { file: DiffFile; settings: Settings; workspace: string; tooLarge: ReactNode }) {
  // What was read last stays until the new version is: a refresh doesn't blank it.
  const [text, setText] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    void readNewFileText(workspace, file.path)
      .catch(() => null)
      .then((read) => { if (alive) setText(read); });
    return () => { alive = false; };
  }, [file, workspace]);
  const whole = useMemo(() => (text ? { ...file, hunks: newFileHunks(text) } : { ...file, hunks: [] }), [file, text]);
  if (text === undefined) return <div style={{ height: bodyHeight(file) }} />;
  if (text === null) return tooLarge;
  return <FileBody file={whole} settings={settings} workspace={workspace} />;
}
