// The Recents list's empty state: a centred grey line and, under it, a faint pixel drawing of a
// night sky (a crescent moon and a few stars, for Nyx). The drawing is built from 20-unit blocks
// in three textures (solid, 1-unit checkerboard and sparse dots) on a 150×140 grid drawn at 0.55.

type Block = readonly [x: number, y: number, w: number, h: number];

// The crescent and the plus-shaped star, filled solid.
const SOLID: Block[] = [
  [50, 20, 30, 20],
  [30, 40, 30, 20],
  [20, 60, 30, 20],
  [30, 80, 30, 20],
  [50, 100, 30, 20],
  [110, 10, 10, 30],
  [100, 20, 30, 10],
  [130, 120, 10, 10],
];
// The moon's glow and a dimmer star, as a checkerboard.
const CHECKER: Block[] = [
  [80, 20, 10, 20],
  [10, 60, 10, 20],
  [80, 100, 10, 20],
  [120, 70, 20, 20],
];
// The faintest stars, every other pixel on both axes.
const DOTS: Block[] = [
  [90, 50, 20, 20],
  [0, 110, 20, 20],
  [100, 110, 20, 20],
];

function pixels(blocks: Block[], on: (row: number, col: number) => boolean): string {
  let d = "";
  for (const [x, y, w, h] of blocks)
    for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) if (on(r, c)) d += `M${x + c} ${y + r}h1v1h-1z`;
  return d;
}

const PATH =
  SOLID.map(([x, y, w, h]) => `M${x} ${y}h${w}v${h}h${-w}z`).join("") +
  pixels(CHECKER, (r, c) => (r + c) % 2 === 0) +
  pixels(DOTS, (r, c) => r % 2 === 0 && c % 2 === 0);

const SCALE = 0.55;

export function RecentsEmptyState({ label }: { label: string }) {
  return (
    <div data-testid="recents-empty" className="flex min-h-[200px] select-none flex-col items-center gap-4 px-4 pt-10 text-center">
      <p className="text-[13px] leading-[17px] text-text-300">{label}</p>
      <div aria-hidden>
        <svg width={150 * SCALE} height={140 * SCALE} viewBox="0 0 150 140" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d={PATH} className="fill-bg-200 dark:fill-bg-300" />
        </svg>
      </div>
    </div>
  );
}
