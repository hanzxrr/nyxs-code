import type { CSSProperties } from "react";

// The inspector's own drawn icons, as the properties panel of the design editor draws them
// (16 px; a path with a width is stroked without scaling, one without is filled).

type Layer = string | { d: string; w: number };

const ICONS = {
  BorderWeight: { vb: 16, paths: [{ d: "M3.2 3H12.8", w: 1 }, { d: "M3.2 8H12.8", w: 1.5 }, { d: "M3.2 13H12.8", w: 2 }] },
  BorderSides: { vb: 16, paths: [{ d: "M5.327 2.655H10.673M5.327 13.345H10.673M2.655 5.328V10.673M13.345 5.328V10.673", w: 1 }] },
  CornerCurve: { vb: 16, paths: [{ d: "M3 14V9C3 5.686 5.686 3 9 3H14", w: 1 }] },
  BorderCorners: { vb: 16, paths: [{ d: "M2.739 5.826V4.739C2.739 3.634 3.634 2.739 4.739 2.739H5.826M10.174 2.739H11.261C12.366 2.739 13.261 3.634 13.261 4.739V5.826M13.261 10.174V11.261C13.261 12.366 12.366 13.261 11.261 13.261H10.174M5.826 13.261H4.739C3.634 13.261 2.739 12.366 2.739 11.261V10.174", w: 1 }] },
  Spacing: { vb: 16, paths: [{ d: "M2 4V3C2 2.448 2.448 2 3 2H4M12 2H13C13.552 2 14 2.448 14 3V4M14 12V13C14 13.552 13.552 14 13 14H12M2 12V13C2 13.552 2.448 14 3 14H4M7 2H9M7 14H9M2 7V9M14 7V9", w: 1 }, { d: "M6 5.6H10C10.221 5.6 10.4 5.779 10.4 6V10C10.4 10.221 10.221 10.4 10 10.4H6C5.779 10.4 5.6 10.221 5.6 10V6C5.6 5.779 5.779 5.6 6 5.6Z", w: 1 }] },
  StrokeSolid: { vb: 16, paths: [{ d: "M2 8H14", w: 1.5 }] },
  StrokeDashed: { vb: 16, paths: [{ d: "M1.5 8H4.5M6.5 8H9.5M11.5 8H14.5", w: 1.5 }] },
  StrokeDotted: { vb: 16, paths: [{ d: "M2 8H2.01M5 8H5.01M8 8H8.01M11 8H11.01M14 8H14.01", w: 1.5 }] },
  TableRows: { vb: 16, paths: [{ d: "M3.865 4H12.135M3.865 8H12.135M3.865 12H12.135", w: 1 }] },
  TableColumns: { vb: 16, paths: [{ d: "M4 3.865V12.135M8 3.865V12.135M12 3.865V12.135", w: 1 }] },
  FillSolid: { vb: 16, paths: ["M4.25 3H11.75C12.44 3 13 3.56 13 4.25V11.75C13 12.44 12.44 13 11.75 13H4.25C3.56 13 3 12.44 3 11.75V4.25C3 3.56 3.56 3 4.25 3Z"] },
  GradedFill: { vb: 16, paths: [{ d: "M4.25 3.5H11.75C12.164 3.5 12.5 3.836 12.5 4.25V11.75C12.5 12.164 12.164 12.5 11.75 12.5H4.25C3.836 12.5 3.5 12.164 3.5 11.75V4.25C3.5 3.836 3.836 3.5 4.25 3.5Z", w: 1 }, "M12 6V11.75C12 11.888 11.888 12 11.75 12H6L12 6Z", "M10.2 4L4 10.2V8.5L8.5 4H10.2Z"] },
  Angle: { vb: 16, paths: [{ d: "M3.5 8A4.5 4.5 0 0 1 12.5 8A4.5 4.5 0 0 1 3.5 8ZM8 8L11.2 4.8", w: 1 }] },
  BorderAtInside: { vb: 16, paths: [{ d: "M6.25 5.5H9.75Q10.5 5.5 10.5 6.25V9.75Q10.5 10.5 9.75 10.5H6.25Q5.5 10.5 5.5 9.75V6.25Q5.5 5.5 6.25 5.5Z", w: 1.5 }, { d: "M2.5 4.5V2.5H4.5M11.5 2.5H13.5V4.5M13.5 11.5V13.5H11.5M4.5 13.5H2.5V11.5", w: 1 }] },
  BorderAtCenter: { vb: 16, paths: [{ d: "M4 4H12V12H4Z", w: 1.5 }, "M2.25 2.25H5.75V5.75H2.25ZM10.25 2.25H13.75V5.75H10.25ZM10.25 10.25H13.75V13.75H10.25ZM2.25 10.25H5.75V13.75H2.25Z"] },
  BorderAtOutside: { vb: 16, paths: [{ d: "M4.25 2.75H11.75Q13.25 2.75 13.25 4.25V11.75Q13.25 13.25 11.75 13.25H4.25Q2.75 13.25 2.75 11.75V4.25Q2.75 2.75 4.25 2.75Z", w: 1.5 }, { d: "M5.5 7V5.5H7M9 5.5H10.5V7M10.5 9V10.5H9M7 10.5H5.5V9", w: 1 }] },
  Speaker: { vb: 20, paths: ["M3.5 6.5L5.143 6.5C5.374 6.5 5.598 6.42 5.776 6.274L10.183 2.668C10.411 2.485 10.756 2.533 10.919 2.78C10.969 2.854 11 2.947 11 3.055L11 16.945C11 17.238 10.74 17.473 10.448 17.444C10.359 17.435 10.268 17.401 10.183 17.332L5.776 13.726C5.598 13.58 5.374 13.5 5.143 13.5L3.5 13.5C2.948 13.5 2.5 13.053 2.5 12.5L2.5 7.5C2.5 6.948 2.948 6.5 3.5 6.5Z"] },
  SpeakerSlash: { vb: 20, paths: ["M2.634 7C2.549 7.147 2.5 7.318 2.5 7.5L2.5 12.5C2.5 13.053 2.948 13.5 3.5 13.5L5.143 13.5C5.374 13.5 5.598 13.58 5.776 13.726L10.183 17.332C10.51 17.599 11 17.367 11 16.945L11 15.5M7.334 5L10.183 2.668C10.51 2.401 11 2.633 11 3.055L11 8.5", "M2.5 3.5L15.5 16.5"] },
  Rect: { vb: 16, paths: [{ d: "M3.5 4.5h9a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1Z", w: 1 }] },
  Oval: { vb: 16, paths: [{ d: "M8 3a5 5 0 1 0 0 10a5 5 0 1 0 0-10Z", w: 1 }] },
} satisfies Record<string, { vb: number; paths: Layer[] }>;

export type PanelIconName = keyof typeof ICONS;

/** One of the panel's icons at 1em, in the current color. */
export function PanelIcon({ name, className = "h-4 w-4", style }: { name: PanelIconName; className?: string; style?: CSSProperties }) {
  const icon: { vb: number; paths: Layer[] } = ICONS[name];
  return (
    <svg viewBox={`0 0 ${icon.vb} ${icon.vb}`} className={className} style={style} fill="currentColor" fillRule="evenodd" stroke="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {icon.paths.map((p, i) => (typeof p === "string" ? <path key={i} d={p} /> : <path key={i} d={p.d} fill="none" stroke="currentColor" strokeWidth={p.w} vectorEffect="non-scaling-stroke" />))}
    </svg>
  );
}

const STROKE_ICON = { solid: "StrokeSolid", dashed: "StrokeDashed", dotted: "StrokeDotted" } as const satisfies Record<string, PanelIconName>;

/** A line style's icon in the panel. */
export function StrokeStyleIcon({ style }: { style: keyof typeof STROKE_ICON }) {
  return <PanelIcon name={STROKE_ICON[style]} />;
}
