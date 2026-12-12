import { describe, expect, it } from "vitest";
import { questionAtEnd, waitingAsks } from "@/lib/sessionDirectory";

describe("waitingAsks", () => {
  it("says what each waiting session asks: its permissions, and its question with the options", () => {
    const asks = waitingAsks(
      [
        { chatId: "a", label: "Run: git push origin main" },
        { chatId: "a", label: "Edit src/App.tsx" },
      ],
      { chatId: "b", questions: [{ question: "¿Qué rama uso?", options: [{ label: "main" }, { label: "dev" }] }] },
    );
    expect(asks.get("a")).toBe("Permission: Run: git push origin main; Permission: Edit src/App.tsx");
    expect(asks.get("b")).toBe("Question: ¿Qué rama uso? (options: main / dev)");
    expect(waitingAsks([], null).size).toBe(0);
  });
});

describe("questionAtEnd", () => {
  it("finds the question a reply ends with, its last sentence alone", () => {
    expect(questionAtEnd("Revisé los cambios. Hay 26 archivos sin commit. ¿Quieres que haga el commit?")).toBe("¿Quieres que haga el commit?");
    expect(questionAtEnd("Listo.\n\n**¿Lo subo a main?**")).toBe("¿Lo subo a main?");
  });

  it("has none when the reply doesn't end asking, and skips the cards' markers", () => {
    expect(questionAtEnd("¿Esto? Ya está hecho.")).toBeUndefined();
    expect(questionAtEnd("Hecho ⟦TOOL⟧Bash⟦SEP⟧git status⟦SEP⟧ok?⟦/TOOL⟧")).toBeUndefined();
  });
});
