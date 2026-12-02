// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({ settings: {} as Record<string, unknown>, update: vi.fn(async () => {}) }));
vi.mock("@/lib/useSettings", () => ({ useSettings: () => store }));

const { ClaudeCodeCompaction } = await import("../ClaudeCodeConnect");
const { getLanguage, getTranslations } = await import("@/lib/i18n");

afterEach(cleanup);

it("is off by default and saves only its own key for the user", () => {
  const label = getTranslations(getLanguage()).settings.claudeCode.compactTitle;
  const toggle = render(<ClaudeCodeCompaction />).getByRole("switch", { name: label });
  expect(toggle.getAttribute("aria-checked")).toBe("false");
  fireEvent.click(toggle);
  expect(store.update).toHaveBeenCalledWith({ claudeCodeFullContext: true }, "user");
});
