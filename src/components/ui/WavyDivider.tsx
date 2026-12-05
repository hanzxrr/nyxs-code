import { useId } from "react";

/** A thin wavy line in the current text color. Each one gets its own pattern id: a chat can hold
 *  many of them, and a shared id breaks every copy when the one defining it is hidden. */
export function WavyDivider({ className }: { className?: string }) {
  // useId's ":r0:" / "«r0»" characters are kept out of the url(#…) reference.
  const id = `nyxs-wave-${useId().replace(/[^\w-]/g, "")}`;
  return (
    <svg className={className} height="6" width="100%" preserveAspectRatio="none" aria-hidden>
      <defs>
        <pattern id={id} width="12" height="6" patternUnits="userSpaceOnUse">
          <path d="M0 3 Q3 0 6 3 T12 3" fill="none" stroke="currentColor" strokeWidth="1" />
        </pattern>
      </defs>
      <rect width="100%" height="6" fill={`url(#${id})`} />
    </svg>
  );
}
