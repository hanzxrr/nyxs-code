// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useState } from "react";
import { generateText } from "ai";
import type { Settings } from "@/lib/settings";

const getToken = vi.fn(async (): Promise<string | null> => "session-token");
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), getToken: () => getToken() }));

const { NYXS_BASE_URL, NYXS_CONNECTED, NYXS_MODEL_ID, useNyxsModel, withNyxs } = await import("@/lib/nyxsProvider");
const { PROVIDERS, getActiveModels, getModel } = await import("@/lib/models");
const { fetchProviderModels } = await import("@/lib/providerModels");
const { buildModel, thinkingOptions } = await import("@/lib/modelClient");
const { cloudSupport } = await import("@/lib/cloud/cloudCredentials");

const fetchMock = vi.fn<typeof fetch>();
vi.stubGlobal("fetch", fetchMock);

const serves = (id: string, context_length = 524288) => async () => Response.json({ data: [{ id, context_length }] });
const refuses = async () => Response.json({ error: { code: "nyxs_not_allowed", message: "no" } }, { status: 403 });
const empty = () => Object.fromEntries(Object.keys(PROVIDERS).map((id) => [id, { apiKey: "" }])) as unknown as Settings;
const sent = (i = 0) => {
  const [url, init] = fetchMock.mock.calls[i];
  return { url: String(url), auth: new Headers(init?.headers).get("authorization"), body: init?.body ? JSON.parse(String(init.body)) : null };
};

const run = (initial = empty()) =>
  renderHook(() => {
    const [settings, setSettings] = useState(initial);
    useNyxsModel(setSettings);
    return settings;
  });
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

beforeEach(() => {
  fetchMock.mockReset();
  getToken.mockResolvedValue("session-token");
});

describe("the Nyxs provider", () => {
  it("appears turned on, with the active model, for an account with access", async () => {
    fetchMock.mockImplementation(serves("deepseek-v4.1-flash"));
    const { result } = run();
    await settle();
    expect(sent()).toMatchObject({ url: `${NYXS_BASE_URL}/models`, auth: "Bearer session-token" });
    expect(getActiveModels(result.current)).toEqual([
      expect.objectContaining({ id: NYXS_MODEL_ID, name: "deepseek-v4.1-flash", contextWindow: 524288 }),
    ]);
  });

  it("isn't there without access, and goes when it's taken away", async () => {
    fetchMock.mockImplementation(refuses);
    const none = run();
    await settle();
    expect(none.result.current.nyxs).toEqual({ apiKey: "" });

    const had = withNyxs(empty(), { id: NYXS_MODEL_ID, apiModel: "m", name: "m", description: "", provider: "nyxs" });
    const taken = run(had);
    await settle();
    expect(getActiveModels(taken.result.current)).toEqual([]);
    expect(getModel(NYXS_MODEL_ID, taken.result.current)).toBeUndefined();
  });

  it("is the default only when no other provider has a model", () => {
    const model = { id: NYXS_MODEL_ID, apiModel: "m", name: "m", description: "", provider: "nyxs" as const };
    const alone = withNyxs(empty(), model);
    expect(getActiveModels(alone)[0].id).toBe(NYXS_MODEL_ID);
    for (const id of ["claude-code", "openai", "custom"] as const) {
      const own = { id: `${id}:own`, apiModel: "own", name: "own", description: "", provider: id };
      expect(getActiveModels({ ...alone, [id]: { apiKey: "k", models: [own], enabled: [own.id] } })[0].id, id).toBe(own.id);
    }
  });

  it("is asked for again on coming back when the first read failed", async () => {
    fetchMock.mockImplementationOnce(async () => new Response("", { status: 503 }));
    fetchMock.mockImplementation(serves("deepseek-v4.1-flash"));
    const { result } = run();
    await settle();
    expect(getActiveModels(result.current)).toEqual([]);
    window.dispatchEvent(new Event("focus"));
    await settle();
    expect(getActiveModels(result.current)[0]?.id).toBe(NYXS_MODEL_ID);
  });

  it("stays as it was when the server doesn't answer", async () => {
    fetchMock.mockImplementation(async () => new Response("", { status: 503 }));
    const had = withNyxs(empty(), { id: NYXS_MODEL_ID, apiModel: "m", name: "m", description: "", provider: "nyxs" });
    const { result } = run(had);
    await settle();
    expect(result.current).toBe(had);
  });

  it("keeps a chat on it, and the user's switch, when the active model changes", async () => {
    const model = { id: NYXS_MODEL_ID, apiModel: "deepseek-v4.1-flash", name: "deepseek-v4.1-flash", description: "", provider: "nyxs" as const };
    const on = withNyxs(empty(), model);
    const swapped = withNyxs(on, { ...model, apiModel: "qwen3.8-flash-next", name: "qwen3.8-flash-next" });
    expect(getModel(NYXS_MODEL_ID, swapped)?.name).toBe("qwen3.8-flash-next");
    expect(getActiveModels(swapped)).toHaveLength(1);
    const off = { ...on, nyxs: { ...on.nyxs, enabled: [] } };
    expect(getActiveModels(withNyxs(off, { ...model, apiModel: "other", name: "other" }))).toEqual([]);
  });

  it("sends the session and the reasoning level to the Nyxs server, never to the settings' address", async () => {
    fetchMock.mockImplementation(serves("deepseek-v4.1-flash"));
    const cfg = { apiKey: NYXS_CONNECTED, baseUrl: "https://elsewhere.example/v1" };
    const [model] = await fetchProviderModels(PROVIDERS.nyxs, cfg);
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(
      Response.json({ id: "1", created: 0, model: "m", choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "hola" } }], usage: {} }),
    );
    const settings = { ...empty(), nyxs: cfg };
    const { providerOptions } = thinkingOptions(model, "max", false);
    const { text } = await generateText({ model: buildModel(model, settings), prompt: "hi", providerOptions: providerOptions as never });
    expect(text).toBe("hola");
    expect(sent()).toMatchObject({ url: `${NYXS_BASE_URL}/chat/completions`, auth: "Bearer session-token", body: { reasoning_effort: "max" } });
  });

  it("says the account has no access when it's lost in the middle of a chat, without retrying", async () => {
    fetchMock.mockImplementation(refuses);
    const model = { id: NYXS_MODEL_ID, apiModel: "m", name: "m", description: "", provider: "nyxs" as const };
    const settings = withNyxs(empty(), model);
    await expect(generateText({ model: buildModel(model, settings), prompt: "hi" })).rejects.toMatchObject({ key: "nyxsNoAccess" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("doesn't go to the cloud, which has no session to use it with", () => {
    expect(cloudSupport("nyxs").ok).toBe(false);
  });
});
