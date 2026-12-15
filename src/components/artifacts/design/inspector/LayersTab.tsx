import { plainNoteText } from "@/lib/artifacts/design/noteMarkup";
import type { MenuTarget } from "../DesignMenus";
import { useEffect, useState, type ComponentType } from "react";
import {
  ArrowUpRight,
  Box,
  Circle,
  Columns2,
  Eye,
  EyeOff,
  Grid2x2,
  Hash,
  Image,
  Link,
  List,
  Lock,
  Minus,
  Slash,
  MousePointerClick,
  Pencil,
  Rows2,
  Square,
  StickyNote,
  Table,
  Type,
  Video,
} from "@/components/artifacts/design/claudeIcons";
import { ChevronRight } from "@/components/artifacts/design/claudeIconsBasic";
import { cn } from "@/lib/utils";
import { ask, onPageEvent, type LayerNode } from "@/lib/artifacts/design/boardBridge";
import type { ArtboardItem, CanvasItem, Page } from "@/lib/artifacts/design/model";
import { frameFor, boardOfWindow } from "@/lib/artifacts/design/frames";
import type { Commands, Selection } from "../commands";
import { EmptyHint } from "./fields";

type Icon = ComponentType<{ className?: string }>;

const NODE_ICON: Record<string, Icon> = {
  column: Rows2,
  row: Columns2,
  text: Type,
  heading: Type,
  frame: Hash,
  grid: Grid2x2,
  rect: Square,
  oval: Circle,
  line: Slash,
  vector: Pencil,
  image: Image,
  video: Video,
  table: Table,
  list: List,
  link: Link,
  button: MousePointerClick,
  input: Square,
  divider: Minus,
  component: Box,
};

/** The components' color. */
const COMPONENT = "text-[#785ee8]";

function pieceIcon(i: CanvasItem): Icon {
  if (i.kind === "artboard") return i.component ? Box : Hash;
  if (i.kind === "note") return i.style === "note" ? StickyNote : Type;
  return i.shape === "image" ? Image : i.shape === "rect" ? Square : i.shape === "oval" ? Circle : i.shape === "line" ? Slash : i.shape === "arrow" ? ArrowUpRight : Pencil;
}

const ROW = "group/layer relative flex h-7 w-full items-center gap-1.5 rounded-[6px] pr-1 text-left text-[12px]";
/** Layers that can hold others: a drop in their middle goes inside them. */
const HOLDS = new Set(["column", "row", "frame", "grid", "list"]);
type Where = "before" | "after" | "into";

/** The page's layers: the loose pieces first, then each artboard, whose open one
 *  shows its page's tree. Click selects, double click renames, the eye hides, the lock unlocks. */
export function LayersTab({
  page,
  sel,
  setSel,
  cmd,
  onRenameBoard,
  onReorder,
  cover,
  onMenu,
  t,
}: {
  page: Page;
  sel: Selection;
  setSel: (s: Selection) => void;
  cmd: Commands;
  onRenameBoard: (id: string) => void;
  onReorder: (id: string, before: string | null) => void;
  /** The artboard used as the design's thumbnail (marked in its row). */
  cover?: string;
  /** A row's right-click menu: the canvas's for a piece or artboard, the element's for a layer. */
  onMenu: (target: MenuTarget, x: number, y: number) => void;
  t: Record<string, string>;
}) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [trees, setTrees] = useState<Record<string, LayerNode | null>>({});
  const [renaming, setRenaming] = useState<{ board: string; id: string; value: string } | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  // A layer dragged in an artboard's tree, and where it would land: before or after
  // a layer (its top or bottom quarter), or into one that holds others (its middle).
  const [dragNode, setDragNode] = useState<{ board: string; id: string } | null>(null);
  const [drop, setDrop] = useState<{ board: string; id: string; where: Where } | null>(null);
  const moveNode = async (from: { board: string; id: string }, to: { board: string; id?: string; where?: Where }) => {
    if (from.board === to.board) {
      if (to.id) await ask(frameFor(to.board), "action", { target: from.id, name: "place", arg: { ref: to.id, where: to.where } });
      return;
    }
    // To another artboard: a copy there, then the original goes.
    const html = await ask<string>(frameFor(from.board), "action", { target: from.id, name: "lift" });
    if (!html) return;
    const placed = await ask<string>(frameFor(to.board), "insert", { html });
    if (!placed) return;
    if (to.id) await ask(frameFor(to.board), "action", { target: placed, name: "place", arg: { ref: to.id, where: to.where } });
    await ask(frameFor(from.board), "action", { target: from.id, name: "delete" });
  };
  const selectedBoard = sel.el?.board ?? page.items.find((i) => i.kind === "artboard" && sel.items.includes(i.id))?.id;
  const shownBoards = page.items.filter((i): i is ArtboardItem => i.kind === "artboard" && (open[i.id] ?? i.id === selectedBoard));

  // The open artboards' trees, read again when their pages change.
  const key = shownBoards.map((b) => b.id).join(",");
  useEffect(() => {
    let alive = true;
    const load = (id: string) =>
      void ask<LayerNode>(frameFor(id), "tree").then((tree) => {
        if (alive) setTrees((cur) => ({ ...cur, [id]: tree }));
      });
    key.split(",").filter(Boolean).forEach(load);
    const off = onPageEvent((win, e) => {
      const id = boardOfWindow(win)?.replace(/@.*$/, "");
      if (id && e.type === "changed" && key.split(",").includes(id)) load(id);
    });
    return () => {
      alive = false;
      off();
    };
  }, [key]);

  const pieces = page.items.filter((i) => i.kind !== "artboard").reverse();
  const boards = page.items.filter((i): i is ArtboardItem => i.kind === "artboard").reverse();
  if (!page.items.length) return <EmptyHint hint={t.noElements} />;

  const pieceName = (i: CanvasItem) => (i.kind === "note" ? plainNoteText(i.text).split("\n")[0].slice(0, 40) || (i.style === "note" ? t.note : t.text) : i.kind === "shape" ? (i.shape === "image" ? i.alt || t.picture : (t[`shape_${i.shape}`] ?? i.shape)) : i.title);

  const node = (board: string, n: LayerNode, depth: number) => {
    const isOpen = open[`${board}:${n.id}`] ?? depth < 1;
    const on = sel.el?.board === board && sel.el.info.id === n.id;
    const Icon = NODE_ICON[n.kind] ?? Box;
    const name = n.name || (n.text && (n.kind === "text" || n.kind === "heading" || n.kind === "button" || n.kind === "link" || n.kind === "component") ? n.text : n.tag);
    const isComponent = n.kind === "component";
    return (
      <div key={n.id}>
        <div
          role="treeitem"
          tabIndex={-1}
          aria-selected={on}
          aria-expanded={n.children.length ? isOpen : undefined}
          onClick={() => void ask(frameFor(board), "select", { target: n.id, scroll: true })}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            void ask(frameFor(board), "select", { target: n.id }).then(() => onMenu({ kind: "element", board, href: n.href }, e.clientX, e.clientY));
          }}
          onDoubleClick={() => setRenaming({ board, id: n.id, value: n.name || name })}
          draggable
          onDragStart={(e) => {
            e.stopPropagation();
            setDragNode({ board, id: n.id });
          }}
          onDragOver={(e) => {
            if (!dragNode || (dragNode.board === board && dragNode.id === n.id)) return;
            e.preventDefault();
            e.stopPropagation();
            const r = e.currentTarget.getBoundingClientRect();
            const f = (e.clientY - r.top) / r.height;
            const holds = n.children.length > 0 || HOLDS.has(n.kind);
            const where: Where = holds ? (f < 0.25 ? "before" : f > 0.75 ? "after" : "into") : f < 0.5 ? "before" : "after";
            if (drop?.id !== n.id || drop.where !== where || drop.board !== board) setDrop({ board, id: n.id, where });
          }}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (dragNode && drop) void moveNode(dragNode, drop);
            setDragNode(null);
            setDrop(null);
          }}
          onDragEnd={() => {
            setDragNode(null);
            setDrop(null);
          }}
          className={cn(
            ROW,
            on ? "bg-accent/15 text-text-100" : "text-text-200 hover:bg-bg-200",
            n.hidden && "opacity-50",
            dragNode?.id === n.id && dragNode.board === board && "opacity-50",
            drop?.id === n.id && drop.board === board && drop.where === "into" && "ring-2 ring-inset ring-accent",
          )}
          style={{ paddingLeft: 6 + (depth + 1) * 16 }}
        >
          {drop?.id === n.id && drop.board === board && drop.where !== "into" && <span aria-hidden className={cn("pointer-events-none absolute inset-x-1 h-0.5 rounded-full bg-accent", drop.where === "after" ? "-bottom-px" : "-top-px")} />}
          <button
            type="button"
            aria-label={(isOpen ? t.collapse : t.expand).replace("{name}", name)}
            onClick={(e) => {
              e.stopPropagation();
              setOpen((o) => ({ ...o, [`${board}:${n.id}`]: !isOpen }));
            }}
            className={cn("flex h-4 w-4 shrink-0 items-center justify-center text-text-400", !n.children.length && "invisible")}
          >
            <ChevronRight className={cn("h-3 w-3 transition-transform", isOpen && "rotate-90")} />
          </button>
          <Icon className={cn("h-3.5 w-3.5 shrink-0", isComponent ? COMPONENT : "text-text-400")} />
          {renaming?.id === n.id && renaming.board === board ? (
            <RenameInput
              value={renaming.value}
              label={t.layerName}
              onDone={(v) => {
                setRenaming(null);
                if (v !== null) void ask(frameFor(board), "action", { target: n.id, name: "rename", arg: v });
              }}
            />
          ) : (
            <span className={cn("min-w-0 flex-1 truncate", isComponent && COMPONENT)}>{name}</span>
          )}
          {n.href && <Link className="h-3 w-3 shrink-0 text-text-400" />}
          {n.locked && (
            <button type="button" aria-label={t.unlockName.replace("{name}", name)} onClick={(e) => (e.stopPropagation(), void ask(frameFor(board), "action", { target: n.id, name: "lock" }))} className="flex h-5 w-5 items-center justify-center text-text-400 hover:text-text-100">
              <Lock className="h-3 w-3" />
            </button>
          )}
          <button
            type="button"
            aria-label={(n.hidden ? t.showName : t.hideName).replace("{name}", name)}
            onClick={(e) => {
              e.stopPropagation();
              void ask(frameFor(board), "action", { target: n.id, name: "hide" });
            }}
            className={cn("flex h-5 w-5 items-center justify-center text-text-400 hover:text-text-100", !n.hidden && "opacity-0 group-hover/layer:opacity-100")}
          >
            {n.hidden ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
          </button>
        </div>
        {isOpen && n.children.map((c) => node(board, c, depth + 1))}
      </div>
    );
  };

  const piece = (i: CanvasItem) => {
    const Icon = pieceIcon(i);
    const on = sel.items.includes(i.id);
    const isBoard = i.kind === "artboard";
    const isOpen = isBoard && (open[i.id] ?? i.id === selectedBoard);
    const tree = isBoard ? trees[i.id] : null;
    return (
      <div key={i.id}>
        <div
          role="treeitem"
          tabIndex={-1}
          aria-selected={on}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!on) setSel({ items: [i.id], el: null });
            onMenu(isBoard && (on ? sel.items.length === 1 : true) ? { kind: "board", id: i.id } : { kind: "items" }, e.clientX, e.clientY);
          }}
          draggable
          onDragStart={() => setDragging(i.id)}
          onDragOver={(e) => e.preventDefault()}
          onDrop={() => {
            // A layer dropped on another artboard's row moves into that artboard.
            if (dragNode && isBoard && dragNode.board !== i.id) void moveNode(dragNode, { board: i.id });
            else if (dragging && dragging !== i.id) onReorder(dragging, i.id);
            setDragging(null);
            setDragNode(null);
            setDrop(null);
          }}
          onClick={(e) => setSel({ items: e.shiftKey ? (on ? sel.items.filter((x) => x !== i.id) : [...sel.items, i.id]) : [i.id], el: null })}
          onDoubleClick={() => isBoard && onRenameBoard(i.id)}
          className={cn(ROW, on ? "bg-accent/15 text-text-100" : "text-text-200 hover:bg-bg-200", dragging === i.id && "opacity-50")}
          style={{ paddingLeft: 6 }}
        >
          <button
            type="button"
            aria-label={(isOpen ? t.collapse : t.expand).replace("{name}", pieceName(i))}
            onClick={(e) => {
              e.stopPropagation();
              setOpen((o) => ({ ...o, [i.id]: !isOpen }));
            }}
            className={cn("flex h-4 w-4 shrink-0 items-center justify-center text-text-400", !isBoard && "invisible")}
          >
            <ChevronRight className={cn("h-3 w-3 transition-transform", isOpen && "rotate-90")} />
          </button>
          <Icon className={cn("h-3.5 w-3.5 shrink-0", isBoard && i.component ? COMPONENT : "text-text-400")} />
          <span className={cn("min-w-0 flex-1 truncate", isBoard && i.component && COMPONENT)}>{pieceName(i)}</span>
          {isBoard && cover === i.id && <Image className="h-3 w-3 shrink-0 text-text-400" aria-label={t.thumbnail} />}
          {i.locked && (
            <button type="button" aria-label={t.unlockName.replace("{name}", pieceName(i))} onClick={(e) => (e.stopPropagation(), setSel({ items: [i.id], el: null }), void cmd.lock())} className="flex h-5 w-5 items-center justify-center text-text-400 hover:text-text-100">
              <Lock className="h-3 w-3" />
            </button>
          )}
        </div>
        {isOpen && tree?.children.map((c) => node(i.id, c, 0))}
        {isOpen && tree && !tree.children.length && <p className="py-1 pl-10 text-[11px] text-text-400">{t.noElements}</p>}
      </div>
    );
  };

  return (
    <div
      role="tree"
      aria-label={t.layers}
      className="px-1.5 py-1.5"
      data-testid="dc-outline"
      onKeyDown={(e) => {
        const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="treeitem"]')];
        const at = rows.indexOf(document.activeElement as HTMLElement);
        const go = (i: number) => {
          const row = rows[Math.max(0, Math.min(rows.length - 1, i))];
          row?.focus();
          row?.click();
        };
        if (e.key === "ArrowDown") go(at + 1);
        else if (e.key === "ArrowUp") go(at - 1);
        else if (e.key === "Home") go(0);
        else if (e.key === "End") go(rows.length - 1);
        else if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && at >= 0) {
          const row = rows[at];
          const expanded = row.getAttribute("aria-expanded");
          const toggle = row.querySelector<HTMLButtonElement>("button");
          if ((e.key === "ArrowRight" && expanded === "false") || (e.key === "ArrowLeft" && expanded === "true")) toggle?.click();
        } else if ((e.key === "Enter" || e.key === " ") && at >= 0) rows[at].click();
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      {pieces.map(piece)}
      {boards.map(piece)}
    </div>
  );
}

function RenameInput({ value, label, onDone }: { value: string; label: string; onDone: (v: string | null) => void }) {
  const [text, setText] = useState(value);
  return (
    <input
      autoFocus
      aria-label={label}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onFocus={(e) => e.currentTarget.select()}
      onClick={(e) => e.stopPropagation()}
      onBlur={() => onDone(text)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") onDone(text);
        if (e.key === "Escape") onDone(null);
      }}
      className="h-5 min-w-0 flex-1 rounded-[4px] border border-accent bg-bg-0 px-1 text-[12px] text-text-100 outline-none"
    />
  );
}
