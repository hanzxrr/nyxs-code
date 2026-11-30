import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { History, X } from "lucide-react";
import type { ChatMessage } from "@/components/Message";
import { useTranslations } from "@/lib/i18n";
import { sessionRecap as sessionRecapOn } from "@/lib/featureSettings";
import { subscribeSettings } from "@/lib/settingsRuntime";
import { AWAY_MS, closeRecap, recapClosed, recapSession } from "@/lib/sessionRecap";
import { lastWrapUpOf } from "@/lib/turnWrapUp";
import type { Settings } from "@/lib/settings";

// In memory only, for this run of the app: none of it goes in the session, so opening one never
// saves it. Which recaps were closed is kept apart (closeRecap), so they stay closed.
/** When each session was last on screen. */
const lastSeen = new Map<string, number>();
/** Each session's recap, for the reply it was written after. */
const recaps = new Map<string, { replyId: string; text: string }>();
const asking = new Set<string>();
const recapListeners = new Set<() => void>();

function setRecap(chatId: string, recap: { replyId: string; text: string } | null): void {
  if (recap) recaps.set(chatId, recap);
  else recaps.delete(chatId);
  for (const l of [...recapListeners]) l();
}

function subscribeRecaps(listener: () => void): () => void {
  recapListeners.add(listener);
  return () => recapListeners.delete(listener);
}

/** What the recap reads from the session when it's asked for. */
export interface RecapInput {
  messages: ChatMessage[];
  modelId: string;
  settings: Settings;
}

interface Props {
  chatId: string;
  /** The session's last message: the recap belongs to it and goes once another comes. */
  lastId: string | null;
  streaming: boolean;
  /** Its last reply closed with a wrap-up, whose card takes the recap's place. */
  wrappedUp: boolean;
  /** The session as it is now (its messages are read only when a recap is asked for). */
  read: (chatId: string) => RecapInput | null;
}

/** "Where this session stands", over the composer of a session the user comes back to after five
 *  minutes or more away (sessionRecap.ts). It goes once the conversation moves on or it's closed. */
export function SessionRecap({ chatId, lastId, streaming, wrappedUp, read }: Props) {
  const t = useTranslations().sessionRecap;
  const enabled = useSyncExternalStore(subscribeSettings, sessionRecapOn);
  // A snapshot of the map above: the React Compiler would keep a plain read's first answer.
  const recap = useSyncExternalStore(subscribeRecaps, () => recaps.get(chatId));
  const ctxRef = useRef({ read, streaming });
  useLayoutEffect(() => { ctxRef.current = { read, streaming }; });

  useEffect(() => {
    if (!enabled) return;
    const ctrl = new AbortController();
    const onScreen = () => document.visibilityState === "visible" && document.hasFocus();
    const check = () => {
      const { read, streaming } = ctxRef.current;
      const input = read(chatId);
      const messages = input?.messages ?? [];
      const last = messages[messages.length - 1];
      const seen = lastSeen.get(chatId) ?? last?.createdAt ?? Date.now();
      lastSeen.set(chatId, Date.now());
      if (!input || !last || streaming || Date.now() - seen < AWAY_MS) return;
      // A reply that closed with a wrap-up already says where the session stands (WrapUpTray),
      // even once that card is closed: one summary over the composer, not two.
      if (lastWrapUpOf(last)) return;
      if (recaps.get(chatId)?.replyId === last.id || recapClosed(last.id) || asking.has(chatId)) return;
      asking.add(chatId);
      void recapSession(input.modelId, input.settings, messages, ctrl.signal)
        .then((text) => {
          if (!text || ctrl.signal.aborted) return;
          setRecap(chatId, { replyId: last.id, text });
        })
        .catch(() => {})
        .finally(() => asking.delete(chatId));
    };
    const away = () => lastSeen.set(chatId, Date.now());
    const back = () => { if (onScreen()) check(); };
    if (onScreen()) check();
    window.addEventListener("focus", back);
    window.addEventListener("blur", away);
    document.addEventListener("visibilitychange", back);
    return () => {
      ctrl.abort();
      away();
      window.removeEventListener("focus", back);
      window.removeEventListener("blur", away);
      document.removeEventListener("visibilitychange", back);
    };
  }, [chatId, enabled]);

  if (!enabled || !recap || streaming || wrappedUp || recap.replyId !== lastId) return null;

  const close = () => {
    closeRecap(recap.replyId);
    setRecap(chatId, null);
  };

  return (
    <div role="status" className="relative z-0 mx-2 md:mx-0 mb-2 flex items-start gap-2 rounded-[8px] border border-bg-300 bg-bg-100 py-2 pl-3.5 pr-1.5 text-[13px] text-text-200">
      <History className="mt-0.5 h-4 w-4 shrink-0 text-text-400" aria-hidden />
      <p className="min-w-0 flex-1 leading-5">
        <span className="font-medium text-text-100">{t.title}</span>
        <span className="text-text-400"> · </span>
        {recap.text}
      </p>
      <button
        type="button"
        onClick={close}
        aria-label={t.close}
        className="shrink-0 rounded-[6px] p-1 text-text-400 hover:bg-bg-200 hover:text-text-200"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
