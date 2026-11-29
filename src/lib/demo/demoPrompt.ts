import type { Demo, DemoFrame } from "./demoApi";

/** The most frames sent to the agent: each is an image it reads, which costs context. */
export const MAX_ATTACHED_FRAMES = 12;

/** "mm:ss" (or "h:mm:ss") for a time in the recording. */
export function clock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

/** The frames to send, in order: every window coming to the front first (each step of the task
 *  usually starts there), then changes in the same window spread over the recording. */
export function pickFrames(frames: DemoFrame[], max = MAX_ATTACHED_FRAMES): number[] {
  const steps = frames.filter((f) => f.reason !== "change");
  const changes = frames.filter((f) => f.reason === "change");
  const picked = steps.slice(0, max);
  const room = max - picked.length;
  if (room > 0 && changes.length) {
    const every = changes.length / room;
    for (let i = 0; i < Math.min(room, changes.length); i++) picked.push(changes[Math.floor(i * every)]);
  }
  return picked.sort((a, b) => a.atMs - b.atMs).map((f) => f.index);
}

const windowLine = (title: string, process: string) => (title ? `${process} — "${title}"` : process);

/** What the agent gets with the frames (attached as images, in the order listed): write a draft
 *  skill from the demonstration and show it before saving anything. */
export function demoSkillPrompt(demo: Demo, frames: number[], narration: string): string {
  const byIndex = new Map(demo.frames.map((f) => [f.index, f]));
  const windows = demo.windows.map((w) => `- ${clock(w.atMs)} ${windowLine(w.title, w.process)}`);
  const shots = frames
    .map((i) => byIndex.get(i))
    .filter((f): f is DemoFrame => !!f)
    .map((f, n) => `${n + 1}. ${clock(f.atMs)} — ${windowLine(f.title, f.process)}`);
  const said = narration.trim();
  return `I recorded a demonstration of a task on my screen so you can turn it into a reusable skill. Below: how long it took, the windows I brought to the front in order, the keyframes attached to this message (in the order listed) and what I said while doing it.

<demonstration>
Length: ${clock(demo.durationMs)}
Windows, in order:
${windows.join("\n") || "- (none recorded)"}
Keyframes attached, in order:
${shots.join("\n") || "- (none)"}
Narration:
${said || "(none: work the steps out from the keyframes and the windows)"}
</demonstration>

Propose a draft skill for .nyxs/skills/<name>/SKILL.md in this project, <name> in kebab-case:
- Front matter with \`name\` and \`description\`. The description says when to use the skill, so it's picked for the right requests.
- The body: the goal, then the steps in order as I did them (which app or window, what to click, type or check), and how to tell it's done.
- Keep it general: leave out one-off values, names and anything private seen on screen; say what to ask the user for instead.
- If this task is better run on a schedule, say so and suggest a routine as well.
- Where the keyframes and the narration don't show why a step is done or where a value comes from, list your questions after the draft.

Show me the draft in your reply and don't write the file yet: write it only once I confirm it (with my corrections). If a skill for this already exists in .nyxs/skills, propose changes to that one instead.`;
}
