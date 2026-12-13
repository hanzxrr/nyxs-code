import { useState, useEffect, useRef } from "react";
import { Check, Loader2 } from "lucide-react";
import { useConfirm } from "@/lib/useConfirm";
import { useTranslations } from "@/lib/i18n";
import { loadGlobalConfig, updateGeneralPreferences, type GeneralPreferences } from "@/lib/globalConfig";
import { WORK_ROLES } from "@/lib/onboarding";
import {
  getMe,
  updateName,
  listSessions,
  finishSession,
  logoutAll,
  deleteAccount,
  getAuthSnapshot,
  AUTH_CHANGED_EVENT,
  type AuthUser,
  type AuthSession,
} from "@/lib/auth";
import { Copy } from "@/components/artifacts/design/claudeIcons";
import { SettingSelect } from "./SettingSelect";
import { PaneGroup, PaneRow, paneButtonClass, paneFieldClass, paneIconButtonClass } from "./settingsControls";
import { PaneIcon } from "./settingsNavIcons";
import { useSaveOnLeave } from "./useSaveOnLeave";
import { UserAvatar } from "./UserAvatar";
import { AvatarPicker } from "./AvatarPicker";
import { photoToAvatar, setChosenAvatar, useChosenAvatar } from "@/lib/userAvatar";
import { reloadApp } from "@/lib/reloadCause";

/** The profile picture, which opens a menu to upload a photo or pick an avatar. On hover it dims
 *  and shows a pencil. */
function AvatarButton({ user, onError }: { user: AuthUser | null; onError: (message: string | null) => void }) {
  const g = useTranslations().settings.generalPage;
  const t = useTranslations().settings.avatarPicker;
  const chosen = useChosenAvatar();
  const [menu, setMenu] = useState(false);
  const [picker, setPicker] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setMenu(false); };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [menu]);

  const upload = async (f: File | undefined) => {
    if (!f) return;
    let photo: string;
    try {
      photo = await photoToAvatar(f);
    } catch {
      onError(t.uploadFailed);
      return;
    }
    await save(photo);
  };
  const save = async (avatar: string) => {
    onError(null);
    try {
      await setChosenAvatar(avatar);
    } catch {
      onError(t.saveFailed);
    }
  };

  const item = "flex h-7 w-full items-center gap-2 whitespace-nowrap rounded-[6px] px-2.5 text-left text-[14px] text-text-100 hover:bg-text-100/[0.07]";
  return (
    <div
      ref={box}
      className="relative"
      onKeyDown={(e) => { if (menu && e.key === "Escape") { e.stopPropagation(); setMenu(false); } }}
    >
      <button
        type="button"
        aria-label={g.avatar}
        aria-haspopup="menu"
        aria-expanded={menu}
        onClick={() => setMenu((m) => !m)}
        className="group relative block rounded-full outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <span className={`block transition-opacity group-hover:opacity-40 group-focus-visible:opacity-40 ${menu ? "opacity-40" : ""}`}>
          <UserAvatar user={user} className="size-[39px] text-[14px]" />
        </span>
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <PaneIcon name="edit" className={`size-5 text-text-100 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 ${menu ? "opacity-100" : "opacity-0"}`} />
        </span>
      </button>
      {menu && (
        <div data-mod-menu role="menu" className="absolute right-0 top-full z-30 mt-1.5 min-w-[156px] rounded-[8px] border border-bg-300 bg-bg-100 p-1.5 shadow-2xl">
          <button type="button" role="menuitem" className={item} onClick={() => { setMenu(false); file.current?.click(); }}>
            <PaneIcon name="image" className="size-5 shrink-0" />
            {t.upload}
          </button>
          <button type="button" role="menuitem" className={item} onClick={() => { setMenu(false); setPicker(true); }}>
            <PaneIcon name="shapes" className="size-5 shrink-0" />
            {t.choose}
          </button>
        </div>
      )}
      <input
        ref={file}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ""; }}
      />
      {picker && (
        <AvatarPicker
          open
          current={chosen}
          onClose={() => setPicker(false)}
          onSave={(id) => { setPicker(false); void save(id); }}
        />
      )}
    </div>
  );
}

function fmtDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

const cell = "h-7 box-content px-3 py-2 border-t border-text-100/[0.07] whitespace-nowrap";

function SessionRow({ session, onFinish }: { session: AuthSession; onFinish: (id: string) => void }) {
  const t = useTranslations().settings.accountPage;
  const [menuOpen, setMenuOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const [menuPos, setMenuPos] = useState<{ top: number; right: number }>({ top: 0, right: 0 });
  const openMenu = () => {
    const r = btnRef.current?.getBoundingClientRect();
    if (r) setMenuPos({ top: r.bottom + 4, right: window.innerWidth - r.right });
    setMenuOpen((o) => !o);
  };
  return (
    <tr className="text-[14px] text-text-100">
      <td className={cell}>
        <span className="inline-flex items-center gap-2">
          {(session.device || t.unknownDevice).replace(/\s*\(.*?\)\s*$/, "")}
          {session.current && (
            <span className="inline-flex h-[22px] items-center rounded-full px-[7px] bg-accent/[0.12] text-[12px] font-medium text-accent">
              {t.current}
            </span>
          )}
        </span>
      </td>
      <td className={`${cell} text-text-300`}>{session.location || "—"}</td>
      <td className={`${cell} pr-0 text-text-300`}>{fmtDate(session.createdAt)}</td>
      <td className={`${cell} pr-0 text-text-300`}>{fmtDate(session.updatedAt)}</td>
      <td className={`${cell} w-[27px] text-right`}>
        <button ref={btnRef} onClick={openMenu} onBlur={() => setTimeout(() => setMenuOpen(false), 150)} className={paneIconButtonClass} aria-label={t.sessionOptions}>
          <PaneIcon name="dots" className="size-5" />
        </button>
        {menuOpen && (
          <div
            data-mod-menu
            className="fixed z-50 min-w-[140px] rounded-[8px] border border-bg-300 bg-bg-100 p-1 shadow-2xl"
            style={{ top: menuPos.top, right: menuPos.right }}
          >
            <button
              onMouseDown={(e) => { e.preventDefault(); setMenuOpen(false); onFinish(session.id); }}
              className="w-full rounded-[6px] px-2.5 py-1 text-left text-[14px] text-danger hover:bg-text-100/[0.06]"
            >
              {t.finish}
            </button>
          </div>
        )}
      </td>
    </tr>
  );
}

/** Profile rows: picture, name, what Nyxs calls you, your work and the organization id. The name
 *  is the account's (signed in only); what Nyxs calls you and your work are kept locally. */
// What the page showed last, so opening it again shows it at once while it refreshes.
let lastPrefs: Pick<GeneralPreferences, "displayName" | "workRole"> | null = null;
let lastAccount: { user: AuthUser | null; sessions: AuthSession[] } | null = null;

export function ProfileRows({ account }: { account: AuthUser | null }) {
  const g = useTranslations().settings.generalPage;
  const t = useTranslations().settings.accountPage;
  const [prefs, setPrefs] = useState<Pick<GeneralPreferences, "displayName" | "workRole">>(() => lastPrefs ?? {});
  // What Nyxs calls you as last saved, to tell whether it is still unsaved when Settings closes.
  const storedName = useRef<string | undefined>(lastPrefs?.displayName);
  const [user, setUser] = useState<AuthUser | null>(account);
  const [fullName, setFullName] = useState(account?.name ?? "");
  const [copied, setCopied] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  // Follow the account once it loads, without an effect.
  const [shownFor, setShownFor] = useState(account);
  if (shownFor !== account) {
    setShownFor(account);
    setUser(account);
    setFullName(account?.name ?? "");
  }

  useEffect(() => {
    void loadGlobalConfig().then((cfg) => {
      lastPrefs = { displayName: cfg.general?.displayName, workRole: cfg.general?.workRole };
      setPrefs(lastPrefs);
      storedName.current = cfg.general?.displayName;
    });
  }, []);

  const saveFullName = async () => {
    const name = fullName.trim();
    if (!user || name === (user.name ?? "")) return;
    try {
      const updated = await updateName(name);
      setUser(updated);
      setFullName(updated.name ?? "");
      void updateGeneralPreferences({ fullName: updated.name ?? "" });
    } catch {
      /* keep the field's value for another try */
    }
  };

  const saveDisplayName = (displayName: string) => {
    storedName.current = displayName;
    lastPrefs = { ...prefs, displayName };
    void updateGeneralPreferences({ displayName });
  };

  // A field still being typed in when Settings closes never loses focus: save it then.
  useSaveOnLeave(() => {
    if ((prefs.displayName ?? "") !== (storedName.current ?? "")) void updateGeneralPreferences({ displayName: prefs.displayName });
    void saveFullName();
  });

  const copyOrg = async () => {
    if (!user?.orgId) return;
    await navigator.clipboard.writeText(user.orgId).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <PaneGroup title={g.profile}>
      <PaneRow label={g.avatar} desc={avatarError ? <span className="text-danger" role="alert">{avatarError}</span> : undefined}>
        <AvatarButton user={user} onError={setAvatarError} />
      </PaneRow>
      {user && (
        <PaneRow label={g.fullName}>
          <input
            type="text"
            aria-label={g.fullName}
            className={paneFieldClass}
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            onBlur={() => void saveFullName()}
          />
        </PaneRow>
      )}
      <PaneRow label={g.displayName}>
        <input
          type="text"
          aria-label={g.displayName}
          className={paneFieldClass}
          value={prefs.displayName ?? ""}
          onChange={(e) => setPrefs((p) => ({ ...p, displayName: e.target.value }))}
          onBlur={(e) => saveDisplayName(e.target.value)}
        />
      </PaneRow>
      <PaneRow label={g.workRole}>
        <SettingSelect<string>
          pane
          ariaLabel={g.workRole}
          value={prefs.workRole ?? ""}
          placeholder={g.workRoleSelect}
          options={WORK_ROLES.map((id) => ({ id, label: g.workRoles[id] }))}
          onChange={(id) => {
            setPrefs((p) => (lastPrefs = { ...p, workRole: id }));
            void updateGeneralPreferences({ workRole: id });
          }}
        />
      </PaneRow>
      {user?.orgId && (
        <PaneRow label={t.orgId}>
          <span className="text-[14px] text-text-300">{user.orgId}</span>
          <button onClick={() => void copyOrg()} className={`${paneIconButtonClass} -ml-1.5`} aria-label={copied ? t.copied : t.copy}>
            {copied ? <Check className="size-4 text-accent" /> : <Copy className="size-4" />}
          </button>
        </PaneRow>
      )}
    </PaneGroup>
  );
}

/** Settings › Account: the profile, where you're signed in, and deleting the account. */
export function AccountSection({ title }: { title: string }) {
  const tr = useTranslations();
  const t = tr.settings.accountPage;
  const [confirm, confirmElement] = useConfirm();
  const [user, setUser] = useState<AuthUser | null>(() => lastAccount?.user ?? null);
  const [sessions, setSessions] = useState<AuthSession[]>(() => lastAccount?.sessions ?? []);
  // Only the first time, with nothing to show yet; afterwards it refreshes behind what it shows.
  const [loading, setLoading] = useState(() => lastAccount === null);
  const [busy, setBusy] = useState<string | null>(null);

  const refreshSessions = () =>
    listSessions()
      .then((s) => {
        setSessions(s);
        if (lastAccount) lastAccount = { ...lastAccount, sessions: s };
      })
      .catch(() => {});

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const [me, sess] = await Promise.all([getMe(), listSessions()]);
        lastAccount = { user: me, sessions: sess };
        if (!alive) return;
        setUser(me);
        setSessions(sess);
      } catch {
        // Signed out, or offline with nothing seen before: the page says so. Offline after a
        // visit, it keeps what it showed.
        if (!getAuthSnapshot() || !lastAccount?.user) {
          lastAccount = { user: null, sessions: [] };
          if (alive) { setUser(null); setSessions([]); }
        }
      } finally {
        if (alive) setLoading(false);
      }
    };
    void load();
    // Signed in again with the page open: it said there was no session.
    const onAuth = () => { if (getAuthSnapshot() && !lastAccount?.user) void load(); };
    window.addEventListener(AUTH_CHANGED_EVENT, onAuth);
    return () => {
      alive = false;
      window.removeEventListener(AUTH_CHANGED_EVENT, onAuth);
    };
  }, []);

  const handleLogoutAll = async () => {
    const ok = await confirm({
      title: t.signOutAllRow,
      message: t.confirmLogoutAll,
      confirmLabel: t.signOut,
      cancelLabel: tr.modals.cancel,
    });
    if (!ok) return;
    setBusy("logout");
    try {
      await logoutAll(true);
      await refreshSessions();
    } finally {
      setBusy(null);
    }
  };

  const handleDelete = async () => {
    const ok = await confirm({
      title: t.deleteAccount,
      message: t.confirmDelete,
      confirmLabel: t.deleteAccount,
      cancelLabel: tr.modals.cancel,
      danger: true,
    });
    if (!ok) return;
    setBusy("delete");
    try {
      await deleteAccount();
      reloadApp("account changed");
    } catch {
      setBusy(null);
    }
  };

  const handleFinish = async (id: string) => {
    const wasCurrent = sessions.find((s) => s.id === id)?.current;
    try {
      await finishSession(id);
      if (wasCurrent) reloadApp("account changed");
      else void refreshSessions();
    } catch {
      /* the row stays; trying again is possible */
    }
  };

  return (
    <div>
      {/* The pane names its page in the menu, not over the content. */}
      <h2 className="sr-only">{title}</h2>
      {loading ? (
        <Loader2 className="size-5 text-text-400 animate-spin" />
      ) : (
        <>
          <ProfileRows account={user} />
          {!user ? (
            <p className="text-[14px] text-text-300">{t.notLoggedIn}</p>
          ) : (
            <>
              <PaneGroup
                title={t.activeSessions}
                action={
                  <button onClick={() => void handleLogoutAll()} disabled={busy === "logout"} className={paneButtonClass}>
                    {t.signOutAllRow}
                  </button>
                }
              >
                {sessions.length === 0 ? (
                  <p className="py-3 text-[14px] text-text-300">{t.noActiveSessions}</p>
                ) : (
                  <div className="overflow-x-auto pt-3">
                    <table className="w-full text-left">
                      <thead>
                        <tr className="text-[13px] leading-[17px] font-medium text-text-300">
                          <th className="px-3 pt-0.5 pb-[5.5px] font-medium">{t.colDevice}</th>
                          <th className="px-3 pt-0.5 pb-[5.5px] font-medium">{t.colLocation}</th>
                          <th className="pl-3 pt-0.5 pb-[5.5px] font-medium">{t.colCreated}</th>
                          <th className="pl-3 pt-0.5 pb-[5.5px] font-medium">{t.colUpdated}</th>
                          <th className="w-[27px]" />
                        </tr>
                      </thead>
                      <tbody>
                        {sessions.map((s) => (
                          <SessionRow key={s.id} session={s} onFinish={(id) => void handleFinish(id)} />
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </PaneGroup>
              <PaneGroup title={t.deleteAccount}>
                <div className="flex items-center justify-between gap-6 py-3">
                  <p className="min-w-0 flex-1 text-[14px] leading-5 text-text-300">{t.deleteRow}</p>
                  <button onClick={() => void handleDelete()} disabled={busy === "delete"} className={paneButtonClass}>
                    {t.deleteAccount}
                  </button>
                </div>
              </PaneGroup>
            </>
          )}
        </>
      )}
      {confirmElement}
    </div>
  );
}
