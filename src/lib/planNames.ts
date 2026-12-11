/** A subscription's name as its maker shows it today. Claude's CLI still reports the two upper
 *  tiers as "max" and tells them apart by the tier: `max_5x` is Max and `max_20x` is Ultra.
 *  Other names (Codex's "plus", "pro"…) are capitalized as they come. */
export function planName(subscription: string | null | undefined, tier?: string | null): string {
  const sub = (subscription ?? "").trim().toLowerCase();
  const t = (tier ?? "").toLowerCase();
  if (!sub) return "";
  if (sub === "ultra" || (sub === "max" && t.includes("20x"))) return "Ultra";
  if (sub === "max") return "Max";
  return sub.charAt(0).toUpperCase() + sub.slice(1);
}
