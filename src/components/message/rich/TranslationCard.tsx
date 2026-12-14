import { memo, useEffect, useMemo, useState } from "react";
import { Square, Volume2 } from "lucide-react";
import { useTranslations } from "@/lib/i18n";
import { copyText } from "@/lib/rich/copyText";
import { parseTranslation } from "@/lib/rich/translation";
import { CodeBlock } from "../markdown";
import { CopyAction } from "./CardAction";
import { CardSkeleton } from "./CardSkeleton";

/** The computer's voice for a language, once its voices are known. */
function useVoice(lang: string | undefined): SpeechSynthesisVoice | null {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  useEffect(() => {
    const synth = window.speechSynthesis as SpeechSynthesis | undefined;
    if (!synth || !lang) return;
    const read = () => setVoices(synth.getVoices());
    read();
    synth.addEventListener("voiceschanged", read);
    return () => synth.removeEventListener("voiceschanged", read);
  }, [lang]);
  if (!lang) return null;
  const want = lang.toLowerCase();
  const code = (v: SpeechSynthesisVoice) => v.lang.toLowerCase().replace("_", "-");
  return voices.find((v) => code(v) === want) ?? voices.find((v) => code(v).split("-")[0] === want.split("-")[0]) ?? null;
}

function Listen({ text, voice }: { text: string; voice: SpeechSynthesisVoice }) {
  const t = useTranslations().richBlocks;
  const [speaking, setSpeaking] = useState(false);
  useEffect(() => () => window.speechSynthesis.cancel(), []);
  const toggle = () => {
    window.speechSynthesis.cancel();
    if (speaking) {
      setSpeaking(false);
      return;
    }
    const say = new SpeechSynthesisUtterance(text);
    say.voice = voice;
    say.lang = voice.lang;
    say.onend = () => setSpeaking(false);
    say.onerror = () => setSpeaking(false);
    setSpeaking(true);
    window.speechSynthesis.speak(say);
  };
  const label = speaking ? t.stopListening : t.listen;
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={label}
      data-tooltip={label}
      className="inline-flex h-6 w-6 items-center justify-center rounded-[6px] text-text-400 transition-colors hover:bg-bg-200 hover:text-text-100"
    >
      {speaking ? <Square className="h-3 w-3 fill-current" /> : <Volume2 className="h-4 w-4" />}
    </button>
  );
}

const SIDE = "min-w-0 flex-1 px-4 pb-4 pt-2";
const HEAD = "flex h-8 items-center justify-between gap-2 text-[12px] text-text-400";

/** A ```translation block: the text and its translation side by side, to copy and to hear. */
export const TranslationCard = memo(function TranslationCard({ source, closed }: { source: string; closed: boolean }) {
  const t = useTranslations().richBlocks;
  const tr = useMemo(() => (closed ? parseTranslation(source) : null), [source, closed]);
  const voice = useVoice(tr?.lang);
  if (!closed) return <CardSkeleton kind="translation" label={t.writing} />;
  if (!tr) return <CodeBlock lang="json" content={source} />;
  return (
    <div className="@container my-3 w-full overflow-hidden rounded-[8px] border border-bg-300 bg-bg-100">
      <div className="flex flex-col @min-[30rem]:flex-row">
        <div className={SIDE}>
          <div className={HEAD}>
            <span className="inline-block first-letter:uppercase">{tr.from}</span>
          </div>
          <p dir="auto" className="whitespace-pre-wrap break-words text-[15px] leading-6 text-text-300">
            {tr.source}
          </p>
        </div>
        <div className={`${SIDE} border-t border-bg-300 @min-[30rem]:border-l @min-[30rem]:border-t-0`}>
          <div className={HEAD}>
            <span className="inline-block first-letter:uppercase">{tr.to}</span>
            <span className="-mr-1.5 ml-auto flex gap-0.5">
              {voice && <Listen text={tr.text} voice={voice} />}
              <CopyAction label={t.copyTranslation} copy={() => copyText(tr.text)} />
            </span>
          </div>
          <p dir="auto" lang={tr.lang} className="whitespace-pre-wrap break-words text-[15px] leading-6 text-text-100">
            {tr.text}
          </p>
          {tr.pronunciation && <p className="mt-1.5 text-[13px] leading-[19px] text-text-400">{tr.pronunciation}</p>}
        </div>
      </div>
    </div>
  );
});
