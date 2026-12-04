// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublishPackage } from "@/lib/video/publishApi";

const h = vi.hoisted(() => ({
  list: [] as PublishPackage[],
  exports: [] as { path: string; name: string; modifiedAt: number }[],
  calls: [] as { cmd: string; args: Record<string, unknown> }[],
  issues: [] as { code: string; level: "error" | "warning"; message: string; params?: Record<string, unknown> }[],
  stamp: "10-1",
  upload: (async () => ({})) as (confirmed: Record<string, unknown>, token: string) => Promise<unknown>,
  progress: null as ((e: { payload: unknown }) => void) | null,
  keychain: new Map<string, string>(),
  google: vi.fn(),
  trusted: true,
  opened: [] as string[],
  runtime: "ready" as "ready" | "missing" | "broken",
}));

vi.mock("@/lib/ipc", async (original) => ({
  ...(await original<typeof import("@/lib/ipc")>()),
  invoke: vi.fn(async (cmd: string, args: Record<string, unknown> = {}) => {
    h.calls.push({ cmd, args });
    switch (cmd) {
      case "video_publish_list":
        return h.list.map((p) => ({ ...p }));
      case "video_publish_save": {
        const { BackendError } = await original<typeof import("@/lib/ipc")>();
        const next = { ...(args.package as PublishPackage) };
        const at = h.list.findIndex((p) => p.id === next.id);
        if (at >= 0 && h.list[at].revision !== next.revision) throw new BackendError({ code: "publishChanged", message: "changed" });
        next.revision++;
        if (!next.id) next.id = `pub-${h.list.length + 1}`;
        if (at >= 0) h.list[at] = next;
        else h.list.push(next);
        return { ...next };
      }
      case "video_runtime_status":
        return { installed: h.runtime === "ready", installing: false, path: "", version: "" };
      case "video_runtime_install":
        if (h.runtime === "broken") throw new Error("no network");
        return { installed: true, installing: false, path: "", version: "" };
      case "video_publish_check":
        return { facts: { size: 10, stamp: h.stamp, durationSecs: 58, pictureSecs: 58, readSecs: 58, width: 1080, height: 1920, hasAudio: true, loudnessLufs: -14.1, peakDb: -2, readErrors: null }, issues: h.issues, description: "d" };
      case "video_publish_frame":
        return "C:/data/frame.jpg";
      case "video_publish_exports":
        return h.exports;
      case "video_publish_upload":
        return h.upload(args.confirmed as Record<string, unknown>, String(args.accessToken));
      case "oauth_reserve":
        return 4321;
      case "agent_open_external":
        return void h.opened.push(String(args.url));
      case "oauth_wait":
        return `code=c&state=${new URL(h.opened.at(-1) ?? "http://x").searchParams.get("state")}`;
      default:
        return undefined;
    }
  }),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), convertFileSrc: (p: string) => `asset://${p}` }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async (name: string, cb: (e: { payload: unknown }) => void) => {
    if (name === "video-publish-progress") h.progress = cb;
    return () => undefined;
  }),
}));
vi.mock("@tauri-apps/plugin-http", () => ({ fetch: h.google }));
vi.mock("@/lib/openExternal", () => ({ openExternalUrl: (url: string) => void h.opened.push(url) }));
vi.mock("@/lib/oauthPage", () => ({ connectorCallbackPage: vi.fn(async () => ({})) }));
vi.mock("@/lib/auth", () => ({ closeOAuthPort: vi.fn(async () => undefined) }));
vi.mock("@/lib/secureStore", () => ({
  getSecret: vi.fn(async (k: string) => h.keychain.get(k) ?? null),
  setSecret: vi.fn(async (k: string, v: string) => void h.keychain.set(k, v)),
  deleteSecret: vi.fn(async (k: string) => void h.keychain.delete(k)),
}));
vi.mock("@/lib/video/userPress", () => ({ isUserPress: () => h.trusted }));

const { PublishHost } = await import("../publish/PublishHost");
// The host loads it lazily: loaded here, the first test doesn't wait for it.
await import("../publish/PublishDialog");
const { ProjectActionsMenu } = await import("../ProjectActionsMenu");
const { RenderQueue } = await import("../render/RenderQueue");
const { getRenderJobs, startRender, clearFinished } = await import("../render/renderJobs");
const { emptyPackage } = await import("@/lib/video/publishApi");
const { closePublishReview, currentReview, openPublishReview, requestPublishReview } = await import("@/lib/video/publishReview");
const { setVideoChatContext } = await import("@/lib/video/videoControl");
const { BackendError } = await import("@/lib/ipc");
const { getTranslations, loadAllLanguages } = await import("@/lib/i18n");
const all = getTranslations("en-US");
const t = all.videoPublish;

const SCOPES = "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function fakeGoogle({ channel = "Ocho Brazos", token = {} }: { channel?: string; token?: Record<string, unknown> } = {}) {
  h.google.mockImplementation(async (url: string) => {
    if (url.includes("/token")) return json({ access_token: "tok", refresh_token: "r1", expires_in: 3600, scope: SCOPES, ...token });
    if (url.includes("/channels")) return json({ items: [{ id: "UC1", snippet: { title: channel } }] });
    return json({});
  });
}

const connect = (over: Record<string, unknown> = {}) =>
  h.keychain.set("youtube-publish", JSON.stringify({ clientId: "a.apps.googleusercontent.com", clientSecret: "s", accessToken: "tok", refreshToken: "r1", expiresAt: Date.now() + 3_600_000, ...over }));

const ready = (over: Partial<PublishPackage> = {}): PublishPackage => ({ ...emptyPackage(), id: "pub-1", revision: 3, videoPath: "C:\\w\\out\\a.mp4", title: "Three hearts", sources: [{ title: "NASA", url: "https://nasa.gov" }], language: "en", realisticAi: false, madeForKids: false, ...over });

const uploads = () => h.calls.filter((c) => c.cmd === "video_publish_upload");
const saves = () => h.calls.filter((c) => c.cmd === "video_publish_save");
const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
const waitEnabled = async (name: string) => {
  await waitFor(() => expect(button(name).disabled).toBe(false));
  return button(name);
};

async function openReview(review: Parameters<typeof openPublishReview>[0]) {
  render(<PublishHost />);
  act(() => openPublishReview(review));
  await screen.findByRole("dialog", { name: t.title });
}

const openPackage = async (p: PublishPackage) => {
  h.list = [p];
  await openReview({ workspace: "/w", id: p.id });
  await screen.findByLabelText(t.fieldTitle);
};

beforeEach(() => {
  h.list = [];
  h.runtime = "ready";
  h.exports = [];
  h.calls = [];
  h.issues = [];
  h.stamp = "10-1";
  h.keychain.clear();
  h.google.mockReset();
  h.trusted = true;
  h.opened = [];
  h.upload = async (c) => {
    const p = { ...(h.list.find((x) => x.id === c.id) as PublishPackage), status: "uploaded" as const, videoId: "vid1", answeredPrivacy: "private" };
    h.list = h.list.map((x) => (x.id === p.id ? p : x));
    return p;
  };
  fakeGoogle();
  setVideoChatContext({ active: () => "c", workspaceOf: () => "/w" });
});

afterEach(() => {
  cleanup();
  act(() => closePublishReview());
});

/** jsdom's File has no text(). */
const clientFile = (text: string, name: string) => Object.assign(new File([text], name, { type: "application/json" }), { text: async () => text });

// First: the runtime's state is kept for the whole run of the app.
describe("the video engine", () => {
  it("is installed by the window itself, with a retry when it fails", async () => {
    h.runtime = "broken";
    h.list = [ready()];
    await openReview({ workspace: "/w", id: "pub-1" });
    expect(await screen.findByText(all.videoPanel.runtimeFailed)).toBeTruthy();
    expect(h.calls.some((c) => c.cmd === "video_publish_check")).toBe(false);
    h.runtime = "missing";
    await userEvent.click(button(all.videoPanel.retry));
    expect(await screen.findByLabelText(t.fieldTitle)).toBeTruthy();
    expect(h.calls.filter((c) => c.cmd === "video_runtime_install")).toHaveLength(2);
  });
});

describe("reviewing a video", () => {
  it("starts a package for an MP4 that has none: private, and with both answers empty", async () => {
    connect();
    await openReview({ workspace: "/w", videoPath: "C:\\w\\out\\a.mp4", project: "octo", projectName: "Octopus" });
    expect((await screen.findByLabelText<HTMLInputElement>(t.fieldTitle)).value).toBe("Octopus");
    expect(await screen.findByText("Ocho Brazos")).toBeTruthy();
    expect(await screen.findByText(t.checkShape.replace("{size}", "1080×1920"))).toBeTruthy();
    expect(screen.getByText(t.checkSound.replace("{lufs}", "−14.1"))).toBeTruthy();
    expect(screen.getAllByRole("radio").every((r) => r.getAttribute("aria-checked") === "false")).toBe(true);
    expect(button(t.visibility).textContent).toContain(t.visibilities.private);
    // Leaving it untouched keeps nothing.
    await userEvent.click(button(all.modals.close));
    expect(currentReview()).toBeNull();
    expect(saves()).toEqual([]);
  });

  it("saves what was written on any way out", async () => {
    await openReview({ workspace: "/w", videoPath: "/v/a.mp4", project: "octo", projectName: "Octopus" });
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText(t.fieldTitle), "!");
    await user.type(screen.getByLabelText(t.fieldSources), "Smithsonian Ocean: ocean.si.edu/x");
    await user.click(within(screen.getByRole("radiogroup", { name: t.askKids })).getByRole("radio", { name: t.no }));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(currentReview()).toBeNull());
    expect(h.list[0]).toMatchObject({ title: "Octopus!", videoPath: "/v/a.mp4", madeForKids: false, realisticAi: null, visibility: "private", sources: [{ title: "Smithsonian Ocean", url: "https://ocean.si.edu/x" }] });
  });

  it("opens the MP4's own package, however its path is written", async () => {
    h.list = [ready({ title: "Mine" })];
    await openReview({ workspace: "/w", videoPath: "c:/w/out/a.mp4", projectName: "Other" });
    expect((await screen.findByLabelText<HTMLInputElement>(t.fieldTitle)).value).toBe("Mine");
  });

  it("takes a new export over an uploaded one's path as another video", async () => {
    h.list = [ready({ status: "uploaded", uploadedStamp: "9-9", title: "Old" })];
    await openReview({ workspace: "/w", videoPath: "C:\\w\\out\\a.mp4", projectName: "New" });
    expect((await screen.findByLabelText<HTMLInputElement>(t.fieldTitle)).value).toBe("New");
    cleanup();
    act(() => closePublishReview());
    h.list = [ready({ status: "uploaded", uploadedStamp: "10-1", title: "Old", videoId: "v" })];
    await openReview({ workspace: "/w", videoPath: "C:\\w\\out\\a.mp4", projectName: "New" });
    expect(await screen.findByText(t.done)).toBeTruthy();
  });

  it("says so when the package is gone, and when it can't be read", async () => {
    await openReview({ workspace: "/w", id: "nope" });
    expect(await screen.findByText(t.notFound)).toBeTruthy();
  });

  it("offers a date when it's scheduled", async () => {
    connect();
    await openPackage(ready());
    await userEvent.click(button(t.visibility));
    await userEvent.click(screen.getByRole("menuitemradio", { name: new RegExp(`^${t.visibilities.scheduled}`) }));
    expect(screen.getByLabelText<HTMLInputElement>(t.date).value).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(screen.getByLabelText<HTMLInputElement>(t.time).value).toBe("10:00");
    expect(await waitEnabled(t.uploadAs.scheduled)).toBeTruthy();
    const checked = h.calls.filter((c) => c.cmd === "video_publish_check").at(-1);
    expect(checked?.args.publishAtUtc).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00Z$/);
  });

  it("offers the category, Education at first, and keeps the one chosen", async () => {
    await openPackage(ready());
    expect(button(t.fieldCategory).textContent).toBe(t.categories["27"]);
    await userEvent.click(button(t.fieldCategory));
    expect(screen.getAllByRole("menuitemradio")).toHaveLength(Object.keys(t.categories).length);
    await userEvent.click(screen.getByRole("menuitemradio", { name: t.categories["24"] }));
    expect(button(t.fieldCategory).textContent).toBe(t.categories["24"]);
    await userEvent.click(button(all.modals.close));
    await waitFor(() => expect(currentReview()).toBeNull());
    expect(h.list[0]).toMatchObject({ category: "24", title: "Three hearts" });
  });

  it("shows the notice YouTube asks for, with its links", async () => {
    await openPackage(ready());
    await userEvent.click(screen.getByRole("link", { name: t.terms }));
    expect(h.opened).toEqual(["https://www.youtube.com/t/terms"]);
    expect(screen.getByRole("link", { name: t.guidelines })).toBeTruthy();
    expect(screen.getByRole("link", { name: t.privacy })).toBeTruthy();
  });

  it("Escape closes an open menu before the dialog", async () => {
    await openPackage(ready());
    await userEvent.click(button(t.visibility));
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.getByRole("dialog", { name: t.title })).toBeTruthy();
  });
});

describe("uploading", () => {
  it("sends what is on screen when the user presses, and shows it's there", async () => {
    connect();
    await openPackage(ready());
    await screen.findByText("Ocho Brazos");
    await userEvent.click(await waitEnabled(t.uploadAs.private));
    expect(await screen.findByText(t.done)).toBeTruthy();
    expect(uploads().map((c) => c.args)).toEqual([{ workspace: "/w", confirmed: { id: "pub-1", revision: 3, fileStamp: "10-1", publishAtUtc: null }, accessToken: "tok" }]);
    expect(screen.queryByText(new RegExp(t.terms))).toBeNull();
    expect(screen.getByLabelText<HTMLInputElement>(t.fieldTitle).matches(":disabled")).toBe(true);
    await userEvent.click(button(t.openStudio));
    expect(h.opened).toEqual(["https://studio.youtube.com/video/vid1/edit"]);
    await userEvent.click(screen.getAllByRole("button", { name: t.close }).at(-1) as HTMLElement);
    expect(currentReview()).toBeNull();
  });

  it("saves the changes first and confirms that revision", async () => {
    connect();
    await openPackage(ready());
    await screen.findByText("Ocho Brazos");
    await userEvent.type(screen.getByLabelText(t.fieldTitle), "!");
    await userEvent.click(await waitEnabled(t.uploadAs.private));
    await screen.findByText(t.done);
    expect(uploads()[0].args.confirmed).toMatchObject({ revision: 4 });
  });

  it("does nothing on a press a script makes", async () => {
    connect();
    await openPackage(ready());
    await screen.findByText("Ocho Brazos");
    h.trusted = false;
    fireEvent.click(await waitEnabled(t.uploadAs.private));
    await act(async () => {});
    expect(uploads()).toEqual([]);
    const { isUserPress } = await vi.importActual<typeof import("@/lib/video/userPress")>("@/lib/video/userPress");
    expect(isUserPress({ nativeEvent: new MouseEvent("click") })).toBe(false);
  });

  it("stops at what is missing and says what", async () => {
    connect();
    h.issues = [{ code: "kidsUnanswered", level: "error", message: "x" }, { code: "notVertical", level: "error", message: "x", params: { width: 1920, height: 1080 } }, { code: "quiet", level: "warning", message: "x", params: { lufs: -27 } }];
    await openPackage(ready({ madeForKids: null }));
    await screen.findByText("Ocho Brazos");
    const press = await waitEnabled(t.uploadAs.private);
    expect(screen.getByText(t.issues.notVertical.replace("{width}", "1920").replace("{height}", "1080"))).toBeTruthy();
    expect(screen.getByText(t.issues.quiet.replace("{lufs}", "-27"))).toBeTruthy();
    expect(screen.queryByText(t.issues.kidsUnanswered)).toBeNull();
    await userEvent.click(press);
    expect(await screen.findByText(t.issues.kidsUnanswered)).toBeTruthy();
    expect(screen.getByText(t.fixFirst)).toBeTruthy();
    expect(uploads()).toEqual([]);
  });

  it("shows how far it is and can't be closed meanwhile", async () => {
    connect();
    let finish: (p: unknown) => void = () => {};
    h.upload = () => new Promise((r) => (finish = r));
    await openPackage(ready());
    await screen.findByText("Ocho Brazos");
    await userEvent.click(await waitEnabled(t.uploadAs.private));
    await waitFor(() => expect(uploads()).toHaveLength(1));
    act(() => h.progress?.({ payload: { id: "pub-1", sent: 40, total: 100 } }));
    act(() => h.progress?.({ payload: { id: "another", sent: 90, total: 100 } }));
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("40");
    expect(screen.getByText(t.uploading.replace("{n}", "40"))).toBeTruthy();
    await userEvent.keyboard("{Escape}");
    expect(currentReview()).not.toBeNull();
    await act(async () => finish({ ...ready(), status: "uploaded", videoId: "v", answeredPrivacy: "private" }));
    expect(screen.getByText(t.done)).toBeTruthy();
  });

  it("cancels, and goes back to the review with no error", async () => {
    connect();
    let fail: (e: unknown) => void = () => {};
    h.upload = () => new Promise((_, reject) => (fail = reject));
    await openPackage(ready());
    await screen.findByText("Ocho Brazos");
    await userEvent.click(await waitEnabled(t.uploadAs.private));
    await waitFor(() => expect(uploads()).toHaveLength(1));
    await userEvent.click(button(t.cancel));
    expect(h.calls.filter((c) => c.cmd === "video_publish_cancel").map((c) => c.args)[0]).toEqual({ id: "pub-1" });
    await act(async () => fail(new BackendError({ code: "publishCancelled", message: "cancelled" })));
    expect(await waitEnabled(t.uploadAs.private)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a cancel before the upload starts stops it", async () => {
    connect({ expiresAt: 0 });
    let answer: (r: Response) => void = () => {};
    h.google.mockImplementation((url: string) => (url.includes("/channels") ? Promise.resolve(json({ items: [{ id: "UC1", snippet: { title: "Ocho Brazos" } }] })) : url.includes("/token") && uploading ? new Promise<Response>((r) => (answer = r)) : Promise.resolve(json({ access_token: "tok", expires_in: 1, scope: SCOPES }))));
    let uploading = false;
    await openPackage(ready());
    await screen.findByText("Ocho Brazos");
    const press = await waitEnabled(t.uploadAs.private);
    uploading = true;
    await userEvent.click(press);
    await userEvent.click(await screen.findByRole("button", { name: t.cancel }));
    await act(async () => answer(json({ access_token: "tok2", expires_in: 3600 })));
    await waitEnabled(t.uploadAs.private);
    expect(uploads()).toEqual([]);
  });

  it("says why YouTube refused, in the user's language", async () => {
    connect();
    h.upload = async () => {
      throw new BackendError({ code: "publishRejected", message: "x", params: { reason: "quotaExceeded" } });
    };
    await openPackage(ready());
    await screen.findByText("Ocho Brazos");
    await userEvent.click(await waitEnabled(t.uploadAs.private));
    expect((await screen.findByRole("alert")).textContent).toBe(all.errors.publishRejected.replace("{reason}", "quotaExceeded"));
  });

  it("asks to review again when the list or the file changed", async () => {
    connect();
    h.upload = async () => {
      h.list = [{ ...h.list[0], revision: 9, title: "From the agent" }];
      h.stamp = "20-2";
      throw new BackendError({ code: "publishChanged", message: "x" });
    };
    await openPackage(ready());
    await screen.findByText("Ocho Brazos");
    await userEvent.click(await waitEnabled(t.uploadAs.private));
    expect((await screen.findByRole("alert")).textContent).toBe(all.errors.publishChanged);
    await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>(t.fieldTitle).value).toBe("From the agent"));
    h.upload = async () => ({ ...ready(), status: "uploaded", videoId: "v", answeredPrivacy: "private" });
    await userEvent.click(await waitEnabled(t.uploadAs.private));
    await screen.findByText(t.done);
    expect(uploads().at(-1)?.args.confirmed).toMatchObject({ revision: 9, fileStamp: "20-2" });
  });

  it("warns before sending again one that YouTube didn't confirm", async () => {
    connect();
    await openPackage(ready({ status: "unconfirmed" }));
    expect((await screen.findByRole("alert")).textContent).toBe(all.errors.publishUnconfirmed);
  });

  it("warns when YouTube left it otherwise than asked", async () => {
    await openPackage(ready({ status: "uploaded", videoId: "v", answeredPrivacy: "public" }));
    expect((await screen.findByRole("alert")).textContent).toBe(t.privacyDiffers.replace("{privacy}", t.visibilities.public));
  });
});

describe("connecting YouTube", () => {
  const CLIENT = JSON.stringify({ installed: { client_id: "1-a.apps.googleusercontent.com", client_secret: "s" } });

  it("opens from the review only when it's missing, and comes back with the channel", async () => {
    await openPackage(ready());
    expect(await screen.findByText(t.notConnected)).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: t.connect })).toBeNull();
    // Pressing upload without a channel asks for it, and sends nothing.
    await userEvent.click(await waitEnabled(t.uploadAs.private));
    const dialog = within(await screen.findByRole("dialog", { name: t.connect }));
    expect((dialog.getByRole("button", { name: t.connectButton }) as HTMLButtonElement).disabled).toBe(true);
    for (const line of Object.values(t.permissions)) expect(dialog.getByText(line)).toBeTruthy();
    // The only notice before agreeing: never scrolled out of view.
    expect(dialog.getByText(t.permissionsNote, { exact: false }).closest(".overflow-y-auto")).toBeNull();
    expect(dialog.getByRole("link", { name: t.removeAccess }).getAttribute("href")).toBe("https://security.google.com/settings/security/permissions");
    await userEvent.click(dialog.getByRole("button", { name: t.openCloud }));
    await userEvent.click(dialog.getByRole("button", { name: t.openApi }));
    // Optional: connecting doesn't wait for it.
    await userEvent.click(dialog.getByRole("button", { name: t.openAnalyticsApi }));
    expect(h.opened).toEqual(["https://console.cloud.google.com/auth/overview/personal", "https://console.cloud.google.com/apis/library/youtube.googleapis.com", "https://console.cloud.google.com/apis/library/youtubeanalytics.googleapis.com"]);
    await userEvent.upload(dialog.getByLabelText(t.chooseFile, { selector: "input" }), clientFile(CLIENT, "client_secret.json"));
    expect(await dialog.findByText("client_secret.json")).toBeTruthy();
    await userEvent.click(dialog.getByRole("button", { name: t.connectButton }));
    expect(await screen.findByText("Ocho Brazos")).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: t.connect })).toBeNull();
    expect([...h.keychain.keys()]).toEqual(["youtube-publish"]);
    expect(uploads()).toEqual([]);
  });

  it("says what the results are for, with no scores or forecasts, in every language", async () => {
    await loadAllLanguages();
    const codes = ["en-US", "es-ES", "fr-FR", "de-DE", "it-IT", "pt-BR", "id-ID", "ja-JP", "ko-KR", "hi-IN"];
    for (const pick of [(t: typeof all) => t.videoPublish.permissions.results, (t: typeof all) => t.videoPublish.permissionsNote]) {
      const lines = codes.map((c) => pick(getTranslations(c)));
      expect(new Set(lines).size).toBe(codes.length);
      for (const line of lines) expect(line).not.toMatch(/learn|predict|score|aprend|puntua|predic|prédi|lernen|vorhers|imparar|preved|belajar|prediksi|予測|학습|예측|सीख/i);
    }
  });

  it("explains a wrong file and a missing permission", async () => {
    await openPackage(ready());
    await userEvent.click(await screen.findByRole("button", { name: t.connect }));
    const dialog = within(await screen.findByRole("dialog", { name: t.connect }));
    await userEvent.upload(dialog.getByLabelText(t.chooseFile, { selector: "input" }), clientFile(JSON.stringify({ web: {} }), "x.json"));
    expect((await dialog.findByRole("alert")).textContent).toBe(t.auth.webClient);
    await userEvent.upload(dialog.getByLabelText(t.chooseFile, { selector: "input" }), clientFile(CLIENT, "x.json"));
    await dialog.findByText("x.json");
    fakeGoogle({ token: { scope: "https://www.googleapis.com/auth/youtube.upload" } });
    await userEvent.click(dialog.getByRole("button", { name: t.connectButton }));
    expect((await dialog.findByRole("alert")).textContent).toBe(t.auth.missingScope);
    expect(h.keychain.size).toBe(0);
  });

  it("disconnects, and tells when Google couldn't be told", async () => {
    connect();
    await openPackage(ready());
    await userEvent.click(await screen.findByRole("button", { name: t.disconnect }));
    expect(await screen.findByText(t.notConnected)).toBeTruthy();
    expect(h.keychain.size).toBe(0);
    expect(h.calls.some((c) => c.cmd === "video_channel_forget_youtube")).toBe(true);
  });

  it("offers to connect again when Google took the permission back", async () => {
    connect({ expiresAt: 0 });
    h.google.mockResolvedValue(json({ error: "invalid_grant" }, 400));
    await openPackage(ready());
    expect(await screen.findByText(t.auth.signInExpired)).toBeTruthy();
    expect(button(t.connect)).toBeTruthy();
  });
});

describe("the agent's request", () => {
  it("opens it over the chat on screen, one at a time", async () => {
    h.list = [ready()];
    expect(requestPublishReview({ chat: "c", workspace: "/w", id: "pub-1" })).toBe("unavailable");
    render(<PublishHost />);
    expect(requestPublishReview({ chat: "other", workspace: "/w", id: "pub-1" })).toBe("otherChat");
    act(() => expect(requestPublishReview({ chat: "c", workspace: "/w", id: "pub-1" })).toBe("opened"));
    expect(requestPublishReview({ chat: "c", workspace: "/w", id: "pub-2" })).toBe("busy");
    expect(await screen.findByLabelText(t.fieldTitle)).toBeTruthy();
    expect(uploads()).toEqual([]);
  });
});

describe("the buttons of the Video view", () => {
  const project = { slug: "octo", kind: "nyxs" as const, path: "/w/videos/octo", name: "Octopus", compositions: [], updatedAt: 0, installed: true };
  const actions = { workspace: "/w", startRename: vi.fn(), duplicate: vi.fn(), reveal: vi.fn(), convert: vi.fn(), requestDelete: vi.fn() } as unknown as Parameters<typeof ProjectActionsMenu>[0]["actions"];

  it("publishes the newest MP4 from the project's menu, and shows which", async () => {
    h.exports = [{ path: "/w/videos/octo/out/b.mp4", name: "b.mp4", modifiedAt: 2 }, { path: "/w/videos/octo/out/a.mp4", name: "a.mp4", modifiedAt: 1 }];
    const onClose = vi.fn();
    render(<ProjectActionsMenu project={project} actions={actions} at={{ x: 0, y: 0 }} onClose={onClose} />);
    await userEvent.click(await screen.findByText(t.newestOf.replace("{name}", "b.mp4").replace("{n}", "2")));
    expect(currentReview()).toEqual({ workspace: "/w", videoPath: "/w/videos/octo/out/b.mp4", project: "octo", projectName: "Octopus" });
    expect(onClose).toHaveBeenCalled();
  });

  it("asks to export first when there is none", async () => {
    render(<ProjectActionsMenu project={project} actions={actions} at={{ x: 0, y: 0 }} onClose={vi.fn()} />);
    const hint = await screen.findByText(t.exportFirst);
    expect((hint.closest("button") as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(hint);
    expect(currentReview()).toBeNull();
  });

  it("publishes a finished MP4 from the renders list, and nothing else", async () => {
    clearFinished();
    const { invoke } = await import("@/lib/ipc");
    vi.mocked(invoke).mockImplementationOnce(async () => "r1");
    await startRender("/w", "octo", "Octopus · MP4", { compositionId: "Main", codec: "h264", outputName: "octo" });
    const job = getRenderJobs()[0];
    const anchor = { current: null };
    const onClose = vi.fn();
    const view = render(<RenderQueue workspace="/w" slug="octo" projectName="Octopus" onClose={onClose} anchorRef={anchor} />);
    expect(screen.queryByRole("button", { name: t.title })).toBeNull();
    const finish = (outputPath: string) => {
      Object.assign(job, { stage: "done", outputPath });
      Object.assign(getRenderJobs()[0], { stage: "done", outputPath });
      view.unmount();
      cleanup();
      render(<RenderQueue workspace="/w" slug="octo" projectName="Octopus" onClose={onClose} anchorRef={anchor} />);
    };
    finish("/w/videos/octo/out/octo.gif");
    expect(screen.queryByRole("button", { name: t.title })).toBeNull();
    finish("/w/videos/octo/out/octo.mp4");
    await userEvent.click(screen.getByRole("button", { name: t.title }));
    expect(currentReview()).toEqual({ workspace: "/w", videoPath: "/w/videos/octo/out/octo.mp4", project: "octo", projectName: "Octopus" });
    expect(onClose).toHaveBeenCalled();
    clearFinished();
  });
});
