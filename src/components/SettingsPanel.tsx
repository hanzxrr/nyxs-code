import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { Dialog, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { type Settings } from "@/lib/settings";
import { type PermissionRule } from "@/lib/permissions";
import { requestSettingHighlight } from "@/lib/settingsHighlight";
import { ConnectorDirectory, McpServersSection } from "./settings/ConnectorDirectory";
import { useTranslations } from "@/lib/i18n";
import { PluginsPanel } from "@/components/PluginsPanel";
import { AccountSection } from "./settings/AccountSection";
import { AppearanceSettingsSection } from "./settings/AppearanceSettingsSection";
import { YourNyxsSection } from "./settings/YourNyxsSection";
import { CapabilitiesSection } from "./settings/CapabilitiesSection";
import { NotificationsSection } from "./settings/NotificationsSection";
import { PrivacySection } from "./settings/PrivacySection";
import { CodeSettingsSection } from "./settings/CodeSettingsSection";
import { DesktopAppSection } from "./settings/DesktopAppSection";
import { ProvidersSection } from "./settings/ProvidersSection";
import { UsageSection } from "./settings/usage/UsageSection";
import { NAV, SECTION_LABEL_KEY, resolveSection, type SectionId } from "./settings/settingsNav";
import { SettingsNavIcon } from "./settings/settingsNavIcons";
import { SettingsSearch } from "./settings/SettingsSearch";
import { revealSettingRow } from "./settings/revealSettingRow";

interface SettingsPanelProps {
  open: boolean;
  settings: Settings;
  onClose: () => void;
  onChange: Dispatch<SetStateAction<Settings>>;
  onWhatsNew?: () => void;
  rules?: PermissionRule[];
  onDeleteRule?: (index: number) => void;
  onClearRules?: () => void;
  workspace?: string | null;

  /** A section id, or one from before the menu was regrouped (see LEGACY_SECTIONS). */
  initialSection?: string;

  onSectionChange?: (sectionId: string) => void;
}

export function SettingsPanel({
  open,
  settings,
  onClose,
  onChange,
  rules = [],
  onDeleteRule,
  onClearRules,
  onWhatsNew,
  workspace,
  initialSection,
  onSectionChange,
}: SettingsPanelProps) {
  const t = useTranslations().settings;
  const [active, setActive] = useState<SectionId>("providers");
  const selectSection = (id: SectionId) => {
    setActive(id);
    onSectionChange?.(id);
  };
  // Opening on a given section picks it (again on every open), set while rendering, not in an effect.
  const wanted = open ? initialSection : undefined;
  // Starts empty, not at `wanted`: mounted already open (App loads it on first open), it still
  // picks the section it was opened on.
  const [shownFor, setShownFor] = useState<string | undefined>(undefined);
  if (wanted !== shownFor) {
    setShownFor(wanted);
    if (wanted) {
      const { section, anchor } = resolveSection(wanted);
      // The group an old link pointed at (Cloud, Music, Voice) scrolls into view once its page mounts.
      if (anchor) requestSettingHighlight(anchor);
      setActive(section);
    }
  }
  // A row picked in the search box: its page opens, then the row scrolls into view and lights up.
  const contentRef = useRef<HTMLDivElement>(null);
  const stopReveal = useRef<(() => void) | null>(null);
  useEffect(() => () => stopReveal.current?.(), []);
  const openResult = (section: SectionId, row?: string, near?: string) => {
    stopReveal.current?.();
    stopReveal.current = null;
    if (section !== active) {
      selectSection(section);
      contentRef.current?.scrollTo?.({ top: 0 });
    }
    if (row) stopReveal.current = revealSettingRow(() => contentRef.current, row, near);
  };

  if (!open) return null;

  const content = () => {
    switch (active) {
      case "cuenta":
        return <AccountSection title={t.account} />;
      case "providers":
        return <ProvidersSection settings={settings} onChange={onChange} />;
      case "uso":
        return <UsageSection settings={settings} />;
      case "apariencia":
        return <AppearanceSettingsSection />;
      case "tunyxs":
        return <YourNyxsSection />;
      case "capacidades":
        return <CapabilitiesSection />;
      case "notificaciones":
        return <NotificationsSection />;
      case "privacidad":
        return <PrivacySection title={t.privacy} workspace={workspace} />;
      case "extensiones":
        return <PluginsPanel workspace={workspace} />;
      case "code":
        return (
          <CodeSettingsSection
            providerSettings={settings}
            rules={rules}
            onDeleteRule={onDeleteRule}
            onClearRules={onClearRules}
            onOpenSection={selectSection}
          />
        );
      case "escritorio":
        return <DesktopAppSection onWhatsNew={onWhatsNew} onOpenSection={selectSection} />;
      default:
        return null;
    }
  };

  return (
    // A dialog over the app (the title bar stays free so the window can still be
    // moved; over an open website it waits for the page, or on Windows cuts a hole in it).
    // Its size: 1024 px wide, which keeps a page's rows at a readable length; on a smaller window it
    // fills what there is (the backdrop keeps a margin around it).
    <Dialog open onClose={onClose} className="max-w-[1024px] h-[min(900px,100%)] overflow-hidden">
        <DialogHeader className="h-11 pl-4 pr-4 pt-0 pb-0 border-b border-bg-300">
          <DialogTitle>{t.title}</DialogTitle>
        </DialogHeader>

        {/* Menus opened from here keep the dialog's own color over a theme's glass (index.css). */}
        <div data-settings-pane className="flex flex-1 min-h-0">
          <nav className="w-[215px] shrink-0 flex flex-col border-r border-text-100/[0.07]">
            <SettingsSearch onPick={openResult} />
            <div className="flex-1 overflow-y-auto custom-scrollbar px-4 pt-2 pb-4">
              {/* Groups split by an inset line, without headings. */}
              {NAV.map((g, gi) => (
                <div key={gi}>
                  {gi > 0 && <div className="mx-3 my-3 border-t border-text-100/[0.1]" />}
                  <ul className="flex flex-col gap-px">
                    {g.items.map((it) => (
                      <li key={it.id}>
                        <button
                          onClick={() => selectSection(it.id)}
                          aria-current={active === it.id ? "page" : undefined}
                          className={`w-full flex min-h-[31px] items-center gap-2 rounded-[8px] py-1 pl-2 pr-1.5 text-left text-[14px] leading-5 font-[450] text-text-100 transition-colors ${active === it.id ? "bg-text-100/10" : "hover:bg-text-100/[0.05]"}`}
                        >
                          <SettingsNavIcon section={it.id} className="size-5 shrink-0" />
                          <span className="min-w-0 flex-1 break-words">{t[SECTION_LABEL_KEY[it.id]] as string}</span>
                          {it.badge && <span className="rounded-[6px] px-1.5 py-0.5 text-[11px] bg-text-100/[0.07] text-text-400">{it.badge}</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </nav>

          {/* Every page fills the same width with the same margins, so none leaves an empty strip. */}
          <div ref={contentRef} className="flex-1 min-w-0 overflow-y-auto custom-scrollbar pl-4 pr-[30px] pt-4 pb-6">{content()}</div>
        </div>
    </Dialog>
  );
}

export default SettingsPanel;

export { ConnectorDirectory, McpServersSection };
