import { useInsertionEffect, useMemo, useRef, useState } from "react";

/** Functions that keep their identity across renders and always run the latest version of
 *  `handlers`. A component that builds its handlers inline (App) passes these to memoized
 *  children, so a re-render (a streaming tick) doesn't re-render them for new arrows alone.
 *  The keys are read once: every render must pass the same ones. Don't call them during
 *  render: until the commit they run the previous render's version. */
export function useStableHandlers<T extends { [K in keyof T]: (...args: never[]) => unknown }>(handlers: T): T {
  const latest = useRef(handlers);
  // Before any layout effect, so a child's effect never reaches an older closure.
  useInsertionEffect(() => {
    latest.current = handlers;
  });
  const [stable] = useState(() => {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(handlers)) {
      out[key] = (...args: unknown[]) => (latest.current[key as keyof T] as unknown as (...a: unknown[]) => unknown)(...args);
    }
    return out as T;
  });
  return stable;
}

/** `value` with the same identity while its JSON doesn't change: for plain data (ids, titles,
 *  usage totals) derived anew on every render but rarely different. */
export function useJsonStable<T>(value: T): T {
  const key = JSON.stringify(value);
  return useMemo(() => (key === undefined ? undefined : JSON.parse(key)) as T, [key]);
}

/** A set with the same identity while its members don't change. */
export function useStableSet(ids: Iterable<string>): ReadonlySet<string> {
  const key = [...new Set(ids)].sort().join("\n");
  return useMemo(() => new Set(key ? key.split("\n") : []), [key]);
}
