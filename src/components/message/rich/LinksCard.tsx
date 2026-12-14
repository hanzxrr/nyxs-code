import { memo, useEffect, useMemo, useState } from "react";
import { ClaudeIcon } from "@/components/ui/ClaudeIcon";
import { useTranslations } from "@/lib/i18n";
import { openChatLink } from "@/lib/openExternal";
import { parseLinks, siteName, type LinkCard, type PageInfo } from "@/lib/rich/links";
import { pageInfo } from "@/lib/rich/pageInfo";
import { cn } from "@/lib/utils";
import { CodeBlock } from "../markdown";
import { Drawing } from "./Drawing";

/** A site's icon, or a globe when it has none that loads. */
function SiteIcon({ src, className }: { src?: string; className: string }) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) return <ClaudeIcon name="Globe" className={cn("text-text-400", className)} />;
  return <img src={src} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} className={cn("rounded-[3px] object-contain", className)} />;
}

function Preview({ link }: { link: LinkCard }) {
  // Null while the page is being read.
  const [page, setPage] = useState<PageInfo | null>(null);
  const [shown, setShown] = useState(false);
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    let alive = true;
    void pageInfo(link.url).then((p) => alive && setPage(p));
    return () => {
      alive = false;
    };
  }, [link.url]);

  const image = broken ? undefined : page?.image;
  const site = siteName(link.url);
  const title = link.title ?? page?.title ?? site;
  const text = link.text ?? page?.text;
  return (
    <a
      href={link.url}
      rel="noreferrer"
      onClick={(e) => {
        e.preventDefault();
        openChatLink(link.url);
      }}
      className="group/link flex min-h-[100px] items-center gap-3.5 p-1.5 rounded-[8px] border border-bg-300 bg-bg-100 transition-colors hover:bg-bg-200"
    >
      {/* The picture's place is there from the start, so the text doesn't move when it arrives. Its
          shape is the one sites make these pictures in, so their words aren't cut. */}
      <span className={cn("relative grid aspect-square w-[88px] shrink-0 place-items-center overflow-hidden rounded-[6px] bg-bg-200 @min-[30rem]:aspect-[1.91/1] @min-[30rem]:w-[184px]", !page && "animate-pulse")}>
        {page && !image && <SiteIcon src={page.icon} className="h-7 w-7" />}
        {image && (
          <img
            src={image}
            alt=""
            referrerPolicy="no-referrer"
            onLoad={() => setShown(true)}
            onError={() => setBroken(true)}
            className={cn("absolute inset-0 h-full w-full object-cover transition-opacity duration-300", shown ? "opacity-100" : "opacity-0")}
          />
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1 py-1 pr-2">
        <span className="line-clamp-2 text-[14px] font-medium leading-5 text-text-100 underline-offset-2 group-hover/link:underline">{title}</span>
        {text && <span className="line-clamp-2 text-[13px] leading-[18px] text-text-300">{text}</span>}
        <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[12px] leading-4 text-text-400">
          <SiteIcon src={page?.icon} className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{site}</span>
        </span>
      </span>
    </a>
  );
}

/** A ```links block: pages worth opening, each with its picture, its title and its site. */
export const LinksCard = memo(function LinksCard({ source, closed }: { source: string; closed: boolean }) {
  const t = useTranslations().richBlocks;
  const links = useMemo(() => (closed ? parseLinks(source) : null), [source, closed]);
  if (!closed) return <Drawing label={t.drawing} />;
  if (!links) return <CodeBlock lang="json" content={source} />;
  return (
    <div className="@container my-3 flex w-[40rem] max-w-full flex-col gap-2">
      {links.map((l) => (
        <Preview key={l.url} link={l} />
      ))}
    </div>
  );
});
