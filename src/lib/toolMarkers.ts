/** A value put inside a tool marker, with the marker brackets swapped for plain ones: a command or
 *  error holding "⟦/TOOL⟧" (one that edits this code, say) closed its card early, and the rest of
 *  the command showed in the chat as reply text. */
export function markerSafe(value: string): string {
  return value.replace(/⟦/g, "[").replace(/⟧/g, "]");
}

/** The start of a tool card in a reply's text (see parse.ts). */
export function toolStartMarker(id: string, name: string, detail: string): string {
  return `\n\n⟦TOOL⟧${markerSafe(id)}⟦SEP⟧${markerSafe(name)}⟦SEP⟧${markerSafe(detail)}⟦/TOOL⟧\n\n`;
}

/** The end of a tool card: done, or failed with its short error. */
export function toolEndMarker(id: string, error?: string): string {
  return error === undefined ? `⟦TOOLEND⟧${markerSafe(id)}⟦SEP⟧ok⟦/TOOLEND⟧` : `⟦TOOLEND⟧${markerSafe(id)}⟦SEP⟧err⟦SEP⟧${markerSafe(error)}⟦/TOOLEND⟧`;
}

/** The end of a tool card that was cut off by a stop before it reported back (see parse.ts). */
export function stoppedToolMarker(id: string): string {
  return `⟦TOOLEND⟧${id}⟦SEP⟧stop⟦/TOOLEND⟧`;
}

/** `content` with every tool card still open (no ⟦TOOLEND⟧ of its own) closed as stopped, so a
 *  stopped reply doesn't show them as finished. */
export function closeOpenTools(content: string): string {
  const ended = new Set([...content.matchAll(/⟦TOOLEND⟧([^⟦]*?)⟦SEP⟧/g)].map((m) => m[1]));
  const open = [...content.matchAll(/⟦TOOL⟧([^⟦]*?)⟦SEP⟧/g)].map((m) => m[1]).filter((id) => !ended.has(id));
  return open.length ? content + [...new Set(open)].map(stoppedToolMarker).join("") : content;
}
