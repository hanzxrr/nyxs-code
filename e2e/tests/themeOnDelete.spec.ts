import { test, expect, sendPrompt } from "../fixtures";

// The theme's animation lives in the backdrop's picture: a new element, or one frame without it,
// starts it over. Deleting the open session lands on the new session, which may have been loaded
// before the theme was chosen.
test("deleting sessions leaves the project's theme running", async ({ page, app, model }) => {
  test.slow();
  await app();
  let n = 0;
  await page.route("**/api/title", (r) => r.fulfill({ json: { title: `Sesión ${++n}` } }));
  const newSession = page.getByRole("button", { name: "New session", exact: true });
  for (const i of [1, 2]) {
    if (i > 1) await newSession.click();
    model.queue({ text: `Respuesta ${i}.` });
    await sendPrompt(page, `Pregunta ${i}`);
    await expect(page.getByText(`Respuesta ${i}.`)).toBeVisible();
    await expect(page.getByRole("button", { name: new RegExp(`^Sesión ${i}`) }).first()).toBeVisible();
  }
  // The new session loads here with no theme, and the theme is chosen in another one.
  await newSession.click();
  await expect(page.getByText("Pregunta 2", { exact: true })).toHaveCount(0);
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: /^Sesión 2/ }).first().click();
  await expect(page.getByText("Pregunta 2", { exact: true })).toBeVisible();
  await sendPrompt(page, "/custom-theme sakura-drift-night");
  // Out of sight once its canvases play it (themeScene.spec.ts), and the same element all along.
  await expect(page.locator("div.fixed.inset-0.-z-10 img")).toHaveCount(1);
  await page.waitForTimeout(500);

  await page.evaluate(() => {
    const w = window as unknown as { __changes: string[] };
    const picture = document.querySelector("div.fixed.inset-0.-z-10 img");
    w.__changes = [];
    const look = () => {
      if (document.querySelector("div.fixed.inset-0.-z-10 img") !== picture) w.__changes.push("picture");
      if (!document.documentElement.classList.contains("mod-backdrop")) w.__changes.push("colors");
    };
    new MutationObserver(look).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
  });

  // Another session first, then the open one.
  for (const name of [/^Sesión 1/, /^Sesión 2/]) {
    await page.getByRole("button", { name }).first().click({ button: "right" });
    await page.getByRole("menuitem", { name: /^Delete/ }).or(page.getByRole("button", { name: /^Delete/ })).first().click();
    await page.getByRole("alertdialog").getByRole("button", { name: /^Delete/ }).click();
    await expect(page.getByRole("button", { name })).toHaveCount(0);
    await page.waitForTimeout(1500);
  }
  await expect(page.getByText("Pregunta 2", { exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __changes: string[] }).__changes)).toEqual([]);
});
