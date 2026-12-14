import { test, expect, sendPrompt } from "../fixtures";

const CHART = {
  type: "line",
  title: "Mensajes enviados por plataforma",
  y: { title: "Mensajes por mes" },
  labels: ["Jul", "Ago", "Sep", "Oct", "Nov", "Dic"],
  series: [
    { name: "Escritorio", values: [1840, 2210, 2650, 3120, 3980, 4730] },
    { name: "Web", values: [1320, 1410, 1690, 1580, 1870, 2040] },
    { name: "Móvil", values: [420, 560, 610, 890, 1150, 1390] },
  ],
};

const STEPS = {
  title: "Poner en marcha el proyecto",
  steps: [
    { title: "Comprueba que Node está instalado", text: "Necesitas la versión 20 o superior.", code: "node -v", lang: "bash" },
    { title: "Instala las dependencias", text: "La primera vez tarda un par de minutos.", code: "npm install", lang: "bash" },
    { title: "Crea el archivo de entorno", text: "Copia `.env.example` como `.env` y rellena la clave." },
  ],
};

const block = (lang: string, body: string | object) => `\`\`\`${lang}\n${typeof body === "string" ? body : JSON.stringify(body)}\n\`\`\``;

test("a chart shows its values under the pointer and as a table", async ({ page, app, model }) => {
  await app();
  model.queue({ text: `Así va el año:\n\n${block("chart", CHART)}\n\nEl escritorio manda.` });
  await sendPrompt(page, "Enséñame los mensajes por mes");

  const chart = page.getByRole("group", { name: CHART.title });
  await expect(chart).toBeVisible();
  const box = (await chart.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.5, box.y + 100);
  await expect(page.getByRole("status").filter({ hasText: "Escritorio" })).toBeVisible();

  await page.getByRole("button", { name: "Show as a table" }).click();
  await expect(page.getByRole("cell", { name: "4,730" })).toBeVisible();
});

test("a Mermaid block is drawn as a picture, and one with an error shows its code", async ({ page, app, model }) => {
  await app();
  model.queue({ text: `${block("mermaid", "flowchart LR\n  A[Usuario envía] --> B{¿Hay sesión?}\n  B -- Sí --> C[Reanudar]\n  B -- No --> D[Crear sesión]")}\n\n${block("mermaid", "flowchart LR\n  A[[[ -->")}` });
  await sendPrompt(page, "Dibuja el flujo");

  const diagram = page.getByRole("img", { name: "Diagram" });
  await expect(diagram).toBeVisible({ timeout: 20_000 });
  expect(await diagram.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth)).toBeGreaterThan(100);
  await expect(page.getByText("This diagram has an error, so here is its code.")).toBeVisible();

  await page.getByRole("button", { name: "Show the code" }).click();
  await expect(page.getByText("A[Usuario envía] --> B{¿Hay sesión?}")).toBeVisible();
});

test("formulas are drawn and prices stay as they are", async ({ page, app, model }) => {
  await app();
  model.queue({ text: "La media es $\\bar{x} = \\frac{1}{n}\\sum x_i$ y cuesta entre $5 y $10.\n\n$$\n\\int_0^\\infty e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}\n$$" });
  await sendPrompt(page, "Dame la fórmula");

  await expect(page.locator(".reply-text .katex")).toHaveCount(2);
  await expect(page.locator(".reply-text .katex-display")).toHaveCount(1);
  await expect(page.getByText("y cuesta entre $5 y $10.")).toBeVisible();
});

test("a guide is followed step by step or read whole", async ({ page, app, model }) => {
  await app();
  model.queue({ text: block("steps", STEPS) });
  await sendPrompt(page, "¿Cómo lo arranco?");

  await expect(page.getByText("Comprueba que Node está instalado")).toBeVisible();
  await expect(page.getByText("Instala las dependencias")).toBeHidden();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByText("Instala las dependencias")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Run in/ })).toBeVisible();

  await page.getByRole("button", { name: "See all the steps" }).click();
  for (const s of STEPS.steps) await expect(page.getByText(s.title)).toBeVisible();
});

test("options are compared point by point, with the recommended one marked", async ({ page, app, model }) => {
  await app();
  model.queue({
    text: block("compare", {
      items: [{ name: "Prisma", note: "Gratis" }, { name: "Drizzle" }],
      rows: [
        { label: "Migraciones", values: ["Automáticas", "En SQL"] },
        { label: "Motor aparte", values: [true, false] },
      ],
      pick: "Drizzle",
    }),
  });
  await sendPrompt(page, "¿Prisma o Drizzle?");

  const table = page.getByRole("table", { name: "Prisma, Drizzle" });
  await expect(table.getByRole("columnheader", { name: "Drizzle" })).toContainText("Recommended");
  await expect(table.getByRole("row", { name: "Motor aparte" }).getByRole("cell")).toHaveText(["Yes", "No"]);
});

test("links show each page's picture, or its site when it can't be read", async ({ page, app, model }) => {
  await app();
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  await page.route("https://guia.example/**", (route) =>
    route.request().url().endsWith(".png")
      ? route.fulfill({ contentType: "image/png", body: png })
      : route.fulfill({
          contentType: "text/html",
          headers: { "access-control-allow-origin": "*" },
          body: '<head><title>Guía de Vite</title><meta property="og:image" content="/foto.png"><link rel="icon" href="/icono.png"></head>',
        }),
  );
  model.queue({ text: block("links", { links: [{ url: "https://guia.example/vite", text: "Para empezar" }, { url: "https://caida.example/", title: "Otra página" }] }) });
  await sendPrompt(page, "¿Dónde lo leo?");

  // The title comes from the page: the block didn't give one.
  const first = page.getByRole("link", { name: /Guía de Vite/ });
  await expect(first).toContainText("guia.example");
  await expect(first.locator('img[src="https://guia.example/foto.png"]')).toHaveCSS("opacity", "1");
  await expect(page.getByRole("link", { name: /Otra página/ })).toContainText("caida.example");
});
