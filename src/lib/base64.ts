// Base64 for bytes the app saves or sends. WebView2 has `toBase64`/`fromBase64` (4 MB in about
// 1 ms); WebKitGTK and older WKWebView may not, and there a 4 MB file through String.fromCharCode
// took about 100 ms of the window's thread. The fallback goes a chunk at a time, a multiple of
// 3 bytes so the pieces join without padding, so no binary string of the whole file is built.

type WithBase64 = Uint8Array & { toBase64?: () => string };
type Base64Ctor = typeof Uint8Array & { fromBase64?: (s: string) => Uint8Array };

const CHUNK = 0x7ffe;

/** The bytes as standard base64 (with padding). */
export function bytesToBase64(bytes: Uint8Array): string {
  const native = (bytes as WithBase64).toBase64;
  if (typeof native === "function") return native.call(bytes);
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += CHUNK) parts.push(btoa(String.fromCharCode(...bytes.subarray(i, i + CHUNK))));
  return parts.join("");
}

/** The bytes of standard base64. Throws on text that isn't base64. */
export function base64ToBytes(b64: string): Uint8Array {
  const native = (Uint8Array as Base64Ctor).fromBase64;
  if (typeof native === "function") return native(b64);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
