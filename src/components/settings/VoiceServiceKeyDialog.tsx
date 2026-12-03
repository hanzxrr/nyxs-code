import { useRef, useState } from "react";
import { ExternalLink, Eye, EyeOff, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useTranslations } from "@/lib/i18n";
import { describeError } from "@/lib/ipc";
import { handleExternalLinkClick } from "@/lib/openExternal";
import { connectVoiceService, VOICE_SERVICES, type VoiceService } from "@/lib/voiceKeys";
import { VoiceServiceTile } from "./VoiceServiceTile";

/** Asks for a voice service's key; it closes only once the service accepted it. */
export function VoiceServiceKeyDialog({ service, onClose, onConnected }: { service: VoiceService; onClose: () => void; onConnected: () => void }) {
  const t = useTranslations();
  const { name, keysUrl } = VOICE_SERVICES.find((s) => s.id === service)!;
  const [key, setKey] = useState("");
  const [reveal, setReveal] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const focusRef = useRef<HTMLInputElement>(null);

  const connect = async () => {
    if (!key.trim() || checking) return;
    setChecking(true);
    setError(null);
    try {
      await connectVoiceService(service, key.trim());
      onConnected();
    } catch (e) {
      setError(describeError(e, t));
      setChecking(false);
    }
  };

  return (
    <Dialog open onClose={onClose} stacked initialFocus={focusRef} className="overflow-y-auto custom-scrollbar">
      <DialogHeader className="px-5 pt-5 pb-0">
        <VoiceServiceTile name={name} />
        <DialogTitle className="text-base font-semibold truncate">{name}</DialogTitle>
      </DialogHeader>
      <div className="px-5 pt-4 pb-5 space-y-4">
        <p className="text-[12px] text-text-400">
          {t.settings.pasteApiKey} {t.voiceSettings.limitTip}
        </p>
        <a href={keysUrl} onClick={handleExternalLinkClick} rel="noreferrer" className="text-[12px] text-accent hover:underline inline-flex items-center gap-1">
          {t.settings.getKey} <ExternalLink className="w-3 h-3" />
        </a>
        <div>
          <label htmlFor="voice-service-key-input" className="sr-only">
            {t.settings.apiKey}
          </label>
          <div className="relative">
            <input
              id="voice-service-key-input"
              ref={focusRef}
              type={reveal ? "text" : "password"}
              value={key}
              onChange={(e) => {
                setKey(e.target.value);
                setError(null);
              }}
              onKeyDown={(e) => e.key === "Enter" && void connect()}
              placeholder={`${name} ${t.settings.apiKey}`}
              autoComplete="off"
              spellCheck={false}
              aria-invalid={error !== null}
              aria-describedby={error ? "voice-service-key-error" : undefined}
              className="w-full pr-10 px-3 py-2 text-sm rounded-[6px] bg-bg-200 border border-bg-300 text-text-100 placeholder:text-text-400 outline-none focus:border-accent font-mono"
            />
            <button
              type="button"
              onClick={() => setReveal((r) => !r)}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-text-400 hover:text-text-200"
              aria-label={reveal ? t.settings.hideApiKey : t.settings.showApiKey}
            >
              {reveal ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          {error && (
            <p id="voice-service-key-error" role="alert" className="mt-1.5 text-[12px] text-red-400">
              {error}
            </p>
          )}
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <Button onClick={onClose}>{t.settings.cancel}</Button>
          <Button variant="primary" onClick={() => void connect()} disabled={!key.trim() || checking}>
            {checking && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {checking ? t.voiceSettings.checking : t.settings.connect}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
