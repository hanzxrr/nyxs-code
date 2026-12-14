// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({ settings: {} as Record<string, unknown>, update: vi.fn(async () => {}) }));
vi.mock("@/lib/useSettings", () => ({ useSettings: () => store }));

const { ClaudeCodeCompaction } = await import("../ClaudeCodeConnect");
const { getLanguage, getTranslations } = await import("@/lib/i18n");
const tc = getTranslations(getLanguage()).settings.claudeCode;

afterEach(cleanup);

it("says Claude Code decides until the user picks a size, and saves only that for the user", () => {
  render(<ClaudeCodeCompaction />);
  const button = screen.getByRole("button", { name: tc.compactTitle });
  expect(button.textContent).toBe(tc.compactUnset);
  fireEvent.click(button);
  const options = screen.getAllByRole("menuitemradio");
  expect(options).toHaveLength(5);
  fireEvent.click(options[3]);
  expect(store.update).toHaveBeenCalledWith({ claudeCodeCompactWindow: 400_000 }, "user");
});
