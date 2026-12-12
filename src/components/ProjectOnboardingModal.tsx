import { PromptDialog } from "@/components/ui/prompt-dialog";
import { useTranslations } from "@/lib/i18n";

export function ProjectOnboardingModal({
  name,
  onCreate,
  onDismiss,
}: {
  name: string;
  onCreate: () => void;
  onDismiss: () => void;
}) {
  const t = useTranslations().modals;
  return (
    <PromptDialog
      title={t.onboardingTitle}
      body={t.onboardingDesc.replace("{name}", () => name)}
      cancelLabel={t.onboardingDismiss}
      confirmLabel={t.onboardingCreate}
      onCancel={onDismiss}
      onConfirm={onCreate}
    />
  );
}

export default ProjectOnboardingModal;
