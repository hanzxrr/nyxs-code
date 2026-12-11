// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { Sidebar, type ChatSummary } from "@/components/Sidebar";
import { getTranslations } from "@/lib/i18n";

const t = getTranslations("en-US").sidebar;
const noop = () => {};

function renderSidebar(chats: ChatSummary[]) {
  return render(
    <Sidebar
      chats={chats}
      activeChatId={null}
      section="code"
      onSectionChange={noop}
      onNewChat={noop}
      onSelectChat={noop}
      onDeleteChat={noop}
      onRenameChat={noop}
      onOpenSettings={noop}
    />,
  );
}

afterEach(cleanup);

describe("the Recents list's empty state", () => {
  it("shows the line and the pixel drawing while there are no sessions", () => {
    renderSidebar([]);
    const empty = screen.getByTestId("recents-empty");
    expect(empty.textContent).toBe(t.recentsEmpty);
    expect(empty.querySelector("svg path")?.getAttribute("d")).toBeTruthy();
  });

  it("goes away once there is a session", () => {
    renderSidebar([{ id: "c1", title: "Fix the login form" }]);
    expect(screen.queryByTestId("recents-empty")).toBeNull();
    expect(screen.getByText("Fix the login form")).toBeTruthy();
  });
});
