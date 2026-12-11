import { useEffect } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { Loader2 } from "lucide-react";
import { SpotifyLogo, YouTubeMusicLogo } from "@/components/music/musicLogos";
import { useTranslations } from "@/lib/i18n";
import { chooseFolder, connectYouTube, disconnectYouTube, formatTime, playTrack, restoreFolder, setSystemEnabled, systemMusicSupported, useMusic } from "@/lib/music/player";
import { cn } from "@/lib/utils";
import { PaneGroup, PaneRow, SettingsToggle, paneButtonClass } from "./settingsControls";

/** Where the music services are connected, as a group of rows under `title`; the player itself
 *  lives in the title bar. */
export function MusicSettingsSection({ title }: { title?: string }) {
  const t = useTranslations().music;
  const music = useMusic();

  useEffect(restoreFolder, [music.folder]);

  const pickFolder = async () => {
    const picked = await openDialog({ directory: true, title: t.chooseFolder, defaultPath: music.folder ?? undefined }).catch(() => null);
    if (typeof picked === "string") void chooseFolder(picked);
  };

  return (
    <PaneGroup title={title}>
      <PaneRow
        label={
          <span className="inline-flex items-center gap-2">
            <YouTubeMusicLogo className="size-4 shrink-0" />
            YouTube Music
          </span>
        }
        desc={
          <span className="flex items-center gap-1.5">
            {music.youtubeConnected && <span className="size-1.5 shrink-0 rounded-full bg-green-500" />}
            {music.youtubeConnected ? t.connected : t.youtubeMusicDesc}
          </span>
        }
      >
        {music.youtubeConnected ? (
          <button type="button" className={paneButtonClass} onClick={disconnectYouTube}>{t.disconnect}</button>
        ) : (
          <button type="button" className={paneButtonClass} onClick={() => void connectYouTube()}>{t.connect}</button>
        )}
      </PaneRow>
      {systemMusicSupported() && (
        <PaneRow
          label={
            <span className="inline-flex items-center gap-2">
              {t.otherApps}
              <SpotifyLogo className="size-3.5 shrink-0" />
            </span>
          }
          desc={t.otherAppsDesc}
        >
          <SettingsToggle label={t.otherApps} checked={music.systemEnabled} onChange={setSystemEnabled} />
        </PaneRow>
      )}
      <div>
        <PaneRow label={t.thisComputer} desc={<span className="block truncate">{music.folder ?? t.folderHint}</span>}>
          <button type="button" className={paneButtonClass} onClick={() => void pickFolder()}>
            {music.folder ? t.changeFolder : t.chooseFolder}
          </button>
        </PaneRow>
        {music.scanning && (
          <p className="flex items-center gap-1.5 pb-2 text-[14px] text-text-300">
            <Loader2 className="size-3.5 animate-spin" />
            {t.scanning}
          </p>
        )}
        {music.scanFailed && <p role="alert" className="pb-2 text-[14px] text-danger">{t.scanFailed}</p>}
        {music.playFailed && <p role="alert" className="pb-2 text-[14px] text-danger">{t.playFailed}</p>}
        {!music.scanning && !music.scanFailed && music.folder && music.tracks.length === 0 && <p className="pb-2 text-[14px] text-text-300">{t.noTracks}</p>}
        {music.truncated && <p className="pb-2 text-[14px] text-text-300">{t.truncated.replace("{count}", String(music.tracks.length))}</p>}
        <ul>
          {music.tracks.map((track, i) => (
            <li key={track.path}>
              <button
                type="button"
                onClick={() => void playTrack(i)}
                aria-current={i === music.index ? "true" : undefined}
                className={cn("flex w-full items-center gap-2 rounded-[6px] px-2 py-1.5 text-left hover:bg-bg-200 transition-colors", i === music.index && "bg-bg-200")}
              >
                <span className="min-w-0 flex-1">
                  <span className={cn("block truncate text-[13px]", i === music.index ? "font-medium text-text-100" : "text-text-200")}>{track.title}</span>
                  {track.artist && <span className="block truncate text-[12px] text-text-400">{track.artist}</span>}
                </span>
                {track.duration > 0 && <span className="shrink-0 text-[12px] tabular-nums text-text-500">{formatTime(track.duration)}</span>}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </PaneGroup>
  );
}
