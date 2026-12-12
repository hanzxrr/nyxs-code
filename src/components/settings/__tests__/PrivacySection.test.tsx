// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({
  user: {} as Record<string, unknown>,
  merged: {} as Record<string, unknown>,
  updates: [] as [Record<string, unknown>, string | undefined][],
  consent: undefined as "granted" | "declined" | undefined,
  stats: { exists: false, chunks: 0 },
}));

vi.mock("@/lib/useSettings", () => ({
  useSettings: () => ({
    settings: fake.merged,
    perSource: { user: fake.user },
    update: async (partial: Record<string, unknown>, source?: string) => {
      fake.updates.push([partial, source]);
      return {};
    },
  }),
}));
vi.mock("@/lib/paths", () => ({ userNyxsDir: async () => "C:/Users/me/.nyxs", userSettingsFile: async () => "" }));
vi.mock("@/lib/ipc", () => ({ invoke: async () => null }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ save: async () => null }));
vi.mock("@/lib/globalConfig", () => ({
  loadGlobalConfig: async () => ({}),
  getRagConsent: async () => fake.consent,
  setRagConsent: async (_ws: string, c: "granted" | "declined") => { fake.consent = c; },
}));
vi.mock("@/lib/rag", () => ({
  ragStats: async () => ({ ...fake.stats, files: 0, model: "backend:qwen3-embedding-4b", dim: 2560 }),
}));

import { PrivacySection } from "@/components/settings/PrivacySection";
import { getTranslations, setLanguage } from "@/lib/i18n";
import { onRagIndexRequest, setRagRunStatus } from "@/lib/ragStatus";

beforeAll(() => setLanguage("es-ES"));
beforeEach(() => {
  fake.user = {};
  fake.merged = {};
  fake.updates = [];
  fake.consent = undefined;
  fake.stats = { exists: false, chunks: 0 };
  setRagRunStatus("E:/proj", undefined);
});
afterEach(cleanup);

const toggle = (name: string) => screen.getByRole("switch", { name });

describe("Settings › Privacy", () => {
  it("lists what goes to the Nyxs service, with the approved defaults", async () => {
    render(<PrivacySection title="Privacidad" />);
    await act(async () => {});
    expect(screen.getByText(/^Nyxs se ejecuta en tu equipo\. Tus chats, código y archivos se guardan en este dispositivo/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Política de privacidad" })).toBeTruthy();
    expect(screen.getByText("Preferencias")).toBeTruthy();
    expect(toggle("Títulos de los chats").getAttribute("aria-checked")).toBe("true");
    expect(toggle("Sugerencias del siguiente mensaje").getAttribute("aria-checked")).toBe("true");
    expect(toggle("Imágenes para modelos que no las ven").getAttribute("aria-checked")).toBe("true");
    expect(toggle("Búsqueda semántica en el servicio de Nyxs").getAttribute("aria-checked")).toBe("false");
    expect(toggle("Datos del equipo").getAttribute("aria-checked")).toBe("true");
    expect(toggle("Informes de errores").getAttribute("aria-checked")).toBe("true");
    // What goes out on its own is told under "How we use your data": dictation and cloud
    // threads only when used, the model's use always.
    expect(screen.queryByText("Al usarlo")).toBeNull();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Cómo utilizamos tus datos" })); });
    expect(screen.getAllByText("Al usarlo")).toHaveLength(2);
    expect(screen.getByText(/^Hilos en la nube/)).toBeTruthy();
    expect(screen.getByText("Siempre")).toBeTruthy();
  });

  it("saves each switch in the user's own settings", async () => {
    render(<PrivacySection title="Privacidad" />);
    await act(async () => {
      fireEvent.click(toggle("Títulos de los chats"));
      fireEvent.click(toggle("Búsqueda semántica en el servicio de Nyxs"));
      fireEvent.click(toggle("Sugerencias del siguiente mensaje"));
    });
    expect(fake.updates).toEqual([
      [{ privacy: { chatTitles: false } }, "user"],
      [{ privacy: { semanticSearch: true } }, "user"],
      [{ promptSuggestions: false }, "user"],
    ]);
  });

  it("shows what the user chose", async () => {
    fake.user = { privacy: { deviceDetails: false, semanticSearch: true } };
    fake.merged = { promptSuggestions: false };
    render(<PrivacySection title="Privacidad" />);
    expect(toggle("Datos del equipo").getAttribute("aria-checked")).toBe("false");
    expect(toggle("Búsqueda semántica en el servicio de Nyxs").getAttribute("aria-checked")).toBe("true");
    expect(toggle("Sugerencias del siguiente mensaje").getAttribute("aria-checked")).toBe("false");
  });
});

describe("Settings › Privacy › this project's semantic index", () => {
  const p = getTranslations("es-ES").settings.privacyPage;
  const line = (text: string) => text.replace("{name}", "proj");
  const renderLine = async () => {
    fake.user = { privacy: { semanticSearch: true } };
    render(<PrivacySection title="Privacidad" workspace="E:/proj" />);
    await act(async () => {});
  };

  it("doesn't say indexed when the index doesn't exist", async () => {
    fake.consent = "granted";
    await renderLine();
    expect(screen.queryByText(line(p.semanticIndexed))).toBeNull();
    expect(screen.getByText(line(p.semanticNotIndexed))).toBeTruthy();
    const asked: string[] = [];
    const off = onRagIndexRequest((ws) => asked.push(ws));
    fireEvent.click(screen.getByRole("button", { name: p.semanticIndexNow }));
    off();
    expect(asked).toEqual(["E:/proj"]);
    expect(screen.getByRole("button", { name: p.semanticStop })).toBeTruthy();
  });

  it("says indexed once the index is on disk", async () => {
    fake.consent = "granted";
    fake.stats = { exists: true, chunks: 120 };
    await renderLine();
    expect(screen.getByText(line(p.semanticIndexed))).toBeTruthy();
    expect(screen.queryByRole("button", { name: p.semanticIndexNow })).toBeNull();
  });

  it("shows a pass in progress and a failed one, with a way to retry", async () => {
    fake.consent = "granted";
    await renderLine();
    await act(async () => setRagRunStatus("E:/proj", { state: "indexing", done: 64, total: 900 }));
    expect(screen.getByText(`${line(p.semanticIndexing)} 64/900`)).toBeTruthy();
    await act(async () => setRagRunStatus("E:/proj", { state: "failed" }));
    expect(screen.getByText(line(p.semanticFailed))).toBeTruthy();
    expect(screen.getByRole("button", { name: p.semanticRetry })).toBeTruthy();
  });

  it("offers to stop in a project that was never answered for, as it's indexed on its own", async () => {
    fake.stats = { exists: true, chunks: 120 };
    await renderLine();
    expect(screen.getByText(line(p.semanticIndexed))).toBeTruthy();
    expect(screen.getByRole("button", { name: p.semanticStop })).toBeTruthy();
  });

  it("puts back and indexes a project that was left out, without asking", async () => {
    fake.consent = "declined";
    await renderLine();
    expect(screen.queryByRole("button", { name: p.semanticStop })).toBeNull();
    const asked: string[] = [];
    const off = onRagIndexRequest((ws) => asked.push(ws));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: p.semanticIndexNow })); });
    off();
    expect(fake.consent).toBe("granted");
    expect(asked).toEqual(["E:/proj"]);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("indexes the open project once the switch is turned on and saved", async () => {
    render(<PrivacySection title="Privacidad" workspace="E:/proj" />);
    const asked: number[] = [];
    const off = onRagIndexRequest(() => asked.push(fake.updates.length));
    await act(async () => { fireEvent.click(toggle(p.semanticTitle)); });
    off();
    expect(asked).toEqual([1]);
  });
});
