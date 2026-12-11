import { useEffect, useRef } from "react";
import { consumePendingHighlight, onSettingHighlight } from "@/lib/settingsHighlight";

/** A ref for a group that a link can open Settings on (`requestSettingHighlight(key)`): it
 *  scrolls into view when its page opens for it, or when asked while the page is open. */
export function useSettingAnchor<T extends HTMLElement = HTMLDivElement>(key: string) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const show = () => ref.current?.scrollIntoView({ block: "start" });
    if (consumePendingHighlight(key)) show();
    return onSettingHighlight(key, show);
  }, [key]);
  return ref;
}
