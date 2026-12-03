// What may be made of YouTube's API data, in one place. Nothing in the app or the chat can turn
// these on: it takes a change here, after Google gives the permission in writing.
//
// Allowed ("Acceptable metrics", developers.google.com/youtube/terms/developer-policies-guide):
//   "Acceptable metrics are those that use only YouTube API data and combine them via simple
//   mathematical calculations (combine them via addition, subtraction, averages, multiplication,
//   division). These metrics must not incorporate any other external data sources."
// Its examples include "Total views in a group of videos/channels" and "Top viewed
// videos/channels sorted by views, likes/dislikes, subscribers".
//
// Not without permission (Developer Policies III.E.4.h): "access or use API Data to create new or
// derived data or metrics". The permission is asked for in the Audit and Quota Extension Form and
// described in developers.google.com/youtube/terms/derived-metrics-policy.

export interface YouTubePolicy {
  /**
   * Averages of videos grouped by the channel's own labels (hook, topic, narrator…). Off: the guide
   * forbids to "merge or combine YouTube API data with any other data"; III.E.4.h's own example of
   * what isn't permitted splits YouTube's likes by something only the app knows; and the special
   * permission lists "Content Categorization and Tagging" as something to be accepted for.
   */
  ownLabels: boolean;
  /**
   * The script's lines placed on YouTube's retention curve. Off: III.E.4.h lets other information
   * show "alongside" with "a clear and prominent disclosure", but a number per line is YouTube's
   * data combined with another source.
   */
  curveWithScript: boolean;
  /** The statistics of `channelStats` (medians, chance, levels of confidence) on YouTube's data. */
  lessons: boolean;
}

export const YOUTUBE_POLICY: Readonly<YouTubePolicy> = Object.freeze({ ownLabels: false, curveWithScript: false, lessons: false });

/** Videos in a group before it's shown next to another, and before it's worth deciding by. */
export const GROUP_MIN = 3;
export const GROUP_ENOUGH = 5;
