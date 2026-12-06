// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { componentNamed, detachedHtml, expandInstances, fillProps, instanceProps, readComponent, scopeCss } from "@/lib/artifacts/design/components";
import type { DesignDoc } from "@/lib/artifacts/design/model";

const CARD = `<!doctype html><html><head><style>body{margin:0;font-family:Inter} .card{padding:12px;color:{{x}}}</style></head><body>
<script type="application/json" data-props>{"title":"Hola","accent":"#785ee8","big":false,"size":2,"variant":["primary","ghost"]}</script>
<div class="card"><h3>{{ title }}</h3><p>{{subtitle}}</p></div></body></html>`;

describe("design components", () => {
  it("reads a component's props: the declared defaults, typed, then the other placeholders", () => {
    const src = readComponent(CARD);
    expect(src.props).toEqual([
      { name: "title", kind: "text", default: "Hola" },
      { name: "accent", kind: "color", default: "#785ee8" },
      { name: "big", kind: "boolean", default: false },
      { name: "size", kind: "number", default: 2 },
      { name: "variant", kind: "enum", default: "primary", options: ["primary", "ghost"] },
      { name: "subtitle", kind: "text", default: "" },
    ]);
    expect(src.css).toContain(".card{padding:12px");
    expect(src.body).not.toContain("data-props");
  });

  it("fills an instance's props, escaped, falling back on the defaults", () => {
    const src = readComponent(CARD);
    const html = fillProps(src, instanceProps({ name: "Card", subtitle: "<b>x</b>", style: "width:200px", "data-nid": "4" }));
    expect(html).toContain("<h3>Hola</h3>");
    expect(html).toContain("<p>&lt;b&gt;x&lt;/b&gt;</p>");
  });

  it("scopes a component's CSS to the box it's detached into", () => {
    const css = scopeCss("html, body { margin: 0 } .a, .b > i { color: red } @media (max-width: 400px) { .a { color: blue } } @keyframes k { from { opacity: 0 } }", "[k]");
    expect(css).toContain("[k]{ margin: 0 }");
    expect(css).toContain("[k] .a, [k] .b > i{ color: red }");
    expect(css).toContain("@media (max-width: 400px){[k] .a{ color: blue }}");
    expect(css).toContain("@keyframes k{ from { opacity: 0 } }");
  });

  it("detaches an instance into the component's markup, keeping its own style", () => {
    const out = detachedHtml("Card", readComponent(CARD), { name: "Card", title: "Reserva", style: "width: 240px" });
    expect(out).toMatch(/^<div data-instance-of="Card" data-k="\w+" style="width: 240px"><style>/);
    expect(out).toContain("<h3>Reserva</h3>");
    expect(out).toMatch(/\[data-instance-of="Card"\]\[data-k="\w+"\] \.card\{/);
  });

  it("expands instances for an export, nested ones too, never a component into itself", async () => {
    const pages: Record<string, string> = {
      Card: '<div class="c">{{title}}<dc-import name="Badge" text="Nuevo"></dc-import></div>',
      Badge: '<span>{{text}}</span><dc-import name="Badge"></dc-import>',
    };
    const out = await expandInstances('<!doctype html><html><body><dc-import name="Card" title="Casa Lucca"></dc-import><dc-import name="Nope"></dc-import></body></html>', async (n) => pages[n] ?? null);
    expect(out.startsWith("<!doctype html>")).toBe(true);
    expect(out).toContain("Casa Lucca");
    expect(out).toContain("<span>Nuevo</span>");
    expect(out).toContain('<dc-import name="Badge"></dc-import>');
    expect(out).toContain('<dc-import name="Nope"></dc-import>');
  });

  it("finds a component by its artboard's title, only when it's marked as one", () => {
    const doc: DesignDoc = {
      version: 1,
      comments: [],
      pages: [
        { id: "p1", name: "Page 1", items: [{ kind: "artboard", id: "b1", source: "board", title: "Card", x: 0, y: 0, w: 300, h: 200 }] },
        { id: "p2", name: "Kit", items: [{ kind: "artboard", id: "b2", source: "board", title: "Card", x: 0, y: 0, w: 300, h: 200, component: true }] },
      ],
    };
    expect(componentNamed(doc, "Card")?.id).toBe("b2");
    expect(componentNamed(doc, "Otra")).toBeUndefined();
  });
});
