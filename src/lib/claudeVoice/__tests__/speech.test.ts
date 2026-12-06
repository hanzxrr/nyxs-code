import { describe, expect, it } from "vitest";
import { sayableUpTo, speakable, speakableText } from "../speech";

describe("what of a reply is said aloud", () => {
  it("reads the prose without markdown, links or code", () => {
    const reply = "## Resumen\n\nHe cambiado **dos** archivos en `src/app.ts`, mira [el diff](https://x.dev/d).\n\n```ts\nconst a = 1;\n```\n\n- Uno\n- Dos";
    expect(speakableText(reply)).toBe("Resumen\nHe cambiado dos archivos en src/app.ts, mira el diff.\nUno\nDos");
  });

  it("reads a table's cells, not its lines", () => {
    expect(speakableText("| Nombre | Edad |\n|---|---|\n| Ana | 30 |")).toBe("Nombre, Edad\nAna, 30");
  });

  it("says the text before a tool call while the tool runs, without waiting for the turn", () => {
    const reply = "Claro, déjame mirar qué hay pendiente.⟦TOOL⟧t1⟦SEP⟧Bash⟦SEP⟧git status⟦/TOOL⟧";
    const { text, settled } = speakable(reply);
    expect(text.slice(0, sayableUpTo(text, false, settled))).toBe("Claro, déjame mirar qué hay pendiente.");
    // Still being written, with nothing after it: it waits for its sentence to end.
    const writing = speakable("Claro, déjame mirar");
    expect(sayableUpTo(writing.text, false, writing.settled)).toBe(0);
  });

  it("says only finished sentences while the reply is being written", () => {
    const text = "Hola, ¿qué tal? Estoy mirando el archi";
    expect(text.slice(0, sayableUpTo(text, false))).toBe("Hola, ¿qué tal?");
    expect(sayableUpTo(text, true)).toBe(text.length);
    expect(sayableUpTo("Sin terminar", false)).toBe(0);
  });
});
