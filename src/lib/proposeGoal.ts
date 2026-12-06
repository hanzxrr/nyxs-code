import { sessionBridge } from "@/lib/sessionBridge";
import type { SessionToolDef } from "@/lib/sessionTools";

// The agent proposes a goal for its own session (Claude Code's ProposeGoal): a condition the work
// must meet, checked after each of its turns until it is (the goal mode of `/goal`, goalMode.ts).
// With ask_user the user approves it first in the chat; without, it's set at once.

const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));

/** Longest condition, as `/goal` takes it. */
const MAX_CONDITION = 1000;

export const PROPOSE_GOAL_TOOL: SessionToolDef = {
  name: "ProposeGoal",
  mcpName: "propose_goal",
  description:
    "Propose a goal for this session: a condition the work must meet that can be checked from what you show (the tests pass, the build succeeds, the page shows the change). " +
    "Once set, Nyxs checks after each of your turns whether it's met and gives you another turn until it is, as the user's /goal does. " +
    "Use it when the task takes many turns and has a clear end the user would want you to keep going to. " +
    "Set ask_user to true to let the user approve it first, which is the right choice unless they already asked you to keep going until it's done. Only one goal at a time.",
  inputSchema: {
    type: "object",
    properties: {
      condition: { type: "string", description: "The goal, as one checkable condition in the user's language (at most 1000 characters)." },
      ask_user: { type: "boolean", description: "Ask the user to approve the goal before it's set." },
    },
    required: ["condition", "ask_user"],
    additionalProperties: false,
  },
  readOnly: true,
  run: async (input, ctx) => {
    const condition = str(input.condition).replace(/\s+/g, " ").trim();
    if (!condition) throw new Error("Pass the goal's condition.");
    if (condition.length > MAX_CONDITION) throw new Error(`The condition is limited to ${MAX_CONDITION} characters.`);
    const propose = ctx.chat ? sessionBridge()?.proposeGoal : undefined;
    if (!ctx.chat || !propose) throw new Error("Goals can't be set here.");
    const outcome = await propose(ctx.chat, condition, input.ask_user !== false);
    if (outcome === "busy") throw new Error("This session already has a goal. Work toward it, or ask the user to clear it with /goal clear.");
    if (outcome === "declined") return "The user didn't set this goal. Carry on as before, without it.";
    return `Goal set: ${condition}. After each of your turns a check reads whether it's met; keep going step by step and verify it.`;
  },
};
