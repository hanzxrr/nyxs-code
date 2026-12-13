import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { boxOf } from "@/lib/artifacts/design/model";
import { onNyxsTouch, useNyxsWork } from "@/lib/artifacts/design/nyxsWork";
import { onScreen, unionBox } from "@/lib/artifacts/design/followNyxs";
import { fitBetweenBars } from "./settings";
import type { DesignScope } from "./scope";

/** Following Nyxs at work on this design, from artboard to artboard. */
export function useFollowNyxs({ artifactId, boards, allBoards, effectivePage, setPageId, glideView, size, view, setSpoken, t, latestRef, vpEl }: Pick<DesignScope, "artifactId" | "boards" | "allBoards" | "effectivePage" | "setPageId" | "glideView" | "size" | "view" | "setSpoken" | "t" | "latestRef" | "vpEl">) {
  // Nyxs at work on this design: the view can follow it to each artboard it
  // adds or changes, and those it makes out of view are counted on a chip that points at them.
  const nyxsWork = useNyxsWork(artifactId);
  const [followAsk, setFollowAsk] = useState(0);
  const following = nyxsWork.working && followAsk === nyxsWork.since;
  const [unseen, setUnseen] = useState<string[]>([]);
  const [goTo, setGoTo] = useState<{ id: string; n: number } | null>(null);
  const wentTo = useRef(0);
  const followRef = useRef(false);
  const emptyRef = useRef(false);
  useLayoutEffect(() => {
    followRef.current = following;
    emptyRef.current = boards.length === 0;
  });
  useEffect(
    () =>
      onNyxsTouch(artifactId, (id) => {
        // The first artboard on an empty page is framed, as the creation card gives way to it.
        if (followRef.current || emptyRef.current) setGoTo((g) => ({ id, n: (g?.n ?? 0) + 1 }));
        else setUnseen((u) => (u.includes(id) ? u : [...u, id]));
      }),
    [artifactId],
  );
  // On another page: turn to it first, then go once its artboards are the canvas's.
  const goHit = goTo ? allBoards.find((x) => x.board.id === goTo.id) : undefined;
  const [turnedFor, setTurnedFor] = useState(0);
  if (goTo && goHit && goHit.page.id !== effectivePage && turnedFor !== goTo.n) {
    setTurnedFor(goTo.n);
    setPageId(goHit.page.id);
  }
  // The artboard it touched may reach the canvas a moment after the news: go once it's there.
  useEffect(() => {
    if (!goTo || wentTo.current === goTo.n) return;
    const hit = allBoards.find((x) => x.board.id === goTo.id);
    if (!hit || hit.page.id !== effectivePage) return;
    wentTo.current = goTo.n;
    glideView(fitBetweenBars(boxOf(hit.board), size));
  }, [goTo, allBoards, effectivePage, glideView, size]);
  const unseenBoxes = unseen.flatMap((id) => {
    const b = boards.find((x) => x.id === id);
    return b && !onScreen(boxOf(b), view, size) ? [boxOf(b)] : [];
  });
  const stopFollowing = (say: boolean) => {
    setFollowAsk(0);
    if (say) setSpoken(t.viewStopsFollowing);
  };
  const showUnseen = () => {
    if (unseenBoxes.length) glideView(fitBetweenBars(unionBox(unseenBoxes), size));
    setUnseen([]);
    if (!nyxsWork.working) return;
    setFollowAsk(nyxsWork.since);
    setSpoken(t.viewFollowsNyxs);
  };
  // Touching the design (a click, the wheel, a drop) or Esc stops following.
  const stopRef = useRef(stopFollowing);
  useLayoutEffect(() => {
    stopRef.current = stopFollowing;
    latestRef.current.touched = () => followRef.current && stopFollowing(true);
  });
  useEffect(() => {
    const el = vpEl;
    if (!el) return;
    const touch = () => followRef.current && stopRef.current(true);
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !followRef.current) return;
      e.stopPropagation();
      stopRef.current(true);
    };
    for (const type of ["pointerdown", "wheel", "drop"]) el.addEventListener(type, touch, { capture: true, passive: true });
    window.addEventListener("keydown", key, true);
    return () => {
      for (const type of ["pointerdown", "wheel", "drop"]) el.removeEventListener(type, touch, { capture: true });
      window.removeEventListener("keydown", key, true);
    };
  }, [vpEl]);
  return { nyxsWork, following, setUnseen, unseenBoxes, stopFollowing, showUnseen };
}
