import { isObj, readObject, text } from "./json";

export type CompareValue = string | boolean | null;

export interface Comparison {
  title?: string;
  items: { name: string; note?: string }[];
  /** One value per item, in their order; null where there is nothing to say. */
  rows: { label: string; values: CompareValue[] }[];
  /** The place of the item the agent recommends, or -1. */
  pick: number;
}

const value = (v: unknown): CompareValue => (typeof v === "boolean" ? v : (text(v) ?? null));

/** A ```compare block: `{"title"?, "items": [{"name", "note"?}], "rows": [{"label", "values"}],
 *  "pick"?: "<name>"}`. Null unless it has two to four items and something to compare. */
export function parseComparison(source: string): Comparison | null {
  const raw = readObject(source);
  if (!raw || !Array.isArray(raw.items) || !Array.isArray(raw.rows)) return null;
  const items = raw.items.map((it) => (isObj(it) ? { name: text(it.name) ?? "", note: text(it.note) ?? text(it.price) } : { name: text(it) ?? "" }));
  if (items.length < 2 || items.length > 4 || items.some((it) => !it.name)) return null;
  const rows = raw.rows.flatMap((r) => {
    if (!isObj(r) || !Array.isArray(r.values)) return [];
    const given = r.values;
    const values = items.map((_, i) => value(given[i]));
    const label = text(r.label);
    return label && values.some((v) => v !== null) ? [{ label, values }] : [];
  });
  if (!rows.length) return null;
  const pick = text(raw.pick)?.toLowerCase();
  return { title: text(raw.title), items, rows, pick: pick ? items.findIndex((it) => it.name.toLowerCase() === pick) : -1 };
}
