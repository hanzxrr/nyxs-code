import { useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { FileIcon } from "@/components/views/FileIcon";
import { Counts } from "./DiffBody";
import { LazyList } from "./LazyList";
import type { DiffFile } from "./parse";
import { buildTree, treeRows, type TreeRow } from "./tree";

const ROW_HEIGHT = 26;
const keyOf = ({ node }: TreeRow) => (node.file ? node.path : `${node.path}/`);
const rowHeight = () => ROW_HEIGHT;

/** The changed files in their folders, which fold. */
export function FileTree({ files, onPick, active, root }: {
  files: DiffFile[];
  onPick: (path: string) => void;
  active: string | null;
  /** What scrolls. */
  root: React.RefObject<HTMLElement | null>;
}) {
  const [folded, setFolded] = useState<Set<string>>(() => new Set());
  const tree = useMemo(() => buildTree(files), [files]);
  const rows = useMemo(() => treeRows(tree, folded), [tree, folded]);
  const toggle = (path: string) =>
    setFolded((s) => { const n = new Set(s); if (n.has(path)) n.delete(path); else n.add(path); return n; });
  return (
    <LazyList items={rows} keyOf={keyOf} height={rowHeight} wanted={null} root={root}>
      {({ node, depth }) => {
        const f = node.file;
        return f ? (
          <button
            key={keyOf({ node, depth })}
            type="button"
            onClick={() => onPick(f.path)}
            style={{ paddingLeft: depth * 12 + 8 }}
            className={cn(
              "w-full flex items-center gap-1.5 py-[3px] pr-2 rounded-md text-left text-[13px] transition-colors",
              active === f.path ? "bg-bg-200 text-text-100" : "text-text-200 hover:bg-bg-200/70",
            )}
          >
            <FileIcon name={node.name} className="!w-3.5 !h-3.5" />
            <span className="min-w-0 flex-1 truncate">{node.name}</span>
            <Counts added={f.added} removed={f.removed} />
          </button>
        ) : (
          <button
            key={keyOf({ node, depth })}
            type="button"
            onClick={() => toggle(node.path)}
            style={{ paddingLeft: depth * 12 + 4 }}
            className="w-full flex items-center gap-1 py-[3px] pr-2 rounded-md text-left text-[13px] text-text-200 hover:bg-bg-200/70 transition-colors"
          >
            <ChevronDown className={cn("w-3.5 h-3.5 shrink-0 text-text-400 transition-transform", folded.has(node.path) && "-rotate-90")} />
            <span className="min-w-0 truncate">{node.name}</span>
          </button>
        );
      }}
    </LazyList>
  );
}
