import { Suspense } from "react";
import { lazyRetry } from "@/lib/lazyRetry";
import { MountWhenOpened } from "@/components/MountWhenOpened";
import type { AppScope } from "@/lib/app/appScope";

// Loaded the first time they show, not at start-up: Settings, the full pages and the dialogs.
const SettingsPanel = lazyRetry(() => import("@/components/SettingsPanel").then((m) => ({ default: m.SettingsPanel })));

const ManageModelsModal = lazyRetry(() => import("@/components/ManageModelsModal").then((m) => ({ default: m.ManageModelsModal })));
const DoctorModal = lazyRetry(() => import("@/components/DoctorModal").then((m) => ({ default: m.DoctorModal })));
const HelpModal = lazyRetry(() => import("@/components/HelpModal").then((m) => ({ default: m.HelpModal })));
const ShortcutsModal = lazyRetry(() => import("@/components/ShortcutsModal").then((m) => ({ default: m.ShortcutsModal })));
const SessionSearchModal = lazyRetry(() => import("@/components/SessionSearchModal").then((m) => ({ default: m.SessionSearchModal })));
const TrustWorkspaceModal = lazyRetry(() => import("@/components/TrustWorkspaceModal").then((m) => ({ default: m.TrustWorkspaceModal })));
const OpenProjectModal = lazyRetry(() => import("@/components/OpenProjectModal").then((m) => ({ default: m.OpenProjectModal })));
const ProjectOnboardingModal = lazyRetry(() => import("@/components/ProjectOnboardingModal").then((m) => ({ default: m.ProjectOnboardingModal })));
const RewindDialog = lazyRetry(() => import("@/components/RewindDialog").then((m) => ({ default: m.RewindDialog })));

/** Settings and the app's dialogs, each loaded the first time it opens. */
export function AppDialogs({
  settingsOpen, settings, workspace, closeSettings, setSettingsSection, setSettings, rules, deleteRule, clearRules, setWhatsNewOpen, settingsSection,
  manageModelsOpen, setManageModelsOpen, navigate, navSnapshot, doctorOpen, setDoctorOpen, permissionMode, effectiveModel, helpOpen, setHelpOpen,
  skillCommands, fileCommands, shortcutsOpen, setShortcutsOpen, sessionSearchOpen, setSessionSearchOpen, recentWorkspaces, resumeSession,
  pendingOpenProject, respondOpenProject, pendingRewind, confirmRewind, cancelRewind, confirmElement, pendingTrust, respondTrust, pendingOnboarding,
  createProjectMemory, dismissProjectOnboarding,
}: Pick<AppScope, "settingsOpen" | "settings" | "workspace" | "closeSettings" | "setSettingsSection" | "setSettings" | "rules" | "deleteRule" | "clearRules" | "setWhatsNewOpen" | "settingsSection" | "manageModelsOpen" | "setManageModelsOpen" | "navigate" | "navSnapshot" | "doctorOpen" | "setDoctorOpen" | "permissionMode" | "effectiveModel" | "helpOpen" | "setHelpOpen" | "skillCommands" | "fileCommands" | "shortcutsOpen" | "setShortcutsOpen" | "sessionSearchOpen" | "setSessionSearchOpen" | "recentWorkspaces" | "resumeSession" | "pendingOpenProject" | "respondOpenProject" | "pendingRewind" | "confirmRewind" | "cancelRewind" | "confirmElement" | "pendingTrust" | "respondTrust" | "pendingOnboarding" | "createProjectMemory" | "dismissProjectOnboarding">) {
  return (
    <>
      <MountWhenOpened open={settingsOpen}>
      <SettingsPanel
        open={settingsOpen}
        settings={settings}
        workspace={workspace}
        onClose={closeSettings}
        onSectionChange={setSettingsSection}
        onChange={setSettings}
        rules={rules}
        onDeleteRule={deleteRule}
        onClearRules={clearRules}
        onWhatsNew={() => { closeSettings(); setWhatsNewOpen(true); }}
        initialSection={settingsSection}
      />
      </MountWhenOpened>

      <MountWhenOpened open={manageModelsOpen}>
      <ManageModelsModal
        open={manageModelsOpen}
        settings={settings}
        onChange={setSettings}
        onClose={() => setManageModelsOpen(false)}
        onConnectProvider={() => navigate(navSnapshot({ settingsOpen: true, settingsSection: "providers" }))}
      />
      </MountWhenOpened>

      <MountWhenOpened open={doctorOpen}>
      <DoctorModal
        open={doctorOpen}
        onClose={() => setDoctorOpen(false)}
        settings={settings}
        workspace={workspace}
        permissionMode={permissionMode}
        selectedModel={effectiveModel}
      />
      </MountWhenOpened>

      <MountWhenOpened open={helpOpen}>
      <HelpModal
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        skillCommands={skillCommands}
        fileCommands={fileCommands}
      />
      </MountWhenOpened>

      <MountWhenOpened open={shortcutsOpen}>
        <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      </MountWhenOpened>
      <Suspense fallback={null}>
      {sessionSearchOpen && (
        <SessionSearchModal
          onClose={() => setSessionSearchOpen(false)}
          workspaces={[workspace, ...recentWorkspaces]}
          onOpen={(hit) => { void resumeSession(hit.sessionId, hit.workspace); }}
        />
      )}
      </Suspense>

      <Suspense fallback={null}>
      {pendingOpenProject && (
        <OpenProjectModal
          onOpen={() => respondOpenProject(true)}
          onCancel={() => respondOpenProject(false)}
        />
      )}

      {pendingRewind && (
        <RewindDialog
          prompt={pendingRewind.prompt}
          preview={pendingRewind.preview}
          onConfirm={(mode) => void confirmRewind(mode)}
          onCancel={cancelRewind}
        />
      )}
      </Suspense>
      {confirmElement}
      <Suspense fallback={null}>
      {pendingTrust && (
        <TrustWorkspaceModal
          path={pendingTrust.path}
          kind={pendingTrust.kind}
          status={pendingTrust.status}
          findings={pendingTrust.findings}
          onTrust={() => respondTrust(true)}
          onCancel={() => respondTrust(false)}
        />
      )}

      {pendingOnboarding && (
        <ProjectOnboardingModal
          name={pendingOnboarding.name}
          onCreate={() => void createProjectMemory()}
          onDismiss={dismissProjectOnboarding}
        />
      )}
      </Suspense>
    </>
  );
}
