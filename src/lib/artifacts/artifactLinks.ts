// Links to an artifact, as "Copy link" makes them: `nyxs://artifact/<id>`, with `#page-<id>` or
// `#artboard-<id>` for a place in a design. Kept free of imports, so the chat's markdown can open
// them without pulling the artifact store in.

/** Opens an artifact by id (its listener is in useArtifactNavigation). */
export const OPEN_ARTIFACT_EVENT = "nyxs:open-artifact";
/** A link asked the open design to go to one of its pages or artboards. */
export const DESIGN_LINK_EVENT = "nyxs:design-link";

export interface ArtifactLinkTarget {
  id: string;
  page?: string;
  board?: string;
  comment?: string;
}

/** The artifact (and place in it) a `nyxs://artifact/…` link names, if it is one. */
export function parseArtifactLink(url: string): ArtifactLinkTarget | null {
  const m = /^nyxs:\/\/artifact\/([A-Za-z0-9_-]+)\/?(?:#(page|artboard|comment)-([A-Za-z0-9_-]+))?$/.exec(url.trim());
  if (!m) return null;
  if (m[2] === "page") return { id: m[1], page: m[3] };
  if (m[2] === "artboard") return { id: m[1], board: m[3] };
  if (m[2] === "comment") return { id: m[1], comment: m[3] };
  return { id: m[1] };
}

let pending: ArtifactLinkTarget | null = null;

/** Opens what a link names: the artifact, and the page or artboard for its design editor to go
 *  to once it has loaded. False when it isn't an artifact link. */
export function openArtifactLink(url: string): boolean {
  const target = parseArtifactLink(url);
  if (!target) return false;
  pending = target.page || target.board || target.comment ? target : null;
  window.dispatchEvent(new CustomEvent<string>(OPEN_ARTIFACT_EVENT, { detail: target.id }));
  window.dispatchEvent(new Event(DESIGN_LINK_EVENT));
  return true;
}

/** The place a link asked for in this artifact, once (the editor takes it when it can show it). */
export function takeArtifactLink(artifactId: string): ArtifactLinkTarget | null {
  if (pending?.id !== artifactId) return null;
  const target = pending;
  pending = null;
  return target;
}
