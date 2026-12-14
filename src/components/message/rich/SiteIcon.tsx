import { useState } from "react";
import { ClaudeIcon } from "@/components/ui/ClaudeIcon";
import { cn } from "@/lib/utils";

/** A site's icon, or a globe when it has none that loads. */
export function SiteIcon({ src, className }: { src?: string; className: string }) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) return <ClaudeIcon name="Globe" className={cn("text-text-400", className)} />;
  return <img src={src} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} className={cn("rounded-[3px] object-contain", className)} />;
}
