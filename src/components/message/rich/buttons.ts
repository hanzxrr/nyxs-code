/** The text buttons inside the chat's cards. */
const BASE =
  "inline-flex h-7 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[6px] px-3 text-[13px] font-medium transition-colors disabled:pointer-events-none disabled:opacity-40";

export const PRIMARY = `${BASE} bg-text-100 text-bg-0 hover:opacity-90`;
export const SECONDARY = `${BASE} border border-bg-300 text-text-200 hover:bg-bg-200`;
export const QUIET = `${BASE} text-text-400 hover:bg-bg-200 hover:text-text-100`;
/** A numbered circle: a step, to go to or to cross off. */
export const ROUND = "grid h-7 w-7 shrink-0 place-items-center rounded-full text-[13px] font-medium tabular-nums transition-colors";
/** A tab of a card: a day, a version. */
export const TAB = "shrink-0 whitespace-nowrap rounded-[6px] px-2.5 py-1 text-[13px] font-medium transition-colors";
export const TAB_ON = "bg-bg-200 text-text-100";
export const TAB_OFF = "text-text-400 hover:bg-bg-200 hover:text-text-200";
