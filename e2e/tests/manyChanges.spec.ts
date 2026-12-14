import { test, expect, sendPrompt } from "../fixtures";

const count = Number(process.env.NYXS_E2E_FILES ?? 2000);
const uncommitted = Array.from({ length: count }, (_, i) => ({ path: `src/pkg${String(i % 100).padStart(2, "0")}/file${i}.ts`, added: 3, removed: 1 }));

test("thousands of changed files are all listed, and any of them is a click away", async ({ page, app }) => {
  await app({ repo: { branch: "feature/login", prNumber: 7, ahead: 0, changes: { committed: [], uncommitted } } });
  await sendPrompt(page, "Hola");
  await page.getByRole("button", { name: "View changes" }).click();
  await expect(page.getByLabel(`${count * 3} lines added, ${count} removed`)).toBeVisible();
  await expect(page.getByRole("button", { name: "file0.ts" }).first()).toBeVisible();
  // Only what is near the view is in the page.
  expect(await page.evaluate(() => document.querySelectorAll("*").length)).toBeLessThan(6000);

  // The last file of the last folder, at the end of the list.
  const [list, diff] = [page.locator(".custom-scrollbar.w-60"), page.locator(".custom-scrollbar.flex-1.min-w-0")];
  const last = `file${count - 1}.ts`;
  const entry = list.getByRole("button", { name: last });
  await expect(async () => {
    await list.evaluate((el) => { el.scrollTop = el.scrollHeight; });
    await expect(entry).toBeVisible({ timeout: 500 });
  }).toPass();
  const header = diff.getByRole("button", { name: last });
  await expect(header).toHaveCount(0);
  await entry.click();
  await expect(header).toBeInViewport();
  await expect(diff.locator(".group\\/line").last()).toBeVisible();

  // One in the middle ends up right at the top of the view, and stays there. Its header alone would
  // say so anyway: it sticks to the top.
  await list.evaluate((el) => { el.scrollTop = el.scrollHeight / 2; });
  const middle = list.getByRole("button", { name: /^file\d+\.ts/ }).nth(40);
  const name = /file\d+\.ts/.exec((await middle.textContent())!)![0];
  await middle.click();
  const fromTop = async () => Math.abs((await diff.getByRole("button", { name }).locator("..").boundingBox())!.y - (await diff.boundingBox())!.y);
  await expect.poll(fromTop).toBeLessThan(2);
  await page.waitForTimeout(500);
  expect(await fromTop()).toBeLessThan(2);
});

test("thousands of new files count in the bar as in the view, and each shows its text", async ({ page, app }) => {
  const newFiles = Number(process.env.NYXS_E2E_FILES ?? 5000);
  await app({ repo: { branch: "feature/login", prNumber: 7, ahead: 0, changes: { committed: [], uncommitted: [] }, newFiles } });
  await sendPrompt(page, "Hola");
  const bar = page.getByRole("button", { name: "View changes" });
  await expect(bar).toHaveText(`+${newFiles * 3}-0`);
  const start = Date.now();
  await bar.click();
  await expect(page.getByLabel(`${newFiles * 3} lines added, 0 removed`)).toBeVisible();
  const diff = page.locator(".custom-scrollbar.flex-1.min-w-0");
  await expect(diff.getByText("// nuevos/000000.ts")).toBeVisible();
  test.info().annotations.push({ type: "open", description: `${Date.now() - start} ms` });

  const list = page.locator(".custom-scrollbar.w-60");
  const last = `${String(newFiles - 1).padStart(6, "0")}.ts`;
  const entry = list.getByRole("button", { name: last });
  await expect(async () => {
    await list.evaluate((el) => { el.scrollTop = el.scrollHeight; });
    await expect(entry).toBeVisible({ timeout: 500 });
  }).toPass();
  await entry.click();
  await expect(diff.getByText(`// nuevos/${last}`)).toBeInViewport();
  await expect(page.getByText("Too large")).toHaveCount(0);
});
