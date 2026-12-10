import { parse } from "acorn";
import { transform } from "sucrase";

/**
 * A compiler for Claude Code's theme shader language ('claude-code/shader'): the TypeScript file a
 * theme's `<Shader module="./x.ts">` names, turned into the GLSL ES 3.00 passes `player.ts` plays.
 *
 * The file is never run. It is evaluated here, at compile time, by a partial evaluator: numbers,
 * lists, records, tables and functions known while reading fold away (every function call is
 * inlined, every `for...of` unrolled), and what depends on the frame (time, the pixel, a buffer's
 * texels) becomes GLSL. A runtime `if` or a `for` with known bounds stays a GLSL `if`/`for`; a `let`
 * that such a block assigns becomes a GLSL variable, declared where its value was last known.
 * The language's rules (no NaN, `smoothstep` edges in either order, ints that wrap) are kept by
 * small helpers in every shader. Anything the language refuses throws a ShaderError with its line.
 */

// The AST from acorn, walked by node type: a compiler over a dynamic tree.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

export type BufferFilter = "linear" | "nearest" | "mipmap";

export interface ShaderBuffer {
  id: number;
  name: string;
  /** Texels a point. */
  scale?: number;
  /** Texels, fixed. */
  size?: [number, number];
  float?: 16 | 32;
  filter: BufferFilter;
  wrap: "clamp" | "repeat";
  repeat: number;
  once: boolean;
  /** Has a color function (else it's a target for shapes only). */
  body: boolean;
}

export type ShaderPass =
  | { kind: "buffer"; buffer: number; frag: string | null }
  | { kind: "picture"; frag: string }
  | {
      kind: "shapes";
      vert: string;
      frag: string;
      count: number;
      instances: number;
      draw: "triangles" | "strip" | "points" | "lines";
      /** A buffer's id, or null for the picture. */
      into: number | null;
      blend: "over" | "add";
      clear: boolean;
    };

export interface ShaderProgram {
  fps: 30 | 60;
  buffers: ShaderBuffer[];
  passes: ShaderPass[];
  values: { name: string; low: number; high: number }[];
}

export class ShaderError extends Error {
  readonly line?: number;
  constructor(message: string, line?: number) {
    super(line ? `line ${line}: ${message}` : message);
    this.name = "ShaderError";
    this.line = line;
  }
}

/** Thrown where a value must be known while reading; a GLSL loop retries by unrolling. */
class NeedConst extends ShaderError {}

// ---- Values ---------------------------------------------------------------------------------

type GT = "float" | "vec2" | "vec3" | "vec4" | "int" | "bool";

interface Ph {
  text: string;
}
type Line = string | Ph;

class Block {
  lines: Line[] = [];
  /** The placeholder just before the runtime structure being written in this block, if any. */
  open: Ph | null = null;
}

interface Slot {
  v: V;
  mutable: boolean;
  /** The block the binding was declared in (null at the module's top level). */
  block: Block | null;
  gvar?: { name: string; t: GT };
}

interface Closure {
  k: "fn";
  node: Node;
  env: Env;
}

interface BufVal {
  k: "buf";
  buf: ShaderBuffer;
  color: Closure | null;
}

interface TableVal {
  k: "table";
  id: number;
  rows: number[][];
  width: number;
  isInt: boolean;
}

interface PassVal {
  k: "pass";
  pass: { kind: "picture"; color: Closure } | { kind: "shapes"; opts: Record<string, V>; place: Closure; paint: Closure; line?: number };
}

type V =
  | { k: "num"; v: number }
  | { k: "int"; v: number }
  | { k: "bool"; v: boolean }
  | { k: "str"; v: string }
  | { k: "undef" }
  | { k: "rt"; t: GT; c: string; cv?: number[] }
  | { k: "arr"; items: Slot[]; g?: { name: string; t: GT } }
  | { k: "obj"; props: Map<string, Slot> }
  | Closure
  | { k: "builtin"; name: string }
  | BufVal
  | TableVal
  | PassVal
  | { k: "scene" }
  | { k: "pointers" }
  | { k: "program"; fps: 30 | 60; passes: V[] };

class Env {
  vars = new Map<string, Slot>();
  readonly parent: Env | null;
  constructor(parent: Env | null) {
    this.parent = parent;
  }
  lookup(name: string): Slot | null {
    return this.vars.get(name) ?? this.parent?.lookup(name) ?? null;
  }
}

const WIDTH: Record<GT, number> = { float: 1, vec2: 2, vec3: 3, vec4: 4, int: 1, bool: 1 };
const VEC: GT[] = ["float", "float", "vec2", "vec3", "vec4"];
const IVEC = ["int", "int", "ivec2", "ivec3", "ivec4"];

const isNumeric = (v: V): boolean => v.k === "num" || v.k === "int" || v.k === "bool" || v.k === "rt";
const constSlot = (v: V): Slot => ({ v, mutable: false, block: null });

/** A float literal GLSL reads as one. */
function fl(n: number): string {
  if (!Number.isFinite(n)) throw new ShaderError("a number that isn't finite");
  if (Object.is(n, -0)) n = 0;
  let s = String(n);
  if (!/[.e]/.test(s)) s += ".0";
  return n < 0 ? `(${s})` : s;
}

function il(n: number): string {
  n |= 0;
  if (n === -2147483648) return "(-2147483647-1)";
  return n < 0 ? `(${n})` : String(n);
}

/** What GLSL type a numeric value has. */
function typeOf(v: V): GT {
  switch (v.k) {
    case "num":
      return "float";
    case "int":
      return "int";
    case "bool":
      return "bool";
    case "rt":
      return v.t;
    default:
      throw new ShaderError(`expected a number, got ${describe(v)}`);
  }
}

function describe(v: V): string {
  switch (v.k) {
    case "arr":
      return "a list";
    case "obj":
      return "a record";
    case "fn":
      return "a function";
    case "str":
      return "a string";
    case "undef":
      return "undefined";
    case "buf":
      return "a buffer";
    case "table":
      return "a table";
    default:
      return v.k;
  }
}

/** The constant lanes of a value, if it's known while reading. */
function lanesOf(v: V): number[] | null {
  if (v.k === "num" || v.k === "int") return [v.v];
  if (v.k === "bool") return [v.v ? 1 : 0];
  if (v.k === "rt" && v.cv) return v.cv;
  return null;
}

function constVec(lanes: number[]): V {
  if (lanes.length === 1) return { k: "num", v: lanes[0] };
  return { k: "rt", t: VEC[lanes.length], c: `${VEC[lanes.length]}(${lanes.map(fl).join(",")})`, cv: lanes };
}

/** A numeric value as GLSL code of type `t`. */
function code(v: V, t?: GT): string {
  const from = typeOf(v);
  const to = t ?? from;
  if (v.k === "num") {
    if (to === "int") return il(Math.trunc(v.v));
    if (to === "bool") return v.v !== 0 ? "true" : "false";
    return to === "float" ? fl(v.v) : `${to}(${fl(v.v)})`;
  }
  if (v.k === "int") {
    if (to === "int") return il(v.v);
    if (to === "bool") return v.v !== 0 ? "true" : "false";
    return to === "float" ? fl(v.v) : `${to}(${fl(v.v)})`;
  }
  if (v.k === "bool") {
    if (to === "bool") return v.v ? "true" : "false";
    if (to === "int") return v.v ? "1" : "0";
    return to === "float" ? (v.v ? "1.0" : "0.0") : `${to}(${v.v ? "1.0" : "0.0"})`;
  }
  const c = (v as { c: string }).c;
  if (from === to) return c;
  if (to === "float") return `float(${c})`;
  if (to === "int") return from === "float" ? `int(${c})` : `int(${c})`;
  if (to === "bool") return `(${c} != ${from === "int" ? "0" : "0.0"})`;
  // A wider float type from a scalar.
  if (WIDTH[from] === 1) return `${to}(${from === "float" ? c : `float(${c})`})`;
  if (WIDTH[from] === WIDTH[to]) return c;
  throw new ShaderError(`a ${from} where a ${to} was expected`);
}

// ---- The compiler ---------------------------------------------------------------------------

const LANES = "xyzw";
const COLORS = "rgba";

/** Swizzle letters to lane indexes, or null if `name` isn't a swizzle of a `width`-lane vector. */
function swizzle(name: string, width: number): number[] | null {
  if (name.length < 1 || name.length > 4) return null;
  const set = LANES.includes(name[0]) ? LANES : COLORS.includes(name[0]) ? COLORS : null;
  if (!set) return null;
  const out: number[] = [];
  for (const ch of name) {
    const i = set.indexOf(ch);
    if (i < 0 || i >= width) return null;
    out.push(i);
  }
  return out;
}

interface FnFrame {
  base: Block;
  ph: Ph;
  /** The result's GLSL variables, once a return happened under a runtime condition. */
  ret: RetVar | null;
  done: string | null;
  /** Loops inside this function, innermost last. */
  loops: LoopFrame[];
}

type RetVar = { kind: "num"; name: string; types: GT[]; assigns: { ph: Ph; v: V }[] } | { kind: "obj"; fields: Map<string, RetVar> } | { kind: "arr"; items: RetVar[] };

interface LoopFrame {
  kind: "glsl" | "unrolled";
  /** The block the loop's body starts in, each turn. */
  body: Block | null;
  breakFlag: string | null;
  contFlag: string | null;
  /** A return happened in it under a runtime condition. */
  returned: boolean;
}

type Completion = { k: "normal" } | { k: "return"; v: V } | { k: "break" } | { k: "continue" } | { k: "dead" };
const NORMAL: Completion = { k: "normal" };

interface Gen {
  stage: "frag" | "vert";
  root: Block;
  block: Block;
  fns: FnFrame[];
  /** Runtime flags that, once true, skip the rest of the statement list being run. */
  stops: string[];
}

const MAX_UNROLL = 64;

class Compiler {
  private ids = 0;
  private gen: Gen | null = null;
  private readonly root = new Env(null);
  readonly buffers: ShaderBuffer[] = [];
  readonly tables: TableVal[] = [];
  readonly valueDefs: { name: string; low: number; high: number }[] = [];
  private line = 0;

  constructor() {
    for (const n of BUILTINS) this.root.vars.set(n, constSlot({ k: "builtin", name: n }));
  }

  fresh(prefix: string): string {
    return `${prefix}${this.ids++}`;
  }

  fail(msg: string, node?: Node): never {
    throw new ShaderError(msg, node?.loc?.start?.line ?? this.line);
  }

  needConst(msg: string, node?: Node): never {
    throw new NeedConst(msg, node?.loc?.start?.line ?? this.line);
  }

  // ---- Emission

  /** A runtime value: kept as a temporary in a pass, inline at the module's top level. */
  emit(t: GT, expr: string): V {
    if (!this.gen) return { k: "rt", t, c: `(${expr})` };
    if (/^[\w.]+$/.test(expr)) return { k: "rt", t, c: expr };
    const name = this.fresh("_t");
    this.gen.block.lines.push(`${glslType(t)} ${name} = ${expr};`);
    return { k: "rt", t, c: name };
  }

  stmt(line: string): void {
    if (!this.gen) this.fail("a statement at the module's top level that depends on the frame");
    this.gen.block.lines.push(line);
  }

  /** Runs `fn` with the GLSL statements it writes in a fresh child block of the current one. */
  inChild<T>(fn: () => T): { block: Block; out: T } {
    const g = this.gen!;
    const block = new Block();
    const prev = g.block;
    g.block = block;
    try {
      return { block, out: fn() };
    } finally {
      g.block = prev;
    }
  }

  /** Opens a runtime structure in the current block: a placeholder goes before it, for declarations. */
  openStructure(): { ph: Ph; prevOpen: Ph | null; block: Block } {
    const g = this.gen!;
    const ph: Ph = { text: "" };
    g.block.lines.push(ph);
    const prevOpen = g.block.open;
    g.block.open = ph;
    return { ph, prevOpen, block: g.block };
  }

  closeStructure(s: { prevOpen: Ph | null; block: Block }): void {
    s.block.open = s.prevOpen;
  }

  // ---- Bindings

  declare(env: Env, name: string, v: V, mutable: boolean): void {
    env.vars.set(name, { v, mutable, block: this.gen?.block ?? null });
  }

  read(slot: Slot): V {
    return slot.gvar ? { k: "rt", t: slot.gvar.t, c: slot.gvar.name } : slot.v;
  }

  assign(slot: Slot, v: V, node?: Node): void {
    if (!slot.mutable) this.fail("assignment to a constant", node);
    if (slot.gvar) {
      this.stmt(`${slot.gvar.name} = ${code(v, slot.gvar.t)};`);
      return;
    }
    const g = this.gen;
    if (!g || slot.block === g.block) {
      slot.v = v;
      return;
    }
    // Set under a runtime condition: the binding becomes a GLSL variable, declared where its value
    // was last known (before the structure being written in its own block).
    if (!isNumeric(slot.v) || !isNumeric(v)) {
      if (slot.v.k === "arr" && v.k === "arr" && slot.v.items.length === v.items.length) {
        slot.v.items.forEach((s, i) => this.assign(s, this.read(v.items[i]), node));
        return;
      }
      if (slot.v.k === "obj" && v.k === "obj") {
        for (const [key, s] of slot.v.props) {
          const nv = v.props.get(key);
          if (nv) this.assign(s, this.read(nv), node);
        }
        return;
      }
      this.fail(`a ${describe(slot.v)} set under a condition known only while drawing`, node);
    }
    this.materialize(slot, unify(typeOf(slot.v), typeOf(v)), node);
    this.stmt(`${slot.gvar!.name} = ${code(v, slot.gvar!.t)};`);
  }

  materialize(slot: Slot, t: GT, node?: Node): void {
    const home = slot.block;
    if (!home || !home.open) this.fail("a binding set where it can't be declared", node);
    const name = this.fresh("_v");
    home.open.text += `${glslType(t)} ${name} = ${code(slot.v, t)}; `;
    slot.gvar = { name, t };
  }

  // ---- Module

  run(source: string): ShaderProgram {
    let js: string;
    try {
      js = transform(source, { transforms: ["typescript"], disableESTransforms: true }).code;
    } catch (e) {
      throw new ShaderError(`the file doesn't parse: ${e instanceof Error ? e.message : String(e)}`);
    }
    let ast: Node;
    try {
      ast = parse(js, { ecmaVersion: "latest", sourceType: "module", locations: true });
    } catch (e) {
      throw new ShaderError(`the file doesn't parse: ${e instanceof Error ? e.message : String(e)}`);
    }
    const env = new Env(this.root);
    let program: V | null = null;
    const body: Node[] = [];
    for (const s of ast.body) {
      if (s.type === "ImportDeclaration") {
        if (s.source.value !== "claude-code/shader") this.fail(`an import from ${s.source.value}`, s);
        for (const sp of s.specifiers) {
          if (sp.type !== "ImportSpecifier") this.fail("only named imports", sp);
          const name = sp.imported.name;
          if (!BUILTINS.includes(name)) this.fail(`'claude-code/shader' has no ${name}`, sp);
          env.vars.set(sp.local.name, constSlot({ k: "builtin", name }));
        }
      } else if (s.type === "ExportDefaultDeclaration") {
        body.push({ type: "__default", expr: s.declaration, loc: s.loc });
      } else if (s.type === "ExportNamedDeclaration") {
        if (s.declaration) body.push(s.declaration);
      } else body.push(s);
    }
    this.hoist(body, env);
    for (const s of body) {
      this.line = s.loc?.start?.line ?? this.line;
      if (s.type === "__default") program = this.expr(s.expr, env);
      else {
        const c = this.exec(s, env);
        if (c.k !== "normal") this.fail("a return or break at the module's top level", s);
      }
    }
    if (!program || program.k !== "program") this.fail("the default export isn't shader({ passes })");
    return this.compilePasses(program);
  }

  // ---- Statements

  hoist(stmts: Node[], env: Env): void {
    for (const s of stmts) {
      if (s.type === "FunctionDeclaration") this.declare(env, s.id.name, { k: "fn", node: s, env }, false);
    }
  }

  execList(stmts: Node[], env: Env): Completion {
    this.hoist(stmts, env);
    const g = this.gen;
    const guards: { s: ReturnType<Compiler["openStructure"]>; block: Block; prevBlock: Block }[] = [];
    let result: Completion = NORMAL;
    for (let i = 0; i < stmts.length; i++) {
      const before = g ? g.stops.length : 0;
      const stopsBefore = g ? [...g.stops] : [];
      const c = this.exec(stmts[i], env);
      if (c.k === "dead") break;
      if (c.k !== "normal") {
        result = c;
        break;
      }
      // A runtime return, break or continue happened in that statement: the rest only runs if none did.
      if (g && g.stops.length > before && i < stmts.length - 1) {
        const added = g.stops.filter((f) => !stopsBefore.includes(f));
        if (added.length) {
          const s = this.openStructure();
          const block = new Block();
          g.block.lines.push(`if (!(${added.join(" || ")})) {`);
          g.block.lines.push({ text: "" });
          const holder = g.block.lines[g.block.lines.length - 1] as Ph;
          g.block.lines.push("}");
          guards.push({ s, block, prevBlock: g.block });
          (block as Block & { holder?: Ph }).holder = holder;
          g.block = block;
        }
      }
    }
    // Close the guards, innermost first.
    for (let i = guards.length - 1; i >= 0; i--) {
      const { s, block, prevBlock } = guards[i];
      (block as Block & { holder?: Ph }).holder!.text = renderBlock(block, 1);
      g!.block = prevBlock;
      this.closeStructure(s);
    }
    return result;
  }

  exec(s: Node, env: Env): Completion {
    this.line = s.loc?.start?.line ?? this.line;
    switch (s.type) {
      case "VariableDeclaration": {
        const mutable = s.kind !== "const";
        for (const d of s.declarations) {
          const v = d.init ? this.expr(d.init, env) : ({ k: "undef" } as V);
          this.bindPattern(d.id, v, env, mutable);
        }
        return NORMAL;
      }
      case "FunctionDeclaration":
        return NORMAL;
      case "ExpressionStatement":
        this.expr(s.expression, env);
        return NORMAL;
      case "BlockStatement":
        return this.execList(s.body, new Env(env));
      case "EmptyStatement":
        return NORMAL;
      case "IfStatement":
        return this.execIf(s, env);
      case "ForStatement":
        return this.execFor(s, env);
      case "ForOfStatement":
        return this.execForOf(s, env);
      case "ReturnStatement":
        return this.execReturn(s, env);
      case "BreakStatement":
      case "ContinueStatement":
        return this.execJump(s);
      default:
        this.fail(`${s.type} isn't allowed in a shader`, s);
    }
  }

  bindPattern(p: Node, v: V, env: Env, mutable: boolean): void {
    if (p.type === "Identifier") {
      this.declare(env, p.name, v, mutable);
      return;
    }
    if (p.type === "AssignmentPattern") {
      this.bindPattern(p.left, v.k === "undef" ? this.expr(p.right, env) : v, env, mutable);
      return;
    }
    if (p.type === "ArrayPattern") {
      if (v.k !== "arr") this.fail("destructuring a list from something that isn't one", p);
      p.elements.forEach((el: Node, i: number) => {
        if (el) this.bindPattern(el, i < v.items.length ? this.read(v.items[i]) : { k: "undef" }, env, mutable);
      });
      return;
    }
    if (p.type === "ObjectPattern") {
      if (v.k !== "obj") this.fail("destructuring a record from something that isn't one", p);
      for (const prop of p.properties) {
        if (prop.type !== "Property" || prop.computed) this.fail("this destructuring isn't allowed", prop);
        const key = prop.key.type === "Identifier" ? prop.key.name : String(prop.key.value);
        const slot = v.props.get(key);
        this.bindPattern(prop.value, slot ? this.read(slot) : { k: "undef" }, env, mutable);
      }
      return;
    }
    this.fail(`${p.type} isn't allowed here`, p);
  }

  execIf(s: Node, env: Env): Completion {
    const cond = this.truth(this.expr(s.test, env), s.test);
    if (cond.k === "bool") {
      const branch = cond.v ? s.consequent : s.alternate;
      return branch ? this.exec(branch, new Env(env)) : NORMAL;
    }
    const g = this.gen;
    if (!g) this.fail("a condition known only while drawing, at the module's top level", s);
    const st = this.openStructure();
    const a = this.inChild(() => this.exec(s.consequent, new Env(env)));
    const b = s.alternate ? this.inChild(() => this.exec(s.alternate, new Env(env))) : null;
    this.closeStructure(st);
    g.block.lines.push(`if (${code(cond, "bool")}) {`, { text: renderBlock(a.block, 1) }, b && b.block.lines.length ? `} else {` : "", b ? { text: renderBlock(b.block, 1) } : "", "}");
    // A compile-time return or jump inside a runtime branch was already turned into a runtime one.
    return NORMAL;
  }

  /** A runtime return: the result goes to GLSL variables and a flag skips the rest. */
  execReturn(s: Node, env: Env): Completion {
    const v = s.argument ? this.expr(s.argument, env) : ({ k: "undef" } as V);
    const g = this.gen;
    // A function called at the module's top level runs while reading: its return is just a value.
    if (!g) return { k: "return", v };
    const fn = g.fns[g.fns.length - 1];
    if (!fn) this.fail("a return outside a function", s);
    if (g.block === fn.base && !fn.ret) return { k: "return", v };
    this.runtimeReturn(fn, v, s);
    return { k: "dead" };
  }

  runtimeReturn(fn: FnFrame, v: V, node: Node): void {
    const g = this.gen!;
    if (!fn.ret) {
      fn.ret = this.retVarFor(v, node);
      fn.done = this.fresh("_d");
      fn.ph.text += `bool ${fn.done} = false; `;
    }
    this.assignRet(fn.ret, v, node);
    g.block.lines.push(`${fn.done} = true;`);
    if (!g.stops.includes(fn.done!)) g.stops.push(fn.done!);
    const loop = fn.loops[fn.loops.length - 1];
    if (loop) {
      loop.returned = true;
      if (loop.kind === "glsl") g.block.lines.push("break;");
    }
  }

  retVarFor(v: V, node: Node): RetVar {
    if (isNumeric(v)) {
      // Its type is known once every return is seen: finishRet declares it.
      return { kind: "num", name: this.fresh("_r"), types: [], assigns: [] };
    }
    if (v.k === "obj") {
      const fields = new Map<string, RetVar>();
      for (const [key, slot] of v.props) fields.set(key, this.retVarFor(this.read(slot), node));
      return { kind: "obj", fields };
    }
    if (v.k === "arr") return { kind: "arr", items: v.items.map((s) => this.retVarFor(this.read(s), node)) };
    this.fail(`a function returning ${describe(v)} under a condition known only while drawing`, node);
  }

  assignRet(r: RetVar, v: V, node: Node): void {
    const g = this.gen!;
    if (r.kind === "num") {
      if (v.k === "undef") return;
      if (!isNumeric(v)) this.fail(`a return of ${describe(v)} where another return gave a number`, node);
      const ph: Ph = { text: "" };
      g.block.lines.push(ph);
      r.types.push(typeOf(v));
      r.assigns.push({ ph, v });
      return;
    }
    if (r.kind === "obj") {
      if (v.k !== "obj") this.fail("returns of different shapes", node);
      for (const [key, rv] of r.fields) {
        const slot = v.props.get(key);
        if (slot) this.assignRet(rv, this.read(slot), node);
      }
      for (const [key, slot] of v.props) {
        if (!r.fields.has(key)) {
          // A field only this return has: added, the earlier returns leaving it at zero.
          const rv = this.retVarFor(this.read(slot), node);
          r.fields.set(key, rv);
          this.assignRet(rv, this.read(slot), node);
        }
      }
      return;
    }
    if (v.k !== "arr" || v.items.length !== r.items.length) this.fail("returns of different shapes", node);
    r.items.forEach((rv, i) => this.assignRet(rv, this.read(v.items[i]), node));
  }

  /** Types the result variables now that every return is known, and gives the value they hold. */
  finishRet(fn: FnFrame, r: RetVar): V {
    if (r.kind === "num") {
      const t = r.types.reduce((a, b) => unify(a, b), r.types[0] ?? "float");
      fn.ph.text += `${glslType(t)} ${r.name} = ${zero(t)}; `;
      for (const a of r.assigns) a.ph.text = `${r.name} = ${code(a.v, t)};`;
      return { k: "rt", t, c: r.name };
    }
    if (r.kind === "obj") {
      const props = new Map<string, Slot>();
      for (const [key, rv] of r.fields) props.set(key, constSlot(this.finishRet(fn, rv)));
      return { k: "obj", props };
    }
    return { k: "arr", items: r.items.map((rv) => constSlot(this.finishRet(fn, rv))) };
  }

  execJump(s: Node): Completion {
    const g = this.gen;
    const isBreak = s.type === "BreakStatement";
    if (s.label) this.fail("labels aren't allowed", s);
    const fn = g?.fns[g.fns.length - 1];
    const loop = fn?.loops[fn.loops.length - 1];
    if (!g || !loop) {
      // At the module's top level or in a compile-time loop of the top level.
      return { k: isBreak ? "break" : "continue" };
    }
    if (loop.kind === "glsl") {
      g.block.lines.push(isBreak ? "break;" : "continue;");
      return { k: "dead" };
    }
    if (g.block === loop.body) return { k: isBreak ? "break" : "continue" };
    // Under a runtime condition in an unrolled loop: a flag skips the rest of the turn (and, for a
    // break, the turns after).
    const flag = isBreak ? (loop.breakFlag ??= this.newFlag(loop)) : (loop.contFlag ??= this.newFlag(loop));
    g.block.lines.push(`${flag} = true;`);
    if (!g.stops.includes(flag)) g.stops.push(flag);
    return { k: "dead" };
  }

  newFlag(loop: LoopFrame): string {
    const name = this.fresh("_f");
    void loop;
    const fn = this.gen!.fns[this.gen!.fns.length - 1];
    fn.ph.text += `bool ${name} = false; `;
    return name;
  }

  execForOf(s: Node, env: Env): Completion {
    if (s.left.type !== "VariableDeclaration") this.fail("for...of needs its own binding", s);
    const pattern = s.left.declarations[0].id;
    const it = this.expr(s.right, env);
    let items: V[];
    let guard: ((i: number) => string) | null = null;
    if (it.k === "arr") items = it.items.map((x) => this.read(x));
    else if (it.k === "pointers") {
      items = [0, 1, 2, 3].map((i) => pointerAt({ k: "int", v: i }));
      guard = (i) => `${fl(i)} < u_pcount`;
    } else this.fail(`for...of over ${describe(it)}`, s.right);
    if (items.length > MAX_UNROLL) this.fail(`a loop of more than ${MAX_UNROLL} turns`, s);
    return this.unrolled(items.length, (i, loopEnv) => this.bindPattern(pattern, items[i], loopEnv, s.left.kind !== "const"), s.body, env, guard);
  }

  /** A loop run turn by turn while reading. */
  unrolled(n: number, bind: (i: number, env: Env) => void, body: Node, env: Env, guard: ((i: number) => string) | null): Completion {
    const g = this.gen;
    const fn = g?.fns[g.fns.length - 1];
    const loop: LoopFrame = { kind: "unrolled", body: null, breakFlag: null, contFlag: null, returned: false };
    fn?.loops.push(loop);
    try {
      for (let i = 0; i < n; i++) {
        const turnEnv = new Env(env);
        bind(i, turnEnv);
        // Turns after a runtime break, or a runtime return in an earlier turn, don't run.
        const skip = [...(loop.breakFlag ? [loop.breakFlag] : []), ...(fn?.done && g!.stops.includes(fn.done) ? [fn.done] : [])];
        const conds: string[] = [];
        if (guard) conds.push(guard(i));
        if (skip.length) conds.push(`!(${skip.join(" || ")})`);
        let c: Completion;
        if (g && conds.length) {
          const st = this.openStructure();
          const r = this.inChild(() => {
            loop.body = g.block;
            if (loop.contFlag) g.block.lines.push(`${loop.contFlag} = false;`);
            return this.exec(body, turnEnv);
          });
          this.closeStructure(st);
          g.block.lines.push(`if (${conds.join(" && ")}) {`, { text: renderBlock(r.block, 1) }, "}");
          c = r.out;
        } else {
          if (g) {
            loop.body = g.block;
            if (loop.contFlag) g.block.lines.push(`${loop.contFlag} = false;`);
          }
          c = this.exec(body, turnEnv);
        }
        if (g && loop.contFlag) g.stops = g.stops.filter((f) => f !== loop.contFlag);
        if (c.k === "break") break;
        if (c.k === "return") return c;
      }
    } finally {
      fn?.loops.pop();
    }
    if (g && loop.breakFlag) g.stops = g.stops.filter((f) => f !== loop.breakFlag);
    return NORMAL;
  }

  execFor(s: Node, env: Env): Completion {
    const loopEnv = new Env(env);
    const init = s.init;
    if (!init || init.type !== "VariableDeclaration" || init.declarations.length !== 1 || init.declarations[0].id.type !== "Identifier") this.fail("a for loop needs one counter, declared in it", s);
    const name = init.declarations[0].id.name;
    const start = lanesOf(this.expr(init.declarations[0].init, env));
    if (!start || start.length !== 1) this.fail("a for loop's start must be known while reading", s);
    // test: name < end | <= | > | >=
    const t = s.test;
    if (!t || t.type !== "BinaryExpression" || t.left.type !== "Identifier" || t.left.name !== name) this.fail("a for loop's test must compare its counter", s);
    const endV = this.expr(t.right, env);
    const toPointers = endV.k === "rt" && (endV as { c: string }).c === "u_pcount";
    const endLanes = toPointers ? [4] : lanesOf(endV);
    if (!endLanes) this.fail("a for loop's end must be known while reading", t.right);
    const u = s.update;
    let step = 0;
    if (u?.type === "UpdateExpression" && u.argument.name === name) step = u.operator === "++" ? 1 : -1;
    else if (u?.type === "AssignmentExpression" && u.left.name === name && (u.operator === "+=" || u.operator === "-=")) {
      const sv = lanesOf(this.expr(u.right, env));
      if (!sv) this.fail("a for loop's step must be known while reading", u);
      step = u.operator === "+=" ? sv[0] : -sv[0];
    } else this.fail("a for loop's step must be i++, i--, i += k or i -= k", s);
    if (!step) this.fail("a for loop that doesn't move", s);
    const a = start[0];
    const end = endLanes[0];
    const op = t.operator;
    const holds = (x: number) => (op === "<" ? x < end : op === "<=" ? x <= end : op === ">" ? x > end : op === ">=" ? x >= end : false);
    let n = 0;
    while (holds(a + n * step) && n <= MAX_UNROLL) n++;
    if (n > MAX_UNROLL) this.fail(`a loop of more than ${MAX_UNROLL} turns`, s);
    const g = this.gen;
    const counter = (i: number): V => ({ k: "num", v: a + i * step });
    if (!g) {
      // At the module's top level: run it.
      return this.unrolled(n, (i, e) => this.declare(e, name, counter(i), false), s.body, loopEnv, null);
    }
    // A GLSL loop, its body evaluated twice: the first time finds every binding the body sets (they
    // must be variables before the loop starts), the second writes it.
    try {
      return this.glslLoop(n, a, step, name, toPointers, s.body, loopEnv);
    } catch (e) {
      if (!(e instanceof NeedConst)) throw e;
      return this.unrolled(n, (i, e2) => this.declare(e2, name, counter(i), false), s.body, loopEnv, toPointers ? (i) => `${fl(a + i * step)} < u_pcount` : null);
    }
  }

  glslLoop(n: number, a: number, step: number, name: string, toPointers: boolean, body: Node, env: Env): Completion {
    const g = this.gen!;
    const fn = g.fns[g.fns.length - 1];
    const idx = this.fresh("_i");
    const st = this.openStructure();
    const once = () => {
      const loop: LoopFrame = { kind: "glsl", body: null, breakFlag: null, contFlag: null, returned: false };
      fn?.loops.push(loop);
      const stops = [...g.stops];
      try {
        const r = this.inChild(() => {
          loop.body = g.block;
          const e = new Env(env);
          const cv = this.emit("float", `${fl(a)} + float(${idx}) * ${fl(step)}`);
          this.declare(e, name, cv, false);
          if (toPointers) g.block.lines.push(`if (${code(cv)} >= u_pcount) break;`);
          const c = this.exec(body, e);
          if (c.k === "return") this.runtimeReturn(fn, c.v, body);
          return c;
        });
        return { r, loop };
      } finally {
        fn?.loops.pop();
        g.stops = stops;
      }
    };
    once();
    const { r, loop } = once();
    this.closeStructure(st);
    g.block.lines.push(`for (int ${idx} = 0; ${idx} < ${n}; ${idx}++) {`, { text: renderBlock(r.block, 1) }, "}");
    if (loop.returned && fn) {
      const outer = fn.loops[fn.loops.length - 1];
      if (outer?.kind === "glsl") g.block.lines.push(`if (${fn.done}) break;`);
      if (fn.done && !g.stops.includes(fn.done)) g.stops.push(fn.done);
    }
    return NORMAL;
  }

  // ---- Functions

  call(f: V, args: V[], node: Node): V {
    if (f.k === "builtin") return this.builtin(f.name, args, node);
    if (f.k !== "fn") this.fail(`calling ${describe(f)}`, node);
    const fnNode = f.node;
    const env = new Env(f.env);
    fnNode.params.forEach((p: Node, i: number) => this.bindPattern(p, i < args.length ? args[i] : { k: "undef" }, env, true));
    if (fnNode.expression) return this.expr(fnNode.body, env);
    const g = this.gen;
    if (!g) {
      const c = this.execList(fnNode.body.body, env);
      return c.k === "return" ? c.v : { k: "undef" };
    }
    const ph: Ph = { text: "" };
    g.block.lines.push(ph);
    const frame: FnFrame = { base: g.block, ph, ret: null, done: null, loops: [] };
    g.fns.push(frame);
    const stops = g.stops;
    g.stops = [];
    try {
      const c = this.execList(fnNode.body.body, env);
      if (!frame.ret) return c.k === "return" ? c.v : { k: "undef" };
      if (c.k === "return") this.runtimeReturn(frame, c.v, node);
      return this.finishRet(frame, frame.ret);
    } finally {
      g.fns.pop();
      g.stops = stops;
    }
  }

  // ---- Expressions

  truth(v: V, node: Node): V {
    if (v.k === "bool") return v;
    if (v.k === "num" || v.k === "int") return { k: "bool", v: v.v !== 0 };
    if (v.k === "rt") return v.t === "bool" ? v : this.emit("bool", code(v, "bool"));
    if (v.k === "undef") return { k: "bool", v: false };
    this.fail(`a condition on ${describe(v)}`, node);
  }

  expr(n: Node, env: Env): V {
    switch (n.type) {
      case "Literal":
        if (typeof n.value === "number") return { k: "num", v: n.value };
        if (typeof n.value === "boolean") return { k: "bool", v: n.value };
        if (typeof n.value === "string") return { k: "str", v: n.value };
        return this.fail("this literal isn't allowed", n);
      case "Identifier": {
        if (n.name === "undefined") return { k: "undef" };
        const slot = env.lookup(n.name);
        if (!slot) this.fail(`${n.name} isn't defined`, n);
        const v = this.read(slot);
        return v.k === "builtin" ? this.global(v.name, v) : v;
      }
      case "ArrayExpression":
        return { k: "arr", items: n.elements.map((el: Node) => ({ v: el ? this.expr(el, env) : { k: "undef" }, mutable: true, block: this.gen?.block ?? null })) };
      case "ObjectExpression": {
        const props = new Map<string, Slot>();
        for (const p of n.properties) {
          if (p.type !== "Property" || p.computed || p.kind !== "init") this.fail("this kind of record entry isn't allowed", p);
          const key = p.key.type === "Identifier" ? p.key.name : String(p.key.value);
          const v = p.method ? ({ k: "fn", node: p.value, env } as V) : this.expr(p.value, env);
          props.set(key, { v, mutable: true, block: this.gen?.block ?? null });
        }
        return { k: "obj", props };
      }
      case "ArrowFunctionExpression":
      case "FunctionExpression":
        return { k: "fn", node: n, env };
      case "UnaryExpression":
        return this.unary(n.operator, this.expr(n.argument, env), n);
      case "BinaryExpression":
        return this.binary(n.operator, this.expr(n.left, env), this.expr(n.right, env), n);
      case "LogicalExpression":
        return this.logical(n, env);
      case "ConditionalExpression":
        return this.conditional(n, env);
      case "AssignmentExpression":
        return this.assignment(n, env);
      case "UpdateExpression": {
        const old = this.expr(n.argument, env);
        const next = this.binary(n.operator === "++" ? "+" : "-", old, { k: "num", v: 1 }, n);
        this.store(n.argument, next, env);
        return n.prefix ? next : old;
      }
      case "SequenceExpression": {
        let last: V = { k: "undef" };
        for (const e of n.expressions) last = this.expr(e, env);
        return last;
      }
      case "MemberExpression":
        return this.member(this.expr(n.object, env), n, env);
      case "CallExpression":
        return this.callExpr(n, env);
      case "ChainExpression":
        return this.fail("optional chaining isn't allowed", n);
      case "__value":
        return n.v;
      default:
        return this.fail(`${n.type} isn't allowed in a shader`, n);
    }
  }

  callExpr(n: Node, env: Env): V {
    const args = () => n.arguments.map((a: Node) => {
      if (a.type === "SpreadElement") this.fail("spread isn't allowed", a);
      return this.expr(a, env);
    });
    if (n.callee.type === "MemberExpression") {
      const obj = this.expr(n.callee.object, env);
      const prop = n.callee.computed ? null : n.callee.property.name;
      if (prop && (obj.k === "buf" || obj.k === "table" || obj.k === "scene")) return this.method(obj, prop, args(), n);
      const f = this.member(obj, n.callee, env);
      return this.call(f, args(), n);
    }
    const f = this.expr(n.callee, env);
    return this.call(f, args(), n);
  }

  logical(n: Node, env: Env): V {
    const left = this.expr(n.left, env);
    const op = n.operator;
    if (op === "??") this.fail("?? isn't allowed", n);
    const lt = this.truth(left, n.left);
    if (lt.k === "bool") {
      if (op === "&&") return lt.v ? this.expr(n.right, env) : left;
      return lt.v ? left : this.expr(n.right, env);
    }
    const g = this.gen;
    if (!g) return this.emit("bool", `${code(lt, "bool")} ${op} ${code(this.truth(this.expr(n.right, env), n.right), "bool")}`);
    const st = this.openStructure();
    const r = this.inChild(() => code(this.truth(this.expr(n.right, env), n.right), "bool"));
    this.closeStructure(st);
    if (!r.block.lines.length) return this.emit("bool", `${code(lt, "bool")} ${op} ${r.out}`);
    // The right side writes statements: kept behind the left as JS would.
    const name = this.fresh("_l");
    g.block.lines.push(`bool ${name} = ${code(lt, "bool")};`, `if (${op === "&&" ? name : `!${name}`}) {`, { text: renderBlock(r.block, 1) }, `  ${name} = ${r.out};`, "}");
    return { k: "rt", t: "bool", c: name };
  }

  conditional(n: Node, env: Env): V {
    const c = this.truth(this.expr(n.test, env), n.test);
    if (c.k === "bool") return this.expr(c.v ? n.consequent : n.alternate, env);
    const g = this.gen;
    if (!g) return this.select(c, this.expr(n.consequent, env), this.expr(n.alternate, env), n);
    const st = this.openStructure();
    const a = this.inChild(() => this.expr(n.consequent, env));
    const b = this.inChild(() => this.expr(n.alternate, env));
    this.closeStructure(st);
    if (!a.block.lines.length && !b.block.lines.length) return this.select(c, a.out, b.out, n);
    // Branches that write statements run behind the condition, each giving the result's parts.
    return this.branchSelect(c, a, b, n);
  }

  /** `c ? x : y` where both are known as values (no statements of their own). */
  select(c: V, x: V, y: V, node: Node): V {
    if (isNumeric(x) && isNumeric(y)) {
      const t = unify(typeOf(x), typeOf(y));
      return this.emit(t, `${code(c, "bool")} ? ${code(x, t)} : ${code(y, t)}`);
    }
    if (x.k === "undef" && isNumeric(y)) return this.select(c, { k: "num", v: 0 }, y, node);
    if (y.k === "undef" && isNumeric(x)) return this.select(c, x, { k: "num", v: 0 }, node);
    if (x.k === "obj" && y.k === "obj") {
      const props = new Map<string, Slot>();
      const keys = new Set([...x.props.keys(), ...y.props.keys()]);
      for (const key of keys) {
        const xs = x.props.get(key);
        const ys = y.props.get(key);
        props.set(key, constSlot(this.select(c, xs ? this.read(xs) : { k: "undef" }, ys ? this.read(ys) : { k: "undef" }, node)));
      }
      return { k: "obj", props };
    }
    if (x.k === "arr" && y.k === "arr" && x.items.length === y.items.length) {
      return { k: "arr", items: x.items.map((s, i) => constSlot(this.select(c, this.read(s), this.read(y.items[i]), node))) };
    }
    if (x === y) return x;
    if (x.k === "fn" && y.k === "fn" && x.node === y.node) return x;
    return this.needConst(`choosing between ${describe(x)} and ${describe(y)} by a condition known only while drawing`, node);
  }

  branchSelect(c: V, a: { block: Block; out: V }, b: { block: Block; out: V }, node: Node): V {
    const g = this.gen!;
    const decl: Ph = { text: "" };
    g.block.lines.push(decl);
    const assignsA: string[] = [];
    const assignsB: string[] = [];
    const build = (x: V, y: V): V => {
      if (isNumeric(x) || isNumeric(y)) {
        const xv = x.k === "undef" ? ({ k: "num", v: 0 } as V) : x;
        const yv = y.k === "undef" ? ({ k: "num", v: 0 } as V) : y;
        const t = unify(typeOf(xv), typeOf(yv));
        const name = this.fresh("_s");
        decl.text += `${glslType(t)} ${name}; `;
        assignsA.push(`${name} = ${code(xv, t)};`);
        assignsB.push(`${name} = ${code(yv, t)};`);
        return { k: "rt", t, c: name };
      }
      if (x.k === "obj" && y.k === "obj") {
        const props = new Map<string, Slot>();
        for (const key of new Set([...x.props.keys(), ...y.props.keys()])) {
          const xs = x.props.get(key);
          const ys = y.props.get(key);
          props.set(key, constSlot(build(xs ? this.read(xs) : { k: "undef" }, ys ? this.read(ys) : { k: "undef" })));
        }
        return { k: "obj", props };
      }
      if (x.k === "arr" && y.k === "arr" && x.items.length === y.items.length) return { k: "arr", items: x.items.map((s, i) => constSlot(build(this.read(s), this.read(y.items[i])))) };
      if (x === y) return x;
      return this.needConst(`choosing between ${describe(x)} and ${describe(y)} by a condition known only while drawing`, node);
    };
    const out = build(a.out, b.out);
    a.block.lines.push(...assignsA);
    b.block.lines.push(...assignsB);
    g.block.lines.push(`if (${code(c, "bool")}) {`, { text: renderBlock(a.block, 1) }, "} else {", { text: renderBlock(b.block, 1) }, "}");
    return out;
  }

  assignment(n: Node, env: Env): V {
    let v = this.expr(n.right, env);
    if (n.operator !== "=") {
      const op = n.operator.slice(0, -1);
      if (op === "&&" || op === "||" || op === "??") this.fail(`${n.operator} isn't allowed`, n);
      v = this.binary(op, this.expr(n.left, env), v, n);
    }
    this.store(n.left, v, env);
    return v;
  }

  /** Writes `v` where `target` names: a binding, a record's entry, a list's item or a vector's lanes. */
  store(target: Node, v: V, env: Env): void {
    if (target.type === "Identifier") {
      const slot = env.lookup(target.name);
      if (!slot) this.fail(`${target.name} isn't defined`, target);
      this.assign(slot, v, target);
      return;
    }
    if (target.type !== "MemberExpression") this.fail("this assignment target isn't allowed", target);
    const obj = this.expr(target.object, env);
    if (obj.k === "obj" && !target.computed) {
      const slot = obj.props.get(target.property.name);
      if (!slot) this.fail(`the record has no ${target.property.name}`, target);
      this.assign(slot, v, target);
      return;
    }
    if (obj.k === "arr") {
      const idx = this.expr(target.property, env);
      const k = lanesOf(idx);
      if (k && !obj.g) {
        const slot = obj.items[k[0]];
        if (!slot) this.fail("an item past the list's end", target);
        this.assign(slot, v, target);
        return;
      }
      const g = this.listVar(obj, target);
      this.stmt(`${g.name}[${this.index(idx, obj.items.length)}] = ${code(v, g.t)};`);
      return;
    }
    if (obj.k === "rt" && WIDTH[obj.t] > 1) {
      // Lanes of a vector variable: c.rgb = ..., v[i] = ...
      if (!/^_v\d+$/.test(obj.c)) this.fail("setting lanes of a value that isn't a variable", target);
      if (target.computed) {
        const idx = this.expr(target.property, env);
        this.stmt(`${obj.c}[${this.index(idx, WIDTH[obj.t])}] = ${code(v, "float")};`);
        return;
      }
      const lanes = swizzle(target.property.name, WIDTH[obj.t]);
      if (!lanes) this.fail(`a vector has no ${target.property.name}`, target);
      this.stmt(`${obj.c}.${target.property.name} = ${code(v, VEC[lanes.length])};`);
      return;
    }
    this.fail(`setting an entry of ${describe(obj)}`, target);
  }

  /** A list read or written at a runtime index: a GLSL array (16 entries at most). */
  listVar(list: V & { k: "arr" }, node: Node): { name: string; t: GT } {
    if (list.g) return list.g;
    if (list.items.length > 16) this.fail("a list read at a runtime index holds at most 16 entries", node);
    const values = list.items.map((s) => this.read(s));
    if (!values.every(isNumeric)) this.needConst("a list of records or lists read at a runtime index", node);
    const t = values.map(typeOf).reduce((a, b) => unify(a, b));
    const name = this.fresh("_a");
    const decl = `${glslType(t)} ${name}[${values.length}] = ${glslType(t)}[${values.length}](${values.map((x) => code(x, t)).join(", ")});`;
    // A list of the module's top level is shared by every pass: declared afresh where it's read,
    // and left as it is for the next pass.
    if (list.items.every((s) => s.block === null)) {
      this.stmt(decl);
      return { name, t };
    }
    // Declared in the block the list was made in, so a read after a runtime block still sees it.
    const home = list.items[0]?.block;
    if (this.gen && home && home !== this.gen.block && home.open) home.open.text += `${decl} `;
    else this.stmt(decl);
    list.g = { name, t };
    // Later reads and writes at known indexes go through the array too.
    list.items.forEach((s, i) => {
      s.gvar = undefined;
      s.v = { k: "rt", t, c: `${name}[${i}]` };
      s.mutable = false;
    });
    return list.g;
  }

  index(v: V, length: number): string {
    return `clamp(${code(v, "int")}, 0, ${length - 1})`;
  }

  member(obj: V, n: Node, env: Env): V {
    if (n.computed) {
      const idx = this.expr(n.property, env);
      const k = lanesOf(idx);
      if (obj.k === "arr") {
        if (k && !obj.g) {
          const slot = obj.items[Math.trunc(k[0])];
          return slot ? this.read(slot) : { k: "undef" };
        }
        if (obj.g) return this.emit(obj.g.t, `${obj.g.name}[${this.index(idx, obj.items.length)}]`);
        const values = obj.items.map((s) => this.read(s));
        if (values.every((x) => x.k === "obj")) {
          // A list of records at a runtime index: each entry picked from a list of its own.
          const props = new Map<string, Slot>();
          for (const key of (values[0] as V & { k: "obj" }).props.keys()) {
            const list: V = { k: "arr", items: values.map((x) => constSlot(this.read((x as V & { k: "obj" }).props.get(key)!))) };
            props.set(key, constSlot(this.member(list, { ...n, property: { type: "__value", v: idx } }, env)));
          }
          return { k: "obj", props };
        }
        const g = this.listVar(obj, n);
        return this.emit(g.t, `${g.name}[${this.index(idx, obj.items.length)}]`);
      }
      if (obj.k === "rt" && WIDTH[obj.t] > 1) {
        if (k) return this.lane(obj, [Math.trunc(k[0])]);
        return this.emit("float", `${obj.c}[${this.index(idx, WIDTH[obj.t])}]`);
      }
      return this.fail(`indexing ${describe(obj)}`, n);
    }
    const name = n.property.name;
    switch (obj.k) {
      case "obj": {
        const slot = obj.props.get(name);
        return slot ? this.read(slot) : { k: "undef" };
      }
      case "arr":
        if (name === "length") return { k: "num", v: obj.items.length };
        break;
      case "table":
        if (name === "length") return { k: "num", v: obj.rows.length };
        break;
      case "buf":
        if (name === "size") return { k: "rt", t: "vec2", c: `u_bsize${obj.buf.id}` };
        break;
      case "rt":
      case "num":
      case "int": {
        const width = obj.k === "rt" ? WIDTH[obj.t] : 1;
        if (obj.k === "rt" && obj.t === "int") break;
        const lanes = swizzle(name, width);
        if (lanes) return this.lane(obj, lanes);
        break;
      }
    }
    return this.fail(`${describe(obj)} has no ${name}`, n);
  }

  lane(v: V, lanes: number[]): V {
    const c = lanesOf(v);
    if (c) return constVec(lanes.map((i) => c[i]));
    const width = WIDTH[typeOf(v)];
    if (width === 1) return lanes.length === 1 ? v : this.emit(VEC[lanes.length], `${VEC[lanes.length]}(${code(v, "float")})`);
    return this.emit(VEC[lanes.length], `${(v as { c: string }).c}.${lanes.map((i) => LANES[i]).join("")}`);
  }

  method(obj: V, name: string, args: V[], node: Node): V {
    if (obj.k === "scene") {
      if (name !== "sample") this.fail(`scene has no ${name}`, node);
      return this.emit("vec4", `texture(u_scene, ${code(args[0], "vec2")})`);
    }
    if (obj.k === "buf") {
      const id = obj.buf.id;
      if (name === "at") return this.emit("vec4", `texelFetch(u_b${id}, clamp(ivec2(floor(${code(args[0], "vec2")})), ivec2(0), ivec2(u_bsize${id}) - 1), 0)`);
      if (name === "sample") {
        if (args[1] && args[1].k !== "undef") return this.emit("vec4", `textureLod(u_b${id}, ${code(args[0], "vec2")}, ${code(args[1], "float")})`);
        return this.emit("vec4", this.gen?.stage === "vert" ? `textureLod(u_b${id}, ${code(args[0], "vec2")}, 0.0)` : `texture(u_b${id}, ${code(args[0], "vec2")})`);
      }
      this.fail(`a buffer has no ${name}`, node);
    }
    if (obj.k === "table") {
      if (name !== "at") this.fail(`a table has no ${name}`, node);
      const i = args[0];
      const k = lanesOf(i);
      const n = obj.rows.length;
      if (k) {
        const row = obj.rows[Math.max(0, Math.min(n - 1, Math.trunc(k[0])))];
        if (obj.isInt) return row.length === 1 ? { k: "int", v: row[0] | 0 } : { k: "arr", items: row.map((x) => constSlot({ k: "int", v: x | 0 })) };
        return constVec(row);
      }
      const t = obj.isInt ? IVEC[obj.width] : glslType(VEC[obj.width]);
      if (obj.isInt) {
        if (obj.width === 1) return this.emit("int", `_T${obj.id}[${this.index(i, n)}]`);
        const row = this.fresh("_t");
        this.stmt(`${t} ${row} = _T${obj.id}[${this.index(i, n)}];`);
        return { k: "arr", items: Array.from({ length: obj.width }, (_, j) => constSlot({ k: "rt", t: "int", c: `${row}.${LANES[j]}` })) };
      }
      return this.emit(VEC[obj.width], `_T${obj.id}[${this.index(i, n)}]`);
    }
    return this.fail(`calling ${name} on ${describe(obj)}`, node);
  }

  // ---- Operators

  unary(op: string, v: V, n: Node): V {
    const c = lanesOf(v);
    switch (op) {
      case "-":
        if (v.k === "int") return { k: "int", v: -v.v | 0 };
        if (c) return constVec(c.map((x) => -x));
        return this.emit(typeOf(v) === "bool" ? "float" : typeOf(v), `-${code(v, typeOf(v) === "bool" ? "float" : typeOf(v))}`);
      case "+":
        return v.k === "bool" ? { k: "num", v: v.v ? 1 : 0 } : v;
      case "!": {
        const t = this.truth(v, n);
        return t.k === "bool" ? { k: "bool", v: !t.v } : this.emit("bool", `!${code(t, "bool")}`);
      }
      case "~": {
        if (v.k === "int" || v.k === "num") return { k: "int", v: ~v.v };
        return this.emit("int", `~${code(v, "int")}`);
      }
      default:
        return this.fail(`the operator ${op} isn't allowed`, n);
    }
  }

  binary(op: string, a: V, b: V, n: Node): V {
    if (!isNumeric(a) || !isNumeric(b)) {
      if ((op === "===" || op === "==" || op === "!==" || op === "!=") && a.k === "str" && b.k === "str") return { k: "bool", v: (a.v === b.v) === (op[0] === "=") };
      if ((op === "===" || op === "==") && (a.k === "undef" || b.k === "undef")) return { k: "bool", v: a.k === b.k };
      this.fail(`${op} on ${describe(isNumeric(a) ? b : a)}`, n);
    }
    const ta = typeOf(a);
    const tb = typeOf(b);
    const intOps = ["+", "-", "*", "&", "|", "^", "<<", ">>", ">>>", "%"];
    const bitOps = ["&", "|", "^", "<<", ">>", ">>>"];
    const isIntish = (v: V, t: GT) => t === "int" || (v.k === "num" && Number.isInteger(v.v));
    const useInt = (bitOps.includes(op) || (intOps.includes(op) && (ta === "int" || tb === "int") && isIntish(a, ta) && isIntish(b, tb))) && WIDTH[ta] === 1 && WIDTH[tb] === 1;
    if (useInt) return this.intOp(op, a, b, n);
    const cmp = ["<", "<=", ">", ">=", "==", "===", "!=", "!=="];
    if (cmp.includes(op)) {
      const g = op === "===" ? "==" : op === "!==" ? "!=" : op;
      const ca = lanesOf(a);
      const cb = lanesOf(b);
      if (ca && cb) {
        const x = ca[0];
        const y = cb[0];
        return { k: "bool", v: g === "<" ? x < y : g === "<=" ? x <= y : g === ">" ? x > y : g === ">=" ? x >= y : g === "==" ? x === y : x !== y };
      }
      if (ta === "bool" && tb === "bool") return this.emit("bool", `${code(a)} ${g} ${code(b)}`);
      const t = ta === "int" && tb === "int" ? "int" : "float";
      if (WIDTH[ta] > 1 || WIDTH[tb] > 1) this.fail("comparing vectors", n);
      return this.emit("bool", `${code(a, t)} ${g} ${code(b, t)}`);
    }
    // Float arithmetic, lane by lane, a scalar going to every lane.
    const wa = WIDTH[ta];
    const wb = WIDTH[tb];
    if (wa > 1 && wb > 1 && wa !== wb) this.fail(`${op} between vectors of ${wa} and ${wb} lanes`, n);
    const w = Math.max(wa, wb);
    const t = VEC[w];
    const ca = lanesOf(a);
    const cb = lanesOf(b);
    const f = FOLD2[op];
    if (!f) this.fail(`the operator ${op} isn't allowed on numbers`, n);
    if (ca && cb) {
      return constVec(Array.from({ length: w }, (_, i) => f(ca[wa > 1 ? i : 0], cb[wb > 1 ? i : 0])));
    }
    const x = code(a, ta === "bool" || ta === "int" ? (wa === 1 ? "float" : t) : ta);
    const y = code(b, tb === "bool" || tb === "int" ? (wb === 1 ? "float" : t) : tb);
    switch (op) {
      case "+":
      case "-":
      case "*":
        return this.emit(t, `${x} ${op} ${y}`);
      case "/":
        return this.emit(t, cb && cb.every((q) => q !== 0) ? `${x} / ${y}` : `${x} / _nz(${y})`);
      case "%":
        return this.emit(t, `_rem(${code(a, t)}, ${code(b, t)})`);
      case "**":
        return this.emit(t, `pow(abs(${code(a, t)}), ${code(b, t)})`);
      default:
        return this.fail(`the operator ${op} isn't allowed on numbers`, n);
    }
  }

  intOp(op: string, a: V, b: V, n: Node): V {
    const ia = a.k === "int" ? a.v : a.k === "num" ? a.v | 0 : null;
    const ib = b.k === "int" ? b.v : b.k === "num" ? b.v | 0 : null;
    if (ia !== null && ib !== null) {
      let r: number;
      switch (op) {
        case "+":
          r = (ia + ib) | 0;
          break;
        case "-":
          r = (ia - ib) | 0;
          break;
        case "*":
          r = Math.imul(ia, ib);
          break;
        case "&":
          r = ia & ib;
          break;
        case "|":
          r = ia | ib;
          break;
        case "^":
          r = ia ^ ib;
          break;
        case "<<":
          r = ia << ib;
          break;
        case ">>":
          r = ia >> ib;
          break;
        case ">>>":
          r = (ia >>> ib) | 0;
          break;
        case "%":
          r = ib === 0 ? 0 : ia % ib;
          break;
        default:
          this.fail(`the operator ${op} isn't allowed on ints`, n);
      }
      return { k: "int", v: r };
    }
    const x = code(a, "int");
    const y = code(b, "int");
    const shiftB = ib !== null ? String(ib & 31) : `(${y} & 31)`;
    switch (op) {
      case "<<":
        return this.emit("int", `${x} << ${shiftB}`);
      case ">>":
        return this.emit("int", `${x} >> ${shiftB}`);
      case ">>>":
        return this.emit("int", `int(uint(${x}) >> ${ib !== null ? `${ib & 31}u` : `uint(${y} & 31)`})`);
      case "%":
        return this.emit("int", `_irem(${x}, ${y})`);
      default:
        return this.emit("int", `${x} ${op} ${y}`);
    }
  }

  // ---- Builtins

  global(name: string, self: V): V {
    switch (name) {
      case "PI":
        return { k: "num", v: Math.PI };
      case "time":
        return { k: "rt", t: "float", c: "u_time" };
      case "dt":
        return { k: "rt", t: "float", c: "u_dt" };
      case "frame":
        return { k: "rt", t: "float", c: "u_frame" };
      case "first":
        return { k: "rt", t: "bool", c: "(u_first > 0.5)" };
      case "fresh":
        return { k: "rt", t: "bool", c: "(u_fresh > 0.5)" };
      case "turn":
        return { k: "rt", t: "float", c: "u_turn" };
      case "still":
        return { k: "rt", t: "float", c: "u_still" };
      case "size":
        return { k: "rt", t: "vec2", c: "u_size" };
      case "res":
        return { k: "rt", t: "vec2", c: "u_res" };
      case "px":
        return { k: "rt", t: "float", c: "u_px" };
      case "composer":
        return { k: "rt", t: "vec4", c: "u_composer" };
      case "pixel":
        return { k: "rt", t: "vec2", c: "gl_FragCoord.xy" };
      case "vertex":
        return { k: "rt", t: "float", c: "float(gl_VertexID)" };
      case "instance":
        return { k: "rt", t: "float", c: "float(gl_InstanceID)" };
      case "coord":
        return { k: "rt", t: "vec2", c: "vec2(gl_PointCoord.x, 1.0 - gl_PointCoord.y)" };
      case "pointerCount":
        return { k: "rt", t: "float", c: "u_pcount" };
      case "pointers":
        return { k: "pointers" };
      case "scene":
        return { k: "scene" };
      default:
        return self;
    }
  }

  builtin(name: string, args: V[], node: Node): V {
    const need = (i: number): V => {
      const v = args[i];
      if (!v || !isNumeric(v)) this.fail(`${name} needs a number as argument ${i + 1}`, node);
      return v;
    };
    switch (name) {
      case "vec2":
      case "vec3":
      case "vec4":
        return this.construct(WIDTH[name as GT], args, node);
      case "int": {
        const v = need(0);
        if (v.k === "int") return v;
        if (v.k === "num") return { k: "int", v: Math.trunc(v.v) | 0 };
        if (typeOf(v) === "int") return v;
        return this.emit("int", `int(${code(v, "float")})`);
      }
      case "signed": {
        const v = need(0);
        if (v.k === "int" || v.k === "num") return { k: "num", v: v.v | 0 };
        return this.emit("float", `float(${code(v, "int")})`);
      }
      case "unsigned": {
        const v = need(0);
        if (v.k === "int" || v.k === "num") return { k: "num", v: v.v >>> 0 };
        return this.emit("float", `float(uint(${code(v, "int")}))`);
      }
      case "length": {
        const v = need(0);
        const c = lanesOf(v);
        if (c) return { k: "num", v: Math.hypot(...c) };
        return this.emit("float", WIDTH[typeOf(v)] === 1 ? `abs(${code(v, "float")})` : `length(${code(v)})`);
      }
      case "dot": {
        const a = need(0);
        const b = need(1);
        const w = Math.max(WIDTH[typeOf(a)], WIDTH[typeOf(b)]);
        const ca = lanesOf(a);
        const cb = lanesOf(b);
        if (ca && cb) return { k: "num", v: Array.from({ length: w }, (_, i) => ca[ca.length > 1 ? i : 0] * cb[cb.length > 1 ? i : 0]).reduce((x, y) => x + y, 0) };
        return this.emit("float", w === 1 ? `${code(a, "float")} * ${code(b, "float")}` : `dot(${code(a, VEC[w])}, ${code(b, VEC[w])})`);
      }
      case "range": {
        const from = args.length > 1 ? lanesOf(need(0)) : [0];
        const to = lanesOf(need(args.length > 1 ? 1 : 0));
        if (!from || !to) this.needConst("range's ends must be known while reading", node);
        const items: Slot[] = [];
        for (let i = from[0]; i < to[0]; i++) items.push(constSlot({ k: "num", v: i }));
        if (items.length > 4096) this.fail("a range that long", node);
        return { k: "arr", items };
      }
      case "box": {
        const v = args[0] ?? { k: "undef" };
        const props = new Map<string, Slot>([["v", { v, mutable: true, block: this.gen?.block ?? null }]]);
        return { k: "obj", props };
      }
      case "pointer":
        return pointerAt(need(0));
      case "values":
        return this.values(args[0], node);
      case "table":
        return this.table(args[0], args[1], node);
      case "buffer":
        return this.buffer(args[0], args[1], node);
      case "picture": {
        const f = args[0];
        if (f?.k !== "fn") this.fail("picture needs a function", node);
        return { k: "pass", pass: { kind: "picture", color: f } };
      }
      case "shapes": {
        const o = args[0];
        if (o?.k !== "obj" || args[1]?.k !== "fn" || args[2]?.k !== "fn") this.fail("shapes needs options, a place function and a paint function", node);
        const opts: Record<string, V> = {};
        for (const [k2, s] of o.props) opts[k2] = this.read(s);
        return { k: "pass", pass: { kind: "shapes", opts, place: args[1], paint: args[2], line: node.loc?.start?.line } };
      }
      case "shader": {
        const o = args[0];
        if (o?.k !== "obj") this.fail("shader needs { passes }", node);
        const fpsV = o.props.get("fps");
        const fps = fpsV ? lanesOf(this.read(fpsV))?.[0] : 30;
        if (fps !== 30 && fps !== 60) this.fail("fps is 30 or 60", node);
        const passes = o.props.get("passes");
        const list = passes ? this.read(passes) : null;
        if (!list || list.k !== "arr") this.fail("shader needs a list of passes", node);
        return { k: "program", fps, passes: list.items.map((s) => this.read(s)) };
      }
    }
    return this.math(name, args, node);
  }

  construct(w: number, args: V[], node: Node): V {
    const parts = args.filter((a) => a.k !== "undef");
    if (!parts.length) this.fail(`vec${w} needs parts`, node);
    for (const p of parts) if (!isNumeric(p)) this.fail(`vec${w} of ${describe(p)}`, node);
    const widths = parts.map((p) => WIDTH[typeOf(p)]);
    const total = widths.reduce((a, b) => a + b, 0);
    const consts = parts.map(lanesOf);
    if (parts.length === 1 && widths[0] === 1) {
      if (consts[0]) return constVec(Array(w).fill(consts[0][0]));
      return this.emit(VEC[w], `${VEC[w]}(${code(parts[0], "float")})`);
    }
    if (parts.length === 1 && widths[0] >= w) {
      if (consts[0]) return constVec(consts[0].slice(0, w));
      return widths[0] === w ? parts[0] : this.emit(VEC[w], `${VEC[w]}(${code(parts[0])})`);
    }
    if (total !== w) this.fail(`vec${w} from parts of ${total} lanes`, node);
    if (consts.every(Boolean)) return constVec(consts.flatMap((c) => c!));
    return this.emit(VEC[w], `${VEC[w]}(${parts.map((p, i) => code(p, widths[i] === 1 ? "float" : VEC[widths[i]])).join(", ")})`);
  }

  math(name: string, args: V[], node: Node): V {
    const spec = MATH[name];
    if (!spec) this.fail(`${name} can't be called`, node);
    if (args.length < spec.n) this.fail(`${name} needs ${spec.n} arguments`, node);
    const vs = args.slice(0, spec.n);
    for (const v of vs) if (!isNumeric(v)) this.fail(`${name} of ${describe(v)}`, node);
    const widths = vs.map((v) => WIDTH[typeOf(v)]);
    const w = Math.max(...widths);
    for (const x of widths) if (x > 1 && x !== w) this.fail(`${name} of vectors of different widths`, node);
    const cs = vs.map(lanesOf);
    if (cs.every(Boolean) && spec.fold) {
      return constVec(Array.from({ length: w }, (_, i) => spec.fold!(...cs.map((c) => c![c!.length > 1 ? i : 0]))));
    }
    const t = VEC[w];
    const argCode = vs.map((v) => code(v, t));
    return this.emit(t, spec.glsl(argCode, t, this.gen?.stage ?? "frag"));
  }

  values(o: V | undefined, node: Node): V {
    if (o?.k !== "obj") this.fail("values needs a record of ranges", node);
    if (this.valueDefs.length) this.fail("values is called once", node);
    const props = new Map<string, Slot>();
    for (const [name, s] of o.props) {
      const r = this.read(s);
      if (r.k !== "arr" || r.items.length !== 2) this.fail(`values' ${name} needs [low, high]`, node);
      const [low, high] = r.items.map((x) => lanesOf(this.read(x))?.[0]);
      if (low === undefined || high === undefined) this.fail(`values' ${name} needs numbers`, node);
      const i = this.valueDefs.length;
      this.valueDefs.push({ name, low, high });
      props.set(name, constSlot({ k: "rt", t: "float", c: `u_val[${i}]` }));
    }
    if (this.valueDefs.length > 8) this.fail("more than 8 values", node);
    return { k: "obj", props };
  }

  table(rowsV: V | undefined, kind: V | undefined, node: Node): V {
    if (rowsV?.k !== "arr") this.fail("table needs a list of rows", node);
    const rows = rowsV.items.map((s) => {
      const r = this.read(s);
      if (r.k === "arr") return r.items.map((x) => lanesOf(this.read(x))?.[0]);
      return lanesOf(r);
    });
    if (rows.some((r) => !r || r.some((x) => x === undefined))) this.fail("a table's rows must be numbers known while reading", node);
    const width = (rows[0] as number[]).length;
    if (width < 1 || width > 4 || rows.some((r) => r!.length !== width)) this.fail("a table's rows are 1 to 4 numbers, all alike", node);
    if (rows.length > 256) this.fail("a table of more than 256 rows", node);
    const t: TableVal = { k: "table", id: this.tables.length, rows: rows as number[][], width, isInt: kind?.k === "str" && kind.v === "int" };
    this.tables.push(t);
    return t;
  }

  buffer(o: V | undefined, color: V | undefined, node: Node): V {
    const opts = o?.k === "obj" ? o : null;
    if (!opts) this.fail("buffer needs options", node);
    const get = (k: string): V | undefined => {
      const s = opts.props.get(k);
      return s ? this.read(s) : undefined;
    };
    const num = (k: string): number | undefined => {
      const v = get(k);
      if (v === undefined || v.k === "undef") return undefined;
      const c = lanesOf(v);
      if (!c) this.needConst(`buffer's ${k} must be known while reading`, node);
      return c[0];
    };
    const str = (k: string): string | undefined => {
      const v = get(k);
      return v?.k === "str" ? v.v : undefined;
    };
    let size: [number, number] | undefined;
    const sv = get("size");
    if (sv && sv.k !== "undef") {
      const lanes = sv.k === "arr" ? sv.items.map((s) => lanesOf(this.read(s))?.[0]) : lanesOf(sv);
      if (!lanes || lanes.length !== 2 || lanes.some((x) => x === undefined)) this.fail("buffer's size is [width, height]", node);
      size = [Math.max(1, Math.min(2048, Math.round(lanes[0]!))), Math.max(1, Math.min(2048, Math.round(lanes[1]!)))];
    }
    const float = num("float");
    if (float !== undefined && float !== 16 && float !== 32) this.fail("buffer's float is 16 or 32", node);
    const filter = (str("filter") ?? "linear") as BufferFilter;
    if (!["linear", "nearest", "mipmap"].includes(filter)) this.fail(`a buffer filter of ${filter}`, node);
    const onceV = get("once");
    const buf: ShaderBuffer = {
      id: this.buffers.length,
      name: `b${this.buffers.length}`,
      scale: num("scale"),
      size,
      float: float as 16 | 32 | undefined,
      filter,
      wrap: str("wrap") === "repeat" ? "repeat" : "clamp",
      repeat: Math.max(1, Math.min(24, Math.round(num("repeat") ?? 1))),
      once: onceV?.k === "bool" ? onceV.v : false,
      body: color?.k === "fn",
    };
    this.buffers.push(buf);
    return { k: "buf", buf, color: color?.k === "fn" ? color : null };
  }

  // ---- Passes

  compilePasses(program: V & { k: "program" }): ShaderProgram {
    const passes: ShaderPass[] = [];
    let pictures = 0;
    for (const p of program.passes) {
      if (p.k === "buf") {
        passes.push({ kind: "buffer", buffer: p.buf.id, frag: p.color ? this.fragment(p.color, (v) => code(this.vec4(v), "vec4")) : null });
      } else if (p.k === "pass" && p.pass.kind === "picture") {
        pictures++;
        passes.push({ kind: "picture", frag: this.fragment(p.pass.color, (v) => code(this.vec4(v), "vec4")) });
      } else if (p.k === "pass" && p.pass.kind === "shapes") {
        passes.push(this.shapesPass(p.pass));
      } else this.fail(`a pass that is ${describe(p)}`);
    }
    if (pictures !== 1) this.fail("a shader has exactly one picture");
    return { fps: program.fps, buffers: this.buffers, passes, values: this.valueDefs };
  }

  vec4(v: V): V {
    if (!isNumeric(v)) this.fail(`a color that is ${describe(v)}`);
    const t = typeOf(v);
    if (t === "vec4") return v;
    if (WIDTH[t] === 1) return { k: "rt", t: "vec4", c: `vec4(${code(v, "float")})` };
    this.fail(`a color of ${WIDTH[t]} lanes (it needs 4)`);
  }

  /** Runs `body` as the main function of one shader stage; returns that function's GLSL body. */
  inStage(stage: "frag" | "vert", body: () => string): string {
    const root = new Block();
    this.gen = { stage, root, block: root, fns: [], stops: [] };
    try {
      const tail = body();
      root.lines.push(tail);
      return renderBlock(root, 1);
    } finally {
      this.gen = null;
    }
  }

  pixelValue(extra?: Record<string, V>): V {
    const props = new Map<string, Slot>([
      ["uv", constSlot({ k: "rt", t: "vec2", c: "(gl_FragCoord.xy / u_res)" })],
      ["point", constSlot({ k: "rt", t: "vec2", c: "(gl_FragCoord.xy / u_res * u_size)" })],
      ["cell", constSlot({ k: "rt", t: "vec2", c: "floor(gl_FragCoord.xy)" })],
      ["pixel", constSlot({ k: "rt", t: "vec2", c: "gl_FragCoord.xy" })],
      ["px", constSlot({ k: "rt", t: "float", c: "u_px" })],
    ]);
    for (const [k, v] of Object.entries(extra ?? {})) props.set(k, constSlot(v));
    return { k: "obj", props };
  }

  fragment(color: Closure, out: (v: V) => string, extra?: Record<string, V>, prelude = ""): string {
    const main = this.inStage("frag", () => {
      const v = this.call(color, [this.pixelValue(extra)], color.node);
      return `o_color = ${out(v)};`;
    });
    return assemble(`${prelude}out vec4 o_color;\n`, main, this);
  }

  shapesPass(p: { opts: Record<string, V>; place: Closure; paint: Closure; line?: number }): ShaderPass {
    this.line = p.line ?? this.line;
    const num = (k: string, dflt?: number): number => {
      const v = p.opts[k];
      if (!v || v.k === "undef") {
        if (dflt === undefined) this.fail(`shapes needs ${k}`);
        return dflt;
      }
      const c = lanesOf(v);
      if (!c) this.needConst(`shapes' ${k} must be known while reading`);
      return c[0];
    };
    const str = (k: string): string | undefined => (p.opts[k]?.k === "str" ? (p.opts[k] as { v: string }).v : undefined);
    const count = Math.round(num("count"));
    const instances = Math.round(num("instances", 1));
    num("cover");
    const draw = (str("draw") ?? "triangles") as "triangles" | "strip" | "points" | "lines";
    const intoV = p.opts.into;
    const into = intoV?.k === "buf" ? intoV.buf.id : null;
    const blend = str("blend") === "add" ? "add" : "over";
    const clearV = p.opts.clear;
    const clear = clearV?.k === "bool" ? clearV.v : false;
    const vertMain = this.inStage("vert", () => {
      const v = this.call(p.place, [{ k: "rt", t: "float", c: "float(gl_VertexID)" }, { k: "rt", t: "float", c: "float(gl_InstanceID)" }], p.place.node);
      if (v.k !== "obj") this.fail("a shape's place returns { at, ... }");
      const field = (k: string): V | null => {
        const s = v.props.get(k);
        const x = s ? this.read(s) : null;
        return x && x.k !== "undef" ? x : null;
      };
      const at = field("at");
      const hide = field("hide");
      const size = field("size");
      const a = field("a");
      const b = field("b");
      const atCode = at ? posCode(at, (msg) => this.fail(msg)) : "vec4(2.0, 2.0, 2.0, 1.0)";
      const lines = [
        `gl_Position = ${atCode};`,
        `gl_PointSize = ${size ? `clamp(${code(size, "float")}, 1.0, 64.0)` : "1.0"};`,
        `v_a = ${a ? padVec4(a) : "vec4(0.0)"};`,
        `v_b = ${b ? padVec4(b) : "vec4(0.0)"};`,
        `v_hide = ${hide ? `${code(this.truth(hide, null), "bool")} ? 1.0 : 0.0` : "0.0"};`,
      ];
      return lines.join("\n");
    });
    const vert = assemble("out vec4 v_a;\nout vec4 v_b;\nout float v_hide;\n", vertMain, this);
    const spotExtra: Record<string, V> = {
      coord: { k: "rt", t: "vec2", c: "vec2(gl_PointCoord.x, 1.0 - gl_PointCoord.y)" },
      a: { k: "rt", t: "vec4", c: "v_a" },
      b: { k: "rt", t: "vec4", c: "v_b" },
    };
    const frag = this.fragment(p.paint, (v) => code(this.vec4(v), "vec4"), spotExtra, "in vec4 v_a;\nin vec4 v_b;\nin float v_hide;\n").replace("void main() {\n", "void main() {\n  if (v_hide > 0.0) discard;\n");
    return { kind: "shapes", vert, frag, count, instances, draw, into, blend, clear };
  }
}

function posCode(at: V, fail: (msg: string) => never): string {
  const t = typeOf(at);
  if (t === "vec2") return `vec4(${code(at)}, 0.0, 1.0)`;
  if (t === "vec3") return `vec4(${code(at)}, 1.0)`;
  if (t === "vec4") return code(at);
  return fail("a shape's at needs 2 to 4 lanes");
}

function padVec4(v: V): string {
  const t = typeOf(v);
  const w = WIDTH[t];
  if (w === 4) return code(v);
  if (w === 1) return `vec4(${code(v, "float")}, 0.0, 0.0, 0.0)`;
  return `vec4(${code(v)}, ${Array(4 - w).fill("0.0").join(", ")})`;
}

function pointerAt(i: V): V {
  const k = lanesOf(i);
  const idx = k ? String(Math.max(0, Math.min(3, Math.trunc(k[0])))) : `clamp(${code(i, "int")}, 0, 3)`;
  const w = `u_pw[${idx}]`;
  const info = `u_pi[${idx}]`;
  const entries: [string, GT, string][] = [
    ["where", "vec4", w],
    ["info", "vec4", info],
    ["at", "vec2", `(${w}.xy * u_size)`],
    ["was", "vec2", `(${w}.zw * u_size)`],
    ["age", "float", `${info}.x`],
    ["down", "float", `${info}.y`],
    ["over", "float", `${info}.z`],
    ["gone", "float", `${info}.w`],
  ];
  return { k: "obj", props: new Map(entries.map(([n, t, c]) => [n, constSlot({ k: "rt", t, c })])) };
}

function unify(a: GT, b: GT): GT {
  if (a === b) return a;
  if (a === "bool") return b === "int" ? "int" : b;
  if (b === "bool") return a;
  if (WIDTH[a] === 1 && WIDTH[b] === 1) return "float";
  return WIDTH[a] >= WIDTH[b] ? (a === "int" ? "float" : a) : b;
}

function glslType(t: GT): string {
  return t;
}

function zero(t: GT): string {
  if (t === "int") return "0";
  if (t === "bool") return "false";
  return t === "float" ? "0.0" : `${t}(0.0)`;
}

function renderBlock(b: Block, depth: number): string {
  const pad = "  ".repeat(depth);
  const out: string[] = [];
  for (const l of b.lines) {
    const text = typeof l === "string" ? l : l.text;
    if (!text) continue;
    for (const line of text.split("\n")) if (line.trim()) out.push(pad + line);
  }
  return out.join("\n");
}

const FOLD2: Record<string, (a: number, b: number) => number> = {
  "+": (a, b) => a + b,
  "-": (a, b) => a - b,
  "*": (a, b) => a * b,
  "/": (a, b) => (b === 0 ? a / 1e-30 : a / b),
  "%": (a, b) => (b === 0 ? 0 : a % b),
  "**": (a, b) => Math.pow(Math.abs(a), b),
};

interface MathSpec {
  n: number;
  fold?: (...x: number[]) => number;
  glsl: (args: string[], t: GT, stage: "frag" | "vert") => string;
}

const call1 = (fn: string) => (a: string[]) => `${fn}(${a[0]})`;
const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0 || 1e-30)));
  return t * t * (3 - 2 * t);
};

const MATH: Record<string, MathSpec> = {
  abs: { n: 1, fold: Math.abs, glsl: call1("abs") },
  sign: { n: 1, fold: Math.sign, glsl: call1("sign") },
  floor: { n: 1, fold: Math.floor, glsl: call1("floor") },
  trunc: { n: 1, fold: Math.trunc, glsl: call1("trunc") },
  fract: { n: 1, fold: (x) => x - Math.floor(x), glsl: call1("fract") },
  sqrt: { n: 1, fold: (x) => Math.sqrt(Math.max(0, x)), glsl: (a, t) => `sqrt(max(${a[0]}, ${zero(t)}))` },
  sin: { n: 1, fold: Math.sin, glsl: call1("sin") },
  cos: { n: 1, fold: Math.cos, glsl: call1("cos") },
  exp: { n: 1, fold: (x) => Math.exp(Math.min(x, 88)), glsl: (a, t) => `exp(min(${a[0]}, ${t === "float" ? "88.0" : `${t}(88.0)`}))` },
  log: { n: 1, fold: (x) => Math.log(Math.max(x, 1e-38)), glsl: (a, t) => `log(max(${a[0]}, ${t === "float" ? "1e-38" : `${t}(1e-38)`}))` },
  tanh: { n: 1, fold: Math.tanh, glsl: (a, t) => `tanh(clamp(${a[0]}, ${t === "float" ? "-15.0" : `${t}(-15.0)`}, ${t === "float" ? "15.0" : `${t}(15.0)`}))` },
  normalize: { n: 1, glsl: (a, t) => (t === "float" ? `sign(${a[0]})` : `_nrm(${a[0]})`) },
  min: { n: 2, fold: Math.min, glsl: (a) => `min(${a[0]}, ${a[1]})` },
  max: { n: 2, fold: Math.max, glsl: (a) => `max(${a[0]}, ${a[1]})` },
  mod: { n: 2, fold: (a, b) => (b === 0 ? 0 : a - b * Math.floor(a / b)), glsl: (a) => `mod(${a[0]}, _nz(${a[1]}))` },
  quot: { n: 2, fold: (a, b) => Math.trunc(b === 0 ? 0 : a / b), glsl: (a) => `trunc(${a[0]} / _nz(${a[1]}))` },
  pow: { n: 2, fold: (a, b) => Math.pow(Math.abs(a), b), glsl: (a) => `pow(abs(${a[0]}), ${a[1]})` },
  step: { n: 2, fold: (e, x) => (x < e ? 0 : 1), glsl: (a) => `step(${a[0]}, ${a[1]})` },
  atan: { n: 2, fold: Math.atan2, glsl: (a) => `_atan2(${a[0]}, ${a[1]})` },
  mix: { n: 3, fold: (a, b, t) => a + (b - a) * t, glsl: (a) => `mix(${a[0]}, ${a[1]}, ${a[2]})` },
  clamp: { n: 3, fold: (x, lo, hi) => Math.min(Math.max(x, lo), hi), glsl: (a) => `clamp(${a[0]}, ${a[1]}, ${a[2]})` },
  smoothstep: { n: 3, fold: smooth, glsl: (a) => `_ss(${a[0]}, ${a[1]}, ${a[2]})` },
  dx: { n: 1, glsl: (a, t, stage) => (stage === "frag" ? `dFdx(${a[0]})` : zero(t)) },
  dy: { n: 1, glsl: (a, t, stage) => (stage === "frag" ? `dFdy(${a[0]})` : zero(t)) },
  fwidth: { n: 1, glsl: (a, t, stage) => (stage === "frag" ? `fwidth(${a[0]})` : zero(t)) },
};

const BUILTINS = [
  "vec2", "vec3", "vec4", "PI", "abs", "sign", "floor", "trunc", "fract", "sqrt", "sin", "cos", "exp", "log", "tanh", "normalize",
  "length", "dot", "min", "max", "mod", "quot", "pow", "step", "atan", "mix", "clamp", "smoothstep", "dx", "dy", "fwidth", "int",
  "signed", "unsigned", "time", "dt", "frame", "first", "fresh", "turn", "still", "size", "res", "px", "composer", "pixel", "vertex",
  "instance", "coord", "pointerCount", "pointer", "pointers", "values", "range", "box", "table", "scene", "buffer", "picture", "shapes", "shader",
];

const HELPERS = (() => {
  const out: string[] = [];
  for (const t of ["float", "vec2", "vec3", "vec4"]) {
    const z = t === "float" ? "0.0" : `${t}(0.0)`;
    const isZero = t === "float" ? "float(x == 0.0)" : `${t}(equal(x, ${z}))`;
    out.push(`${t} _nz(${t} x) { return x + ${isZero} * 1e-30; }`);
    out.push(`${t} _ss(${t} a, ${t} b, ${t} x) { ${t} t = clamp((x - a) / _nz(b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }`);
    out.push(`${t} _rem(${t} a, ${t} b) { return a - _nz(b) * trunc(a / _nz(b)); }`);
    const both = t === "float" ? "float(x == 0.0 && y == 0.0)" : `${t}(equal(x, ${z})) * ${t}(equal(y, ${z}))`;
    out.push(`${t} _atan2(${t} y, ${t} x) { return atan(y, x + ${both} * 1e-30); }`);
    if (t !== "float") out.push(`${t} _nrm(${t} v) { float l = length(v); return l > 0.0 ? v / l : v * 0.0; }`);
  }
  out.push("int _irem(int a, int b) { return b == 0 ? 0 : a - b * (a / b); }");
  return out.join("\n");
})();

const UNIFORMS = `uniform float u_time;
uniform float u_dt;
uniform float u_frame;
uniform float u_first;
uniform float u_fresh;
uniform float u_turn;
uniform float u_still;
uniform float u_pcount;
uniform float u_px;
uniform vec2 u_size;
uniform vec2 u_res;
uniform vec4 u_composer;
uniform vec4 u_pw[4];
uniform vec4 u_pi[4];
uniform float u_val[8];
`;

/** A whole shader: version, precision, the uniforms, samplers and tables its body names, helpers. */
function assemble(io: string, main: string, c: Compiler): string {
  const used = new Set(main.match(/\b(u_b\d+|u_bsize\d+|u_scene|_T\d+)\b/g) ?? []);
  const decls: string[] = [];
  if (used.has("u_scene")) decls.push("uniform sampler2D u_scene;");
  for (const b of c.buffers) {
    if (used.has(`u_b${b.id}`)) decls.push(`uniform sampler2D u_b${b.id};`);
    if (used.has(`u_b${b.id}`) || used.has(`u_bsize${b.id}`)) decls.push(`uniform vec2 u_bsize${b.id};`);
  }
  for (const t of c.tables) {
    if (!used.has(`_T${t.id}`)) continue;
    const type = t.isInt ? IVEC[t.width] : VEC[t.width];
    const item = (r: number[]) => (t.isInt ? (t.width === 1 ? il(r[0]) : `${type}(${r.map(il).join(", ")})`) : t.width === 1 ? fl(r[0]) : `${type}(${r.map(fl).join(", ")})`);
    decls.push(`const ${type} _T${t.id}[${t.rows.length}] = ${type}[${t.rows.length}](${t.rows.map(item).join(", ")});`);
  }
  const head = `#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2D;\n`;
  return `${head}${UNIFORMS}${decls.join("\n")}\n${HELPERS}\n${io}void main() {\n${main}\n}\n`;
}

/** Compiles a shader file's source; throws a ShaderError naming the line it refuses. */
export function compileShader(source: string): ShaderProgram {
  return new Compiler().run(source);
}

/** The vertex shader of a pass drawn over the whole target: one triangle, from gl_VertexID. */
export const FULLSCREEN_VERT = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`;
