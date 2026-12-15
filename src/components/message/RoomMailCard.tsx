import { memo, useState } from "react";
import { ChevronRight } from "lucide-react";
import { useTranslations } from "@/lib/i18n";
import type { RoomMailItem } from "@/lib/room/roomMail";
import { ROOM_USER } from "@/lib/room/roomStore";
import { openSession, useSessionDirectory } from "@/lib/sessionDirectory";
import { cn } from "@/lib/utils";
import { MarkdownText } from "./markdown";

/** What the project's room had for this session, on one line that names who wrote, with their
 *  messages underneath: as a message from another session (SessionMessageCard). */
function RoomMailCardView({ items }: { items: RoomMailItem[] }) {
  const t = useTranslations().chatUi;
  const tRoom = useTranslations().room;
  const [open, setOpen] = useState(false);
  const directory = useSessionDirectory();
  const nameOf = (m: RoomMailItem) => (m.from === ROOM_USER ? tRoom.you : directory.find((d) => d.id === m.from)?.title || m.fromTitle || m.from);
  const mine = items.every((m) => m.from === ROOM_USER);
  const senders = items.filter((m, i) => items.findIndex((o) => o.from === m.from) === i);
  // Agreements reach every session without being written to it: the line doesn't say "wrote to you".
  const label = items.every((m) => m.kind === "dropped")
    ? tRoom.agreementsDroppedFrom
    : items.every((m) => m.kind === "agreement")
      ? tRoom.agreementsFrom
      : mine ? tRoom.youWrote : tRoom.wroteYou;
  return (
    <div className="px-4 py-2">
      <div className="mx-auto max-w-3xl">
        <div className="flex items-center gap-1 text-[13px] text-text-400">
          <span className="shrink-0">{label}</span>
          <span className="flex min-w-0 gap-1 overflow-hidden">
            {label !== tRoom.youWrote && senders.map((m, i) => (
              <span key={m.from} className="min-w-0 truncate">
                <button
                  type="button"
                  onClick={() => openSession(m.from)}
                  disabled={!directory.some((d) => d.id === m.from)}
                  className="text-text-200 underline decoration-text-500/50 underline-offset-2 enabled:hover:text-text-100 disabled:no-underline"
                >
                  {nameOf(m)}
                </button>
                {i < senders.length - 1 && ","}
              </span>
            ))}
          </span>
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            aria-label={open ? t.hideSessionMessage : t.showSessionMessage}
            className="shrink-0 rounded-[6px] p-0.5 text-text-400 hover:bg-bg-200 hover:text-text-100"
          >
            <ChevronRight className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-90")} />
          </button>
        </div>
        {open &&
          items.map((m) => (
            <div key={m.id} className="mt-1.5 break-words border-l-2 border-bg-300 pl-3 text-text-300">
              {senders.length > 1 && <p className="text-[12px] text-text-400">{nameOf(m)}</p>}
              <MarkdownText text={m.text} />
            </div>
          ))}
      </div>
    </div>
  );
}

// Memoized: the transcript draws its messages again as a reply streams, with the same items.
export const RoomMailCard = memo(RoomMailCardView);
