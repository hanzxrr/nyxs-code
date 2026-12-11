import { useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";

/** The installed version, or null outside the desktop app (nothing installed to read). */
export function useInstalledVersion(): string | null {
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void getVersion().then((v) => { if (alive) setVersion(v); }, () => {});
    return () => { alive = false; };
  }, []);
  return version;
}
