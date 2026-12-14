import { useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowUpRight } from "lucide-react";
import { openChatLink } from "@/lib/openExternal";
import { siteName, webAddress } from "@/lib/rich/links";
import { shortSite } from "@/lib/rich/sources";
import { usePageTitle } from "@/lib/rich/usePageTitle";
import { ReplySourcesContext } from "./replySourcesContext";
import { SiteBadge } from "./SiteBadge";

const CARD_WIDTH = 320;
const EDGE = 12;
/** Time to bring the pointer from the citation to its card. */
const LEAVE_MS = 120;

const open = (url: string) => (e: { preventDefault: () => void }) => {
  e.preventDefault();
  openChatLink(url);
};

/** A page in a citation's card, with the title the reply gave it or the page's own. */
function Page({ url, title }: { url: string; title?: string }) {
  const name = usePageTitle(url, title);
  return (
    <a href={url} rel="noreferrer" tabIndex={-1} onClick={open(url)} className="block rounded-[5px] px-2.5 py-2 transition-colors hover:bg-bg-200">
      <span className="line-clamp-2 text-[14px] font-medium leading-5 text-text-100">{name}</span>
      <span className="mt-[3px] flex items-center gap-1.5 text-[12.5px] leading-[18px] text-text-400">
        <SiteBadge url={url} className="h-3.5 w-3.5 rounded-full text-[8.5px]" />
        <span className="truncate">{siteName(url)}</span>
      </span>
    </a>
  );
}

/** The pages of one site a sentence comes from: its icon and name, with a card over it. */
function Cite({ urls }: { urls: string[] }) {
  const { sources, mark } = useContext(ReplySourcesContext);
  const chip = useRef<HTMLAnchorElement>(null);
  const leaving = useRef(0);
  const [at, setAt] = useState<{ left: number; top?: number; bottom?: number } | null>(null);
  useEffect(() => () => window.clearTimeout(leaving.current), []);
  // The card stays where it opened, so it goes when the chat moves under it.
  useEffect(() => {
    if (!at) return;
    const close = () => setAt(null);
    window.addEventListener("scroll", close, true);
    return () => window.removeEventListener("scroll", close, true);
  }, [at]);

  const show = () => {
    window.clearTimeout(leaving.current);
    mark(urls);
    const r = chip.current?.getBoundingClientRect();
    if (!r || at) return;
    const left = Math.max(EDGE, Math.min(r.left - EDGE, window.innerWidth - CARD_WIDTH - EDGE));
    const room = 64 + urls.length * 60;
    setAt(r.top > room ? { left, bottom: window.innerHeight - r.top + 8 } : { left, top: r.bottom + 8 });
  };
  const hide = () => {
    mark([]);
    window.clearTimeout(leaving.current);
    leaving.current = window.setTimeout(() => setAt(null), LEAVE_MS);
  };
  const titleOf = (url: string) => sources.find((s) => s.url === url)?.title || undefined;
  return (
    <>
      <a
        ref={chip}
        href={urls[0]}
        rel="noreferrer"
        data-cite
        aria-label={urls.map((u) => titleOf(u) ?? siteName(u)).join(", ")}
        onClick={open(urls[0])}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
        className="group/cite relative -top-px mx-px inline-flex h-5 items-center gap-[5px] overflow-hidden whitespace-nowrap rounded-[6px] bg-bg-200 pl-1 pr-2 align-middle transition-colors hover:bg-[color:var(--cite-on)] focus-visible:bg-[color:var(--cite-on)]"
      >
        <SiteBadge url={urls[0]} className="h-3.5 w-3.5 rounded-full text-[8.5px]" />
        <span className="text-[12px] leading-5 text-text-300 transition-colors group-hover/cite:text-[color:var(--link)]">
          {shortSite(urls[0])}
          {urls.length > 1 && <span className="ml-[3px] text-[11px] opacity-75">+{urls.length - 1}</span>}
        </span>
        <span
          aria-hidden
          className="absolute inset-y-0 right-0 flex w-8 items-center justify-end bg-[linear-gradient(90deg,transparent,var(--cite-on)_48%)] pr-[5px] text-[color:var(--link)] opacity-0 transition-opacity group-hover/cite:opacity-100 group-focus-visible/cite:opacity-100"
        >
          <ArrowUpRight className="h-[13px] w-[13px]" />
        </span>
      </a>
      {at &&
        createPortal(
          <div
            role="tooltip"
            onMouseEnter={show}
            onMouseLeave={hide}
            style={{ ...at, width: CARD_WIDTH }}
            className="fixed z-[60] max-w-[calc(100vw-24px)] animate-fade-in divide-y divide-bg-300 rounded-[8px] border border-bg-300 bg-bg-100 p-[5px] shadow-[0_10px_28px_rgb(0_0_0/0.13),0_2px_6px_rgb(0_0_0/0.06)]"
          >
            {urls.map((u) => (
              <Page key={u} url={u} title={titleOf(u)} />
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}

/** The citations after a sentence, those of the same site together. */
export function Cites({ urls }: { urls: string[] }) {
  const sites = new Map<string, string[]>();
  for (const raw of urls) {
    const url = webAddress(raw);
    if (!url) continue;
    const site = siteName(url);
    const pages = sites.get(site) ?? [];
    if (!pages.includes(url)) sites.set(site, [...pages, url]);
  }
  return [...sites].map(([site, pages]) => <Cite key={site} urls={pages} />);
}
