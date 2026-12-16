// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { AnimatePresence, m } from "motion/react";
import { afterEach, describe, expect, it } from "vitest";
import { MotionFeatures } from "../MotionFeatures";

afterEach(cleanup);

function Label({ text }: { text: string }) {
  return (
    <AnimatePresence mode="wait" initial={false}>
      <m.span key={text} data-testid="label" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0 }}>
        {text}
      </m.span>
    </AnimatePresence>
  );
}

describe("MotionFeatures", () => {
  it("loads the engine, so m.* animates to its target", async () => {
    render(
      <MotionFeatures>
        <m.div data-testid="box" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0 }} />
      </MotionFeatures>,
    );
    await waitFor(() => expect(screen.getByTestId("box").style.opacity).toBe("1"));
  });

  it("runs exits: a changed key replaces the old element", async () => {
    const { rerender } = render(
      <MotionFeatures>
        <Label text="Reading" />
      </MotionFeatures>,
    );
    await waitFor(() => expect(screen.getByTestId("label").style.opacity).toBe("1"));
    rerender(
      <MotionFeatures>
        <Label text="Writing" />
      </MotionFeatures>,
    );
    await waitFor(() => expect(screen.getByTestId("label").textContent).toBe("Writing"));
    await waitFor(() => expect(screen.getByTestId("label").style.opacity).toBe("1"));
  });
});
