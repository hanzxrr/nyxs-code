import { ArrowLeft, Check, Loader2, MoreHorizontal, Trash2 } from "lucide-react";
import { useTranslations } from "@/lib/i18n";
import { qrPath } from "@/lib/whatsapp";
import { cn } from "@/lib/utils";
import { ConnectorLogo } from "./logos";
import { Dropdown, MenuItem } from "./ui";
import { useWhatsAppConnector, WHATSAPP_CONNECTOR } from "./useWhatsAppConnector";

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-[13px] text-text-400 mb-1">{label}</p>
      {children}
    </div>
  );
}

/**
 * WhatsApp's page among the connectors, laid out as ConnectorDetail: what it is on top, its card
 * with the code to scan or the link's state, the facts on the side. Nothing here needs a refresh
 * button: the code renews itself and the state and counts follow the helper's events.
 */
export function WhatsAppDetail({ onBack, backLabel }: { onBack: () => void; backLabel: string }) {
  const tr = useTranslations();
  const t = tr.customizePage;
  const w = tr.whatsapp;
  const wa = useWhatsAppConnector({ renewQr: true });
  const { link } = wa;
  const connected = wa.linked && link.state === "connected";
  const counts = w.counts.replace("{chats}", link.chats.toLocaleString()).replace("{messages}", link.messages.toLocaleString());
  const state = connected ? t.connected : wa.linked ? w.reconnecting : wa.pairing ? w.scanTitle : t.notConnected;

  return (
    <div className="max-w-[960px] mx-auto">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-[14px] text-text-200 hover:text-text-100 mb-5"
      >
        <ArrowLeft className="w-4 h-4" />
        {backLabel}
      </button>

      <div className="flex items-center gap-4 pb-7 border-b border-bg-300">
        <ConnectorLogo entry={WHATSAPP_CONNECTOR} size={44} />
        <div className="flex-1 min-w-0">
          <h1 className="text-[22px] leading-tight text-text-100">{WHATSAPP_CONNECTOR.name}</h1>
          <p className="text-[14px] text-text-400 mt-0.5 truncate">
            {t.byDeveloper.replace("{name}", "Nyxs")}
            <span className="mx-1.5">·</span>
            {w.shortDesc}
          </p>
        </div>
        {wa.linked && (
          <Dropdown
            trigger={(open, toggle) => (
              <button
                type="button"
                onClick={toggle}
                aria-label={t.moreOptions}
                aria-expanded={open}
                className={cn(
                  "h-8 w-8 inline-flex items-center justify-center rounded-[6px] text-text-300 hover:text-text-100 hover:bg-bg-200 transition-colors",
                  open && "bg-bg-200 text-text-100",
                )}
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>
            )}
          >
            {(close) => (
              <MenuItem danger icon={<Trash2 className="w-4 h-4" />} label={w.unlink} onClick={() => { close(); void wa.unlink(); }} />
            )}
          </Dropdown>
        )}
        {wa.linked ? (
          <span className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[6px] bg-bg-200 text-[14px] text-text-200">
            {connected ? <Check className="w-4 h-4 text-green-500" /> : <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {connected ? t.connected : w.reconnecting}
          </span>
        ) : wa.pairing ? (
          <button
            type="button"
            onClick={wa.cancel}
            className="inline-flex items-center h-8 px-3 rounded-[6px] bg-bg-200 text-[14px] text-text-100 hover:bg-bg-300 transition-colors"
          >
            {w.cancel}
          </button>
        ) : (
          <button
            type="button"
            onClick={wa.linkPhone}
            className="inline-flex items-center h-8 px-3 rounded-[6px] bg-text-100 text-bg-0 text-[14px] font-medium transition-opacity hover:opacity-90"
          >
            {w.link}
          </button>
        )}
      </div>

      {link.error && link.state === "stopped" && <p role="alert" className="text-[13px] text-red-400 mt-4 break-words">{link.error}</p>}

      <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_260px] gap-x-10 gap-y-8 pt-7">
        <div className="min-w-0">
          <p className="text-[14px] text-text-100 leading-relaxed">{w.desc}</p>

          <h2 className="text-[15px] font-medium text-text-100 mt-8 mb-3">{t.connectors}</h2>
          <div className="rounded-[8px] bg-bg-200/60">
            <div className="flex items-center gap-2.5 pl-4 pr-4 py-2.5">
              <ConnectorLogo entry={WHATSAPP_CONNECTOR} size={20} />
              <span className="flex-1 min-w-0 truncate text-[14px] font-medium text-text-100">{WHATSAPP_CONNECTOR.name}</span>
              <span className="text-[13px] text-text-400">{state}</span>
            </div>

            {wa.pairing && (
              <div className="flex items-center gap-6 pl-4 pr-4 pb-5 pt-2">
                {/* As large as WhatsApp Web's code, black on white in both themes; the matrix
                    carries its own quiet zone, so no padding. */}
                <div className="flex h-[264px] w-[264px] shrink-0 items-center justify-center overflow-hidden rounded-[8px] bg-white">
                  {link.qr && link.state === "pairing" ? (
                    <svg role="img" aria-label={w.scanTitle} viewBox={`0 0 ${link.qr[0].length} ${link.qr.length}`} shapeRendering="crispEdges" className="h-full w-full">
                      <path d={qrPath(link.qr)} fill="#000" />
                    </svg>
                  ) : (
                    <Loader2 className="w-5 h-5 animate-spin text-neutral-400" aria-label={w.waitingCode} />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-[14px] font-medium text-text-100">{w.scanTitle}</p>
                  <p className="mt-1 text-[13px] leading-relaxed text-text-300">{w.scanSteps}</p>
                </div>
              </div>
            )}

            {wa.linked && (
              <div className="pl-12 pr-4 pb-3 space-y-1">
                <p className="text-[14px] text-text-100">{[link.name, link.phone].filter(Boolean).join(" · ")}</p>
                <p className="text-[13px] tabular-nums text-text-300">{counts}</p>
                <p className="text-[13px] text-text-400">{w.unlinkDesc}</p>
              </div>
            )}
          </div>
        </div>

        <aside className="space-y-5">
          <Fact label={t.developer}>
            <span className="text-[14px] text-text-100">Nyxs</span>
          </Fact>
          <Fact label={t.securityAccess}>
            <p className="text-[14px] text-text-100">{w.staysLocal}</p>
          </Fact>
          <Fact label={t.authorization}>
            <p className="text-[14px] text-text-100">{w.authQr}</p>
          </Fact>
          <Fact label={t.category}>
            <span className="inline-flex h-7 items-center px-2.5 rounded-[6px] bg-bg-200 text-[13px] text-text-100">
              {WHATSAPP_CONNECTOR.category}
            </span>
          </Fact>
        </aside>
      </div>
    </div>
  );
}
