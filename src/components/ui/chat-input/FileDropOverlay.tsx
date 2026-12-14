import { createPortal } from "react-dom";
import { useTranslations } from "@/lib/i18n";

/** Over the whole chat while files are dragged onto it. It takes no pointer events, so the drag
 *  still reaches the chat below. The blue is fixed, not the theme's accent: the pill's white text
 *  has to read on it in every theme. */
export function FileDropOverlay({ zone }: { zone: Element }) {
  const t = useTranslations().chatInput;
  return createPortal(
    <div
      data-file-drop-overlay
      className="pointer-events-none absolute inset-[9px] z-50 flex items-center justify-center rounded-[8px] border-2 border-[#257de0] bg-bg-0/40 shadow-[0_0_0_1px_rgb(0_0_0/0.2),inset_0_0_24px_rgb(37_125_224/0.18)] backdrop-blur-[2px]"
    >
      <span className="rounded-full bg-[#257de0] px-[9px] py-1 text-center text-[14px] font-bold leading-5 text-white">{t.dropFiles}</span>
    </div>,
    zone,
  );
}
