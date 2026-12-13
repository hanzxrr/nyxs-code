import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Loader2, LogIn } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TopCard } from "@/components/ui/top-card";
import { AUTH_CHANGED_EVENT, getSession, getToken, isSessionEnded, signInAgain, type SignInAgain } from "@/lib/auth";
import { finishBeforeClose } from "@/lib/beforeClose";
import { localizedError, useTranslations } from "@/lib/i18n";
import { reloadApp } from "@/lib/reloadCause";

/** How often the session is looked at with Nyxs open and idle: reading it renews it when it's due
 *  (getToken in auth.ts), and tells when it ended. */
const LOOK_EVERY_MS = 5 * 60_000;
/** "Later" isn't "never": the account's features stay off until the user signs in. */
const LATER_MS = 60 * 60_000;

const onAuthChanged = (cb: () => void) => {
  window.addEventListener(AUTH_CHANGED_EVENT, cb);
  return () => window.removeEventListener(AUTH_CHANGED_EVENT, cb);
};

/** Keeps the session renewed while Nyxs is open and, when it ends anyway (expired without a
 *  connection, or signed out from another device), asks to sign in again in a card under the
 *  title bar. It never covers the app: the chat, what's written and the agents that don't need
 *  the account go on. */
export function SessionNotice() {
  const ended = useSyncExternalStore(onAuthChanged, isSessionEnded);

  useEffect(() => {
    const look = () => void getToken().catch(() => undefined);
    const timer = window.setInterval(look, LOOK_EVERY_MS);
    window.addEventListener("focus", look);
    window.addEventListener("online", look);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", look);
      window.removeEventListener("online", look);
    };
  }, []);

  // Mounted anew each time the session ends, so a "Later" of another time doesn't hide this one.
  return ended ? <SignInCard /> : null;
}

function SignInCard() {
  const t = useTranslations().login;
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [other, setOther] = useState<(Extract<SignInAgain, { status: "other" }> & { account: string }) | null>(null);
  const attempt = useRef(0);

  useEffect(() => {
    if (!hidden) return;
    const timer = window.setTimeout(() => setHidden(false), LATER_MS);
    return () => window.clearTimeout(timer);
  }, [hidden]);

  const signIn = async () => {
    const mine = ++attempt.current;
    setBusy(true);
    setError(null);
    setOther(null);
    try {
      const result = await signInAgain();
      if (mine !== attempt.current || result.status === "in") return;
      const account = (await getSession())?.email ?? "";
      if (mine === attempt.current) setOther({ ...result, account });
    } catch (e) {
      if (mine === attempt.current) setError(localizedError(e) || t.signInError);
    } finally {
      if (mine === attempt.current) setBusy(false);
    }
  };

  const cancel = () => {
    attempt.current++;
    setBusy(false);
  };

  const switchAccount = async () => {
    if (!other) return;
    setBusy(true);
    await finishBeforeClose();
    await other.switchAccount();
    reloadApp("account changed");
  };

  if (hidden) return null;
  const text = busy
    ? t.browserHint
    : other
      ? t.otherAccount.replace("{email}", other.email).replace("{account}", other.account)
      : (error ?? t.ended);
  return (
    <TopCard role={busy ? "status" : "alert"}>
      {busy ? (
        <Loader2 className="w-4 h-4 shrink-0 text-accent animate-spin" aria-hidden />
      ) : (
        <LogIn className="w-4 h-4 shrink-0 text-accent" aria-hidden />
      )}
      <span className="max-w-[380px] text-[12px] text-text-200 leading-snug">{text}</span>
      <div className="flex items-center gap-1.5 shrink-0">
        {busy ? (
          !other && (
            <Button variant="ghost" onClick={cancel}>
              {t.cancel}
            </Button>
          )
        ) : (
          <>
            {other ? (
              <Button variant="ghost" onClick={() => void switchAccount()}>
                {t.switchAccount}
              </Button>
            ) : (
              <Button variant="ghost" onClick={() => setHidden(true)}>
                {t.later}
              </Button>
            )}
            <Button onClick={() => void signIn()}>{t.signInAgain}</Button>
          </>
        )}
      </div>
    </TopCard>
  );
}
