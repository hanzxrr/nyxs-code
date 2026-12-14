import { isObj, num, readObject, text } from "./json";

export interface QuizQuestion {
  question: string;
  /** Code the question is about, on its own lines. */
  code?: string;
  lang: string;
  /** Empty for a card that is only turned over. */
  options: string[];
  /** The place of the right option. */
  correct: number;
  answer: string;
  why?: string;
  hint?: string;
}

export interface Quiz {
  title?: string;
  mode: "quiz" | "cards";
  /** Every question has options, so it can be taken as a quiz too. */
  both: boolean;
  questions: QuizQuestion[];
}

const FENCE = /```(\w*)\n([\s\S]*?)```/;

/** A question apart from the code written with it, fenced or on the lines after the first. */
function withCode(asked: string): { question: string; code?: string; lang?: string } {
  const fenced = FENCE.exec(asked);
  if (fenced) return { question: asked.replace(FENCE, "").trim() || fenced[2].trim(), code: fenced[2].trimEnd(), lang: fenced[1] };
  const end = asked.indexOf("\n");
  const rest = end < 0 ? "" : asked.slice(end).replace(/^\n+/, "");
  return /[{}();=<>]/.test(rest) ? { question: asked.slice(0, end), code: rest } : { question: asked };
}

function question(q: unknown): QuizQuestion[] {
  if (!isObj(q)) return [];
  const asked = text(q.question) ?? text(q.q);
  if (!asked) return [];
  const options = Array.isArray(q.options) ? q.options.flatMap((o) => text(o) ?? []) : [];
  const given = q.answer ?? q.a;
  // The right one comes as its place or as its own text.
  const place = typeof given === "number" ? given : options.findIndex((o) => o.toLowerCase() === text(given)?.toLowerCase());
  const split = withCode(asked);
  const base = { ...split, code: text(q.code) ?? split.code, lang: text(q.lang) || split.lang || "js", why: text(q.why) ?? text(q.explanation), hint: text(q.hint) };
  if (options.length >= 2 && options[place] !== undefined) return [{ ...base, options, correct: place, answer: options[place] }];
  const answer = num(given) === null || !options.length ? text(given) : undefined;
  return answer ? [{ ...base, options: [], correct: -1, answer }] : [];
}

/** A ```quiz block: questions to answer, or cards to study. */
export function parseQuiz(source: string): Quiz | null {
  const raw = readObject(source);
  if (!raw || !Array.isArray(raw.questions)) return null;
  const questions = raw.questions.flatMap(question);
  if (!questions.length) return null;
  const both = questions.every((q) => q.options.length > 0);
  return { title: text(raw.title), mode: both && raw.mode !== "cards" ? "quiz" : "cards", both, questions };
}
