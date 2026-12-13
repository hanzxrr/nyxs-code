import { ask } from "@/lib/artifacts/design/boardBridge";
import { boardPage, editDesign } from "@/lib/artifacts/design/designStore";
import { boxOf, type ArtboardItem, type CanvasItem } from "@/lib/artifacts/design/model";
import { patchItems } from "@/lib/artifacts/design/ops";
import { frameFor } from "@/lib/artifacts/design/frames";
import { boardKey, componentNamed, detachedHtml, expandInstances, INSTANCE_TAG, readComponent } from "@/lib/artifacts/design/components";
import { fitBetweenBars } from "./settings";
import type { DesignScope } from "./scope";

// Components: an artboard marked as one is placed in others with <dc-import>.
export function goToComponent(name: string, env: Pick<DesignScope, "allBoards" | "flash" | "t" | "effectivePage" | "setPageId" | "setSel" | "glideView" | "size">) {
  const { allBoards, flash, t, effectivePage, setPageId, setSel, glideView, size } = env;
  const hit = allBoards.find((x) => x.board.component && x.board.title === name);
  if (!hit) return flash(t.componentMissing.replace("{name}", name));
  if (hit.page.id !== effectivePage) setPageId(hit.page.id);
  setSel({ items: [hit.board.id], el: null });
  glideView(fitBetweenBars(boxOf(hit.board), size));
}

export function switchComponent(id: string, env: Pick<DesignScope, "boards" | "page" | "flash" | "t">) {
  const { boards, page, flash, t } = env;
  const b = boards.find((x) => x.id === id);
  if (!b || !page) return;
  editDesign((d) => patchItems(d, page.id, [id], (i) => ({ ...i, component: (i as ArtboardItem).component ? undefined : true }) as CanvasItem));
  flash(b.component ? t.noLongerComponent.replace("{name}", b.title) : t.nowComponent.replace("{name}", b.title));
}

export async function addInstance(name: string, board: string, env: Pick<DesignScope, "playing" | "flash" | "t" | "sel" | "cmd">) {
  const { playing, flash, t, sel, cmd } = env;
  if (playing.includes(board)) return flash(t.nothingAddedPlaying.replace("{edit}", t.edit));
  const html = `<${INSTANCE_TAG} name="${name.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"></${INSTANCE_TAG}>`;
  const ok = sel.el && sel.el.board === board ? await cmd.elAction("paste", html) : await ask(frameFor(board), "action", { target: "@body", name: "paste", arg: html });
  if (ok) flash(t.componentInserted.replace("{name}", name));
}

export async function detachSelected(env: Pick<DesignScope, "sel" | "doc" | "flash" | "t" | "cmd">) {
  const { sel, doc, flash, t, cmd } = env;
  const el = sel.el;
  if (!el || el.info.tag !== INSTANCE_TAG || !doc) return flash(t.detachWhy);
  const name = el.info.attrs.name ?? "";
  const comp = componentNamed(doc, name);
  if (!comp) return flash(t.componentMissing.replace("{name}", name));
  const pageNamed = async (n: string) => {
    const c = componentNamed(doc, n);
    return c ? boardPage(boardKey(c)).catch(() => null) : null;
  };
  const html = await expandInstances(await boardPage(boardKey(comp)).catch(() => ""), pageNamed, 1, [name]);
  const out = detachedHtml(name, readComponent(html), { ...el.info.attrs, style: el.info.inline });
  if (await cmd.elAction("replaceHtml", out)) flash(t.instanceDetached);
}
