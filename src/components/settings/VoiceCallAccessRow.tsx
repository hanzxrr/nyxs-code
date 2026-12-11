import { useEffect, useState } from "react";
import { useTranslations } from "@/lib/i18n";
import { describeError } from "@/lib/ipc";
import { enableVoiceAccess, readVoiceAccess, type VoiceAccess } from "@/lib/claudeVoice/access";
import { PaneRow, paneButtonClass } from "./settingsControls";

/** Settings › Capabilities › Voice: whether voice calls with Claude's voice assistant are on for
 *  the Claude login, and the button that turns them on (one renewal of the login). */
export function VoiceCallAccessRow() {
  const t = useTranslations();
  const cp = t.settings.capabilitiesPane;
  // Null until it's known: a login that has it must not offer the button for a moment.
  const [access, setAccess] = useState<VoiceAccess | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let gone = false;
    readVoiceAccess()
      .then((a) => !gone && setAccess(a))
      .catch(() => !gone && setAccess({ signedIn: false, voice: false }));
    return () => {
      gone = true;
    };
  }, []);

  const enable = async () => {
    setBusy(true);
    setError(null);
    try {
      setAccess(await enableVoiceAccess());
    } catch (e) {
      setError(describeError(e, t));
      // The login may have changed (renewed, or saved as a copy): read it again.
      readVoiceAccess().then(setAccess).catch(() => undefined);
    } finally {
      setBusy(false);
    }
  };

  const on = access?.voice ?? false;
  const desc = on ? (
    <span className="flex items-center gap-1.5">
      <span className="size-1.5 shrink-0 rounded-full bg-green-500" />
      {cp.voiceCallsOn}
    </span>
  ) : access && !access.signedIn ? (
    cp.voiceCallsSignIn
  ) : (
    cp.voiceCallsDesc
  );

  return (
    <>
      <PaneRow label={cp.voiceCalls} desc={desc}>
        {access?.signedIn && !on && (
          <button type="button" className={paneButtonClass} onClick={() => void enable()} disabled={busy}>
            {busy ? cp.voiceCallsEnabling : cp.voiceCallsEnable}
          </button>
        )}
      </PaneRow>
      {error && (
        <p role="alert" className="py-2 text-[14px] text-danger">
          {error}
        </p>
      )}
    </>
  );
}
