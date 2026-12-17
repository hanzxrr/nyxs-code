import { Check } from "lucide-react";
import { HelpMenu } from "@/components/sidebar/HelpMenu";
import { useHoverSubmenu } from "@/components/sidebar/useHoverSubmenu";
import { ClaudeIcon, type ClaudeIconName } from "@/components/ui/ClaudeIcon";
import { LANGUAGES, useTranslations } from "@/lib/i18n";
import { useShortcutLabel } from "@/lib/keyBindings";
import { cn } from "@/lib/utils";

const ROW = "w-full flex items-center gap-2.5 px-2 py-1.5 rounded-[5px] text-[13px] text-text-100 transition-colors";

/** A row of the account menu, with one of Claude's interface glyphs in the label's colour. */
function MenuItem({
  glyph,
  label,
  shortcut,
  onClick,
  close,
}: {
  glyph: ClaudeIconName;
  label: string;
  shortcut?: string;
  onClick?: () => void;
  close: () => void;
}) {
  return (
    <button onClick={() => { onClick?.(); close(); }} className={cn(ROW, "hover:bg-bg-200")}>
      <ClaudeIcon name={glyph} className="w-5 h-5 text-text-200 shrink-0" />
      <span className="flex-1 text-left">{label}</span>
      {shortcut && <span className="text-[11px] text-text-500">{shortcut}</span>}
    </button>
  );
}

/**
 * The account menu over the sidebar's account row. Its own component so that hovering its
 * submenus (Language, Help) re-renders only the menu, not the whole sidebar and its sessions.
 */
export function AccountMenu({
  email,
  language,
  onSelectLanguage,
  close,
  onOpenSettings,
  onOpenUsage,
  onOpenHelp,
  onOpenShortcuts,
  onOpenChangelog,
  onOpenPrivacy,
  onSendFeedback,
  onSignOut,
}: {
  email: string;
  language: string;
  onSelectLanguage: (code: string) => void;
  close: () => void;
  onOpenSettings: () => void;
  onOpenUsage?: () => void;
  onOpenHelp?: () => void;
  onOpenShortcuts?: () => void;
  onOpenChangelog: () => void;
  onOpenPrivacy?: () => void;
  onSendFeedback: () => void;
  onSignOut: () => void;
}) {
  const t = useTranslations().sidebar;
  const settingsKeys = useShortcutLabel("openSettings");
  const submenu = useHoverSubmenu<"language" | "help">();
  const showLanguage = () => submenu.show("language");
  const languageOpen = submenu.open === "language";

  return (
    <div data-mod-menu className="absolute bottom-full left-2 mb-2 w-72 bg-bg-100 border border-bg-300 rounded-[5px] shadow-2xl z-[70] p-1.5">
      <div className="px-2 py-1.5 text-[12px] text-text-400 truncate" data-tooltip={email}>
        {email}
      </div>
      <MenuItem glyph="Settings" label={t.settings} shortcut={settingsKeys} onClick={onOpenSettings} close={close} />
      {onOpenUsage && <MenuItem glyph="UsageGaugeMiddle" label={t.usage} onClick={onOpenUsage} close={close} />}

      <div className="relative" onMouseEnter={showLanguage} onMouseLeave={submenu.hide}>
        <button onClick={showLanguage} className={cn(ROW, languageOpen ? "bg-bg-200" : "hover:bg-bg-200")}>
          <ClaudeIcon name="Globe" className="w-5 h-5 text-text-200 shrink-0" />
          <span className="flex-1 text-left">{t.language}</span>
          <ClaudeIcon name="CaretRight" className="w-3.5 h-3.5 text-text-400" />
        </button>
        {languageOpen && (
          <div
            data-mod-menu
            onMouseEnter={showLanguage}
            onMouseLeave={submenu.hide}
            className="absolute left-full bottom-0 ml-1 w-56 max-h-[70vh] overflow-y-auto custom-scrollbar bg-bg-100 border border-bg-300 rounded-[5px] shadow-2xl z-[70] p-1.5"
          >
            {LANGUAGES.map((l) => (
              <button
                key={l.code}
                onClick={() => {
                  submenu.close();
                  onSelectLanguage(l.code);
                }}
                className={cn(ROW, "justify-between gap-2 hover:bg-bg-200")}
              >
                <span>{l.label}</span>
                {language === l.code && <Check className="w-3.5 h-3.5 text-accent shrink-0" />}
              </button>
            ))}
          </div>
        )}
      </div>

      <HelpMenu
        language={language}
        open={submenu.open === "help"}
        onShow={() => submenu.show("help")}
        onHide={submenu.hide}
        close={close}
        onOpenHelp={onOpenHelp}
        onOpenShortcuts={onOpenShortcuts}
        onOpenChangelog={onOpenChangelog}
        onOpenPrivacy={onOpenPrivacy}
      />
      <MenuItem glyph="Comment" label={t.sendFeedback} onClick={onSendFeedback} close={close} />
      <div className="h-px bg-bg-300 my-1" />
      <MenuItem glyph="Logout" label={t.logOut} onClick={onSignOut} close={close} />
    </div>
  );
}
