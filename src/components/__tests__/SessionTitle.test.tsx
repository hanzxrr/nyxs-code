// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SessionTitle } from "@/components/titlebar/SessionTitle";
import { getLanguage, getTranslations } from "@/lib/i18n";

const tm = getTranslations(getLanguage()).sidebarMenu;
afterEach(cleanup);

function setup() {
  const onRenameSession = vi.fn();
  const onForkSession = vi.fn();
  render(
    <SessionTitle
      id="s1"
      title="Server no responde"
      chats={[]}
      sessions={[{ id: "s1", title: "Server no responde", messageCount: 2, workspace: "D:/project" } as never]}
      activeChatId="s1"
      onDeleteChat={vi.fn()}
      onRenameChat={vi.fn()}
      onRenameSession={onRenameSession}
      onForkSession={onForkSession}
    />,
  );
  return { onRenameSession, onForkSession };
}
const openMenu = () => fireEvent.click(screen.getByRole("button", { name: tm.sessionOptions }));
const startRename = () => {
  openMenu();
  fireEvent.click(screen.getByRole("menuitem", { name: tm.rename }));
  return screen.getByRole("textbox", { name: tm.rename }) as HTMLInputElement;
};

describe("the session's name in the title bar", () => {
  it("opens the session's menu, without picking several", () => {
    const { onForkSession } = setup();
    expect(screen.getByText("Server no responde")).toBeTruthy();
    openMenu();
    expect(screen.queryByRole("menuitem", { name: tm.select })).toBeNull();
    fireEvent.click(screen.getByRole("menuitem", { name: tm.fork }));
    expect(onForkSession).toHaveBeenCalledWith("s1");
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("renames in place with Enter", () => {
    const { onRenameSession } = setup();
    const box = startRename();
    expect(box.value).toBe("Server no responde");
    fireEvent.change(box, { target: { value: "Túnel caído" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(onRenameSession).toHaveBeenCalledExactlyOnceWith("s1", "Túnel caído");
  });

  it("renames with a click on the name", () => {
    const { onRenameSession } = setup();
    fireEvent.click(screen.getByText("Server no responde"));
    const box = screen.getByRole("textbox", { name: tm.rename });
    fireEvent.change(box, { target: { value: "Túnel caído" } });
    fireEvent.blur(box);
    expect(onRenameSession).toHaveBeenCalledExactlyOnceWith("s1", "Túnel caído");
  });

  it("keeps the name with Escape", () => {
    const { onRenameSession } = setup();
    const box = startRename();
    fireEvent.change(box, { target: { value: "Otro" } });
    fireEvent.keyDown(box, { key: "Escape" });
    expect(onRenameSession).not.toHaveBeenCalled();
    expect(screen.queryByRole("textbox")).toBeNull();
  });
});
