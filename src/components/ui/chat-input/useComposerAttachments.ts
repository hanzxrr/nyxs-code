import React, { useState, useRef, useEffect, useCallback } from "react";
import { addFileDropZone } from "@/lib/fileDropZones";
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
}

/** Adding files to the message: the file picker, dropping on the chat, pasting, and `attachFilesRef`. */
export function useComposerAttachments({ textareaRef, setFiles, setPastedContent, attachFilesRef, acceptDrops = false }: ComposerAttachmentsOptions) {
    /** The chat files are being dragged over, for its overlay. */
    const [dropZone, setDropZone] = useState<Element | null>(null);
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

    return { dropZone, fileInputRef, focusComposer, pickFiles, handleFiles, handlePaste };
}
