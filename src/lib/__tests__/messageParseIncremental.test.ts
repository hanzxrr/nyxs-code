import { describe, it, expect } from "vitest";
import { parseMessage } from "@/components/message/parse";

/** Streams `text` a few characters at a time through the cached parse and checks every step
 *  against a parse from scratch. */
function streamAndCompare(text: string, key: string, step = 3) {
  for (let n = 1; n <= text.length; n += step) {
    const part = text.slice(0, n);
    expect(parseMessage(part, key)).toEqual(parseMessage(part));
  }
  expect(parseMessage(text, key)).toEqual(parseMessage(text));
}

describe("parseMessage while a reply streams", () => {
  it("gives the same segments as a full parse at every step", () => {
    streamAndCompare(
      "Voy a mirar.\n⟦TOOL⟧t1⟦SEP⟧Read⟦SEP⟧src/a.ts⟦/TOOL⟧⟦TOOLEND⟧t1⟦SEP⟧ok⟦/TOOLEND⟧Listo:\n```ts\nconst a = 1;\n```\n" +
        "Ahora ⟦REASONING⟧r1⟦/REASONING⟧más texto <think>oculto</think> visible.\n⟦TODO⟧\n````md\n```js\nx\n```\n````\nFin.",
      "m1",
    );
  });

  it("follows a fence that only closes later, and one that grows a backtick", () => {
    streamAndCompare("Antes ```js\nuno\n⟦TOOL⟧t2⟦SEP⟧Bash⟦SEP⟧ls⟦/TOOL⟧\n``` después ```` y ```\nfin\n````", "m2", 1);
  });

  it("starts over when the text no longer begins as before", () => {
    parseMessage("Hola ⟦TODO⟧ mundo", "m3");
    expect(parseMessage("Otra cosa ⟦PLAN⟧", "m3")).toEqual(parseMessage("Otra cosa ⟦PLAN⟧"));
  });
});
