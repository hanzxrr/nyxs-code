// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { MarkdownText } from "../message/markdown";

afterEach(cleanup);

const html = (text: string) => {
  const p = render(<MarkdownText text={text} />).container;
  return [p.textContent, p.querySelector("strong")?.textContent, p.querySelector("em")?.textContent];
};

it("draws italics inside bold without leaving asterisks behind", () => {
  expect(html("**Imports Wasm en *fase source***.")).toEqual(["Imports Wasm en fase source.", "Imports Wasm en fase source", "fase source"]);
  expect(html("**Los *worker chunks* van dentro**")).toEqual(["Los worker chunks van dentro", "Los worker chunks van dentro", "worker chunks"]);
  expect(html("**2 * 3** y *esto*")).toEqual(["2 * 3 y esto", "2 * 3", "esto"]);
  expect(html("**uno** y **dos**")[0]).toBe("uno y dos");
});
