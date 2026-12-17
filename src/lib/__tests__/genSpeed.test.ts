import { describe, expect, it } from "vitest";
import { averageGenSpeed, createCallTimer, createGenClock, endLiveGenClock, liveGenSpeed, speedLabel, startLiveGenClock, type ModelCall } from "@/lib/genSpeed";

describe("a model call's timer", () => {
  it("times a call from its first piece to its last, with the tokens it reports", () => {
    let t = 0;
    const calls: ModelCall[] = [];
    const timer = createCallTimer((c) => calls.push(c), () => t);
    t = 500;
    timer.generated();
    t = 2500;
    timer.generated();
    // The call ends later (a tool's result closes its step): its end doesn't count.
    t = 9000;
    timer.ended(480);
    expect(calls).toEqual([{ tokens: 480, ms: 2000 }]);
  });

  it("leaves out a call with no tokens reported, or a single piece", () => {
    let t = 0;
    const calls: ModelCall[] = [];
    const timer = createCallTimer((c) => calls.push(c), () => t);
    timer.generated();
    t = 1000;
    timer.generated();
    timer.ended(0);
    timer.generated();
    timer.ended(30);
    expect(calls).toEqual([]);
  });
});

describe("the turn's clock", () => {
  it("adds up its calls for the average", () => {
    const clock = createGenClock();
    clock.call({ tokens: 480, ms: 2000 });
    clock.call({ tokens: 240, ms: 1000 });
    expect(clock.writing()).toEqual({ tokens: 720, ms: 3000 });
    expect(clock.current(99_000)).toBe(240);
  });

  it("counts the live speed from characters, at four per token until a call says otherwise", () => {
    const clock = createGenClock();
    clock.note(400, 0);
    // Under a second of writing says little yet.
    expect(clock.current(500)).toBeNull();
    clock.note(400, 1000);
    clock.note(400, 2000);
    // 1200 characters over 2 s, about 150 tokens a second.
    expect(clock.current(2000)).toBeCloseTo(150);
    // The call ends: 1200 characters were 240 tokens, five characters each.
    clock.call({ tokens: 240, ms: 2000 }, 2000);
    clock.note(500, 10_000);
    clock.note(500, 11_000);
    expect(clock.current(11_000)).toBeCloseTo(1000 / 5 / 1);
  });

  it("shows the turn's average while nothing is being written", () => {
    const clock = createGenClock();
    clock.note(800, 0);
    clock.note(800, 1500);
    clock.call({ tokens: 400, ms: 1500 }, 1500);
    // A tool runs: the last call's characters are no longer arriving.
    expect(clock.current(6000)).toBeCloseTo(400 / 1.5);
  });

  it("is read live by the chat whose turn started it, until that turn ends", () => {
    const first = createGenClock();
    startLiveGenClock("chat-a", first);
    first.note(200, 0);
    first.note(200, 1000);
    first.note(200, 2000);
    expect(liveGenSpeed("chat-a", 2000)).toBeCloseTo(75);
    expect(liveGenSpeed("chat-b", 2000)).toBeNull();
    const second = createGenClock();
    startLiveGenClock("chat-a", second);
    endLiveGenClock("chat-a", first);
    expect(liveGenSpeed("chat-a", 2000)).toBeNull();
    second.call({ tokens: 100, ms: 1000 });
    expect(liveGenSpeed("chat-a", 2000)).toBe(100);
    endLiveGenClock("chat-a", second);
    expect(liveGenSpeed("chat-a", 2000)).toBeNull();
  });
});

describe("a finished reply's speed", () => {
  it("is its timed tokens over their time, once there is enough of it", () => {
    expect(averageGenSpeed({ tokens: 520, ms: 10_000 })).toBe(52);
    expect(averageGenSpeed({ tokens: 520, ms: 500 })).toBeNull();
    expect(averageGenSpeed(undefined)).toBeNull();
  });

  it("reads as whole numbers from 10 tok/s and with a decimal below", () => {
    expect(speedLabel(54.4)).toBe("54 tok/s");
    expect(speedLabel(5.24)).toBe("5.2 tok/s");
  });
});
