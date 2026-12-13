import { describe, expect, it } from "vitest";
import { analyzeCommand, classifyCommand, isAutoApprovableReadOnly } from "@/lib/bashSafety";
import { checkPermission, parseRuleString } from "@/lib/permissions";
import cases from "./fixtures/commandSafety.json";

// Commands are judged twice: here, to know whether to ask, and in Rust, right before they run
// (command_safety.rs and command_gate.rs, whose tests read the same file). A case that changes must
// change in both.
describe("commands are judged as Rust judges them", () => {
  it.each(cases.commands)("$command", ({ command, risk, reason, runsCode, onlyReads }) => {
    const judged = analyzeCommand(command);
    expect({
      risk: judged.risk,
      reason: judged.reason ?? null,
      runsCode: classifyCommand(command).risk !== "safe",
      onlyReads: isAutoApprovableReadOnly(command),
    }).toEqual({ risk, reason, runsCode, onlyReads });
  });

  it.each(cases.rules)("$deny on $command", ({ deny, command, denied }) => {
    const rules = deny.map((r) => parseRuleString(r, "deny"));
    expect(checkPermission("Bash", { command }, "skip", rules) === "deny").toBe(denied);
  });
});
