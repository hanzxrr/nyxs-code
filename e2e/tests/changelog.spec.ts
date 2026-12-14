import { test, expect } from "../fixtures";

test("What's new loads its list when it opens, and offers Retry when it can't", async ({ page, app }) => {
  let requests = 0;
  let broken = true;
  await page.route(/\/lib\/changelog\.ts/, (route) => {
    requests++;
    return broken ? route.abort() : route.continue();
  });
  await app();
  await expect(page.getByRole("button", { name: "Files", exact: true })).toBeVisible();
  expect(requests).toBe(0);

  const open = async () => {
    await page.getByRole("button", { name: "Menu", exact: true }).click();
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowRight");
    await page.getByRole("menuitem", { name: "What's new" }).click();
  };
  await open();
  const dialog = page.getByRole("dialog", { name: "What's new" });
  await expect(dialog.getByRole("alert")).toContainText("This view failed");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  await open();
  await expect(dialog.getByRole("alert")).toBeVisible();
  broken = false;
  await dialog.getByRole("button", { name: "Retry" }).click();
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await expect(dialog.getByText("0.9.0", { exact: true })).toBeVisible();
});

test("the account menu's changelog opens the same list", async ({ page, app }) => {
  await app();
  await page.getByRole("complementary").getByRole("button").last().click();
  await page.getByRole("button", { name: "Help", exact: true }).click();
  await page.getByRole("menuitem", { name: "View changelog" }).click();
  await expect(page.getByRole("dialog", { name: "What's new" }).getByText("0.9.0", { exact: true })).toBeVisible();
});
