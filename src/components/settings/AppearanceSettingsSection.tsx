import { useAppearance, setAppearance, CODE_FONT_SIZES, CODE_THEMES, DEFAULT_CODE_FONT_SIZE, codePaletteFor, MONO_STACK, SERIF_STACK, type CodeFontSize, type Contrast, type InterfaceFont, type TranscriptTextSize, type ChatWidth, type CodeTheme, type ReduceMotion, type ResponseFont, type ServerFillChoice } from "@/lib/appearance";
import { ServerFillSample } from "./ServerFillSample";
import { tokenize } from "@/lib/highlight";
import type { AmbientKind, AmbientVolume } from "@/lib/ambientSound";
import { useTranslations } from "@/lib/i18n";
import { useTheme, type ThemePreference } from "@/lib/theme";
import { PaneGroup, PaneRow, PaneSegmented, SettingsToggle, paneFieldClass } from "./settingsControls";
import { useSettingAnchor } from "./useSettingAnchor";
import { ThemeColorsCard } from "./ThemeColorsCard";
import { SettingSelect } from "./SettingSelect";
import { PaneIcon, type PaneIconName } from "./settingsNavIcons";
import { useSavedField } from "./useSaveOnLeave";
import { CustomThemeCards } from "./CustomThemeCards";
import { cn } from "@/lib/utils";
import { setCustomTheme, useCustomTheme } from "@/themes";

const CODE_PREVIEW_LINES: { ln: string; type: "ctx" | "del" | "add"; code: string }[] = [
  { ln: "1", type: "ctx", code: "function greet(name: string) {" },
  { ln: "2", type: "del", code: '  return "Hello, " + name;' },
  { ln: "2", type: "add", code: "  return `Hello, ${name}!`;" },
  { ln: "3", type: "ctx", code: "}" },
];

/** A few lines of a diff in a code theme: a removed line marked red at its left edge, an added
 *  one green. */
function CodeThemePreview({ theme }: { theme: CodeTheme }) {
  const p = codePaletteFor(theme);
  const style = {
    "--code-bg": p.bg, "--code-plain": p.plain, "--code-line": p.line,
    "--code-addBg": p.addBg, "--code-delBg": p.delBg, "--code-comment": p.comment,
    "--code-string": p.string, "--code-keyword": p.keyword, "--code-tag": p.tag,
    "--code-attr": p.attr, "--code-number": p.number, "--code-func": p.func,
  } as React.CSSProperties;
  return (
    <pre
      style={style}
      className="w-full overflow-x-auto rounded-[8px] border border-text-100/[0.08] py-2 text-[12px] leading-[18px] font-mono whitespace-pre bg-[color:var(--code-bg)] text-[color:var(--code-plain)]"
    >
      {CODE_PREVIEW_LINES.map((l, i) => (
        <div
          key={i}
          className={`flex border-l-[3px] pr-2 ${l.type === "add" ? "border-green-500 bg-[color:var(--code-addBg)]" : l.type === "del" ? "border-red-500 bg-[color:var(--code-delBg)]" : "border-transparent"}`}
        >
          <span className="select-none w-8 shrink-0 pr-3 text-right text-[color:var(--code-line)]">{l.ln}</span>
          <span className="min-w-0">
            {tokenize(l.code, "ts").map((t, j) => (
              <span key={j} className={t.cls}>{t.text}</span>
            ))}
          </span>
        </div>
      ))}
    </pre>
  );
}

const THEMES: { id: ThemePreference; icon: PaneIconName }[] = [
  { id: "auto", icon: "computer" },
  { id: "light", icon: "sun" },
  { id: "dark", icon: "moon" },
  { id: "pink", icon: "heart" },
];

/** Settings › Appearance: theme and colors, fonts and sizes, accessibility, and how code looks. */
export function AppearanceSettingsSection() {
  const t = useTranslations().settings;
  const ap = t.appearancePane;
  const g = t.generalPage;
  const a = t.appearance;
  const cs = useTranslations().codeSettings;
  const tChatUi = useTranslations().chatUi;
  const { preference, resolved, setPreference } = useTheme();
  const custom = useCustomTheme();
  const colorMode = resolved.startsWith("high-contrast") ? resolved : custom?.mode ?? resolved;
  const appearance = useAppearance();
  const codeFontField = useSavedField(appearance.codeFont, (codeFont) => setAppearance({ codeFont }));
  const codeGroup = useSettingAnchor("codeAppearance");
  const themeValue = custom?.mode ?? preference;
  const px = (size: number) => ap.codeFontSizePx.replace("{size}", String(size));
  const themeLabel = (id: ThemePreference) => (id === "auto" ? a.auto : id === "light" ? a.light : id === "pink" ? a.pink : a.dark);

  return (
    <div>
      {/* The pane names its page in the menu, not over the content. */}
      <h2 className="sr-only">{t.appearanceNav}</h2>
      <PaneGroup title={cs.generalTitle}>
        <PaneRow label={ap.theme}>
          <PaneSegmented<ThemePreference>
            ariaLabel={ap.theme}
            value={themeValue}
            options={THEMES.map((x) => ({ id: x.id, label: themeLabel(x.id), icon: <PaneIcon name={x.icon} className="size-5" /> }))}
            onChange={(next) => {
              if (next === themeValue) return;
              // A picture fixes its own mode. An explicit switch returns to the built-in themes.
              if (custom) setCustomTheme(null);
              setPreference(next);
            }}
          />
        </PaneRow>
        {(colorMode === "light" || colorMode === "dark") && (
          <ThemeColorsCard key={custom?.id ?? colorMode} mode={colorMode} custom={custom} />
        )}
        <div>
          <PaneRow label={ap.customThemes} desc={ap.customThemesDesc} />
          <CustomThemeCards ariaLabel={ap.customThemes} noneLabel={ap.customThemeNone} />
        </div>
        <PaneRow label={ap.interfaceFont} desc={ap.interfaceFontDesc}>
          <SettingSelect<InterfaceFont>
            pane
            ariaLabel={ap.interfaceFont}
            value={appearance.interfaceFont}
            options={[
              { id: "sans", label: cs.interfaceFontSans, font: '"Inter Variable", "Inter", system-ui, sans-serif' },
              { id: "system", label: cs.interfaceFontSystem, font: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif' },
            ]}
            onChange={(v) => setAppearance({ interfaceFont: v })}
          />
        </PaneRow>
        <PaneRow label={ap.responseFont}>
          <SettingSelect<ResponseFont>
            pane
            ariaLabel={ap.responseFont}
            value={appearance.responseFont}
            options={[
              { id: "default", label: g.chatFonts.system },
              { id: "serif", label: g.chatFonts.serif, font: SERIF_STACK },
              { id: "mono", label: g.chatFonts.mono, font: MONO_STACK },
            ]}
            onChange={(v) => setAppearance({ responseFont: v })}
          />
        </PaneRow>
        <PaneRow label={ap.transcriptWidth} desc={ap.transcriptWidthDesc}>
          <SettingSelect<ChatWidth>
            pane
            ariaLabel={ap.transcriptWidth}
            value={appearance.chatWidth}
            options={[
              { id: "narrow", label: tChatUi.widthNarrow },
              { id: "comfortable", label: tChatUi.widthComfortable },
              { id: "wide", label: tChatUi.widthWide },
            ]}
            onChange={(v) => setAppearance({ chatWidth: v })}
          />
        </PaneRow>
        <PaneRow label={cs.transcriptSizeTitle} desc={cs.transcriptSizeDesc}>
          <SettingSelect<TranscriptTextSize>
            pane
            ariaLabel={cs.transcriptSizeTitle}
            value={appearance.transcriptTextSize}
            options={[
              { id: "small", label: cs.sizeSmall },
              { id: "medium", label: cs.sizeMedium },
              { id: "large", label: cs.sizeLarge },
            ]}
            onChange={(v) => setAppearance({ transcriptTextSize: v })}
          />
        </PaneRow>
        <PaneRow label={cs.themeSoundTitle} desc={cs.themeSoundDesc}>
          <SettingSelect<"off" | AmbientKind>
            pane
            ariaLabel={cs.themeSoundTitle}
            value={appearance.themeSound}
            options={[
              { id: "off", label: cs.themeSoundOff },
              { id: "rain", label: cs.themeSoundRain },
              { id: "campfire", label: cs.themeSoundCampfire },
              { id: "ambience", label: cs.themeSoundAmbience },
            ]}
            onChange={(v) => setAppearance({ themeSound: v })}
          />
        </PaneRow>
        {appearance.themeSound !== "off" && (
          <PaneRow label={cs.themeSoundVolumeTitle}>
            <SettingSelect<AmbientVolume>
              pane
              ariaLabel={cs.themeSoundVolumeTitle}
              value={appearance.themeSoundVolume}
              options={[
                { id: "low", label: cs.volumeLow },
                { id: "medium", label: cs.volumeMedium },
                { id: "high", label: cs.volumeHigh },
              ]}
              onChange={(v) => setAppearance({ themeSoundVolume: v })}
            />
          </PaneRow>
        )}
        <PaneRow label={cs.serverFillTitle} desc={cs.serverFillDesc}>
          <SettingSelect<ServerFillChoice>
            pane
            ariaLabel={cs.serverFillTitle}
            value={appearance.serverFill}
            options={[
              { id: "sparks", label: cs.serverFillSparks },
              { id: "liquid", label: cs.serverFillLiquid },
              { id: "swarm", label: cs.serverFillSwarm },
              { id: "sand", label: cs.serverFillSand },
              { id: "random", label: cs.serverFillRandom },
              { id: "off", label: cs.serverFillOff },
            ]}
            onChange={(v) => setAppearance({ serverFill: v })}
          />
        </PaneRow>
        {appearance.serverFill !== "off" && <ServerFillSample choice={appearance.serverFill} />}
      </PaneGroup>

      <PaneGroup title={cs.accessibilityTitle}>
        <PaneRow label={ap.motion} desc={ap.motionDesc}>
          <SettingSelect<ReduceMotion>
            pane
            ariaLabel={ap.motion}
            value={appearance.reduceMotion}
            options={[
              { id: "system", label: cs.motionSystem },
              { id: "on", label: ap.motionReduced },
              { id: "off", label: ap.standard },
            ]}
            onChange={(v) => setAppearance({ reduceMotion: v })}
          />
        </PaneRow>
        <PaneRow label={ap.contrast} desc={ap.contrastDesc}>
          <SettingSelect<Contrast>
            pane
            ariaLabel={ap.contrast}
            value={appearance.contrast}
            options={[
              { id: "system", label: cs.motionSystem },
              { id: "increased", label: ap.contrastIncreased },
            ]}
            onChange={(v) => setAppearance({ contrast: v })}
          />
        </PaneRow>
        <PaneRow label={ap.popups} desc={ap.popupsDesc}>
          <SettingSelect<"auto" | "keep">
            pane
            ariaLabel={ap.popups}
            value={appearance.keepPopups ? "keep" : "auto"}
            options={[
              { id: "auto", label: ap.popupsAuto },
              { id: "keep", label: ap.popupsKeep },
            ]}
            onChange={(v) => setAppearance({ keepPopups: v === "keep" })}
          />
        </PaneRow>
        <PaneRow label={ap.dynamicTitle} desc={cs.dynamicChatsDesc}>
          <SettingsToggle
            checked={appearance.dynamicConversations}
            onChange={(v) => setAppearance({ dynamicConversations: v })}
            label={ap.dynamicTitle}
          />
        </PaneRow>
        <PaneRow label={ap.scrollOnSend} desc={ap.scrollOnSendDesc}>
          <SettingsToggle
            checked={appearance.scrollOnSend}
            onChange={(v) => setAppearance({ scrollOnSend: v })}
            label={ap.scrollOnSend}
          />
        </PaneRow>
      </PaneGroup>

      <div ref={codeGroup}>
        <PaneGroup title={cs.codeGroupTitle}>
          <div className="grid grid-cols-2 gap-3 py-3">
            {(["light", "dark"] as const).map((mode) => (
              <div key={mode} className="min-w-0 space-y-2">
                <SettingSelect<CodeTheme>
                  pane
                  filled
                  align="left"
                  ariaLabel={mode === "dark" ? cs.darkThemeTitle : cs.lightThemeTitle}
                  value={mode === "dark" ? appearance.codeThemeDark : appearance.codeThemeLight}
                  options={CODE_THEMES.filter((x) => x.mode === mode).map((x) => ({ id: x.id, label: x.label }))}
                  onChange={(v) => setAppearance(mode === "dark" ? { codeThemeDark: v } : { codeThemeLight: v })}
                />
                <CodeThemePreview theme={mode === "dark" ? appearance.codeThemeDark : appearance.codeThemeLight} />
              </div>
            ))}
          </div>
          <PaneRow label={ap.codeFont} desc={ap.codeFontDesc}>
            <input type="text" aria-label={ap.codeFont} className={cn(paneFieldClass, "w-[224px]")} placeholder={cs.codeFontPlaceholder} {...codeFontField} />
          </PaneRow>
          <PaneRow label={ap.codeFontSize} desc={ap.codeFontSizeDesc}>
            <SettingSelect<`${CodeFontSize}`>
              pane
              ariaLabel={ap.codeFontSize}
              value={`${appearance.codeFontSize}`}
              options={CODE_FONT_SIZES.map((size) => ({
                id: `${size}`,
                label: size === DEFAULT_CODE_FONT_SIZE ? ap.codeFontSizeDefault.replace("{size}", px(size)) : px(size),
              }))}
              onChange={(v) => setAppearance({ codeFontSize: Number(v) as CodeFontSize })}
            />
          </PaneRow>
        </PaneGroup>
      </div>
    </div>
  );
}
