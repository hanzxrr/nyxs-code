import { test, expect, sendPrompt } from "../fixtures";

test("a view of the side panel that fails leaves the chat working, and Retry brings it back", async ({ page, app, model }) => {
  // The Files view, replaced by one that fails until the test says otherwise.
  await page.route(/\/components\/views\/FilesView\.tsx/, (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: 'export function FilesView() { if (!window.__filesWork) throw new TypeError("no files"); return "The files are back"; }',
    }),
  );
  await app();
  model.queue({ text: "Respuesta uno." }, { text: "Respuesta dos." });
  await sendPrompt(page, "Primera pregunta");
  await expect(page.getByText("Respuesta uno.")).toBeVisible();

  await page.getByRole("button", { name: "Show side panel" }).click();
  await page.getByRole("button", { name: "Files", exact: true }).click();
  const notice = page.getByRole("alert").filter({ hasText: "This view failed" });
  await expect(notice).toContainText("no files");
  await expect(page.getByText("Something broke in the UI")).toHaveCount(0);

  await sendPrompt(page, "Segunda pregunta");
  await expect(page.getByText("Respuesta dos.")).toBeVisible();
  await expect(notice).toBeVisible();

  await page.evaluate(() => Object.assign(window, { __filesWork: true }));
  await notice.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByText("The files are back")).toBeVisible();
  await expect(notice).toHaveCount(0);
});
