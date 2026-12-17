import { memo, type CSSProperties } from "react";

// Stable phases keep the leaves in flight when the transcript updates.
const sides = Array.from({ length: 2 }, (_, side) =>
  Array.from({ length: 18 }, (_, index) => {
    const i = index + side * 18;
    return {
      left: `${5 + (i * 55.62) % 88}%`,
      top: `${(i * 37.28) % 85 - 9}%`,
      width: `${5 + (i * 5) % 9}px`,
      animationDuration: `${8 + (i * 3.7) % 8}s`,
      animationDelay: `-${1 + i * 2.91}s`,
      "--drift": `${18 + (i * 31) % 55}px`,
      "--tilt": `${(i * 137) % 360}deg`,
    } as CSSProperties;
  }),
);

export const InkLeaves = memo(function InkLeaves() {
  return (
    <div className="ink-leaves" aria-hidden>
      {sides.map((leaves, side) => (
        <div key={side}>
          {leaves.map((style, i) => <i key={i} style={style} />)}
        </div>
      ))}
    </div>
  );
});
