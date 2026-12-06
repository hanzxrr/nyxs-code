// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { CreationCard, FollowNyxs } from "@/components/artifacts/design/NyxsWork";
import { getTranslations } from "@/lib/i18n";

const t = getTranslations("en-US").design as unknown as Record<string, string>;

describe("Nyxs at work on the canvas", () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("says Nyxs is working, then a new tip after 3 s and every 5 s", () => {
    vi.useFakeTimers();
    const since = Date.now();
    render(<CreationCard since={since} t={t} />);
    const card = screen.getByTestId("creation-card");
    expect(card.textContent).toContain(t.nyxsWorkingDots);
    act(() => void vi.advanceTimersByTime(3100));
    expect(card.textContent).toContain(t.tipDoubleClickText);
    act(() => void vi.advanceTimersByTime(5000));
    expect(card.textContent).toContain(t.tipCommentRevise);
  });

  it("points at the artboards made out of view, goes there or hides", () => {
    const onShow = vi.fn();
    const onHide = vi.fn();
    render(<FollowNyxs following={false} unseen={2} heading="e" onStop={() => {}} onShow={onShow} onHide={onHide} t={t} />);
    const go = screen.getByRole("button", { name: t.goToNew.replace("{count}", "2").replace("{where}", t.whereRight) });
    expect(go.textContent).toBe(t.nNew.replace("{count}", "2"));
    expect(screen.getByRole("group", { name: t.newWhileNyxsWorks }).className).toContain("right-4");
    go.click();
    screen.getByRole("button", { name: t.hideNotice }).click();
    expect(onShow).toHaveBeenCalled();
    expect(onHide).toHaveBeenCalled();
    expect(screen.queryByText(t.followingNyxs)).toBeNull();
  });

  it("frames the view while following, with a Stop button", () => {
    const onStop = vi.fn();
    render(<FollowNyxs following unseen={0} heading="n" onStop={onStop} onShow={() => {}} onHide={() => {}} t={t} />);
    expect(screen.getByTestId("follow-nyxs").className).toContain("inset_0_0_0_3px");
    screen.getByRole("button", { name: t.stopFollowing }).click();
    expect(onStop).toHaveBeenCalled();
  });

  it("draws nothing when Nyxs isn't followed and made nothing out of view", () => {
    render(<FollowNyxs following={false} unseen={0} heading="e" onStop={() => {}} onShow={() => {}} onHide={() => {}} t={t} />);
    expect(screen.queryByTestId("follow-nyxs")).toBeNull();
  });
});
