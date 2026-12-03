import { describeError } from "@/lib/ipc";
import type { Translations } from "@/lib/i18n";
import type { PublishIssue } from "@/lib/video/publishApi";
import { YouTubeAuthError } from "@/lib/video/youtubeAuth";

/** A problem in the user's language; the backend's English for a code the locales don't know. */
export function issueText(issue: PublishIssue, t: Translations["videoPublish"]): string {
  const template = (t.issues as Record<string, string | undefined>)[issue.code];
  if (!template) return issue.message;
  return template.replace(/\{(\w+)\}/g, (whole, key: string) => String(issue.params?.[key] ?? whole));
}

/** What went wrong, in the user's language. */
export function publishErrorText(e: unknown, t: Translations): string {
  if (!(e instanceof YouTubeAuthError)) return describeError(e, t);
  const template = (t.videoPublish.auth as Record<string, string | undefined>)[e.code];
  return template ? template.replace("{detail}", e.message) : e.message;
}
