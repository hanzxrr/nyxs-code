// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DeletedNotices } from "@/components/DeletedNotices";
import { DELETED_NOTICE_MS, deletedNotices, dismissDeletedNotice, showDeletedNotice } from "@/lib/deletedNotices";
import { getLanguage, getTranslations } from "@/lib/i18n";

const t = getTranslations(getLanguage()).sidebar;

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  for (const n of deletedNotices()) dismissDeletedNotice(n.id);
  vi.useRealTimers();
});

it("says what was deleted and undoes it once", async () => {
  const undo = vi.fn(async () => true);
  render(<DeletedNotices />);
  act(() => showDeletedNotice({ title: "Fix the login", count: 1, undo }));
  expect(screen.getByRole("status").textContent).toContain(t.deletedNotice.replace("{title}", "Fix the login"));
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: t.undoDelete })));
  expect(undo).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("status")).toBeNull();
});

it("leaves by itself, but not while the pointer is on it", () => {
  render(<DeletedNotices />);
  act(() => showDeletedNotice({ title: "", count: 3, undo: async () => true }));
  const card = screen.getByRole("status");
  expect(card.textContent).toContain(t.deletedNoticeMany.replace("{count}", "3"));
  fireEvent.pointerEnter(card);
  act(() => void vi.advanceTimersByTime(DELETED_NOTICE_MS * 2));
  expect(screen.queryByRole("status")).not.toBeNull();
  fireEvent.pointerLeave(card);
  act(() => void vi.advanceTimersByTime(DELETED_NOTICE_MS));
  expect(screen.queryByRole("status")).toBeNull();
});
