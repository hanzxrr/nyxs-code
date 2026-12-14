import { jsonrepair } from "jsonrepair";

export type Obj = Record<string, unknown>;

export const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/** The object in a block a model wrote, small slips included (a trailing comma, a single quote). */
export function readObject(source: string): Obj | null {
  for (const read of [JSON.parse, (s: string) => JSON.parse(jsonrepair(s))]) {
    try {
      const value: unknown = read(source);
      return isObj(value) ? value : null;
    } catch {
      // The next reader may manage.
    }
  }
  return null;
}

/** A number, or a string that holds one; null for anything else. */
export const num = (v: unknown): number | null => {
  const n = typeof v === "string" && v.trim() ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};

export const text = (v: unknown): string | undefined => {
  if (typeof v === "number") return String(v);
  return typeof v === "string" && v.trim() ? v.trim() : undefined;
};
