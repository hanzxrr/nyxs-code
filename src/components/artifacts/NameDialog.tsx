import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogFooter, DialogTitle } from "@/components/ui/dialog";
import { ARTIFACT_NAME_MAX } from "@/lib/artifacts/types";

/** A dialog that asks for one name (rename an artifact, a new folder). */
export function NameDialog({
  title,
  label,
  initial,
  confirmLabel,
  cancelLabel,
  onSubmit,
  onCancel,
}: {
  title: string;
  label: string;
  initial: string;
  confirmLabel: string;
  cancelLabel: string;
  onSubmit: (name: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initial);
  const inputRef = useRef<HTMLInputElement>(null);
  const ok = value.trim().length > 0;
  return (
    <Dialog open onClose={onCancel} initialFocus={inputRef} stacked className="max-w-sm" label={title}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (ok) onSubmit(value);
        }}
      >
        <div className="px-4 pt-4">
          <DialogTitle className="text-[15px] font-semibold">{title}</DialogTitle>
          <label className="mt-3 block text-[13px] text-text-300">
            {label}
            <input
              ref={inputRef}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              onFocus={(e) => e.currentTarget.select()}
              maxLength={ARTIFACT_NAME_MAX}
              className="mt-1.5 block h-9 w-full rounded-[6px] border border-bg-300 bg-bg-0 px-2.5 text-[14px] text-text-100 outline-none focus:border-accent"
            />
          </label>
        </div>
        <DialogFooter>
          <Button variant="secondary" onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button type="submit" variant="primary" disabled={!ok}>
            {confirmLabel}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}
