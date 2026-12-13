// What a stretch of a scene is drawn from, declaration by declaration, so that editing one shot of a short
// (one scene file that imports the rest) doesn't draw the others again.
//
// While a stretch is drawn, Chrome notes which functions ran (`Profiler` coverage, scenePreview.mjs). With
// that list and the code, `stretchCode` answers the code the stretch depends on: the scene, everything it
// names, what those name, and so on, leaving out functions that never ran. Same code, same list, same
// picture: a run only reads what is in the answer, so a version where all of it is identical runs exactly
// the same way. A version where anything in it changed gives another hash.
//
// What could break that reasoning counts as a dependency, or turns the whole scene into one: statements
// that run on their own when a file loads, functions that write to something shared, and code that can't be
// read from outside (eval, require, imports with a computed name). When in doubt it says "changed": that
// only costs drawing the stretch again.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const CODE = [".tsx", ".ts", ".jsx", ".js", ".mjs"];
export const sha = (...parts) => {
  const h = crypto.createHash("sha256");
  for (const p of parts) h.update(p).update("\0");
  return h.digest("hex").slice(0, 24);
};

/** Methods that change what they are called on. A false one here only costs drawing a stretch again. */
const MUTATORS = /^(set|add|push|pop|shift|unshift|splice|sort|reverse|fill|copyWithin|delete|clear|remove|copy|sub|mul|multiply|divide|apply|lerp|slerp|normalize|negate|cross|compose|make|premultiply|invert|transpose|rotate|translate|scale|lookAt|update|merge|append|insert|write|put|store|register|define|assign|attach|reset|load|on[A-Z]|emit|dispatch|init)/;

const isNode = (v) => v && typeof v === "object" && typeof v.type === "string";
function children(node) {
  const out = [];
  for (const key in node) {
    if (key === "parent" || key === "type") continue;
    const v = node[key];
    if (Array.isArray(v)) out.push(...v.filter(isNode));
    else if (isNode(v)) out.push(v);
  }
  return out;
}

/** Data written another way (spaces, line ends) is the same data. */
function sameJson(bytes) {
  try {
    return JSON.stringify(JSON.parse(bytes.toString("utf8")));
  } catch {
    return bytes;
  }
}

const bare = (n) => {
  while (n && ["ParenthesizedExpression", "ChainExpression", "TSAsExpression", "TSNonNullExpression", "TSSatisfiesExpression"].includes(n.type)) n = n.expression;
  return n;
};
const isFunction = (n) => ["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"].includes(n?.type);

/** The names a pattern declares. */
function namesOf(p) {
  if (!p) return [];
  if (p.type === "Identifier") return [p.name];
  if (p.type === "ObjectPattern") return p.properties.flatMap((x) => namesOf(x.type === "RestElement" ? x.argument : x.value));
  if (p.type === "ArrayPattern") return p.elements.flatMap(namesOf);
  if (p.type === "AssignmentPattern") return namesOf(p.left);
  if (p.type === "RestElement") return namesOf(p.argument);
  return [];
}

const literal = (n) => (n?.type === "Literal" && typeof n.value === "string" ? n.value : null);
const keyName = (n) => (n?.type === "Identifier" || n?.type === "PrivateIdentifier" ? n.name : literal(n));
const memberName = (n) => (n.computed ? literal(n.property) : keyName(n.property));

/** Calls whose answer is a new list or object with the same things inside. */
const COPIES = /^(map|filter|slice|concat|flat|flatMap|entries|values|keys|from|fromEntries|of|toSorted|toReversed|toSpliced|with|split|matchAll)$/;
/** Globals that only answer new values. */
const PURE = new Set(["Math", "Number", "String", "JSON", "Date", "Boolean", "Symbol", "BigInt", "performance"]);

/**
 * What one top-level declaration (or statement) names, and what it writes to.
 * `names`: every identifier it uses, with the member read from it when that is all it uses (`A.Seq2`).
 * A local name that is also a module's counts as the module's: one dependency too many is only a redraw.
 *
 * To know what a write reaches, each expression has its origins, `[around, root, inside]`: a thing found `inside`
 * steps into the root (Infinity: anywhere in it), with `around` new containers holding it. `LIST.slice()` is
 * `[1, LIST, 1]`: pushing to it leaves LIST alone, but its elements are LIST's own.
 */
function readDeclaration(node) {
  const names = new Map();
  const use = (name, member) => {
    if (!names.has(name)) names.set(name, new Set());
    names.get(name).add(member ?? "*");
  };
  let opaque = false;
  const held = (list) => list.map(([a, r, i]) => [a + 1, r, i]);
  const part = (list) => list.map(([a, r, i]) => (a > 0 ? [a - 1, r, i] : [0, r, i + 1]));
  const within = (list) => list.map(([, r]) => [0, r, Infinity]);

  /** Local names that may be another thing under a second name, and what that is. */
  const alias = new Map();
  const link = (pattern, from) => {
    const list = pattern.type === "Identifier" ? from : within(from);
    for (const n of namesOf(pattern)) {
      if (!alias.has(n)) alias.set(n, new Map());
      for (const o of list) alias.get(n).set(o.join(" "), o);
    }
  };
  /** `box.part = thing` or `box.push(thing)`: the thing is now inside the box. */
  const putIn = (box, things) => {
    if (things.length) for (const [, r] of box) if (r.startsWith("name:")) link({ type: "Identifier", name: r.slice(5) }, held(things));
  };
  const calls = [];
  const written = [];

  const plain = (a) => (a?.type === "SpreadElement" ? a.argument : a);
  const originsOf = (e) => {
    e = bare(e);
    if (!e) return [];
    switch (e.type) {
      case "Identifier":
        return [[0, `name:${e.name}`, 0]];
      case "ThisExpression":
        return [[0, "this", 0]];
      case "MemberExpression":
        return part(originsOf(e.object));
      case "CallExpression": {
        const callee = bare(e.callee);
        const args = e.arguments.flatMap((a) => originsOf(plain(a)));
        if (callee.type === "Identifier") return [[0, `returned:${callee.name}`, Infinity], ...within(args)];
        if (callee.type !== "MemberExpression") return within(args);
        const method = memberName(callee) ?? "";
        const on = bare(callee.object);
        if (PURE.has(on.name)) return [];
        // A new canvas is nobody else's.
        if (on.name === "document" && /^createElement/.test(method)) return [];
        if (method === "assign" && on.name === "Object") return originsOf(plain(e.arguments[0]));
        if (COPIES.test(method)) return held(within([...(["Object", "Array"].includes(on.name) ? [] : originsOf(on)), ...args]));
        return within([...originsOf(on), ...args]);
      }
      case "AwaitExpression":
      case "YieldExpression":
        return originsOf(e.argument);
      case "AssignmentExpression":
        return originsOf(e.right);
      case "SequenceExpression":
        return originsOf(e.expressions.at(-1));
      case "ConditionalExpression":
        return [...originsOf(e.consequent), ...originsOf(e.alternate)];
      case "LogicalExpression":
        return [...originsOf(e.left), ...originsOf(e.right)];
      case "ArrayExpression":
      case "ObjectExpression":
        // Spreading copies the container, not what it holds.
        return (e.elements ?? e.properties).filter(Boolean).flatMap((x) => held(x.type === "SpreadElement" ? part(originsOf(x.argument)) : originsOf(x.type === "Property" ? x.value : x)));
      default:
        return [];
    }
  };

  const target = (e, fn) => {
    e = bare(e);
    if (!e) return;
    if (e.type === "Identifier") written.push({ own: e.name });
    else if (e.type === "MemberExpression") written.push({ to: originsOf(e.object), fn });
    else if (e.type === "ObjectPattern") e.properties.forEach((p) => target(p.type === "RestElement" ? p.argument : p.value, fn));
    else if (e.type === "ArrayPattern") e.elements.forEach((p) => target(p, fn));
    else if (e.type === "AssignmentPattern") target(e.left, fn);
    else if (e.type === "RestElement") target(e.argument, fn);
  };

  /** `given`: what a function passed to a call gets in its parameters. */
  const walk = (n, fn, fnName, given) => {
    if (isFunction(n)) {
      const inside = { name: n.id?.name ?? fnName ?? null, up: fn };
      for (const p of n.params) link(p, given ?? [[0, inside.name ? `param:${inside.name}` : "param:", 0]]);
      for (const p of n.params) patternUses(p, inside);
      walk(n.body, inside);
      return;
    }
    switch (n.type) {
      case "Identifier":
        use(n.name);
        return;
      case "MemberExpression": {
        const o = bare(n.object);
        const m = memberName(n);
        if (o.type === "Identifier" && m !== null) use(o.name, m);
        else walk(n.object, fn);
        if (n.computed) walk(n.property, fn);
        return;
      }
      case "VariableDeclarator":
        if (n.init) {
          link(n.id, originsOf(n.init));
          walk(n.init, fn, n.id.type === "Identifier" ? n.id.name : undefined);
        }
        patternUses(n.id, fn);
        return;
      case "ForOfStatement":
      case "ForInStatement": {
        const d = n.left.type === "VariableDeclaration" ? n.left.declarations[0].id : null;
        if (d) link(d, part(originsOf(n.right)));
        else target(n.left, fn);
        walk(n.left, fn);
        walk(n.right, fn);
        walk(n.body, fn);
        return;
      }
      case "Property":
      case "PropertyDefinition":
      case "MethodDefinition":
        if (n.computed) walk(n.key, fn);
        if (n.value) walk(n.value, fn, keyName(n.key) ?? undefined);
        return;
      case "LabeledStatement":
      case "CatchClause":
        walk(n.body, fn);
        return;
      case "BreakStatement":
      case "ContinueStatement":
      case "MetaProperty":
        return;
      case "ClassDeclaration":
      case "ClassExpression":
        if (n.superClass) walk(n.superClass, fn);
        walk(n.body, fn);
        return;
      case "ImportExpression":
      case "WithStatement":
        opaque = true;
        return;
      case "AssignmentExpression": {
        const left = bare(n.left);
        target(left, fn);
        if (left.type === "MemberExpression") putIn(originsOf(left.object), originsOf(n.right));
        else link(left, originsOf(n.right));
        walk(n.left, fn);
        walk(n.right, fn, left.type === "Identifier" ? left.name : left.type === "MemberExpression" ? (memberName(left) ?? undefined) : undefined);
        return;
      }
      case "UpdateExpression":
        target(n.argument, fn);
        break;
      case "UnaryExpression":
        if (n.operator === "delete") target(n.argument, fn);
        break;
      case "CallExpression":
      case "NewExpression": {
        const callee = bare(n.callee);
        const args = n.arguments.map((a) => originsOf(plain(a)));
        const on = callee.type === "MemberExpression" ? originsOf(callee.object) : null;
        const method = on ? (memberName(callee) ?? "*") : callee.type === "Identifier" ? callee.name : null;
        if (!on && ["eval", "require", "Function"].includes(method)) opaque = true;
        if (method) calls.push({ method, on, args, fn });
        if (on && MUTATORS.test(method)) putIn(on, args.flat());
        walk(n.callee, fn, undefined, isFunction(callee) ? within(args.flat()) : undefined);
        // A function given to a call gets parts of what the call works on (`LIST.forEach((x) => …)`).
        const around = within([...(on ?? []), ...args.flat(), ...(method && !on ? [[0, `returned:${method}`, Infinity]] : [])]);
        for (const a of n.arguments) walk(a, fn, undefined, isFunction(bare(a)) ? around : undefined);
        return;
      }
      default:
    }
    for (const c of children(n)) walk(c, fn);
  };
  /** Only a pattern's default values and computed keys read anything. */
  const patternUses = (p, fn) => {
    if (!p) return;
    if (p.type === "AssignmentPattern") {
      patternUses(p.left, fn);
      walk(p.right, fn);
    } else if (p.type === "ObjectPattern")
      for (const x of p.properties) {
        if (x.type === "RestElement") continue;
        if (x.computed) walk(x.key, fn);
        patternUses(x.value, fn);
      }
    else if (p.type === "ArrayPattern") p.elements.forEach((x) => patternUses(x, fn));
  };
  walk(node, null, node.type === "VariableDeclarator" && node.id.type === "Identifier" ? node.id.name : undefined);

  /** The roots a write to `list` reaches, through second names. */
  const reached = (list) => {
    const seen = new Set();
    const out = new Set();
    const go = ([around, r, inside]) => {
      const key = `${around} ${r} ${inside}`;
      if (seen.has(key)) return;
      seen.add(key);
      // Around in circles (`a = { a }`): as if it reached it.
      if (around === 0 || around > 6) out.add(r);
      if (around <= 6 && r.startsWith("name:"))
        for (const [a, root, i] of alias.get(r.slice(5))?.values() ?? []) go(inside < a ? [around + a - inside, root, i] : [around, root, Math.min(i + inside - a, 9) === 9 ? Infinity : i + inside - a]);
    };
    list.forEach(go);
    return out;
  };
  return {
    names,
    opaque,
    /** What it writes to, given the project's own names for "changes `this`" and "changes what it's given". */
    writes(changesThis, changesParam) {
      const out = { roots: new Map(), params: new Set(), self: new Set() };
      const add = (list, fn, assigned) => {
        for (const r of reached(list)) {
          if (r === "this") for (let f = fn; f; f = f.up) f.name && out.self.add(f.name);
          else if (r === "param:") for (let f = fn; f; f = f.up) f.name && out.params.add(f.name);
          else if (r.startsWith("param:")) out.params.add(r.slice(6));
          else out.roots.set(r, assigned || out.roots.get(r) === true);
        }
      };
      for (const w of written) w.own ? out.roots.set(`name:${w.own}`, true) : add(w.to, w.fn, true);
      for (const c of calls) {
        if (c.on && (c.method === "*" || MUTATORS.test(c.method) || changesThis.has(c.method))) add(c.on, c.fn, false);
        if (/^(assign|defineProperty|defineProperties|setPrototypeOf)$/.test(c.method)) add(c.args[0] ?? [], c.fn, true);
        else if (c.method === "*" || changesParam.has(c.method) || c.method === "apply" || c.method === "call") c.args.forEach((a) => add(a, c.fn, false));
        // `_jsx(Piece, { list })`: a component that changes its props.
        if (/^_?jsxs?(DEV)?$/.test(c.method)) for (const [, r] of c.args[0] ?? []) if (r.startsWith("name:") && changesParam.has(r.slice(5))) c.args.slice(1).forEach((a) => add(within(a), c.fn, false));
      }
      return out;
    },
  };
}

/**
 * Reads the scene's file and all the project's own files it imports. `transform(code, file)` turns TypeScript
 * into plain JavaScript without comments, and `parse(code)` gives its ESTree.
 */
export function readSceneCode({ projectDir, entry, transform, parse, read = (f) => fs.readFileSync(f) }) {
  const modules = new Map();
  const exists = (f) => {
    try {
      return fs.statSync(f).isFile();
    } catch {
      return false;
    }
  };
  const resolve = (from, spec) => {
    const clean = spec.replace(/[?#].*$/, "");
    const base = clean.startsWith("@project/") ? path.join(projectDir, clean.slice(9)) : clean.startsWith(".") || path.isAbsolute(clean) ? path.resolve(path.dirname(from), clean) : null;
    if (!base) return { outside: spec };
    const tries = [base, ...CODE.map((e) => base + e), `${base}.json`, ...CODE.map((e) => path.join(base, `index${e}`))];
    // TypeScript's habit of naming the compiled file.
    if (/\.m?jsx?$/.test(base)) tries.push(...[".ts", ".tsx"].map((e) => base.replace(/\.m?jsx?$/, e)));
    const file = tries.find(exists);
    return file ? { file } : { missing: spec };
  };
  let opaque = false;

  const load = (file) => {
    if (modules.has(file)) return;
    const rel = path.relative(projectDir, file).split(path.sep).join("/");
    const mod = { rel, decls: [], bindings: new Map(), imports: new Map(), exports: new Map(), stars: [], deps: [] };
    modules.set(file, mod);
    const bytes = read(file);
    if (!CODE.includes(path.extname(file))) {
      mod.asset = sha(path.extname(file) === ".json" ? sameJson(bytes) : bytes);
      return;
    }
    const code = transform(bytes.toString("utf8"), file);
    const tree = parse(code);
    const declare = (d) => {
      mod.decls.push(d);
      for (const n of d.names) mod.bindings.set(n, d);
      return d;
    };
    const make = (names, node, { fn = false, statement = false } = {}) => ({ id: `${rel}#${statement ? `@${mod.decls.length}` : names.join(",")}`, module: mod, names, text: code.slice(node.start, node.end), fn, statement, read: readDeclaration(node) });
    const dep = (spec) => {
      const r = resolve(file, spec);
      if (r.missing) opaque = true;
      if (r.file) {
        mod.deps.push(r.file);
        load(r.file);
      }
      return r;
    };
    const statement = (node) => {
      if (node.type === "FunctionDeclaration") return declare(make([node.id.name], node, { fn: true }));
      if (node.type === "ClassDeclaration") return declare(make([node.id.name], node));
      if (node.type === "VariableDeclaration") {
        for (const d of node.declarations) declare(make(namesOf(d.id), d, { fn: d.id.type === "Identifier" && node.kind === "const" && isFunction(bare(d.init)) }));
        return null;
      }
      if (node.type === "EmptyStatement") return null;
      return declare(make([], node, { statement: true }));
    };
    for (const node of tree.body) {
      if (node.type === "ImportDeclaration") {
        const r = dep(node.source.value);
        for (const s of node.specifiers) mod.imports.set(s.local.name, { ...r, name: s.type === "ImportNamespaceSpecifier" ? "*" : s.type === "ImportDefaultSpecifier" ? "default" : keyName(s.imported) });
      } else if (node.type === "ExportNamedDeclaration") {
        if (node.source) {
          const r = dep(node.source.value);
          for (const s of node.specifiers) mod.exports.set(keyName(s.exported), { from: r, name: keyName(s.local) });
        } else if (node.declaration) {
          const before = mod.decls.length;
          statement(node.declaration);
          for (const d of mod.decls.slice(before)) for (const n of d.names) mod.exports.set(n, { local: n });
        } else for (const s of node.specifiers) mod.exports.set(keyName(s.exported), { local: keyName(s.local) });
      } else if (node.type === "ExportDefaultDeclaration") {
        const d = node.declaration;
        if (d.type === "Identifier") mod.exports.set("default", { local: d.name });
        else if (d.id) {
          declare(make([d.id.name], d, { fn: d.type === "FunctionDeclaration" }));
          mod.exports.set("default", { local: d.id.name });
        } else {
          declare(make(["default"], d));
          mod.exports.set("default", { local: "default" });
        }
      } else if (node.type === "ExportAllDeclaration") {
        const r = dep(node.source.value);
        if (node.exported) mod.exports.set(keyName(node.exported), { from: r, name: "*" });
        else mod.stars.push(r);
      } else statement(node);
    }
  };
  load(path.resolve(entry));
  return link({ modules, entry: path.resolve(entry), opaque });
}

/** Joins every name to its declaration, and finds what writes to what. */
function link({ modules, entry, opaque }) {
  const decls = [...modules.values()].flatMap((m) => m.decls);
  const fileOf = new Map([...modules].map(([file, m]) => [m, file]));

  /** Where an export of a file comes from: declarations, files that aren't code, or packages. */
  const exported = (file, name, seen = new Set()) => {
    const mod = modules.get(file);
    if (!mod) return [];
    if (mod.asset) return [{ asset: mod }];
    const key = `${file}\0${name}`;
    if (seen.has(key)) return [];
    seen.add(key);
    if (name === "*") {
      const names = new Set(mod.exports.keys());
      return [...[...names].flatMap((n) => exported(file, n, seen)), ...mod.stars.flatMap((s) => (s.file ? exported(s.file, "*", seen) : [{ outside: s.outside }]))];
    }
    const e = mod.exports.get(name);
    if (e?.local) return local(mod, e.local, "*", seen);
    if (e?.from) return e.from.file ? exported(e.from.file, e.name, seen) : [{ outside: `${e.from.outside}#${e.name}` }];
    return mod.stars.flatMap((s) => (s.file ? exported(s.file, name, seen) : [{ outside: `${s.outside}#${name}` }]));
  };
  const local = (mod, name, member, seen) => {
    const d = mod.bindings.get(name);
    if (d) return [{ decl: d }];
    const i = mod.imports.get(name);
    if (!i) return null;
    if (!i.file) return [{ outside: `${i.outside}#${i.name}` }];
    // `A.Seq2`, with `import * as A`: only that export.
    if (i.name === "*" && member !== "*") return exported(i.file, member, seen);
    return exported(i.file, i.name, seen);
  };

  for (const d of decls) {
    const edges = new Map();
    for (const [name, members] of d.read.names) {
      if (d.names.includes(name)) continue;
      for (const m of members) {
        const to = local(d.module, name, m);
        if (to) edges.set(`${name}.${m}`, to);
      }
    }
    d.edges = edges;
    if (d.read.opaque) opaque = true;
  }

  // Names of functions that change `this` or what they're given, until no new one comes up.
  const changesThis = new Set();
  const changesParam = new Set();
  for (let more = true; more; ) {
    more = false;
    for (const d of decls) {
      const { params, self } = d.read.writes(changesThis, changesParam);
      for (const [from, to] of [[params, changesParam], [self, changesThis]]) for (const n of from) if (!to.has(n)) (to.add(n), (more = true));
    }
  }

  // Who writes to each shared thing. Writing to what belongs to nobody here (a global, a package's object)
  // can reach anything, so whoever does it counts for every stretch.
  const writers = new Map();
  const everywhere = new Set();
  const writesTo = (to, by) => {
    if (to === by) return;
    if (!writers.has(to)) writers.set(to, new Set());
    writers.get(to).add(by);
  };
  for (const d of decls) {
    for (const [root, assigned] of d.read.writes(changesThis, changesParam).roots) {
      const name = root.slice(root.indexOf(":") + 1);
      const to = local(d.module, name, "*");
      if (root.startsWith("returned:")) {
        // What a function of the project gives may be something shared it reads.
        for (const t of to ?? []) if (t.decl?.fn) for (const list of t.decl.edges.values()) for (const x of list) if (x.decl && !x.decl.fn) writesTo(x.decl, d);
      } else if (!to) {
        // Not a name of this file: a global when it's assigned through (`window.x = 1`), else a local.
        if (assigned && GLOBALS.has(name)) everywhere.add(d);
      } else if (!d.names.includes(name)) {
        for (const t of to) {
          if (t.decl) writesTo(t.decl, d);
          else if (t.outside && assigned) everywhere.add(d);
        }
      }
    }
  }

  // Which declarations that run on load reach each function: if it writes, they may be who made it write.
  const back = new Map();
  for (const d of decls) for (const list of d.edges.values()) for (const t of list) if (t.decl) (back.get(t.decl) ?? back.set(t.decl, new Set()).get(t.decl)).add(d);
  const runOnLoad = (d) => {
    const out = new Set();
    const seen = new Set([d]);
    const queue = [d];
    while (queue.length) {
      const x = queue.pop();
      if (!x.fn) out.add(x);
      for (const b of back.get(x) ?? []) if (!seen.has(b)) (seen.add(b), queue.push(b));
    }
    return out;
  };

  return { modules, entry, opaque, decls, writers, everywhere, runOnLoad, exported, fileOf };
}

const GLOBALS = new Set(["window", "globalThis", "self", "document", "Object", "Array", "Math", "String", "Number", "Map", "Set", "Date", "JSON", "Promise", "navigator", "console", "process", "HTMLCanvasElement", "CanvasRenderingContext2D"]);

/**
 * The code a stretch was drawn from, as a hash. `idle`: the functions known not to have run while it was
 * drawn (`idleFunctions`); one that isn't there counts as used.
 */
export function stretchCode(graph, exportName, idle = new Set()) {
  const all = () => sha("all", ...[...graph.modules.values()].sort((a, b) => (a.rel < b.rel ? -1 : 1)).flatMap((m) => [m.rel, m.asset ?? m.decls.map((d) => d.text).join("\n")]));
  if (graph.opaque) return { hash: all(), parts: null };
  const root = graph.exported(graph.entry, exportName);
  if (!root.length) return { hash: all(), parts: null };

  const inside = new Set();
  const assets = new Set();
  const queue = [];
  const skipped = (d) => d.fn && d.names.every((n) => idle.has(n));
  const take = (t, forced) => {
    if (t.asset) assets.add(t.asset);
    if (t.decl && !inside.has(t.decl) && (forced || !skipped(t.decl))) (inside.add(t.decl), queue.push(t.decl));
  };
  root.forEach((t) => take(t, true));
  for (const m of graph.modules.values()) {
    for (const d of m.decls) if (d.statement) take({ decl: d });
    // Files that aren't code and were imported for what they do (a stylesheet).
    if (m.asset && /\.css$/.test(m.rel)) assets.add(m);
  }
  const writer = (w) => {
    if (skipped(w)) return;
    take({ decl: w });
    if (w.fn) for (const d of graph.runOnLoad(w)) take({ decl: d });
  };
  graph.everywhere.forEach(writer);
  while (queue.length) {
    const d = queue.pop();
    for (const list of d.edges.values()) for (const t of list) take(t);
    for (const w of graph.writers.get(d) ?? []) writer(w);
  }

  const describe = (d) =>
    [d.id, d.text, ...[...d.edges].map(([name, to]) => `${name}=${to.map((t) => t.outside ?? t.asset?.rel ?? t.decl.id).sort().join("+")}`).sort()].join("\n");
  const parts = [...inside].map((d) => [d.id, sha(describe(d))]).concat([...assets].map((m) => [m.rel, m.asset]));
  parts.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return { hash: sha("parts", ...parts.flat()), parts };
}

/** The names a function of ours may have in the bundle: webpack joins files into one and renames what clashes
 *  (`Queue` becomes `farm_toll_Queue` or `Queue_0`). */
function ownNames(name) {
  const out = new Set();
  for (const x of [name, name.replace(/_\d+$/, "")]) {
    out.add(x);
    for (let i = x.indexOf("_"); i >= 0; i = x.indexOf("_", i + 1)) out.add(x.slice(i + 1));
  }
  return out;
}

/**
 * The scene's functions that Chrome listed and never saw run, from the pages' coverage
 * (`[{ functionName, ranges }]`). One that ran in any page, or that Chrome didn't list as many times as the code
 * declares it, isn't idle.
 */
export function idleFunctions(graph, pages) {
  const declared = new Map();
  for (const d of graph.decls) if (d.fn) for (const n of d.names) declared.set(n, (declared.get(n) ?? 0) + 1);
  const idle = new Set(declared.keys());
  for (const functions of pages) {
    const listed = new Map();
    for (const { functionName, ranges } of functions) {
      if (!functionName) continue;
      for (const n of ownNames(functionName)) {
        if (!declared.has(n)) continue;
        listed.set(n, (listed.get(n) ?? 0) + 1);
        if (ranges[0]?.count !== 0) idle.delete(n);
      }
    }
    for (const n of idle) if ((listed.get(n) ?? 0) < declared.get(n)) idle.delete(n);
  }
  return pages.length ? idle : new Set();
}
