import { expect, it } from "vitest";
import { searchLinks, siteIcon } from "../searchLinks";
import { resultDetail } from "../toolDetail";

const VITE = { title: "Vite [guía]", url: "https://vite.dev/guide/" };
const REACT = { title: "React", url: "https://react.dev/" };

it("reads the pages of Nyxs' own search", () => {
  expect(searchLinks(`1. [${VITE.title}](${VITE.url})\n   Cómo empezar (2. con [otro](https://no.example/))\n2. [React](https://react.dev/)`)).toEqual([VITE, REACT]);
});

it("reads the pages of Claude Code's search, once each", () => {
  const answer = `Web search results for query: "vite"\n\nLinks: ${JSON.stringify([VITE, REACT])}\n\nTexto.\n\nLinks: ${JSON.stringify([VITE, { title: "x", url: "javascript:alert(1)" }, null])}\n`;
  expect(searchLinks(answer)).toEqual([VITE, REACT]);
  expect(searchLinks("Links: [roto]")).toEqual([]);
});

it("shows a tool's row what its answer has for the user", () => {
  expect(resultDetail("WebSearch", "1. [React](https://react.dev/)")).toEqual({ links: [REACT] });
  expect(resultDetail("WebSearch", "No results.")).toBeNull();
  expect(resultDetail("Bash", "hola\n")).toEqual({ output: "hola", outputTruncated: false });
  expect(resultDetail("Read", "contenido")).toBeNull();
});

it("asks only sites of the web for their icon", () => {
  expect(siteIcon("https://react.dev/learn")).toBe("https://react.dev/favicon.ico");
  expect(siteIcon("http://localhost:3000/a")).toBeUndefined();
});
