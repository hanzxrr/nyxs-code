import { useEffect, useState } from "react";
import { AudioLines } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTranslations } from "@/lib/i18n";
import { describeError } from "@/lib/ipc";
import { connectedVoiceServices, disconnectVoiceService, VOICE_SERVICES, type VoiceService } from "@/lib/voiceKeys";
import { VoiceServiceKeyDialog } from "./VoiceServiceKeyDialog";
import { VoiceServiceTile } from "./VoiceServiceTile";

/** The voices a video can be narrated with. It takes nothing from where it's shown, so it can be
 *  moved as it is; its place in Settings is provisional. */
export function VoiceSettingsSection() {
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
    <div className="space-y-10">
      <section>
        <h3 className="text-sm font-semibold text-text-100 mb-2">{v.free}</h3>
        <div className="flex items-center gap-3 py-4 border-t border-bg-300">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-bg-200 text-text-300">
            <AudioLines className="w-[18px] h-[18px]" strokeWidth={1.8} aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-text-100">{v.nyxsVoice}</p>
            <p className="text-[12px] text-text-400 mt-0.5">{v.nyxsVoiceDesc}</p>
          </div>
        </div>
      </section>
      <section>
        <h3 className="text-sm font-semibold text-text-100 mb-2">{v.ownKey}</h3>
        <div className="divide-y divide-bg-300 border-t border-bg-300">
          {VOICE_SERVICES.map(({ id, name }) => {
            const on = connected?.includes(id) ?? false;
            return (
              <div key={id} className="flex items-center gap-3 py-4">
                <VoiceServiceTile name={name} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-text-100">{name}</p>
                  <p className="flex items-center gap-1.5 text-[12px] text-text-400 mt-0.5">
                    {on && <span className="w-1.5 h-1.5 rounded-full bg-green-500 shrink-0" />}
                    {on ? t.settings.providerConnected : about[id]}
                  </p>
                </div>
                {connected &&
                  (on ? (
                    <Button onClick={() => void disconnect(id)} disabled={busy === id} aria-label={`${t.settings.disconnect} ${name}`}>
                      {t.settings.disconnect}
                    </Button>
                  ) : (
                    <Button variant="primary" onClick={() => setAsking(id)} aria-label={`${t.settings.connect} ${name}`}>
                      {t.settings.connect}
                    </Button>
                  ))}
              </div>
            );
          })}
        </div>
        {error && <p role="alert" className="text-[12px] text-red-400">{error}</p>}
      </section>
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
    </div>
  );
}
