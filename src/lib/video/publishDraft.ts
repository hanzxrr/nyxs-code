import { emptyPackage, listPackages, type PublishIssue, type PublishPackage, type PublishSlot, type PublishSource } from "./publishApi";
import { addDays, slotTakenBy, todayIn } from "./publishPlan";
import type { PublishReview } from "./publishReview";

// What the publish dialog edits: finding or starting a video's package, its sources as text, and
// which check each problem belongs to.

const TITLE_MAX = 100;

/** Paths of one file written two ways. */
const samePath = (a: string, b: string) => a.replace(/\\/g, "/").toLowerCase() === b.replace(/\\/g, "/").toLowerCase();

const projectTitle = (name: string) => name.trim().slice(0, TITLE_MAX);

export function newPackage(review: PublishReview, language: string, sourcesLabel: string): PublishPackage {
  return {
    ...emptyPackage(),
    videoPath: review.videoPath ?? "",
    project: review.project ?? null,
    title: projectTitle(review.projectName ?? ""),
    language: publishLanguage(language),
    sourcesLabel,
  };
}

/** The languages offered for a video: the app's ten, in YouTube's codes. */
export const PUBLISH_LANGUAGES = ["en", "es", "fr", "de", "it", "pt-BR", "id", "ja", "ko", "hi"];

/** The app's language as YouTube writes it ("es-ES" → "es"; Brazil's Portuguese keeps its country). */
export const publishLanguage = (code: string) => (PUBLISH_LANGUAGES.includes(code) ? code : code.split("-")[0]);

/**
 * The package a review is about: the one with its id, or the one of its MP4. One still to go out
 * comes first; one already uploaded counts only while the file is the one that went up (a new
 * export over the same path is another video). Null when it has none yet.
 */
export async function findPackage(review: PublishReview, stampOf: (path: string) => Promise<string | null>): Promise<PublishPackage | null> {
  const all = await listPackages(review.workspace);
  if (review.id) return all.find((p) => p.id === review.id) ?? null;
  const path = review.videoPath;
  if (!path) return null;
  const same = all.filter((p) => samePath(p.videoPath, path)).sort((a, b) => b.updatedAt - a.updatedAt);
  const waiting = same.find((p) => p.status !== "uploaded");
  if (waiting || !same.length) return waiting ?? null;
  const stamp = await stampOf(path);
  return same.find((p) => p.uploadedStamp !== null && p.uploadedStamp === stamp) ?? null;
}

const URL_AT_END = /((?:https?:\/\/)?(?:[\w-]+\.)+[a-z]{2,}(?::\d+)?(?:[/?#]\S*)?)$/i;

/** One source per line, "Title: address". */
export function sourcesFromText(text: string): PublishSource[] {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const url = URL_AT_END.exec(line)?.[1] ?? "";
      const title = line.slice(0, line.length - url.length).replace(/[\s:–—-]+$/, "").trim();
      return { title, url: url && !/^https?:\/\//i.test(url) ? `https://${url}` : url };
    });
}

export const sourcesToText = (sources: PublishSource[]) => sources.map((s) => (s.title && s.url ? `${s.title}: ${s.url}` : s.title || s.url)).join("\n");

/** The first free day from tomorrow at 10:00, for a video the user starts to schedule. */
export function firstFreeSlot(packages: PublishPackage[], id: string, timeZone: string, now = Date.now()): PublishSlot {
  let date = addDays(todayIn(timeZone, now), 1);
  while (slotTakenBy(packages, id, { date, time: "10:00", timeZone })) date = addDays(date, 1);
  return { date, time: "10:00", timeZone };
}

/** Zones offered besides this computer's and the package's. */
const COMMON_ZONES = ["America/Los_Angeles", "America/Mexico_City", "America/New_York", "America/Bogota", "America/Sao_Paulo", "UTC", "Europe/London", "Europe/Madrid", "Europe/Berlin", "Asia/Kolkata", "Asia/Jakarta", "Asia/Tokyo", "Asia/Seoul"];

export function zoneOptions(...first: string[]): { id: string; label: string }[] {
  return [...new Set([...first.filter(Boolean), ...COMMON_ZONES])].map((id) => ({ id, label: id.slice(id.lastIndexOf("/") + 1).replace(/_/g, " ") }));
}

export type FileCheckKind = "shape" | "length" | "whole" | "sound";

const KIND_OF: Record<string, FileCheckKind> = {
  notMp4: "shape",
  noVideo: "shape",
  notVertical: "shape",
  lowResolution: "shape",
  tooLong: "length",
  overAMinute: "length",
  damaged: "whole",
  fileMissing: "whole",
  noAudio: "sound",
  quiet: "sound",
  loud: "sound",
  clipping: "sound",
};

export const fileIssues = (issues: PublishIssue[], kind: FileCheckKind) => issues.filter((i) => KIND_OF[i.code] === kind);

export type PublishField = "title" | "description" | "sources" | "language" | "ai" | "kids" | "date";

const FIELD_OF: Record<string, PublishField> = {
  titleMissing: "title",
  titleTooLong: "title",
  descriptionTooLong: "description",
  angleBrackets: "description",
  noSources: "sources",
  creditUnknown: "description",
  languageMissing: "language",
  aiUnanswered: "ai",
  kidsUnanswered: "kids",
  dateMissing: "date",
  dateInvalid: "date",
  datePast: "date",
};

export const fieldIssues = (issues: PublishIssue[], field: PublishField) => issues.filter((i) => FIELD_OF[i.code] === field);

/** What of two versions of a package the user can edit is the same. */
export function samePackage(a: PublishPackage, b: PublishPackage): boolean {
  const fields = ({ title, description, sources, language, category, realisticAi, madeForKids, visibility, publishAt }: PublishPackage) => JSON.stringify([title, description, sources, language, category, realisticAi, madeForKids, visibility, publishAt]);
  return fields(a) === fields(b);
}
