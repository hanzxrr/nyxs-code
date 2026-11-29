export function getSkillDescription(): string {
  return `Loads a skill's instructions into the conversation. The skills are listed in the system prompt ("Available skills").

- Call it with the skill name and optional arguments, e.g. { skill: "commit" } or { skill: "review-pr", args: "123" }.
- "/<name>" in the user's message (a "slash command") means the skill with that name: invoke it.
- Don't say you're using a skill without calling this tool, and don't invoke a skill that is already loaded in this turn.`;
}
