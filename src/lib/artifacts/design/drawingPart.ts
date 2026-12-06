/** A shape of an SVG drawing (not the drawing itself): it scales with its drawing. */
export function isDrawingPart(tag: string): boolean {
  return /^(path|rect|circle|ellipse|line|polyline|polygon|g|text|tspan|use)$/.test(tag);
}
