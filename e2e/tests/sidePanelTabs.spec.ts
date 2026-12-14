import { test, expect, sendPrompt } from "../fixtures";

test("the side panel is one, with a tab for everything open in it", async ({ page, app, model }) => {
  await app({ files: { "a.ts": "export const a = 1;\n" } });
  model.queue({ text: "Hola." });
  await sendPrompt(page, "hola");
  await expect(page.getByText("Hola.", { exact: true })).toBeVisible();

  const tabs = page.getByRole("tab");
  const add = async (view: string) => {
    await page.getByRole("button", { name: "New tab" }).click();
    await page.getByRole("menuitem", { name: view }).click();
  };
  // Nothing open: the list of views.
  await page.getByRole("button", { name: "Show side panel" }).click();
  await page.getByRole("button", { name: "Files", exact: true }).click();
  await add("Browser");
  await expect(tabs).toHaveText(["Files", "New tab"]);
  await add("Terminal");
  await add("Browser");
  await expect(tabs).toHaveText(["Files", "New tab", "Terminal", "New tab"]);
  await expect(tabs.last()).toHaveAttribute("aria-selected", "true");

  // Dragged by its name, a tab goes with the pointer and the others make it room.
  const middle = async (i: number) => {
    const box = (await tabs.nth(i).boundingBox())!;
    return { x: box.x + box.width / 3, y: box.y + box.height / 2 };
  };
  const drag = async (from: number, to: number) => {
    // Once the tabs are done sliding, or the press lands on another one.
    await expect.poll(() => tabs.evaluateAll((els) => els.every((el) => getComputedStyle(el).transform === "none"))).toBe(true);
    const [a, b] = [await middle(from), await middle(to)];
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x - 20, b.y + 60, { steps: 15 });
  };
  await drag(3, 0);
  await expect(tabs).toHaveText(["New tab", "Files", "New tab", "Terminal"]);
  // Escape takes it back.
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(tabs).toHaveText(["Files", "New tab", "Terminal", "New tab"]);
  await drag(3, 0);
  await page.mouse.up();
  await expect(tabs).toHaveText(["New tab", "Files", "New tab", "Terminal"]);
  await expect(tabs.first()).toHaveAttribute("aria-selected", "true");
  await expect(tabs.first()).toHaveCSS("transform", "none");
  // And with the keyboard.
  await tabs.first().focus();
  await page.keyboard.press("Control+Shift+ArrowRight");
  await expect(tabs).toHaveText(["Files", "New tab", "New tab", "Terminal"]);
  await page.keyboard.press("Control+Shift+ArrowLeft");
  await expect(tabs.first()).toBeFocused();

  // Hidden, it keeps everything.
  await page.getByRole("button", { name: "Hide side panel" }).click();
  await expect(tabs).toHaveCount(0);
  await page.getByRole("button", { name: "Show side panel" }).click();
  await expect(tabs).toHaveText(["New tab", "Files", "New tab", "Terminal"]);

  await tabs.filter({ hasText: "Files" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Close all tabs" }).click();
  await expect(tabs).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Show side panel" })).toBeVisible();
});
