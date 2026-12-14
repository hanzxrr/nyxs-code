import { expect, it } from "vitest";
import { withSources } from "../sources";

const A = { title: "Vite 8 [guía]", url: "https://vite.dev/blog" };
const B = { title: "Releases", url: "https://github.com/vitejs/vite/releases" };
const LIST = `- [${A.title}](${A.url})\n- [**Releases**](${B.url})`;

it("takes the list of sources at the end, with its heading apart, together or bold", () => {
  for (const parts of [["Texto", "**Sources:**", LIST], ["Texto", `**Fuentes:**\n${LIST}`], ["Texto", "## Sources", LIST], ["Texto\nSources:", LIST]]) expect(withSources(parts)).toEqual(["Texto", { sources: [A, B] }]);
});

it("takes the ones on a line of their own", () => {
  expect(withSources(["Texto", `**Fuentes:** [${A.title}](${A.url}) · [Releases](${B.url})`])).toEqual(["Texto", { sources: [A, B] }]);
  expect(withSources(["出典: https://vite.dev/blog"])).toEqual([{ sources: [{ title: "vite.dev", url: A.url }] }]);
});

it("leaves alone lists with something else to read, and ones that aren't at the end", () => {
  for (const parts of [["Fuentes:", `${LIST}\n- Mi memoria`], ["Fuentes:", `- [Vite](${A.url}): lo más claro`], ["Enlaces:", LIST], [LIST], ["Fuentes:", LIST, "Más texto"]]) expect(withSources(parts)).toEqual(parts);
});

it("doesn't go back to a plain list while the next link is being written", () => {
  const writing = ["Sources:", `${LIST}\n- [Otro](https://ot`];
  expect(withSources(writing, true)).toEqual([{ sources: [A, B] }]);
  expect(withSources(writing)).toEqual(writing);
});
