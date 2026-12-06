// A note's text is kept as light markdown: **bold**, *italic*, ***both***, `code`,
// [a link](https://…), and list lines that start with "- " or "1. ". This reads it into runs for
// drawing, builds the nodes the note is typed in, and reads them back after typing.

export type RunKind = "text" | "bold" | "italic" | "bolditalic" | "code" | "link";
export interface Run {
  kind: RunKind;
  text: string;
  href?: string;
}
export interface NoteLine {
  /** A list line's marker: a bullet, or the number it shows. */
  list?: { kind: "bullet" } | { kind: "numbered"; n: number };
  runs: Run[];
}

const LIST_RE = /^(- |(\d{1,3})\. )(.*)$/;
const INLINE_RE = /\\([*`[\]\\])|\*\*\*([^*]+?)\*\*\*|\*\*([^*]+?)\*\*|\*([^*\s][^*]*?)\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)/g;
const LINK_RE = /^(https?:\/\/|mailto:|tel:|#|\/)/i;

/** The runs of one line of text. */
export function parseInline(line: string): Run[] {
  const runs: Run[] = [];
  const push = (kind: RunKind, text: string, href?: string) => {
    const last = runs[runs.length - 1];
    if (kind === "text" && last?.kind === "text") last.text += text;
    else if (text) runs.push(href ? { kind, text, href } : { kind, text });
  };
  let at = 0;
  for (const m of line.matchAll(INLINE_RE)) {
    push("text", line.slice(at, m.index));
    at = m.index + m[0].length;
    if (m[1] !== undefined) push("text", m[1]);
    else if (m[2] !== undefined) push("bolditalic", m[2]);
    else if (m[3] !== undefined) push("bold", m[3]);
    else if (m[4] !== undefined) push("italic", m[4]);
    else if (m[5] !== undefined) push("code", m[5]);
    else if (LINK_RE.test(m[7])) push("link", m[6], m[7]);
    else push("text", m[0]);
  }
  push("text", line.slice(at));
  return runs;
}

/** A note's lines, each with its list marker (if any) and its runs. A note from before list lines
 *  (its whole text a list) reads as one with every line marked. */
export function parseNote(text: string, wholeList?: "bullet" | "numbered" | "none"): NoteLine[] {
  const lines = text.split("\n");
  const marked = lines.some((l) => LIST_RE.test(l));
  return lines.map((line, i) => {
    const m = LIST_RE.exec(line);
    if (m) return { list: m[2] ? { kind: "numbered", n: Number(m[2]) } : { kind: "bullet" }, runs: parseInline(m[3]) };
    if (!marked && wholeList && wholeList !== "none") return { list: wholeList === "numbered" ? { kind: "numbered", n: i + 1 } : { kind: "bullet" }, runs: parseInline(line) };
    return { runs: parseInline(line) };
  });
}

/** A note's text as read, without its marks: for its name in Layers and in a comment. */
export const plainNoteText = (text: string): string =>
  parseNote(text)
    .map((l) => l.runs.map((r) => r.text).join(""))
    .join("\n");

function runNodes(runs: Run[]): Node[] {
  return runs.map((r) => {
    if (r.kind === "text") return document.createTextNode(r.text);
    const tag = r.kind === "bold" || r.kind === "bolditalic" ? "b" : r.kind === "italic" ? "i" : r.kind === "code" ? "code" : "a";
    const el = document.createElement(tag);
    if (r.kind === "bolditalic") el.append(Object.assign(document.createElement("i"), { textContent: r.text }));
    else el.textContent = r.text;
    if (r.kind === "link") el.dataset.href = r.href ?? "";
    return el;
  });
}

/** The nodes a note is typed in: a line per block, list lines in their list. */
export function noteNodes(text: string, wholeList?: "bullet" | "numbered" | "none"): DocumentFragment {
  const lines = parseNote(text, wholeList);
  const out = document.createDocumentFragment();
  const fill = (el: HTMLElement, l: NoteLine) => {
    const nodes = runNodes(l.runs);
    if (nodes.length) el.append(...nodes);
    else el.append(document.createElement("br"));
    return el;
  };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!l.list) {
      out.append(fill(document.createElement("div"), l));
      continue;
    }
    const kind = l.list.kind;
    const list = document.createElement(kind === "numbered" ? "ol" : "ul");
    if (l.list.kind === "numbered" && l.list.n !== 1) list.setAttribute("start", String(l.list.n));
    for (; i < lines.length && lines[i].list?.kind === kind; i++) list.append(fill(document.createElement("li"), lines[i]));
    i--;
    out.append(list);
  }
  return out;
}

const escMd = (s: string) => s.replace(/([*`[\]\\])/g, "\\$1");
const BLOCK = /^(DIV|P|LI|UL|OL|H[1-6]|BLOCKQUOTE)$/;

/** Reads the HTML a note was typed in back into its markdown text. */
export function noteText(root: HTMLElement): string {
  const out: string[] = [];
  let line = "";
  let open = false;
  let prefix = "";
  const end = () => {
    if (open) out.push(prefix + line);
    line = "";
    open = false;
  };
  const style = (el: HTMLElement): "bold" | "italic" | null => {
    if (/^(B|STRONG)$/.test(el.tagName) || Number(el.style.fontWeight) >= 600 || el.style.fontWeight === "bold") return "bold";
    if (/^(I|EM)$/.test(el.tagName) || el.style.fontStyle === "italic") return "italic";
    return null;
  };
  const walk = (node: Node, marks: Set<"bold" | "italic">) => {
    if (node.nodeType === 3) {
      const parts = (node.nodeValue ?? "").replace(/ /g, " ").split("\n");
      parts.forEach((p, i) => {
        if (i > 0) {
          open = true;
          end();
        }
        if (!p) return;
        const t = escMd(p);
        const b = marks.has("bold");
        const it = marks.has("italic");
        line += b && it ? `***${t}***` : b ? `**${t}**` : it ? `*${t}*` : t;
        open = true;
      });
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as HTMLElement;
    if (el.tagName === "BR") {
      // A lone <br> holds an empty line open; one after text ends the line.
      open = true;
      end();
      return;
    }
    if (el.tagName === "CODE" && el.textContent) {
      line += `\`${el.textContent.replace(/`/g, "")}\``;
      open = true;
      return;
    }
    if (el.tagName === "A" && el.dataset.href && el.textContent) {
      line += `[${escMd(el.textContent)}](${el.dataset.href})`;
      open = true;
      return;
    }
    if (BLOCK.test(el.tagName)) {
      end();
      const was = prefix;
      if (el.tagName === "LI") {
        const list = el.parentElement;
        if (list?.tagName === "OL") {
          let n = Number.parseInt(list.getAttribute("start") ?? "1", 10) || 1;
          for (let s = el.previousElementSibling; s; s = s.previousElementSibling) if (s.tagName === "LI") n++;
          prefix = `${Math.min(n, 999)}. `;
        } else prefix = "- ";
      }
      el.childNodes.forEach((c) => walk(c, marks));
      if (el.tagName === "LI") open = true;
      end();
      prefix = was;
      return;
    }
    const mark = style(el);
    const next = mark ? new Set([...marks, mark]) : marks;
    el.childNodes.forEach((c) => walk(c, next));
  };
  root.childNodes.forEach((c) => walk(c, new Set()));
  end();
  // Merges what one press of Bold left split ("**a****b**").
  return out
    .join("\n")
    .replace(/\*\*\*\*\*\*/g, "")
    .replace(/(?<!\*)\*\*\*\*(?!\*)/g, "")
    .slice(0, 5000);
}
