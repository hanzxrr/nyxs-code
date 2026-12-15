import React, { useState, useRef, useEffect, useCallback } from "react";
import { addFileDropZone } from "@/lib/fileDropZones";
import { carriesFileMention, FILE_MENTION_DRAG_TYPE } from "@/lib/filePaths";
import { focusInWebview } from "@/lib/webviewFocus";
import type { AttachedFile, PastedSnippet } from "./types";

interface ComposerAttachmentsOptions {
    textareaRef: React.RefObject<HTMLTextAreaElement | null>;
    setFiles: React.Dispatch<React.SetStateAction<AttachedFile[]>>;
    setPastedContent: React.Dispatch<React.SetStateAction<PastedSnippet[]>>;
    /** Lets others attach files, e.g. the browser's annotated screenshot. */
    attachFilesRef?: React.RefObject<((files: File[]) => void) | null>;
    /** Files dropped anywhere on the chat around the box (its `data-file-drop-zone`) land here. */
    acceptDrops?: boolean;
    /** A file or folder of the Files panel dropped on the chat: its `@mention`, for the box. */
    onMention?: (mention: string) => void;
}

/** Adding files to the message: the file picker, dropping on the chat, pasting, and `attachFilesRef`. */
export function useComposerAttachments({ textareaRef, setFiles, setPastedContent, attachFilesRef, acceptDrops = false, onMention }: ComposerAttachmentsOptions) {
    /** The chat files are being dragged over, for its overlay. */
    const [dropZone, setDropZone] = useState<Element | null>(null);
    /** The chat a file of the Files panel is being dragged over. */
    const [mentionZone, setMentionZone] = useState<Element | null>(null);
    const onMentionRef = useRef(onMention);
    useEffect(() => { onMentionRef.current = onMention; });
    const fileInputRef = useRef<HTMLInputElement>(null);

    const focusComposer = useCallback(() => focusInWebview(textareaRef.current), [textareaRef]);

    const pickFiles = () => {
        window.addEventListener("focus", () => setTimeout(() => void focusComposer(), 0), { once: true });
        fileInputRef.current?.click();
    };

    const handleFiles = useCallback((newFilesList: FileList | File[]) => {
        const newFiles: AttachedFile[] = Array.from(newFilesList).map((file) => {
            const isImage = file.type.startsWith("image/") || /\.(jpg|jpeg|png|gif|webp|svg)$/i.test(file.name);
            return {
                id: Math.random().toString(36).slice(2, 11),
                file,
                type: isImage ? "image/unknown" : file.type || "application/octet-stream",
                preview: isImage ? URL.createObjectURL(file) : null,
                uploadStatus: "complete",
            };
        });
        setFiles((prev) => [...prev, ...newFiles]);
    }, [setFiles]);

    useEffect(() => {
        if (!attachFilesRef) return;
        attachFilesRef.current = (list: File[]) => {
            handleFiles(list);
            textareaRef.current?.focus();
        };
        return () => { attachFilesRef.current = null; };
    }, [attachFilesRef, handleFiles, textareaRef]);

    useEffect(() => {
        const element = acceptDrops && textareaRef.current?.closest("[data-file-drop-zone]");
        if (!element) return;
        return addFileDropZone({
            element,
            onOver: (over) => setDropZone(over ? element : null),
            onFiles: (dropped) => {
                handleFiles(dropped);
                setTimeout(() => void focusComposer(), 0);
            },
        });
    }, [handleFiles, focusComposer, acceptDrops, textareaRef]);

    // A file or folder dragged from the Files panel: its mention goes in at the caret, also when it
    // is dropped on the box itself (instead of the text where it falls).
    useEffect(() => {
        const element = acceptDrops && textareaRef.current?.closest("[data-file-drop-zone]");
        if (!element) return;
        // Entering a child comes before leaving the previous one: the count is 0 only outside.
        let inside = 0;
        const reset = () => {
            inside = 0;
            setMentionZone(null);
        };
        const enter = (e: Event) => {
            if (!carriesFileMention(e as DragEvent)) return;
            inside++;
            setMentionZone(element);
        };
        const leave = (e: Event) => {
            if (!carriesFileMention(e as DragEvent)) return;
            inside = Math.max(0, inside - 1);
            if (!inside) setMentionZone(null);
        };
        const over = (e: Event) => {
            const d = e as DragEvent;
            if (!carriesFileMention(d)) return;
            d.preventDefault();
            if (d.dataTransfer) d.dataTransfer.dropEffect = "copy";
        };
        const drop = (e: Event) => {
            const d = e as DragEvent;
            if (!carriesFileMention(d)) return;
            d.preventDefault();
            reset();
            const mention = d.dataTransfer?.getData(FILE_MENTION_DRAG_TYPE);
            if (mention) onMentionRef.current?.(`${mention} `);
        };
        element.addEventListener("dragenter", enter);
        element.addEventListener("dragleave", leave);
        element.addEventListener("dragover", over);
        element.addEventListener("drop", drop);
        // A drag cancelled with Escape or dropped elsewhere ends on the row it started from.
        window.addEventListener("dragend", reset, true);
        return () => {
            element.removeEventListener("dragenter", enter);
            element.removeEventListener("dragleave", leave);
            element.removeEventListener("dragover", over);
            element.removeEventListener("drop", drop);
            window.removeEventListener("dragend", reset, true);
        };
    }, [acceptDrops, textareaRef]);

    const handlePaste = (e: React.ClipboardEvent) => {
        const items = e.clipboardData.items;
        const pastedFiles: File[] = [];
        for (let i = 0; i < items.length; i++) {
            if (items[i].kind === "file") {
                const file = items[i].getAsFile();
                if (file) pastedFiles.push(file);
            }
        }
        if (pastedFiles.length > 0) {
            e.preventDefault();
            handleFiles(pastedFiles);
            return;
        }
        const text = e.clipboardData.getData("text");
        if (text.length > 300) {
            e.preventDefault();
            setPastedContent((prev) => [...prev, { id: Math.random().toString(36).slice(2, 11), content: text, timestamp: new Date() }]);
        }
    };

    return { dropZone, mentionZone, fileInputRef, focusComposer, pickFiles, handleFiles, handlePaste };
}
