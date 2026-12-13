import { describe, expect, it } from "vitest";
import { nextRun, parseCron } from "../cron";
import cases from "./fixtures/cron.json";

// The clock reads the same expressions in Rust (src-tauri/src/cron.rs), tested with these cases too.
const at = (text: string) => new Date(text.replace(" ", "T"));

describe("cron", () => {
  it("rejects what isn't an expression", () => {
    for (const text of cases.invalid) expect(parseCron(text), text).toBeNull();
  });

  it("finds the next run as the clock does", () => {
    for (const { cron, from, next } of cases.next) {
      // `from` counts here as already gone.
      const after = new Date(at(from).getTime() - 60_000);
      expect(nextRun(parseCron(cron)!, after), `${cron} from ${from}`).toEqual(at(next));
    }
  });
});
