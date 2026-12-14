import { ClaudeIcon, type ClaudeIconName } from "@/components/ui/ClaudeIcon";

/** A small icon button at the top right of a chart, a diagram or a formula. */
export function CardAction({ icon, label, onClick }: { icon: ClaudeIconName; label: string; onClick: () => void }) {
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
