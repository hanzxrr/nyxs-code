import { useEffect, useState } from "react";
import { pageInfo } from "@/lib/rich/pageInfo";
import { shortSite } from "@/lib/rich/sources";
import { siteIcon } from "@/lib/searchLinks";
import { cn } from "@/lib/utils";

/** Behind the initial of a site without an icon: one of these, always the same for each site. */
const COLORS = ["#d9622b", "#1d7a5f", "#2f6fc4", "#8a4fbf", "#c2417c", "#a8760f", "#3f7d2c", "#4b5a70"];

/** The icon each site turned out to have, so the next badge of it doesn't try again. */
const known = new Map<string, string | null>();

/** A site's icon, or its initial on a colour when it has none. `className` gives its size and shape. */
export function SiteBadge({ url, className }: { url: string; className: string }) {
  const host = new URL(url).host;
  const usual = siteIcon(url);
  // Undefined until the usual address fails; then the one its page names, or null.
  const [own, setOwn] = useState<string | null | undefined>(() => known.get(host));
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!failed || own !== undefined) return;
    let alive = true;
    void pageInfo(url).then(({ icon }) => {
      const found = icon && icon !== usual ? icon : null;
      known.set(host, found);
      if (alive) setOwn(found);
    });
    return () => {
      alive = false;
    };
  }, [failed, own, url, usual, host]);
  const src = own === undefined ? (failed ? undefined : usual) : (own ?? undefined);
  if (src) {
    return (
      <span className={cn("grid shrink-0 place-items-center overflow-hidden bg-white p-px", className)}>
        <img
          src={src}
          alt=""
          referrerPolicy="no-referrer"
          onError={() => {
            if (own) {
              known.set(host, null);
              setOwn(null);
            } else setFailed(true);
          }}
          className="h-full w-full object-contain"
        />
      </span>
    );
  }
  const name = shortSite(url);
  const color = COLORS[[...name].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % COLORS.length];
  return (
    <span aria-hidden className={cn("grid shrink-0 place-items-center overflow-hidden font-semibold uppercase leading-none text-white", className)} style={{ backgroundColor: color }}>
      {name[0]}
    </span>
  );
}
