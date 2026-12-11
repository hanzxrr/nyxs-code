import { useEffect, useState } from "react";
import { getTauriVersion } from "@tauri-apps/api/app";
import { Check, ChevronRight, Copy, Loader2 } from "lucide-react";
import { invoke } from "@/lib/ipc";
import { useTranslations } from "@/lib/i18n";
import { useUpdater } from "@/lib/updater";
import { takeUpdateCheckRequest, UPDATE_CHECK_EVENT } from "@/lib/updateCheckRequest";
import { startupMarks } from "@/lib/perfWatch";
import { PaneRow, paneButtonClass } from "./settingsControls";

/** What `device_info` reports about this computer (snake_case, as the backend sends it). */
interface DeviceDetails {
  os?: string;
  os_version?: string;
  arch?: string;
  cpu?: string;
  total_memory?: string;
}

/** Settings › Desktop app's first row: the installed version, with what's new and the update
 *  check beside it. A check only answers here when the user asked for it. */
export function VersionRow({ version, onWhatsNew }: { version: string; onWhatsNew?: () => void }) {
  const t = useTranslations();
  const a = t.settings.aboutPage;
  const tu = t.update;
  const u = useUpdater();
  // Background polls also run while this is on screen: only a check the user asked for answers
  // here, so "you have the latest version" doesn't appear on its own.
  const [asked, setAsked] = useState(false);

  const recheck = u.recheck;
  useEffect(() => {
    const take = () => {
      if (!takeUpdateCheckRequest()) return;
      setAsked(true);
      void recheck();
    };
    take();
    window.addEventListener(UPDATE_CHECK_EVENT, take);
    return () => window.removeEventListener(UPDATE_CHECK_EVENT, take);
  }, [recheck]);

  const searching = asked && u.checking;
  const check = () => {
    setAsked(true);
    void u.recheck();
  };

  let status: string | null = null;
  if (u.status === "error") status = tu.updateFailed;
  else if (u.status === "ready") status = tu.restarting;
  else if (u.status === "downloading") status = tu.downloading.replace("{pct}", String(Math.round(u.progress * 100)));
  else if (u.status === "available") status = tu.newVersionAvailable.replace("{version}", u.version ? ` (${u.version})` : "");
  else if (asked && !u.checking) status = u.checkFailed ? a.checkFailed : a.upToDate;

  return (
    <PaneRow
      label={t.settings.desktopAppPane.version}
      desc={status ? <span aria-live="polite">{status}</span> : undefined}
    >
      <span className="text-[14px] tabular-nums text-text-100">{version}</span>
      {onWhatsNew && (
        <button type="button" className={paneButtonClass} onClick={onWhatsNew}>{t.changelog.whatsNew}</button>
      )}
      {u.status === "available" ? (
        <button type="button" className={`${paneButtonClass} bg-accent text-white hover:bg-accent/90`} onClick={() => void u.install()}>{tu.installAndRestart}</button>
      ) : u.status === "error" ? (
        <button type="button" className={paneButtonClass} onClick={check}>{tu.retry}</button>
      ) : u.status === "idle" ? (
        <button type="button" className={paneButtonClass} onClick={check} disabled={searching}>
          {searching && <Loader2 className="size-3.5 animate-spin" />}
          {searching ? a.checking : a.checkUpdates}
        </button>
      ) : null}
    </PaneRow>
  );
}

/** The details to attach to a bug report, folded until asked for, with a button that copies them. */
export function TechnicalDetails({ version }: { version: string }) {
  const a = useTranslations().settings.aboutPage;
  const [tauriVersion, setTauriVersion] = useState<string | null>(null);
  const [device, setDevice] = useState<DeviceDetails | null>(null);
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    void getTauriVersion().then((v) => { if (alive) setTauriVersion(v); }, () => {});
    void invoke<DeviceDetails>("device_info").then((d) => { if (alive) setDevice(d ?? {}); }, () => {});
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(id);
  }, [copied]);

  const webView = /Edg\/([\d.]+)/.exec(navigator.userAgent)?.[1] ?? null;
  const system = device?.os ? [device.os, device.os_version, device.arch].filter(Boolean).join(" ") : null;
  const startedAt = new Date(performance.timeOrigin).toLocaleString();
  // From the process starting to the chat box taking text (perfWatch).
  const startup = startupMarks();
  const rows = ([
    ["Tauri", tauriVersion],
    ["WebView2", webView],
    [a.techSystem, system],
    [a.techCpu, device?.cpu ?? null],
    [a.techMemory, device?.total_memory ?? null],
    [a.techStarted, startedAt],
    [a.techStartup, startup ? `${(startup.ready / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 })} s` : null],
  ] as [string, string | null][]).filter((r): r is [string, string] => Boolean(r[1]));

  const copyDetails = () => {
    const text = [`Nyxs ${version}`, ...rows.map(([k, v]) => `${k}: ${v}`)].join("\n");
    void navigator.clipboard.writeText(text).then(() => setCopied(true), () => {});
  };

  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-1.5 text-[14px] text-text-300 hover:text-text-100 transition-colors"
      >
        <ChevronRight className={`size-3.5 transition-transform ${open ? "rotate-90" : ""}`} />
        {a.technical}
      </button>
      {open && (
        <>
          <dl className="mt-2 divide-y divide-text-100/[0.07]">
            {rows.map(([label, value]) => (
              <div key={label} className="flex justify-between gap-4 py-2 text-[14px]">
                <dt className="shrink-0 text-text-300">{label}</dt>
                <dd className="min-w-0 truncate text-right text-text-100">{value}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-2 flex items-center gap-3">
            <button type="button" className={paneButtonClass} onClick={copyDetails}>
              {copied ? <Check className="size-3.5 text-green-400" /> : <Copy className="size-3.5" />}
              {copied ? a.copied : a.copyDetails}
            </button>
            <span className="text-[13px] text-text-400">{a.copyHint}</span>
          </div>
        </>
      )}
    </div>
  );
}
