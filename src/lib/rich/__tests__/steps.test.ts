import { expect, it } from "vitest";
import { parseGuide } from "../steps";

it("reads a guide and takes a step's code as a shell command unless told", () => {
  const g = parseGuide('{"title":"G","steps":[{"title":"A","code":"npm i\\n"},{"title":"B","code":"x = 1","lang":"python"},{"text":"solo texto"},{}]}')!;
  expect(g.title).toBe("G");
  expect(g.steps).toEqual([
    { title: "A", text: undefined, code: "npm i", lang: "bash" },
    { title: "B", text: undefined, code: "x = 1", lang: "python" },
    { title: "", text: "solo texto", code: undefined, lang: undefined },
  ]);
});

it.each(["", "{}", '{"steps":[]}', '{"steps":[{}]}', "no es json"])("has no guide in %j", (s) => {
  expect(parseGuide(s)).toBeNull();
});
