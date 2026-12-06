// A minimal PDF writer: one JPEG picture per page, filling it, with the page's text over it
// (invisible, so it can be found and copied) and its links. Enough for the design exports
// (a PDF of an artboard, of every artboard), built in the app with no library.

export interface PdfPage {
  /** The page's picture, JPEG bytes. */
  jpeg: Uint8Array;
  /** The picture's size in pixels. */
  px: { w: number; h: number };
  /** The page's size in points (1/72 in). */
  pt: { w: number; h: number };
  /** Lines of text over the picture, invisible, so the PDF's text can be found and copied. */
  text?: PdfText[];
  /** Clickable links over the picture. */
  links?: PdfLink[];
}

/** A line of text on a page, in points from the top left. */
export interface PdfText {
  x: number;
  y: number;
  w: number;
  h: number;
  size: number;
  text: string;
}

/** A link on a page, in points from the top left. */
export interface PdfLink {
  x: number;
  y: number;
  w: number;
  h: number;
  href: string;
}

const enc = new TextEncoder();

/** A string as PDF hex of UTF-16BE code units: the text layer's font maps each code to itself. */
const utf16Hex = (t: string) => {
  let out = "";
  for (let i = 0; i < t.length; i++) out += t.charCodeAt(i).toString(16).padStart(4, "0");
  return out;
};

/** A string as a PDF literal (for a link's address). */
const literal = (t: string) => `(${t.replace(/[\\()]/g, (c) => `\\${c}`).replace(/[^\x20-\x7e]/g, (c) => encodeURIComponent(c))})`;

/** The invisible text of a page: each line in render mode 3 (no paint), stretched to its width. */
function textOps(page: PdfPage, h: number): string {
  return (page.text ?? [])
    .map((l) => {
      const size = Math.max(1, l.size);
      // The font has no metrics (it's never drawn): half an em per character, stretched to fit.
      const natural = Math.max(1, l.text.length) * size * 0.5;
      const tz = Math.max(1, Math.min(1000, (l.w / natural) * 100));
      const baseline = h - (l.y + l.h * 0.8);
      return `BT 3 Tr /F1 ${round(size)} Tf ${round(tz)} Tz 1 0 0 1 ${round(l.x)} ${round(baseline)} Tm <${utf16Hex(l.text)}> Tj ET`;
    })
    .join("\n");
}

// A CMap that reads every 2-byte code as the same Unicode character.
const IDENTITY_UNICODE =
  "/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def /CMapName /Adobe-Identity-UCS def /CMapType 2 def 1 begincodespacerange <0000> <FFFF> endcodespacerange 1 beginbfrange <0000> <FFFF> <0000> endbfrange endcmap CMapName currentdict /CMap defineresource pop end end";

export function buildPdf(pages: PdfPage[]): Uint8Array {
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let size = 0;
  const push = (b: Uint8Array | string) => {
    const bytes = typeof b === "string" ? enc.encode(b) : b;
    chunks.push(bytes);
    size += bytes.length;
  };
  const obj = (n: number, body: () => void) => {
    offsets[n] = size;
    push(`${n} 0 obj\n`);
    body();
    push("\nendobj\n");
  };
  push("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  const kids = pages.map((_, i) => `${3 + i * 3} 0 R`).join(" ");
  // One font for every page's text layer: a CID font whose codes are the characters themselves.
  // It's never drawn (render mode 3), so it needs no glyphs: any language's text works.
  const font = 3 + pages.length * 3;
  const hasText = pages.some((p) => p.text?.length);
  obj(1, () => push("<< /Type /Catalog /Pages 2 0 R >>"));
  obj(2, () => push(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`));
  pages.forEach((p, i) => {
    const page = 3 + i * 3;
    const img = page + 1;
    const content = page + 2;
    const w = round(p.pt.w);
    const h = round(p.pt.h);
    const fonts = p.text?.length ? ` /Font << /F1 ${font} 0 R >>` : "";
    const annots = (p.links ?? []).map((l) => `<< /Type /Annot /Subtype /Link /Rect [${round(l.x)} ${round(h - l.y - l.h)} ${round(l.x + l.w)} ${round(h - l.y)}] /Border [0 0 0] /A << /S /URI /URI ${literal(l.href)} >> >>`);
    obj(page, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im${i} ${img} 0 R >>${fonts} >> /Contents ${content} 0 R${annots.length ? ` /Annots [${annots.join(" ")}]` : ""} >>`));
    obj(img, () => {
      push(`<< /Type /XObject /Subtype /Image /Width ${p.px.w} /Height ${p.px.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`);
      push(p.jpeg);
      push("\nendstream");
    });
    const text = textOps(p, h);
    const draw = enc.encode(`q ${w} 0 0 ${h} 0 0 cm /Im${i} Do Q${text ? `\n${text}` : ""}`);
    obj(content, () => {
      push(`<< /Length ${draw.length} >>\nstream\n`);
      push(draw);
      push("\nendstream");
    });
  });
  let count = font;
  if (hasText) {
    const cid = font + 1;
    const desc = font + 2;
    const cmap = font + 3;
    obj(font, () => push(`<< /Type /Font /Subtype /Type0 /BaseFont /NyxsText /Encoding /Identity-H /DescendantFonts [${cid} 0 R] /ToUnicode ${cmap} 0 R >>`));
    obj(cid, () => push(`<< /Type /Font /Subtype /CIDFontType2 /BaseFont /NyxsText /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${desc} 0 R /DW 500 /CIDToGIDMap /Identity >>`));
    obj(desc, () => push("<< /Type /FontDescriptor /FontName /NyxsText /Flags 32 /FontBBox [0 -200 1000 900] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 >>"));
    obj(cmap, () => push(`<< /Length ${IDENTITY_UNICODE.length} >>\nstream\n${IDENTITY_UNICODE}\nendstream`));
    count = font + 4;
  }
  const xref = size;
  push(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let n = 1; n < count; n++) push(`${String(offsets[n]).padStart(10, "0")} 00000 n \n`);
  push(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

const round = (n: number) => Math.round(n * 100) / 100;

/** Letter and A4 in CSS pixels (96 per inch) and in points, for the exports. */
export const PAPER = {
  letter: { px: { w: 816, h: 1056 }, pt: { w: 612, h: 792 } },
  a4: { px: { w: 794, h: 1123 }, pt: { w: 595.28, h: 841.89 } },
} as const;

export type Paper = keyof typeof PAPER;

/** The regions that print on Letter; everywhere else A4. */
const LETTER_REGIONS = new Set(["US", "CA", "MX", "PH", "CL", "CO", "VE", "GT", "CR", "PA", "PR", "SV", "BZ", "NI"]);

/** The paper of the user's language: Letter in its regions (and for English without one). */
export function defaultPaper(lang = typeof navigator === "undefined" ? "en-US" : navigator.language): Paper {
  const [l, region] = lang.split("-");
  if (!region) return l.toLowerCase() === "en" ? "letter" : "a4";
  return LETTER_REGIONS.has(region.toUpperCase()) ? "letter" : "a4";
}

/** An artboard's paper when it has none set: the one its width is (±0.5 %) or its
 *  shape is (±1 %), else the language's. */
export function paperOf(b: { w: number; h: number; paper?: Paper }): Paper {
  if (b.paper) return b.paper;
  for (const p of ["letter", "a4"] as const) if (Math.abs(b.w - PAPER[p].px.w) <= PAPER[p].px.w * 0.005) return p;
  for (const p of ["letter", "a4"] as const) {
    const r = PAPER[p].px.h / PAPER[p].px.w;
    if (b.w > 0 && Math.abs(b.h / b.w - r) <= r * 0.01) return p;
  }
  return defaultPaper();
}

/** Where a flowing artboard's pages start (`total` px tall, pages `pageH` px), at most `max`.
 *  Each page keeps `margin` px clear at its foot, and after the first at its head too. A cut
 *  moves up so it doesn't split a span in `keep` (pictures, drawings, lines of text) taller
 *  than nothing and shorter than a page; `groups` (a heading with what follows) pull it up
 *  further when that costs at most a quarter page. Without room to move up it cuts where it is. */
export function flowCuts(keep: [number, number][], total: number, pageH: number, max: number, margin = 0, groups: [number, number][] = []): number[] {
  const l = margin > 0 && pageH - 2 * margin > 40 ? margin : 0;
  if (!(pageH > 0)) return [0];
  const quarter = pageH / 4;
  const all = groups.length > 0 ? keep.concat(groups) : keep;
  const run = (spans: [number, number][]) => {
    const tops = [0];
    let at = 0;
    for (;;) {
      const room = pageH - (tops.length > 1 ? l : 0);
      if (!(at + room < total - 4)) break;
      if (!(tops.length < max)) return { tops, short: true };
      const ideal = at + room - l;
      const settle = (list: [number, number][]) => {
        let cut = ideal;
        for (let k = 0; k < 64; k++) {
          let up = cut;
          for (const [a, b] of list) if (!(b - a > pageH - 2 * l) && a < cut && cut < b && a < up) up = a;
          if (up === cut) return { cut, settled: true };
          if (up <= at + 40) return null;
          cut = up;
        }
        return { cut, settled: false };
      };
      const base = settle(keep);
      let cut = base === null ? ideal : base.cut;
      if (spans !== keep) {
        const g = settle(spans);
        if (g !== null && g.settled && g.cut <= cut && cut - g.cut <= quarter) cut = g.cut;
      }
      tops.push(cut);
      at = cut;
    }
    return { tops, short: false };
  };
  const first = run(all);
  return first.short && all !== keep ? run(keep).tops : first.tops;
}

/** A flowing artboard's pages: where each starts (`y`), how much of it it shows (`h`) and how
 *  far down the page that is drawn (`at`, the margin after the first page). The margin is 5 %
 *  of the page's height; cuts don't split what `keep` and `groups` hold. */
export function flowPages(boardW: number, boardH: number, paper: keyof typeof PAPER, keep: [number, number][] = [], groups: [number, number][] = []): { y: number; h: number; at: number }[] {
  const p = PAPER[paper].px;
  const pageH = (p.h / p.w) * boardW;
  const margin = Math.round(pageH * 0.05);
  const tops = flowCuts(keep, boardH, pageH, 100, margin, groups);
  const m = tops.length < 2 || !(pageH - 2 * margin > 40) ? 0 : margin;
  return tops.map((y, i) => {
    const at = i > 0 ? m : 0;
    return { y, at, h: Math.max(0, Math.min(pageH - at, (i + 1 < tops.length ? tops[i + 1] : boardH) - y)) };
  });
}
