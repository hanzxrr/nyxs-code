import { useEffect, useRef, useState } from "react";
import { ClaudeIcon, type ClaudeIconName } from "@/components/ui/ClaudeIcon";
import { useTranslations } from "@/lib/i18n";

/** How long the tick stays after copying, as in a code block. */
const COPIED_MS = 1500;

function IconButton({ icon, label, onClick }: { icon: ClaudeIconName; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      data-tooltip={label}
      className="inline-flex h-6 w-6 items-center justify-center rounded-[6px] text-text-400 transition-colors hover:bg-bg-200 hover:text-text-100"
    >
      <ClaudeIcon name={icon} className="h-4 w-4" />
    </button>
  );
}

/** A small icon button at the top right of a chart, a diagram or a formula. */
export const CardAction = IconButton;

/** The one that copies: a tick says it did. `copy` answers whether it worked. */
export function CopyAction({ label, copy }: { label: string; copy: () => Promise<boolean> }) {
  const t = useTranslations().messageExtra;
  const [copied, setCopied] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const run = async () => {
    if (!(await copy())) return;
    setCopied(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), COPIED_MS);
  };
  return <IconButton icon={copied ? "Check" : "Copy"} label={copied ? t.copied : label} onClick={() => void run()} />;
}
