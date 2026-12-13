import { editDesign } from "@/lib/artifacts/design/designStore";
import type { CanvasItem, Page, DesignDoc } from "@/lib/artifacts/design/model";
import { patchItems } from "@/lib/artifacts/design/ops";
import { TweakBar } from "../TweakBar";
import { ArtboardHeader } from "../ArtboardHeader";
import type { DesignScope } from "./scope";

/** Each artboard's title bar, and its tweaks under it. */
export function BoardBars({
  boards, view, sel, playing, doc, rootRef, setSel, vpRef, startGesture, setRenaming, renaming, page, setMenu, setExpanded, play, setPlaying,
  tweaksOpenOn, setInspectorTab, setInspector, runExport, errorBoards, setErrorsOpen, t, toScreen,
}: Pick<DesignScope, "boards" | "view" | "sel" | "playing" | "doc" | "rootRef" | "setSel" | "vpRef" | "startGesture" | "setRenaming" | "renaming" | "page" | "setMenu" | "setExpanded" | "play" | "setPlaying" | "tweaksOpenOn" | "setInspectorTab" | "setInspector" | "runExport" | "errorBoards" | "setErrorsOpen" | "t" | "toScreen"> & { doc: DesignDoc; page: Page }) {
  return (
    <>
      {boards.filter((b) => !b.frameless).map((b) => (
        <ArtboardHeader
          key={b.id}
          board={b}
          view={view}
          selected={sel.items.includes(b.id)}
          playing={playing.includes(b.id)}
          isCover={doc.cover === b.id}
          onSelect={(shift) => {
            rootRef.current?.focus({ preventScroll: true });
            setSel({ items: shift ? (sel.items.includes(b.id) ? sel.items.filter((x) => x !== b.id) : [...sel.items, b.id]) : [b.id], el: null });
          }}
          onDragStart={(e) => {
            if (b.locked) return;
            vpRef.current?.setPointerCapture(e.pointerId);
            const ids = sel.items.includes(b.id) ? sel.items : [b.id];
            startGesture({ kind: "move", ids, sx: e.clientX, sy: e.clientY, started: false, alt: e.altKey, orig: new Map() });
          }}
          onRename={() => setRenaming({ kind: "board", id: b.id })}
          renaming={renaming?.kind === "board" && renaming.id === b.id}
          onRenameDone={(name) => {
            const title = name?.trim().slice(0, 120);
            if (title && title !== b.title) editDesign((d) => patchItems(d, page.id, [b.id], (i) => ({ ...i, title }) as CanvasItem));
            setRenaming(null);
          }}
          onMenu={(x, y) => {
            if (!sel.items.includes(b.id)) setSel({ items: [b.id], el: null });
            setMenu({ target: { kind: "board", id: b.id }, x, y });
          }}
          onExpand={() => setExpanded(b.id)}
          onPlay={(how) => play(b.id, how)}
          onStop={() => setPlaying((p) => p.filter((x) => x !== b.id))}
          tweaksOpen={tweaksOpenOn === b.id}
          onTweaks={() => {
            if (tweaksOpenOn === b.id) return setInspectorTab("properties");
            setSel({ items: [b.id], el: null });
            setInspector(true);
            setInspectorTab("tweaks");
          }}
          onExport={(kind) => void runExport(kind, kind === "allPdf" || kind === "allPng" ? boards : kind === "selectedPdf" ? boards.filter((x) => sel.items.includes(x.id)) : [b])}
          selectedCount={boards.filter((x) => sel.items.includes(x.id)).length}
          pageBoards={boards.filter((x) => !x.frameless).length}
          errors={errorBoards.find((x) => x.id === b.id)?.errors.length ?? 0}
          firstError={errorBoards.find((x) => x.id === b.id)?.errors[0]}
          onErrors={() => setErrorsOpen(true)}
          t={t}
        />
      ))}
      {boards.map((b) => {
        const at = toScreen(b.x, b.y + b.h);
        // Too small on screen, its chips would cover its neighbours'.
        if (b.w * view.zoom < 200 || b.frameless) return null;
        return (
          <TweakBar
            key={`tw-${b.id}`}
            board={b}
            left={at.x}
            top={at.y + 8}
            t={t}
            onOpen={() => {
              setSel({ items: [b.id], el: null });
              setInspector(true);
              setInspectorTab("tweaks");
            }}
          />
        );
      })}
    </>
  );
}
