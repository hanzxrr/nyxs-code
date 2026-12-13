import { editDesign } from "@/lib/artifacts/design/designStore";
import { addPage, deletePage } from "@/lib/artifacts/design/ops";
import { NOTHING } from "../commands";
import type { DesignScope } from "./scope";

export function playBoard(id: string, how: "canvas" | "full" | "window", env: Pick<DesignScope, "allBoards" | "effectivePage" | "setPageId" | "setFullscreen" | "setSpoken" | "t" | "flash" | "setPlaying" | "setScreen" | "setMode" | "setExpanded">) {
  const { allBoards, effectivePage, setPageId, setFullscreen, setSpoken, t, flash, setPlaying, setScreen, setMode, setExpanded } = env;
  const b = allBoards.find((x) => x.board.id === id);
  if (!b) return;
  if (b.page.id !== effectivePage) setPageId(b.page.id);
  if (how === "full") {
    setFullscreen(id);
    setSpoken(t.editorHiddenPlaying);
  }
  else if (how === "canvas") {
    if (!b.board.interactive) return flash(t.onlyPrototypesPlay);
    setPlaying((p) => (p.includes(id) ? p : [...p, id]));
  } else if (b.board.interactive) {
    setScreen(id);
    setMode("prototype");
  } else setExpanded(id);
}

// Pages
export async function addNewPage(env: Pick<DesignScope, "doc" | "flash" | "t" | "addBoardFile" | "setPageId" | "setSel">) {
  const { doc, flash, t, addBoardFile, setPageId, setSel } = env;
  if (!doc) return;
  const r = addPage(doc);
  if (!r) return flash(t.pageLimit.replace("{limit}", "40"));
  if (!(await addBoardFile(r.boardId))) return;
  editDesign(() => r.doc);
  setPageId(r.pageId);
  setSel(NOTHING);
}

export function askRemovePage(id: string, env: Pick<DesignScope, "doc" | "flash" | "t" | "setConfirmDelete" | "setPageId">) {
  const { doc, flash, t, setConfirmDelete, setPageId } = env;
  const p = doc?.pages.find((x) => x.id === id);
  if (!p || !doc) return;
  if (doc.pages.length < 2) return flash(t.needOnePage);
  if (p.items.length) return setConfirmDelete(id);
  const r = deletePage(doc, id);
  if (!r) return;
  editDesign(() => r.doc);
  setPageId(r.next);
  flash(t.pageDeleted.replace("{name}", p.name));
}

export function showPage(id: string, env: Pick<DesignScope, "effectivePage" | "setPageId" | "setSel" | "setPlaying" | "setDraft" | "doc" | "flash" | "t">) {
  const { effectivePage, setPageId, setSel, setPlaying, setDraft, doc, flash, t } = env;
  if (id === effectivePage) return;
  setPageId(id);
  setSel(NOTHING);
  setPlaying([]);
  setDraft(null);
  const pg = doc?.pages.find((x) => x.id === id);
  if (pg) flash(t.pageAnnounce.replace("{name}", pg.name));
}

// A link in a played prototype: the artboard it names (#artboard-<id>, or its title, with or
// without ".html"), shown in the view it's played in.
export function followLink(href: string, env: Pick<DesignScope, "allBoards" | "flash" | "t" | "effectivePage" | "setPageId" | "mode" | "setScreen" | "expanded" | "setExpanded" | "setPlaying" | "showBoard">) {
  const { allBoards, flash, t, effectivePage, setPageId, mode, setScreen, expanded, setExpanded, setPlaying, showBoard } = env;
  let name = href.trim();
  try {
    name = decodeURIComponent(name);
  } catch {
    // Written without percent-encoding: as it is.
  }
  name = name.replace(/^(\.\/|\/|#)/, "").replace(/\.html?$/i, "").replace(/^artboard-/, "");
  const norm = (s: string) => s.toLowerCase().replace(/[\s_-]+/g, "");
  const hit = allBoards.find((x) => x.board.id === name) ?? allBoards.find((x) => norm(x.board.title) === norm(name));
  if (!hit) return flash(t.linkNotAScreen.replace("{name}", name));
  if (hit.page.id !== effectivePage) setPageId(hit.page.id);
  if (mode === "prototype") setScreen(hit.board.id);
  else if (expanded) setExpanded(hit.board.id);
  else {
    setPlaying((p) => (p.includes(hit.board.id) ? p : [...p, hit.board.id]));
    showBoard(hit.board.id);
  }
}
