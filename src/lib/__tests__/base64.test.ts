import { afterEach, describe, expect, it } from "vitest";
import { base64ToBytes, bytesToBase64 } from "@/lib/base64";

const proto = Uint8Array.prototype as Uint8Array & { toBase64?: () => string };
const ctor = Uint8Array as typeof Uint8Array & { fromBase64?: (s: string) => Uint8Array };

describe("base64", () => {
  afterEach(() => {
    delete proto.toBase64;
    delete ctor.fromBase64;
  });

  it("encodes and decodes in chunks where the engine has no toBase64", () => {
    expect(proto.toBase64).toBeUndefined();
    for (const length of [0, 1, 2, 3, 0x7ffe, 0x7fff, 100_003]) {
      const bytes = new Uint8Array(length).map((_, i) => (i * 31) % 256);
      const b64 = bytesToBase64(bytes);
      expect(b64).toBe(Buffer.from(bytes).toString("base64"));
      expect(base64ToBytes(b64)).toEqual(bytes);
    }
  });

  it("uses the engine's own where it has them", () => {
    proto.toBase64 = function (this: Uint8Array) {
      return `native:${this.length}`;
    };
    ctor.fromBase64 = () => new Uint8Array([7]);
    expect(bytesToBase64(new Uint8Array(5))).toBe("native:5");
    expect(base64ToBytes("AA==")).toEqual(new Uint8Array([7]));
  });
});
