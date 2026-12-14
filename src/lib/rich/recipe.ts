import { isObj, num, readObject, text } from "./json";
import { publicPage, webAddress } from "./links";

export interface Ingredient {
  amount?: number;
  unit?: string;
  name: string;
}

export interface Recipe {
  title: string;
  text?: string;
  servings: number;
  image?: string;
  url?: string;
  ingredients: Ingredient[];
  steps: { text: string; minutes?: number }[];
  notes?: string;
}

/** "2 units of eggs" is how a model fills the field, not how a recipe says it. */
const PLAIN_UNIT = /^(u|ud|uds|uni|unit|units|unidad|unidades|unidade|unité|unités|pieza|piezas|piece|pieces|pc|pcs|stück|stk)\.?$/i;

/** A ```recipe block. Null without ingredients or steps. */
export function parseRecipe(source: string): Recipe | null {
  const raw = readObject(source);
  const title = text(raw?.title);
  if (!raw || !title) return null;
  const ingredients = (Array.isArray(raw.ingredients) ? raw.ingredients : []).flatMap((i): Ingredient[] => {
    const name = isObj(i) ? text(i.name) : text(i);
    if (!name) return [];
    const amount = isObj(i) ? num(i.amount) : null;
    const unit = isObj(i) ? text(i.unit) : undefined;
    return [{ name, amount: amount !== null && amount > 0 ? amount : undefined, unit: unit && PLAIN_UNIT.test(unit) ? undefined : unit }];
  });
  const steps = (Array.isArray(raw.steps) ? raw.steps : []).flatMap((s) => {
    const body = isObj(s) ? text(s.text) : text(s);
    if (!body) return [];
    const minutes = isObj(s) ? num(s.minutes) : null;
    return [{ text: body, minutes: minutes !== null && minutes > 0 && minutes <= 1440 ? minutes : undefined }];
  });
  if (!ingredients.length || !steps.length) return null;
  const servings = num(raw.servings);
  return {
    title,
    text: text(raw.text) ?? text(raw.description),
    servings: servings !== null && servings >= 1 ? Math.round(servings) : 4,
    image: publicPage(raw.image)?.href,
    url: webAddress(raw.url) ?? undefined,
    ingredients,
    steps,
    notes: text(raw.notes),
  };
}

const FRACTIONS: [number, string][] = [
  [1 / 4, "¼"],
  [1 / 3, "⅓"],
  [1 / 2, "½"],
  [2 / 3, "⅔"],
  [3 / 4, "¾"],
];

/** An amount as a cook reads it: "1½", "375", "0,8". Weights and volumes keep plain numbers. */
export function writeAmount(value: number, unit: string | undefined, locale: string): string {
  const whole = Math.floor(value);
  if (!/^(g|kg|ml|l|cl|dl|oz|lb)\.?$/i.test(unit ?? "")) {
    const part = FRACTIONS.find(([f]) => Math.abs(value - whole - f) < 0.02);
    if (part) return `${whole || ""}${part[1]}`;
  }
  return new Intl.NumberFormat(locale, { maximumFractionDigits: value >= 20 ? 0 : value >= 3 ? 1 : 2 }).format(value);
}
