import React, { useMemo, useState } from "react";
import { getAtToken } from "@/lib/fileMention";
import { mentionInside, mentionRanges } from "@/lib/composerMentions";

interface ComposerMentionsOptions {
    message: string;
    setMessage: React.Dispatch<React.SetStateAction<string>>;
    pendingCursorRef: React.RefObject<number | null>;
    /** The `@` menu is open: the mention at the caret is still being written, so it stays text. */
    mentionOpen: boolean;
}

/** The file mentions of the composer as whole pieces: a click inside one selects all of it, the
 *  arrows step over it, and Backspace or Delete next to it removes all of it. */
export function useComposerMentions({ message, setMessage, pendingCursorRef, mentionOpen }: ComposerMentionsOptions) {
    const [selection, setSelection] = useState({ start: 0, end: 0 });
    const mentions = useMemo(() => {
        const all = mentionRanges(message);
        const typing = mentionOpen ? getAtToken(message, selection.end) : null;
        return typing ? all.filter((m) => m.start !== typing.startPos) : all;
    }, [message, mentionOpen, selection.end]);

    const onSelect = (ta: HTMLTextAreaElement) => {
        const start = ta.selectionStart ?? 0;
        const end = ta.selectionEnd ?? start;
        const inside = start === end ? mentionInside(mentions, start) : undefined;
        if (inside) {
            ta.setSelectionRange(inside.start, inside.end);
            setSelection({ start: inside.start, end: inside.end });
            return;
        }
        if (start !== selection.start || end !== selection.end) setSelection({ start, end });
    };

    /** True when the key was used. */
    const handleMentionKey = (e: React.KeyboardEvent<HTMLTextAreaElement>): boolean => {
        if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return false;
        const ta = e.currentTarget;
        const start = ta.selectionStart ?? 0;
        const end = ta.selectionEnd ?? start;
        const whole = mentions.find((m) => m.start === start && m.end === end);
        const at = start === end ? start : -1;
        const remove = (m: { start: number; end: number }) => {
            e.preventDefault();
            setMessage(message.slice(0, m.start) + message.slice(m.end));
            pendingCursorRef.current = m.start;
            return true;
        };
        if (e.key === "Backspace") {
            const m = whole ?? mentions.find((r) => r.end === at);
            return m ? remove(m) : false;
        }
        if (e.key === "Delete") {
            const m = whole ?? mentions.find((r) => r.start === at);
            return m ? remove(m) : false;
        }
        if (e.key === "ArrowLeft" && !whole) {
            const m = mentions.find((r) => r.end === at);
            if (!m) return false;
            e.preventDefault();
            ta.setSelectionRange(m.start, m.start);
            setSelection({ start: m.start, end: m.start });
            return true;
        }
        if (e.key === "ArrowRight" && !whole) {
            const m = mentions.find((r) => r.start === at);
            if (!m) return false;
            e.preventDefault();
            ta.setSelectionRange(m.end, m.end);
            setSelection({ start: m.end, end: m.end });
            return true;
        }
        return false;
    };

    /** The selection is exactly one mention: its background shows it, not the textarea's. */
    const mentionSelected = mentions.some((m) => m.start === selection.start && m.end === selection.end);

    return { mentions, selection, onSelect, handleMentionKey, mentionSelected };
}
