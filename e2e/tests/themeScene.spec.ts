import { test, expect, sendPrompt } from "../fixtures";

// A theme's animated Svg is played on two canvases (src/lib/mods/scene), which have to look as the
// picture they stand for and cover it only once they do.
const BACKDROP = "div.fixed.inset-0.-z-10";

test("a theme's scene plays on canvases that look like its picture", async ({ page, app }) => {
  test.slow();
  await app();
  // The command comes with the session's mods, which load after the page: before, it's a message.
  const box = page.getByRole("textbox").first();
  await expect(async () => {
    await box.fill("");
    await box.pressSequentially("/custom-t");
    await expect(page.getByText("custom-theme").first()).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 20_000 });
  await sendPrompt(page, "/custom-theme sakura-drift-night");
  const picture = page.locator(`${BACKDROP} img`);
  const stage = page.locator(`${BACKDROP} canvas`).nth(1);
  await expect(stage).toBeVisible({ timeout: 20_000 });
  await expect(picture).toBeHidden();

  const frame = () => stage.evaluate((c: HTMLCanvasElement) => c.toDataURL());
  const before = await frame();
  await expect.poll(frame).not.toBe(before);

  // The boughs barely move, so the top right corner is compared with the picture at its start.
  const far = await page.evaluate(async (sel) => {
    const box = document.querySelector(sel)!;
    const [img, ground, stage] = [box.querySelector("img")!, ...box.querySelectorAll("canvas")];
    const { width: w, height: h } = ground;
    const pixels = (draw: (g: CanvasRenderingContext2D) => void) => {
      const c = document.createElement("canvas");
      [c.width, c.height] = [w, h];
      const g = c.getContext("2d")!;
      draw(g);
      return g.getImageData(0, 0, w, h).data;
    };
    const still = new Image();
    still.src = img.src.replace("%3C%2Fstyle%3E", encodeURIComponent("*{animation:none!important}</style>"));
    await still.decode();
    const k = Math.max(w / 1600, h / 1000);
    const a = pixels((g) => g.drawImage(still, (w - 1600 * k) / 2, (h - 1000 * k) / 2, 1600 * k, 1000 * k));
    const b = pixels((g) => [ground, stage].forEach((c) => g.drawImage(c, 0, 0)));
    let off = 0;
    for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) > 60) off++;
    return off / (w * h);
  }, BACKDROP);
  expect(far).toBeLessThan(0.04);
});
