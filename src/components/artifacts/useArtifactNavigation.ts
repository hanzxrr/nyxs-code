import { useEffect, useRef } from "react";
import { COMPOSER_INSERT_EVENT } from "@/lib/filePaths";
import { getLanguage, useTranslations } from "@/lib/i18n";
import { blankText, kindName } from "./artifactKinds";
import { blankArtifactPage } from "@/lib/artifacts/artifactBlank";
import { OPEN_ARTIFACT_EVENT, OPEN_ARTIFACTS_PAGE_EVENT, SHOW_ARTIFACT_EVENT, START_ARTIFACT_TYPE_EVENT, setFreshArtifact, showArtifactInPanel, type ShowArtifactRequest } from "@/lib/artifacts/artifactPanel";
import { artifactById, createArtifact, ensureArtifactsLoaded } from "@/lib/artifacts/artifactStore";
import type { Artifact, ArtifactKind } from "@/lib/artifacts/types";

/** How long a new chat's composer takes to be there for the draft. */
const COMPOSER_READY_MS = 180;

/**
 * Where the artifacts meet the chat, kept out of App.tsx: an artifact opened from the page
 * continues in the chat that made it, with the artifact beside it (a new chat when that one is
 * gone); "Start with a prompt" leaves a draft in a
 * new chat's composer; and an artifact the agent makes or changes opens beside its chat when
 * that chat is the one on screen.
 */
export function useArtifactNavigation({
  activeId,
  hasSession,
  resumeSession,
  newChat,
  openPage,
}: {
  activeId: string | null;
  hasSession: (id: string) => boolean;
  resumeSession: (id: string, workspace?: string | null) => Promise<void>;
  newChat: () => void;
  /** Goes to the Artifacts page ("View all artifacts" in an artifact's menu). */
  openPage: () => void;
}) {
  const t = useTranslations().artifacts;
  const open = async (a: Artifact) => {
    const chat = a.sessionId && hasSession(a.sessionId) ? a.sessionId : null;
    if (chat) await resumeSession(chat, a.workspace);
    else newChat();
    // In that chat's own panel, whichever chat is still on screen when this runs.
    setTimeout(() => showArtifactInPanel(a.id, undefined, chat), 0);
  };

  /** A tile: a new untitled artifact of that kind, empty, beside a new chat. */
  const startType = async (kind: ArtifactKind) => {
    await ensureArtifactsLoaded();
    const { text, action } = blankText(t, kind);
    const a = await createArtifact({ name: t.untitled, type: kind, html: blankArtifactPage(kind, text, action, getLanguage()) });
    newChat();
    setFreshArtifact(a.id);
    setTimeout(() => showArtifactInPanel(a.id, undefined, null), 0);
  };

  /** "Start with a prompt": a new chat whose composer holds a draft asking for that kind. */
  const startPrompt = (kind: ArtifactKind) => {
    newChat();
    const draft = t.promptDraft.replace("{type}", kindName(t, kind));
    setTimeout(() => window.dispatchEvent(new CustomEvent<string>(COMPOSER_INSERT_EVENT, { detail: draft })), COMPOSER_READY_MS);
  };

  const activeRef = useRef(activeId);
  const openPageRef = useRef(openPage);
  const actionsRef = useRef({ open, startType });
  useEffect(() => {
    activeRef.current = activeId;
    openPageRef.current = openPage;
    actionsRef.current = { open, startType };
  });

  useEffect(() => {
    const onShow = (e: Event) => {
      const req = (e as CustomEvent<ShowArtifactRequest | undefined>).detail;
      if (!req) return;
      // A chat in the background keeps its card in the conversation; the panel on screen stays.
      if (!req.chat || req.chat === activeRef.current) showArtifactInPanel(req.id, undefined, req.chat);
    };
    const onPage = () => openPageRef.current();
    const onOpen = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      // A link can come before the artifacts are read (a fresh start): read them first.
      void ensureArtifactsLoaded().then(() => {
        const a = artifactById(id);
        if (a) void actionsRef.current.open(a);
      });
    };
    const onStart = (e: Event) => void actionsRef.current.startType((e as CustomEvent<ArtifactKind>).detail);
    window.addEventListener(SHOW_ARTIFACT_EVENT, onShow);
    window.addEventListener(OPEN_ARTIFACTS_PAGE_EVENT, onPage);
    window.addEventListener(OPEN_ARTIFACT_EVENT, onOpen);
    window.addEventListener(START_ARTIFACT_TYPE_EVENT, onStart);
    return () => {
      window.removeEventListener(SHOW_ARTIFACT_EVENT, onShow);
      window.removeEventListener(OPEN_ARTIFACTS_PAGE_EVENT, onPage);
      window.removeEventListener(OPEN_ARTIFACT_EVENT, onOpen);
      window.removeEventListener(START_ARTIFACT_TYPE_EVENT, onStart);
    };
  }, []);

  return { open, startType, startPrompt };
}
