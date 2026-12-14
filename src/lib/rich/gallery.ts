export interface GalleryImage {
  src: string;
  alt: string;
}

const IMAGE = /!\[([^\]]*)\]\(\s*(?:<([^>]+)>|([^\s)]+))(?:\s+"[^"]*")?\s*\)/g;

/** The pictures of a stretch of Markdown that has nothing else, or null. */
export function imagesOnly(text: string): GalleryImage[] | null {
  if (!text.trimStart().startsWith("![")) return null;
  const images: GalleryImage[] = [];
  const rest = text.replace(IMAGE, (_, alt: string, angled?: string, plain?: string) => {
    images.push({ alt: alt.trim(), src: angled ?? plain ?? "" });
    return "";
  });
  return images.length > 0 && !rest.trim() ? images : null;
}

/** The stretches of a reply, with the pictures that follow one another together in one. */
export function withGalleries(chunks: string[]): (string | GalleryImage[])[] {
  const out: (string | GalleryImage[])[] = [];
  let run: { chunks: string[]; images: GalleryImage[] } | null = null;
  const flush = () => {
    if (!run) return;
    if (run.images.length > 1) out.push(run.images);
    else out.push(...run.chunks);
    run = null;
  };
  for (const c of chunks) {
    const images = imagesOnly(c);
    if (images) {
      run ??= { chunks: [], images: [] };
      run.chunks.push(c);
      run.images.push(...images);
    } else {
      flush();
      out.push(c);
    }
  }
  flush();
  return out;
}
