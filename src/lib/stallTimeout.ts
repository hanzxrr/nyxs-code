import type { LanguageModelV3, LanguageModelV3StreamPart } from "@ai-sdk/provider";

/** The error a stalled stream ends with; its text is what `isTransientStreamError` retries. */
export function stallError(ms: number): DOMException {
  return new DOMException(`Chunk timeout of ${ms}ms exceeded`, "TimeoutError");
}

/**
 * The model, with each stream it opens failing once the provider sends nothing for `ms`.
 *
 * The SDK's own `timeout.chunkMs` can't be used: its clock also runs while the step's tools
 * execute, and its abort reaches them, so a build or test run longer than the limit ended the
 * turn ("Chunk timeout of 120000ms exceeded" after "Ran 2 commands"). Here the clock only runs
 * while a read waits on the provider: tools, hooks and a slow reader downstream don't count.
 */
export function withStallTimeout<M extends LanguageModelV3>(model: M, ms: number): M {
  const doStream: LanguageModelV3["doStream"] = async (options) => {
    const stop = new AbortController();
    const outer = options.abortSignal;
    if (outer?.aborted) stop.abort(outer.reason);
    else outer?.addEventListener("abort", () => stop.abort(outer.reason), { once: true });
    const result = await model.doStream({ ...options, abortSignal: stop.signal });
    const reader = result.stream.getReader();
    const stream = new ReadableStream<LanguageModelV3StreamPart>({
      async pull(out) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const stalled = new Promise<"stalled">((resolve) => {
          timer = setTimeout(() => resolve("stalled"), ms);
        });
        try {
          const next = await Promise.race([reader.read(), stalled]);
          if (next === "stalled") {
            const error = stallError(ms);
            out.enqueue({ type: "error", error });
            out.close();
            // The request still open upstream is dropped, so the provider stops generating.
            stop.abort(error);
            reader.cancel(error).catch(() => {});
          } else if (next.done) {
            out.close();
          } else {
            out.enqueue(next.value);
          }
        } catch (err) {
          out.error(err);
        } finally {
          clearTimeout(timer);
        }
      },
      cancel(reason) {
        return reader.cancel(reason);
      },
    });
    return { ...result, stream };
  };
  // A proxy rather than a copy: providers keep state behind getters and private fields, so
  // everything else is read from, and called on, the model itself.
  return new Proxy(model, {
    get(target, prop) {
      if (prop === "doStream") return doStream;
      const value: unknown = Reflect.get(target, prop, target);
      return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(target) : value;
    },
  });
}
