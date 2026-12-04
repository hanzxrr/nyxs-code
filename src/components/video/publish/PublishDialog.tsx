import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { AlertTriangle, Check, Loader2, Upload, X } from "lucide-react";
import { SettingSelect } from "@/components/settings/SettingSelect";
import { Button } from "@/components/ui/button";
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getLanguage, useTranslations } from "@/lib/i18n";
import { BackendError, invoke } from "@/lib/ipc";
import { openExternalUrl } from "@/lib/openExternal";
import { cn } from "@/lib/utils";
import {
  cancelUpload,
  checkPackage,
  emptyPackage,
  listPackages,
  onUploadProgress,
  PUBLISH_CATEGORIES,
  savePackage,
  uploadConfirmedPackage,
  videoFrame,
  type PublishCategory,
  type PublishCheck,
  type PublishIssue,
  type PublishPackage,
  type Visibility,
} from "@/lib/video/publishApi";
import {
  fieldIssues,
  fileIssues,
  findPackage,
  firstFreeSlot,
  newPackage,
  PUBLISH_LANGUAGES,
  samePackage,
  sourcesFromText,
  sourcesToText,
  zoneOptions,
  type FileCheckKind,
  type PublishField,
} from "@/lib/video/publishDraft";
import { slotTakenBy, slotToUtc } from "@/lib/video/publishPlan";
import { closePublishReview, type PublishReview } from "@/lib/video/publishReview";
import { isUserPress } from "@/lib/video/userPress";
import { disconnectYouTube, isYouTubeConnected, youtubeAccessToken, YouTubeAuthError, youtubeChannel, type YouTubeChannel } from "@/lib/video/youtubeAuth";
import { ConnectYouTubeDialog } from "./ConnectYouTubeDialog";
import { issueText, publishErrorText } from "./publishTexts";

const TITLE_MAX = 100;
const CHECK_PAUSE_MS = 400;
const VISIBILITIES: Visibility[] = ["private", "scheduled", "unlisted", "public"];
const FILE_CHECKS: FileCheckKind[] = ["shape", "length", "whole", "sound"];
const TERMS_URL = "https://www.youtube.com/t/terms";
const GUIDELINES_URL = "https://www.youtube.com/howyoutubeworks/policies/community-guidelines/";
const PRIVACY_URL = "https://policies.google.com/privacy";

const INPUT = "w-full rounded-[6px] border border-bg-300 bg-bg-0 px-2 py-[5px] text-[12.5px] leading-[1.5] text-text-100 outline-none transition-colors focus:border-accent/70";
const ERROR_TEXT = "text-red-600 dark:text-red-400";
const WARNING_TEXT = "text-amber-600 dark:text-amber-400";

type ChannelState = { state: "loading" } | { state: "none" } | { state: "failed"; error: string } | { state: "ready"; channel: YouTubeChannel };

const utcOf = (p: PublishPackage) => (p.visibility === "scheduled" ? slotToUtc(p.publishAt) : null);
const isReady = (c: ChannelState): c is { state: "ready"; channel: YouTubeChannel } => c.state === "ready";
const localZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Reads the package of a review, or starts one for its MP4. */
async function loadReview(review: PublishReview, sourcesLabel: string): Promise<PublishPackage | null> {
  const stampOf = async (path: string) => (await checkPackage({ ...emptyPackage(), videoPath: path }, null)).facts?.stamp ?? null;
  const found = await findPackage(review, stampOf);
  return found || review.id ? found : newPackage(review, getLanguage(), sourcesLabel);
}

/** Where a video is read, completed and sent to YouTube. Its upload button is the only way to send
 *  one: what it sends is the revision and the file shown here, and the backend refuses any other. */
export function PublishDialog({ review }: { review: PublishReview }) {
  const all = useTranslations();
  const t = all.videoPublish;
  const { workspace } = review;
  const [pkg, setPkg] = useState<PublishPackage | null>(null);
  /** The package as the list has it, to know what the user changed. */
  const [base, setBase] = useState<PublishPackage | null>(null);
  const [others, setOthers] = useState<PublishPackage[]>([]);
  const [sources, setSources] = useState("");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [frame, setFrame] = useState<string | null>(null);
  const [checked, setChecked] = useState<{ key: string; check: PublishCheck | null; error: string | null } | null>(null);
  const [recheck, setRecheck] = useState(0);
  const [channel, setChannel] = useState<ChannelState>({ state: "loading" });
  const [connecting, setConnecting] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [unsaved, setUnsaved] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);

  const show = (p: PublishPackage) => {
    setPkg(p);
    setBase(p);
    setSources(sourcesToText(p.sources));
  };

  const sourcesLabel = t.sourcesLabel;
  useEffect(() => {
    let alive = true;
    void Promise.all([loadReview(review, sourcesLabel), listPackages(review.workspace)]).then(
      ([p, list]) => {
        if (!alive) return;
        setOthers(list);
        if (p) show(p);
        else setLoadError(t.notFound);
      },
      (e: unknown) => {
        if (alive) setLoadError(publishErrorText(e, all));
      },
    );
    return () => {
      alive = false;
    };
    // Once per review: a change of language must not throw away what the user wrote.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [review]);

  const videoPath = pkg?.videoPath;
  useEffect(() => {
    if (!videoPath) return;
    let alive = true;
    void videoFrame(workspace, videoPath).then((path) => {
      if (alive) setFrame(convertFileSrc(path));
    }, () => {});
    return () => {
      alive = false;
    };
  }, [workspace, videoPath, recheck]);

  // The checks follow what is being written, after a short pause.
  const key = pkg ? JSON.stringify([recheck, pkg.videoPath, pkg.title, pkg.description, pkg.sources, pkg.sourcesLabel, pkg.language, pkg.realisticAi, pkg.madeForKids, pkg.visibility, pkg.publishAt]) : null;
  const firstCheck = useRef(true);
  useEffect(() => {
    if (!key || !pkg) return;
    let alive = true;
    const timer = setTimeout(() => {
      firstCheck.current = false;
      void checkPackage(pkg, utcOf(pkg)).then(
        (check) => {
          if (alive) setChecked({ key, check, error: null });
        },
        (e: unknown) => {
          if (alive) setChecked({ key, check: null, error: publishErrorText(e, all) });
        },
      );
    }, firstCheck.current ? 0 : CHECK_PAUSE_MS);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
    // `key` is everything of the package the check reads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    let alive = true;
    void isYouTubeConnected()
      .then((connected): Promise<ChannelState> | ChannelState => (connected ? youtubeChannel().then((c) => ({ state: "ready", channel: c })) : { state: "none" }))
      .catch((e: unknown): ChannelState => ({ state: "failed", error: publishErrorText(e, all) }))
      .then((next) => {
        if (alive) setChannel(next);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const uploadingId = useRef<string | null>(null);
  useEffect(() => {
    let off: (() => void) | undefined;
    let gone = false;
    void onUploadProgress((p) => {
      if (p.id === uploadingId.current && p.total > 0) setProgress(Math.round((p.sent / p.total) * 100));
    }).then((un) => {
      if (gone) un();
      else off = un;
    }, () => {});
    return () => {
      gone = true;
      off?.();
    };
  }, []);

  const check = checked?.check ?? null;
  const issues = check?.issues ?? [];
  const fresh = !!checked && checked.key === key;
  const uploading = progress !== null;
  const uploaded = pkg?.status === "uploaded";
  const locked = uploading || uploaded;
  const change = (next: Partial<PublishPackage>) => {
    setUnsaved(false);
    setPkg((p) => (p ? { ...p, ...next } : p));
  };

  const setVisibility = (visibility: Visibility) => {
    if (!pkg) return;
    const publishAt = visibility === "scheduled" && !pkg.publishAt ? firstFreeSlot(others, pkg.id, localZone()) : pkg.publishAt;
    change({ visibility, publishAt });
  };

  const save = async (p: PublishPackage): Promise<PublishPackage> => {
    const saved = await savePackage(workspace, p);
    setPkg(saved);
    setBase(saved);
    return saved;
  };

  /** What the user wrote is kept on any way out; a package just started and untouched isn't,
   *  unless they save it. */
  const close = (always = false) => {
    if (uploading) return;
    const changed = !!pkg && !!base && !samePackage(pkg, base);
    if (!pkg || uploaded || unsaved || (!changed && !(always && !pkg.id))) return closePublishReview();
    setError(null);
    save(pkg).then(closePublishReview, (e: unknown) => {
      // The next close leaves without it.
      setUnsaved(true);
      setError(publishErrorText(e, all));
    });
  };

  // A cancel pressed before the upload has started, or while it starts, must not be lost.
  const cancelAsked = useRef(false);
  useEffect(() => {
    if (!cancelling) return;
    const ask = () => {
      if (uploadingId.current) void cancelUpload(uploadingId.current).catch(() => {});
    };
    ask();
    const timer = setInterval(ask, 250);
    return () => clearInterval(timer);
  }, [cancelling]);

  const afterFailure = async (id: string, e: unknown) => {
    uploadingId.current = null;
    setProgress(null);
    setCancelling(false);
    const code = e instanceof BackendError ? e.code : null;
    if (code !== "publishCancelled") setError(publishErrorText(e, all));
    if (code === "publishSignIn" || (e instanceof YouTubeAuthError && (e.code === "signInExpired" || e.code === "notConnected"))) setChannel({ state: "failed", error: publishErrorText(e, all) });
    // Changed while it was on screen: what is true now is read again, for the user to review it.
    setRecheck((n) => n + 1);
    const now = id ? await listPackages(workspace).then((l) => l.find((p) => p.id === id), () => undefined) : undefined;
    if (!now) return;
    if (!pkg || !base || samePackage(pkg, base)) return show(now);
    // The user's own words stay, on top of what the list has now.
    const { title, description, sources: list, language, category, realisticAi, madeForKids, visibility, publishAt } = pkg;
    setBase(now);
    setPkg({ ...now, title, description, sources: list, language, category, realisticAi, madeForKids, visibility, publishAt });
  };

  const upload = async (e: MouseEvent) => {
    if (!isUserPress(e) || !pkg || uploading || !fresh || !check?.facts) return;
    setError(null);
    if (!isReady(channel)) return setConnecting(true);
    setShowErrors(true);
    if (issues.some((i) => i.level === "error")) return;
    const fileStamp = check.facts.stamp;
    cancelAsked.current = false;
    setProgress(0);
    let id = pkg.id;
    try {
      const ready = pkg.id && base && samePackage(pkg, base) ? pkg : await save(pkg);
      id = ready.id;
      const token = await youtubeAccessToken();
      if (cancelAsked.current) throw new BackendError({ code: "publishCancelled", message: "The upload was cancelled." });
      uploadingId.current = id;
      const done = await uploadConfirmedPackage(workspace, { id, revision: ready.revision, fileStamp, publishAtUtc: utcOf(ready) }, token);
      uploadingId.current = null;
      setProgress(null);
      show(done);
    } catch (err) {
      await afterFailure(id, err);
    }
  };

  const disconnect = async () => {
    const { told, forgotten } = await disconnectYouTube();
    const left = [...(told ? [] : [t.disconnectNote]), ...(forgotten ? [] : [t.disconnectDataNote])];
    setChannel(left.length ? { state: "failed", error: left.join(" ") } : { state: "none" });
  };

  const note = (field: PublishField) => fieldIssues(issues, field).filter((i) => i.level === "warning" || showErrors);
  const taken = pkg?.visibility === "scheduled" && pkg.publishAt ? slotTakenBy(others, pkg.id, pkg.publishAt) : undefined;
  const asked = pkg?.visibility === "scheduled" ? "private" : pkg?.visibility;
  const differs = uploaded && !!pkg?.answeredPrivacy && pkg.answeredPrivacy !== asked;

  return (
    <Dialog open onClose={() => close()} dismissible={!uploading} className="max-w-2xl" initialFocus={titleRef}>
      <DialogHeader>
        <Upload className="h-4 w-4 text-accent" />
        <DialogTitle>{t.title}</DialogTitle>
      </DialogHeader>
      {!pkg ? (
        <div className="flex min-h-[200px] items-center justify-center px-4 pb-6 text-[12.5px] text-text-300">{loadError ?? <Loader2 className="h-5 w-5 animate-spin text-text-400" />}</div>
      ) : (
        <>
          {/* Only a short window scrolls: the menus of the choices open over the footer. */}
          <div className="grid min-h-0 grid-cols-[168px_minmax(0,1fr)] gap-5 px-4 pb-2 pt-1 [@media(max-height:680px)]:overflow-y-auto">
            <div>
              <button
                type="button"
                aria-label={t.watch}
                onClick={() => void invoke("agent_open_path", { path: pkg.videoPath }).catch(() => {})}
                className="block h-[299px] w-[168px] overflow-hidden rounded-[8px] bg-bg-200 outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                {frame && <img src={frame} alt="" className="h-full w-full object-cover" />}
              </button>
              {checked?.error ? (
                <p className={cn("mt-1.5 text-[12px]", ERROR_TEXT)}>{checked.error}</p>
              ) : !check ? (
                <CheckRow icon={<Loader2 className="h-3.5 w-3.5 animate-spin text-text-400" />}>{t.checking}</CheckRow>
              ) : (
                FILE_CHECKS.map((kind) => <FileCheck key={kind} kind={kind} check={check} />)
              )}
            </div>
            <fieldset disabled={locked} className="min-w-0">
              <ChannelRow channel={channel} onConnect={() => setConnecting(true)} onDisconnect={() => void disconnect()} />
              <Field label={t.fieldTitle} hint={`${pkg.title.trim().length} / ${TITLE_MAX}`} notes={note("title")}>
                <input ref={titleRef} value={pkg.title} aria-label={t.fieldTitle} onChange={(e) => change({ title: e.target.value })} className={INPUT} />
              </Field>
              <Field label={t.fieldDescription} notes={note("description")}>
                <textarea value={pkg.description} aria-label={t.fieldDescription} onChange={(e) => change({ description: e.target.value })} className={cn(INPUT, "block h-[62px] resize-y custom-scrollbar")} />
              </Field>
              <Field label={t.fieldSources} hint={t.sourcesHint} notes={note("sources")}>
                <textarea
                  value={sources}
                  aria-label={t.fieldSources}
                  rows={Math.min(3, Math.max(1, sources.split("\n").length))}
                  onChange={(e) => {
                    setSources(e.target.value);
                    change({ sources: sourcesFromText(e.target.value) });
                  }}
                  className={cn(INPUT, "block resize-none text-text-300 custom-scrollbar")}
                />
              </Field>
              <Row label={t.fieldLanguage} notes={note("language")}>
                <SettingSelect<string> ariaLabel={t.fieldLanguage} value={pkg.language} options={languageOptions(pkg.language)} onChange={(language) => change({ language })} />
              </Row>
              <Row label={t.fieldCategory}>
                <SettingSelect<PublishCategory> ariaLabel={t.fieldCategory} value={pkg.category} options={PUBLISH_CATEGORIES.map((id) => ({ id, label: t.categories[id] }))} onChange={(category) => change({ category })} />
              </Row>
              <Row label={t.askAi} notes={note("ai")}>
                <YesNo label={t.askAi} value={pkg.realisticAi} onChange={(realisticAi) => change({ realisticAi })} />
              </Row>
              <Row label={t.askKids} notes={note("kids")} className="mt-1">
                <YesNo label={t.askKids} value={pkg.madeForKids} onChange={(madeForKids) => change({ madeForKids })} />
              </Row>
              <Row label={t.visibility} className="mt-1">
                <SettingSelect<Visibility> ariaLabel={t.visibility} value={pkg.visibility} options={VISIBILITIES.map((id) => ({ id, label: t.visibilities[id], description: t.visibilityHints[id] }))} onChange={setVisibility} />
              </Row>
              {pkg.visibility === "scheduled" && pkg.publishAt && <DateRow pkg={pkg} notes={note("date")} taken={taken} onChange={(publishAt) => change({ publishAt })} />}
            </fieldset>
          </div>
          {!uploaded && <Certificate />}
          {pkg.status === "unconfirmed" && !error && !uploading && <Notice tone="warning">{all.errors.publishUnconfirmed}</Notice>}
          {differs && <Notice tone="warning">{t.privacyDiffers.replace("{privacy}", (t.visibilities as Record<string, string>)[pkg.answeredPrivacy ?? ""] ?? pkg.answeredPrivacy ?? "")}</Notice>}
          {showErrors && !error && !uploading && issues.some((i) => i.level === "error") && <Notice tone="error">{t.fixFirst}</Notice>}
          {error && <Notice tone="error">{error}</Notice>}
          <DialogFooter>
            {uploading ? (
              <>
                <div role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label={t.uploading.replace("{n}", String(progress))} className="h-1 flex-1 overflow-hidden rounded-full bg-bg-200">
                  <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${progress}%` }} />
                </div>
                <span className="text-[12px] tabular-nums text-text-300">{t.uploading.replace("{n}", String(progress))}</span>
                <Button
                  variant="ghost"
                  disabled={cancelling}
                  onClick={() => {
                    cancelAsked.current = true;
                    setCancelling(true);
                  }}
                >
                  {t.cancel}
                </Button>
              </>
            ) : uploaded ? (
              <>
                <span role="status" className="flex flex-1 items-center gap-1.5 text-[12.5px] text-success">
                  <Check className="h-4 w-4" />
                  {t.done}
                </span>
                {pkg.videoId && <Button onClick={() => openExternalUrl(`https://studio.youtube.com/video/${pkg.videoId}/edit`)}>{t.openStudio}</Button>}
                <Button variant="primary" onClick={() => close()}>{t.close}</Button>
              </>
            ) : (
              <>
                <Button variant="ghost" onClick={() => close(true)}>{t.saveClose}</Button>
                <Button variant="primary" disabled={!fresh || !check?.facts || channel.state === "loading"} onClick={(e) => void upload(e)}>
                  {t.uploadAs[pkg.visibility]}
                </Button>
              </>
            )}
          </DialogFooter>
        </>
      )}
      {connecting && (
        <ConnectYouTubeDialog
          onClose={() => setConnecting(false)}
          onConnected={(c) => {
            setChannel({ state: "ready", channel: c });
            setConnecting(false);
            setError(null);
          }}
        />
      )}
    </Dialog>
  );
}

function languageOptions(current: string) {
  const names = new Intl.DisplayNames([getLanguage()], { type: "language" });
  const label = (id: string) => {
    const name = names.of(id) ?? id;
    return name.charAt(0).toLocaleUpperCase(getLanguage()) + name.slice(1);
  };
  return [...new Set([...PUBLISH_LANGUAGES, current].filter(Boolean))].map((id) => ({ id, label: label(id) }));
}

function ChannelRow({ channel, onConnect, onDisconnect }: { channel: ChannelState; onConnect: () => void; onDisconnect: () => void }) {
  const t = useTranslations().videoPublish;
  return (
    <div className="mb-2 flex min-h-8 items-center justify-between gap-3 text-[12.5px] text-text-200">
      {isReady(channel) ? (
        <>
          <span className="flex min-w-0 items-center gap-2">
            <span aria-hidden className="grid h-[22px] w-[22px] shrink-0 place-items-center rounded-full bg-[#ef6f52] text-[11px] font-semibold text-white">{channel.channel.title.trim().charAt(0).toUpperCase()}</span>
            <span className="truncate">{channel.channel.title}</span>
          </span>
          <Button variant="ghost" className="h-6 text-[12px] font-normal" onClick={onDisconnect}>{t.disconnect}</Button>
        </>
      ) : channel.state === "loading" ? (
        <span className="flex items-center gap-2 text-text-400">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          {t.channelLoading}
        </span>
      ) : (
        <>
          <span className={channel.state === "failed" ? ERROR_TEXT : "text-text-300"}>{channel.state === "failed" ? channel.error : t.notConnected}</span>
          <Button onClick={onConnect}>{t.connect}</Button>
        </>
      )}
    </div>
  );
}

function FileCheck({ kind, check }: { kind: FileCheckKind; check: PublishCheck }) {
  const t = useTranslations().videoPublish;
  const { facts } = check;
  const found = fileIssues(check.issues, kind);
  if (found.length) {
    return found.map((i) => (
      <CheckRow key={i.code} icon={i.level === "error" ? <X className={cn("h-3.5 w-3.5", ERROR_TEXT)} /> : <AlertTriangle className={cn("h-3.5 w-3.5", WARNING_TEXT)} />}>
        {issueText(i, t)}
      </CheckRow>
    ));
  }
  // A file that can't be read has nothing else to say.
  if (!facts || facts.readErrors) return null;
  const n = (value: number) => value.toLocaleString(getLanguage(), { maximumFractionDigits: 1 }).replace("-", "−");
  const text = {
    shape: t.checkShape.replace("{size}", `${facts.width}×${facts.height}`),
    length: t.checkLength.replace("{seconds}", n(facts.durationSecs)),
    whole: t.checkWhole,
    sound: facts.loudnessLufs === null ? t.checkSoundOn : t.checkSound.replace("{lufs}", n(facts.loudnessLufs)),
  }[kind];
  return <CheckRow icon={<Check className="h-3.5 w-3.5 text-success" />}>{text}</CheckRow>;
}

function CheckRow({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="mt-1.5 flex items-start gap-1.5 text-[12px] leading-[1.5] text-text-300">
      <span className="mt-0.5 shrink-0">{icon}</span>
      <span className="min-w-0 break-words">{children}</span>
    </div>
  );
}

function Notes({ notes }: { notes: PublishIssue[] }) {
  const t = useTranslations().videoPublish;
  return notes.map((i) => (
    <p key={i.code} className={cn("mt-1 text-[11.5px] leading-snug", i.level === "error" ? ERROR_TEXT : WARNING_TEXT)}>{issueText(i, t)}</p>
  ));
}

function Field({ label, hint, notes, children }: { label: string; hint?: string; notes: PublishIssue[]; children: ReactNode }) {
  return (
    <div className="mb-3">
      <div className="mb-1.5 flex items-baseline justify-between gap-2 text-[12px] font-medium text-text-200">
        {label}
        {hint && <span className="text-[11px] font-normal tabular-nums text-text-400">{hint}</span>}
      </div>
      {children}
      <Notes notes={notes} />
    </div>
  );
}

function Row({ label, notes = [], className, children }: { label: string; notes?: PublishIssue[]; className?: string; children: ReactNode }) {
  return (
    <div className={className}>
      <div className="flex min-h-8 items-center justify-between gap-3 text-[12.5px] text-text-200">
        <span>{label}</span>
        {children}
      </div>
      <Notes notes={notes} />
    </div>
  );
}

function YesNo({ label, value, onChange }: { label: string; value: boolean | null; onChange: (v: boolean) => void }) {
  const t = useTranslations().videoPublish;
  return (
    <div role="radiogroup" aria-label={label} className="flex h-7 shrink-0 rounded-[6px] border border-bg-300 bg-bg-0 p-0.5">
      {[true, false].map((v) => (
        <button
          key={String(v)}
          type="button"
          role="radio"
          aria-checked={value === v}
          onClick={() => onChange(v)}
          className={cn("rounded-[4px] px-3 text-[12px] transition-colors", value === v ? "bg-bg-200 text-text-100" : "text-text-300 hover:text-text-100")}
        >
          {v ? t.yes : t.no}
        </button>
      ))}
    </div>
  );
}

function DateRow({ pkg, notes, taken, onChange }: { pkg: PublishPackage; notes: PublishIssue[]; taken?: PublishPackage; onChange: (slot: NonNullable<PublishPackage["publishAt"]>) => void }) {
  const t = useTranslations().videoPublish;
  const slot = pkg.publishAt ?? { date: "", time: "", timeZone: localZone() };
  const box = "h-[30px] rounded-[6px] border border-bg-300 bg-bg-0 px-2 text-[12.5px] text-text-100 outline-none transition-colors focus:border-accent/70 dark:[color-scheme:dark]";
  return (
    <div>
      <div className="flex min-h-8 items-center justify-between gap-3 text-[12.5px] text-text-200">
        <span>{t.dateTime}</span>
        <span className="flex gap-1.5">
          <input type="date" aria-label={t.date} value={slot.date} onChange={(e) => onChange({ ...slot, date: e.target.value })} className={box} />
          <input type="time" aria-label={t.time} value={slot.time} onChange={(e) => onChange({ ...slot, time: e.target.value })} className={box} />
          <span className="rounded-[6px] border border-bg-300 bg-bg-0 [&_button[aria-haspopup]]:h-7 [&_button[aria-haspopup]]:px-2 [&_button[aria-haspopup]]:text-[12.5px]">
            <SettingSelect<string> ariaLabel={t.timeZone} value={slot.timeZone} options={zoneOptions(slot.timeZone, localZone())} onChange={(timeZone) => onChange({ ...slot, timeZone })} />
          </span>
        </span>
      </div>
      <Notes notes={notes} />
      {taken && <p className={cn("mt-1 text-[11.5px] leading-snug", WARNING_TEXT)}>{t.slotTaken.replace("{title}", taken.title)}</p>}
    </div>
  );
}

/** The warning YouTube's API terms (9.1) ask for next to the upload button. */
function Certificate() {
  const t = useTranslations().videoPublish;
  const links: Record<string, [string, string]> = { "{terms}": [t.terms, TERMS_URL], "{guidelines}": [t.guidelines, GUIDELINES_URL] };
  const link = ([text, url]: [string, string]) => (
    <a key={url} href={url} onClick={(e) => { e.preventDefault(); openExternalUrl(url); }} className="text-[var(--link)] hover:underline">{text}</a>
  );
  return (
    <p className="px-4 text-[11.5px] leading-[1.45] text-text-400">
      {t.certify.split(/(\{terms\}|\{guidelines\})/).map((part) => (links[part] ? link(links[part]) : part))} {link([t.privacy, PRIVACY_URL])}
    </p>
  );
}

function Notice({ tone, children }: { tone: "error" | "warning"; children: ReactNode }) {
  return (
    <p role="alert" className={cn("mx-4 mt-2 rounded-[6px] px-2.5 py-2 text-[12px]", tone === "error" ? `bg-red-500/10 ${ERROR_TEXT}` : `bg-amber-500/10 ${WARNING_TEXT}`)}>
      {children}
    </p>
  );
}
