import { useEffect, useRef, type Dispatch, type RefObject, type SetStateAction } from "react";
import type { ChatMessage } from "@/components/Message";
import type { Chat } from "@/lib/chatStore";
import { stripToolMarkers } from "@/lib/chatMessages";
import { getModel, PROVIDERS } from "@/lib/models";
import { hasKey, type Settings } from "@/lib/settings";
import { attributedMessage, lastTurnStopped, reportMessage, setSessionBridge, type SendOutcome } from "@/lib/sessionBridge";
import { drivableModels, resolveEffort, resolveSessionModel, sessionModelCandidates } from "@/lib/sessionModels";
import { EFFORT_LEVELS, type EffortLevel } from "@/lib/effort";
import { newSessionId, readSession, saveSession, setSessionArchived, renameSession, type SessionSummary } from "@/lib/sessionStorage";
import { workspaceName } from "@/lib/workspace";
import { useTranslations } from "@/lib/i18n";
import type { AssistantTurn } from "@/lib/assistantTurn";
import type { ChatHistory } from "@/lib/chatHistory";
import { newGoal } from "@/lib/goal";
import type { AskAnswer, AskQuestion } from "@/tools/AskUserQuestion/types";
import { sessionTookMessages } from "@/lib/sessionMessageGuard";
import { markRead, markReplied, noteDelivery } from "@/lib/sessionDelivery";
import { routeToCloud } from "@/lib/projects/cloudRoute";
import { roomKey } from "@/lib/room/roomStore";
import { VOICE_EFFORT } from "@/lib/claudeVoice/speech";

interface Deps {
  streamAssistantTurn: (turn: AssistantTurn) => Promise<void>;
  chats: Chat[];
  sessions: SessionSummary[];
  setChats: Dispatch<SetStateAction<Chat[]>>;
  abortControllers: RefObject<Map<string, AbortController>>;
  /** Each running turn's end, by chat. */
  turnsDone: RefObject<Map<string, Promise<void>>>;
  hydratedRef: RefObject<Set<string>>;
  refreshSessions: () => void;
  workspace: string | null;
  settings: Settings;
  effectiveModel: string;
  /** The effort the app's turns run at now. */
  effort: () => EffortLevel;
  buildChatHistory: (chatId: string) => Promise<ChatHistory>;
  liveChatsRef: RefObject<Chat[]>;
  /** Asks the user in a chat (the questions card); null when they didn't answer. */
  askUser: (chatId: string, questions: AskQuestion[]) => Promise<AskAnswer[] | null>;
}

const plainText = (content: string) => stripToolMarkers(content.replace(/⟦REASONING⟧[\s\S]*?⟦\/REASONING⟧/g, "")).trim();

/** Hands the session tools (src/tools/Sessions) what they act on: the app's sessions. */
export function useSessionBridge(deps: Deps): void {
  const t = useTranslations();
  const ref = useRef(deps);
  useEffect(() => { ref.current = deps; });

  useEffect(() => {
    const d = () => ref.current;
    const live = (id: string) => d().liveChatsRef.current?.find((c) => c.id === id);
    const summary = (id: string) => d().sessions.find((s) => s.id === id);
    const titleOf = (id: string) => live(id)?.title || summary(id)?.title || id;
    const busy = (id: string) => d().abortControllers.current.has(id);

    /** The model a session's turns run on, if it can be driven from here: switched on in the
     *  picker, with a key, and not an agent that runs its own terminal. A session whose model was
     *  switched off isn't run on it, nor quietly on another one (which would bill another plan):
     *  it can't be messaged until the user picks a model there. */
    const usableModel = (wanted: string | undefined): string | null => {
      const modelId = wanted || d().effectiveModel;
      const model = getModel(modelId, d().settings);
      if (!model || !hasKey(d().settings, model.provider) || PROVIDERS[model.provider]?.kind === "agent-cli") return null;
      return drivableModels(d().settings).some((m) => m.id === model.id) ? modelId : null;
    };

    /** Waits for the session's running turn (and any that follows it straight away) to end. */
    const whenIdle = async (id: string) => {
      for (let i = 0; i < 1000 && busy(id); i++) {
        await (d().turnsDone.current?.get(id) ?? new Promise((r) => setTimeout(r, 300)));
      }
    };

    /** Adds `messages` to the session and runs one turn on them; resolves when that turn ends.
     *  Only a session whose messages are loaded is saved afterwards, so a partial one never
     *  overwrites its transcript. */
    const runTurn = async (id: string, modelId: string, messages: ChatMessage[]) => {
      // Load its messages first: loading them later would replace the ones added here.
      await d().buildChatHistory(id);
      const add = (c: Chat) => (c.id === id ? { ...c, messages: [...c.messages, ...messages] } : c);
      d().setChats((prev) => prev.map(add));
      // The live list catches up with the state on the next render; the history is built now.
      d().liveChatsRef.current = (d().liveChatsRef.current ?? []).map(add);
      const { history, compaction } = await d().buildChatHistory(id);
      const fresh = live(id);
      await d().streamAssistantTurn({
        chatId: id,
        modelId,
        // Said in a voice call: Claude's voice waits for the first sentence, and a low effort
        // starts it sooner. Claude Code switches effort on the live process, so the next typed
        // turn goes back to the session's own at no cost.
        effort: messages.some((m) => m.voice) ? VOICE_EFFORT : fresh?.effort,
        history,
        thinking: false,
        workspace: fresh?.worktree?.path ?? fresh?.workspace ?? d().workspace,
        sessionWorkspace: fresh?.workspace ?? d().workspace,
        snapshotId: messages[0].id,
        compaction,
      });
      const done = live(id);
      const ws = done?.workspace ?? d().workspace;
      if (done && ws && d().hydratedRef.current?.has(id)) {
        await saveSession(ws, done, Date.now()).catch(() => undefined);
        d().refreshSessions();
      }
    };

    /** Per session, the end of the last turn the bridge has lined up. Turns the bridge starts
     *  chain on it, so two messages arriving together run one after the other: checking `busy`
     *  alone let both wake from `whenIdle` at once (and a turn isn't busy until its history is
     *  built), which ran two turns side by side in the same session. */
    const lines = new Map<string, Promise<void>>();
    const enqueue = (id: string, run: () => Promise<void>): Promise<void> => {
      const prev = lines.get(id) ?? Promise.resolve();
      const next = prev.then(() => whenIdle(id)).then(run).catch(() => undefined);
      lines.set(id, next);
      void next.then(() => { if (lines.get(id) === next) lines.delete(id); });
      return next;
    };

    /** Messages waiting for the session's next turn, the model it runs on, and the senders that
     *  get that turn's final reply back. */
    const waiting = new Map<string, { modelId: string; messages: ChatMessage[]; reports: { to: string; after: string }[] }>();

    /** Delivers a message to the session now, or once its running turn ends. Every message that
     *  arrives while it waits joins the same next turn, so the session reads them together
     *  instead of answering each in a turn of its own. `reportTo`: the session that gets the
     *  turn's final reply back. */
    const deliver = (id: string, modelId: string, message: ChatMessage, reportTo?: string): "sent" | "queued" => {
      const queued = busy(id) || lines.has(id);
      const report = reportTo ? [{ to: reportTo, after: message.id }] : [];
      const batch = waiting.get(id);
      if (batch) {
        batch.modelId = modelId;
        batch.messages.push(message);
        // One reply per sender, after the first of its messages in the turn.
        if (reportTo && !batch.reports.some((r) => r.to === reportTo)) batch.reports.push(...report);
      } else {
        waiting.set(id, { modelId, messages: [message], reports: report });
        void enqueue(id, async () => {
          // Taken when the turn starts, so everything that came in during the wait goes in it.
          const ready = waiting.get(id);
          waiting.delete(id);
          sessionTookMessages(id);
          if (!ready?.messages.length) return;
          markRead(ready.messages.map((m) => m.id));
          await runTurn(id, ready.modelId, ready.messages);
          for (const r of ready.reports) await sendReport(r.to, id, r.after, "messaged");
        });
      }
      return queued ? "queued" : "sent";
    };

    const userMessage = (content: string, fromSession?: ChatMessage["fromSession"]): ChatMessage => ({
      id: crypto.randomUUID(),
      role: "user",
      content,
      createdAt: Date.now(),
      ...(fromSession ? { fromSession } : {}),
    });

    /** Adds a message to the session without running a turn on it. Its messages are loaded
     *  first, so adding one doesn't stand in for the whole transcript. */
    const addQuietly = async (id: string, message: ChatMessage) => {
      await d().buildChatHistory(id);
      const add = (c: Chat) => (c.id === id ? { ...c, messages: [...c.messages, message] } : c);
      d().setChats((prev) => prev.map(add));
      d().liveChatsRef.current = (d().liveChatsRef.current ?? []).map(add);
      const ws = live(id)?.workspace ?? d().workspace;
      const saved = live(id);
      if (ws && saved && !busy(id) && d().hydratedRef.current?.has(id)) await saveSession(ws, saved, Date.now()).catch(() => undefined);
    };

    /** Hands session `id`'s final reply of the turn that took message `after` back to session
     *  `to`. It starts a turn there, unless the user stopped `to`'s last turn and it's idle: then
     *  the reply waits in its conversation for its next turn, as the room's mail does. */
    const sendReport = async (to: string, id: string, after: string, kind: "created" | "messaged") => {
      if (!live(to) || summary(to)?.archived) return;
      const messages = live(id)?.messages ?? [];
      const reply = messages.slice(messages.findIndex((m) => m.id === after) + 1).reverse().find((m) => m.role === "assistant");
      const message = userMessage(reportMessage(titleOf(id), id, plainText(reply?.content ?? ""), kind), { id, title: titleOf(id), reply: true });
      if (lastTurnStopped(to) && !busy(to) && !lines.has(to)) {
        await addQuietly(to, message);
      } else {
        const model = usableModel(live(to)?.model);
        if (!model) return;
        deliver(to, model, message);
      }
      markReplied(id, to);
    };

    setSessionBridge({
      list: (currentId) =>
        d()
          // Never the session asking.
          .sessions.filter((s) => !s.archived && s.id !== currentId)
          .slice()
          .sort((a, b) => b.modifiedAt - a.modifiedAt)
          .slice(0, 20)
          .map((s) => ({
            id: s.id,
            title: s.title,
            project: s.workspace ? workspaceName(s.workspace) : "",
            modifiedAt: s.modifiedAt,
            current: s.id === currentId,
            working: busy(s.id),
          })),

      read: async (id, last) => {
        const chat = live(id);
        const saved = summary(id);
        if (!chat && !saved) return null;
        let all = chat?.messages ?? [];
        if (!d().hydratedRef.current?.has(id)) {
          // Nobody opened it (or it went out of memory): its messages are only on disk. Read from
          // there and left as it is: loading it here would put it in the interface and in the next
          // save. One that can't be read throws, rather than passing for an empty session.
          const onDisk = await readSession(saved?.workspace ?? chat?.workspace ?? d().workspace, id);
          if (onDisk) all = onDisk.messages;
        }
        const messages = all
          .filter((m) => m.content.trim())
          .slice(-last)
          .map((m) => ({ role: m.role, content: plainText(m.content), ...(m.fromSession ? { fromSession: true } : {}) }));
        return { title: chat?.title || saved?.title || id, messages };
      },

      send: async (fromId, id, text, opts = {}): Promise<SendOutcome> => {
        const chat = live(id);
        if (!chat) return "missing";
        // An archived session doesn't take messages.
        if (summary(id)?.archived) return "missing";
        const from = fromId ? titleOf(fromId) : "";
        const card = fromId ? { id: fromId, title: from } : undefined;
        const reportTo = opts.reportBack && fromId && !opts.quiet ? fromId : undefined;
        // Told up front, so its agent answers in its reply instead of in the room or a message of its own.
        const header =
          opts.header ??
          (reportTo
            ? `Message from the session "${from}" (${fromId}). Your final reply in this turn goes back to it by itself, so answer it there, not with room_post or send_to_session:`
            : `Message from the session "${from}" (${fromId ?? ""}):`);
        const message: ChatMessage = { ...userMessage(attributedMessage(header, text), card), ...opts.message };
        if (opts.quiet) {
          await addQuietly(id, message);
          return "sent";
        }
        // A project's cloud thread answers in the Nyxs cloud, whatever runs on this computer.
        if (await routeToCloud(id, message, message.content)) {
          if (fromId) markReplied(fromId, id);
          return "sent";
        }
        const modelId = usableModel(chat.model);
        if (!modelId) return "unsupported";
        const outcome = deliver(id, modelId, message, reportTo);
        noteDelivery(message.id, fromId, id, outcome === "queued");
        // Writing back answers what that session had sent this one.
        if (fromId) markReplied(fromId, id);
        return outcome;
      },

      create: async (fromId, { title, message, model, effort, reportBack, prepare, workspace: asked, empty, firstMessage }) => {
        const parent = fromId ? live(fromId) : undefined;
        const workspace = asked ?? (parent ? parent.workspace ?? d().workspace : d().workspace);
        if (!workspace) return "no-project";
        // The same model and effort as the session asking, unless the user asked for others.
        let modelId: string | null;
        if (model?.trim()) {
          const models = drivableModels(d().settings);
          const found = resolveSessionModel(model, models);
          if (!found) {
            // The ones that fit go first: with the same model through two providers, the caller
            // picks by id, and the id says which provider.
            const fits = sessionModelCandidates(model, models);
            const rest = models.filter((m) => !fits.includes(m));
            return { unknownModel: [...fits, ...rest].map((m) => `${m.name} (${m.id})`) };
          }
          modelId = found.id;
        } else {
          modelId = usableModel(parent?.model);
        }
        if (!modelId) return "unsupported";
        const level = effort?.trim() ? resolveEffort(effort) : parent?.effort ?? d().effort();
        if (!level) return { unknownEffort: [...EFFORT_LEVELS] };
        const taken = [...(d().liveChatsRef.current ?? []).map((c) => c.id), ...d().sessions.map((s) => s.id)];
        const id = newSessionId(taken);
        const chat: Chat = {
          id,
          title,
          workspace,
          messages: [],
          model: modelId,
          effort: level,
          permissionMode: parent?.permissionMode,
          parentId: fromId,
          ...(prepare ? await prepare(id, workspace) : {}),
        };
        d().hydratedRef.current?.add(id);
        d().setChats((prev) => [chat, ...prev]);
        d().liveChatsRef.current = [chat, ...(d().liveChatsRef.current ?? [])];
        await saveSession(workspace, chat, Date.now()).catch(() => undefined);
        d().refreshSessions();

        if (empty) return { id, model: getModel(modelId, d().settings)?.name ?? modelId, effort: level };
        const from = fromId ? titleOf(fromId) : "";
        const first = firstMessage
          ? { ...userMessage(message), ...firstMessage }
          : fromId
            ? userMessage(attributedMessage(`Message from the session "${from}" (${fromId}), which created this one:`, message), { id: fromId, title: from })
            : userMessage(message);
        void (async () => {
          // Through the line, so a message sent to the new session during its first turn waits.
          await enqueue(id, () => runTurn(id, modelId, [first]));
          if (reportBack && fromId) await sendReport(fromId, id, first.id, "created");
        })().catch(() => undefined);
        return { id, model: getModel(modelId, d().settings)?.name ?? modelId, effort: level };
      },

      rename: async (id, title) => {
        const chat = live(id);
        if (!chat) return false;
        const ws = chat.workspace ?? d().workspace;
        if (!ws) return false;
        await renameSession(ws, id, title);
        d().setChats((prev) => prev.map((c) => (c.id === id ? { ...c, title } : c)));
        return true;
      },

      archive: async (id) => {
        const chat = live(id);
        const ws = chat?.workspace ?? d().workspace;
        if (!ws || !chat) return false;
        await setSessionArchived(ws, id, true, Date.now());
        d().setChats((prev) => prev.map((c) => (c.id === id ? { ...c, archived: true } : c)));
        return true;
      },

      members: (workspace) => {
        const key = roomKey(workspace);
        const here = (ws: string | null | undefined) => !!ws && roomKey(ws) === key;
        const saved = d().sessions.filter((s) => !s.archived && here(s.workspace));
        const known = new Set(d().sessions.map((s) => s.id));
        // One whose first turn is running isn't in the saved list yet. Its date is its last message's, not
        // the clock: two reads in a row have to give the same list, in the same order.
        const started = (d().liveChatsRef.current ?? []).filter((c) => !known.has(c.id) && here(c.workspace) && busy(c.id));
        return [
          ...saved.map((s) => ({ id: s.id, title: s.title || s.id, working: busy(s.id), modifiedAt: s.modifiedAt })),
          ...started.map((c) => ({ id: c.id, title: c.title || c.id, working: true, modifiedAt: c.messages.at(-1)?.createdAt ?? 0 })),
        ];
      },

      reach: (id) => {
        if (busy(id) || lines.has(id)) return "working";
        const chat = live(id);
        return chat && !summary(id)?.archived && usableModel(chat.model) ? "idle" : "unreachable";
      },

      workspaceOf: (id) => (live(id) ? live(id)?.workspace ?? d().workspace : null),

      proposeGoal: async (id, condition, ask) => {
        const has = () => {
          const g = live(id)?.goal;
          return !!g && (g.status === "active" || g.status === "paused");
        };
        if (has()) return "busy";
        if (ask) {
          const tg = t.goal;
          const answers = await d().askUser(id, [
            {
              question: tg.proposeQuestion.replace("{goal}", condition),
              header: tg.proposeHeader,
              options: [{ label: tg.proposeAccept }, { label: tg.proposeDecline }],
            },
          ]);
          if (answers?.[0]?.answer !== tg.proposeAccept) return "declined";
          // The user may have set one with /goal while the question waited.
          if (has()) return "busy";
        }
        d().setChats((prev) => prev.map((c) => (c.id === id ? { ...c, goal: newGoal(condition, Date.now(), c.usageTotals?.output ?? 0) } : c)));
        return "set";
      },
    });
    return () => setSessionBridge(null);
  }, [t]);
}
