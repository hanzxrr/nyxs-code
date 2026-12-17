import { test, expect } from "../fixtures";

// Nyxs' own themes (src/themes): a new user starts with Cerezos de Medianoche, and Settings ›
// Appearance switches to another one, or to none, at once.
test("starts with Cerezos de Medianoche and switches themes from Settings › Appearance", async ({ page, app }) => {
  await app({ defaultTheme: true });
  await expect(page.locator(".night-cherry")).toHaveCount(1);
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);

  await page.getByRole("textbox", { name: /^(Type your coding request…|Type \/ for commands)$/ }).click();
  await page.keyboard.press("Control+,");
  const dialog = page.getByRole("dialog");
  await dialog.locator("nav button", { hasText: "Appearance" }).click();
  const themes = dialog.getByRole("radiogroup", { name: "Custom themes" });
  await expect(themes.getByRole("radio", { name: "Cerezos de Medianoche" })).toHaveAttribute("aria-checked", "true");

  // A light one: its landscape replaces the night scene and the window turns light.
  await themes.getByRole("radio", { name: "Tinta y Arce" }).click();
  await expect(page.locator(".ink-landscape")).toHaveCount(1);
  await expect(page.locator(".night-cherry")).toHaveCount(0);
  await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);

  // None takes the picture away, and the choice holds after a reload.
  await themes.getByRole("radio", { name: "None" }).click();
  await expect(page.locator(".ink-landscape, .night-scene")).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("textbox", { name: /^(Type your coding request…|Type \/ for commands)$/ })).toBeVisible();
  await expect(page.locator(".ink-landscape, .night-scene")).toHaveCount(0);
});
