import React, { useCallback, useState, useRef, useEffect } from "react";
import { TOGGLE_DICTATION_EVENT } from "@/lib/keyBindings";
import type { SlashCommand } from "@/lib/slashCommand";
import type { FileMatch } from "@/lib/fileMention";
import { MascotPerch } from "@/components/NyxsMascot";
import type { MascotMood } from "@/lib/mascotMood";
import { addPickedElement, type PickedElement } from "@/lib/pickedElement";
import { ElementChip } from "@/components/ui/element-chip";
import { useTranslations } from "@/lib/i18n";
import { EFFORT_LEVELS, type EffortLevel } from "@/lib/effort";
import { previewSuggestion } from "@/lib/promptSuggestion";
import type { ContextBreakdown } from "@/lib/claudeCode";
import { Icons } from "./chat-input/icons";
import type { Model, PermissionMode, SendPayload } from "./chat-input/types";
import { ComposerAttachments } from "./chat-input/Attachments";
import { ModelSelector } from "./chat-input/ModelSelector";
import { ContextMeter } from "./chat-input/ContextMeter";
import { PermissionSelector } from "./chat-input/PermissionSelector";
import { LockedMachineChip, WorkspaceChips } from "./chat-input/WorkspaceChips";
import { SlashMenu, MentionMenu } from "./chat-input/SuggestionMenus";
import { PlusMenu } from "./chat-input/PlusMenu";
import { SessionFolderChips } from "./chat-input/SessionFolderChips";
import { useFoldingLabels } from "./chat-input/foldLabels";
import { MicButton } from "./chat-input/VoiceControls";
import { VoiceCallButton } from "./chat-input/VoiceCallButton";
import { VoiceOrb } from "./chat-input/VoiceOrb";
import { useVoiceCall } from "@/lib/claudeVoice/call";
import { DictationWords } from "./chat-input/DictationWords";
import { useDictationDots } from "./chat-input/useDictationDots";
import { useInputDraft } from "./chat-input/useInputDraft";
import { useComposerSuggestions } from "./chat-input/useComposerSuggestions";
import { useComposerAttachments } from "./chat-input/useComposerAttachments";
import { FileDropOverlay } from "./chat-input/FileDropOverlay";
import { ComposerTextOverlay } from "./chat-input/ComposerTextOverlay";
import { useComposerMentions } from "./chat-input/useComposerMentions";
import { useComposerHistory } from "./chat-input/useComposerHistory";
import { useSettings } from "@/lib/useSettings";
import { useVoiceInput, type VoiceSend } from "./chat-input/useVoiceInput";
import type { TranscribeErrorReason } from "@/lib/transcribe";
import { livePreview } from "@/lib/attachmentPreviews";
import { isComposingKey } from "@/lib/imeKeys";
import { useAutoHeight } from "@/lib/useAutoHeight";

/** Eighteen lines: a longer message scrolls inside the box. */
const MAX_TEXT_HEIGHT = 19 * 18;

export type { PickedElement } from "@/lib/pickedElement";
export type { AttachedFile, PastedSnippet, Model, PermissionMode, SendPayload } from "./chat-input/types";
export { ModelLogo } from "./chat-input/ModelLogo";

export { ElementChip };

interface ClaudeChatInputProps {
    widthClass?: string;
    models: Model[];
    selectedModel: string;
    onModelChange: (modelId: string) => void;
    /** Sends the message; a rejected promise puts it back in the box (it wasn't sent). */
    onSendMessage: (data: SendPayload) => void | Promise<void>;
    onOpenSettings?: () => void;
    onManageModels?: () => void;
    isStreaming?: boolean;
    onStop?: () => void;
    onSteer?: (payload: SendPayload) => void;
    onQueue?: (payload: SendPayload) => void;
    placeholder?: string;
    /** A guessed next message, shown in the empty box; Tab writes it in. */
    suggestion?: string;
    contextUsed?: number;
    contextTotal?: number;
    /** Breakdown of the context window, when the provider can measure it. */
    onLoadContextDetails?: () => Promise<ContextBreakdown | null>;
    cachedContextDetails?: () => ContextBreakdown | null;
    permissionMode?: PermissionMode;
    onPermissionModeChange?: (mode: PermissionMode) => void;
    allowPermissionBypass?: boolean;
    effort?: EffortLevel;
    onEffortChange?: (effort: EffortLevel) => void;
    /** The levels the selected model offers; null hides the selector (no effort setting). */
    effortLevels?: EffortLevel[] | null;
    /** The level marked "Recommended"; none when it isn't known. */
    recommendedEffort?: EffortLevel;
    workspace?: string | null;
    onPickWorkspace?: () => void;
    lockWorkspace?: boolean;
    recentWorkspaces?: string[];
    onSelectWorkspace?: (path: string) => void;
    onCloseWorkspace?: (path: string) => void;
    /** The folder's files that best match the text after `@`, for the mention menu. */
    onSearchFiles?: (query: string) => Promise<FileMatch[]>;
    commands?: SlashCommand[];
    /** Fills the box: with text, or with a whole message the app didn't send (attachments too). */
    fillRef?: React.RefObject<((value: string | SendPayload) => void) | null>;
    attachRef?: React.RefObject<((el: PickedElement) => void) | null>;
    /** Lets others attach files, e.g. the browser's annotated screenshot. */
    attachFilesRef?: React.RefObject<((files: File[]) => void) | null>;
    /** The mascot on the composer's edge and its mood (see useMascotMood); none without it. */
    mascot?: MascotMood;
    /** A strip tucked behind the composer's top edge, e.g. the branch and its changes. */
    topBar?: React.ReactNode;
    /** Which session the composer is writing in: each one keeps its own unsent draft. */
    draftKey?: string;
    /** The composer that takes app-wide input: "Attach as context". Off for the unfocused pane of a split view, so it doesn't land in both. */
    primary?: boolean;
    /** The side chat's composer: the same box, without what it can't use (it reads text only and
     *  runs no tools): attachments, the permission mode and the context meter. */
    sideChat?: boolean;
    /** The messages sent in this chat, oldest first: ↑ in the empty box brings them back. */
    history?: readonly string[];
    /** The chat a voice call with claude.ai would talk in; set only on a Claude plan's chats. */
    voiceChatId?: string;
}

export const ClaudeChatInput: React.FC<ClaudeChatInputProps> = ({
    widthClass = "max-w-6xl",
    models,
    selectedModel,
    onModelChange,
    onSendMessage,
    onOpenSettings,
    onManageModels,
    isStreaming = false,
    onStop,
    onSteer,
    onQueue,
    placeholder,
    suggestion,
    contextUsed = 0,
    contextTotal = 200_000,
    onLoadContextDetails,
    cachedContextDetails,
    permissionMode = "skip",
    onPermissionModeChange,
    allowPermissionBypass = false,
    effort = "medium",
    onEffortChange,
    effortLevels = EFFORT_LEVELS,
    recommendedEffort,
    workspace,
    onPickWorkspace,
    lockWorkspace = false,
    recentWorkspaces = [],
    onSelectWorkspace,
    onCloseWorkspace,
    onSearchFiles,
    commands = [],
    fillRef,
    attachRef,
    attachFilesRef,
    mascot,
    topBar,
    draftKey = "",
    primary = true,
    sideChat = false,
    history,
    voiceChatId,
}) => {
    const translations = useTranslations();
    const t = translations.chatInput;
    const enterNewline = (useSettings().settings as { enterNewline?: boolean }).enterNewline ?? false;
    const { message, setMessage, files, setFiles, pastedContent, setPastedContent, attachedElements, setAttachedElements } = useInputDraft(draftKey);
    const [isThinkingEnabled] = useState(false);

    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const pendingCursorRef = useRef<number | null>(null);

    const {
        mentionOpen, setMentionOpen, mentionItems, mentionIndex, setMentionIndex, selectMention,
        slashOpen, setSlashOpen, slashItems, slashIndex, setSlashIndex, slashHovering, setSlashHovering, selectSlash,
        refreshSuggestions, handleMenuKey, insertAtCaret,
    } = useComposerSuggestions({ textareaRef, setMessage, pendingCursorRef, onSearchFiles, commands, primary });
    const { mentions, selection, onSelect: onMentionSelect, handleMentionKey, mentionSelected } = useComposerMentions({ message, setMessage, pendingCursorRef, mentionOpen });

    /** Puts a message back in the box as it was: its text, files, pasted text and picked elements. */
    const restore = useCallback((value: string | SendPayload) => {
        const payload = typeof value === "string" ? null : value;
        const text = payload ? payload.message : (value as string);
        setMessage(text);
        if (payload) {
            // A thumbnail freed once the message seemed to be on its way is drawn again.
            setFiles(payload.files.map(livePreview));
            setPastedContent(payload.pastedContent);
            setAttachedElements(payload.elements ?? []);
        }
        pendingCursorRef.current = text.length;
    }, [setMessage, setFiles, setPastedContent, setAttachedElements]);

    useEffect(() => {
        if (!fillRef) return;
        fillRef.current = restore;
        return () => { fillRef.current = null; };
    }, [fillRef, restore]);

    /** Sends now, and gets the message back in the box if sending throws or rejects: the
     *  restore lands after the box was cleared for the send. */
    const sendNow = (payload: SendPayload) => {
        void new Promise<void>((resolve) => resolve(onSendMessage(payload))).catch(() => restore(payload));
    };

    useEffect(() => {
        if (!attachRef) return;
        attachRef.current = (el: PickedElement) => {
            setAttachedElements((prev) => addPickedElement(prev, el));
            textareaRef.current?.focus();
        };
        return () => { attachRef.current = null; };
    }, [attachRef, setAttachedElements]);

    useEffect(() => {
        if (pendingCursorRef.current == null) return;
        const pos = pendingCursorRef.current;
        pendingCursorRef.current = null;
        const ta = textareaRef.current;
        if (ta) { ta.focus(); ta.setSelectionRange(pos, pos); }
    }, [message]);

    useAutoHeight(textareaRef, message, MAX_TEXT_HEIGHT);

    const { dropZone, mentionZone, fileInputRef, focusComposer, pickFiles, handleFiles, handlePaste } = useComposerAttachments({ textareaRef, setFiles, setPastedContent, attachFilesRef, acceptDrops: !sideChat, onMention: insertAtCaret });

    /** "Slash commands" of the + menu: a `/` at the start of the box, its list open. */
    const openSlashCommands = () => {
        const next = message ? `/ ${message}` : "/";
        setMessage(next);
        pendingCursorRef.current = 1;
        refreshSuggestions(next, 1);
    };

    const clearAfterSend = () => {
        setMessage("");
        setFiles([]);
        setPastedContent([]);
        setAttachedElements([]);
        setMentionOpen(false);
        setSlashOpen(false);
        if (textareaRef.current) textareaRef.current.style.height = "auto";
    };

    const appendTranscript = (text: string) => {
        if (!text) return;
        setMessage((prev) => {
            const sep = prev && !/\s$/.test(prev) ? " " : "";
            const next = prev + sep + text;
            pendingCursorRef.current = next.length;
            return next;
        });
        textareaRef.current?.focus();
    };

    // Transcribing takes a moment and the turn may end meanwhile: whether the draft is queued
    // or sent is decided when the transcript arrives, not when Enter was pressed.
    const streamingRef = useRef(isStreaming);
    useEffect(() => { streamingRef.current = isStreaming; }, [isStreaming]);

    // Live dictation writes into the draft as the words come: `base` is the draft before them,
    // `shown` what the box held after the last update. If the user types over it (the box no
    // longer holds `shown`), dictation stops touching the box.
    const liveRef = useRef<{ base: string; shown: string; off: boolean } | null>(null);
    const messageRef = useRef(message);
    useEffect(() => { messageRef.current = message; }, [message]);
    const joinDraft = (base: string, text: string) => (text ? base + (base && !/\s$/.test(base) ? " " : "") + text : base);

    // Why the last dictation failed, so the box says it instead of pretending nothing happened.
    const [voiceError, setVoiceError] = useState<TranscribeErrorReason | null>(null);
    const voiceErrorTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const handleVoiceError = useCallback((reason: TranscribeErrorReason) => {
        setVoiceError(reason);
        if (voiceErrorTimer.current) clearTimeout(voiceErrorTimer.current);
        voiceErrorTimer.current = setTimeout(() => setVoiceError(null), 5000);
    }, []);
    useEffect(() => () => { if (voiceErrorTimer.current) clearTimeout(voiceErrorTimer.current); }, []);
    const voiceErrorText = voiceError
        ? { "no-mic": t.voiceNoMic, "not-signed-in": t.voiceSignIn, empty: t.voiceEmpty, failed: t.voiceFailed }[voiceError]
        : "";

    const handleLiveText = (text: string) => {
        const current = messageRef.current;
        const live = liveRef.current ?? (liveRef.current = { base: current, shown: current, off: false });
        if (live.off) return;
        if (current !== live.shown) { live.off = true; return; }
        const next = joinDraft(live.base, text);
        live.shown = next;
        messageRef.current = next;
        pendingCursorRef.current = next.length;
        setMessage(next);
    };

    // `send` (Enter while listening) sends the draft plus the transcript once it arrives.
    const handleTranscript = (text: string, send: VoiceSend) => {
        setVoiceError(null);
        const live = liveRef.current;
        liveRef.current = null;
        // The final transcript replaces the live words; text the user typed over them stays as is.
        if (live?.off) text = "";
        const base = live && !live.off ? live.base : messageRef.current;
        if (!send) {
            if (!live) { appendTranscript(text); return; }
            const next = joinDraft(base, text);
            messageRef.current = next;
            pendingCursorRef.current = next.length;
            setMessage(next);
            textareaRef.current?.focus();
            return;
        }
        const draft = joinDraft(base, text);
        if (!draft.trim() && files.length === 0 && pastedContent.length === 0 && attachedElements.length === 0) return;
        const payload = { message: draft, files, pastedContent, model: selectedModel, isThinkingEnabled, elements: attachedElements.length ? attachedElements : undefined };
        if (!streamingRef.current) sendNow(payload);
        else if (onSteer && (send === "steer" || !onQueue)) onSteer(payload);
        else if (onQueue) onQueue(payload);
        else {
            messageRef.current = draft;
            pendingCursorRef.current = draft.length;
            setMessage(draft);
            return;
        }
        clearAfterSend();
    };

    const voice = useVoiceInput({ textareaRef, onTranscript: handleTranscript, onLiveText: handleLiveText, onError: handleVoiceError, claude: !!voiceChatId });
    const { voiceState, stopVoice, getVoiceLevel } = voice;
    // The dictation shortcut (Ctrl+D by default) toggles the mic of the box being typed in.
    const composerRef = useRef<HTMLDivElement>(null);
    const toggleVoiceRef = useRef(voice.toggleVoice);
    useEffect(() => { toggleVoiceRef.current = voice.toggleVoice; });
    useEffect(() => {
        const el = composerRef.current;
        if (!el) return;
        const onToggle = () => { if (voiceState !== "transcribing") toggleVoiceRef.current(); };
        el.addEventListener(TOGGLE_DICTATION_EVENT, onToggle);
        return () => el.removeEventListener(TOGGLE_DICTATION_EVENT, onToggle);
    }, [voiceState]);
    const voiceCall = useVoiceCall();
    const inVoiceCall = !!voiceChatId && voiceCall.chatId === voiceChatId && voiceCall.phase !== "idle" && voiceCall.phase !== "error";
    const { boxRef: dotsBoxRef, regionRef: dotsRegionRef, canvasRef: dotsCanvasRef, overlayRef: dotsOverlayRef, showWords: showDictatedWords } = useDictationDots(voiceState, getVoiceLevel, message);

    const handleSend = () => {
        if (isStreaming) return;
        if (voiceState === "recording") { void stopVoice("send"); return; }
        if (!message.trim() && files.length === 0 && pastedContent.length === 0 && attachedElements.length === 0) return;
        sendNow({ message, files, pastedContent, model: selectedModel, isThinkingEnabled, elements: attachedElements.length ? attachedElements : undefined });
        clearAfterSend();
    };

    const handleSteer = () => {
        if (!onSteer) return;
        if (voiceState === "recording") { void stopVoice("steer"); return; }
        if (!message.trim() && files.length === 0 && pastedContent.length === 0 && attachedElements.length === 0) return;
        onSteer({ message, files, pastedContent, model: selectedModel, isThinkingEnabled, elements: attachedElements.length ? attachedElements : undefined });
        clearAfterSend();
    };

    const handleQueue = () => {
        if (!onQueue) return handleSteer();
        if (voiceState === "recording") { void stopVoice("send"); return; }
        if (!message.trim() && files.length === 0 && pastedContent.length === 0 && attachedElements.length === 0) return;
        onQueue({ message, files, pastedContent, model: selectedModel, isThinkingEnabled, elements: attachedElements.length ? attachedElements : undefined });
        clearAfterSend();
    };

    const showSuggestion = Boolean(suggestion) && !message && !isStreaming && voiceState === "idle";
    const { handleHistoryKey } = useComposerHistory({
        history,
        message,
        setMessage,
        pendingCursorRef,
        hasAttachments: files.length > 0 || pastedContent.length > 0 || attachedElements.length > 0,
    });

    // The suggestion is only the placeholder: Tab or its "Tab" button writes it into the box.
    const acceptSuggestion = () => {
        if (!suggestion) return;
        setMessage(suggestion);
        pendingCursorRef.current = suggestion.length;
        textareaRef.current?.focus();
    };

    const handleKeyDown = (e: React.KeyboardEvent) => {
        // An input method's Enter and arrows pick its candidates; they don't send or move menus.
        if (isComposingKey(e)) return;
        if (handleMenuKey(e)) return;
        if (handleMentionKey(e as React.KeyboardEvent<HTMLTextAreaElement>)) return;
        if (handleHistoryKey(e as React.KeyboardEvent<HTMLTextAreaElement>)) return;
        // Ctrl+U: "Add files or photos" of the + menu.
        if (!sideChat && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "u") {
            e.preventDefault();
            pickFiles();
            return;
        }
        if (e.key === "Tab" && !e.shiftKey && showSuggestion) {
            e.preventDefault();
            acceptSuggestion();
            return;
        }
        if (e.key !== "Enter") return;
        const withMod = e.ctrlKey || e.metaKey;
        if (enterNewline) {
            // Enter and Shift+Enter write a line; Ctrl/⌘+Enter does what Enter does otherwise,
            // and adding Shift interrupts the running reply.
            if (!withMod) return;
            e.preventDefault();
            if (!isStreaming) handleSend();
            else if (e.shiftKey) handleSteer();
            else handleQueue();
            return;
        }
        if (e.shiftKey) return;
        e.preventDefault();
        if (isStreaming) {
            if (withMod) handleSteer();
            else handleQueue();
        } else {
            handleSend();
        }
    };

    const rowRef = useRef<HTMLDivElement>(null);
    useFoldingLabels(rowRef);

    const hasContent = Boolean(message.trim() || files.length > 0 || pastedContent.length > 0 || attachedElements.length > 0);
    // A message that starts with a slash command shows the command in the link color, as it will in the chat.
    const commandMatch = /^\/([A-Za-z0-9_:-]+)/.exec(message);
    const typedCommand = commandMatch ? { name: commandMatch[1] } : null;
    // The text is drawn under the transparent box when it has colours: a command or file mentions.
    const drawnText = !showDictatedWords && (!!typedCommand || mentions.length > 0);

    return (
        <>
        {/* Out of the composer's box: the mascot stands on that box's top edge, and the orb would
            lift it away from it. */}
        {voiceChatId && !sideChat && <VoiceOrb chatId={voiceChatId} />}
        <div ref={composerRef} data-composer data-composer-draft={hasContent || undefined} className={`relative w-full ${widthClass} mx-auto transition-all duration-300 font-sans`}>
            {mascot && <MascotPerch mood={mascot} />}
            {topBar}
            <div ref={dotsBoxRef}className="!box-content flex flex-col mx-2 md:mx-0 items-stretch transition-[border-color,box-shadow] duration-[120ms] ease-[cubic-bezier(.32,.72,0,1)] relative z-10 rounded-[8px] cursor-text border border-black/[0.22] dark:border-white/[0.14] shadow-[0_2px_14px_0_rgba(0,0,0,0.05)] hover:border-text-500/50 focus-within:border-text-500/70 bg-bg-100 font-sans antialiased">
                {/* Under the text: the box is a stacking context (z-10), so -z-10 still paints over its background. */}
                <canvas ref={dotsCanvasRef}aria-hidden className="pointer-events-none absolute left-0 top-0 -z-10 rounded-[8px]" />
                {slashOpen && slashItems.length > 0 && (
                    <SlashMenu slashItems={slashItems} slashIndex={slashIndex} setSlashIndex={setSlashIndex} slashHovering={slashHovering} setSlashHovering={setSlashHovering} selectSlash={selectSlash} />
                )}
                {mentionOpen && mentionItems.length > 0 && (
                    <MentionMenu mentionItems={mentionItems} mentionIndex={mentionIndex} setMentionIndex={setMentionIndex} selectMention={selectMention} />
                )}
                <div className="flex flex-col px-3 py-[7px] gap-1.5">
                    <ComposerAttachments
                        attachedElements={attachedElements}
                        setAttachedElements={setAttachedElements}
                        files={files}
                        setFiles={setFiles}
                        pastedContent={pastedContent}
                        setPastedContent={setPastedContent}
                    />

                    <div className="flex items-end gap-1.5">
                        {!sideChat && (
                            <PlusMenu
                                sessionKey={draftKey}
                                workspace={workspace}
                                onPickFiles={pickFiles}
                                onRecordSkill={() => sendNow({ message: "/demo", files: [], pastedContent: [], model: selectedModel, isThinkingEnabled })}
                                onSlashCommands={openSlashCommands}
                            />
                        )}
                        <div ref={dotsRegionRef}className="relative flex-1 min-w-0 self-center text-text-100">
                            <div className="relative max-h-96 w-full overflow-y-auto custom-scrollbar font-sans break-words transition-opacity duration-[120ms] min-h-[19px]">
                                {showDictatedWords && !typedCommand && <DictationWords text={message} overlayRef={dotsOverlayRef} />}
                                {drawnText && <ComposerTextOverlay text={message} command={typedCommand?.name ?? null} mentions={mentions} selection={selection} />}
                                <textarea
                                    ref={textareaRef}
                                    data-composer
                                    value={message}
                                    onChange={(e) => { setMessage(e.target.value); refreshSuggestions(e.target.value, e.target.selectionStart ?? e.target.value.length); }}
                                    onSelect={(e) => { onMentionSelect(e.currentTarget); refreshSuggestions(e.currentTarget.value, e.currentTarget.selectionStart ?? 0); }}
                                    onPaste={handlePaste}
                                    onKeyDown={handleKeyDown}
                                    placeholder={voiceState === "recording" ? t.voiceRecording : showSuggestion ? previewSuggestion(suggestion!) : placeholder ?? t.placeholder}
                                    aria-label={placeholder ?? t.placeholder}
                                    className={`relative w-full bg-transparent border-0 outline-none ${drawnText || showDictatedWords ? "text-transparent caret-text-100" : "text-text-100"} ${mentionSelected ? "selection:bg-transparent" : ""} text-[13px] placeholder:text-text-500 ${voiceState === "recording" ? "placeholder:italic" : ""} resize-none overflow-hidden py-0 leading-[19px] block font-normal antialiased`}
                                    rows={1}
                                    autoFocus
                                    style={{ minHeight: "19px" }}
                                />
                            </div>
                        </div>
                        {showSuggestion && (
                            <button
                                onClick={acceptSuggestion}
                                className="inline-flex items-center justify-center shrink-0 transition-colors duration-[120ms] ease-[cubic-bezier(.32,.72,0,1)] h-7 px-1 rounded-[7px] active:scale-95 text-text-300 hover:text-text-100 hover:bg-bg-200 mb-0.5 animate-fade-in"
                                type="button"
                                aria-label={translations.shortcutsModal.acceptSuggestion}
                                data-tooltip={translations.shortcutsModal.acceptSuggestion}
                                aria-keyshortcuts="Tab"
                            >
                                <kbd className="rounded border border-bg-300 bg-bg-200 px-1 py-px font-sans text-[10.5px] leading-[15px]">Tab ⇥</kbd>
                            </button>
                        )}
                        {!isStreaming && (hasContent || voiceState === "recording") && (
                            <button
                                onClick={handleSend}
                                className="inline-flex items-center justify-center shrink-0 transition-colors duration-[120ms] ease-[cubic-bezier(.32,.72,0,1)] h-7 w-7 rounded-[7px] active:scale-95 text-text-300 hover:text-text-100 hover:bg-bg-200 mb-0.5 animate-fade-in"
                                type="button"
                                aria-label={t.sendMessage}
                                data-tooltip={t.sendMessage}
                                data-tooltip-kbd={enterNewline ? "Ctrl+Enter" : "Enter"}
                                aria-keyshortcuts={enterNewline ? "Control+Enter" : "Enter"}
                            >
                                <Icons.Enter className="w-4 h-4" />
                            </button>
                        )}
                        {isStreaming && (
                            <div className="group/stop relative flex items-center mb-0.5">
                                <span className="app-tooltip pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-2 hidden group-hover/stop:flex items-center gap-2 whitespace-nowrap px-2.5 py-1.5 shadow-xl z-50">
                                    <span className="text-[12px] font-semibold">{t.stop}</span>
                                    <span className="text-[11px] app-tooltip-muted">Esc</span>
                                </span>
                                <button
                                    onClick={onStop}
                                    className="inline-flex items-center justify-center shrink-0 transition-colors duration-[120ms] ease-[cubic-bezier(.32,.72,0,1)] h-7 w-7 rounded-[7px] active:scale-95 text-text-200 hover:text-text-100 hover:bg-bg-200 animate-fade-in"
                                    type="button"
                                    aria-label={t.stop}
                                >
                                    <svg viewBox="0 0 16 16" className="w-4 h-4" aria-hidden>
                                        <circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
                                        <rect x="5.5" y="5.5" width="5" height="5" rx="1" fill="currentColor" />
                                    </svg>
                                </button>
                            </div>
                        )}
                        {/* In a call, its own microphone switch stands where dictation's was. */}
                        {!inVoiceCall && <MicButton voice={voice} />}
                        {voiceChatId && !sideChat && <VoiceCallButton chatId={voiceChatId} />}
                    </div>

                    {voiceError && (
                        <div role="status" aria-live="polite" className="flex items-center gap-1.5 text-[12px] text-danger">
                            <Icons.AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                            <span>{voiceErrorText}</span>
                        </div>
                    )}
                </div>
            </div>
            <div ref={rowRef} className="flex items-center justify-between gap-1.5 mx-2 md:mx-0 px-1 pt-1.5 data-[wrap]:flex-wrap">
                <div className="flex shrink-0 items-center gap-1 max-w-full [[data-wrap]>&]:shrink [[data-wrap]>&]:flex-wrap">
                    {lockWorkspace ? (
                        <LockedMachineChip workspace={workspace} />
                    ) : (
                        <WorkspaceChips
                            workspace={workspace}
                            recentWorkspaces={recentWorkspaces}
                            onSelect={onSelectWorkspace}
                            onClose={onCloseWorkspace}
                            onPick={onPickWorkspace}
                        />
                    )}
                    {!sideChat && <SessionFolderChips sessionKey={draftKey} />}
                    {!sideChat && <PermissionSelector mode={permissionMode} onChange={(m) => onPermissionModeChange?.(m)} allowBypass={allowPermissionBypass} />}
                </div>
                <div className="flex min-w-0 items-center gap-1 [[data-wrap]>&]:ml-auto">
                    <ModelSelector
                        models={models}
                        selectedModel={selectedModel}
                        onSelect={onModelChange}
                        onConnectProvider={onOpenSettings}
                        onManageModels={onManageModels}
                        effort={effort}
                        onEffortChange={(e) => onEffortChange?.(e)}
                        effortLevels={effortLevels}
                        recommendedEffort={recommendedEffort}
                        allowUltracode={!sideChat}
                    />
                    {!sideChat && <ContextMeter used={contextUsed} total={contextTotal} loadDetails={onLoadContextDetails} cachedDetails={cachedContextDetails} />}
                </div>
            </div>

            {dropZone && <FileDropOverlay zone={dropZone} />}
            {mentionZone && <FileDropOverlay zone={mentionZone} hint={false} />}

            <input ref={fileInputRef} type="file" multiple className="hidden" onChange={(e) => { if (e.target.files) handleFiles(e.target.files); e.target.value = ""; void focusComposer(); }} />
        </div>
        </>
    );
};

export default ClaudeChatInput;
