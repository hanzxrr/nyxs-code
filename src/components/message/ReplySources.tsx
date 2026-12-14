import { useTranslations } from "@/lib/i18n";
import { openChatLink } from "@/lib/openExternal";
import { siteName } from "@/lib/rich/links";
import { usePageTitle } from "@/lib/rich/usePageTitle";
import type { SearchLink } from "@/lib/searchLinks";
import { cn } from "@/lib/utils";
import { SiteBadge } from "./SiteBadge";

/** The icons the button shows, one per site. */
const STACKED = 4;

/** The pages a reply used, closed: their icons one over another and how many they are. */
export function SourcesButton({ sources, open, panelId, onToggle }: { sources: SearchLink[]; open: boolean; panelId: string; onToggle: () => void }) {
  const t = useTranslations().richBlocks;
  const sites = sources.filter((s, i) => sources.findIndex((o) => siteName(o.url) === siteName(s.url)) === i).slice(0, STACKED);
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      aria-controls={panelId}
      className="sources-button group/sources ml-0.5 inline-flex h-[26px] items-center gap-2 rounded-[6px] pl-[5px] pr-2 text-[13px] text-text-200 transition-colors"
    >
      <span className="flex">
        {sites.map((s, i) => (
          <SiteBadge key={s.url} url={s.url} className={cn("h-[18px] w-[18px] rounded-full text-[10px] shadow-[0_0_0_2px_var(--bg-0)] transition-[margin] duration-200", i > 0 && "-ml-1.5 group-hover/sources:-ml-[3px]")} />
        ))}
      </span>
      {sources.length === 1 ? t.oneSource : t.manySources.replace("{n}", String(sources.length))}
    </button>
  );
}

function Row({ source: { url, title }, open, marked }: { source: SearchLink; open: boolean; marked: boolean }) {
  const name = usePageTitle(url, title, open);
  return (
    <a
      href={url}
      rel="noreferrer"
      data-marked={marked || undefined}
      onClick={(e) => {
        e.preventDefault();
        openChatLink(url);
      }}
      className="sources-row group/row flex h-8 items-center gap-2.5 rounded-[6px] px-2.5 text-[13.5px] text-text-200"
    >
      <SiteBadge url={url} className="h-5 w-5 rounded-[5px] text-[11px]" />
      <span className="min-w-0 truncate decoration-1 underline-offset-4 group-hover/row:underline group-data-[marked]/row:underline">{name}</span>
      <span className="ml-auto max-w-[45%] shrink-0 truncate pl-5 font-mono text-[12px] text-text-400">{siteName(url)}</span>
    </a>
  );
}

/** The pages, open under the reply's buttons; the ones of the citation under the pointer, marked. */
export function SourcesPanel({ id, sources, open, marked }: { id: string; sources: SearchLink[]; open: boolean; marked: string[] }) {
  return (
    <div id={id} inert={!open} className={cn("grid transition-[grid-template-rows] duration-200 ease-out", open ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}>
      <div className="min-h-0 overflow-hidden">
        <ul className="sources-panel mt-1.5 rounded-[8px] p-1">
          {sources.map((s) => (
            <li key={s.url}>
              <Row source={s} open={open} marked={marked.includes(s.url)} />
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
