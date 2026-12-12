// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { OpenProjectModal } from "@/components/OpenProjectModal";
import { ProjectOnboardingModal } from "@/components/ProjectOnboardingModal";
import { TrustWorkspaceModal } from "@/components/TrustWorkspaceModal";
import { getTranslations, LANGUAGES, loadAllLanguages, setLanguage } from "@/lib/i18n";
import { CLAUDE_TRUST_GATED_KEYS, PROJECT_TRUST_GATED_KEYS } from "@/lib/settingsRuntime";
import { trustKinds } from "@/lib/trustKinds";

const PATH = "C:\\Proyectos\\tienda-api";
const noop = () => {};
const settle = () => act(async () => {});
const f = (key: string, detail = "x") => ({ key, detail });

beforeAll(async () => {
  await loadAllLanguages();
  await setLanguage("es-ES");
});
afterEach(cleanup);

describe("the questions a project asks when it opens", () => {
  it("are a title, one paragraph and two buttons", async () => {
    const cases = [
      <OpenProjectModal onOpen={noop} onCancel={noop} />,
      <ProjectOnboardingModal name="tienda-api" onCreate={noop} onDismiss={noop} />,
      <TrustWorkspaceModal path={PATH} findings={[f("hooks", "PreToolUse: npm test")]} onTrust={noop} onCancel={noop} />,
      <TrustWorkspaceModal path={PATH} kind="settings" findings={[f("hooks")]} onTrust={noop} onCancel={noop} />,
    ];
    for (const ui of cases) {
      const { container, unmount } = render(ui);
      await settle();
      expect(container.querySelectorAll("h2")).toHaveLength(1);
      expect(container.querySelectorAll("p")).toHaveLength(1);
      expect(container.querySelectorAll("button")).toHaveLength(2);
      expect(container.querySelectorAll("svg, ul")).toHaveLength(0);
      unmount();
    }
  });

  it("name the folder, and what its configuration turns on", async () => {
    render(<TrustWorkspaceModal path={PATH} onTrust={noop} onCancel={noop} />);
    await settle();
    expect(screen.getByText("Nyxs puede leer, escribir o ejecutar archivos en tienda-api. Continúa solo si confías en este espacio de trabajo.")).toBeTruthy();
    cleanup();
    const findings = [f(".mcp.json · mcpServers"), f("hooks"), f("permissions.allow"), f("permissions.allow", "y")];
    render(<TrustWorkspaceModal path={PATH} findings={findings} onTrust={noop} onCancel={noop} />);
    await settle();
    expect(screen.getByText(/También se activará su configuración: permisos, hooks y servidores MCP\.$/)).toBeTruthy();
  });

  it("tell a changed configuration from a new one", async () => {
    render(<TrustWorkspaceModal path={PATH} kind="settings" status="changed" findings={[f("hooks")]} onTrust={noop} onCancel={noop} />);
    await settle();
    expect(screen.getByText("La configuración del proyecto ha cambiado")).toBeTruthy();
    expect(screen.getByText("tienda-api define ahora hooks. Nyxs los ignora hasta que los confirmes de nuevo.")).toBeTruthy();
  });

  it("cancel with the first button, which has the focus, and with Escape", async () => {
    const onCancel = vi.fn();
    const onTrust = vi.fn();
    render(<TrustWorkspaceModal path={PATH} onTrust={onTrust} onCancel={onCancel} />);
    await settle();
    const cancel = screen.getByRole("button", { name: "Cancelar" });
    expect(document.activeElement).toBe(cancel);
    fireEvent.click(cancel);
    fireEvent.keyDown(cancel, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole("button", { name: "Confiar en el espacio de trabajo" }));
    expect(onTrust).toHaveBeenCalledTimes(1);
  });

  it("keep their placeholders in every language", () => {
    for (const { code } of LANGUAGES) {
      const t = getTranslations(code).modals;
      expect(t.trustDesc, code).toContain("{name}");
      for (const text of [t.trustDescConfig, t.trustSettingsDesc, t.trustSettingsChangedDesc]) {
        expect(text, code).toContain("{name}");
        expect(text, code).toContain("{items}");
      }
    }
  });
});

describe("trustKinds", () => {
  it("covers everything that needs trust, with unknown settings as other", () => {
    for (const key of [...PROJECT_TRUST_GATED_KEYS, ...CLAUDE_TRUST_GATED_KEYS]) expect(trustKinds([f(key)]), key).toHaveLength(1);
    expect(trustKinds([f("somethingNew"), f(".claude/settings.json · statusLine")])).toEqual(["commands", "other"]);
    expect(trustKinds([])).toEqual([]);
  });
});
