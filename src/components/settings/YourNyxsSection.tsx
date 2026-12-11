import { useEffect, useRef, useState } from "react";
import { loadGlobalConfig, updateGeneralPreferences } from "@/lib/globalConfig";
import { useTranslations } from "@/lib/i18n";
import { SectionTitle } from "./settingsControls";
import { fieldInputClass } from "./fieldClasses";
import { useSaveOnLeave } from "./useSaveOnLeave";

/** Settings › Your Nyxs: the instructions Nyxs keeps in mind in every chat. */
export function YourNyxsSection() {
  const t = useTranslations().settings;
  const g = t.generalPage;
  const [text, setText] = useState("");
  // The instructions as last saved, to tell whether they are still unsaved when Settings closes.
  const stored = useRef("");

  useEffect(() => {
    void loadGlobalConfig().then((cfg) => {
      const saved = cfg.general?.customInstructions ?? "";
      stored.current = saved;
      setText(saved);
    });
  }, []);

  const save = (customInstructions: string) => {
    if (customInstructions === stored.current) return;
    stored.current = customInstructions;
    void updateGeneralPreferences({ customInstructions });
  };

  useSaveOnLeave(() => save(text));

  return (
    <div>
      <SectionTitle>{t.yourNyxs}</SectionTitle>
      <section>
        <h3 className="text-base font-semibold text-text-100 mb-1">{g.customInstructions}</h3>
        <p className="text-[12px] text-text-400 mb-2">{g.customInstructionsDesc}</p>
        <textarea
          rows={6}
          aria-label={g.customInstructions}
          className={`${fieldInputClass} resize-y min-h-[120px]`}
          placeholder={g.customInstructionsPlaceholder}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={(e) => save(e.target.value)}
        />
      </section>
    </div>
  );
}
