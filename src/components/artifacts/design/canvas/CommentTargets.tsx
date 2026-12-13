import type { Page, DesignDoc } from "@/lib/artifacts/design/model";
import type { DesignScope } from "./scope";

/** Comment mode from the keyboard: the canvas and each artboard as buttons. */
export function CommentTargets({ doc, t, page, size, view, rootRef, setDraft, boards, toScreen }: Pick<DesignScope, "doc" | "t" | "page" | "size" | "view" | "rootRef" | "setDraft" | "boards" | "toScreen"> & { doc: DesignDoc; page: Page }) {
  return (
    <>
      <button
        type="button"
        aria-label={doc.pages.length > 1 ? t.commentOnCanvasPage.replace("{page}", page.name) : t.commentOnCanvas}
        aria-description={t.commentCanvasKeys}
        onKeyDown={(e) => {
          if (e.key !== "Enter" && e.key !== " ") return;
          e.preventDefault();
          e.stopPropagation();
          const x = (size.w / 2 - view.x) / view.zoom;
          const y = (size.h / 2 - view.y) / view.zoom;
          const r = rootRef.current?.getBoundingClientRect();
          setDraft({ x, y, label: page.name, elements: [], anchor: "canvas", clientX: (r?.left ?? 0) + size.w / 2, clientY: (r?.top ?? 0) + size.h / 2 });
        }}
        className="pointer-events-none absolute inset-1 rounded-[6px] outline-none focus-visible:ring-2 focus-visible:ring-[#2a78d6]"
      />
      {boards.map((b) => {
        const s2 = toScreen(b.x, b.y);
        return (
          <button
            key={b.id}
            type="button"
            aria-label={t.commentOnArtboard.replace("{name}", b.title)}
            aria-description={boards.length > 1 ? t.commentArtboardKeysTab : t.commentArtboardKeys}
            onKeyDown={(e) => {
              if (e.key !== "Enter" && e.key !== " ") return;
              e.preventDefault();
              e.stopPropagation();
              const r = rootRef.current?.getBoundingClientRect();
              const at = toScreen(b.x + b.w, b.y);
              setDraft({ x: b.x + b.w, y: b.y, boardId: b.id, label: b.title, elements: [], anchor: "artboard", clientX: (r?.left ?? 0) + at.x, clientY: (r?.top ?? 0) + at.y });
            }}
            className="pointer-events-none absolute rounded-[2px] outline-none focus-visible:ring-2 focus-visible:ring-[#2a78d6] focus-visible:ring-offset-2 focus-visible:ring-offset-white"
            style={{ left: s2.x, top: s2.y, width: b.w * view.zoom, height: b.h * view.zoom }}
          />
        );
      })}
    </>
  );
}
