// What goes on a house's front and how much room each piece gets. Pure: no React, no three.

/** Widest shutter, and the gap kept from the window's glass. */
export const SHUTTER = 0.36;
export const SHUTTER_GAP = 0.12;

/**
 * The width of the left and right shutter of each window in a row, on a wall `wallHalf` each side of the middle.
 * `row` has the windows (centre `x`, glass `half` wide each side) and what else is on the wall at that height (a
 * door's frame, `shutters: false`). The room between two of them is shared, so no two shutters lie in one plane
 * (they flickered, one and the other drawn by turns) and none hangs past the corner. 0: none.
 */
export function shutterWidths(row: readonly { x: number; half: number; shutters?: boolean }[], wallHalf: number): [number, number][] {
  const room = (i: number, k: -1 | 1) => {
    const me = row[i];
    const mine = me.half + SHUTTER_GAP;
    let free = wallHalf - 0.05 - (k * me.x + mine);
    for (const [j, o] of row.entries()) {
      const gap = (o.x - me.x) * k;
      if (j === i || gap <= 1e-6) continue;
      const theirs = o.shutters === false ? o.half : o.half + SHUTTER_GAP;
      // Shared with another window's shutter; all of it up to a door's frame.
      const between = gap - mine - theirs;
      free = Math.min(free, o.shutters === false ? between - 0.02 : between / 2 - 0.02);
    }
    const w = Math.min(SHUTTER, free);
    return w >= 0.16 ? w : 0;
  };
  return row.map((o, i) => (o.shutters === false ? [0, 0] : [room(i, -1), room(i, 1)]));
}
