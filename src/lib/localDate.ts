const two = (n: number) => String(n).padStart(2, "0");

/** The day where the user is, as YYYY-MM-DD. `toISOString` gives UTC's: in the evening in America it
 *  told the model it was tomorrow already. */
export function localDate(at: Date | number = Date.now()): string {
  const d = new Date(at);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/** A moment where the user is, as YYYY-MM-DD HH:MM, for the lists agents read beside that day. */
export function localDateTime(at: Date | number): string {
  const d = new Date(at);
  return `${localDate(d)} ${two(d.getHours())}:${two(d.getMinutes())}`;
}
