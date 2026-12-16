import React from "react";

/** The draft as the textarea lays it out, one span per word, for the dictated words to land in
 *  (`useDictationDots` fades each one in). It sits over the textarea, whose own text turns
 *  transparent meanwhile. */
export const DictationWords: React.FC<{ text: string; overlayRef: React.Ref<HTMLDivElement> }> = ({ text, overlayRef }) => {
    const parts: React.ReactNode[] = [];
    let word = 0;
    for (const [k, part] of text.split(/(\s+)/).entries()) {
        if (!part) continue;
        if (/^\s+$/.test(part)) parts.push(part);
        else parts.push(<span key={k} data-w={word++}>{part}</span>);
    }
    return (
        <div ref={overlayRef} aria-hidden data-webview-inert className="pointer-events-none absolute inset-x-0 top-0 whitespace-pre-wrap break-words text-[13px] leading-[19px] font-normal antialiased text-text-100">
            {parts}
            {"​"}
        </div>
    );
};
