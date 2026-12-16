import { lazy, Suspense, useEffect } from "react";
import { registerPublishHost, usePublishReview } from "@/lib/video/publishReview";

// The runtime check and the dialog load with the first review: the app's start only needs the host.
const PublishReviewView = lazy(() => import("./PublishReviewView").then((m) => ({ default: m.PublishReviewView })));

/** The publish dialog over the app, whichever button or agent asked for it. */
export function PublishHost() {
  const review = usePublishReview();
  useEffect(registerPublishHost, []);
  if (!review) return null;
  return (
    <Suspense fallback={null}>
      <PublishReviewView review={review} />
    </Suspense>
  );
}
