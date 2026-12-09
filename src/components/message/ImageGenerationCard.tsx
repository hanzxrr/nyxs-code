import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { useTranslations } from "@/lib/i18n";
import { TextShimmer } from "@/components/ui/text-shimmer";

const STEP_MS = 4500;

/** Where a picture being made will appear: soft colours drift under a faint grain, the step it
 *  is at shimmers in a corner and a thin bar creeps along the top. The services don't report
 *  progress, so the steps and the bar only follow the time, slowing down as they near the end;
 *  the finished picture then comes into focus where the reply shows it. Drawn under the steps
 *  of the work, not inside them, so folding the steps doesn't hide it. */
export function ImageGenerationCard() {
  const t = useTranslations().messageExtra;
  const steps = [t.imageGenStep1, t.imageGenStep2, t.imageGenStep3, t.imageGenStep4];
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const id = window.setInterval(() => setElapsed(Date.now() - start), 500);
    return () => window.clearInterval(id);
  }, []);
  const step = steps[Math.min(steps.length - 1, Math.floor(elapsed / STEP_MS))];
  // Up to 90 %, never reaching the end: the picture arriving is what ends it.
  const progress = 90 * (1 - Math.exp(-elapsed / 20_000));

  return (
    <div role="status" aria-label={step} className="relative my-3 aspect-square w-[320px] max-w-full overflow-hidden rounded-[8px] border border-bg-300 bg-bg-100">
      <div className="image-gen-mesh" aria-hidden />
      <div className="image-gen-grain" aria-hidden />
      <div className="absolute left-0 top-0 h-0.5 bg-accent transition-[width] duration-500 ease-out" style={{ width: `${progress}%` }} />
      <div className="absolute bottom-3.5 left-3.5 right-3.5 flex items-center gap-2 text-[13px]">
        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-text-300" />
        <TextShimmer key={step} className="truncate">{step}</TextShimmer>
      </div>
    </div>
  );
}
