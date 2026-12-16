import type { ChatMessage } from "@/components/Message";
import type { ChatTurn } from "@/lib/ai";
import { stripToolMarkers } from "@/lib/chatMessages";
import { getContinuationMessage } from "@/lib/compact";
import { withDocuments, withPasted } from "@/lib/fileAttachments";
import { pickedElementsOf, withElementShots, withPickedElements } from "@/lib/pickedElement";
import { withVideoSelection } from "@/lib/video/editorSelection";
import { modelHistoryImageKeep, withoutOldToolImages } from "@/lib/toolImageHistory";
import { VOICE_REQUEST_NOTE, VOICE_TURN_NOTE } from "@/lib/claudeVoice/speech";

const REASONING_MARKER = /⟦REASONING⟧[\s\S]*?⟦\/REASONING⟧/g;

export interface ChatHistory {
  history: ChatTurn[];
  /** Where the summary ends, for a compaction during the turn to build on. */
  compaction: { upTo: number; hadSummary: boolean };
  /** The saved summary pointed past the end of the chat (messages were removed), so it was
   *  dropped; the chat should forget it too. */
  summaryDropped: boolean;
}

/** What the model receives of a chat: its summary, if any, then every message after it, with
 *  pasted text, picked page elements and documents folded into the user messages. */
export function chatHistory(messages: ChatMessage[], summary = "", compactedUpTo = 0): ChatHistory {
  const summaryDropped = compactedUpTo > messages.length;
  if (summaryDropped) {
    summary = "";
    compactedUpTo = 0;
  }
  const history: ChatTurn[] = [];
  if (summary) history.push({ role: "user", content: getContinuationMessage(summary) });
  // Only the latest tool screenshots: the older ones (a few hundred KB each) went to the model on
  // every turn until the context ran short. They go in batches, so the cached prefix holds.
  const kept = withoutOldToolImages(messages, modelHistoryImageKeep(messages)).slice(compactedUpTo);
  const latest = kept[kept.length - 1];
  for (const m of kept) {
    // A notice only for the user (a goal met): nothing for the model.
    if (m.notice && !m.content.trim()) continue;
    if (m.role === "assistant" && m.responseMessages?.length) {
      history.push({ role: "assistant", content: m.content, messages: m.responseMessages });
    } else if (m.role === "assistant") {
      // A reply without the model's own messages (an agent CLI's, or one that failed before any
      // step was kept): its text, without the markers that place the chat's cards.
      history.push({ role: "assistant", content: stripToolMarkers(m.content.replace(REASONING_MARKER, "")), images: m.images });
    } else {
      let content = m.role === "user" ? withPasted(m.content, m.pasted) : m.content;
      const elements = m.role === "user" ? pickedElementsOf(m) : [];
      content = withPickedElements(content, elements);
      if (m.role === "user") content = withVideoSelection(withDocuments(content, m.documents), m.video);
      // Said in a voice call: the reply is read aloud as it is written.
      if (m.role === "user" && m.voice && m === latest) content += VOICE_TURN_NOTE;
      // Handed over by Claude's voice in a call: the voice tells the user the reply.
      if (m.role === "user" && m.voiceRequest && m === latest) content += VOICE_REQUEST_NOTE;
      history.push({ role: m.role, content, images: m.role === "user" ? withElementShots(m.images, elements) : m.images });
    }
  }
  return { history, compaction: { upTo: compactedUpTo, hadSummary: Boolean(summary) }, summaryDropped };
}
