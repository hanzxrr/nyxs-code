import { test, expect, sendPrompt } from "../fixtures";

const TITLE = "Pin the language server's version";
const MESSAGE = "It stopped starting with TypeScript 7.\n\n**What to do**\n\n1. Pick the server by the project's version.\n2. Cover it with a test.";

test("a proposed task is read whole in the sidebar, checked in the open chat, and leaves once the agent finds it done", async ({ page, app, model }) => {
  await app();
  model.queue({ tools: [{ name: "ProposeTask", args: { title: TITLE, message: MESSAGE } }] }, { text: "Propuesta hecha." });
  await sendPrompt(page, "Mira el servidor");
  await expect(page.getByText("Propuesta hecha.")).toBeVisible();

  const row = page.getByRole("button", { name: TITLE, exact: true });
  await row.click();
  const card = page.getByRole("dialog", { name: TITLE });
  await expect(card.getByText("Cover it with a test.")).toBeVisible();
  await expect(card.getByRole("button", { name: "Sesión de prueba" })).toBeVisible();

  // Inside the window, with its buttons on one line.
  const box = (await card.boundingBox())!;
  const size = page.viewportSize()!;
  expect(box.x + box.width).toBeLessThanOrEqual(size.width);
  expect(box.y + box.height).toBeLessThanOrEqual(size.height);
  const line = async (name: string) => (await card.getByRole("button", { name }).boundingBox())!.y;
  expect(await line("Do it here")).toBe(await line("Check if it's still needed"));

  model.queue({ tools: [{ name: "ResolveTask", args: { task: TITLE } }] }, { text: "Ya estaba hecha." });
  await card.getByRole("button", { name: "Check if it's still needed" }).click();
  await expect(card).toBeHidden();
  await expect(page.getByText(`Check whether this task is still pending: ${TITLE}`)).toBeVisible();
  await expect(page.getByText("Ya estaba hecha.")).toBeVisible();
  await expect(row).toBeHidden();
  expect(JSON.stringify(model.requests.at(-2)!.messages)).toContain("Cover it with a test.");
});
