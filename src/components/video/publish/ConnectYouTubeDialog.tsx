import { useEffect, useRef, useState, type ReactNode } from "react";
import { ExternalLink, FileJson, Link, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useTranslations } from "@/lib/i18n";
import { openExternalUrl } from "@/lib/openExternal";
import { connectYouTube, parseClientFile, YOUTUBE_PERMISSIONS, YouTubeAuthError, type YouTubeChannel, type YouTubeClient } from "@/lib/video/youtubeAuth";
import { publishErrorText } from "./publishTexts";

/** Google's page that makes a project of the "Personal" type in one step. */
const PERSONAL_PROJECT_URL = "https://console.cloud.google.com/auth/overview/personal";
/** Where the user takes the access back (YouTube's policies ask to link it). */
const ACCESS_URL = "https://security.google.com/settings/security/permissions";
const YOUTUBE_API_URL = "https://console.cloud.google.com/apis/library/youtube.googleapis.com";
const ANALYTICS_API_URL = "https://console.cloud.google.com/apis/library/youtubeanalytics.googleapis.com";

/** Connecting the user's own Google project, once. */
export function ConnectYouTubeDialog({ onClose, onConnected }: { onClose: () => void; onConnected: (channel: YouTubeChannel) => void }) {
  const all = useTranslations();
  const t = all.videoPublish;
  const [file, setFile] = useState<{ name: string; client: YouTubeClient } | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  // A sign-in left in the browser stops waiting when the dialog goes.
  useEffect(() => () => abort.current?.abort(), []);

  const input = useRef<HTMLInputElement>(null);

  // The webview's own picker: it reads just the file the user chose, which is usually in Downloads,
  // outside the folders the backend's file commands may read.
  const readFile = async (picked: File | undefined) => {
    if (!picked) return;
    setError(null);
    await picked
      .text()
      .then((text) => setFile({ name: picked.name, client: parseClientFile(text) }))
      .catch((e: unknown) => {
        setFile(null);
        setError(publishErrorText(e, all));
      });
  };

  const connect = async () => {
    if (!file) return;
    const controller = new AbortController();
    abort.current = controller;
    setWaiting(true);
    setError(null);
    await connectYouTube(file.client, controller.signal)
      .then(onConnected)
      .catch((e: unknown) => {
        setWaiting(false);
        if (!(e instanceof YouTubeAuthError && e.code === "cancelled")) setError(publishErrorText(e, all));
      });
  };

  return (
    <Dialog open stacked onClose={onClose} className="max-w-lg">
      <DialogHeader>
        <Link className="h-4 w-4 text-accent" />
        <DialogTitle>{t.connect}</DialogTitle>
      </DialogHeader>
      <div className="min-h-0 overflow-y-auto px-4 custom-scrollbar">
        <Step n={1} title={t.step1Title} text={t.step1Text}>
          <Button onClick={() => openExternalUrl(PERSONAL_PROJECT_URL)}>
            {t.openCloud}
            <ExternalLink className="h-3.5 w-3.5" />
          </Button>
        </Step>
        <Step n={2} title={t.step2Title} text={t.step2Text}>
          <span className="flex flex-wrap gap-2">
            <Button onClick={() => openExternalUrl(YOUTUBE_API_URL)}>
              {t.openApi}
              <ExternalLink className="h-3.5 w-3.5" />
            </Button>
            <Button onClick={() => openExternalUrl(ANALYTICS_API_URL)}>
              {t.openAnalyticsApi}
              <ExternalLink className="h-3.5 w-3.5" />
            </Button>
          </span>
        </Step>
        <Step n={3} title={t.step3Title} text={t.step3Text}>
          <span className="flex min-w-0 items-center gap-2">
            <input
              ref={input}
              type="file"
              accept=".json,application/json"
              className="hidden"
              aria-label={t.chooseFile}
              onChange={(e) => {
                void readFile(e.target.files?.[0]);
                // So choosing the same file again, once fixed, is a change too.
                e.target.value = "";
              }}
            />
            <Button onClick={() => input.current?.click()} disabled={waiting}>
              <FileJson className="h-3.5 w-3.5" />
              {t.chooseFile}
            </Button>
            {file && <span className="truncate text-[12px] text-text-300">{file.name}</span>}
          </span>
        </Step>
      </div>
      {/* Outside what scrolls: it's what the user agrees to, so it's in view in a short window too. */}
      <div className="shrink-0 px-4">
        <div className="border-t border-bg-300 py-2.5 text-[12px] leading-[1.5] text-text-300">
          <p className="mb-1 text-text-200">{t.permissionsTitle}</p>
          <ul className="space-y-0.5">
            {YOUTUBE_PERMISSIONS.map((p) => (
              <li key={p.id}>{t.permissions[p.id]}</li>
            ))}
          </ul>
          <p className="mt-1.5 text-[11.5px] text-text-400">
            {t.permissionsNote}{" "}
            <a
              href={ACCESS_URL}
              onClick={(e) => {
                e.preventDefault();
                openExternalUrl(ACCESS_URL);
              }}
              className="text-[var(--link)] hover:underline"
            >
              {t.removeAccess}
            </a>
          </p>
        </div>
        {error && <p role="alert" className="mb-1 rounded-[6px] bg-red-500/10 px-2.5 py-2 text-[12px] text-red-600 dark:text-red-400">{error}</p>}
      </div>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>{t.cancel}</Button>
        <Button variant="primary" onClick={() => void connect()} disabled={!file || waiting}>
          {waiting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {waiting ? t.waitingBrowser : t.connectButton}
        </Button>
      </DialogFooter>
    </Dialog>
  );
}

function Step({ n, title, text, children }: { n: number; title: string; text: string; children: ReactNode }) {
  return (
    <div className="flex gap-3 border-t border-bg-300 py-2.5 first:border-t-0">
      <span className="grid h-5 w-5 shrink-0 place-items-center rounded-[6px] bg-bg-200 text-[11.5px] text-text-300">{n}</span>
      <div className="min-w-0">
        <p className="text-[13px] font-medium text-text-100">{title}</p>
        <p className="mb-2 mt-0.5 text-[12px] text-text-300">{text}</p>
        {children}
      </div>
    </div>
  );
}
