import { Plus } from "@/components/artifacts/design/claudeIcons";
import { editDesign } from "@/lib/artifacts/design/designStore";
import { mapItems, newArtboard } from "@/lib/artifacts/design/ops";
import type { Page, DesignDoc } from "@/lib/artifacts/design/model";
import { fitBetweenBars } from "./settings";
import type { DesignScope } from "./scope";

/** A page with nothing on it yet. */
export function EmptyCanvas({ boards, items, nyxsWork, t, doc, page, addBoardFile, setSel, setView, size }: Pick<DesignScope, "boards" | "items" | "nyxsWork" | "t" | "doc" | "page" | "addBoardFile" | "setSel" | "setView" | "size"> & { doc: DesignDoc; page: Page }) {
  return (
    <>
      {!boards.length && !items.length && !nyxsWork.working && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3">
          <p className="text-[12.5px] text-text-300">{t.emptyCanvas}</p>
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={async () => {
              const b = newArtboard(doc, page.id, { x: 0, y: 0 });
              if (!(await addBoardFile(b.id))) return;
              editDesign((d) => mapItems(d, page.id, (list) => [...list, b]));
              setSel({ items: [b.id], el: null });
              setView(fitBetweenBars({ ...b, y: b.y - 40, h: b.h + 40 }, size));
            }}
            className="pointer-events-auto flex h-8 items-center gap-1.5 rounded-[6px] border border-bg-300 bg-bg-100 px-3 text-[13px] text-text-100 hover:bg-bg-200"
          >
            <Plus className="h-4 w-4" />
            {t.addArtboard}
          </button>
        </div>
      )}
    </>
  );
}
