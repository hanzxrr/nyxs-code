// The canvas's handle cursors: they turn with the object.

const RESIZE = ["ew-resize", "nwse-resize", "ns-resize", "nesw-resize"] as const;

/** The resize cursor of a handle ("n", "se"…) on an object turned `deg` degrees. */
export function resizeCursor(handle: string, deg = 0): string {
  const dx = handle.includes("w") ? -1 : handle.includes("e") ? 1 : 0;
  const dy = handle.includes("n") ? -1 : handle.includes("s") ? 1 : 0;
  const i = ((Math.round((Math.atan2(dy, dx) + (deg * Math.PI) / 180) / (Math.PI / 4)) % 4) + 4) % 4;
  return RESIZE[i] ?? "ew-resize";
}

const CORNER_TURN: Record<string, number> = { ne: 0, se: 90, sw: 180, nw: 270 };
// The rotate cursor, an arc arrow: a white line under a black one, 24 px, its hotspot in the middle.
const ARC =
  "%20d=%27M%204.5%2010.7%20L%205.4%2010.4%20A%206.5%206.5%200%200%201%2013.6%2018.6%20L%2013.3%2019.5%20M%206.3%207.8%20L%204.5%2010.7%20L%207.7%2012.0%20M%2012.0%2016.3%20L%2013.3%2019.5%20L%2016.2%2017.7%27";
const HEAD = "%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20width=%2724%27%20height=%2724%27%20viewBox=%270%200%2024%2024%27%3E%3Cg%20transform=%27rotate%28";
const TAIL =
  "%2012%2012%29%27%20fill=%27none%27%20stroke-linecap=%27round%27%20stroke-linejoin=%27round%27%3E" +
  `%3Cpath${ARC}%20stroke=%27white%27%20stroke-width=%273.5%27/%3E` +
  `%3Cpath${ARC}%20stroke=%27black%27%20stroke-width=%271.5%27/%3E` +
  "%3C/g%3E%3C/svg%3E";

/** The rotate cursor beside a corner ("ne", "se", "sw", "nw") of an object turned `deg` degrees. */
export function rotateCursor(corner: string, deg = 0): string {
  const turn = Math.round((CORNER_TURN[corner] ?? 0) + deg);
  return `url("data:image/svg+xml,${HEAD}${turn}${TAIL}") 12 12, grab`;
}
