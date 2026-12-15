import type { ReactNode } from "react";
import { Folder } from "lucide-react";
import { FileIcon } from "@/components/views/FileIcon";
import { cn } from "@/lib/utils";
import type { MentionRange } from "@/lib/composerMentions";

/** The composer's text again, under its transparent textarea, letter for letter in the same place:
 *  a leading slash command and the file mentions in the link colour. A mention's `@` is covered by
 *  the file's icon (the `@` stays, invisible, so the text keeps its width), and a mention the
 *  selection covers gets a background. */
export function ComposerTextOverlay({ text, command, mentions, selection }: {
  text: string;
  /** The command's name when the text starts with `/name`. */
  command: string | null;
  mentions: readonly MentionRange[];
  selection: { start: number; end: number };
}) {
  const parts: ReactNode[] = [];
  let at = 0;
  if (command) {
    parts.push(<span key="slash" className="text-text-400">/</span>, <span key="cmd" className="text-[color:var(--link)]">{command}</span>);
    at = command.length + 1;
  }
  for (const m of mentions) {
    if (m.start < at) continue;
    if (m.start > at) parts.push(text.slice(at, m.start));
    const name = m.path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() ?? m.path;
    const selected = selection.end > selection.start && selection.start <= m.start && selection.end >= m.end;
    parts.push(
      <span
        key={m.start}
        data-composer-mention={m.path}
        data-selected={selected || undefined}
        className={cn("rounded-[4px] text-[color:var(--link)]", selected && "bg-[color-mix(in_srgb,var(--link)_22%,transparent)] shadow-[0_0_0_2px_color-mix(in_srgb,var(--link)_22%,transparent)]")}
      >
        <span className="relative">
          <span className="text-transparent">{text[m.start]}</span>
          <span className="absolute inset-0 flex items-center justify-center">
            {m.dir ? <Folder className="h-[13px] w-[13px]" strokeWidth={1.75} /> : <FileIcon name={name} className="!h-[13px] !w-[13px] !text-[color:var(--link)]" />}
          </span>
        </span>
        {text.slice(m.start + 1, m.end)}
      </span>,
    );
    at = m.end;
  }
  parts.push(text.slice(at));
  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 whitespace-pre-wrap break-words text-[13px] leading-[19px] font-normal antialiased text-text-100">
      {parts}
      {"​"}
    </div>
  );
}
