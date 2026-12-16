import { useEffect, useState } from "react";
import { imagePath } from "@/lib/chatImagePath";
import { currentWorkspace } from "@/lib/filePaths";
import { invoke } from "@/lib/ipc";

/** A web address or inline data the webview can load as is (the CSP's img-src allows them). */
const DIRECT = /^(https?:|data:image\/|blob:)/i;

/** Loaded local images, so scrolling a long chat back doesn't read the same file again. Blob
 *  addresses: the bytes stay with the browser, not as a data URL string a third bigger. */
const loaded = new Map<string, string>();

const MEDIA_TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", bmp: "image/bmp" };

/** A file the reply names before it is on disk: looked for again every READ_RETRY_MS, up to
 *  READ_TRIES times (about ten seconds). */
const NOT_THERE_YET = /not found|no such file|cannot find|can't find|couldn't open|os error 2|empty/i;
const READ_RETRY_MS = 1200;
const READ_TRIES = 8;

export type ImageSource = { state: "loading" } | { state: "ready"; url: string } | { state: "failed" };

async function contentOf(path: string): Promise<string> {
  const known = loaded.get(path);
  if (known) return known;
  const bytes = await invoke<ArrayBuffer>("nyxs_chat_image_bytes", { path });
  const type = MEDIA_TYPES[path.slice(path.lastIndexOf(".") + 1).toLowerCase()] ?? "";
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  loaded.set(path, url);
  return url;
}

/** What the webview can draw for an image of a reply: its address, or a local file's content. */
export function useImageSource(src: string): ImageSource {
  const direct = DIRECT.test(src.trim());
  const path = direct ? null : imagePath(src, currentWorkspace());
  const [read, setRead] = useState<{ path: string; source: ImageSource } | null>(() => (path && loaded.has(path) ? { path, source: { state: "ready", url: loaded.get(path)! } } : null));
  useEffect(() => {
    if (direct || !path) return;
    let alive = true;
    let timer = 0;
    let tries = 0;
    // Any folder on this computer (a CLI agent saves its pictures in its own): the reply only
    // draws the user a picture of their own machine. A file not written yet when the reply names
    // it (a picture still being saved) is looked for again for a few seconds.
    const readFile = () =>
      void contentOf(path)
        .then((url) => {
          if (alive) setRead({ path, source: { state: "ready", url } });
        })
        .catch((e) => {
          if (!alive) return;
          if (NOT_THERE_YET.test(String((e as { message?: string })?.message ?? e)) && ++tries < READ_TRIES) timer = window.setTimeout(readFile, READ_RETRY_MS);
          else setRead({ path, source: { state: "failed" } });
        });
    readFile();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [direct, path]);
  if (direct) return { state: "ready", url: src.trim() };
  if (!path) return { state: "failed" };
  return read?.path === path ? read.source : { state: "loading" };
}
