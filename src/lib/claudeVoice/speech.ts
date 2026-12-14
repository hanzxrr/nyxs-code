import { parseMessage } from "@/components/message/parse";
import type { EffortLevel } from "@/lib/effort";
import { withoutCites } from "@/lib/rich/sources";

/** The effort a turn said in a voice call runs at: thinking delays the first spoken word. */
export const VOICE_EFFORT: EffortLevel = "low";

/** Put after a request Claude's voice handed to the session in a call (live/liveCall.ts): the
 *  voice waits for the reply to tell the person, so a short one gets back to them sooner. */
export const VOICE_REQUEST_NOTE =
  "\n\n<system-reminder>This request comes from Claude's voice assistant, which is on a voice call with the user and handed it to you. It waits for your reply to tell the user what matters, aloud. Do the work, then reply briefly: lead with the result in a few plain sentences, without long reports, tables or file-by-file lists unless the request asks for them.</system-reminder>";

/** Put after the user's latest message when it was said in a voice call. Claude's voice reads
 *  the reply as it is written, so the first short sentence is what makes the call feel live. */
export const VOICE_TURN_NOTE =
  "\n\n<system-reminder>The user said this in a voice call: your reply is read aloud as you write it. Start with one short spoken sentence that answers or acknowledges right away, then keep the spoken part brief and conversational, with no markdown, lists, tables or code in it. Do any work with tools after that first sentence.</system-reminder>";

/** What of a reply is said aloud (its prose, without code, tool calls or markdown), and how
 *  much of it is finished: the text before a tool call or a code block is, even when it doesn't
 *  end a sentence, since the reply has moved on from it. */
export function speakable(content: string): { text: string; settled: number } {
  const segments = parseMessage(content).segments;
  const parts: string[] = [];
  let settled = 0;
  segments.forEach((s, i) => {
    if (s.type !== "text") return;
    const said = forSpeech(s.content);
    if (said) parts.push(said);
    if (i < segments.length - 1) settled = parts.join("\n").length;
  });
  return { text: parts.join("\n"), settled };
}

export function speakableText(content: string): string {
  return speakable(content).text;
}

function forSpeech(prose: string): string {
  return withoutCites(prose)
    .split("\n")
    .map((line) => {
      let l = line.trim();
      // A table's separator row says nothing; its cells read as a list.
      if (/^\|?[\s:|-]+\|?$/.test(l) && l.includes("-")) return "";
      if (l.startsWith("|")) l = l.replace(/^\||\|$/g, "").split("|").map((c) => c.trim()).filter(Boolean).join(", ");
      return l
        .replace(/^#{1,6}\s+/, "")
        .replace(/^>\s?/, "")
        .replace(/^([-*+]|\d+[.)])\s+/, "")
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/https?:\/\/\S+/g, "")
        .replace(/`([^`]*)`/g, "$1")
        .replace(/(\*\*|__|~~)(.+?)\1/g, "$2")
        .replace(/(^|[\s(])[*_]([^*_\n]+)[*_](?=[\s).,;:!?]|$)/g, "$1$2");
    })
    .filter((l) => l.trim())
    .join("\n");
}

/** Where the said part of `text` may end now: after its last finished sentence, after what is
 *  `settled` (see `speakable`), or at its end once the reply is done. A sentence's end is
 *  followed by more text, so a half-written one (or a tool call still being written) is never
 *  sent. */
export function sayableUpTo(text: string, done: boolean, settled = 0): number {
  if (done) return text.length;
  let end = settled;
  for (const m of text.matchAll(/[.!?…:;](?=\s)|\n/g)) end = Math.max(end, m.index + m[0].length);
  return end;
}
