import { expect, it } from "vitest";
import { mailtoUrl, parseDraft } from "../draft";
import { parseItinerary } from "../itinerary";
import { directionsUrl, parsePlaces } from "../places";
import { parseQuiz } from "../quiz";
import { parseRecipe, writeAmount } from "../recipe";
import { parseTranslation } from "../translation";
import { parseWeather, toUnit } from "../weather";

const json = JSON.stringify;

it("reads the weather, with a condition for words of any service", () => {
  const w = parseWeather(json({ place: "Miami", unit: "C", temp: "29", condition: "Partly cloudy", humidity: "74 %", wind: 18, days: [{ day: "Sáb", high: 30, low: 24, condition: "Thunderstorms", rain: 120 }, { day: "Dom" }] }))!;
  expect(w).toMatchObject({ place: "Miami", temp: 29, condition: "partly", humidity: 74, wind: "18 km/h", night: false });
  expect(w.days).toEqual([{ label: "Sáb", high: 30, low: 24, condition: "storm", rain: 100 }]);
  expect(parseWeather(json({ place: "Miami" }))).toBeNull();
  expect(toUnit(30, "C", "F")).toBe(86);
  expect(Math.round(toUnit(86, "F", "C"))).toBe(30);
});

it("reads places, without what can't be one", () => {
  const p = parsePlaces(
    json({
      places: [
        { name: "Versailles", address: "3555 SW 8th St, Miami", rating: 4.5, url: "https://versailles.example/", image: "http://192.168.1.1/a.png", tips: ["a", "b", "c", "d"] },
        { name: "Playa", lat: 25.79, lon: -80.13, rating: 9, url: "javascript:alert(1)" },
        { text: "sin nombre" },
      ],
    }),
  )!;
  expect(p.places).toHaveLength(2);
  expect(p.places[0]).toMatchObject({ rating: 4.5, image: undefined, tips: ["a", "b", "c"], at: undefined });
  expect(p.places[1]).toMatchObject({ at: { lat: 25.79, lng: -80.13 }, rating: undefined, url: undefined });
  expect(directionsUrl(p.places[0])).toBe("https://www.google.com/maps/dir/?api=1&destination=Versailles%2C%203555%20SW%208th%20St%2C%20Miami");
  expect(directionsUrl(p.places[1])).toContain("destination=25.79%2C-80.13");
});

it("reads a plan by days, with stops that are only a name", () => {
  expect(parseItinerary(json({ title: "Lisboa", days: [{ label: "Día 1", stops: [{ time: "09:00", name: "Belém", text: "Pasteles" }, "Alfama"] }, { label: "Día 2", stops: [] }] }))).toEqual({
    title: "Lisboa",
    days: [{ label: "Día 1", stops: [{ time: "09:00", name: "Belém", text: "Pasteles" }, { name: "Alfama" }] }],
  });
  expect(parseItinerary(json({ days: [] }))).toBeNull();
});

it("takes a quiz's answer as a position or as its text, and cards without options", () => {
  const q = parseQuiz(json({ questions: [{ question: "¿Capital?", options: ["Lima", "Quito"], answer: 1 }, { question: "¿Río?", options: ["Nilo", "Tajo"], answer: "nilo" }] }))!;
  expect(q).toMatchObject({ mode: "quiz", both: true });
  expect(q.questions.map((x) => [x.correct, x.answer])).toEqual([[1, "Quito"], [0, "Nilo"]]);

  const cards = parseQuiz(json({ questions: [{ question: "ねこ", answer: "gato" }, { question: "¿2+2?", options: ["3", "4"], answer: 1 }] }))!;
  expect(cards).toMatchObject({ mode: "cards", both: false });
  // A position no option has says nothing: the question is left out.
  expect(parseQuiz(json({ questions: [{ question: "x", options: ["a", "b"], answer: 7 }] }))).toBeNull();
});

it("keeps the code of a question on its own lines", () => {
  const read = (q: object) => parseQuiz(json({ questions: [{ answer: "x", ...q }] }))!.questions[0];
  expect(read({ question: "¿Qué falla?\nfunction A() {\n  return 1;\n}" })).toMatchObject({ question: "¿Qué falla?", code: "function A() {\n  return 1;\n}", lang: "js" });
  expect(read({ question: "¿Qué imprime?\n```py\nprint(1)\n```" })).toMatchObject({ question: "¿Qué imprime?", code: "print(1)", lang: "py" });
  expect(read({ question: "¿Y esto?", code: "a = 1", lang: "py" })).toMatchObject({ question: "¿Y esto?", code: "a = 1", lang: "py" });
  expect(read({ question: "Una pregunta\nen dos líneas" }).code).toBeUndefined();
});

it("reads a recipe and writes its amounts as a cook would", () => {
  const r = parseRecipe(json({ title: "Arroz", servings: 4, ingredients: [{ amount: 300, unit: "g", name: "arroz" }, "sal"], steps: ["Lava el arroz.", { text: "Cuece.", minutes: 18 }] }))!;
  expect(r.ingredients).toEqual([{ amount: 300, unit: "g", name: "arroz" }, { name: "sal" }]);
  expect(r.steps).toEqual([{ text: "Lava el arroz." }, { text: "Cuece.", minutes: 18 }]);
  expect(parseRecipe(json({ title: "Arroz", ingredients: ["sal"] }))).toBeNull();
  expect(parseRecipe(json({ title: "Arroz", ingredients: [{ amount: 2, unit: "u", name: "hojas de laurel" }], steps: ["Cuece."] }))!.ingredients[0].unit).toBeUndefined();

  expect(writeAmount(1.5, "tazas", "es-ES")).toBe("1½");
  expect(writeAmount(0.5, undefined, "es-ES")).toBe("½");
  expect(writeAmount(0.5, "kg", "es-ES")).toBe("0,5");
  expect(writeAmount(312.5, "g", "es-ES")).toBe("313");
});

it("reads a draft in versions and writes the address that opens it in the mail app", () => {
  const d = parseDraft(json({ kind: "email", to: "ana@example.com", subject: "Reunión", versions: [{ label: "Formal", text: "Hola,\nAna" }, { label: "Cercano", subject: "¿Nos vemos?", text: "¡Ana!" }] }))!;
  expect(d.versions.map((v) => v.subject)).toEqual(["Reunión", "¿Nos vemos?"]);
  expect(parseDraft(json({ kind: "message", text: "Llego tarde" }))).toEqual({ email: false, to: undefined, versions: [{ text: "Llego tarde" }] });
  expect(parseDraft(json({ kind: "email" }))).toBeNull();

  expect(mailtoUrl("ana@example.com", "A & B", "Hola,\nAna")).toBe("mailto:ana@example.com?subject=A%20%26%20B&body=Hola%2C%0D%0AAna");
  expect(mailtoUrl("Ana (trabajo)", undefined, "x")).toBe("mailto:?body=x");
  expect(mailtoUrl(undefined, undefined, "x".repeat(3000))).toBeNull();
});

it("reads a translation, with a language only when it is a code", () => {
  expect(parseTranslation(json({ from: "Español", to: "Japonés", lang: "ja", source: "Hola", text: "こんにちは", pronunciation: "Konnichiwa" }))).toMatchObject({ lang: "ja", text: "こんにちは" });
  expect(parseTranslation(json({ lang: "Japonés", source: "Hola", text: "やあ" }))!.lang).toBeUndefined();
  expect(parseTranslation(json({ source: "Hola" }))).toBeNull();
});
