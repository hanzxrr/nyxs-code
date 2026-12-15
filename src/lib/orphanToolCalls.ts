import type { ModelMessage } from "ai";

/** What the model reads for a call of its own that never ran. */
export const TOOL_CALL_NOT_RUN =
  "This call never ran: the reply stopped (it hit the output token limit, or was cut off) before the call was complete, so it did nothing and no file was changed. " +
  "If it is still needed, make it again in smaller pieces: split a large file into several files, or write a short first version with Write and add to it with Edit.";

/** Finish reasons after which the AI SDK runs the step's tool calls (`isToolExecutionAllowedFinishReason`).
 *  After any other (`length`, `content-filter`, `error`, `other`) it keeps the calls in the
 *  response's messages but runs none of them. */
export function runsToolCalls(finishReason: string | undefined): boolean {
  return finishReason === "stop" || finishReason === "tool-calls";
}

type Part = { type?: string; toolCallId?: string; toolName?: string; providerExecuted?: boolean };

const partsOf = (m: ModelMessage): Part[] => (Array.isArray(m.content) ? (m.content as Part[]) : []);

/**
 * `messages` with every tool call answered and every tool result tied to a call. A step cut by
 * the output limit leaves its calls without results, and providers then refuse the whole history
 * ("Tool result is missing for tool call …"), on every later turn. Each such call gets a result
 * saying it never ran, right after its assistant message; results with no call are dropped.
 * Returns `messages` itself when nothing needed it.
 */
export function closeOrphanToolCalls(messages: ModelMessage[], note = TOOL_CALL_NOT_RUN): ModelMessage[] {
  const calls = new Set<string>();
  const ownCalls = new Set<string>();
  const results = new Set<string>();
  for (const m of messages) {
    for (const p of partsOf(m)) {
      if (!p?.toolCallId) continue;
      if (p.type === "tool-call" && m.role === "assistant") {
        calls.add(p.toolCallId);
        if (!p.providerExecuted) ownCalls.add(p.toolCallId);
      } else if (p.type === "tool-result") results.add(p.toolCallId);
    }
  }
  const strayResult = [...results].some((id) => !calls.has(id));
  const missing = [...ownCalls].some((id) => !results.has(id));
  if (!strayResult && !missing) return messages;

  const out: ModelMessage[] = [];
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    if (m.role === "tool") {
      const kept = partsOf(m).filter((p) => p?.type !== "tool-result" || !p.toolCallId || calls.has(p.toolCallId));
      if (kept.length) out.push(kept.length === partsOf(m).length ? m : ({ ...m, content: kept } as ModelMessage));
      continue;
    }
    out.push(m);
    if (m.role !== "assistant") continue;
    // Calls the provider ran itself (Anthropic's server tools) carry their result in the same message.
    const unanswered = partsOf(m).filter(
      (p) => p?.type === "tool-call" && p.toolCallId && !p.providerExecuted && !results.has(p.toolCallId),
    );
    if (!unanswered.length) continue;
    const filler = unanswered.map((p) => ({
      type: "tool-result" as const,
      toolCallId: p.toolCallId!,
      toolName: p.toolName ?? "",
      output: { type: "error-text" as const, value: note },
    }));
    for (const p of unanswered) results.add(p.toolCallId!);
    const next = messages[i + 1];
    if (next?.role === "tool") {
      // The step's other results follow: the filler joins them, so the calls stay answered in one message.
      const kept = partsOf(next).filter((p) => p?.type !== "tool-result" || !p.toolCallId || calls.has(p.toolCallId));
      out.push({ ...next, content: [...kept, ...filler] } as ModelMessage);
      i++;
    } else {
      out.push({ role: "tool", content: filler } as ModelMessage);
    }
  }
  return out;
}
