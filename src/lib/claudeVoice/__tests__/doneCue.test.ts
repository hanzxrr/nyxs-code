import { describe, expect, it, vi } from "vitest";
import { DoneCue } from "../doneCue";

describe("the finished chime in a voice call", () => {
  it("waits until the voice has read the whole reply", () => {
    const cue = new DoneCue();
    const chime = vi.fn();
    cue.hold(chime);
    // The turn ended while Claude's voice was still reading it.
    cue.tick({ speaking: true, awaiting: false });
    cue.tick({ speaking: true, awaiting: false });
    expect(chime).not.toHaveBeenCalled();
    cue.tick({ speaking: false, awaiting: false });
    cue.tick({ speaking: false, awaiting: false });
    expect(chime).toHaveBeenCalledTimes(1);
  });

  it("waits for the reply a newer question is waiting for", () => {
    const cue = new DoneCue();
    const chime = vi.fn();
    cue.hold(chime);
    cue.tick({ speaking: false, awaiting: true });
    expect(chime).not.toHaveBeenCalled();
    cue.tick({ speaking: false, awaiting: false });
    expect(chime).toHaveBeenCalledOnce();
  });

  it("is dropped when the user speaks again, and given when the call ends", () => {
    const cue = new DoneCue();
    const first = vi.fn();
    cue.hold(first);
    cue.drop();
    cue.tick({ speaking: false, awaiting: false });
    expect(first).not.toHaveBeenCalled();
    const second = vi.fn();
    cue.hold(second);
    cue.flush();
    cue.flush();
    expect(second).toHaveBeenCalledOnce();
  });
});
