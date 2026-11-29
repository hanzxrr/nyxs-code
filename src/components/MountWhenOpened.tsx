import { Suspense, useState, type ReactNode } from "react";

/** Mounts `children` from the first time `open` is true and keeps them mounted after, so a
 *  dialog loaded with `lazy()` fetches its code when it's first opened instead of at start-up.
 *  The dialogs it wraps render nothing while closed, so closing and opening work as before. */
export function MountWhenOpened({ open, children }: { open: boolean; children: ReactNode }) {
  const [opened, setOpened] = useState(open);
  if (open && !opened) setOpened(true);
  return opened ? <Suspense fallback={null}>{children}</Suspense> : null;
}
