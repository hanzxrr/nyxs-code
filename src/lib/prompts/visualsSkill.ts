import type { SkillDef } from "@/lib/skills";
import { VISUAL_PREVIEW_PROMPT } from "./visualPreview";

/** The guide to the chat's visuals, read on demand by an agent whose system prompt only has
 *  VISUAL_PREVIEW_BRIEF. */
export const VISUALS_SKILL: SkillDef = {
  name: "visuals",
  dir: "",
  source: "builtin",
  description: "The exact JSON of the blocks the chat draws (chart, steps, compare, links, weather, places, itinerary, quiz, recipe, draft, translation), and how to build preview blocks: mockups and explainers.",
  whenToUse: "Before the first chart, steps, compare, links, weather, places, itinerary, quiz, recipe, draft, translation or preview block of a conversation.",
  body: VISUAL_PREVIEW_PROMPT,
};
