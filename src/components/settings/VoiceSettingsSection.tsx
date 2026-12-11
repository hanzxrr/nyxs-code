import { useEffect, useState } from "react";
import { useTranslations } from "@/lib/i18n";
import { describeError } from "@/lib/ipc";
import { connectedVoiceServices, disconnectVoiceService, VOICE_SERVICES, type VoiceService } from "@/lib/voiceKeys";
import { VoiceServiceKeyDialog } from "./VoiceServiceKeyDialog";
import { PaneGroup, PaneRow, paneButtonClass } from "./settingsControls";

/** The voices a video can be narrated with, as a group of rows under `title`: Nyxs' free voice
 *  and the services that take the user's key. */
export function VoiceSettingsSection({ title }: { title?: string }) {
  const t = useTranslations();
  const v = t.voiceSettings;
  // Null until it's known: a connected service must not offer Connect for a moment.
  const [connected, setConnected] = useState<VoiceService[] | null>(null);
  const [asking, setAsking] = useState<VoiceService | null>(null);
  const [busy, setBusy] = useState<VoiceService | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let gone = false;
    connectedVoiceServices()
      .then((c) => !gone && setConnected(c))
      .catch((e) => {
        if (gone) return;
        setConnected([]);
        setError(describeError(e, t));
      });
    return () => {
      gone = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once; a language change doesn't change it
  }, []);

  const disconnect = async (service: VoiceService) => {
    setBusy(service);
    setError(null);
    try {
      await disconnectVoiceService(service);
      setConnected((c) => (c ?? []).filter((s) => s !== service));
    } catch (e) {
      setError(describeError(e, t));
    } finally {
      setBusy(null);
    }
  };

  const about: Record<VoiceService, string> = { cartesia: v.cartesiaDesc, elevenlabs: v.elevenlabsDesc };

  return (
    <PaneGroup title={title}>
      <PaneRow label={v.nyxsVoice} desc={v.nyxsVoiceDesc}>
        <span className="rounded-[6px] bg-text-100/[0.07] px-1.5 py-0.5 text-[12px] text-text-300">{v.free}</span>
      </PaneRow>
      {VOICE_SERVICES.map(({ id, name }) => {
        const on = connected?.includes(id) ?? false;
        return (
          <PaneRow
            key={id}
            label={name}
            desc={
              <span className="flex items-center gap-1.5">
                {on && <span className="size-1.5 shrink-0 rounded-full bg-green-500" />}
                {on ? t.settings.providerConnected : about[id]}
              </span>
            }
          >
            {connected &&
              (on ? (
                <button type="button" className={paneButtonClass} onClick={() => void disconnect(id)} disabled={busy === id} aria-label={`${t.settings.disconnect} ${name}`}>
                  {t.settings.disconnect}
                </button>
              ) : (
                <button type="button" className={paneButtonClass} onClick={() => setAsking(id)} aria-label={`${t.settings.connect} ${name}`}>
                  {t.settings.connect}
                </button>
              ))}
          </PaneRow>
        );
      })}
      {error && <p role="alert" className="py-2 text-[14px] text-danger">{error}</p>}
      {asking && (
        <VoiceServiceKeyDialog
          service={asking}
          onClose={() => setAsking(null)}
          onConnected={() => {
            setConnected((c) => [...(c ?? []), asking]);
            setAsking(null);
            setError(null);
          }}
        />
      )}
    </PaneGroup>
  );
}
