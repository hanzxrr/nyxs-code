// @vitest-environment jsdom
import { expect, it } from "vitest";
import { svgFile } from "../visualActions";

const CSS = '@import url("https://cdn.example/i.css");\n@font-face{font-family:"X";src:url(data:font/woff2;base64,AA)}\n:root{--border:red}';

it("makes a file of a visual that is one drawing, with its colours", () => {
  const svg = svgFile('<h2 class="sr-only">Flujo</h2><style>.a{fill:red}</style><svg viewBox="0 0 10 10"><rect class="a" width="5" height="5"/></svg>', CSS)!;
  expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
  expect(svg).toContain("--border:red");
  expect(svg).toContain(".a{fill:red}");
  expect(svg).not.toMatch(/@import|@font-face|sr-only/);
});

it("leaves out visuals with more than the drawing", () => {
  expect(svgFile("<div><svg></svg></div>", CSS)).toBeNull();
  expect(svgFile("<svg></svg><p>Texto</p>", CSS)).toBeNull();
  expect(svgFile("<svg></svg><script>1</script>", CSS)).toBeNull();
});
