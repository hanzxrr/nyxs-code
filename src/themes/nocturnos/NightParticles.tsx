import { memo, type CSSProperties } from "react";

// Stable positions and phases keep the particles moving through streamed updates.
const banks = [0, 1].map((side) =>
  Array.from({ length: 24 }, (_, index) => {
    const n = index + side * 24;
    return {
      left: `${3 + (n * 37.17) % 91}%`,
      top: `${4 + (n * 61.8) % 95}%`,
      width: `${1.4 + (n * 1.37) % 2.5}px`,
      animationDelay: `-${1 + n * 2.43}s`,
      animationDuration: `${6 + (n * 3.41) % 7}s`,
      "--drift": `${(n * 19) % 82 - 41}px`,
    } as CSSProperties;
  }),
);

export const NightParticles = memo(function NightParticles() {
  return (
    <div className="night-particles" aria-hidden>
      {banks.map((bank, side) => (
        <div key={side}>{bank.map((style, index) => <i key={index} style={style} />)}</div>
      ))}
    </div>
  );
});
