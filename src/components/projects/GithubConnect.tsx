import { useEffect, useState } from "react";
import { Loader2, Lock, Search, X } from "lucide-react";
import { GithubMark } from "@/components/customize/logos";
import { Button } from "@/components/ui/button";
import { useTranslations } from "@/lib/i18n";
import { accountKey } from "@/lib/accountScope";
import { cn } from "@/lib/utils";
import { connectGithub, listGithubRepos, searchGithubRepos, useGithubStatus, type GithubRepo } from "@/lib/githubAuth";

const DISMISS_KEY = "nyxs.github.connectDismissed";

/** Claude's "Connect GitHub so Claude can use your repositories" row, under a project's context.
 *  Connecting signs the GitHub connector in (the browser opens GitHub, as Connect does on the
 *  Connectors page). Gone once connected, or for good with its X (`always`: in Settings, kept). */
export function ConnectGithubRow({ always = false }: { always?: boolean }) {
  const t = useTranslations().github;
  const status = useGithubStatus();
  const [dismissed, setDismissed] = useState(() => !always && localStorage.getItem(accountKey(DISMISS_KEY)) === "1");
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState("");
  if (dismissed || status.state !== "disconnected") return null;

  const connect = async () => {
    setError("");
    setWaiting(true);
    // A second press starts over: the sign-in still open is called off, as on the Connectors page.
    const failed = await connectGithub(t.notConfigured).catch((e: unknown) => (e instanceof Error ? e.message : String(e)));
    setWaiting(false);
    if (failed) setError(failed);
  };

  return (
    <div className="border-t border-bg-300 bg-bg-200/50 px-3 py-2.5">
      <div className="flex items-center gap-2.5">
        <GithubMark className="h-4 w-4 shrink-0 text-text-300" />
        <span className="min-w-0 flex-1 text-[13px] leading-snug text-text-200">
          {waiting ? (
            <span className="flex items-center gap-1.5 text-text-300">
              <Loader2 className="h-3 w-3 animate-spin" />
              {t.waiting}
            </span>
          ) : (
            t.connectPrompt
          )}
        </span>
        <Button variant="secondary" className="h-7 px-2.5 text-[13px]" onClick={() => void connect()}>{t.connect}</Button>
        {!always && (
          <button
            type="button"
            aria-label={t.dismiss}
            onClick={() => {
              localStorage.setItem(accountKey(DISMISS_KEY), "1");
              setDismissed(true);
            }}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-text-400 hover:bg-bg-300 hover:text-text-100"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
      {error && <p role="alert" className="mt-1 pl-[26px] text-[12px] text-red-400">{error}</p>}
    </div>
  );
}

/** Claude's "Add a repository" once GitHub is connected: a search over the user's repositories,
 *  most recently updated first, that searches GitHub past the first hundred. */
export function GithubRepoPicker({ taken, onPick, onClose, onPasteUrl }: { taken: Set<string>; onPick: (repo: GithubRepo) => void; onClose: () => void; onPasteUrl: () => void }) {
  const t = useTranslations().github;
  const [query, setQuery] = useState("");
  const [list, setList] = useState<{ repos: GithubRepo[]; partial: boolean } | null>(null);
  const [found, setFound] = useState<GithubRepo[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    void listGithubRepos()
      .then((r) => { if (alive) setList(r); })
      .catch((e) => { if (alive) setError(t.failed.replace("{error}", e instanceof Error ? e.message : String(e))); });
    return () => { alive = false; };
  }, [t]);

  const q = query.trim().toLowerCase();
  // Past the first page, GitHub's search finds the rest (after a pause in the typing).
  useEffect(() => {
    if (!q || !list?.partial) return;
    let alive = true;
    const timer = setTimeout(() => {
      void searchGithubRepos(q).then((r) => { if (alive) setFound(r); }).catch(() => undefined);
    }, 300);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [q, list?.partial]);

  const local = (list?.repos ?? []).filter((r) => !q || r.fullName.toLowerCase().includes(q));
  // A search for an earlier query, or with everything already listed, doesn't count.
  const searched = q && list?.partial ? (found ?? []) : [];
  const merged = [...local, ...searched.filter((r) => !local.some((l) => l.fullName === r.fullName))].filter((r) => !taken.has(r.fullName.toLowerCase()));

  return (
    <div className="py-1.5">
      <div className="flex h-8 items-center gap-2 rounded-[6px] border border-accent bg-bg-0 px-2">
        <Search className="h-4 w-4 shrink-0 text-text-400" />
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              onClose();
            }
            if (e.key === "Enter" && merged[0]) onPick(merged[0]);
          }}
          placeholder={t.searchRepos}
          aria-label={t.searchRepos}
          spellCheck={false}
          className="min-w-0 flex-1 bg-transparent text-[13px] text-text-100 placeholder:text-text-400 outline-none"
        />
        <button type="button" onClick={onPasteUrl} className="shrink-0 rounded-[6px] px-1.5 py-0.5 text-[12px] text-text-400 hover:bg-bg-200 hover:text-text-100">
          {t.pasteUrl}
        </button>
      </div>
      <div role="listbox" aria-label={t.searchRepos} className="mt-1 max-h-[180px] overflow-y-auto custom-scrollbar">
        {!list && !error && (
          <p className="flex items-center gap-1.5 px-1 py-1.5 text-[12px] text-text-400">
            <Loader2 className="h-3 w-3 animate-spin" />
            {t.loading}
          </p>
        )}
        {merged.map((r) => (
          <button
            key={r.fullName}
            type="button"
            role="option"
            aria-selected={false}
            onClick={() => onPick(r)}
            className="flex w-full items-center gap-2 rounded-[6px] px-1.5 py-1.5 text-left text-[13px] text-text-100 hover:bg-bg-200"
          >
            <GithubMark className="h-3.5 w-3.5 shrink-0 text-text-400" />
            <span className="min-w-0 flex-1 truncate">{r.fullName}</span>
            {r.private && <Lock aria-label={t.private} className="h-3 w-3 shrink-0 text-text-400" />}
          </button>
        ))}
        {list && !merged.length && <p className="px-1 py-1.5 text-[12px] text-text-400">{t.noRepos}</p>}
        {list?.partial && !q && <p className={cn("px-1 pt-1.5 text-[12px] text-text-400")}>{t.reposPartial}</p>}
        {error && <p role="alert" className="px-1 py-1.5 text-[12px] text-red-400">{error}</p>}
      </div>
    </div>
  );
}
