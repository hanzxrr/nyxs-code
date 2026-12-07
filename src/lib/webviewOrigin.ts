/**
 * Why a request has to say `Origin: ""` to leave without an origin: Tauri's HTTP plugin adds the
 * webview's origin (`http://tauri.localhost`) to every request it sends, and a server that guards
 * against DNS rebinding (vidIQ's MCP server) answers 403 "Invalid Origin". Nyxs is a native
 * client, so it never needed one. With the plugin's `unsafe-headers` feature (enabled in
 * src-tauri/Cargo.toml) an empty value removes the header instead of sending it (see
 * `tauri-plugin-http`'s commands.rs); a browser's fetch drops it on its own, so the same code
 * works outside Tauri.
 *
 * An `Origin` the caller set itself is kept: a local MCP server may ask for a concrete one.
 */
export function withoutWebviewOrigin(init: RequestInit = {}): RequestInit {
  const headers = new Headers(init.headers);
  if (!headers.has("Origin")) headers.set("Origin", "");
  return { ...init, headers };
}