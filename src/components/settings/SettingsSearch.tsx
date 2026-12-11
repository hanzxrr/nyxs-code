import { useId, useMemo, useState, type KeyboardEvent } from "react";
import { useTranslations } from "@/lib/i18n";
import { Search } from "@/components/artifacts/design/claudeIcons";
import { SettingsNavIcon } from "./settingsNavIcons";
import { searchOptions, searchSettings, type Highlighted, type SettingsSearchOption } from "./settingsSearchIndex";
import { type SectionId } from "./settingsNav";

/** A text with the part that matched the query in the accent colour. */
function Marked({ value }: { value: Highlighted }) {
  if (!value.match) return <span>{value.text}</span>;
  const [a, b] = value.match;
  return (
    <>
      {a > 0 && <span>{value.text.slice(0, a)}</span>}
      <span className="text-accent">{value.text.slice(a, b)}</span>
      {b < value.text.length && <span>{value.text.slice(b)}</span>}
    </>
  );
}

/** The search box over the Settings menu. Typing lists the pages and rows that match, grouped by
 *  page, in a panel under the box; ↑ ↓ move through them, Enter or a click opens one, Escape
 *  clears the box (and, when it's already empty, closes Settings as usual). */
export function SettingsSearch({ onPick }: { onPick: (section: SectionId, row?: string, near?: string) => void }) {
  const tr = useTranslations();
  const t = tr.settings;
  const [query, setQuery] = useState("");
  // Hidden once the focus leaves the box; typing (or coming back to it) shows the results again.
  const [hidden, setHidden] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();

  const options = useMemo(() => searchOptions(searchSettings(query, tr)), [query, tr]);
  const open = !hidden && query.trim().length > 0;
  const current = Math.min(active, Math.max(0, options.length - 1));
  const optionId = (i: number) => `${listId}-${i}`;

  const pick = (o: SettingsSearchOption) => {
    setQuery("");
    setActive(0);
    onPick(o.section, o.kind === "row" ? o.label.text : undefined, o.kind === "row" ? o.near : undefined);
  };

  const move = (to: number) => {
    if (options.length === 0) return;
    const next = (to + options.length) % options.length;
    setActive(next);
    document.getElementById(optionId(next))?.scrollIntoView?.({ block: "nearest" });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      // An empty box lets Escape close Settings; otherwise it only clears the search.
      if (!query) return;
      e.preventDefault();
      setQuery("");
      setActive(0);
      return;
    }
    if (!open) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      move(current + 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      move(current - 1);
    } else if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      const o = options[current];
      if (o) pick(o);
    }
  };

  return (
    <div className="relative px-4 pt-3 pb-1">
      <label className="flex h-[27px] items-center gap-2 rounded-[8px] px-2 bg-text-100/[0.05] ring-1 ring-inset ring-text-100/[0.08] focus-within:ring-accent transition-shadow">
        <Search className="w-4 h-4 shrink-0 text-text-400" />
        <input
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
            setHidden(false);
          }}
          onFocus={() => setHidden(false)}
          onBlur={() => setHidden(true)}
          onKeyDown={onKeyDown}
          placeholder={t.searchSettings}
          aria-label={t.searchSettingsLabel}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-activedescendant={open && options.length > 0 ? optionId(current) : undefined}
          spellCheck={false}
          className="min-w-0 flex-1 bg-transparent text-[14px] text-text-100 placeholder:text-text-400 outline-none"
        />
      </label>

      {open && (
        <div
          role="dialog"
          aria-label={t.searchSettingsResults}
          className="absolute left-4 top-[calc(100%+4px)] z-30 w-[280px] rounded-[8px] border border-bg-300 bg-bg-100 shadow-2xl"
        >
          <p role="status" className="sr-only">{options.length === 0 ? t.noMatchingSettings : ""}</p>
          {options.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-3 py-6 text-center text-text-300">
              <Search className="size-7" aria-hidden />
              <span className="text-[14px]">{t.noMatchingSettings}</span>
            </div>
          ) : (
            <div
              id={listId}
              role="listbox"
              aria-label={t.searchSettingsResults}
              className="max-h-[320px] overflow-y-auto custom-scrollbar p-1"
            >
              {options.map((o, i) => {
                const on = i === current;
                const rowLabel = o.kind === "row" && !o.single
                  ? t.settingInPage.replace("{setting}", o.label.text).replace("{location}", o.page.text)
                  : undefined;
                return (
                  <button
                    key={`${o.section}-${o.kind}-${o.kind === "row" ? o.label.text : ""}`}
                    id={optionId(i)}
                    type="button"
                    tabIndex={-1}
                    role="option"
                    aria-selected={on}
                    aria-label={rowLabel}
                    // Keeps the focus in the box, so the keys still move through the list.
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseMove={() => !on && setActive(i)}
                    onClick={() => pick(o)}
                    className={`flex w-full items-center rounded-[6px] px-1 py-1.5 text-left text-[14px] leading-5 text-text-100 ${on ? "bg-text-100/[0.07]" : ""}`}
                  >
                    {o.kind === "row" && !o.single ? (
                      <span className="min-w-0 flex-1 truncate pl-7"><Marked value={o.label} /></span>
                    ) : (
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="flex items-center gap-2">
                          <SettingsNavIcon section={o.section} className="size-5 shrink-0" />
                          <span className="min-w-0 flex-1 truncate"><Marked value={o.page} /></span>
                        </span>
                        {o.kind === "row" && (
                          <span className="truncate pl-7 text-[12px] leading-4 text-text-300"><Marked value={o.label} /></span>
                        )}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
