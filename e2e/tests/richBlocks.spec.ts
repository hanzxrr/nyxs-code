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

test("the weather changes between Celsius and Fahrenheit", async ({ page, app, model }) => {
  await app();
  const days = [{ day: "Sat", high: 30, low: 24, condition: "rain", rain: 60 }, { day: "Sun", high: 31, low: 25, condition: "clear" }];
  model.queue({ text: block("weather", { place: "Miami", unit: "C", temp: 29, condition: "partly", humidity: 74, source: "weather.gov", days }) });
  await sendPrompt(page, "¿Qué tiempo hace?");

  await expect(page.getByText("Partly cloudy")).toBeVisible();
  await expect(page.getByText("29°")).toBeVisible();
  await page.getByRole("button", { name: "Switch to °F" }).click();
  await expect(page.getByText("84°")).toBeVisible();
  await expect(page.getByText("Source: weather.gov")).toBeVisible();
});

test("places are found on a map, opened from it and seen as cards", async ({ page, app, model }) => {
  await app();
  const asked: string[] = [];
  await page.route("https://tiles.openfreemap.org/**", (route) =>
    route.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ version: 8, sources: {}, layers: [{ id: "fondo", type: "background", paint: { "background-color": "#dfe6ea" } }] }) }),
  );
  await page.route("https://nominatim.openstreetmap.org/**", (route) => {
    asked.push(new URL(route.request().url()).searchParams.get("q") ?? "");
    return route.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: '[{"lat":"25.7650","lon":"-80.2526"}]' });
  });
  const places = [
    { name: "Versailles", type: "Cuban", address: "3555 SW 8th St, Miami", rating: 4.5, text: "El clásico de la Calle Ocho." },
    { name: "Domino Park", lat: 25.7657, lng: -80.2194 },
  ];
  model.queue({ text: block("places", { title: "Calle Ocho", places }) });
  await sendPrompt(page, "¿Dónde voy?");

  // Only the one without coordinates is looked up.
  const pin = page.locator(".maplibregl-marker", { hasText: "1" });
  await expect(pin).toBeVisible({ timeout: 20_000 });
  expect(asked).toEqual(["Versailles, 3555 SW 8th St, Miami"]);
  await pin.click();
  await expect(page.getByRole("button", { name: "Directions" })).toBeInViewport({ ratio: 1 });
  await expect(page.getByText("1 of 2")).toBeVisible();
  await page.getByRole("button", { name: "Next place" }).click();
  await expect(page.getByText("2 of 2")).toBeVisible();
  await expect(page.getByRole("button", { name: "Next place" })).toBeDisabled();
  await page.getByRole("button", { name: "Back to the list" }).click();

  await page.getByRole("button", { name: "Cards" }).click();
  await expect(page.getByRole("button", { name: "Directions" })).toHaveCount(2);
});

test("a plan is read day by day", async ({ page, app, model }) => {
  await app();
  model.queue({ text: block("itinerary", { title: "Lisboa", days: [{ label: "Día 1", stops: [{ time: "09:00", name: "Belém" }] }, { label: "Día 2", stops: [{ time: "10:00", name: "Sintra" }] }] }) });
  await sendPrompt(page, "Plan de dos días");

  await expect(page.getByText("Belém")).toBeVisible();
  await page.getByRole("tab", { name: "Día 2" }).click();
  await expect(page.getByText("Sintra")).toBeVisible();
  await expect(page.getByText("Belém")).toBeHidden();
});

test("a quiz is answered to its score, and studied as cards", async ({ page, app, model }) => {
  await app();
  const questions = [
    { question: "¿Capital de Perú?", options: ["Lima", "Quito"], answer: 0, why: "Desde 1535." },
    { question: "¿Río más largo?", options: ["Tajo", "Amazonas"], answer: 1 },
  ];
  model.queue({ text: block("quiz", { title: "Geografía", questions }) });
  await sendPrompt(page, "Hazme un examen");

  await page.getByRole("button", { name: /Lima/ }).click();
  await expect(page.getByText("That's right.")).toBeVisible();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: /Tajo/ }).click();
  await page.getByRole("button", { name: "See results" }).click();
  await expect(page.getByText("1 of 2 correct")).toBeVisible();
  await expect(page.getByText("Correct answer: Amazonas")).toBeVisible();

  await page.getByRole("button", { name: "Flashcards" }).click();
  await page.getByRole("button", { name: /¿Capital de Perú\?/ }).click();
  await expect(page.getByText("Desde 1535.")).toBeVisible();
});

test("a recipe follows the servings and its steps are crossed off", async ({ page, app, model }) => {
  await app();
  model.queue({ text: block("recipe", { title: "Arroz", servings: 4, ingredients: [{ amount: 300, unit: "g", name: "arroz" }, "sal"], steps: ["Lava el arroz.", { text: "Cuécelo.", minutes: 18 }] }) });
  await sendPrompt(page, "Receta de arroz");

  await page.getByRole("button", { name: "More servings" }).click();
  await expect(page.getByText("375 g arroz")).toBeVisible();
  const first = page.getByRole("button", { name: "Step 1 of 2" });
  await first.click();
  await expect(first).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Start the timer: 18:00" }).click();
  await expect(page.getByRole("button", { name: /Pause the timer: 17:5\d/ })).toBeVisible();
});

test("a draft keeps what the user changes in each version", async ({ page, app, model }) => {
  await app();
  const versions = [
    { label: "Formal", subject: "Reunión del lunes", text: "Estimada Ana:\n\n¿Le viene bien el lunes?" },
    { label: "Cercano", subject: "¿Nos vemos?", text: "¡Hola, Ana!" },
  ];
  model.queue({ text: block("draft", { kind: "email", to: "ana@example.com", versions }) });
  await sendPrompt(page, "Escríbele a Ana");

  const message = page.getByRole("textbox", { name: "Message", exact: true });
  await expect(message).toHaveValue(/Estimada Ana/);
  await message.fill("Cambiado");
  await page.getByRole("tab", { name: "Cercano" }).click();
  await expect(message).toHaveValue("¡Hola, Ana!");
  await page.getByRole("tab", { name: "Formal" }).click();
  await expect(message).toHaveValue("Cambiado");
  await expect(page.getByRole("button", { name: "Open in email" })).toBeVisible();
});

test("a translation shows both texts", async ({ page, app, model }) => {
  await app();
  model.queue({ text: block("translation", { from: "Español", to: "Japonés", lang: "ja", source: "Buenos días", text: "おはようございます", pronunciation: "Ohayō gozaimasu" }) });
  await sendPrompt(page, "Tradúcelo");

  await expect(page.getByText("おはようございます")).toBeVisible();
  await expect(page.getByText("Ohayō gozaimasu")).toBeVisible();
});

test("pictures that go together are a gallery, gone through one by one", async ({ page, app, model }) => {
  await app();
  await page.route("https://fotos.example/**", (route) =>
    route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="600" height="400" fill="teal"/></svg>' }),
  );
  model.queue({ text: `Aquí están:\n\n${[1, 2, 3, 4, 5, 6].map((n) => `![Foto ${n}](https://fotos.example/${n}.svg)`).join("\n\n")}\n\nListo.` });
  await sendPrompt(page, "Enséñame las fotos");

  await expect(page.getByText("+1")).toBeVisible();
  await page.getByRole("button", { name: "Open image: Foto 5" }).click();
  await expect(page.getByText("5 / 6")).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByText("6 / 6")).toBeVisible();
  await expect(page.getByRole("button", { name: "Next image" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(page.getByText("6 / 6")).toBeHidden();
});

test("cards are as wide as the chat, whatever its width and the text around them", async ({ page, app, model }) => {
  await app();
  const plan = block("itinerary", { days: [{ label: "Día 1", stops: ["Belém"] }] });
  model.queue({ text: [plan, block("translation", { source: "Sí", text: "Yes" }), block("chart", CHART), block("steps", STEPS)].join("\n\n") });
  await sendPrompt(page, "Hola");
  await expect(page.getByRole("group", { name: CHART.title })).toBeVisible();

  const body = page.locator("[data-message-body]").last();
  const widths = () => body.evaluate((el) => [el.clientWidth, ...[...el.children].map((c) => (c as HTMLElement).offsetWidth)]);
  for (const width of [1500, 800]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(async () => new Set(await widths()).size).toBe(1);
    // As the message box, less the margins of the text.
    const box = (await page.getByRole("textbox").last().boundingBox())!;
    expect((await widths())[0]).toBeGreaterThan(box.width * 0.85);
  }
});

test("a card has its shape while it is written", async ({ page, app, model }) => {
  await app();
  model.queue({ text: 'Un momento:\n\n```places\n{"title": "Ma' });
  await sendPrompt(page, "¿Dónde voy?");
  await expect(page.getByRole("status", { name: "Drawing…" })).toBeVisible();
});

test("a reply's sources are cited in the text and listed under its buttons", async ({ page, app, model }) => {
  await app();
  const VITE = "https://vite.dev/blog";
  const REL = "https://github.com/vitejs/vite/releases";
  const LOG = "https://github.com/vitejs/vite/blob/main/CHANGELOG.md";
  model.queue({ text: `Vite 8 usa Rolldown. [cite](${VITE}) La 8.4 trae DevTools. [cite](${LOG}) [cite](${REL})\n\n**Sources:**\n\n- [Vite 8.0 is out!](${VITE})\n- [CHANGELOG](${LOG})\n- [Releases](${REL})` });
  await sendPrompt(page, "¿Qué trae Vite?");

  const button = page.getByRole("button", { name: "3 sources" });
  await expect(button).toBeVisible();
  await expect(page.getByText("Sources:")).toHaveCount(0);
  const cites = page.locator("[data-cite]");
  await expect(cites).toHaveText([/vite/, /github\s*\+1/]);

  await button.click();
  await cites.nth(1).hover();
  const card = page.getByRole("tooltip");
  await expect(card.getByRole("link")).toHaveText([/CHANGELOG.*github\.com/, /Releases.*github\.com/]);
  await expect(page.locator(".sources-row[data-marked]")).toHaveCount(2);
  await page.mouse.move(5, 5);
  await expect(card).toHaveCount(0);

  await button.click();
  await expect(button).toHaveAttribute("aria-expanded", "false");
});
