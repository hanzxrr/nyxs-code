import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, FileText, Terminal, TriangleAlert, Wrench } from "lucide-react";
import { Dropdown } from "@/components/customize/ui";
import { useTranslations } from "@/lib/i18n";
import {
  EDIT_TOOLS,
  commandAnalysisFor,
  formatRule,
  isDestructiveMcpTool,
  isProtectedConfigTarget,
  permissionKey,
  suggestPrefixRule,
  type PermissionRule,
} from "@/lib/permissions";
import { parseMcpToolName } from "@/lib/mcp";
import { usePermissionKeys } from "@/lib/permissionKeys";
import { cn } from "@/lib/utils";

export interface PermissionDecision {
  allow: boolean;
  rule: PermissionRule | null;
}

/** Lines of a command shown before "Show full command": enough to recognize it. */
const COLLAPSED_LINES = 3;

const isMac = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform || navigator.userAgent);

const ALLOW_BUTTON = "bg-text-100 text-bg-0 hover:opacity-90 active:scale-95 transition";

/** A button's shortcut, beside its label. */
function Keys({ children }: { children: ReactNode }) {
  return <span aria-hidden className="text-[11px] font-normal opacity-60">{children}</span>;
}

/** Permission card: a question with what the agent wants to do, what it's for, the command or
 *  file, what it can break, and Reject / Allow once. The "always" choices are in Allow's menu. */
export function PermissionCard({
  toolName,
  input,
  label,
  queued,
  onRespond,
}: {
  toolName: string;
  input: unknown;
  label: string;
  queued: number;
  onRespond: (decision: PermissionDecision) => void;
}) {
  const all = useTranslations();
  const tApp = all.app;
  const t = all.consent;
  const key = permissionKey(toolName, input);
  const analysis = commandAnalysisFor(toolName, input);
  const protectedTarget = isProtectedConfigTarget(toolName, input);
  // A connector's tool that sends or destroys something (an email) counts as a destructive
  // command: it asks every time, so the card offers no "always allow".
  const connectorRisk = isDestructiveMcpTool(toolName);
  const destructive = analysis?.risk === "destructive" || connectorRisk;
  const warnings = [
    ...new Set([
      ...(connectorRisk ? [t.warnConnector] : []),
      ...(analysis?.findings ?? []).flatMap((f) => (f.warning ? [t[f.warning]] : [])),
    ]),
  ].slice(0, 3);
  const isCommand = (toolName === "Bash" || toolName === "Monitor") && !!key;
  const isFile = EDIT_TOOLS.has(toolName) && !!key;
  const Icon = destructive ? TriangleAlert : isCommand ? Terminal : isFile ? FileText : Wrench;
  const mcp = parseMcpToolName(toolName);
  const title = isCommand
    ? t.titleCommand
    : isFile
      ? t.titleEdit
      : toolName === "RequestPermission"
        ? tApp.allowAction
        : t.titleTool.replace("{tool}", () => (mcp ? mcp.tool : toolName));
  // What the agent says the command is for.
  const described = isCommand ? (input as { description?: unknown } | null)?.description : undefined;
  const purpose = typeof described === "string" && described.trim() !== key.trim() ? described.trim() : "";
  // For the rest, what it acts on (an address, a connector's arguments): the title names the tool.
  const detail = mcp ? label : key || (label !== toolName ? label : "");
  const lines = key.split("\n");
  const long = lines.length > COLLAPSED_LINES;
  const [expanded, setExpanded] = useState(false);
  const shownLines = long && !expanded ? lines.slice(0, COLLAPSED_LINES) : lines;
  // From the narrowest "always" (the command's prefix, the file's folder) to the whole tool.
  const prefixRule = suggestPrefixRule(toolName, input);
  const alwaysRules: PermissionRule[] = [
    ...(prefixRule ? [prefixRule] : []),
    ...(!destructive && !protectedTarget ? [{ toolName, behavior: "allow" } as const] : []),
  ];
  const [ruleBefore, ruleAfter = ""] = t.allowRule.split("{rule}");

  const reject = () => onRespond({ allow: false, rule: null });
  const allowOnce = () => onRespond({ allow: true, rule: null });
  const cardRef = useRef<HTMLDivElement>(null);
  usePermissionKeys(cardRef, reject, allowOnce);

  // The card takes the keyboard (Reject for a destructive command, else Allow once) unless the
  // user is typing: a card appearing mid-sentence would take the next key as the answer.
  const rejectRef = useRef<HTMLButtonElement>(null);
  const allowRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement && (active.isContentEditable || active.closest("input, textarea, select, [contenteditable='true']"))) return;
    (destructive ? rejectRef : allowRef).current?.focus();
    // Once, when the card appears: each request mounts its own.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      ref={cardRef}
      data-permission-card
      role="alertdialog"
      aria-live="polite"
      aria-label={tApp.allowAction}
      className={cn(
        "rounded-[8px] border bg-bg-100 px-4 py-3 text-[13px] text-text-100 animate-fade-in",
        destructive ? "border-yellow-500/50" : "border-bg-300",
      )}
    >
      <div className="flex items-start gap-2">
        <Icon className={cn("mt-[3px] w-3.5 h-3.5 shrink-0", destructive ? "text-yellow-600 dark:text-yellow-400" : "text-text-300")} />
        <div className="min-w-0 flex-1">
          <p className="break-words font-medium leading-normal">{title}</p>
          {purpose && <p className="break-words text-[12.5px] leading-normal text-text-300">{purpose}</p>}
          {protectedTarget && <p className="break-words text-[12.5px] leading-normal text-yellow-600 dark:text-yellow-400">{t.protectedConfig}</p>}
        </div>
        {queued > 0 && <span className="shrink-0 text-[11px] leading-[20px] text-text-400">{tApp.queued.replace("{count}", String(queued))}</span>}
      </div>

      {isCommand || isFile ? (
        <>
          <div className="relative mt-2">
            <pre
              className={cn(
                "custom-scrollbar overflow-x-auto rounded-[6px] bg-bg-200/60 px-2.5 py-[7px] font-mono text-[12px] leading-[1.45] text-text-200",
                expanded && "max-h-72 overflow-y-auto",
              )}
            >
              {shownLines.map((line, i) => (
                <div key={i} className="flex">
                  {lines.length > 1 && (
                    <span className="w-6 shrink-0 select-none text-right pr-2.5 text-text-500">{i + 1}</span>
                  )}
                  <span className="whitespace-pre">{line || " "}</span>
                </div>
              ))}
            </pre>
            {long && !expanded && (
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-6 rounded-b-[6px] bg-gradient-to-b from-transparent to-bg-200" />
            )}
          </div>
          {long && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="mt-1 inline-flex items-center gap-1 text-[12px] text-accent hover:underline"
            >
              <ChevronDown className={cn("h-3 w-3 transition-transform", expanded && "rotate-180")} />
              {expanded ? t.hideCommand : t.showFullCommand.replace("{count}", String(lines.length))}
            </button>
          )}
        </>
      ) : (
        detail && <p className="break-words pl-[22px] text-[12.5px] leading-normal text-text-300">{detail}</p>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
        {warnings.length > 0 && (
          <p className="mr-auto min-w-0 break-words text-[12.5px] leading-normal text-yellow-600 dark:text-yellow-400">{warnings.join(" · ")}</p>
        )}
        <button
          type="button"
          ref={rejectRef}
          onClick={reject}
          className="inline-flex items-center gap-[7px] whitespace-nowrap rounded-[6px] border border-bg-300 bg-bg-0 px-3.5 py-1.5 text-[12.5px] font-medium text-text-200 hover:bg-bg-200 active:scale-95 transition"
        >
          {tApp.reject}
          <Keys>Esc</Keys>
        </button>
        <div className="flex items-stretch gap-px">
          <button
            type="button"
            ref={allowRef}
            onClick={allowOnce}
            className={cn(
              ALLOW_BUTTON,
              // Over the arrow while focused, so its ring isn't cut.
              "relative focus-visible:z-10 inline-flex items-center gap-[7px] whitespace-nowrap px-3.5 py-1.5 text-[12.5px] font-semibold",
              alwaysRules.length ? "rounded-l-[6px]" : "rounded-[6px]",
            )}
          >
            {tApp.allowOnce}
            <Keys>{isMac ? "⌘↵" : `Ctrl+${t.enterKey}`}</Keys>
          </button>
          {alwaysRules.length > 0 && (
            <Dropdown
              className="bottom-full mb-1.5 w-max max-w-[min(420px,80vw)] p-1"
              trigger={(open, toggle) => (
                <button
                  type="button"
                  onClick={toggle}
                  aria-label={t.moreOptions}
                  aria-haspopup="menu"
                  aria-expanded={open}
                  className={cn(ALLOW_BUTTON, "flex h-full items-center rounded-r-[6px] px-[7px]")}
                >
                  <ChevronDown className="h-3.5 w-3.5" />
                </button>
              )}
            >
              {(close) =>
                alwaysRules.map((rule) => (
                  <button
                    key={formatRule(rule)}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      close();
                      onRespond({ allow: true, rule });
                    }}
                    className="block w-full truncate rounded-[6px] px-2.5 py-1.5 text-left text-[12.5px] text-text-200 hover:bg-bg-200 hover:text-text-100 transition-colors"
                  >
                    {rule.ruleContent ? (
                      <>
                        {ruleBefore}
                        <code className="font-mono text-[12px]">{rule.ruleContent.replace(/:\*$/, "")}</code>
                        {ruleAfter}
                      </>
                    ) : (
                      t.allowTool.replace("{tool}", () => mcp?.tool ?? toolName)
                    )}
                  </button>
                ))
              }
            </Dropdown>
          )}
        </div>
      </div>
    </div>
  );
}
