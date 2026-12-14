import { expect, it } from "vitest";
import { citesAsLinks, citesFrom, isCite, replySources, shortSite, takeSources, withoutCites, withoutHalfCite } from "../sources";

const A = { title: "Vite 8 [guía]", url: "https://vite.dev/blog" };
const B = { title: "Releases", url: "https://github.com/vitejs/vite/releases" };
const LIST = `- [${A.title}](${A.url})\n- [**Releases**](${B.url})`;

it("takes the list of sources off the end, whatever its heading looks like", () => {
  for (const text of [`Texto\n\n**Sources:**\n\n${LIST}`, `Texto\n\n**Fuentes:**\n${LIST}`, `Texto\n## Sources\n\n${LIST}\n\n`, `Texto\n\n**Fuentes:** [${A.title}](${A.url}) · [Releases](${B.url})`])
    expect(takeSources(text)).toMatchObject({ text: expect.stringMatching(/^Texto\s*$/), sources: [A, B] });
  expect(takeSources("出典: https://vite.dev/blog").sources).toEqual([{ title: "", url: A.url }]);
});

it("leaves the text alone when the list has something else to read, or isn't at the end", () => {
  for (const text of [`Fuentes:\n${LIST}\n- Mi memoria`, `Fuentes:\n- [Vite](${A.url}): lo más claro`, `Enlaces:\n${LIST}`, LIST, `Fuentes:\n${LIST}\n\nMás texto`, "Fuentes:"])
    expect(takeSources(text)).toEqual({ text, sources: [] });
});

it("keeps the list out of sight while it is being written", () => {
  expect(takeSources("Texto\n\nSources:", true).text.trim()).toBe("Texto");
  expect(takeSources(`Texto\n\nSources:\n${LIST}\n- [Otro](https://ot`, true)).toMatchObject({ sources: [A, B] });
});

it("tells a citation from a link, and takes the ones in a row", () => {
  expect(isCite("cite", A.url)).toBe(true);
  expect(isCite("2", A.url)).toBe(true);
  expect(isCite("Vite 8", A.url)).toBe(false);
  expect(isCite("cite", "src/App.tsx")).toBe(false);
  const text = `Rápido. [cite](${A.url}) [cite](${B.url}) Y más [cite](${A.url})`;
  const start = text.indexOf(")") + 1;
  expect(citesFrom(text, start)).toEqual({ urls: [B.url], end: text.indexOf(" Y más") });
});

it("hides a citation until its address has arrived", () => {
  for (const half of [" [", " [ci", " [cite]", " [cite](https://vi"]) expect(withoutHalfCite(`Rápido.${half}`)).toBe("Rápido.");
  expect(withoutHalfCite("Rápido. [Vite](https://vi")).toBe("Rápido. [Vite](https://vi");
  expect(withoutHalfCite(`Rápido. [cite](${A.url})`)).toBe(`Rápido. [cite](${A.url})`);
});

it("names the pages from the list, then from the searches", () => {
  const texts = [`Uno [cite](${B.url}) dos [cite](${A.url}) tres [cite](https://react.dev/)`];
  expect(replySources([A], texts, [B])).toEqual([A, B, { url: "https://react.dev/", title: "" }]);
});

it("copies citations as links and doesn't read them aloud", () => {
  expect(citesAsLinks(`Rápido. [cite](${A.url})`)).toBe(`Rápido. ([vite](${A.url}))`);
  expect(withoutCites(`Rápido. [cite](${A.url}) Fin`)).toBe("Rápido. Fin");
});

it("calls a site by its name alone", () => {
  const names = { "https://docs.github.com/x": "github", "https://kt3k.github.io": "kt3k", "https://www.bbc.co.uk/news": "bbc", "https://es.wikipedia.org/wiki/A": "wikipedia", "https://t3.gg": "t3", "http://localhost:3000/a": "localhost" };
  for (const [url, name] of Object.entries(names)) expect(shortSite(url)).toBe(name);
});
