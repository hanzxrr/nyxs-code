import { useState } from "react";
import { Loader2, Server, Square } from "lucide-react";
import type { ServerFillChoice } from "@/lib/appearance";
import { cn } from "@/lib/utils";
import { ServerFillDemo } from "@/components/views/preview/ServerFill";

/** A launch.json server row as the Preview panel draws it, playing the chosen start animation
 *  over and over, so the setting can be judged without starting a server. */
export function ServerFillSample({ choice }: { choice: ServerFillChoice }) {
  const [done, setDone] = useState(false);
  return (
    <div className="pb-3" aria-hidden>
      <div className="max-w-md rounded-lg border border-bg-300 bg-bg-100 overflow-hidden">
        <div className={cn("relative flex items-center gap-2.5 pr-3 transition-colors", done && "bg-bg-200")}>
          <ServerFillDemo choice={choice} onDone={setDone} />
          <div className="relative min-w-0 flex-1 flex items-center gap-2.5 pl-3 py-2">
            <Server className="w-3.5 h-3.5 shrink-0 text-text-400" />
            <span className="min-w-0 flex-1 truncate text-[13px] text-text-200">web</span>
            <span className="shrink-0 text-[12px] tabular-nums text-text-400">:5173</span>
          </div>
          {done ? (
            <span className="relative shrink-0 inline-flex items-center justify-center w-8 h-6 rounded-[6px] bg-red-600 text-white">
              <Square className="w-3 h-3" strokeWidth={2.5} />
            </span>
          ) : (
            <span className="relative shrink-0 inline-flex items-center justify-center w-8 h-6 text-text-300">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
