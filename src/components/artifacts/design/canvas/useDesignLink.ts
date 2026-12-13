import { useEffect, useLayoutEffect, useRef } from "react";
import { commentPoint } from "@/lib/artifacts/design/ops";
import { DESIGN_LINK_EVENT, takeArtifactLink } from "@/lib/artifacts/artifactLinks";
import type { DesignScope } from "./scope";

/** Going to the page, artboard or comment a link names. */
export function useDesignLink({
  doc, size, artifactId, effectivePage, setPageId, setInspector, setInspectorTab, setFocusComment, latestRef, glideView, allBoards, showBoard,
  switchPage,
}: Pick<DesignScope, "doc" | "size" | "artifactId" | "effectivePage" | "setPageId" | "setInspector" | "setInspectorTab" | "setFocusComment" | "latestRef" | "glideView" | "allBoards" | "showBoard" | "switchPage">) {
  // A link to a page or artboard of this design (artifactLinks.ts): go there once the canvas
  // can show it, or when one arrives with the design already open.
  const applyLink = () => {
    if (!doc || !size.w) return;
    const target = takeArtifactLink(artifactId);
    if (!target) return;
    const comment = target.comment ? doc.comments.find((c) => c.id === target.comment) : undefined;
    if (comment) {
      if (comment.pageId !== effectivePage) setPageId(comment.pageId);
      setInspector(true);
      setInspectorTab("comments");
      setFocusComment(comment.id);
      const at = commentPoint(doc, comment);
      const z = latestRef.current.view.zoom;
      glideView({ zoom: z, x: size.w / 2 - at.x * z, y: size.h / 2 - at.y * z });
    } else if (target.board && allBoards.some((x) => x.board.id === target.board)) showBoard(target.board);
    else if (target.page && doc.pages.some((p) => p.id === target.page)) switchPage(target.page);
  };
  const applyLinkRef = useRef(applyLink);
  useLayoutEffect(() => {
    applyLinkRef.current = applyLink;
  });
  const canvasReady = !!doc && size.w > 0;
  useEffect(() => {
    if (canvasReady) applyLinkRef.current();
    const onLink = () => applyLinkRef.current();
    window.addEventListener(DESIGN_LINK_EVENT, onLink);
    return () => window.removeEventListener(DESIGN_LINK_EVENT, onLink);
  }, [canvasReady]);
}
