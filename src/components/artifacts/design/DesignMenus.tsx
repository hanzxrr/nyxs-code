import { Box } from "@/components/artifacts/design/claudeIcons";
import type { DesignDoc, Page } from "@/lib/artifacts/design/model";
import { canFlip, canGroup, canUngroup, orderEdge, swapBlocker } from "@/lib/artifacts/design/ops";
import { designClip, copiedProps } from "@/lib/artifacts/design/clipboard";
import { CascadeMenu, MenuItem, MenuSeparator, MenuSub } from "../CascadeMenu";
import { componentBoards, INSTANCE_TAG } from "@/lib/artifacts/design/components";
import type { Commands, Selection } from "./commands";
import type { ExportKind } from "./exportDesign";
import { keys } from "@/lib/artifacts/design/keys";

export type MenuTarget = { kind: "canvas"; at: { x: number; y: number } } | { kind: "board"; id: string } | { kind: "items" } | { kind: "element"; board: string; href: string; /** Where in the artboard's page the menu opened. */ at?: { x: number; y: number } };

/** The editor's right-click menus, as Claude's: the empty canvas, an artboard, canvas pieces, an
 *  element inside an artboard. */
export function DesignContextMenu({
  target,
  x,
  y,
  onClose,
  cmd,
  doc,
  page,
  sel,
  onFit,
  onRename,
  onCover,
  onPlay,
  onStop,
  playing,
  onCopyAs,
  onScale,
  onToggleComponent,
  onInsertComponent,
  onDetach,
  t,
}: {
  target: MenuTarget;
  x: number;
  y: number;
  onClose: () => void;
  cmd: Commands;
  doc: DesignDoc;
  page: Page;
  sel: Selection;
  onFit: () => void;
  onRename: (id: string) => void;
  onCover: (id: string) => void;
  onPlay: (id: string, how: "canvas" | "full" | "window") => void;
  onStop: (id: string) => void;
  playing: string[];
  onCopyAs: (kind: ExportKind) => void;
  onScale: () => void;
  onToggleComponent: (id: string) => void;
  onInsertComponent: (name: string, board: string) => void;
  onDetach: () => void;
  t: Record<string, string>;
}) {
  const clip = designClip();
  const components = componentBoards(doc);
  // The components that can go in an artboard (never one into itself).
  const insertMenu = (board: string) => (
    <MenuSub id="insert-component" label={t.insertComponent} width={260}>
      {components.length ? (
        components.map((c) => (
          <MenuItem key={c.id} icon={Box} iconClass="text-[#785ee8]" label={c.title} disabled={c.id === board} onSelect={() => onInsertComponent(c.title, board)}>
            {c.id === board ? t.cantInsertIntoItself : undefined}
          </MenuItem>
        ))
      ) : (
        <MenuItem label={t.noComponents} disabled onSelect={() => {}} />
      )}
    </MenuSub>
  );
  const anchor = { point: { x, y } };
  if (target.kind === "canvas") {
    return (
      <CascadeMenu anchor={anchor} width={240} onClose={onClose} label={t.canvasActions}>
        <MenuItem label={t.copyPageLink} hint={keys("alt+cmd+l")} onSelect={() => void cmd.copyLink({ page: page.id })} />
        <MenuItem label={t.paste} hint={keys("cmd+v")} disabled={!clip} onSelect={() => void cmd.paste(target.at)} />
        <MenuSeparator />
        <MenuItem label={t.fitArtboards} hint={keys("cmd+0")} onSelect={onFit} />
      </CascadeMenu>
    );
  }

  const items = cmd.selectedItems();
  const props = copiedProps();
  if (target.kind === "board") {
    const boards = items.filter((i) => i.kind === "artboard");
    const n = Math.max(1, boards.length);
    const b = page.items.find((i) => i.id === target.id);
    if (!b || b.kind !== "artboard") return null;
    const edge = orderEdge(page.items, items.map((i) => i.id));
    const isPlaying = playing.includes(b.id);
    return (
      <CascadeMenu anchor={anchor} width={300} onClose={onClose} label={t.thingActions.replace("{name}", b.title)}>
        <MenuItem label={n > 1 ? t.copyNArtboards.replace("{count}", String(n)) : t.copy} hint={keys("cmd+c")} onSelect={() => void cmd.copy()} />
        <MenuItem label={t.copyArtboardLink} hint={keys("alt+cmd+l")} disabled={n > 1} onSelect={() => void cmd.copyLink({ board: b.id })}>
          {n > 1 ? t.copyLinkOneArtboard : undefined}
        </MenuItem>
        <MenuItem label={t.copyAsPng} hint={keys("shift+cmd+c")} disabled={n > 1} onSelect={() => onCopyAs("copyPng")} />
        <MenuItem label={t.copyAsSvg} disabled={n > 1} onSelect={() => onCopyAs("copySvg")} />
        <MenuItem label={t.copyAsHtml} disabled={n > 1} onSelect={() => onCopyAs("copyHtml")} />
        <MenuItem label={t.paste} hint={keys("cmd+v")} disabled={!clip} onSelect={() => void cmd.paste()} />
        <MenuItem label={n > 1 ? t.duplicateNArtboards.replace("{count}", String(n)) : t.duplicate} hint={keys("cmd+d")} onSelect={() => void cmd.duplicate()} />
        <MenuItem label={b.locked ? t.unlock : t.lock} hint={keys("cmd+l")} onSelect={() => void cmd.lock()} />
        <MenuSeparator />
        <MenuItem label={t.copyProperties} hint={keys("alt+cmd+c")} disabled={n > 1} onSelect={() => void cmd.copyProps()} />
        <MenuItem label={t.pasteProperties} hint={keys("alt+cmd+v")} disabled={!props} onSelect={() => void cmd.pasteProps()} />
        <MenuSeparator />
        <MenuItem label={t.bringToFront} hint="]" disabled={b.locked || edge.front} onSelect={() => void cmd.order("front")} />
        <MenuItem label={t.sendToBack} hint="[" disabled={b.locked || edge.back} onSelect={() => void cmd.order("back")} />
        <MenuSeparator />
        <MenuItem label={t.rename} onSelect={() => onRename(b.id)} />
        <MenuItem label={b.component ? t.unmakeComponent : t.makeComponent} disabled={n > 1 || b.locked} onSelect={() => onToggleComponent(b.id)} />
        {insertMenu(b.id)}
        <MenuItem label={t.setAsThumbnail} disabled={doc.cover === b.id} onSelect={() => onCover(b.id)}>
          {doc.cover === b.id ? t.alreadyThumbnail : undefined}
        </MenuItem>
        {isPlaying ? <MenuItem label={t.stop} onSelect={() => onStop(b.id)} /> : <MenuItem label={t.playOnCanvas} disabled={!b.interactive} onSelect={() => onPlay(b.id, "canvas")}>{!b.interactive ? t.onlyPrototypesPlay : undefined}</MenuItem>}
        {b.interactive ? <MenuItem label={t.playFullScreen} onSelect={() => onPlay(b.id, "full")} /> : <MenuItem label={t.openFullWindow} onSelect={() => onPlay(b.id, "window")} />}
        <MenuSeparator />
        <MenuItem label={n > 1 ? t.deleteNArtboards.replace("{count}", String(n)) : t.delete} hint={keys("backspace")} danger disabled={b.locked} onSelect={() => void cmd.del()} />
      </CascadeMenu>
    );
  }

  if (target.kind === "items") {
    const n = items.length;
    const locked = items.every((i) => i.locked);
    const edge = orderEdge(page.items, items.map((i) => i.id));
    const plural = (one: string, many: string) => (n > 1 ? many.replace("{count}", String(n)) : one);
    const hasArtboards = items.some((i) => i.kind === "artboard");
    const swapWhy = swapBlocker(items);
    return (
      <CascadeMenu anchor={anchor} width={300} onClose={onClose} label={n === 1 ? t.objectActions : t.objectActions}>
        <MenuItem label={plural(t.cut, t.cutNObjects)} hint={keys("cmd+x")} disabled={hasArtboards || locked} onSelect={() => void cmd.cut()}>
          {hasArtboards ? t.artboardsCantCut : undefined}
        </MenuItem>
        <MenuItem label={plural(t.copy, t.copyNObjects)} hint={keys("cmd+c")} onSelect={() => void cmd.copy()} />
        <MenuItem label={t.paste} hint={keys("cmd+v")} disabled={!clip} onSelect={() => void cmd.paste()} />
        <MenuItem label={plural(t.duplicate, t.duplicateNObjects)} hint={keys("cmd+d")} onSelect={() => void cmd.duplicate()} />
        <MenuItem label={locked ? t.unlock : t.lock} hint={keys("cmd+l")} onSelect={() => void cmd.lock()} />
        <MenuSeparator />
        <MenuItem label={t.copyProperties} hint={keys("alt+cmd+c")} disabled={n !== 1} onSelect={() => void cmd.copyProps()} />
        <MenuItem label={t.pasteProperties} hint={keys("alt+cmd+v")} disabled={!props || locked} onSelect={() => void cmd.pasteProps()} />
        <MenuSeparator />
        <MenuItem label={t.bringToFront} hint="]" disabled={locked || edge.front} onSelect={() => void cmd.order("front")} />
        <MenuItem label={t.sendToBack} hint="[" disabled={locked || edge.back} onSelect={() => void cmd.order("back")} />
        <MenuItem label={t.group} hint={keys("cmd+g")} disabled={!canGroup(items) || locked} onSelect={() => void cmd.group()} />
        <MenuItem label={t.ungroup} hint={keys("shift+cmd+g")} disabled={!canUngroup(items) || locked} onSelect={() => void cmd.ungroup()} />
        {canFlip(items) && (
          <>
            <MenuSeparator />
            <MenuItem label={t.flipHorizontal} hint={keys("shift+h")} disabled={locked} onSelect={() => void cmd.flip("h")} />
            <MenuItem label={t.flipVertical} hint={keys("shift+v")} disabled={locked} onSelect={() => void cmd.flip("v")} />
            <MenuItem label={t.swapFillStroke} hint={keys("shift+x")} disabled={!!swapWhy || locked} onSelect={() => void cmd.swap()}>
              {swapWhy === "kind" ? t.cantSwapKind : swapWhy === "same" ? t.swapNoChange : undefined}
            </MenuItem>
          </>
        )}
        <MenuSeparator />
        <MenuItem label={plural(t.delete, t.deleteNObjects)} hint={keys("backspace")} danger disabled={locked} onSelect={() => void cmd.del()} />
      </CascadeMenu>
    );
  }

  const el = sel.el?.info;
  // Paste here places one element at the point, as Claude's.
  const pastesMany = clip?.kind === "html" && new DOMParser().parseFromString(clip.html, "text/html").body.children.length !== 1;
  const locked = !!el?.locked;
  const instance = el?.tag === INSTANCE_TAG;
  const inFlow = !!el && !/absolute|fixed/.test(el.computed.position ?? "");
  const first = !!el && el.index <= 0;
  const last = !!el && el.index >= el.siblings - 1;
  return (
    <CascadeMenu anchor={anchor} width={300} onClose={onClose} label={t.elementActions}>
      {target.href && (
        <>
          <MenuItem label={t.openLink} onSelect={() => window.open(target.href, "_blank", "noopener")}>
            {target.href}
          </MenuItem>
          <MenuSeparator />
        </>
      )}
      <MenuItem label={t.cut} hint={keys("cmd+x")} disabled={!el || locked} onSelect={() => void cmd.cut()} />
      <MenuItem label={t.copy} hint={keys("cmd+c")} disabled={!el} onSelect={() => void cmd.copy()} />
      <MenuItem label={t.paste} hint={keys("cmd+v")} disabled={clip?.kind !== "html"} onSelect={() => void cmd.paste()} />
      <MenuItem label={t.pasteHere} disabled={clip?.kind !== "html" || !target.at || pastesMany} onSelect={() => target.at && void cmd.pasteAt(target.board, target.at)}>
        {clip?.kind === "html" && pastesMany ? t.pasteHereOne : undefined}
      </MenuItem>
      <MenuItem label={t.duplicate} hint={keys("cmd+d")} disabled={!el || locked} onSelect={() => void cmd.duplicate()} />
      <MenuItem label={locked ? t.unlock : t.lock} hint={keys("cmd+l")} disabled={!el} onSelect={() => void cmd.lock()} />
      <MenuSeparator />
      <MenuItem label={t.copyAsPng} hint={keys("shift+cmd+c")} disabled={!el} onSelect={() => onCopyAs("copyPng")} />
      <MenuItem label={t.copyAsSvg} disabled={!el} onSelect={() => onCopyAs("copySvg")} />
      <MenuItem label={t.copyAsHtml} disabled={!el} onSelect={() => onCopyAs("copyHtml")} />
      <MenuItem label={t.copyProperties} hint={keys("alt+cmd+c")} disabled={!el} onSelect={() => void cmd.copyProps()} />
      <MenuItem label={t.pasteProperties} hint={keys("alt+cmd+v")} disabled={!props || !el || locked} onSelect={() => void cmd.pasteProps()} />
      <MenuSeparator />
      <MenuItem label={inFlow ? t.moveToLast : t.bringToFront} hint="]" disabled={!el || locked || last} onSelect={() => void cmd.order("front")}>
        {last ? (inFlow ? t.alreadyLast : t.alreadyFront) : undefined}
      </MenuItem>
      <MenuItem label={inFlow ? t.moveToFirst : t.sendToBack} hint="[" disabled={!el || locked || first} onSelect={() => void cmd.order("back")}>
        {first ? (inFlow ? t.alreadyFirst : t.alreadyBack) : undefined}
      </MenuItem>
      <MenuItem label={t.group} hint={keys("cmd+g")} disabled={!el || locked} onSelect={() => void cmd.group()} />
      <MenuItem label={t.ungroup} hint={keys("shift+cmd+g")} disabled={!el || locked || instance || !el.children} onSelect={() => void cmd.ungroup()}>
        {instance ? t.instanceCantUngroup : el && !el.children ? t.nothingToUngroup : undefined}
      </MenuItem>
      <MenuItem label={t.scaleMenu} hint="K" disabled={!el || locked} onSelect={onScale} />
      <MenuItem label={t.flipHorizontal} hint={keys("shift+h")} disabled={!el || locked || instance} onSelect={() => void cmd.flip("h")}>
        {instance ? t.instanceCantFlip : undefined}
      </MenuItem>
      <MenuItem label={t.flipVertical} hint={keys("shift+v")} disabled={!el || locked || instance} onSelect={() => void cmd.flip("v")}>
        {instance ? t.instanceCantFlip : undefined}
      </MenuItem>
      <MenuItem label={t.swapFillStroke} hint={keys("shift+x")} disabled={!el || locked} onSelect={() => void cmd.swap()} />
      <MenuSeparator />
      <MenuItem label={t.detachInstance} disabled={!instance || locked} onSelect={onDetach}>
        {!instance ? t.detachWhy : undefined}
      </MenuItem>
      {target.board && insertMenu(target.board)}
      <MenuItem label={t.wrapInFlex} hint={keys("shift+a")} disabled={!el || locked} onSelect={() => void cmd.elAction("wrapFlex")} />
      <MenuItem label={t.wrapInGrid} disabled={!el || locked} onSelect={() => void cmd.elAction("wrapGrid")} />
      <MenuSeparator />
      <MenuItem label={t.delete} hint={keys("backspace")} danger disabled={!el || locked} onSelect={() => void cmd.del()} />
    </CascadeMenu>
  );
}
