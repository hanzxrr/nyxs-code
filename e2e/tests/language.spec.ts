import { test, expect } from "../fixtures";

// The app loads only the language it shows (src/lib/i18nLocales.ts): English isn't bundled with
// the start any more, so a user in another language never downloads it.

test("starts in the user's language without loading English", async ({ page, app }) => {
  await app();
  // The first load starts clean (fixtures.ts); a reload keeps what's stored.
  await page.evaluate(() => localStorage.setItem("nyxs.language.v1", "es-ES"));
  const locales: string[] = [];
  page.on("request", (r) => {
    const m = /\/src\/locales\/([a-zA-Z-]+)\.ts/.exec(r.url());
    if (m) locales.push(m[1]);
  });
  await page.reload();
  await expect(page.getByRole("textbox", { name: "Describe una tarea o haz una pregunta" })).toBeVisible();
  expect(locales).toContain("es-ES");
  expect(locales).not.toContain("en-US");
});
