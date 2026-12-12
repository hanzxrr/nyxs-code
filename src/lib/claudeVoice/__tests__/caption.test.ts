import { describe, expect, it } from "vitest";
import { SpokenPace, WordClock, pacedCaption } from "../caption";

describe("WordClock", () => {
  it("holds the words that come ahead of the audio until they sound", () => {
    const clock = new WordClock();
    // All four come at once, as the audio is made.
    clock.add("Soy", 0);
    clock.add("Claude,", 300);
    clock.add("un", 700);
    clock.add("asistente", 900);
    expect(clock.due(1000)).toEqual([]);
    clock.start(1000);
    expect(clock.due(1100)).toEqual([]);
    expect(clock.due(1200)).toEqual(["Soy"]);
    expect(clock.due(1500)).toEqual(["Claude,"]);
    expect(clock.due(2100)).toEqual(["un", "asistente"]);
  });

  it("plays the next piece of audio, whose timings start over, after the one before", () => {
    const clock = new WordClock();
    clock.add("Hola.", 0);
    clock.add("Dime", 0);
    clock.add("algo", 400);
    clock.start(0);
    expect(clock.due(200)).toEqual(["Hola.", "Dime"]);
    expect(clock.due(500)).toEqual([]);
    expect(clock.due(800)).toEqual(["algo"]);
  });

  it("lets out at once a word with no timing, and forgets everything once the voice is quiet", () => {
    const clock = new WordClock();
    clock.add("sí");
    expect(clock.due(0)).toEqual(["sí"]);
    clock.add("luego", 5000);
    clock.reset();
    clock.start(0);
    expect(clock.due(99_999)).toEqual([]);
  });
});

describe("pacedCaption", () => {
  const reply = "¡Ah, qué bien! Pues aquí estoy, y te escucho clarito.";

  it("shows nothing before the voice starts", () => {
    expect(pacedCaption(reply, 0, 1)).toBe("");
  });

  it("lets the words out as the voice says them, faster at a higher speed", () => {
    expect(pacedCaption(reply, 1, 1)).toBe("¡Ah,");
    expect(pacedCaption(reply, 1000, 1)).toBe("¡Ah, qué bien!");
    expect(pacedCaption(reply, 1000, 1.2).split(" ").length).toBeGreaterThan(3);
    expect(pacedCaption(reply, 60_000, 1)).toBe(reply);
  });
});

describe("SpokenPace", () => {
  it("lets a reply's words out only while the voice is heard, and starts over on a new reply", () => {
    const pace = new SpokenPace(1);
    pace.set("Uno dos tres cuatro cinco seis");
    expect(pace.tick(0, false)).toBe("");
    expect(pace.tick(500, false)).toBe("");
    expect(pace.tick(1000, true)).toBe("Uno dos");
    pace.set("Uno dos tres cuatro cinco seis siete");
    expect(pace.tick(1400, true).split(" ").length).toBeGreaterThan(2);
    pace.set("Otra respuesta");
    expect(pace.tick(1400, false)).toBe("");
    expect(pace.all).toBe("Otra respuesta");
  });
});
