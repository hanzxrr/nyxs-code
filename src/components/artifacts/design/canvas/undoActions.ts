import { designSnapshot, redoDesign, stepPage, undoDesign } from "@/lib/artifacts/design/designStore";
import { undoSaid } from "@/lib/artifacts/design/undoSaid";
import { pageOf } from "@/lib/artifacts/design/ops";
import { NOTHING } from "../commands";
import type { DesignScope } from "./scope";

// Ctrl+Z with nothing left says so.
// A guide or page change undone or redone is said so.
// A step on another page: the first press goes there and says so, the next one applies it.
export function goToStepPage(dir: "undo" | "redo", env: Pick<DesignScope, "pageId" | "setPageId" | "setSel" | "flash" | "t">) {
  const { pageId, setPageId, setSel, flash, t } = env;
  const d = designSnapshot().doc;
  const target = stepPage(dir);
  const here = d ? (pageOf(d, pageId) ?? d.pages[0])?.id : undefined;
  const pg = target && target !== here ? d?.pages.find((p) => p.id === target) : undefined;
  if (!pg) return false;
  setPageId(pg.id);
  setSel(NOTHING);
  flash((dir === "undo" ? t.undoOnOtherPage : t.redoOnOtherPage).replace("{page}", pg.name));
  return true;
}

export async function undoStep(env: Pick<DesignScope, "stepElsewhere" | "flash" | "t" | "setSpoken">) {
  const { stepElsewhere, flash, t, setSpoken } = env;
  const before = designSnapshot().doc;
  if (stepElsewhere("undo")) return;
  if (!(await undoDesign())) return flash(t.nothingToUndoToast);
  const said = undoSaid(before, designSnapshot().doc, "undo");
  if (said) setSpoken(said === "guide" ? t.guideUndone : said === "pageDelete" ? t.pageDeleteUndone : t.pageChangeUndone);
}

export async function redoStep(env: Pick<DesignScope, "stepElsewhere" | "flash" | "t" | "setSpoken">) {
  const { stepElsewhere, flash, t, setSpoken } = env;
  const before = designSnapshot().doc;
  if (stepElsewhere("redo")) return;
  if (!(await redoDesign())) return flash(t.nothingToRedoToast);
  const said = undoSaid(before, designSnapshot().doc, "redo");
  if (said) setSpoken(said === "guide" ? t.guideRedone : said === "pageDelete" ? t.pageDeleteRedone : t.pageChangeRedone);
}
