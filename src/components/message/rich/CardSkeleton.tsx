import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type SkeletonKind = "chart" | "compare" | "diagram" | "draft" | "itinerary" | "links" | "places" | "quiz" | "recipe" | "steps" | "translation" | "visual" | "weather";

/** A piece of a card that hasn't arrived, with the light that sweeps across them. */
function Bone({ className }: { className: string }) {
  return <span className={cn("bone block rounded-[4px]", className)} />;
}

const many = (n: number, draw: (i: number) => ReactNode) => Array.from({ length: n }, (_, i) => draw(i));
const LINE = ["w-[92%]", "w-[78%]", "w-[85%]", "w-[60%]"];
const BARS = ["h-[35%]", "h-[55%]", "h-[45%]", "h-[70%]", "h-[60%]", "h-[85%]", "h-[95%]"];

/** The list over the map: a title and places with their photo. */
export function PlacesListSkeleton() {
  return (
    <div className="flex flex-col gap-6 p-4">
      <Bone className="h-4 w-36" />
      {many(5, (i) => (
        <div key={i} className="flex gap-3">
          <Bone className="h-14 w-14 shrink-0 rounded-[6px]" />
          <div className="flex min-w-0 flex-1 flex-col gap-2 pt-1">
            <Bone className="h-3 w-[70%]" />
            <Bone className="h-2.5 w-[90%]" />
            <Bone className="h-2.5 w-[60%]" />
          </div>
        </div>
      ))}
    </div>
  );
}

const SHAPES: Record<SkeletonKind, () => ReactNode> = {
  places: () => (
    <div className="relative @min-[34rem]:h-[450px]">
      <Bone className="h-[260px] rounded-none @min-[34rem]:h-full" />
      <div className="bg-bg-0 @min-[34rem]:absolute @min-[34rem]:bottom-7 @min-[34rem]:right-2 @min-[34rem]:top-2 @min-[34rem]:w-[280px] @min-[34rem]:overflow-hidden @min-[34rem]:rounded-[8px] @min-[34rem]:shadow-lg">
        <PlacesListSkeleton />
      </div>
    </div>
  ),
  weather: () => (
    <div className="flex flex-col gap-8 p-4">
      <div className="flex flex-col gap-3">
        <Bone className="h-3 w-24" />
        <Bone className="h-10 w-24" />
        <Bone className="h-3 w-64 max-w-full" />
      </div>
      <div className="grid grid-cols-7 gap-3">
        {many(7, (i) => (
          <div key={i} className="flex flex-col items-center gap-2">
            <Bone className="h-3.5 w-8" />
            <Bone className="h-5 w-5 rounded-full" />
            <Bone className="h-3 w-10 max-w-full" />
          </div>
        ))}
      </div>
    </div>
  ),
  chart: () => (
    <div className="flex flex-col gap-5 p-4">
      <Bone className="h-3.5 w-52 max-w-full" />
      <div className="flex h-[232px] items-end gap-[4%] border-b border-bg-300 px-2">
        {BARS.map((h) => (
          <Bone key={h} className={cn("flex-1 rounded-b-none", h)} />
        ))}
      </div>
    </div>
  ),
  diagram: () => (
    <div className="flex h-56 items-center justify-center gap-2 px-6">
      {many(3, (i) => (
        <span key={i} className="contents">
          {i > 0 && <span className="h-px max-w-16 flex-1 bg-bg-300" />}
          <Bone className="h-12 w-32 min-w-0" />
        </span>
      ))}
    </div>
  ),
  compare: () => (
    <div className="grid grid-cols-3 gap-x-8 gap-y-5 p-4">
      {many(15, (i) => (i ? <Bone key={i} className={cn("h-3", i < 3 ? "w-[60%]" : LINE[i % 4])} /> : <span key={i} />))}
    </div>
  ),
  links: () =>
    many(2, (i) => (
      <div key={i} className={cn("flex items-center gap-3.5 p-1.5", i > 0 && "border-t border-bg-300")}>
        <Bone className="h-24 w-[88px] shrink-0 rounded-[6px] @min-[30rem]:w-[184px]" />
        <div className="flex min-w-0 flex-1 flex-col gap-2.5 pr-4">
          <Bone className="h-3.5 w-[55%]" />
          <Bone className="h-3 w-[85%]" />
          <Bone className="h-3 w-24" />
        </div>
      </div>
    )),
  recipe: () => (
    <div className="flex flex-col gap-5 p-4">
      <Bone className="h-4 w-56 max-w-full" />
      <div className="grid gap-x-6 gap-y-3 @min-[28rem]:grid-cols-2">
        {many(8, (i) => (
          <Bone key={i} className={cn("h-3", LINE[i % 4])} />
        ))}
      </div>
      {many(3, (i) => (
        <div key={i} className="flex items-center gap-3">
          <Bone className="h-7 w-7 shrink-0 rounded-full" />
          <Bone className={cn("h-3", LINE[i])} />
        </div>
      ))}
    </div>
  ),
  steps: () => (
    <div className="flex flex-col gap-5 p-4">
      <div className="flex items-center gap-2">
        {many(4, (i) => (
          <span key={i} className="contents">
            {i > 0 && <span className="h-px w-10 bg-bg-300" />}
            <Bone className="h-7 w-7 rounded-full" />
          </span>
        ))}
      </div>
      <Bone className="h-4 w-60 max-w-full" />
      <Bone className="h-3 w-[75%]" />
      <Bone className="h-9 w-48 rounded-[6px]" />
    </div>
  ),
  quiz: () => (
    <div className="flex flex-col gap-2 p-4">
      <Bone className="mb-3 h-4 w-[65%]" />
      {many(4, (i) => (
        <Bone key={i} className="h-9 w-full rounded-[6px]" />
      ))}
    </div>
  ),
  draft: () => (
    <>
      <div className="border-b border-bg-200 p-4">
        <Bone className="h-3 w-[45%]" />
      </div>
      <div className="flex flex-col gap-3.5 p-4">
        <Bone className="mb-2 h-3 w-32" />
        {LINE.map((w) => (
          <Bone key={w} className={cn("h-3", w)} />
        ))}
        <Bone className="mt-2 h-3 w-24" />
      </div>
    </>
  ),
  translation: () => (
    <div className="grid @min-[30rem]:grid-cols-2">
      {many(2, (i) => (
        <div key={i} className={cn("flex flex-col gap-3.5 p-4", i > 0 && "border-t border-bg-300 @min-[30rem]:border-l @min-[30rem]:border-t-0")}>
          <Bone className="h-2.5 w-16" />
          <Bone className="h-3.5 w-[85%]" />
        </div>
      ))}
    </div>
  ),
  itinerary: () => (
    <div className="flex flex-col gap-5 p-4">
      <div className="flex gap-2">
        {many(3, (i) => (
          <Bone key={i} className="h-7 w-28 rounded-[6px]" />
        ))}
      </div>
      {many(4, (i) => (
        <div key={i} className="flex gap-5">
          <Bone className="h-3 w-10 shrink-0" />
          <div className="flex flex-1 flex-col gap-2">
            <Bone className="h-3.5 w-44 max-w-full" />
            <Bone className={cn("h-3", LINE[i])} />
          </div>
        </div>
      ))}
    </div>
  ),
  visual: () => <Bone className="h-56 rounded-none" />,
};

/** A card's place and shape while the agent writes it. */
export function CardSkeleton({ kind, label }: { kind: SkeletonKind; label: string }) {
  return (
    <div role="status" aria-label={label} className="@container my-3 w-full animate-fade-in overflow-hidden rounded-[8px] border border-bg-300 bg-bg-0">
      {SHAPES[kind]()}
    </div>
  );
}
