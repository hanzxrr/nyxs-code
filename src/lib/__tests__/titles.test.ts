import { describe, expect, it } from "vitest";
import { clampTitle } from "@/lib/titles";

describe("clampTitle", () => {
  it("keeps a short title as it is", () => {
    expect(clampTitle("Fallo de subagentes al enviar")).toBe("Fallo de subagentes al enviar");
  });

  it("never leaves a cut hanging on a connector, a lone symbol or an open quote", () => {
    expect(clampTitle("Revisión de títulos de sesión sin recortes largos")).toBe("Revisión de títulos de sesión");
    expect(clampTitle('Subagents queued messages / "Send now" fails')).toBe("Subagents queued messages");
    expect(clampTitle("Login-Formular in React mit Validierung")).toBe("Login-Formular in React");
  });

  it("drops quotes, a title prefix and a final period", () => {
    expect(clampTitle('"Título: **Login con Google**."')).toBe("Login con Google");
  });
});
