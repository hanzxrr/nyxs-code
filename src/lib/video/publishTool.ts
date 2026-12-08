import type { VideoToolDef, VideoToolResult } from "@/lib/videoTools";
import { VideoToolError } from "./agentEdits";
import { checkPackage, deletePackage, emptyPackage, listPackages, PUBLISH_CATEGORIES, savePackage, type PublishCategory, type PublishCheck, type PublishPackage, type PublishSlot, type PublishSource, type Visibility } from "./publishApi";
import { requestPublishReview, type ReviewAnswer } from "./publishReview";
import { addDays, inCalendarOrder, isTimeZone, planSlots, slotProblem, slotTakenBy, slotToUtc, todayIn } from "./publishPlan";
import { workspaceFor, type VideoCallContext } from "./videoControl";

// The agent's side of publishing: it prepares packages and dates. It can't upload: `publish_review`
// only opens the dialog where the user reads everything and presses the button themselves.

type Json = Record<string, unknown>;

/** How many videos the plan wants ready before the first goes out. */
const RESERVE = 10;
const MAX_PLAN = 60;

const schema = (properties: Json, required?: string[]): VideoToolDef["inputSchema"] => ({ type: "object", properties, ...(required ? { required } : {}), additionalProperties: false });

const VISIBILITIES: Visibility[] = ["private", "scheduled", "unlisted", "public"];

const localZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Why the dialog didn't open, and what the agent can do about it. */
const REVIEW_REFUSED: Record<Exclude<ReviewAnswer, "opened">, string> = {
  otherChat: "The user is looking at another chat, and the dialog only opens over the one on screen. Tell them it's ready: they can open it from here or with \"Publish to YouTube\" in the video's menu.",
  busy: "The publish dialog is already open on a video. Let the user finish with it first.",
  unavailable: "The publish dialog isn't available in this window. Tell the user to open it with \"Publish to YouTube\" in the video's menu.",
};

async function find(workspace: string, id: unknown): Promise<PublishPackage> {
  const all = await listPackages(workspace);
  const found = all.find((p) => p.id === id);
  if (!found) throw new VideoToolError(`No publish package "${String(id)}". Packages: ${all.map((p) => `${p.id} "${p.title}"`).join(", ") || "none"}.`);
  return found;
}

function when(p: PublishPackage): string {
  if (p.visibility !== "scheduled") return p.visibility;
  return p.publishAt ? `scheduled ${p.publishAt.date} ${p.publishAt.time} ${p.publishAt.timeZone} (${slotToUtc(p.publishAt) ?? "invalid date"})` : "scheduled, no date yet";
}

const line = (p: PublishPackage) => `${p.id} [${p.status}] "${p.title}" · ${when(p)}${p.videoId ? ` · https://youtu.be/${p.videoId}` : ""}${p.error ? ` · ${p.error}` : ""}`;

function checkText(check: PublishCheck): string {
  const f = check.facts;
  const file = f ? `File: ${f.width}×${f.height}, ${Math.round(f.durationSecs * 10) / 10} s, ${f.loudnessLufs === null ? "no loudness" : `${f.loudnessLufs} LUFS`}.` : "File: not readable.";
  const issues = check.issues.map((i) => `${i.level === "error" ? "ERROR" : "warning"} ${i.code}: ${i.message}`);
  return [file, issues.length ? issues.join("\n") : "Nothing to fix."].join("\n");
}

const check = (p: PublishPackage) => checkPackage(p, p.visibility === "scheduled" ? slotToUtc(p.publishAt) : null);

function readSources(value: unknown): PublishSource[] {
  if (!Array.isArray(value)) throw new VideoToolError("sources is a list of {title, url}.");
  return value.map((s) => {
    const o = (typeof s === "string" ? { url: s } : (s ?? {})) as Json;
    const url = String(o.url ?? "").trim();
    if (url && !/^https?:\/\/\S+$/.test(url)) throw new VideoToolError(`"${url}" isn't a web address.`);
    return { title: String(o.title ?? "").trim(), url };
  });
}

function readSlot(value: unknown, old: PublishSlot | null): PublishSlot {
  const o = (value ?? {}) as Json;
  const slot = { date: String(o.date ?? old?.date ?? ""), time: String(o.time ?? old?.time ?? ""), timeZone: String(o.time_zone ?? old?.timeZone ?? localZone()) };
  const problem = slotProblem(slot);
  if (problem) throw new VideoToolError(problem);
  return slot;
}

function readAnswer(value: unknown, name: string): boolean | null {
  if (value === null || typeof value === "boolean") return value;
  throw new VideoToolError(`${name} is true, false or null (not answered).`);
}

/** The package with what the input says changed. */
export function applyPackageInput(old: PublishPackage, input: Json, resolve: (path: string) => string): PublishPackage {
  const p = { ...old };
  const text = (key: string) => String(input[key] ?? "").trim();
  if (input.video_path !== undefined) p.videoPath = resolve(text("video_path"));
  if (input.project !== undefined) p.project = text("project") || null;
  if (input.title !== undefined) p.title = text("title");
  if (input.description !== undefined) p.description = text("description");
  if (input.sources !== undefined) p.sources = readSources(input.sources);
  if (input.sources_label !== undefined) p.sourcesLabel = text("sources_label");
  if (input.credits_label !== undefined) p.creditsLabel = text("credits_label");
  if (input.language !== undefined) p.language = text("language");
  if (input.category !== undefined) {
    if (!PUBLISH_CATEGORIES.includes(input.category as PublishCategory)) throw new VideoToolError(`category is one of YouTube's ids: ${PUBLISH_CATEGORIES.join(", ")}.`);
    p.category = input.category as PublishCategory;
  }
  if (input.realistic_ai !== undefined) p.realisticAi = readAnswer(input.realistic_ai, "realistic_ai");
  if (input.made_for_kids !== undefined) p.madeForKids = readAnswer(input.made_for_kids, "made_for_kids");
  if (input.publish_at !== undefined) p.publishAt = input.publish_at === null ? null : readSlot(input.publish_at, old.publishAt);
  if (input.visibility !== undefined) {
    if (!VISIBILITIES.includes(input.visibility as Visibility)) throw new VideoToolError(`visibility is ${VISIBILITIES.join(", ")}.`);
    p.visibility = input.visibility as Visibility;
  }
  return p;
}

const SLOT_SCHEMA = {
  type: ["object", "null"],
  properties: { date: { type: "string", description: "YYYY-MM-DD" }, time: { type: "string", description: "HH:MM, 24 hours" }, time_zone: { type: "string", description: "Like \"Europe/Madrid\"; this computer's by default." } },
  additionalProperties: false,
};

const resolver = (workspace: string, ctx: VideoCallContext) => (path: string) => {
  if (!path || /^([a-zA-Z]:[\\/]|[\\/])/.test(path)) return path;
  return ctx.resolve ? ctx.resolve(path) : `${workspace.replace(/[\\/]+$/, "")}/${path}`;
};

async function savePackageTool(input: Json, ctx: VideoCallContext): Promise<VideoToolResult> {
  const workspace = workspaceFor(ctx);
  const old = input.id === undefined ? emptyPackage() : await find(workspace, input.id);
  const next = applyPackageInput(old, input, resolver(workspace, ctx));
  if (!next.videoPath) throw new VideoToolError("Pass video_path: the finished MP4, as render returned it.");
  const saved = await savePackage(workspace, next);
  const taken = saved.visibility === "scheduled" && saved.publishAt ? slotTakenBy(await listPackages(workspace), saved.id, saved.publishAt) : undefined;
  const clash = taken ? `\nwarning slotTaken: "${taken.title}" (${taken.id}) goes out at that same moment.` : "";
  const found = await check(saved).then(checkText, (e: unknown) => `Not checked: ${e instanceof Error ? e.message : String(e)}`);
  return { text: `Saved ${line(saved)}\n${found}${clash}` };
}

async function planTool(input: Json, ctx: VideoCallContext): Promise<VideoToolResult> {
  const workspace = workspaceFor(ctx);
  const zone = String(input.time_zone ?? localZone());
  if (!isTimeZone(zone)) throw new VideoToolError(`"${zone}" isn't a time zone: use a name like "Europe/Madrid".`);
  const start = String(input.start_date ?? addDays(todayIn(zone), 1));
  const whole = (value: unknown, fallback: number, min: number) => Math.max(min, Math.round(Number(value ?? fallback)) || min);
  const options = { startDate: start, time: String(input.time ?? ""), timeZone: zone, dailyCount: whole(input.daily_count, RESERVE, 0), thenEveryDays: whole(input.then_every_days, 2, 1) };
  const problem = slotProblem({ date: start, time: options.time, timeZone: zone });
  if (problem) throw new VideoToolError(problem);

  const all = await listPackages(workspace);
  const ids = Array.isArray(input.ids) ? input.ids.map(String) : null;
  const open = all.filter((p) => p.status === "draft" || p.status === "failed");
  const chosen = ids ? ids.map((id) => open.find((p) => p.id === id) ?? id) : open.sort((a, b) => a.createdAt - b.createdAt);
  const unknown = chosen.filter((p): p is string => typeof p === "string");
  if (unknown.length) throw new VideoToolError(`These aren't packages waiting to go out: ${unknown.join(", ")}.`);
  const packages = (chosen as PublishPackage[]).slice(0, MAX_PLAN);
  if (!packages.length) throw new VideoToolError("There are no packages waiting to go out: save them first with publish_save.");

  const slots = planSlots(packages.length, options);
  const lines = packages.map((p, i) => `${slots[i].date} ${slots[i].time} ${zone} · "${p.title}" (${p.id})`);
  const reserve = packages.length < RESERVE ? `\nOnly ${packages.length} ready: the plan is to start with ${RESERVE} in reserve.` : "";
  const planned = new Set(packages.map((p) => p.id));
  const rest = all.filter((p) => !planned.has(p.id));
  const clashes = slots.map((s) => slotTakenBy(rest, "", s)).filter((p): p is PublishPackage => !!p);
  if (clashes.length) throw new VideoToolError(`Another video already goes out at one of those moments: ${clashes.map((p) => `"${p.title}" (${p.id})`).join(", ")}. Change the start date or the time.`);
  if (input.apply !== true) return { text: `Plan (not saved; apply: true saves it):\n${lines.join("\n")}${reserve}` };
  for (let i = 0; i < packages.length; i++) await savePackage(workspace, { ...packages[i], visibility: "scheduled", publishAt: slots[i] });
  return { text: `Saved these dates. Nothing was sent to YouTube: each video still needs the user's confirmation (publish_review).\n${lines.join("\n")}${reserve}` };
}

export const PUBLISH_TOOLS: VideoToolDef[] = [
  {
    name: "publish_list",
    description: "The videos prepared for YouTube, in calendar order: their id, status, date and link. With an id, everything in it and what there is to fix.",
    inputSchema: schema({ id: { type: "string" } }),
    readOnly: true,
    run: async ({ id }, ctx) => {
      const workspace = workspaceFor(ctx);
      if (id !== undefined) {
        const p = await find(workspace, id);
        const c = await check(p).then((r) => `${checkText(r)}\nDescription as it goes out:\n${r.description}`, (e: unknown) => `Not checked: ${e instanceof Error ? e.message : String(e)}`);
        return { text: `${JSON.stringify(p, null, 1)}\n${c}` };
      }
      const all = inCalendarOrder(await listPackages(workspace));
      return { text: all.length ? all.map(line).join("\n") : "No videos prepared yet: publish_save." };
    },
  },
  {
    name: "publish_save",
    description:
      "Prepares a finished MP4 for YouTube (or changes what was prepared, with its id) and checks it: vertical 9:16, at most 3 minutes, a whole file, its sound level, the texts' limits. It uploads nothing. Leave realistic_ai and made_for_kids out unless the user told you: they answer them.",
    inputSchema: schema({
      id: { type: "string", description: "The one to change; a new one without it." },
      video_path: { type: "string", description: "The MP4, as render returned it." },
      project: { type: "string", description: "The video project it came from." },
      title: { type: "string", description: "At most 100 characters; short." },
      description: { type: "string", description: "Without the sources, which go under it. No hashtags." },
      sources: { type: "array", items: { type: "object", properties: { title: { type: "string" }, url: { type: "string" } }, additionalProperties: false }, description: "Where the facts come from." },
      sources_label: { type: "string", description: "What goes before them, in the video's language: \"Fuentes:\"." },
      credits_label: { type: "string", description: "What goes before the credits of the CC BY models the video shows, in its language: \"Créditos:\". The credits themselves go in by themselves, from the render." },
      language: { type: "string", description: "The video's language: \"en\", \"es-ES\"." },
      category: { type: "string", enum: [...PUBLISH_CATEGORIES], description: "YouTube's category, 27 by default: 27 Education, 1 Film & Animation, 2 Autos & Vehicles, 10 Music, 15 Pets & Animals, 17 Sports, 19 Travel & Events, 20 Gaming, 22 People & Blogs, 23 Comedy, 24 Entertainment, 25 News & Politics, 26 Howto & Style, 28 Science & Technology." },
      realistic_ai: { type: ["boolean", "null"], description: "Whether it shows realistic scenes, people or events made or altered with AI. A clearly unreal animation doesn't count." },
      made_for_kids: { type: ["boolean", "null"] },
      visibility: { type: "string", enum: VISIBILITIES, description: "private by default. scheduled: private until publish_at, then public." },
      publish_at: SLOT_SCHEMA,
    }),
    readOnly: false,
    run: savePackageTool,
  },
  {
    name: "publish_plan",
    description: "Lays out the calendar of the videos waiting to go out: one a day at the same time for daily_count days (10), then one every then_every_days (2). It shows the plan; apply: true saves the dates. It sends nothing to YouTube.",
    inputSchema: schema(
      {
        time: { type: "string", description: "HH:MM, 24 hours." },
        time_zone: { type: "string", description: "Like \"Europe/Madrid\"; this computer's by default." },
        start_date: { type: "string", description: "YYYY-MM-DD; tomorrow by default." },
        daily_count: { type: "number" },
        then_every_days: { type: "number" },
        ids: { type: "array", items: { type: "string" }, description: "Which, in order; all the ones waiting by default." },
        apply: { type: "boolean" },
      },
      ["time"],
    ),
    readOnly: false,
    run: planTool,
  },
  {
    name: "publish_delete",
    description: "Removes a prepared video from the list. It touches neither the file nor YouTube.",
    inputSchema: schema({ id: { type: "string" } }, ["id"]),
    readOnly: false,
    run: async ({ id }, ctx) => {
      const workspace = workspaceFor(ctx);
      const p = await find(workspace, id);
      await deletePackage(workspace, p.id);
      return { text: `Removed "${p.title}" from the list.` };
    },
  },
  {
    name: "publish_review",
    description:
      "Opens the publish dialog on a prepared video, for the user to read and upload it themselves. Only they can press its button: you can't upload, schedule on YouTube or confirm for them, so don't try it any other way (not in the browser either). It returns at once; see what they did with publish_list.",
    inputSchema: schema({ id: { type: "string" } }, ["id"]),
    readOnly: false,
    run: async ({ id }, ctx) => {
      if (ctx.txn) throw new VideoToolError("publish_review can't go in a batch: the user reviews one video at a time.");
      const workspace = workspaceFor(ctx);
      const p = await find(workspace, id);
      if (p.status === "uploaded") throw new VideoToolError(`It's already on YouTube: https://youtu.be/${p.videoId ?? ""}`);
      const answer = requestPublishReview({ chat: ctx.chat, workspace, id: p.id });
      if (answer !== "opened") throw new VideoToolError(REVIEW_REFUSED[answer]);
      return { text: `The dialog is open on "${p.title}". The user decides there: end your turn and wait for them.` };
    },
  },
];
