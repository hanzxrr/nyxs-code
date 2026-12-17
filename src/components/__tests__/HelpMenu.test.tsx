// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { getTranslations } from "@/lib/i18n";

const opened: string[] = [];
vi.mock("@/lib/openExternal", () => ({ openExternalUrl: (url: string) => opened.push(url) }));

import { AccountMenu } from "../sidebar/AccountMenu";
import { HelpMenu } from "../sidebar/HelpMenu";
import { useHoverSubmenu } from "../sidebar/useHoverSubmenu";

const t = getTranslations("en-US").sidebar;

type Calls = Record<"help" | "shortcuts" | "changelog" | "privacy" | "close", () => void>;

function Harness({ calls }: { calls: Calls }) {
  const submenu = useHoverSubmenu<"help">();
  return (
    <HelpMenu
      language="en-US"
      open={submenu.open === "help"}
      onShow={() => submenu.show("help")}
      onHide={submenu.hide}
      close={() => {
        submenu.close();
        calls.close();
      }}
      onOpenHelp={calls.help}
      onOpenShortcuts={calls.shortcuts}
      onOpenChangelog={calls.changelog}
      onOpenPrivacy={calls.privacy}
    />
  );
}

function setup() {
  const calls = { help: vi.fn(), shortcuts: vi.fn(), changelog: vi.fn(), privacy: vi.fn(), close: vi.fn() };
  render(<Harness calls={calls} />);
  fireEvent.click(screen.getByRole("button", { name: t.help }));
  return calls;
}

describe("the account menu's Help submenu", () => {
  afterEach(() => {
    cleanup();
    opened.length = 0;
  });

  it("lists help, shortcuts and changelog, the site's pages, then privacy and Legal", () => {
    setup();
    const rows = screen.getAllByRole("menuitem").map((r) => r.textContent);
    expect(rows).toEqual([t.getHelp, `${t.linkShortcuts}Ctrl+/`, t.viewChangelog, t.linkDocs, t.linkQuickstart, t.linkBlog, "GitHub", t.privacyChoices, t.legal]);
  });

  it("runs each row's action and closes the account menu", () => {
    const calls = setup();
    fireEvent.click(screen.getByRole("menuitem", { name: /Keyboard shortcuts/ }));
    expect(calls.shortcuts).toHaveBeenCalledTimes(1);
    expect(calls.close).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: t.help }));
    fireEvent.click(screen.getByRole("menuitem", { name: t.privacyChoices }));
    expect(calls.privacy).toHaveBeenCalledTimes(1);
  });

  it("opens the policies from Legal in the browser", () => {
    setup();
    fireEvent.click(screen.getByRole("menuitem", { name: t.legal }));
    fireEvent.click(screen.getByRole("menuitem", { name: t.linkPrivacy }));
    expect(opened).toHaveLength(1);
    expect(opened[0]).toMatch(/privacy/);
  });
});

describe("the account menu's submenus", () => {
  afterEach(cleanup);

  it("keeps only one open: moving from Language to Help closes Language at once", () => {
    render(
      <AccountMenu
        email="me@example.com"
        language="en-US"
        onSelectLanguage={vi.fn()}
        close={vi.fn()}
        onOpenSettings={vi.fn()}
        onOpenChangelog={vi.fn()}
        onSendFeedback={vi.fn()}
        onSignOut={vi.fn()}
      />,
    );
    const language = screen.getByRole("button", { name: t.language });
    fireEvent.mouseEnter(language);
    expect(screen.getByRole("button", { name: "Español (España)" })).toBeTruthy();
    fireEvent.mouseLeave(language);
    fireEvent.mouseEnter(screen.getByRole("button", { name: t.help }));
    expect(screen.queryByRole("button", { name: "Español (España)" })).toBeNull();
    expect(screen.getByRole("menuitem", { name: t.viewChangelog })).toBeTruthy();
  });
});
