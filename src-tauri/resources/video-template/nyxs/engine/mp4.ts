// Reads where each picture is inside a plain (not fragmented) H.264 MP4, so the player can decode it picture by
// picture. Only what the scene previews need (nyxs/review.mjs makes them): one video track, one picture a frame.

export type Mp4Sample = { offset: number; size: number; key: boolean };
export type Mp4Video = {
  /** For VideoDecoder.configure, e.g. "avc1.640028". */
  codec: string;
  /** The avcC box: the decoder's description. */
  description: Uint8Array;
  width: number;
  height: number;
  /** In decoding order, which is also the order on screen (no B-frames). */
  samples: Mp4Sample[];
};

type Box = { type: string; start: number; end: number };

function boxes(view: DataView, start: number, end: number): Box[] {
  const out: Box[] = [];
  let at = start;
  while (at + 8 <= end) {
    let size = view.getUint32(at);
    const type = String.fromCharCode(view.getUint8(at + 4), view.getUint8(at + 5), view.getUint8(at + 6), view.getUint8(at + 7));
    let head = 8;
    if (size === 1) {
      size = Number(view.getBigUint64(at + 8));
      head = 16;
    } else if (size === 0) {
      size = end - at;
    }
    if (size < head || at + size > end) break;
    out.push({ type, start: at + head, end: at + size });
    at += size;
  }
  return out;
}

function find(view: DataView, box: Box, ...path: string[]): Box | null {
  let cur: Box = box;
  for (const type of path) {
    const next = boxes(view, cur.start, cur.end).find((b) => b.type === type);
    if (!next) return null;
    cur = next;
  }
  return cur;
}

const hex = (n: number) => n.toString(16).padStart(2, "0").toUpperCase();

/** Throws when the file isn't one of ours: the scene is then drawn live. */
export function parseMp4(data: ArrayBuffer): Mp4Video {
  const view = new DataView(data);
  const root: Box = { type: "", start: 0, end: data.byteLength };
  const moov = find(view, root, "moov");
  if (!moov) throw new Error("No moov box.");
  for (const trak of boxes(view, moov.start, moov.end).filter((b) => b.type === "trak")) {
    const stbl = find(view, trak, "mdia", "minf", "stbl");
    const stsd = stbl && find(view, stbl, "stsd");
    if (!stbl || !stsd) continue;
    const entry = boxes(view, stsd.start + 8, stsd.end)[0];
    if (!entry || (entry.type !== "avc1" && entry.type !== "avc3")) continue;
    // A picture's entry has 78 bytes of its own before the boxes inside it.
    const avcC = boxes(view, entry.start + 78, entry.end).find((b) => b.type === "avcC");
    if (!avcC) throw new Error("No avcC box.");
    if (find(view, stbl, "ctts") && reordered(view, find(view, stbl, "ctts")!)) throw new Error("The pictures are reordered (B-frames).");
    const description = new Uint8Array(data.slice(avcC.start, avcC.end));
    return {
      codec: `avc1.${hex(description[1])}${hex(description[2])}${hex(description[3])}`,
      description,
      width: view.getUint16(entry.start + 24),
      height: view.getUint16(entry.start + 26),
      samples: readSamples(view, stbl),
    };
  }
  throw new Error("No H.264 track.");
}

/** A constant offset only shifts the clock; different ones mean the decoding order isn't the order on screen. */
function reordered(view: DataView, ctts: Box): boolean {
  const n = view.getUint32(ctts.start + 4);
  for (let i = 1; i < n; i++) if (view.getUint32(ctts.start + 12 + i * 8) !== view.getUint32(ctts.start + 12)) return true;
  return false;
}

function readSamples(view: DataView, stbl: Box): Mp4Sample[] {
  const need = (type: string): Box => {
    const b = find(view, stbl, type);
    if (!b) throw new Error(`No ${type} box.`);
    return b;
  };
  const stsz = need("stsz");
  const fixed = view.getUint32(stsz.start + 4);
  const count = view.getUint32(stsz.start + 8);
  const sizeOf = (i: number) => fixed || view.getUint32(stsz.start + 12 + i * 4);

  const all = boxes(view, stbl.start, stbl.end);
  const stco = all.find((b) => b.type === "stco");
  const co64 = all.find((b) => b.type === "co64");
  const chunkBox = stco ?? co64;
  if (!chunkBox) throw new Error("No stco box.");
  const chunks = view.getUint32(chunkBox.start + 4);
  const chunkAt = (i: number) => (stco ? view.getUint32(chunkBox.start + 8 + i * 4) : Number(view.getBigUint64(chunkBox.start + 8 + i * 8)));

  // Without stss every picture is a key one.
  const stss = all.find((b) => b.type === "stss");
  const keys = new Set<number>();
  if (stss) for (let i = 0, n = view.getUint32(stss.start + 4); i < n; i++) keys.add(view.getUint32(stss.start + 8 + i * 4) - 1);

  const stsc = need("stsc");
  const runs = view.getUint32(stsc.start + 4);
  const samples: Mp4Sample[] = [];
  let run = 0;
  for (let chunk = 0; chunk < chunks && samples.length < count; chunk++) {
    while (run + 1 < runs && view.getUint32(stsc.start + 8 + (run + 1) * 12) <= chunk + 1) run++;
    const inChunk = view.getUint32(stsc.start + 8 + run * 12 + 4);
    let offset = chunkAt(chunk);
    for (let i = 0; i < inChunk && samples.length < count; i++) {
      const index = samples.length;
      const size = sizeOf(index);
      if (offset + size > view.byteLength) throw new Error("The file is cut short.");
      samples.push({ offset, size, key: !stss || keys.has(index) });
      offset += size;
    }
  }
  if (samples.length !== count || !samples[0]?.key) throw new Error("The sample tables don't add up.");
  return samples;
}
