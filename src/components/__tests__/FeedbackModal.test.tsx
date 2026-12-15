// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FeedbackModal } from "@/components/FeedbackModal";
import { getTranslations } from "@/lib/i18n";

const sent = vi.hoisted(() => ({ calls: [] as unknown[][] }));
vi.mock("@/lib/telemetry", () => ({
  FEEDBACK_MAX_SCREENSHOTS: 5,
  sendFeedback: async (...args: unknown[]) => void sent.calls.push(args),
}));
const FEEDBACK_MAX_SCREENSHOTS = 5;
vi.mock("@/lib/auth", () => ({ getSession: async () => ({ email: "dev@example.com" }) }));

const fb = getTranslations("en-US").feedback;

afterEach(() => {
  cleanup();
  sent.calls = [];
});

async function openForm() {
  render(<FeedbackModal open onClose={() => {}} />);
  await act(async () => {});
  return screen.getByRole("dialog");
}

const filesDrag = (files: File[]) => ({ dataTransfer: { types: ["Files"], files, dropEffect: "none" } });

describe("FeedbackModal", () => {
  it("asks for no steps to reproduce: a short description is enough to send", async () => {
    await openForm();
    expect(screen.getAllByRole("textbox")).toHaveLength(1);
    const send = screen.getByRole("button", { name: fb.send });
    expect(send).toHaveProperty("disabled", true);

    fireEvent.change(screen.getByLabelText(fb.description), { target: { value: "The app froze" } });
    expect(send).toHaveProperty("disabled", false);
    await act(async () => fireEvent.click(send));

    expect(sent.calls).toHaveLength(1);
    expect(String(sent.calls[0][0])).toContain("The app froze");
  });

  it("shows each type's own hint", async () => {
    await openForm();
    expect(screen.getByText(fb.bugHint)).toBeTruthy();
    fireEvent.click(screen.getByLabelText(fb.typeFeature));
    expect(screen.getByText(fb.featureHint)).toBeTruthy();
    fireEvent.click(screen.getByLabelText(fb.typePerformance));
    expect(screen.getByText(fb.performanceHint)).toBeTruthy();
  });

  it("attaches several screenshots dropped at once, up to the limit, and sends them all", async () => {
    // jsdom loads no images and draws nothing: the compression gets a picture and a canvas that answer.
    vi.stubGlobal(
      "Image",
      class {
        width = 800;
        height = 600;
        onload: (() => void) | null = null;
        set src(_: string) {
          queueMicrotask(() => this.onload?.());
        }
      },
    );
    const canvas = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage() {} } as never);
    const toUrl = vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/jpeg;base64,AAAA");
    try {
      const dialog = await openForm();
      const form = dialog.querySelector("[tabindex='-1']")!;
      const shots = Array.from({ length: FEEDBACK_MAX_SCREENSHOTS + 1 }, (_, i) => new File(["x"], `s${i}.png`, { type: "image/png" }));

      await act(async () => {
        fireEvent.drop(form, filesDrag(shots));
        await new Promise((r) => setTimeout(r, 20));
      });

      expect(screen.getAllByRole("img")).toHaveLength(FEEDBACK_MAX_SCREENSHOTS);
      expect(screen.getByText(fb.errTooManyScreenshots.replace("{max}", String(FEEDBACK_MAX_SCREENSHOTS)))).toBeTruthy();
      expect(screen.queryByRole("button", { name: fb.addScreenshot })).toBeNull();

      fireEvent.click(screen.getByRole("button", { name: `${fb.removeScreenshot} 1` }));
      expect(screen.getAllByRole("img")).toHaveLength(FEEDBACK_MAX_SCREENSHOTS - 1);
      expect(screen.getByRole("button", { name: fb.addScreenshot })).toBeTruthy();

      fireEvent.change(screen.getByLabelText(fb.description), { target: { value: "Two windows overlap" } });
      await act(async () => fireEvent.click(screen.getByRole("button", { name: fb.send })));
      expect(sent.calls[0][2]).toHaveLength(FEEDBACK_MAX_SCREENSHOTS - 1);
    } finally {
      vi.unstubAllGlobals();
      canvas.mockRestore();
      toUrl.mockRestore();
    }
  });

  it("takes a file dragged anywhere over the form, and refuses one that isn't an image", async () => {
    const dialog = await openForm();
    const form = dialog.querySelector("[tabindex='-1']")!;
    const text = new File(["hi"], "notes.txt", { type: "text/plain" });

    fireEvent.dragEnter(form, filesDrag([text]));
    expect(screen.getByText(fb.dropActive)).toBeTruthy();

    fireEvent.drop(form, filesDrag([text]));
    expect(screen.queryByText(fb.dropActive)).toBeNull();
    expect(screen.getByText(fb.errImageType)).toBeTruthy();
  });
});
