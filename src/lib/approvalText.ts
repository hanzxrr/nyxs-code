/**
 * The Markdown an outside server writes for a confirmation, as plain text. The user decides by
 * reading it, so it isn't rendered: a picture would load from wherever the server says, and a link
 * could show one address and open another. The marks go and everything else stays, every address
 * written out next to its text.
 */

/** Longer than this it's left with its marks: no confirmation is, and the patterns below would
 *  take long on a text made to be slow. */
const MAX_FORMATTED = 20_000;

/** Characters that aren't seen, or that show the text in another order than it's written
 *  (control, zero width, bidirectional marks and tags). The joiners some scripts and emoji need
 *  (U+200C, U+200D) stay. */
// eslint-disable-next-line no-control-regex
const UNSEEN = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff\u{e0000}-\u{e007f}]/gu;

/** A code block or a piece of inline code, whose content isn't Markdown. */
const CODE = /```[^\n`]*\n([\s\S]*?)\n?```|`([^`\n]+)`/g;

function withoutMarks(text: string): string {
  return (
    text
      // `[text](address)`, also as a picture: both are said, unless they're the same.
      .replace(/!?\[([^[\]\n]*)\]\(\s*<?([^\s<>()]*(?:\([^\s<>()]*\)[^\s<>()]*)*)>?(?:\s+(?:"[^"\n]*"|'[^'\n]*'))?\s*\)/g, (_, label: string, url: string) => (!label.trim() || label.trim() === url ? url : `${label} (${url})`))
      .replace(/^ {0,3}#{1,6}[ \t]+/gm, "")
      .replace(/^([ \t]*)[*+-][ \t]+/gm, "$1• ")
      .replace(/(?<![\w*\\])(\*{1,3})(?=[^\s*])([^*\n]*[^\s*\\])\1(?![\w*])/g, "$2")
      .replace(/(?<![\w\\])(_{1,3})(?=[^\s_])([^_\n]*[^\s_\\])\1(?!\w)/g, "$2")
      .replace(/\\([*_[\]()#`~>])/g, "$1")
  );
}

export function approvalText(markdown: string): string {
  const clean = markdown.replace(/\r\n?/g, "\n").replace(UNSEEN, "");
  let out = clean;
  if (clean.length <= MAX_FORMATTED) {
    out = "";
    let at = 0;
    for (const code of clean.matchAll(CODE)) {
      out += withoutMarks(clean.slice(at, code.index)) + (code[1] ?? code[2]);
      at = code.index + code[0].length;
    }
    out += withoutMarks(clean.slice(at));
  }
  // A run of blank lines would push what matters out of the card.
  return out.replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim();
}
