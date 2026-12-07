import { getLanguage, getTranslations } from "@/lib/i18n";

/** Selects the text field of the inspector once the placed clip shows there, to type over the sample. */
export function focusClipText(): void {
  const label = getTranslations(getLanguage()).videoPanel.text;
  let tries = 0;
  const find = () => {
    const field = document.querySelector<HTMLTextAreaElement>(`textarea[aria-label="${CSS.escape(label)}"]`);
    if (field) {
      field.focus();
      field.select();
    } else if (++tries < 20) requestAnimationFrame(find);
  };
  requestAnimationFrame(find);
}
