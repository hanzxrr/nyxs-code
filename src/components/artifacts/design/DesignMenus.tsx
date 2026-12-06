import { Box } from "@/components/artifacts/design/claudeIcons";
import { isDrawingPart } from "@/lib/artifacts/design/drawingPart";
import type { DesignDoc, Page } from "@/lib/artifacts/design/model";
import { canFlip, canGroup, canUngroup, orderEdge, swapBlocker } from "@/lib/artifacts/design/ops";
import { designClip, copiedProps } from "@/lib/artifacts/design/clipboard";
import { CascadeMenu, MenuItem, MenuSeparator, MenuSub } from "../CascadeMenu";
import { componentBoards, INSTANCE_TAG } from "@/lib/artifacts/design/components";
import type { Commands, Selection } from "./commands";
import type { ExportKind } from "./exportDesign";
import { keys } from "@/lib/artifacts/design/keys";

/** The first reason that holds, for a disabled item's tooltip. */
const why = (...pairs: [unknown, string][]): string | undefined => pairs.find(([on]) => on)?.[1];

export type MenuTarget = { kind: "canvas"; at: { x: number; y: number } } | { kind: "board"; id: string } | { kind: "items" } | { kind: "element"; board: string; href: string; /** Where in the artboard's page the menu opened. */ at?: { x: number; y: number } };

/** The editor's right-click menus: the empty canvas, an artboard, canvas pieces, an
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
          <MenuItem key={c.id} icon={Box} iconClass="text-[#785ee8]" label={c.title} disabled={c.id === board} reason={t.cantInsertIntoItself} onSelect={() => onInsertComponent(c.title, board)} />
        ))
      ) : (
        <MenuItem label={t.noComponents} disabled onSelect={() => {}} />
      )}
    </MenuSub>
  );
  const anchor = { point: { x, y } };
  const lockWhy = t.lockedUnlockFirst;
  const noClip = t.nothingCopiedPaste.replace("{shortcut}", keys("cmd+v"));
  if (target.kind === "canvas") {
    return (
      <CascadeMenu anchor={anchor} width={240} onClose={onClose} label={t.canvasActions}>
        <MenuItem label={t.copyPageLink} hint={keys("alt+cmd+l")} onSelect={() => void cmd.copyLink({ page: page.id })} />
        <MenuItem label={t.paste} hint={keys("cmd+v")} disabled={!clip} reason={noClip} onSelect={() => void cmd.paste(target.at)} />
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
        <MenuItem label={t.copyArtboardLink} hint={keys("alt+cmd+l")} disabled={n > 1} reason={t.copyLinkOneArtboard} onSelect={() => void cmd.copyLink({ board: b.id })} />
        <MenuItem label={t.copyAsPng} hint={keys("shift+cmd+c")} disabled={n > 1} reason={t.copyPngOneArtboard} onSelect={() => onCopyAs("copyPng")} />
        <MenuItem label={t.copyAsSvg} disabled={n > 1} reason={t.copySvgOneArtboard} onSelect={() => onCopyAs("copySvg")} />
        <MenuItem label={t.copyAsHtml} disabled={n > 1} reason={t.copyHtmlOneArtboard} onSelect={() => onCopyAs("copyHtml")} />
        <MenuItem label={t.paste} hint={keys("cmd+v")} disabled={!clip} reason={noClip} onSelect={() => void cmd.paste()} />
        <MenuItem label={n > 1 ? t.duplicateNArtboards.replace("{count}", String(n)) : t.duplicate} hint={keys("cmd+d")} onSelect={() => void cmd.duplicate()} />
        <MenuItem label={b.locked ? t.unlock : t.lock} hint={keys("cmd+l")} onSelect={() => void cmd.lock()} />
        <MenuSeparator />
        <MenuItem label={t.copyProperties} hint={keys("alt+cmd+c")} disabled={n > 1} reason={t.copyPropsOne} onSelect={() => void cmd.copyProps()} />
        <MenuItem label={t.pasteProperties} hint={keys("alt+cmd+v")} disabled={!props} reason={t.copyPropsFirst} onSelect={() => void cmd.pasteProps()} />
        <MenuSeparator />
        <MenuItem label={t.bringToFront} hint="]" disabled={b.locked || edge.front} reason={why([b.locked, lockWhy], [edge.front, t.alreadyFront])} onSelect={() => void cmd.order("front")} />
        <MenuItem label={t.sendToBack} hint="[" disabled={b.locked || edge.back} reason={why([b.locked, lockWhy], [edge.back, t.alreadyBack])} onSelect={() => void cmd.order("back")} />
        <MenuSeparator />
        <MenuItem label={t.rename} disabled={!!b.frameless} reason={t.renameLoosePiece} onSelect={() => onRename(b.id)} />
        <MenuItem label={b.component ? t.unmakeComponent : t.makeComponent} disabled={n > 1 || b.locked} reason={why([b.locked, lockWhy])} onSelect={() => onToggleComponent(b.id)} />
        {insertMenu(b.id)}
        <MenuItem label={t.setAsThumbnail} disabled={doc.cover === b.id} reason={t.alreadyThumbnail} onSelect={() => onCover(b.id)} />
        {isPlaying ? <MenuItem label={t.stop} onSelect={() => onStop(b.id)} /> : <MenuItem label={t.playOnCanvas} disabled={!b.interactive} reason={t.onlyPrototypesPlay} onSelect={() => onPlay(b.id, "canvas")} />}
        {b.interactive ? <MenuItem label={t.playFullScreen} onSelect={() => onPlay(b.id, "full")} /> : <MenuItem label={t.openFullWindow} onSelect={() => onPlay(b.id, "window")} />}
        <MenuSeparator />
        <MenuItem label={n > 1 ? t.deleteNArtboards.replace("{count}", String(n)) : t.delete} hint={keys("backspace")} danger disabled={b.locked} reason={lockWhy} onSelect={() => void cmd.del()} />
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
        <MenuItem label={plural(t.cut, t.cutNObjects)} hint={keys("cmd+x")} disabled={hasArtboards || locked} reason={why([hasArtboards, t.artboardsCantCut], [locked, lockWhy])} onSelect={() => void cmd.cut()} />
        <MenuItem label={plural(t.copy, t.copyNObjects)} hint={keys("cmd+c")} onSelect={() => void cmd.copy()} />
        <MenuItem label={t.paste} hint={keys("cmd+v")} disabled={!clip} reason={noClip} onSelect={() => void cmd.paste()} />
        <MenuItem label={plural(t.duplicate, t.duplicateNObjects)} hint={keys("cmd+d")} onSelect={() => void cmd.duplicate()} />
        <MenuItem label={locked ? t.unlock : t.lock} hint={keys("cmd+l")} onSelect={() => void cmd.lock()} />
        <MenuSeparator />
        <MenuItem label={t.copyProperties} hint={keys("alt+cmd+c")} disabled={n !== 1} reason={t.copyPropsOne} onSelect={() => void cmd.copyProps()} />
        <MenuItem label={t.pasteProperties} hint={keys("alt+cmd+v")} disabled={!props || locked} reason={why([!props, t.copyPropsFirst], [locked, lockWhy])} onSelect={() => void cmd.pasteProps()} />
        <MenuSeparator />
        <MenuItem label={t.bringToFront} hint="]" disabled={locked || edge.front} reason={why([locked, lockWhy], [edge.front, t.alreadyFront])} onSelect={() => void cmd.order("front")} />
        <MenuItem label={t.sendToBack} hint="[" disabled={locked || edge.back} reason={why([locked, lockWhy], [edge.back, t.alreadyBack])} onSelect={() => void cmd.order("back")} />
        <MenuItem label={t.group} hint={keys("cmd+g")} disabled={!canGroup(items) || locked} reason={why([hasArtboards, t.groupOnlyObjects], [locked, lockWhy])} onSelect={() => void cmd.group()} />
        <MenuItem label={t.ungroup} hint={keys("shift+cmd+g")} disabled={!canUngroup(items) || locked} reason={why([hasArtboards, t.groupOnlyObjects], [locked, lockWhy], [!canUngroup(items), t.nothingToUngroup])} onSelect={() => void cmd.ungroup()} />
        {canFlip(items) && (
          <>
            <MenuSeparator />
            <MenuItem label={t.flipHorizontal} hint={keys("shift+h")} disabled={locked} reason={lockWhy} onSelect={() => void cmd.flip("h")} />
            <MenuItem label={t.flipVertical} hint={keys("shift+v")} disabled={locked} reason={lockWhy} onSelect={() => void cmd.flip("v")} />
            <MenuItem label={t.swapFillStroke} hint={keys("shift+x")} disabled={!!swapWhy || locked} reason={why([locked, lockWhy], [swapWhy === "kind", t.cantSwapKind], [swapWhy === "same", t.swapNoChange])} onSelect={() => void cmd.swap()} />
          </>
        )}
        <MenuSeparator />
        <MenuItem label={plural(t.delete, t.deleteNObjects)} hint={keys("backspace")} danger disabled={locked} reason={lockWhy} onSelect={() => void cmd.del()} />
      </CascadeMenu>
    );
  }

  const el = sel.el?.info;
  // Paste here places one element at the point.
  const pastesMany = clip?.kind === "html" && new DOMParser().parseFromString(clip.html, "text/html").body.children.length !== 1;
  const locked = !!el?.locked;
  const instance = el?.tag === INSTANCE_TAG;
  const inFlow = !!el && !/absolute|fixed/.test(el.computed.position ?? "");
  const first = !!el && el.index <= 0;
  const last = !!el && el.index >= el.siblings - 1;
  // Several elements picked in the artboard (Shift-click): what takes one says so.
  const many = !!sel.el?.more?.length;
  const elWhy = () => why([!el, t.selectElementFirst], [locked, lockWhy]);
  // A shape inside a drawing scales with the whole drawing.
  const drawingPart = !!el && isDrawingPart(el.tag);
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
      <MenuItem label={t.cut} hint={keys("cmd+x")} disabled={!el || locked} reason={elWhy()} onSelect={() => void cmd.cut()} />
      <MenuItem label={t.copy} hint={keys("cmd+c")} disabled={!el} reason={t.selectElementFirst} onSelect={() => void cmd.copy()} />
      <MenuItem label={t.paste} hint={keys("cmd+v")} disabled={clip?.kind !== "html"} reason={noClip} onSelect={() => void cmd.paste()} />
      <MenuItem
        label={t.pasteHere}
        disabled={clip?.kind !== "html" || !target.at || pastesMany}
        reason={why([clip?.kind !== "html", noClip], [pastesMany, t.pasteHereOne])}
        onSelect={() => target.at && void cmd.pasteAt(target.board, target.at)}
      />
      <MenuItem label={t.duplicate} hint={keys("cmd+d")} disabled={!el || locked} reason={elWhy()} onSelect={() => void cmd.duplicate()} />
      <MenuItem label={locked ? t.unlock : t.lock} hint={keys("cmd+l")} disabled={!el} reason={t.selectElementFirst} onSelect={() => void cmd.lock()} />
      <MenuSeparator />
      <MenuItem label={t.copyAsPng} hint={keys("shift+cmd+c")} disabled={!el || many} reason={why([!el, t.selectElementFirst], [many, t.copyPngOneElement])} onSelect={() => onCopyAs("copyPng")} />
      <MenuItem label={t.copyAsSvg} disabled={!el || many} reason={why([!el, t.selectElementFirst], [many, t.copySvgOneElement])} onSelect={() => onCopyAs("copySvg")} />
      <MenuItem label={t.copyAsHtml} disabled={!el || many} reason={why([!el, t.selectElementFirst], [many, t.copyHtmlOneElement])} onSelect={() => onCopyAs("copyHtml")} />
      <MenuItem label={t.copyProperties} hint={keys("alt+cmd+c")} disabled={!el || many} reason={why([!el, t.selectElementFirst], [many, t.copyPropsOne])} onSelect={() => void cmd.copyProps()} />
      <MenuItem label={t.pasteProperties} hint={keys("alt+cmd+v")} disabled={!props || !el || locked} reason={why([!el, t.selectElementFirst], [!props, t.copyPropsFirst], [locked, lockWhy])} onSelect={() => void cmd.pasteProps()} />
      <MenuSeparator />
      <MenuItem label={inFlow ? t.moveToLast : t.bringToFront} hint="]" disabled={!el || locked || last} reason={why([!el, t.selectElementFirst], [locked, lockWhy], [last, inFlow ? t.alreadyLast : t.alreadyFront])} onSelect={() => void cmd.order("front")} />
      <MenuItem label={inFlow ? t.moveToFirst : t.sendToBack} hint="[" disabled={!el || locked || first} reason={why([!el, t.selectElementFirst], [locked, lockWhy], [first, inFlow ? t.alreadyFirst : t.alreadyBack])} onSelect={() => void cmd.order("back")} />
      <MenuItem label={t.group} hint={keys("cmd+g")} disabled={!el || locked} reason={elWhy()} onSelect={() => void cmd.group()} />
      <MenuItem
        label={t.ungroup}
        hint={keys("shift+cmd+g")}
        disabled={!el || locked || instance || !el.children}
        reason={why([!el, t.selectElementFirst], [locked, lockWhy], [instance, t.instanceCantUngroup], [!el?.children, t.nothingToUngroup])}
        onSelect={() => void cmd.ungroup()}
      />
      <MenuItem label={t.scaleMenu} hint="K" disabled={!el || locked || drawingPart} reason={why([!el, t.selectElementFirst], [locked, lockWhy], [drawingPart, t.drawingScalesWhole])} onSelect={onScale} />
      <MenuItem label={t.flipHorizontal} hint={keys("shift+h")} disabled={!el || locked || instance} reason={why([!el, t.selectElementFirst], [locked, lockWhy], [instance, t.instanceCantFlip])} onSelect={() => void cmd.flip("h")} />
      <MenuItem label={t.flipVertical} hint={keys("shift+v")} disabled={!el || locked || instance} reason={why([!el, t.selectElementFirst], [locked, lockWhy], [instance, t.instanceCantFlip])} onSelect={() => void cmd.flip("v")} />
      <MenuItem label={t.swapFillStroke} hint={keys("shift+x")} disabled={!el || locked} reason={elWhy()} onSelect={() => void cmd.swap()} />
      <MenuSeparator />
      <MenuItem label={t.detachInstance} disabled={!instance || locked} reason={why([!instance, t.detachWhy], [locked, lockWhy])} onSelect={onDetach} />
      {target.board && insertMenu(target.board)}
      <MenuItem label={t.wrapInFlex} hint={keys("shift+a")} disabled={!el || locked} reason={elWhy()} onSelect={() => void cmd.elAction("wrapFlex")} />
      <MenuItem label={t.wrapInGrid} disabled={!el || locked} reason={elWhy()} onSelect={() => void cmd.elAction("wrapGrid")} />
      <MenuSeparator />
      <MenuItem label={t.delete} hint={keys("backspace")} danger disabled={!el || locked} reason={elWhy()} onSelect={() => void cmd.del()} />
    </CascadeMenu>
  );
}
