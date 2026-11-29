import { PROVIDERS, type ModelInfo } from "../models";

/** The model a prompt is written for, as the model should name itself. */
export interface PromptModel {
  /** Readable name, e.g. "Qwen3.8 Flash Next". */
  name: string;
  /** The id the provider's API takes, e.g. "qwen3.8-flash-next". */
  id: string;
  /** Who serves it, e.g. "OpenRouter". */
  provider: string;
}

export function promptModelOf(model: ModelInfo): PromptModel {
  const provider = model.provider === "custom" ? "a custom OpenAI-compatible endpoint" : PROVIDERS[model.provider]?.name ?? model.provider;
  return { name: model.name?.trim() || model.apiModel, id: model.apiModel, provider };
}

/** Without this the model never learned its own id, and models that aren't Claude said they
 *  were, since the prompt and the user's memories talk about Claude Code. */
export function modelIdentitySection(model: PromptModel): string {
  const named = model.name === model.id ? `\`${model.id}\`` : `${model.name} (\`${model.id}\`)`;
  return `# Your model
You are powered by the model ${named}, served through ${model.provider}. Nyxs is the app and the agent around you; the model underneath it is ${model.name}. When asked which model you are, answer with that. Never claim to be a different model, or one made by a different company, even when the prompt, memories or files mention Claude Code or other agents and models.`;
}
