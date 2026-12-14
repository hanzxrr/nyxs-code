import { openChatLink } from "@/lib/openExternal";
import { siteName } from "@/lib/rich/links";
import { siteIcon, type SearchLink } from "@/lib/searchLinks";
import { SiteIcon } from "./rich/SiteIcon";

/** The pages a web search found, under its row: each one's icon, title and site. */
export function SearchResults({ links }: { links: SearchLink[] }) {
  return (
    <ul className="ml-[7px] mt-1 max-h-72 overflow-y-auto border-l border-bg-300 pl-2 custom-scrollbar">
      {links.map((l) => (
        <li key={l.url}>
          <a
            href={l.url}
            rel="noreferrer"
            onClick={(e) => {
              e.preventDefault();
              openChatLink(l.url);
            }}
            className="flex min-w-0 items-center gap-2 rounded-[6px] px-1.5 py-1 text-[12.5px] leading-4 transition-colors hover:bg-bg-200"
          >
            <SiteIcon src={siteIcon(l.url)} className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate text-text-200">{l.title}</span>
            <span className="max-w-[40%] shrink-0 truncate text-text-500">{siteName(l.url)}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}
