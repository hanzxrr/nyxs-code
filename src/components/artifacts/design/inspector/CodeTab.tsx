import { useRef, useState } from "react";
import { Plus } from "@/components/artifacts/design/claudeIcons";
import type { ElementInfo } from "@/lib/artifacts/design/boardBridge";
import { codeOf, codeOwnsAttr, parseCode } from "@/lib/artifacts/design/code";
import type { Commands } from "../commands";
import { EmptyHint } from "./fields";

/** The Code tab: the element's tag and its CSS and attributes in a field that
 *  applies as you type (220 ms after), with its error shown after 2 s; what it inherits below,
 *  each with a "+" to set it on the element. */
export function CodeTab({ el, cmd, t }: { el: ElementInfo | null; cmd: Commands; t: Record<string, string> }) {
  const [text, setText] = useState(el ? codeOf(el) : "");
  const [focused, setFocused] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const errTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shown = focused ? text : el ? codeOf(el) : "";
  if (!el) return <EmptyHint hint={t.codeEmpty} />;
  const apply = (value: string) => {
    const r = parseCode(value, el.tag);
    if (errTimer.current) clearTimeout(errTimer.current);
    if ("error" in r) {
      const why = (t[`code_${r.error}`] ?? r.error).replace("{name}", r.name ?? "");
      errTimer.current = setTimeout(() => setError(t.codeLine.replace("{line}", String(r.line)).replace("{error}", why)), 2000);
      return;
    }
    setError(null);
    void cmd.elAction("inline", r.css);
    const before = el.attrs;
    for (const [k, v] of Object.entries(r.attrs)) if (before[k] !== v) void cmd.elAction("attr", { name: k, value: v });
    for (const k of Object.keys(before)) if (!(k in r.attrs) && codeOwnsAttr(k)) void cmd.elAction("attr", { name: k, value: "" });
  };
  const inherited = el.inherited;
  return (
    <div className="flex flex-col gap-2 p-3" data-testid="dc-code-pane">
      <p className="font-mono text-[11px] text-text-300">
        &lt;{el.tag}&gt; <span className="font-sans text-text-400">{el.text}</span>
      </p>
      <textarea
        aria-label={t.cssAndAttributes}
        value={shown}
        spellCheck={false}
        // A locked element shows its code but can't be changed here.
        readOnly={el.locked}
        placeholder={el.locked ? t.codeNothingSet : t.codePlaceholder}
        onFocus={() => {
          setText(codeOf(el));
          setFocused(true);
        }}
        onBlur={() => {
          setFocused(false);
          if (timer.current) clearTimeout(timer.current);
          apply(text);
        }}
        onChange={(e) => {
          const v = e.target.value;
          setText(v);
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => apply(v), 220);
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") (e.currentTarget as HTMLTextAreaElement).blur();
        }}
        rows={Math.max(6, shown.split("\n").length + 1)}
        className="w-full resize-none rounded-[6px] border border-bg-300 bg-bg-200 p-2 font-mono text-[12px] leading-[18px] text-text-100 outline-none focus:border-accent"
      />
      {error && (
        <p className="text-[12px] text-red-400" data-testid="dc-code-error">
          {error}
        </p>
      )}
      {inherited && (
        <div data-testid="dc-code-inherited">
          <div className="mb-1 flex items-center gap-1">
            <p className="min-w-0 flex-1 text-[11px] text-text-400">{t.fromSource.replace("{source}", `<${inherited.tag}>`)}</p>
            <button
              type="button"
              aria-label={t.selectSource.replace("{source}", `<${inherited.tag}>`)}
              data-tooltip={t.selectSource.replace("{source}", `<${inherited.tag}>`)}
              onClick={() => void cmd.selectParent()}
              className="flex h-5 items-center rounded-[4px] px-1 font-mono text-[11px] text-text-300 hover:bg-bg-200 hover:text-text-100"
            >
              &lt;{inherited.tag}&gt;
            </button>
          </div>
          {(
            [
              ["color", inherited.color],
              ["font-family", inherited.fontFamily],
              ["font-size", inherited.fontSize],
            ] as const
          ).map(([k, v]) => (
            <div key={k} className="group/inh flex items-center gap-2 py-0.5 font-mono text-[11px] text-text-300">
              {k === "color" && <span className="h-3 w-3 shrink-0 rounded-[3px] ring-1 ring-black/15" style={{ background: v }} />}
              <span className="text-text-400">{k}</span>
              <span className="min-w-0 flex-1 truncate">{v}</span>
              <button type="button" aria-label={t.setOnElement.replace("{property}", k)} data-tooltip={t.setOnThis} onClick={() => cmd.elStyle({ [k]: v })} className="flex h-5 w-5 items-center justify-center rounded-[4px] text-text-400 opacity-0 hover:bg-bg-200 hover:text-text-100 group-hover/inh:opacity-100">
                <Plus className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
