import { Star } from "lucide-react";
import { getLanguage } from "@/lib/i18n";
import type { Place } from "@/lib/rich/places";

/** A place's rating, how many gave it and what kind of place it is. */
export function PlaceFacts({ place }: { place: Place }) {
  const { rating, reviews, type } = place;
  if (!rating && !type) return null;
  const locale = getLanguage();
  return (
    <span className="flex min-w-0 items-center gap-1 text-[13px] leading-[18px] text-text-400">
      {rating && (
        <span className="flex shrink-0 items-center gap-1">
          {new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(rating)}
          <Star className="h-3 w-3 fill-current" aria-hidden />
          {reviews && `(${new Intl.NumberFormat(locale).format(reviews)})`}
        </span>
      )}
      {rating && type && <span aria-hidden>·</span>}
      {type && <span className="truncate">{type}</span>}
    </span>
  );
}
