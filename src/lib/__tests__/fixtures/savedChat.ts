/** What `saveChatFile` sends with `nyxs_save_chat`: the chat's JSON as the raw body and its id in
 *  the `x-chat-id` header. */
export function savedChat(args: unknown, options?: { headers?: unknown }): { id: string; json: string } {
  const headers = (options?.headers ?? {}) as Record<string, string>;
  return { id: String(headers["x-chat-id"]), json: new TextDecoder().decode(args as Uint8Array) };
}
