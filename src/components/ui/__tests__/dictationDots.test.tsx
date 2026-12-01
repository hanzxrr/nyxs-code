// @vitest-environment jsdom
import { act, render, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DictationWords } from "../chat-input/DictationWords";
import { useDictationDots } from "../chat-input/useDictationDots";

afterEach(() => {
    vi.useRealTimers();
});

describe("the dictated words over the composer", () => {
    it("has one span per word and keeps the text's own spacing, as the textarea lays it out", () => {
        const { container } = render(<DictationWords text={"Hola  mundo\nde nuevo"} overlayRef={null} />);
        const spans = [...container.querySelectorAll("[data-w]")];
        expect(spans.map((s) => s.textContent)).toEqual(["Hola", "mundo", "de", "nuevo"]);
        expect(spans.map((s) => s.getAttribute("data-w"))).toEqual(["0", "1", "2", "3"]);
        expect(container.textContent).toBe("Hola  mundo\nde nuevo​");
    });
});

describe("useDictationDots", () => {
    it("shows the words while dictating and a moment after, until the last ones land", () => {
        vi.useFakeTimers();
        const { result, rerender } = renderHook(({ state }) => useDictationDots(state, () => 0, "hola"), {
            initialProps: { state: "idle" as "idle" | "recording" | "transcribing" },
        });
        expect(result.current.showWords).toBe(false);
        rerender({ state: "recording" });
        expect(result.current.showWords).toBe(true);
        rerender({ state: "transcribing" });
        expect(result.current.showWords).toBe(true);
        rerender({ state: "idle" });
        expect(result.current.showWords).toBe(true);
        act(() => { vi.advanceTimersByTime(1400); });
        expect(result.current.showWords).toBe(false);
    });
});
