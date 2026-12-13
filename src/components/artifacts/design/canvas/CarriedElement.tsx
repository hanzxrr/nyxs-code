import type { DesignScope } from "./scope";

/** An element dragged out of its artboard: a scaled copy of it, with a "+" when it's copied. */
export function CarriedElement({ outDrag, t }: Pick<DesignScope, "outDrag" | "t">) {
  return (
    <>
      {outDrag && (
        // The element carried out: a copy of it at the canvas's scale in a dashed box, with a "+"
        // when it's copied.
        <div className="pointer-events-none fixed z-[250]" aria-label={outDrag.copy ? t.ghostCopy : t.ghostMove} style={{ left: outDrag.x, top: outDrag.y, width: outDrag.w, height: outDrag.h }}>
          <div className="absolute inset-0 overflow-hidden rounded-[2px] border border-dashed border-[#2a78d6]/70">
            {outDrag.ghost && (
              // An SVG picture of its XHTML: a picture runs no code and has no origin of its own.
              <img
                alt=""
                aria-hidden="true"
                draggable={false}
                src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${outDrag.nw}" height="${outDrag.nh}"><foreignObject width="100%" height="100%">${outDrag.ghost}</foreignObject></svg>`)}`}
                className="block h-full w-full"
              />
            )}
          </div>
          {outDrag.copy && <span className="absolute -right-2 -top-2 flex h-4 w-4 items-center justify-center rounded-full bg-[#2a78d6] text-[11px] font-semibold leading-none text-white shadow-md">+</span>}
        </div>
      )}
    </>
  );
}
