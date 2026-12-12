import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { loadGlobalConfig, updateGeneralPreferences } from "@/lib/globalConfig";
import { useTranslations } from "@/lib/i18n";
import { openPersonalMemory } from "@/lib/personalMemory";
import { MAX_INSTRUCTIONS } from "@/lib/prompts/userProfile";
import { useSettings } from "@/lib/useSettings";
import type { MemorySettings } from "@/lib/memorySettings";
import { PaneGroup, PaneRow, SettingsToggle, paneButtonClass } from "./settingsControls";
import { useSaveOnLeave } from "./useSaveOnLeave";

/** Settings › Your Nyxs: the instructions Nyxs keeps in mind in every chat, and its memory:
 *  searching earlier sessions, offering to save what's worth remembering, and the personal
 *  memory file. */
export function YourNyxsSection() {
  const t = useTranslations().settings;
  const g = t.generalPage;
  const y = t.yourNyxsPane;
  const { settings, update } = useSettings();
  const memory = ((settings as { memory?: MemorySettings }).memory ?? {}) as MemorySettings;
  // Only the change goes in: `memory` also holds `paths`, which the merged view mixes in.
  const setMemory = (patch: MemorySettings) => update({ memory: patch } as Parameters<typeof update>[0], "user");
  const [text, setText] = useState("");
  // The instructions as last saved: the buttons show while the text differs from them.
  const [stored, setStored] = useState("");

  useEffect(() => {
    void loadGlobalConfig().then((cfg) => {
      const saved = cfg.general?.customInstructions ?? "";
      setStored(saved);
      setText(saved);
    });
  }, []);

  const changed = text !== stored;
  const save = () => {
    if (!changed) return;
    setStored(text);
    void updateGeneralPreferences({ customInstructions: text });
  };

  // Closing Settings with changes keeps them: only Discard drops what was written.
  useSaveOnLeave(save);

  return (
    <div>
      {/* The pane names its page in the menu, not over the content. */}
      <h2 className="sr-only">{t.yourNyxs}</h2>
      <PaneGroup title={y.instructions}>
        <div className="space-y-3 py-3">
          <p className="text-[14px] leading-5 text-text-300">{g.customInstructionsDesc}</p>
          <textarea
            rows={3}
            aria-label={g.customInstructions}
            // Grows with its text from 88 to 160 px, then scrolls; it can't be dragged to another size.
            className="block min-h-[88px] max-h-[160px] w-full resize-none overflow-y-auto [field-sizing:content] rounded-[8px] bg-text-100/[0.05] px-3 py-2 text-[14px] leading-5 text-text-100 placeholder:text-text-400 outline-none ring-1 ring-inset ring-transparent hover:ring-text-100/10 focus:ring-accent transition-shadow"
            placeholder={g.customInstructionsPlaceholder}
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={MAX_INSTRUCTIONS}
          />
          {changed && (
            <div className="flex items-center gap-2">
              <Button className="bg-text-100 text-bg-0 hover:bg-text-100/90 focus-visible:ring-text-100" onClick={save}>
                {y.saveChanges}
              </Button>
              <Button variant="ghost" onClick={() => setText(stored)}>
                {y.discard}
              </Button>
            </div>
          )}
        </div>
      </PaneGroup>
      <PaneGroup title={y.memory}>
        <PaneRow label={y.searchChats} desc={y.searchChatsDesc}>
          <SettingsToggle checked={memory.searchChats ?? true} onChange={(v) => setMemory({ searchChats: v })} label={y.searchChats} />
        </PaneRow>
        <PaneRow label={y.generateMemory} desc={y.generateMemoryDesc}>
          <SettingsToggle checked={memory.offerToSave ?? true} onChange={(v) => setMemory({ offerToSave: v })} label={y.generateMemory} />
        </PaneRow>
        <PaneRow label={y.nyxsMemory} desc={y.nyxsMemoryDesc}>
          <button type="button" className={paneButtonClass} onClick={() => void openPersonalMemory().catch(() => undefined)}>
            {y.open}
          </button>
        </PaneRow>
      </PaneGroup>
    </div>
  );
}
