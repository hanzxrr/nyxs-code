import { cn } from "@/lib/utils";

/** The filter chips over a library tab: "All" first, then each category with how many it holds. */
export function CategoryChips<C extends string>({
  categories,
  counts,
  total,
  allLabel,
  labels,
  value,
  onChange,
}: {
  categories: readonly C[];
  counts: Record<C, number>;
  total: number;
  allLabel: string;
  labels: Record<C, string>;
  value: C | null;
  onChange: (next: C | null) => void;
}) {
  const chips: { id: C | null; label: string; n: number }[] = [{ id: null, label: allLabel, n: total }, ...categories.map((c) => ({ id: c, label: labels[c], n: counts[c] }))];
  return (
    <div className="flex flex-wrap gap-1">
      {chips.map((f) => (
        <button
          key={f.id ?? "all"}
          type="button"
          aria-pressed={value === f.id}
          onClick={() => onChange(f.id)}
          className={cn(
            "h-5 rounded-[6px] px-1.5 text-[11.5px] transition-colors",
            value === f.id ? "bg-bg-200 text-text-100" : "text-text-300 hover:bg-bg-200/60 hover:text-text-100",
          )}
        >
          {f.label}
          <span className="ml-1 text-text-400 tabular-nums">{f.n}</span>
        </button>
      ))}
    </div>
  );
}
