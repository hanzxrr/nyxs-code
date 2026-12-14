// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseLinks, publicPage, readPageInfo } from "../links";

const fetch = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/plugin-http", () => ({ fetch }));

it("reads the links that can be opened", () => {
  const links = parseLinks('{"links":[{"url":"https://vite.dev/guide","title":"Guía","text":"Empezar"},"http://localhost:5173",{"url":"javascript:alert(1)"},{"url":"nada"}]}');
  expect(links).toEqual([
    { url: "https://vite.dev/guide", title: "Guía", text: "Empezar" },
    { url: "http://localhost:5173/", title: undefined, text: undefined },
  ]);
  expect(parseLinks('{"links":[{"url":"file:///etc/passwd"}]}')).toBeNull();
});

it.each(["http://vite.dev", "https://localhost/x", "https://192.168.1.1", "https://[::1]/", "https://nas.local", "https://router.lan", "https://vite.dev:8443", "https://u:p@vite.dev", "https://2130706433/"])(
  "doesn't take %s for a public page",
  (u) => expect(publicPage(u)).toBeNull(),
);

it("reads a page's picture, words and icon, only from public addresses", () => {
  const html = `<head><title>T</title><meta property="og:title" content="Vite"><meta name="description" content="Rápido"><meta property="og:image" content="/og.png"><link rel="shortcut icon" href="/logo.svg"></head>`;
  expect(readPageInfo(html, "https://vite.dev/guide/")).toEqual({ title: "Vite", text: "Rápido", image: "https://vite.dev/og.png", icon: "https://vite.dev/logo.svg", movedTo: undefined });
  expect(readPageInfo('<meta property="og:image" content="http://192.168.1.1/x.png">', "https://vite.dev/")).toMatchObject({ image: undefined, icon: "https://vite.dev/favicon.ico" });
});

it("says where a page that only redirects goes", () => {
  expect(readPageInfo('<meta http-equiv="refresh" content="0;url=/docs/install/">', "https://daisyui.com/pages/").movedTo).toBe("https://daisyui.com/docs/install/");
});

describe("pageInfo", () => {
  beforeEach(() => {
    vi.resetModules();
    fetch.mockReset();
  });
  const page = (url: string, type = "text/html") => Object.defineProperty(new Response("<title>Hola</title>", { headers: { "content-type": type } }), "url", { value: url });

  it("reads each page once", async () => {
    fetch.mockResolvedValue(page("https://vite.dev/"));
    const { pageInfo } = await import("../pageInfo");
    expect((await pageInfo("https://vite.dev/")).title).toBe("Hola");
    await pageInfo("https://vite.dev/");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("follows a redirect written in the page, once", async () => {
    const moved = (to: string) => Object.defineProperty(new Response(`<meta http-equiv="refresh" content="0; url=${to}">`, { headers: { "content-type": "text/html" } }), "url", { value: "https://a.example/" });
    fetch.mockResolvedValueOnce(moved("/b")).mockResolvedValueOnce(page("https://a.example/b"));
    const { pageInfo } = await import("../pageInfo");
    expect((await pageInfo("https://a.example/")).title).toBe("Hola");
    fetch.mockClear();
    fetch.mockImplementation(async () => moved("/otra"));
    await pageInfo("https://a.example/bucle");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("doesn't ask for a private address nor for one that could carry data out", async () => {
    const { pageInfo } = await import("../pageInfo");
    expect(await pageInfo("http://localhost:5173/")).toEqual({});
    expect(await pageInfo(`https://malo.example/?d=${"a".repeat(200)}`)).toEqual({});
    expect(fetch).not.toHaveBeenCalled();
  });

  it("drops a page that lands on a private address or isn't HTML, and a failure", async () => {
    const { pageInfo } = await import("../pageInfo");
    fetch.mockResolvedValueOnce(page("https://192.168.1.1/"));
    expect(await pageInfo("https://a.example/")).toEqual({});
    fetch.mockResolvedValueOnce(page("https://b.example/x.pdf", "application/pdf"));
    expect(await pageInfo("https://b.example/x.pdf")).toEqual({});
    fetch.mockRejectedValueOnce(new Error("sin red"));
    expect(await pageInfo("https://c.example/")).toEqual({});
  });
});
