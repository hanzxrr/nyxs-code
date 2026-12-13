import { useEffect, useState, type ReactNode } from "react";
import { getSession, isSessionEnded, type AuthUser } from "@/lib/auth";
import { reportDevice } from "@/lib/telemetry";
import { LoginScreen } from "./LoginScreen";
import { reloadApp } from "@/lib/reloadCause";

type AuthState =
  | { status: "checking" }
  | { status: "out" }
  | { status: "in"; user: AuthUser };

/** The dev server opened in a browser tab (Chrome, or Nyxs' own browser, whose tabs get Tauri's
 *  bridge but none of the app's commands) can't sign in: the sign-in needs the backend. There
 *  the UI shows without an account. Never in a build: `DEV` is false and this code is dropped. */
function devBrowserTab(): boolean {
  if (!import.meta.env.DEV) return false;
  const internals = (window as { __TAURI_INTERNALS__?: { metadata?: { currentWebview?: { label?: string } } } }).__TAURI_INTERNALS__;
  if (!internals) return true;
  const label = internals.metadata?.currentWebview?.label;
  return label !== "main";
}

const DEV_USER: AuthUser = { id: 0, email: "dev@localhost", name: "Dev" };

export function AuthGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>(() => (devBrowserTab() ? { status: "in", user: DEV_USER } : { status: "checking" }));

  useEffect(() => {
    if (devBrowserTab()) return;
    let alive = true;
    getSession().then((user) => {
      if (!alive) return;
      // Revoked or expired since the last time: nothing is open yet, so it's the sign-in screen.
      // Once inside, SessionNotice asks without closing anything.
      const signedIn = user && !isSessionEnded();
      setState(signedIn ? { status: "in", user } : { status: "out" });
      if (signedIn) void reportDevice();
    });
    return () => {
      alive = false;
    };
  }, []);

  if (state.status === "checking") return null;
  if (state.status === "out") {
    return <LoginScreen onSignedIn={() => reloadApp("signed in")} />;
  }
  return <>{children}</>;
}

export default AuthGate;
