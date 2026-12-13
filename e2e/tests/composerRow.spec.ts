import { test, expect } from "../fixtures";

test("the buttons under the text box never lie over each other, and keep their names", async ({ page, app }) => {
  await app({ permissionMode: "acceptEdits" });
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith("optimicer.settings.v1"))!;
    const settings = JSON.parse(localStorage[key]);
    settings.deepseek.models[0].name = "deepseek-v4.1-flash-preview";
    localStorage[key] = JSON.stringify(settings);
  });
  await page.reload();
  const machine = page.getByRole("button", { name: "This computer" });
  await expect(machine).toBeVisible();
  const label = page.locator('[data-fold="machine"]');
  const wide = (await machine.boundingBox())!.width;

  for (const width of [1280, 900, 800, 740, 700, 660]) {
    await page.setViewportSize({ width, height: 700 });
    await page.waitForTimeout(150);
    const over = await page.evaluate(() => {
      const row = document.querySelector("[data-model-name]")!.closest("[data-composer] > div")!;
      const boxes = [...row.querySelectorAll("button")].map((b) => b.getBoundingClientRect());
      const edge = row.getBoundingClientRect();
      const inside = boxes.every((b) => b.left >= edge.left - 1 && b.right <= edge.right + 1);
      const apart = boxes.every((a, i) => boxes.every((b, j) => i >= j || a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1));
      return { inside, apart };
    });
    expect(over, `at ${width}px`).toEqual({ inside: true, apart: true });
  }

  // Only its icon is left, with its name for a screen reader and on hover.
  expect((await machine.boundingBox())!.width).toBeLessThan(wide / 2);
  await expect(label).toHaveAttribute("data-folded");
  await expect(machine).toHaveAttribute("data-tooltip", "This computer");

  await page.setViewportSize({ width: 1280, height: 700 });
  await expect(label).not.toHaveAttribute("data-folded");
  await expect(machine).not.toHaveAttribute("data-tooltip");
});
