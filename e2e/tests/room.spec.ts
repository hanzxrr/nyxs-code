import { test, expect, sendPrompt } from "../fixtures";

test("a session asked something in the room starts, answers there, and shows why it started", async ({ page, app, model }) => {
  await app();
  model.queue({ text: "Respuesta uno." });
  await sendPrompt(page, "Primera pregunta");
  await expect(page.getByText("Respuesta uno.")).toBeVisible();

  await page.getByRole("button", { name: "Show side panel" }).click();
  await page.getByRole("button", { name: "Project room" }).click();
  const log = page.getByRole("log", { name: "Project room" });
  const box = page.getByRole("textbox", { name: "Write in the room, or use @ to call a session" });

  // A note for nobody starts no one.
  await box.fill("Solo una nota");
  await box.press("Enter");
  await expect(log.getByText("Solo una nota")).toBeVisible();

  model.queue(
    { tools: [{ name: "RoomPost", args: { messages: [{ text: "Uso `menus.css`, lo dejo libre.", mention: ["user"] }] } }] },
    { text: "Ya les contesté." },
  );
  await box.pressSequentially("Qué archivo usas, @Ses");
  await page.getByRole("option", { name: /Sesión de prueba/ }).click();
  await expect(box).toHaveValue("Qué archivo usas, @Sesión de prueba ");
  const before = model.requests.length;
  await box.press("Enter");

  await expect(log.getByText("lo dejo libre", { exact: false })).toBeVisible();
  await expect(log.getByLabel("Read by everyone it's for")).toHaveCount(1);
  await expect(page.getByText("Ya les contesté.")).toBeVisible();
  await expect(page.getByText("You wrote in the room")).toBeVisible();

  // The model got the question, and not the note that was for nobody.
  const asked = JSON.stringify(model.requests[before].messages);
  expect(asked).toContain("Qué archivo usas");
  expect(asked).not.toContain("Solo una nota");
});
