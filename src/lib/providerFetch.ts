export function replayResponse(res: Response, bodyText: string, status = res.status, statusText = res.statusText): Response {
  const headers = new Headers(res.headers);
  headers.delete("content-encoding");
  headers.delete("content-length");
  return new Response(bodyText, { status, statusText, headers });
}

export function withUsageAccounting(base: typeof fetch): typeof fetch {
  return (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    if (init?.body && typeof init.body === "string") {
      try {
        const obj = JSON.parse(init.body) as Record<string, unknown>;
        if (obj && typeof obj === "object" && !("usage" in obj)) {
          obj.usage = { include: true };
          init = { ...init, body: JSON.stringify(obj) };
        }
      } catch {
        // Non-JSON body — send as-is.
      }
    }
    return base(input, init);
  }) as typeof fetch;
}

/** Gateways that pass Anthropic's `cache_control` on a message's content parts through to Claude.
 *  Without it Claude reached through them re-reads the whole prompt on every step. */
const CACHE_CONTROL_GATEWAYS = new Set(["openrouter", "vercel", "zen"]);

/** Claude served through an OpenAI-compatible gateway that takes `cache_control`. */
export function claudeViaGateway(providerId: string, apiModel: string): boolean {
  return CACHE_CONTROL_GATEWAYS.has(providerId) && /claude/i.test(apiModel);
}

type ChatMessage = { role?: string; content?: unknown; cache_control?: unknown };

/** The OpenAI-compatible SDK writes a breakpoint's `cache_control` on the message (from
 *  `providerOptions.openaiCompatible`); the gateways read it on a content part, as Anthropic
 *  does. Moves it onto the message's last part, turning text content into one part. A message
 *  with no content to hold it (an assistant's bare tool calls) keeps it where it is. */
export function cacheControlOnContent(body: Record<string, unknown>): boolean {
  const messages = body.messages;
  if (!Array.isArray(messages)) return false;
  let moved = false;
  for (const m of messages as ChatMessage[]) {
    if (!m || typeof m !== "object" || m.cache_control === undefined) continue;
    const mark = m.cache_control;
    if (typeof m.content === "string" && m.content) {
      m.content = [{ type: "text", text: m.content, cache_control: mark }];
    } else if (Array.isArray(m.content) && m.content.length) {
      const last = m.content[m.content.length - 1] as Record<string, unknown>;
      m.content[m.content.length - 1] = { ...last, cache_control: mark };
    } else continue;
    delete m.cache_control;
    moved = true;
  }
  return moved;
}

export function withCacheControlOnContent(base: typeof fetch): typeof fetch {
  return (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    if (typeof init?.body === "string" && init.body.includes('"cache_control"')) {
      try {
        const obj = JSON.parse(init.body) as Record<string, unknown>;
        if (cacheControlOnContent(obj)) init = { ...init, body: JSON.stringify(obj) };
      } catch {
        // Non-JSON body — send as-is.
      }
    }
    return base(input, init);
  }) as typeof fetch;
}

/** Whether an OpenAI-compatible endpoint is OpenRouter, by provider id or by its URL. */
export function isOpenRouter(providerId: string, baseURL: string): boolean {
  return /openrouter/i.test(providerId) || /openrouter/i.test(baseURL);
}

/**
 * OpenRouter's app attribution: with these headers its requests count for Nyxs on
 * openrouter.ai/apps and in the model rankings. `HTTP-Referer` is the one that creates the app
 * entry; the title alone does nothing. Only the app's own name and site go out, nothing about
 * the user.
 */
export function openRouterAppHeaders(providerId: string, baseURL: string): Record<string, string> | undefined {
  if (!isOpenRouter(providerId, baseURL)) return undefined;
  return {
    "HTTP-Referer": "https://nyxs.dev",
    "X-OpenRouter-Title": "Nyxs",
    "X-OpenRouter-Categories": "programming-app",
  };
}

const PARALLEL_TOOL_ERROR_RE =
  /only supports? single tool.?calls?|single tool.?calls? at once|parallel[_ ]tool[_ ]calls?/i;

export const serialToolCallProviders = new Set<string>();

function dumpPayload(obj: Record<string, unknown>): void {
  try {
    const w = typeof window !== "undefined" ? (window as unknown as Record<string, unknown>) : null;
    if (!w || (w.localStorage as Storage | undefined)?.getItem("NYXS_DUMP") !== "1") return;
    const msgs = Array.isArray(obj.messages) ? (obj.messages as { role?: string; content?: unknown }[]) : [];
    const sys = msgs
      .filter((m) => m?.role === "system" && typeof m.content === "string")
      .map((m) => m.content as string)
      .join("\n\n");
    w.__nyxsPayload = obj;
    w.__nyxsSystem = sys;
    w.__nyxsTools = obj.tools ?? [];
    console.info(
      "[NYXS_DUMP] payload capturado. Copia con:\n  copy(__nyxsSystem)  → system prompt exacto\n  copy(JSON.stringify(__nyxsTools, null, 2))  → tools exactas",
    );
  } catch {
    /* capture is best-effort */
  }
}

export function withSingleToolCalls(base: typeof fetch, providerId: string): typeof fetch {
  return (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    if (!init?.body || typeof init.body !== "string") return base(input, init);

    let obj: Record<string, unknown>;
    try {
      obj = JSON.parse(init.body) as Record<string, unknown>;
    } catch {
      return base(input, init);
    }
    dumpPayload(obj);

    const hasTools = Array.isArray(obj.tools) && (obj.tools as unknown[]).length > 0;
    if (!obj || typeof obj !== "object" || !hasTools || "parallel_tool_calls" in obj) {
      return base(input, init);
    }

    const serialInit = () => ({ ...init, body: JSON.stringify({ ...obj, parallel_tool_calls: false }) });
    if (serialToolCallProviders.has(providerId)) return base(input, serialInit());

    const res = await base(input, init);
    if (res.ok || res.status >= 500) return res;

    let bodyText: string;
    try {
      bodyText = await res.text();
    } catch {
      return res;
    }
    if (!PARALLEL_TOOL_ERROR_RE.test(bodyText)) {
      return replayResponse(res, bodyText);
    }
    serialToolCallProviders.add(providerId);
    return base(input, serialInit());
  }) as typeof fetch;
}

const FATAL_API_ERROR_RE =
  /insufficient balance|no resource package|please recharge|out of (?:credit|credits|balance)|exceeded your current quota|check your plan and billing|billing details|payment required|余额不足|账户余额|欠费/i;

export function withFatalErrorShortCircuit(base: typeof fetch): typeof fetch {
  return (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const res = await base(input, init);
    if (res.ok || (res.status !== 429 && res.status < 500)) return res;
    let bodyText: string;
    try {
      bodyText = await res.text();
    } catch {
      return res;
    }
    if (!FATAL_API_ERROR_RE.test(bodyText)) {
      return replayResponse(res, bodyText);
    }
    return replayResponse(res, bodyText, 402, "Payment Required");
  }) as typeof fetch;
}

const NATIVE_TOOL_SEARCH_ERROR_RE = /tool_search|defer_loading|tool_reference/i;

export const nativeToolSearchUnsupported = new Set<string>();

export function stripNativeToolSearch(body: Record<string, unknown>): Record<string, unknown> | null {
  if (!Array.isArray(body.tools)) return null;
  const tools = (body.tools as Record<string, unknown>[])
    .filter((t) => !String(t.type ?? "").startsWith("tool_search_tool"))
    .map((t) => {
      if (!("defer_loading" in t)) return t;
      const copy = { ...t };
      delete copy.defer_loading;
      return copy;
    });
  return { ...body, tools };
}

export function withNativeToolSearchFallback(base: typeof fetch, modelKey: string): typeof fetch {
  return (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    if (!init?.body || typeof init.body !== "string" || !init.body.includes("defer_loading")) return base(input, init);
    let obj: Record<string, unknown>;
    try {
      obj = JSON.parse(init.body) as Record<string, unknown>;
    } catch {
      return base(input, init);
    }
    const stripped = () => {
      const s = stripNativeToolSearch(obj);
      return s ? { ...init, body: JSON.stringify(s) } : init;
    };
    if (nativeToolSearchUnsupported.has(modelKey)) return base(input, stripped());
    const res = await base(input, init);
    if (res.ok || res.status !== 400) return res;
    let bodyText: string;
    try {
      bodyText = await res.text();
    } catch {
      return res;
    }
    if (!NATIVE_TOOL_SEARCH_ERROR_RE.test(bodyText)) {
      return replayResponse(res, bodyText);
    }
    nativeToolSearchUnsupported.add(modelKey);
    return base(input, stripped());
  }) as typeof fetch;
}
