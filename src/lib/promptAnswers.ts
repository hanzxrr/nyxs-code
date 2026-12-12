import type { AskQuestion } from "@/lib/agentTools";

/** Answers a session's waiting permission request or question from outside its chat (a voice
 *  call answers for the user). usePermissionPrompts fills this in. */
export interface PromptAnswers {
  /** Allows or denies the session's oldest permission request: false when it has none. */
  permission(chatId: string, allow: boolean): boolean;
  /** The session's open question, if it has one. */
  question(chatId: string): AskQuestion[] | null;
  /** Answers the session's open question, one answer per question in order: false when it has none. */
  answer(chatId: string, answers: string[]): boolean;
}

let current: PromptAnswers | null = null;
export const setPromptAnswers = (p: PromptAnswers | null) => {
  current = p;
};
export const promptAnswers = () => current;
