// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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
  const buttons = () => screen.getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.firstChild?.textContent);

  it("offers no Always allow for a tool that sends something, which asks every time", () => {
    rememberMcpAnnotations("mcp__Mail__send_email", { readOnlyHint: false, destructiveHint: true });
    render(mcpCard("mcp__Mail__send_email"));
    expect(buttons()).toEqual([t.reject, t.allowOnce]);
    expect(screen.getByText(consent.warnConnector)).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: t.reject }));
  });

  it("still offers it for a tool that only changes something", () => {
    rememberMcpAnnotations("mcp__Mail__create_draft", { readOnlyHint: false, destructiveHint: false });
    render(mcpCard("mcp__Mail__create_draft"));
    expect(buttons()).toEqual([t.reject, t.allowOnce, consent.moreOptions]);
  });
});

describe("PermissionCard content", () => {
  it("asks about the command, says what it's for and warns in the app's words", () => {
    render(<PermissionCard toolName="Bash" input={{ command: "rm -rf dist", description: "Clean the last build" }} label="" queued={0} onRespond={vi.fn()} />);
    expect(screen.getByText(consent.titleCommand)).toBeTruthy();
    expect(screen.getByText("Clean the last build")).toBeTruthy();
    expect(screen.getByText(consent.warnDeletesFolders)).toBeTruthy();
    expect(screen.queryByRole("button", { name: consent.moreOptions })).toBeNull();
  });

  it("says nothing extra for a routine git command", () => {
    const { container } = render(card("git push origin main"));
    expect(container.textContent).not.toContain("runs git");
  });

  it("keeps the always choices in the menu, the narrowest first", () => {
    const onRespond = vi.fn();
    render(<PermissionCard toolName="Bash" input={{ command: "git push origin main" }} label="" queued={0} onRespond={onRespond} />);
    fireEvent.click(screen.getByRole("button", { name: consent.moreOptions }));
    const items = screen.getAllByRole("menuitem");
    expect(items.map((i) => i.textContent)).toEqual([consent.allowRule.replace("{rule}", "git push"), consent.allowTool.replace("{tool}", "Bash")]);
    fireEvent.click(items[0]);
    expect(onRespond).toHaveBeenCalledWith({ allow: true, rule: { toolName: "Bash", ruleContent: "git push:*", behavior: "allow" } });
  });
});

describe("PermissionCard keys", () => {
  const show = () => {
    const onRespond = vi.fn();
    render(<PermissionCard toolName="Bash" input={{ command: "npm test" }} label="" queued={0} onRespond={onRespond} />);
    return onRespond;
  };
  /** The chat box, with a message written or empty. */
  const chatBox = (draft: boolean) => {
    const box = document.createElement("div");
    box.setAttribute("data-composer", "");
    if (draft) box.setAttribute("data-composer-draft", "true");
    document.body.appendChild(box);
    return box.appendChild(document.createElement("textarea"));
  };

  it("rejects with Escape and allows once with Ctrl+Enter", () => {
    const onRespond = show();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onRespond).toHaveBeenLastCalledWith({ allow: false, rule: null });
    fireEvent.keyDown(document.body, { key: "Enter", ctrlKey: true });
    expect(onRespond).toHaveBeenLastCalledWith({ allow: true, rule: null });
  });

  it("works from an empty chat box, but leaves a written message its Ctrl+Enter", () => {
    const onRespond = show();
    fireEvent.keyDown(chatBox(true), { key: "Enter", ctrlKey: true });
    expect(onRespond).not.toHaveBeenCalled();
    fireEvent.keyDown(chatBox(false), { key: "Enter", ctrlKey: true });
    expect(onRespond).toHaveBeenCalledTimes(1);
  });

  it("ignores a held key, another field and an open dialog or menu", () => {
    const onRespond = show();
    fireEvent.keyDown(document.body, { key: "Enter", ctrlKey: true, repeat: true });
    fireEvent.keyDown(composer(), { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: consent.moreOptions }));
    fireEvent.keyDown(screen.getByRole("button", { name: consent.moreOptions }), { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    const dialog = document.body.appendChild(document.createElement("div"));
    dialog.setAttribute("role", "dialog");
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onRespond).not.toHaveBeenCalled();
  });
});
