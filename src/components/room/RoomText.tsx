import { Fragment } from "react";
import { mentionsIn } from "@/lib/room/roomPost";

const CODE_RE = /(`[^`\n]+`)/g;

/** A room message's text, with its mentions and its code apart. `names` are who can be mentioned,
 *  and `lead` the ones it is for that its text doesn't name (an agent mentions by id). */
export function RoomText({ text, names, lead, everyone }: { text: string; names: { id: string; title: string }[]; lead: string[]; everyone: string }) {
  return (
    <>
      {lead.map((name) => (
        <Fragment key={name}>
          <span className="font-medium text-[color:var(--link)]">@{name}</span>{" "}
        </Fragment>
      ))}
      {mentionsIn(text, names, everyone).parts.map((part, i) =>
        part.mention ? (
          <span key={i} className="font-medium text-[color:var(--link)]">{part.text}</span>
        ) : (
          <Fragment key={i}>
            {part.text.split(CODE_RE).map((piece, j) =>
              piece.length > 2 && piece.startsWith("`") && piece.endsWith("`") ? (
                <code key={j} className="font-mono text-[12px]">{piece.slice(1, -1)}</code>
              ) : (
                piece
              ),
            )}
          </Fragment>
        ),
      )}
    </>
  );
}
