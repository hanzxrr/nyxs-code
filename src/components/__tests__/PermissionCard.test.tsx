// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { PermissionCard } from "../PermissionCard";
import { getTranslations } from "@/lib/i18n";
import { rememberMcpAnnotations } from "@/lib/mcpAnnotations";

const t = getTranslations("en-US").app;
const consent = getTranslations("en-US").consent;

function card(command: string) {
  return <PermissionCard toolName="Bash" input={{ command }} label="Run a command" queued={0} onRespond={vi.fn()} />;
}

/** The composer, with the caret in it, as when the user is typing the next message. */
function composer() {
  const box = document.createElement("textarea");
  document.body.appendChild(box);
  box.focus();
  return box;
}

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("PermissionCard focus", () => {
  it("leaves the caret in the composer, so the next key can't approve", () => {
    const box = composer();
    const { rerender } = render(card("npm test"));
    expect(document.activeElement).toBe(box);
    // The next request mounts a new card (a new key in TurnPrompts).
    rerender(<div key="2">{card("npm run build")}</div>);
    expect(document.activeElement).toBe(box);
  });

  it("leaves it there for a destructive command too", () => {
    const box = composer();
    render(card("rm -rf /"));
    expect(document.activeElement).toBe(box);
  });

  it("focuses Allow once when the user isn't typing", () => {
    render(card("npm test"));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: t.allowOnce }));
  });

  it("focuses Reject for a destructive command", () => {
    render(card("rm -rf /"));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: t.reject }));
  });
});

describe("PermissionCard for a connector's tool", () => {
  const mcpCard = (tool: string) => <PermissionCard toolName={tool} input={{ to: "a@b.c" }} label="Send an email" queued={0} onRespond={vi.fn()} />;
  const buttons = () => screen.getAllByRole("button").map((b) => b.textContent);

  it("offers no Always allow for a tool that sends something, which asks every time", () => {
    rememberMcpAnnotations("mcp__Mail__send_email", { readOnlyHint: false, destructiveHint: true });
    render(mcpCard("mcp__Mail__send_email"));
    expect(buttons()).toEqual([t.reject, t.allowOnce]);
    expect(screen.getByText(consent.riskDestructive)).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: t.reject }));
  });

  it("still offers it for a tool that only changes something", () => {
    rememberMcpAnnotations("mcp__Mail__create_draft", { readOnlyHint: false, destructiveHint: false });
    render(mcpCard("mcp__Mail__create_draft"));
    expect(buttons()).toEqual([t.reject, consent.allowTool.replace("{tool}", "mcp__Mail__create_draft"), t.allowOnce]);
  });
});
