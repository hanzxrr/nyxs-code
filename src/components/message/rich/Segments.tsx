import { cn } from "@/lib/utils";

/** Two or three ways of seeing a card, the one on highlighted. */
export function Segments<T extends string>({ value, options, label, onChange }: { value: T; options: { value: T; label: string }[]; label: string; onChange: (v: T) => void }) {
  return (
    <div role="group" aria-label={label} className="flex shrink-0 gap-0.5 rounded-[8px] bg-bg-200 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className={cn(
            "h-6 whitespace-nowrap rounded-[6px] px-2.5 text-[12px] font-medium transition-colors",
            o.value === value ? "bg-bg-0 text-text-100 shadow-sm" : "text-text-400 hover:text-text-200",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
