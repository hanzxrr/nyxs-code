import { lazy, Suspense, useEffect } from "react";
import { Upload } from "lucide-react";
import { Dialog, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useTranslations } from "@/lib/i18n";
import { closePublishReview, registerPublishHost, usePublishReview } from "@/lib/video/publishReview";
import { useVideoRuntime } from "../runtimeState";
import { RuntimePreparing } from "../VideoRuntime";

const PublishDialog = lazy(() => import("./PublishDialog").then((m) => ({ default: m.PublishDialog })));

/** The publish dialog over the app, whichever button or agent asked for it. */
export function PublishHost() {
  const review = usePublishReview();
  const all = useTranslations();
  // The checks need the runtime's ffmpeg, and the Video view may never have been opened.
  const runtime = useVideoRuntime(!!review);
  useEffect(registerPublishHost, []);
  if (!review) return null;
  if (runtime.phase === "installing" || runtime.phase === "error") {
    return (
      <Dialog open onClose={closePublishReview} className="max-w-2xl">
        <DialogHeader>
          <Upload className="h-4 w-4 text-accent" />
          <DialogTitle>{all.videoPublish.title}</DialogTitle>
        </DialogHeader>
        <div className="min-h-[260px] py-6">
          <RuntimePreparing runtime={runtime} />
        </div>
      </Dialog>
    );
  }
  if (runtime.phase !== "ready") return null;
  return (
    <Suspense fallback={null}>
      <PublishDialog key={review.id ?? review.videoPath} review={review} />
    </Suspense>
  );
}
