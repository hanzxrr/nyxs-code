import { memo } from "react";
import { useTranslations } from "@/lib/i18n";
import { openChatLink } from "@/lib/openExternal";
import { siteName } from "@/lib/rich/links";
import { siteIcon, type SearchLink } from "@/lib/searchLinks";
import { cn } from "@/lib/utils";
import { SiteIcon } from "./rich/SiteIcon";

/** The pages a reply says it used, at its end: each one's icon, title and site. */
export const SourcesList = memo(function SourcesList({ links }: { links: SearchLink[] }) {
  const t = useTranslations().richBlocks;
  return (
    <section className="@container mb-2 mt-4 w-full">
      <h3 className="mb-2 text-[13px] font-medium text-text-400">{t.sources}</h3>
      <ul className={cn("grid gap-1.5", links.length > 1 && "@min-[30rem]:grid-cols-2", links.length > 2 && "@min-[56rem]:grid-cols-3")}>
        {links.map((l) => (
          <li key={l.url} className="min-w-0">
            <a
              href={l.url}
              rel="noreferrer"
              onClick={(e) => {
                e.preventDefault();
                openChatLink(l.url);
              }}
              className="flex items-center gap-2.5 rounded-[8px] border border-bg-300 bg-bg-100 px-3 py-2 transition-colors hover:bg-bg-200"
            >
              <SiteIcon src={siteIcon(l.url)} className="h-4 w-4 shrink-0" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium leading-[18px] text-text-100">{l.title}</span>
                <span className="block truncate text-[12px] leading-4 text-text-400">{siteName(l.url)}</span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
});
