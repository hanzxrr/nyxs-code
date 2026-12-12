import { loadGlobalConfig, type GeneralPreferences } from "@/lib/globalConfig";

/** What each work role tells the agent about how to pitch its answers. */
const ROLE_NOTES: Record<string, string> = {
  engineering: "They work as a software engineer: be technical and precise, skip the basics.",
  design: "They work in design: favour visuals and the result on screen; explain code changes by what they change for the user.",
  product: "They work in product: lead with the outcome and the trade-offs, then the technical detail.",
  research: "They work in research: be rigorous, show your reasoning and say how sure you are.",
  education: "They are learning or teaching: explain the why behind each step and define terms the first time.",
};

/** The longest instructions Settings › Your Nyxs takes: what the field lets in is what the agents get. */
export const MAX_INSTRUCTIONS = 12_000;

/**
 * The "About the user" section of the system prompt, from Settings › General's profile (also
 * filled by the welcome pages): the name to call them, their work and their own instructions.
 * Empty when none is set.
 */
export function userProfilePrompt(general: GeneralPreferences | undefined): string {
  const name = (general?.displayName || general?.fullName || "").trim().slice(0, 60);
  const role = general?.workRole ? ROLE_NOTES[general.workRole] : undefined;
  const instructions = (general?.customInstructions ?? "").trim().slice(0, MAX_INSTRUCTIONS);
  if (!name && !role && !instructions) return "";
  const lines = ["# About the user"];
  if (name) lines.push(`Their name is ${name}. Call them that when you address them, without overdoing it.`);
  if (role) lines.push(role);
  if (instructions) lines.push(`Their own instructions for you, to follow in every answer. Where they ask for another tone, style or length than the rest of this prompt, theirs win:\n${instructions}`);
  return lines.join("\n");
}

/** The section for the profile saved now (the config is cached after its first read). */
export async function currentUserProfilePrompt(): Promise<string> {
  try {
    return userProfilePrompt((await loadGlobalConfig()).general);
  } catch {
    return "";
  }
}
