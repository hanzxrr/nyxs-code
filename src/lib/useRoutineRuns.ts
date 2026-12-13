import { useCallback, useEffect, useRef } from "react";
import { noticeRoutineNotRun } from "@/lib/fileNotices";
import { routinePaused } from "@/lib/projects/projectPause";
import { setRoutineModels, startScheduler, type RoutineModels } from "@/lib/scheduler";
import type { ScheduledTask } from "@/lib/scheduledTasks";
import { getModel } from "@/lib/models";
import { hasKey, type Settings } from "@/lib/settings";

/** How long a run waits for its folder to be the open one, after it was opened. */
const FOLDER_WAIT_MS = 10_000;
/** The model lists are still loading right after launch: a run then would fall back to another
 *  model than the task's. */
const LAUNCH_WAIT_MS = 5000;

/** What a task can run on here, as its message would be sent (`sendMessage`). */
export function routineModels(offered: { id: string }[], selected: string, settings: Settings): RoutineModels {
  const usable = (id: string) => {
    const model = getModel(id, settings);
    return !!model && hasKey(settings, model.provider);
  };
  return { offered: Object.fromEntries(offered.map((m) => [m.id, usable(m.id)])), selected: usable(selected) };
}

/** Runs the scheduled tasks when their time comes, and the ones the user runs from the Scheduled
 *  page (what it returns). A task made for a project runs in it: its folder opens first, and the
 *  run starts once it is the open one (the chat and its turn take the open folder). The ones that
 *  need another folder go one after another: two due in the same minute used to leave one unrun.
 *  `start` and `openFolder` must be stable. Nothing runs until `ready`: the saved chats replace the
 *  list when they load, and a run's new chat would go with it. */
export function useRoutineRuns({
  ready,
  models,
  selectedModel,
  settings,
  workspace,
  start,
  openFolder,
}: {
  ready: boolean;
  /** The models on offer, and the one in use. */
  models: { id: string }[];
  selectedModel: string;
  settings: Settings;
  workspace: string | null;
  start: (task: ScheduledTask) => void;
  openFolder: (path: string) => Promise<boolean>;
}): (task: ScheduledTask) => Promise<void> {
  const workspaceRef = useRef(workspace);
  const onFolderRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    workspaceRef.current = workspace;
    onFolderRef.current?.();
  }, [workspace]);
  const queueRef = useRef<Promise<void>>(Promise.resolve());

  const run = useCallback(
    (task: ScheduledTask): Promise<void> => {
      const folder = task.workspace;
      const begin = () => {
        start(task);
        // The message goes out in the next tick with the folder open then: not changed before.
        return new Promise<void>((r) => setTimeout(r, 0));
      };
      // A paused project's routines don't run (Settings › Advanced of the project).
      if (routinePaused(folder)) return Promise.resolve();
      if (!folder || folder === workspaceRef.current) return begin();
      const opened = () =>
        new Promise<boolean>((resolve) => {
          const done = (ok: boolean) => {
            clearTimeout(timer);
            onFolderRef.current = null;
            resolve(ok);
          };
          const timer = setTimeout(() => done(false), FOLDER_WAIT_MS);
          onFolderRef.current = () => workspaceRef.current === folder && done(true);
          onFolderRef.current();
        });
      const turn = queueRef.current.then(async () => {
        const ok = await openFolder(folder).catch((e: unknown) => {
          console.warn("[routines] couldn't open a task's folder:", e);
          return false;
        });
        if (ok && (await opened())) return begin();
        console.warn(`[routines] "${task.name}" didn't run: its folder couldn't be opened (${folder})`);
        noticeRoutineNotRun({ name: task.name, folder });
      });
      queueRef.current = turn.catch(() => undefined);
      return turn;
    },
    [start, openFolder],
  );

  useEffect(() => setRoutineModels(routineModels(models, selectedModel, settings)), [models, selectedModel, settings]);

  useEffect(() => {
    if (!ready) return;
    let stop = () => {};
    const timer = setTimeout(() => {
      stop = startScheduler(run);
    }, LAUNCH_WAIT_MS);
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [ready, run]);
  return run;
}
