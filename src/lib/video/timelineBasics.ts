// The timeline helpers the app's start needs (the chat's video selection chips and comments).
// timelineSchema.ts has them too, but it can't import from here (it stays dependency-free, a
// byte copy of the template's engine/schema.ts), and its module-level easing curves keep all of
// it in the start bundle when anything imports it. timelineBasics.test.ts keeps both the same.

/** First frame after the clip (exclusive end). */
export function clipEnd(clip: { from: number; durationInFrames: number }): number {
  return clip.from + clip.durationInFrames;
}

/** Random id like "clip-k3j9x2ab". The alphabet keeps it valid as a Remotion composition id. */
export function newId(prefix: string): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = new Uint8Array(10);
  const c = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (c?.getRandomValues) c.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  let out = "";
  for (const b of bytes) out += alphabet[b % alphabet.length];
  return `${prefix}-${out}`;
}
