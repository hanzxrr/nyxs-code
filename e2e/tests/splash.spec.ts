import { test, expect } from "../fixtures";
import type { Page } from "@playwright/test";

// Whatever happens to the start-up splash's ink (src/lib/inkSplash/), the splash goes away and the
// app is there. The other tests don't see it: an automated browser skips it.

type Probe = { __splash?: string[] };

/** How the ink's thread misbehaves. */
type Fault = "can't be created" | "fails" | "never answers" | "fails halfway";

/** Plays the splash as for a person, and notes which one shows. */
async function asAPerson(page: Page, fault?: Fault): Promise<void> {
  await page.addInitScript((fault) => {
    Object.defineProperty(Navigator.prototype, "webdriver", { get: () => false });
    const shown: string[] = ((window as Probe).__splash = []);
    new MutationObserver(() => {
      const kind = document.getElementById("nyxs-splash")?.dataset.splash;
      if (kind && shown.at(-1) !== kind) shown.push(kind);
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-splash"] });

    if (!fault) return;
    class InkThread {
      onerror: (() => void) | null = null;
      onmessage: ((e: { data: unknown }) => void) | null = null;
      constructor() {
        if (fault === "can't be created") throw new Error("no threads here");
        if (fault === "fails") setTimeout(() => this.onerror?.(), 50);
        if (fault !== "fails halfway") return;
        setTimeout(() => this.onmessage?.({ data: { startedAt: performance.timeOrigin + performance.now() } }), 50);
        setTimeout(() => this.onmessage?.({ data: "failed" }), 500);
      }
      postMessage() {}
      terminate() {}
    }
    // Only the ink's: the app has other threads.
    window.Worker = new Proxy(window.Worker, {
      construct: (Real, args: ConstructorParameters<typeof Worker>) => (args[1]?.name === "ink-splash" ? new InkThread() : new Real(...args)),
    });
  }, fault);
}

async function expectApp(page: Page): Promise<void> {
  await expect(page.locator("#nyxs-splash")).toHaveCount(0, { timeout: 15_000 });
  await page.getByRole("textbox", { name: /^(Type your coding request…|Type \/ for commands)$/ }).click();
}

const shown = (page: Page) => page.evaluate(() => (window as Probe).__splash);

test("the splash plays and goes away", async ({ page, app }) => {
  await asAPerson(page);
  await app();
  await expectApp(page);
  // The ink, or the logo where there is no GPU to draw it (a CI runner).
  expect((await shown(page))?.[0]).toBe("ink");
});

test("the logo plays instead and goes away without OffscreenCanvas", async ({ page, app }) => {
  await page.addInitScript(() => {
    delete (HTMLCanvasElement.prototype as Partial<HTMLCanvasElement>).transferControlToOffscreen;
  });
  await asAPerson(page);
  await app();
  await expectApp(page);
  expect(await shown(page)).toEqual(["ink", "logo"]);
});

for (const fault of ["can't be created", "fails", "never answers"] as const) {
  test(`the logo plays instead and goes away when the thread ${fault}`, async ({ page, app }) => {
    await asAPerson(page, fault);
    await app();
    await expectApp(page);
    expect(await shown(page)).toEqual(["ink", "logo"]);
  });
}

test("the splash goes away when the thread fails halfway", async ({ page, app }) => {
  await asAPerson(page, "fails halfway");
  await app();
  await expectApp(page);
  expect(await shown(page)).toEqual(["ink"]);
});

test("with less motion the splash doesn't play: it goes as soon as the app is there", async ({ page, app }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await asAPerson(page);
  await app();
  await expect.poll(() => page.evaluate(() => document.getElementById("nyxs-splash")?.getAnimations({ subtree: true }).length ?? 0)).toBe(0);
  await expectApp(page);
});

// The paper is there from the first paint: a light one before a dark app would flash.
const DARK = "rgb(33, 33, 33)";
const LIGHT = "rgb(245, 244, 240)";

test("the splash's paper is the one of the theme, from the start", async ({ page, app }) => {
  await page.addInitScript(() => {
    new MutationObserver((_, seen) => {
      const splash = document.getElementById("nyxs-splash");
      if (!splash) return;
      seen.disconnect();
      (window as Probe).__splash = [getComputedStyle(splash).backgroundColor];
    }).observe(document, { subtree: true, childList: true });
  });

  // Until a theme is chosen, the system's.
  await page.emulateMedia({ colorScheme: "dark" });
  await app();
  expect(await shown(page)).toEqual([DARK]);
  await page.emulateMedia({ colorScheme: "light" });
  await page.reload();
  expect(await shown(page)).toEqual([LIGHT]);

  // The chosen one, whatever the system's.
  const chooseTheme = (name: "dark" | "light") =>
    page.evaluate(async (name) => {
      const theme: { setThemePreference(theme: string): void } = await import(/* @vite-ignore */ `${location.origin}/src/lib/theme.ts`);
      theme.setThemePreference(name);
    }, name);
  await chooseTheme("dark");
  await page.reload();
  expect(await shown(page)).toEqual([DARK]);
  await page.emulateMedia({ colorScheme: "dark" });
  await chooseTheme("light");
  await page.reload();
  expect(await shown(page)).toEqual([LIGHT]);
});
