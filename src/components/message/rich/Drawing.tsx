import { Loader2 } from "lucide-react";

/** The line in place of a chart, a diagram or a guide while the agent writes it. */
export function Drawing({ label }: { label: string }) {
  return (
    <div role="status" className="my-3 flex items-center gap-1.5 text-[13px] text-text-400">
      <Loader2 className="h-3.5 w-3.5 animate-spin" />
      {label}
    </div>
  );
}
