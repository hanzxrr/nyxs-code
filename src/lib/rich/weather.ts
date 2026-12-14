import { isObj, num, readObject, text } from "./json";

export const CONDITIONS = ["clear", "partly", "cloudy", "fog", "rain", "storm", "snow", "wind"] as const;
export type Condition = (typeof CONDITIONS)[number];

export interface WeatherDay {
  label: string;
  high: number;
  low?: number;
  condition: Condition;
  /** Chance of rain or snow, in percent. */
  rain?: number;
}

export interface Weather {
  place: string;
  /** Celsius or Fahrenheit, as every temperature in it. */
  unit: "C" | "F";
  temp: number;
  condition: Condition;
  night: boolean;
  text?: string;
  feels?: number;
  humidity?: number;
  wind?: string;
  source?: string;
  days: WeatherDay[];
}

const WORDS: [RegExp, Condition][] = [
  [/storm|thunder/, "storm"],
  [/snow|sleet|hail/, "snow"],
  [/rain|drizzle|shower/, "rain"],
  [/fog|mist|haze/, "fog"],
  [/part|mostly|few/, "partly"],
  [/cloud|overcast/, "cloudy"],
  [/wind/, "wind"],
];

/** The condition a word names; a clear sky when it names none. */
function condition(v: unknown): Condition {
  const word = String(v ?? "").toLowerCase();
  return WORDS.find(([re]) => re.test(word))?.[1] ?? "clear";
}

const percent = (v: unknown): number | undefined => {
  const n = num(typeof v === "string" ? v.replace("%", "") : v);
  return n === null ? undefined : Math.max(0, Math.min(100, Math.round(n)));
};

const MAX_DAYS = 8;

/** A ```weather block. Null without a place and a temperature. */
export function parseWeather(source: string): Weather | null {
  const raw = readObject(source);
  const place = text(raw?.place);
  const temp = num(raw?.temp);
  if (!raw || !place || temp === null) return null;
  const wind = text(raw.wind);
  return {
    place,
    unit: /f/i.test(String(raw.unit ?? "C")) ? "F" : "C",
    temp,
    condition: condition(raw.condition),
    night: raw.night === true,
    text: text(raw.text),
    feels: num(raw.feels) ?? undefined,
    humidity: percent(raw.humidity),
    wind: wind && /^[\d.]+$/.test(wind) ? `${wind} km/h` : wind,
    source: text(raw.source),
    days: (Array.isArray(raw.days) ? raw.days : [])
      .flatMap((d): WeatherDay[] => {
        if (!isObj(d)) return [];
        const high = num(d.high);
        const label = text(d.day) ?? text(d.label);
        return high === null || !label ? [] : [{ label, high, low: num(d.low) ?? undefined, condition: condition(d.condition), rain: percent(d.rain) }];
      })
      .slice(0, MAX_DAYS),
  };
}

/** A temperature given in `from`, in `to`. */
export function toUnit(value: number, from: "C" | "F", to: "C" | "F"): number {
  if (from === to) return value;
  return to === "F" ? (value * 9) / 5 + 32 : ((value - 32) * 5) / 9;
}
