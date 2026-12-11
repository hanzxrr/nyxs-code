// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const { AvatarPicker } = await import("../AvatarPicker");
const { getTranslations } = await import("@/lib/i18n");
const { PIXEL_AVATARS } = await import("@/lib/pixelAvatars");

afterEach(cleanup);

const t = getTranslations("en-US").settings.avatarPicker;
const save = () => screen.getByRole<HTMLButtonElement>("button", { name: t.save });

describe("the avatar picker", () => {
  it("keeps Save off until an avatar is picked, then saves that one", async () => {
    const onSave = vi.fn();
    render(<AvatarPicker open onClose={() => {}} onSave={onSave} />);
    await act(async () => {});
    expect(screen.getAllByRole("radio")).toHaveLength(PIXEL_AVATARS.length);
    expect(save().disabled).toBe(true);
    fireEvent.click(screen.getAllByRole("radio")[13]);
    expect(screen.getAllByRole("radio")[13].getAttribute("aria-checked")).toBe("true");
    expect(save().disabled).toBe(false);
    fireEvent.click(save());
    expect(onSave).toHaveBeenCalledWith(PIXEL_AVATARS[13].id);
  });

  it("opens on the current avatar, with Save off until the choice changes", async () => {
    render(<AvatarPicker open current={PIXEL_AVATARS[5].id} onClose={() => {}} onSave={() => {}} />);
    await act(async () => {});
    const radios = screen.getAllByRole("radio");
    expect(radios[5].getAttribute("aria-checked")).toBe("true");
    expect(save().disabled).toBe(true);
    fireEvent.keyDown(radios[5], { key: "ArrowRight" });
    expect(radios[6].getAttribute("aria-checked")).toBe("true");
    expect(save().disabled).toBe(false);
  });

  it("names each avatar by creature and colour, and shuffles to another one", async () => {
    render(<AvatarPicker open current={PIXEL_AVATARS[0].id} onClose={() => {}} onSave={() => {}} />);
    await act(async () => {});
    const a = PIXEL_AVATARS[0];
    expect(screen.getByRole("radio", { name: `${t.creatures[a.creature]}, ${t.hues[a.hue]}` })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: t.shuffle }));
    expect(screen.getAllByRole("radio")[0].getAttribute("aria-checked")).toBe("false");
    expect(screen.getAllByRole("radio").filter((r) => r.getAttribute("aria-checked") === "true")).toHaveLength(1);
  });
});
