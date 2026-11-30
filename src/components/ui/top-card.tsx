import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

const STACK_ID = "nyxs-top-cards";

/** One column under the title bar that every top card goes into, so two at once (a `/demo`
 *  recording while closing waits for turns) stack instead of covering each other. */
function stack(): HTMLElement {
  const found = document.getElementById(STACK_ID);
  if (found) return found;
  const el = document.createElement("div");
  el.id = STACK_ID;
  el.className = "fixed top-11 left-1/2 -translate-x-1/2 z-40 flex flex-col items-center gap-2 max-w-[calc(100vw-2rem)] pointer-events-none";
  document.body.appendChild(el);
  return el;
}

/** A card under the title bar (a recording, a wait): it opens a hole in a website shown in the
 *  browser panel, so the native page doesn't draw over it. */
export function TopCard({ role, className, children }: { role: "status" | "alert"; className?: string; children: ReactNode }) {
  return createPortal(
    <div
      role={role}
      data-webview-hole
      className={cn(
        "pointer-events-auto flex items-center gap-3 max-w-full rounded-[8px] border border-bg-300 bg-bg-200 shadow-lg pl-3 pr-2 py-2 animate-fade-in",
        className,
      )}
    >
      {children}
    </div>,
    stack(),
  );
}
