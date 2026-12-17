import type { ReactNode } from "react";
import { ClaudeIcon } from "@/components/ui/ClaudeIcon";
import { useHoverSubmenu } from "@/components/sidebar/useHoverSubmenu";
import { useTranslations } from "@/lib/i18n";
import { useShortcutLabel } from "@/lib/keyBindings";
import { openExternalUrl } from "@/lib/openExternal";
import { GITHUB_REPO_URL, siteUrl } from "@/lib/siteLinks";
import { cn } from "@/lib/utils";

const ROW = "w-full flex items-center gap-2.5 px-2 py-1.5 rounded-[5px] text-[13px] text-text-100 transition-colors";
const PANEL = "absolute left-full bottom-0 ml-1 bg-bg-100 border border-bg-300 rounded-[5px] shadow-2xl z-[70] p-1.5";

/** A text-only row of the submenu; an external link shows the out-of-app arrow on the right. */
function Row({ label, hint, external, onSelect }: { label: string; hint?: ReactNode; external?: boolean; onSelect: () => void }) {
  return (
    <button type="button" role="menuitem" onClick={onSelect} className={cn(ROW, "hover:bg-bg-200")}>
      <span className="flex-1 text-left truncate">{label}</span>
      {hint && <span className="text-[11px] text-text-500">{hint}</span>}
      {external && <ClaudeIcon name="ArrowOutSquare" className="w-3.5 h-3.5 text-text-500 shrink-0" />}
    </button>
  );
}

const Separator = () => <div className="h-px bg-bg-300 my-1" />;

/**
 * "Help" row of the account menu: a submenu with help, the keyboard shortcuts and the changelog,
 * then nyxs.dev's pages (in the app's language) and the repo, then the privacy settings and a
 * "Legal" submenu with the policies. Pages open in the system browser. Whether it is open belongs
 * to the account menu, which keeps a single submenu open at a time.
 */
export function HelpMenu({
  language,
  open,
  onShow,
  onHide,
  close,
  onOpenHelp,
  onOpenShortcuts,
  onOpenChangelog,
  onOpenPrivacy,
}: {
  language: string;
  open: boolean;
  onShow: () => void;
  onHide: () => void;
  close: () => void;
  onOpenHelp?: () => void;
  onOpenShortcuts?: () => void;
  onOpenChangelog: () => void;
  onOpenPrivacy?: () => void;
}) {
  const t = useTranslations().sidebar;
  const shortcutsKeys = useShortcutLabel("openShortcuts");
  const legal = useHoverSubmenu<"legal">();
  const showLegal = () => legal.show("legal");
  const legalOpen = legal.open === "legal";
  const run = (action?: () => void) => {
    action?.();
    legal.close();
    close();
  };
  const go = (url: string) => run(() => openExternalUrl(url));

  return (
    <div className="relative" onMouseEnter={onShow} onMouseLeave={onHide}>
      <button
        type="button"
        onClick={onShow}
        aria-haspopup="menu"
        aria-expanded={open}
        className={cn(ROW, open ? "bg-bg-200" : "hover:bg-bg-200")}
      >
        <ClaudeIcon name="Help" className="w-5 h-5 text-text-200 shrink-0" />
        <span className="flex-1 text-left">{t.help}</span>
        <ClaudeIcon name="CaretRight" className="w-3.5 h-3.5 text-text-400" />
      </button>
      {open && (
        <div data-mod-menu role="menu" onMouseEnter={onShow} onMouseLeave={onHide} className={cn(PANEL, "w-60")}>
          {onOpenHelp && <Row label={t.getHelp} onSelect={() => run(onOpenHelp)} />}
          {onOpenShortcuts && <Row label={t.linkShortcuts} hint={shortcutsKeys} onSelect={() => run(onOpenShortcuts)} />}
          <Row label={t.viewChangelog} onSelect={() => run(onOpenChangelog)} />
          <Separator />
          <Row label={t.linkDocs} external onSelect={() => go(siteUrl("docs", language))} />
          <Row label={t.linkQuickstart} external onSelect={() => go(siteUrl("quickstart", language))} />
          <Row label={t.linkBlog} external onSelect={() => go(siteUrl("blog", language))} />
          <Row label="GitHub" external onSelect={() => go(GITHUB_REPO_URL)} />
          <Separator />
          {onOpenPrivacy && <Row label={t.privacyChoices} onSelect={() => run(onOpenPrivacy)} />}
          <div className="relative" onMouseEnter={showLegal} onMouseLeave={legal.hide}>
            <button
              type="button"
              role="menuitem"
              onClick={showLegal}
              aria-haspopup="menu"
              aria-expanded={legalOpen}
              className={cn(ROW, legalOpen ? "bg-bg-200" : "hover:bg-bg-200")}
            >
              <span className="flex-1 text-left">{t.legal}</span>
              <ClaudeIcon name="CaretRight" className="w-3.5 h-3.5 text-text-400" />
            </button>
            {legalOpen && (
              <div data-mod-menu role="menu" onMouseEnter={showLegal} onMouseLeave={legal.hide} className={cn(PANEL, "w-56")}>
                <Row label={t.linkPrivacy} external onSelect={() => go(siteUrl("privacy", language))} />
                <Row label={t.linkTerms} external onSelect={() => go(siteUrl("terms", language))} />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
