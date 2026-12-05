import { useEffect, useRef, useState, type ReactNode } from "react";
import { Archive, ArchiveRestore, ArrowUp, Brain, ChartLine, Cloud, Ellipsis, Folder, FolderPlus, Settings, Wrench, type LucideIcon } from "lucide-react";
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { SettingSelect } from "@/components/settings/SettingSelect";
import { SettingsToggle } from "@/components/settings/settingsControls";
import { getLanguage, useTranslations } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { pickWorkspace, workspaceName } from "@/lib/workspace";
import { EFFORT_LEVELS, type EffortLevel } from "@/lib/effort";
import { cloudSupport } from "@/lib/cloud/cloudCredentials";
import { PROVIDERS, type ProviderId } from "@/lib/models";
import { sendAsUser } from "@/lib/sessionHost";
import { withLanguageNote } from "@/lib/slashCommand";
import { projectEntry } from "@/lib/projects/projectDirectory";
import { projectHost } from "@/lib/projects/projectHost";
import { pauseProject, restartCoordinator, resumeProject } from "@/lib/projects/projectControl";
import { projectColorOf, projectIconOf } from "@/lib/projects/projectLook";
import { projectById, projectFolder, useProjectHubs } from "@/lib/projects/projectStore";
import { projectUsage, tokenSum, type TokenTotals } from "@/lib/projects/projectUsage";
import { repoUrlOf } from "@/lib/projects/repoSuggestions";
import { PROJECT_SETTINGS_SECTIONS, type ProjectSettingsSection } from "@/lib/projects/settingsSections";
import { DARK_BUTTON, FIELD, TEXTAREA } from "@/lib/projects/projectUi";
import { PROJECT_GOAL_MAX, PROJECT_INSTRUCTIONS_MAX, type Project, type ProjectRepo, type ThreadWhere } from "@/lib/projects/types";
import { MENU_PANEL, MENU_ROW, useMenuDismiss } from "./projectMenuKit";
import { ProjectLookPicker, type ProjectLook } from "./ProjectLookPicker";
import { MemoryUnsavedConfirm, ProjectMemoryPanel } from "./ProjectMemoryPanel";
import { useMemoryEditor } from "./useMemoryEditor";
import { WhereChoice } from "./WhereChoice";

type Models = { id: string; name: string; provider?: string }[];

const SECTION_ICONS: Record<ProjectSettingsSection, LucideIcon> = { general: Settings, memory: Brain, environment: Cloud, usage: ChartLine, advanced: Wrench };
/** As Claude's: a small gap sets Environment and Usage apart from the sections before them. */
const GAP_BEFORE = new Set<ProjectSettingsSection>(["environment", "usage"]);

/** The project's repositories with the linked folder and the first URL as edited here; the
 *  other URLs stay. */
function editedRepos(project: Project, folder: string, url: string | null): ProjectRepo[] {
  const others = project.repos.filter((r) => r.gitUrl).slice(1).map((r) => ({ gitUrl: r.gitUrl!, ...(r.branch ? { branch: r.branch } : {}) }));
  const firstBranch = project.repos.find((r) => r.gitUrl)?.branch;
  return [...(folder ? [{ path: folder }] : []), ...(url ? [{ gitUrl: url, ...(firstBranch ? { branch: firstBranch } : {}) }] : []), ...others];
}

/** A model the session runs on that the list doesn't offer any more still shows as itself. */
function modelOptions(models: Models, value: string, defaultLabel: string) {
  const options = [{ id: "", label: defaultLabel }, ...models.map((m) => ({ id: m.id, label: m.name }))];
  return value && !models.some((m) => m.id === value) ? [...options, { id: value, label: value }] : options;
}

/** A project's settings, as Claude's: General, Memory, Environment, Usage and Advanced in a
 *  side navigation. What is edited is saved with Save; pausing, archiving, restarting and
 *  deleting act at once. */
export function ProjectSettingsDialog({
  project: given,
  models,
  defaultModel,
  onClose,
  onSave,
  onDelete,
  initialSection = "general",
}: {
  project: Project;
  models: Models;
  /** The app's model, which threads use when the project names none. */
  defaultModel: string;
  onClose: () => void;
  onSave: (project: Project) => Promise<unknown>;
  onDelete?: () => void;
  initialSection?: ProjectSettingsSection;
}) {
  const t = useTranslations().projects;
  const ts = t.settingsDialog;
  const tm = useTranslations().modals;
  const ci = useTranslations().chatInput;
  // The project as saved now: pausing or archiving here changes it while the dialog stays open.
  const project = useProjectHubs().projects.find((p) => p.id === given.id) ?? given;
  const coordinatorId = project.coordinatorChatId;
  const [section, setSection] = useState<ProjectSettingsSection>(initialSection);
  const [name, setName] = useState(project.name);
  const [look, setLook] = useState<ProjectLook>({ icon: projectIconOf(project.icon), color: projectColorOf(project.color) });
  const [goal, setGoal] = useState(project.goal ?? "");
  const [instructions, setInstructions] = useState(project.instructions);
  const memoryEditor = useMemoryEditor(project.id);
  const [folder, setFolder] = useState(projectFolder(project) ?? "");
  const [gitUrl, setGitUrl] = useState(project.repos.find((r) => r.gitUrl)?.gitUrl ?? "");
  const [where, setWhere] = useState<ThreadWhere>(project.defaults.where);
  const [threadModel, setThreadModel] = useState(project.defaults.model ?? "");
  const [threadEffort, setThreadEffort] = useState<EffortLevel | "">(project.defaults.effort ?? "");
  const [coordinator, setCoordinator] = useState(() => projectHost()?.sessionModel?.(coordinatorId) ?? null);
  const [coordinatorEdit, setCoordinatorEdit] = useState<{ model: string; effort: EffortLevel | "" } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // A coordinator not opened since the app started is read from disk to show its model.
  useEffect(() => {
    if (coordinator) return;
    let alive = true;
    void projectHost()
      ?.ensureLoaded?.(coordinatorId)
      .then((ok) => {
        if (alive && ok) setCoordinator(projectHost()?.sessionModel?.(coordinatorId) ?? null);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [coordinator, coordinatorId]);

  const url = repoUrlOf(gitUrl);
  // The cloud clones the repository and runs the threads' model there; local threads need a
  // folder on this computer.
  const provider = models.find((m) => m.id === (threadModel || defaultModel))?.provider as ProviderId | undefined;
  const cloudBlocked = !url ? t.cloudNeedsRepo : provider && PROVIDERS[provider] && !cloudSupport(provider).ok ? t.cloudModelUnsupported : undefined;
  const localBlocked = !folder ? t.needFolder : undefined;
  const shownWhere: ThreadWhere = cloudBlocked && !localBlocked ? "local" : localBlocked && !cloudBlocked ? "cloud" : where;
  const coordinatorShown = coordinatorEdit ?? { model: coordinator?.model ?? "", effort: coordinator?.effort ?? "" };

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      // A memory file left open with edits is saved too; one that can't be (an index over its
      // limit) keeps the dialog open on it, with its warning, before anything else is saved.
      if (memoryEditor.dirty && !(await memoryEditor.save())) {
        setSection("memory");
        setBusy(false);
        return;
      }
      // Pausing or archiving here meanwhile is kept: the save starts from the project as it is now.
      const base = projectById(project.id) ?? project;
      const { model: _model, effort: _effort, ...defaults } = base.defaults;
      const { icon: _icon, color: _color, goal: _goal, ...rest } = base;
      await onSave({
        ...rest,
        name: name.trim() || base.name,
        ...(look.icon ? { icon: look.icon } : {}),
        ...(look.color ? { color: look.color } : {}),
        ...(goal.trim() ? { goal: goal.trim() } : {}),
        repos: editedRepos(base, folder, url),
        instructions: instructions.trim(),
        defaults: { ...defaults, ...(threadModel ? { model: threadModel } : {}), ...(threadEffort ? { effort: threadEffort } : {}), where: shownWhere },
      });
      if (coordinatorEdit && (coordinatorEdit.model !== (coordinator?.model ?? "") || coordinatorEdit.effort !== (coordinator?.effort ?? ""))) {
        await projectHost()?.setSessionModel?.(coordinatorId, coordinatorEdit.model || undefined, coordinatorEdit.effort || undefined);
      }
      onClose();
    } catch (e) {
      console.warn("[projects] saving failed:", e);
      setError(t.createFailed);
      setBusy(false);
    }
  };

  const effortLabel: Record<EffortLevel, string> = { low: ci.effortLow, medium: ci.effortMedium, high: ci.effortHigh, extra: ci.effortExtra, max: ci.effortMax };
  const effortOptions = [{ id: "" as const, label: ts.modelDefault }, ...EFFORT_LEVELS.map((l) => ({ id: l, label: effortLabel[l] }))];
  const modelRow = (label: string, model: string, effort: EffortLevel | "", set: (next: { model: string; effort: EffortLevel | "" }) => void) => (
    <div className="flex items-center gap-3 py-2">
      <span className="flex-1 text-[14px] text-text-100">{label}</span>
      <SettingSelect<string> ariaLabel={`${label}: ${ts.model}`} value={model} options={modelOptions(models, model, ts.modelDefault)} onChange={(m) => set({ model: m, effort })} />
      <SettingSelect<EffortLevel | ""> ariaLabel={`${label}: ${ts.effort}`} value={effort} options={effortOptions} onChange={(e) => set({ model, effort: e })} />
    </div>
  );

  const general = (
    <>
      <p className="mb-1.5 text-[13px] text-text-200">{ts.nameAndIcon}</p>
      <div className="flex items-center gap-2">
        <ProjectLookPicker value={look} onChange={setLook} size={36} />
        <input aria-label={t.nameLabel} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} className={FIELD} />
      </div>
      <label className="mt-5 mb-1.5 block text-[13px] text-text-200" htmlFor="project-goal">{ts.goalLabel}</label>
      <CountedArea id="project-goal" value={goal} max={PROJECT_GOAL_MAX} onChange={setGoal} placeholder={ts.goalPlaceholder} rows={4} />
      <h4 className="mt-6 mb-1 text-[13px] font-medium text-text-300">{ts.models}</h4>
      {modelRow(ts.coordinator, coordinatorShown.model, coordinatorShown.effort, setCoordinatorEdit)}
      {modelRow(ts.threads, threadModel, threadEffort, (next) => {
        setThreadModel(next.model);
        setThreadEffort(next.effort);
      })}
      <div className="my-5 h-px bg-bg-300" />
      <Row title={ts.continueAfterLimits}>
        <SettingsToggle
          label={ts.continueAfterLimits}
          checked={project.continueAfterLimits !== false}
          onChange={(on) => {
            const { continueAfterLimits: _was, ...rest } = projectById(project.id) ?? project;
            void onSave(on ? rest : { ...rest, continueAfterLimits: false });
          }}
        />
      </Row>
      <Row title={project.archivedAt ? ts.unarchiveProject : ts.archiveProject}>
        <Button
          onClick={() => {
            const { archivedAt, ...rest } = projectById(project.id) ?? project;
            void onSave(archivedAt ? rest : { ...rest, archivedAt: Date.now() });
          }}
        >
          {project.archivedAt ? <ArchiveRestore className="h-3.5 w-3.5" /> : <Archive className="h-3.5 w-3.5" />}
          {project.archivedAt ? ts.unarchive : ts.archive}
        </Button>
      </Row>
    </>
  );

  const memorySection = (
    <>
      <p className="text-[14px] text-text-100">{ts.instructionsTitle}</p>
      <p className="mt-0.5 mb-2 text-[12px] leading-relaxed text-text-400">{ts.instructionsHint}</p>
      <CountedArea id="project-instructions" label={ts.instructionsTitle} value={instructions} max={PROJECT_INSTRUCTIONS_MAX} onChange={setInstructions} placeholder={ts.instructionsPlaceholder} rows={6} />
      <p className="mt-6 text-[14px] text-text-100">{ts.autoMemory}</p>
      <p className="mt-0.5 text-[12px] leading-relaxed text-text-400">{ts.autoMemoryHint}</p>
      <ProjectMemoryPanel projectId={project.id} editor={memoryEditor} />
    </>
  );

  const environment = (
    <>
      <h4 className="mb-2 text-[13px] font-medium text-text-300">{ts.cloud}</h4>
      <label className="mb-1.5 block text-[13px] text-text-200" htmlFor="project-url">{ts.repositories}</label>
      <input id="project-url" value={gitUrl} onChange={(e) => setGitUrl(e.target.value)} placeholder={t.repoInputPlaceholder} className={FIELD} spellCheck={false} />
      <div className="mt-4 flex items-center gap-3">
        <span className="flex-1 text-[14px] text-text-100">{t.whereLabel}</span>
        <WhereChoice value={shownWhere} onChange={setWhere} cloudBlocked={cloudBlocked} localBlocked={localBlocked} />
      </div>
      <p className="mt-1.5 text-[12px] leading-relaxed text-text-400">{shownWhere === "cloud" ? t.cloudHint : (cloudBlocked ?? t.cloudHint)}</p>
      <h4 className="mt-7 mb-2 text-[13px] font-medium text-text-300">{ts.yourComputer}</h4>
      <div className="rounded-[8px] border border-bg-300">
        <p className="border-b border-bg-300 px-3 py-2 text-[13px] text-text-200">{ts.foldersHint}</p>
        {folder && <FolderRow folder={folder} onRemove={() => setFolder("")} />}
        <div className="px-2 py-2">
          <Button variant="ghost" onClick={() => void pickWorkspace().then((p) => p && setFolder(p)).catch(() => undefined)}>
            <FolderPlus className="h-3.5 w-3.5" />
            {ts.addFolder}
          </Button>
        </div>
      </div>
    </>
  );

  const content: Record<ProjectSettingsSection, ReactNode> = {
    general,
    memory: memorySection,
    environment,
    usage: <UsageSection project={project} />,
    advanced: <AdvancedSection project={project} onSave={onSave} onDelete={onDelete} />,
  };

  return (
    <Dialog open onClose={() => memoryEditor.leave(onClose)} className="max-w-[860px] h-[640px] overflow-hidden">
      <MemoryUnsavedConfirm editor={memoryEditor} />
      <DialogHeader className="border-b border-bg-300 px-5 pt-3.5 pb-3">
        <DialogTitle className="text-[15px] font-semibold">{ts.title}</DialogTitle>
      </DialogHeader>
      <div className="flex min-h-0 flex-1">
        <nav aria-label={ts.sections} className="flex w-[180px] shrink-0 flex-col gap-0.5 border-r border-bg-300 p-2">
          {PROJECT_SETTINGS_SECTIONS.map((id) => {
            const Icon = SECTION_ICONS[id];
            return (
              <button
                key={id}
                type="button"
                aria-current={section === id ? "page" : undefined}
                onClick={() => setSection(id)}
                className={cn(
                  "flex h-8 items-center gap-2 rounded-[6px] px-2.5 text-left text-[13px] transition-colors",
                  GAP_BEFORE.has(id) && "mt-3",
                  section === id ? "bg-bg-200 text-text-100" : "text-text-300 hover:bg-bg-200/60 hover:text-text-100",
                )}
              >
                <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                {ts[id]}
              </button>
            );
          })}
        </nav>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 overflow-y-auto custom-scrollbar px-6 py-5">
            <h3 className="mb-5 text-[16px] font-semibold text-text-100">{ts[section]}</h3>
            {content[section]}
            {error && <p role="alert" className="mt-4 text-[13px] text-red-400">{error}</p>}
          </div>
          {section === "memory" && <AskChange coordinatorId={coordinatorId} />}
        </div>
      </div>
      <DialogFooter className="border-t border-bg-300 pt-3">
        <Button variant="ghost" className="bg-bg-200 text-text-100 hover:bg-bg-300" onClick={() => memoryEditor.leave(onClose)}>{tm.cancel}</Button>
        <Button className={DARK_BUTTON} disabled={busy} onClick={() => void save()}>{t.save}</Button>
      </DialogFooter>
    </Dialog>
  );
}

/** A setting's row: its title (and a line under it) on the left, its control on the right. */
function Row({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-6 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="text-[14px] text-text-100">{title}</p>
        {hint && <p className="mt-0.5 text-[12px] leading-relaxed text-text-400">{hint}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

/** A text area with its count against its limit at its bottom right, as Claude's. */
function CountedArea({ id, label, value, max, onChange, placeholder, rows, mono }: { id: string; label?: string; value: string; max: number; onChange: (v: string) => void; placeholder: string; rows: number; mono?: boolean }) {
  return (
    <div className="relative">
      <textarea
        id={id}
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value.slice(0, max))}
        placeholder={placeholder}
        rows={rows}
        spellCheck={!mono}
        className={cn(TEXTAREA, "pb-7", mono && "font-mono text-[12px] leading-relaxed")}
      />
      <span className="pointer-events-none absolute bottom-2 right-3 text-[11px] tabular-nums text-text-400">
        {value.length} / {max}
      </span>
    </div>
  );
}

/** The linked folder, the project's default, with its "⋯" menu. */
function FolderRow({ folder, onRemove }: { folder: string; onRemove: () => void }) {
  const t = useTranslations().projects;
  const ts = t.settingsDialog;
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useMenuDismiss(open, ref, () => setOpen(false));
  return (
    <div className="flex items-center gap-2 border-b border-bg-300 px-3 py-2">
      <Folder className="h-4 w-4 shrink-0 text-text-400" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] text-text-100">{workspaceName(folder)}</span>
        <span className="block truncate text-[12px] text-text-400">{folder}</span>
      </span>
      <span className="shrink-0 rounded-[6px] bg-bg-200 px-1.5 py-0.5 text-[11px] text-text-300">{ts.defaultFolder}</span>
      <div
        ref={ref}
        className="relative shrink-0"
        // Escape closes the menu only, not the dialog it sits in.
        onKeyDown={(e) => {
          if (e.key !== "Escape" || !open) return;
          e.stopPropagation();
          setOpen(false);
        }}
      >
        <Button variant="ghost" icon aria-label={t.page.moreOptions.replace("{name}", workspaceName(folder))} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          <Ellipsis className="h-4 w-4" />
        </Button>
        {open && (
          <div role="menu" className={cn("absolute right-0 top-full mt-1 min-w-[140px]", MENU_PANEL)}>
            <button
              type="button"
              role="menuitem"
              className={MENU_ROW}
              onClick={() => {
                setOpen(false);
                onRemove();
              }}
            >
              {t.remove}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/** Under the memory, as Claude's: a request to the coordinator to change it, sent as the user's. */
function AskChange({ coordinatorId }: { coordinatorId: string }) {
  const ts = useTranslations().projects.settingsDialog;
  const [text, setText] = useState("");
  const [sent, setSent] = useState(false);
  const send = async () => {
    const asked = text.trim();
    if (!asked) return;
    // A coordinator not opened since the app started is read first, or it couldn't take it.
    await projectHost()?.ensureLoaded?.(coordinatorId).catch(() => false);
    if (!sendAsUser(coordinatorId, withLanguageNote(`Update the project memory: ${asked}`), asked)) return;
    setText("");
    setSent(true);
  };
  return (
    <div className="shrink-0 border-t border-bg-300 px-6 py-3">
      <form
        className="flex items-center gap-2 rounded-[8px] border border-bg-300 bg-bg-0 py-1 pl-3 pr-1 focus-within:border-accent"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <input
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setSent(false);
          }}
          placeholder={ts.askChange}
          aria-label={ts.askChange}
          className="min-w-0 flex-1 bg-transparent text-[13px] text-text-100 placeholder:text-text-400 outline-none"
        />
        <Button type="submit" icon aria-label={ts.askChange} disabled={!text.trim()} className={DARK_BUTTON}>
          <ArrowUp className="h-4 w-4" />
        </Button>
      </form>
      {sent && <p role="status" className="mt-1.5 text-[12px] text-text-400">{ts.askChangeSent}</p>}
    </div>
  );
}

const SERIES: { key: keyof TokenTotals; color: string }[] = [
  { key: "input", color: "#3b82f6" },
  { key: "output", color: "#10b981" },
  { key: "cacheWrite", color: "#f59e0b" },
  { key: "cacheRead", color: "#a855f7" },
];

/** The project's tokens: its total, how they split, and each session's share. */
function UsageSection({ project }: { project: Project }) {
  const t = useTranslations().projects;
  const ts = t.settingsDialog;
  const locale = getLanguage();
  const host = projectHost();
  const threads = projectEntry(project.id)?.threads ?? [];
  const { total, rows } = projectUsage([
    { id: project.coordinatorChatId, title: ts.coordinator, totals: host?.sessionUsage?.(project.coordinatorChatId) },
    ...threads.map((x) => ({ id: x.id, title: x.title, totals: host?.sessionUsage?.(x.id) })),
  ]);
  const all = tokenSum(total);
  const number = new Intl.NumberFormat(locale);
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
  const seriesLabel: Record<keyof TokenTotals, string> = { input: ts.input, output: ts.output, cacheWrite: ts.cacheWrite, cacheRead: ts.cacheRead };
  if (!all) return <p className="text-[13px] text-text-400">{ts.noUsage}</p>;
  return (
    <>
      <p className="text-[12px] text-text-400">{ts.tokens}</p>
      <p className="text-[24px] font-semibold tabular-nums text-text-100">{number.format(all)}</p>
      <div role="img" aria-label={SERIES.map((s) => `${seriesLabel[s.key]} ${number.format(total[s.key])}`).join(", ")} className="mt-3 flex h-2.5 w-full gap-px overflow-hidden rounded-full bg-bg-200">
        {SERIES.map((s) => (total[s.key] ? <span key={s.key} style={{ width: `${(total[s.key] / all) * 100}%`, backgroundColor: s.color }} /> : null))}
      </div>
      <ul className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1">
        {SERIES.map((s) => (
          <li key={s.key} className="flex items-center gap-1.5 text-[12px] text-text-300">
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: s.color }} />
            {seriesLabel[s.key]}
            <span className="tabular-nums text-text-400">{number.format(total[s.key])}</span>
          </li>
        ))}
      </ul>
      <table className="mt-6 w-full text-[13px]">
        <thead>
          <tr className="border-b border-bg-300 text-left text-[12px] text-text-400">
            <th className="py-1.5 font-normal">{ts.threads}</th>
            <th className="py-1.5 text-right font-normal">{ts.tokens}</th>
            <th className="w-24 py-1.5 text-right font-normal">{ts.share}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-b border-bg-300/60">
              <td className="max-w-0 truncate py-1.5 pr-3 text-text-100">{r.title}</td>
              <td className="py-1.5 text-right tabular-nums text-text-200">{number.format(r.tokens)}</td>
              <td className="py-1.5 text-right tabular-nums text-text-300">{percent.format(r.share / 100)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-[12px] text-text-400">{ts.usageNote}</p>
    </>
  );
}

/** Pause, restart the coordinator, and the danger zone. They act at once. */
function AdvancedSection({ project, onSave, onDelete }: { project: Project; onSave: (p: Project) => Promise<unknown>; onDelete?: () => void }) {
  const t = useTranslations().projects;
  const ts = t.settingsDialog;
  const [restarting, setRestarting] = useState(false);
  const latest = () => projectById(project.id) ?? project;
  return (
    <>
      <Row title={ts.pauseProject} hint={ts.pauseHint}>
        <Button onClick={() => void (project.paused ? resumeProject(latest(), onSave) : pauseProject(latest(), onSave))}>{project.paused ? ts.resume : ts.pause}</Button>
      </Row>
      <Row title={ts.restartTitle} hint={ts.restartHint}>
        <Button
          disabled={restarting}
          onClick={() => {
            setRestarting(true);
            void restartCoordinator(latest()).finally(() => setRestarting(false));
          }}
        >
          {restarting ? ts.restarting : ts.restart}
        </Button>
      </Row>
      <div className="my-5 h-px bg-bg-300" />
      <h4 className="mb-1 text-[13px] font-medium text-red-500">{ts.dangerZone}</h4>
      <Row title={t.deleteProject} hint={ts.deleteHint}>
        <Button variant="danger" disabled={!onDelete} onClick={onDelete}>{ts.delete}</Button>
      </Row>
    </>
  );
}
