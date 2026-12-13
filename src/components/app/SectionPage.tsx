import { Suspense } from "react";
import { lazyRetry } from "@/lib/lazyRetry";
import { sectionLabel } from "@/lib/sections";
import * as sessionActions from "@/lib/sessionActions";
import type { AppScope } from "@/lib/app/appScope";

const CustomizePanel = lazyRetry(() => import("@/components/CustomizePanel").then((m) => ({ default: m.CustomizePanel })));
const RoutinesPanel = lazyRetry(() => import("@/components/RoutinesPanel").then((m) => ({ default: m.RoutinesPanel })));
const SessionsPage = lazyRetry(() => import("@/components/SessionsPage").then((m) => ({ default: m.SessionsPage })));
const ArtifactsPage = lazyRetry(() => import("@/components/artifacts/ArtifactsPage").then((m) => ({ default: m.ArtifactsPage })));
const ProjectsPage = lazyRetry(() => import("@/components/projects/ProjectsPage").then((m) => ({ default: m.ProjectsPage })));

/** The full page of a section other than the chats. */
export function SectionPage({
  section, workspace, startChatWithPrompt, projectsApi, modelOptions, effectiveModel, recentsSessions, recentsArchived, resumeSession,
  refreshSessions, newChat, navToCode, renameSavedSession, sidebarHandlers, artifactNav, runRoutine, t, tApp,
}: Pick<AppScope, "section" | "workspace" | "startChatWithPrompt" | "projectsApi" | "modelOptions" | "effectiveModel" | "recentsSessions" | "recentsArchived" | "resumeSession" | "refreshSessions" | "newChat" | "navToCode" | "renameSavedSession" | "sidebarHandlers" | "artifactNav" | "runRoutine" | "t" | "tApp">) {
  return (
    <>
      {section !== "code" && (section === "customize" ? (
        <Suspense fallback={null}><CustomizePanel workspace={workspace} onStartChat={startChatWithPrompt} /></Suspense>
      ) : section === "projects" ? (
        <Suspense fallback={null}>
          <ProjectsPage
            loaded={projectsApi.loaded}
            models={modelOptions}
            defaultModel={effectiveModel}
            onOpen={projectsApi.openProject}
            onCreate={projectsApi.createProject}
            onSave={projectsApi.updateProject}
            onDelete={projectsApi.removeProject}
          />
        </Suspense>
      ) : section === "sessions" ? (
        <Suspense fallback={null}>
          <SessionsPage
            sessions={recentsSessions}
            archived={recentsArchived}
            onOpen={(s) => { void resumeSession(s.id, s.workspace); }}
            onOpenArchived={(s) => { void sessionActions.unarchiveSession(s, { refreshSessions }).then(() => resumeSession(s.id, s.workspace)); }}
            onNewSession={() => { newChat(); navToCode(); }}
            onRename={(id, title) => { void renameSavedSession(id, title); }}
            onFork={sidebarHandlers.onForkSession}
            onArchive={sidebarHandlers.onArchiveSession}
            onUnarchive={(s) => { void sessionActions.unarchiveSession(s, { refreshSessions }); }}
            onDelete={(id) => sidebarHandlers.onDeleteSession(id, false)}
          />
        </Suspense>
      ) : section === "artifacts" ? (
        <Suspense fallback={null}>
          <ArtifactsPage
            onOpen={(a) => { void artifactNav.open(a); }}
            onStartType={(k) => { void artifactNav.startType(k); }}
            onPromptType={artifactNav.startPrompt}
            onNewChat={() => { newChat(); navToCode(); }}
          />
        </Suspense>
      ) : section === "routines" ? (
        <Suspense fallback={null}>
          <RoutinesPanel
            onRun={runRoutine}
            onStartChat={startChatWithPrompt}
            models={modelOptions}
            defaultModel={effectiveModel}
          />
        </Suspense>
      ) : (
        <div className="flex-1 flex flex-col items-center justify-center text-center px-4">
          <h2 className="text-2xl font-serif font-light text-text-200 mb-2">
            {(t.sidebarMenu as Record<string, string>)[section] ?? sectionLabel(section)}{" "}
            <span className="text-accent">·</span> {tApp.comingSoon}
          </h2>
          <p className="text-sm text-text-400">{tApp.sectionReserved}</p>
        </div>
      ))}
    </>
  );
}
