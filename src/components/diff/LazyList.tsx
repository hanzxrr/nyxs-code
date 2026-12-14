import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { stretches } from "./stretches";

/** Draws its children once it comes near the view; until then it holds their height. */
function Stretch({ height, wanted, root, children }: { height: number; wanted: boolean; root: React.RefObject<HTMLElement | null>; children: () => ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (near || !el) return;
    const io = new IntersectionObserver(
      (entries) => { if (entries.some((e) => e.isIntersecting)) setNear(true); },
      { root: root.current, rootMargin: "1200px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [near, root]);
  const drawn = near || wanted;
  return (
    <div ref={ref} style={drawn ? undefined : { height }}>
      {drawn ? children() : null}
    </div>
  );
}

/** A list of any length. `height` says about how tall an item is before it's drawn, and `wanted`
 *  is the item to draw wherever it is, to go to it. */
export function LazyList<T>({ items, keyOf, height, wanted, root, children }: {
  items: T[];
  keyOf: (item: T) => string;
  height: (item: T) => number;
  wanted: string | null;
  root: React.RefObject<HTMLElement | null>;
  children: (item: T) => ReactNode;
}) {
  const parts = useMemo(() => stretches(items, keyOf), [items, keyOf]);
  if (parts.length < 2) return items.map(children);
  return parts.map((part) => (
    <Stretch
      key={part.key}
      root={root}
      height={part.items.reduce((h, item) => h + height(item), 0)}
      wanted={wanted !== null && part.items.some((item) => keyOf(item) === wanted)}
    >
      {() => part.items.map(children)}
    </Stretch>
  ));
}
