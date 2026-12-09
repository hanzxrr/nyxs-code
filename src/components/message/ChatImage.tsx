import { memo, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Download, ImageIcon, ImageOff, Loader2 } from "lucide-react";
import { save as saveDialog } from "@tauri-apps/plugin-dialog";
import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import { invoke } from "@/lib/ipc";
import { currentWorkspace } from "@/lib/filePaths";
import { imagePath } from "@/lib/chatImagePath";
import { useTranslations } from "@/lib/i18n";
import { Dialog } from "@/components/ui/dialog";
import { reducedMotion } from "@/lib/appearance";

/** A web address or inline data the webview can load as is (the CSP's img-src allows them). */
const DIRECT = /^(https?:|data:image\/|blob:)/i;


/** Loaded local images, so scrolling a long chat back doesn't read the same file again. */
const loaded = new Map<string, string>();

/** How long a picture's skeleton stays at least: one that arrives at once would otherwise flash
 *  past before its sweep and its coming into focus can be seen. */
const MIN_SKELETON_MS = 900;
/** Pictures already revealed once: scrolling a chat back shows them at once, not animated again. */
const revealed = new Set<string>();

/** A file the reply names before it is on disk: looked for again every READ_RETRY_MS, up to
 *  READ_TRIES times (about ten seconds). */
const NOT_THERE_YET = /not found|no such file|cannot find|can't find|couldn't open|os error 2|empty/i;
const READ_RETRY_MS = 1200;
const READ_TRIES = 8;

type Source = { state: "loading" } | { state: "ready"; url: string } | { state: "failed" };

function useImageSource(src: string): Source {
  const direct = DIRECT.test(src.trim());
  const path = direct ? null : imagePath(src, currentWorkspace());
  const [source, setSource] = useState<Source>(() =>
    direct ? { state: "ready", url: src.trim() } : path && loaded.has(path) ? { state: "ready", url: loaded.get(path)! } : path ? { state: "loading" } : { state: "failed" },
  );
  useEffect(() => {
    if (direct || !path || loaded.has(path)) return;
    let alive = true;
    let timer = 0;
    let tries = 0;
    // Any folder on this computer (a CLI agent saves its pictures in its own): the reply only
    // draws the user a picture of their own machine. A file not written yet when the reply names
    // it (a picture still being saved) is looked for again for a few seconds.
    const read = () =>
      void invoke<{ base64: string; mediaType: string }>("nyxs_chat_image_read", { path })
        .then((img) => {
          const url = `data:${img.mediaType};base64,${img.base64}`;
          loaded.set(path, url);
          if (alive) setSource({ state: "ready", url });
        })
        .catch((e) => {
          if (!alive) return;
          if (NOT_THERE_YET.test(String((e as { message?: string })?.message ?? e)) && ++tries < READ_TRIES) timer = window.setTimeout(read, READ_RETRY_MS);
          else setSource({ state: "failed" });
        });
    read();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [direct, path]);
  return source;
}

/** A name to offer when saving: the file's own, else one from the description. */
function saveName(src: string, alt: string, mediaType: string): string {
  const ext = mediaType.includes("jpeg") ? "jpg" : mediaType.split("/")[1]?.split(/[;+]/)[0] || "png";
  const own = src.split(/[?#]/)[0].split(/[\\/]/).pop() ?? "";
  if (/\.(png|jpe?g|webp|gif|bmp)$/i.test(own)) return decodeURIComponent(own);
  const base = alt.trim().replace(/[^\p{L}\p{N} _-]+/gu, "").trim().slice(0, 60) || "image";
  return `${base}.${ext}`;
}

function bytesToBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Asks where to save the picture and writes it there. A web image is fetched through Tauri,
 *  which a site's cross-origin rules don't stop. */
async function downloadImage(url: string, src: string, alt: string): Promise<void> {
  let base64: string;
  let mediaType: string;
  if (url.startsWith("data:")) {
    mediaType = url.slice(5, url.indexOf(";"));
    base64 = url.slice(url.indexOf(",") + 1);
  } else {
    const fetchImpl = "__TAURI_INTERNALS__" in window ? (tauriFetch as unknown as typeof fetch) : fetch;
    const res = await fetchImpl(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    mediaType = res.headers.get("content-type") ?? "image/png";
    base64 = bytesToBase64(new Uint8Array(await res.arrayBuffer()));
  }
  const name = saveName(src, alt, mediaType);
  const ext = name.split(".").pop() ?? "png";
  const path = await saveDialog({ defaultPath: name, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
  if (!path) return;
  await invoke("nyxs_artifact_save_bytes", { path, data: base64 });
}

/** The space an image takes while it loads: its frame, a light sweeping across and a quiet icon. */
function ImageSkeleton({ label }: { label: string }) {
  return (
    <span role="img" aria-label={label} className="chat-image-skeleton relative block aspect-[16/10] w-[420px] max-w-full overflow-hidden rounded-[8px] border border-bg-300 bg-bg-200">
      <ImageIcon className="absolute left-1/2 top-1/2 h-[22px] w-[22px] -translate-x-1/2 -translate-y-1/2 text-text-500" strokeWidth={1.75} aria-hidden />
    </span>
  );
}

/** An image in a reply (`![description](path or URL)`): a skeleton while it loads, then the picture
 *  coming into focus; a click opens it large, and a button over its corner saves it. Inside a
 *  paragraph, so it is built from spans. */
export const ChatImage = memo(function ChatImage({ src, alt }: { src: string; alt: string }) {
  const t = useTranslations().messageExtra;
  const source = useImageSource(src);
  const [open, setOpen] = useState(false);
  const [broken, setBroken] = useState(false);
  const [shown, setShown] = useState(() => revealed.has(src));
  const mountedAt = useRef(0);
  useEffect(() => {
    mountedAt.current = Date.now();
  }, []);
  // The picture is here: shown once the skeleton has had its moment (at once when motion is
  // reduced, or when it was shown before).
  const reveal = () => {
    const wait = revealed.has(src) || reducedMotion() ? 0 : MIN_SKELETON_MS - (Date.now() - mountedAt.current);
    const show = () => {
      revealed.add(src);
      setShown(true);
    };
    if (wait > 0) window.setTimeout(show, wait);
    else show();
  };
  const [saving, setSaving] = useState(false);

  if (source.state === "failed" || broken) {
    return (
      <span className="my-2 inline-flex max-w-full items-center gap-1.5 rounded-[6px] bg-bg-200 px-2 py-1 text-[13px] text-text-300" data-tooltip={src}>
        <ImageOff className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate">{alt || t.imageUnavailable}</span>
      </span>
    );
  }
  if (source.state === "loading") {
    return (
      <span className="my-3 block">
        <ImageSkeleton label={alt || t.imageLoading} />
      </span>
    );
  }
  const save = () => {
    setSaving(true);
    void downloadImage(source.url, src, alt)
      .catch((e) => console.error("saving the image failed", e))
      .finally(() => setSaving(false));
  };
  return (
    <>
      <span className="group/image relative my-3 block w-fit max-w-full">
        {/* Until the picture has arrived, its skeleton holds the place; the image waits unseen. */}
        {!shown && <ImageSkeleton label={alt || t.imageLoading} />}
        <button type="button" onClick={() => setOpen(true)} className={shown ? "block max-w-full cursor-zoom-in" : "absolute inset-0"} aria-label={t.openImage}>
          <img
            src={source.url}
            alt={alt}
            onLoad={reveal}
            onError={() => setBroken(true)}
            className={`block max-h-[420px] max-w-full rounded-[8px] border border-bg-300 bg-bg-200 object-contain transition-[opacity,filter,transform] duration-1000 ease-out ${shown ? "opacity-100 blur-0 scale-100" : "opacity-0 blur-md scale-[1.03]"}`}
          />
        </button>
        {shown && (
          <button
            type="button"
            onClick={save}
            disabled={saving}
            aria-label={t.downloadImage}
            data-tooltip={t.downloadImage}
            className="absolute bottom-2 right-2 flex h-7 w-7 items-center justify-center rounded-[6px] bg-black/55 text-white opacity-0 backdrop-blur-sm transition-opacity hover:bg-black/70 focus-visible:opacity-100 group-hover/image:opacity-100 disabled:opacity-100"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" strokeWidth={2.25} />}
          </button>
        )}
      </span>
      {alt && shown && <span className="-mt-1.5 mb-2 block text-[12px] text-text-400">{alt}</span>}
      {/* Out of the paragraph the image sits in: a dialog's blocks can't go inside a <p>. */}
      {open &&
        createPortal(
          <Dialog open onClose={() => setOpen(false)} label={alt || t.openImage} className="w-auto max-w-[min(92vw,1600px)] border-0 bg-transparent p-0 shadow-none">
            <img src={source.url} alt={alt} className="block max-h-[86vh] max-w-full rounded-[8px] object-contain" />
          </Dialog>,
          document.body,
        )}
    </>
  );
});
