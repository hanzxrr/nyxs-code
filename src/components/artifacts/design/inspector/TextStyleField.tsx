import { useContext, useState } from "react";
import { useTranslations } from "@/lib/i18n";
import { DesignTypeStyles, matchingStyle, type TypeStyle } from "@/lib/artifacts/design/designColors";
import { CaseSensitive } from "@/components/artifacts/design/claudeIcons";
import { ChevronDown } from "@/components/artifacts/design/claudeIconsBasic";
import { cn } from "@/lib/utils";
import { CascadeMenu, MenuItem, type MenuAnchor } from "../../CascadeMenu";
import { INPUT } from "./fields";

/** A type style's name: "Heading 2", "Body"… */
function styleName(s: TypeStyle, t: Record<string, string>): string {
  const h = /^heading(\d)$/.exec(s.kind);
  return h ? t.headingN.replace("{n}", h[1]) : (t[`style_${s.kind}`] ?? s.kind);
}

/** "16/24 Regular": size, line height and weight. */
function styleDetail(s: TypeStyle, t: Record<string, string>): string {
  const size = Math.round(parseFloat(s.fontSize));
  const lh = parseFloat(s.lineHeight);
  const w = Math.round((Number(s.fontWeight) || 400) / 100) * 100;
  return `${size}/${Number.isFinite(lh) ? Math.round(lh) : "auto"} ${t[`weight${w}`] ?? w}${s.fontStyle === "italic" ? ` ${t.italicFace.toLowerCase()}` : ""}`;
}

/** A text's style: the design's own type styles (its headings,
 *  body, buttons, links…), searchable, each with its size and weight; "Custom" when the text
 *  matches none. Picking one sets its type on the text. */
export function TextStyleField({ c, onPick }: { c: Record<string, string>; onPick: (s: TypeStyle) => void }) {
  const t = useTranslations().design as unknown as Record<string, string>;
  const styles = useContext(DesignTypeStyles);
  const [menu, setMenu] = useState<MenuAnchor | null>(null);
  const [query, setQuery] = useState("");
  const current = matchingStyle(styles, c);
  const q = query.trim().toLowerCase();
  const shown = styles.filter((s) => !q || styleName(s, t).toLowerCase().includes(q));
  if (!styles.length) {
    return (
      <button type="button" disabled aria-label={t.textStyle} className={cn(INPUT, "text-left text-text-400")}>
        {t.noTypeStyles}
      </button>
    );
  }
  return (
    <>
      <button
        type="button"
        data-menu-trigger
        aria-label={t.textStyle}
        onClick={(e) => {
          setQuery("");
          setMenu(menu ? null : { rect: e.currentTarget.getBoundingClientRect(), align: "start" });
        }}
        className={cn(INPUT, "flex items-center gap-1.5 text-left")}
      >
        {current && <CaseSensitive className="h-3.5 w-3.5 shrink-0 text-text-300" />}
        <span className="flex-1 truncate">{current ? styleName(current, t) : t.customStyle}</span>
        <ChevronDown className="h-3 w-3 shrink-0 text-text-400" />
      </button>
      {menu && (
        <CascadeMenu anchor={menu} width={260} onClose={() => setMenu(null)} label={t.textStyle}>
          <input
            autoFocus
            value={query}
            placeholder={t.searchStyles}
            aria-label={t.searchStyles}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter" && shown[0]) {
                onPick(shown[0]);
                setMenu(null);
              }
              if (e.key === "Escape") setMenu(null);
            }}
            className="mb-1 h-7 w-full rounded-[6px] border border-bg-300 bg-bg-0 px-2 text-[12px] text-text-100 outline-none focus:border-accent"
          />
          <div className="max-h-72 overflow-y-auto custom-scrollbar">
            {shown.map((s) => (
              <MenuItem
                key={s.kind}
                label={styleName(s, t)}
                hint={styleDetail(s, t)}
                checked={s === current}
                onSelect={() => {
                  onPick(s);
                  setMenu(null);
                }}
              />
            ))}
            {!shown.length && <p className="px-2 py-2 text-[12px] text-text-400">{t.noStyleMatches}</p>}
          </div>
        </CascadeMenu>
      )}
    </>
  );
}
