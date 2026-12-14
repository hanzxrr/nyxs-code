import type { DiffFile } from "./parse";

// ── File tree ──────────────────────────────────────────────────────────────

export interface TreeNode {
  name: string;
  path: string;
  children: TreeNode[];
  file?: DiffFile;
}

const byName = new Intl.Collator(undefined, { sensitivity: "base" });

export function buildTree(files: DiffFile[]): TreeNode[] {
  const root: TreeNode = { name: "", path: "", children: [] };
  // Each node by its path, a folder's with a slash: a file and a folder can be called the same.
  const nodes = new Map<string, TreeNode>();
  for (const f of files) {
    const parts = f.path.split("/");
    let node = root;
    parts.forEach((part, i) => {
      const path = parts.slice(0, i + 1).join("/");
      const key = i < parts.length - 1 ? `${path}/` : path;
      let child = nodes.get(key);
      if (!child) {
        child = { name: part, path, children: [], file: i === parts.length - 1 ? f : undefined };
        nodes.set(key, child);
        node.children.push(child);
      }
      node = child;
    });
  }
  // Folders with a single folder inside read as one line: ".claude/skills/nyxs-tooltips".
  const compress = (n: TreeNode): TreeNode => {
    let cur = n;
    while (!cur.file && cur.children.length === 1 && !cur.children[0].file) {
      const only = cur.children[0];
      cur = { ...only, name: cur.name ? `${cur.name}/${only.name}` : only.name };
    }
    return { ...cur, children: cur.children.map(compress) };
  };
  const sort = (nodes: TreeNode[]): TreeNode[] =>
    nodes
      .map((n) => ({ ...n, children: sort(n.children) }))
      .sort((x, y) => (!x.file !== !y.file ? (x.file ? 1 : -1) : byName.compare(x.name, y.name)));
  return sort(root.children.map(compress));
}

export interface TreeRow {
  node: TreeNode;
  depth: number;
}

/** The tree's rows from top to bottom, without what is inside the `folded` folders. */
export function treeRows(nodes: TreeNode[], folded: ReadonlySet<string>): TreeRow[] {
  const rows: TreeRow[] = [];
  const add = (list: TreeNode[], depth: number) => {
    for (const node of list) {
      rows.push({ node, depth });
      if (!node.file && !folded.has(node.path)) add(node.children, depth + 1);
    }
  };
  add(nodes, 0);
  return rows;
}

export function splitPath(path: string): { name: string; dir: string } {
  const i = path.lastIndexOf("/");
  return i < 0 ? { name: path, dir: "" } : { name: path.slice(i + 1), dir: path.slice(0, i) };
}
