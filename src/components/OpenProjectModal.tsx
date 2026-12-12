import { PromptDialog } from "@/components/ui/prompt-dialog";
import { useTranslations } from "@/lib/i18n";

export function OpenProjectModal({
  onOpen,
  onCancel,
}: {
  onOpen: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations().modals;
  return (
    <PromptDialog
      title={t.openProjectTitle}
      body={t.openProjectDesc}
      cancelLabel={t.cancel}
      confirmLabel={t.openFolder}
      onCancel={onCancel}
      onConfirm={onOpen}
    />
  );
}

export default OpenProjectModal;
