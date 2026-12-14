import { memo, useId, useMemo, useState } from "react";
import { Cloud, CloudFog, CloudLightning, CloudMoon, CloudRain, CloudSnow, CloudSun, Moon, Sun, Wind, type LucideIcon } from "lucide-react";
import { useTranslations } from "@/lib/i18n";
import { parseWeather, toUnit, type Condition } from "@/lib/rich/weather";
import { cn } from "@/lib/utils";
import { CodeBlock } from "../markdown";
import { CardSkeleton } from "./CardSkeleton";
import { WeatherSky } from "./WeatherSky";

const ICONS: Record<Condition, LucideIcon> = { clear: Sun, partly: CloudSun, cloudy: Cloud, fog: CloudFog, rain: CloudRain, storm: CloudLightning, snow: CloudSnow, wind: Wind };

/** The sky behind the card: from, to, and whether its text is dark. */
const SKIES: Record<Condition, [string, string, boolean?]> = {
  clear: ["#2f7fd6", "#1c5fae"],
  partly: ["#4a86c5", "#2d62a0"],
  cloudy: ["#6f7b89", "#525d69"],
  fog: ["#bcc1c5", "#a3a9ae", true],
  rain: ["#4a5767", "#313c4a"],
  storm: ["#343b4c", "#181c27"],
  snow: ["#dfe6ef", "#b9c5d4", true],
  wind: ["#54759b", "#3b5a80"],
};
const NIGHT: [string, string, boolean?] = ["#131a30", "#0a0e1c"];

const UNIT_KEY = "nyxs.weatherUnit.v1";

function savedUnit(): "C" | "F" | null {
  const u = localStorage.getItem(UNIT_KEY);
  return u === "C" || u === "F" ? u : null;
}

/** A ```weather block: the sky as it is now and the days ahead. */
export const WeatherCard = memo(function WeatherCard({ source, closed }: { source: string; closed: boolean }) {
  const t = useTranslations().richBlocks;
  const w = useMemo(() => (closed ? parseWeather(source) : null), [source, closed]);
  const [chosen, setChosen] = useState(savedUnit);
  const gradient = useId().replace(/[^\w-]/g, "");
  if (!closed) return <CardSkeleton kind="weather" label={t.drawing} />;
  if (!w) return <CodeBlock lang="json" content={source} />;

  const unit = chosen ?? w.unit;
  const other = unit === "C" ? "F" : "C";
  const degrees = (n: number) => `${Math.round(toUnit(n, w.unit, unit))}°`.replace("-", "−");
  const names: Record<Condition, string> = {
    clear: t.skyClear,
    partly: t.skyPartly,
    cloudy: t.skyCloudy,
    fog: t.skyFog,
    rain: t.skyRain,
    storm: t.skyStorm,
    snow: t.skySnow,
    wind: t.skyWind,
  };
  const open = w.condition === "clear" || w.condition === "partly";
  const [from, to, ink] = w.night && open ? NIGHT : SKIES[w.condition];
  const Now = w.night && open ? (w.condition === "clear" ? Moon : CloudMoon) : ICONS[w.condition];
  const facts = [
    w.feels !== undefined && t.feelsLike.replace("{t}", degrees(w.feels)),
    w.humidity !== undefined && t.humidity.replace("{n}", `${w.humidity} %`),
    w.wind && t.wind.replace("{n}", w.wind),
  ].filter(Boolean);

  // The highs as one line across the days, each over its column.
  const n = w.days.length;
  const top = Math.max(...w.days.map((d) => d.high));
  const span = top - Math.min(...w.days.map((d) => d.high));
  const ys = w.days.map((d) => 4 + (span ? (top - d.high) / span : 0.5) * 26);
  const line = `${ys.map((y, i) => (i ? `C${i} ${ys[i - 1]} ${i} ${y} ${i + 0.5} ${y}` : `M0 ${y}H0.5`)).join("")}H${n}`;

  return (
    <div
      style={{ background: `linear-gradient(170deg, ${from}, ${to})` }}
      className={cn("relative my-3 w-full overflow-hidden rounded-[8px]", ink ? "text-[#1d2733]" : "text-white")}
    >
      <WeatherSky condition={w.condition} night={w.night} />
      <div className="relative p-4">
        <div className="flex items-start justify-between gap-3">
          <p className="min-w-0 truncate text-[13px] font-medium">{w.place}</p>
          <button
            type="button"
            onClick={() => {
              localStorage.setItem(UNIT_KEY, other);
              setChosen(other);
            }}
            aria-label={t.changeUnit.replace("{unit}", `°${other}`)}
            className={cn("-mr-1 -mt-1 rounded-[6px] px-2 py-1 text-[12px] leading-4 transition-colors", ink ? "hover:bg-black/10" : "hover:bg-white/15")}
          >
            °{unit}
          </button>
        </div>
        <div className="mt-1 flex items-end justify-between gap-4">
          <p className="text-[44px] font-light leading-none tracking-tight">{degrees(w.temp)}</p>
          <p className="flex min-w-0 items-center gap-2 text-[14px]">
            <Now className="h-5 w-5 shrink-0" aria-hidden />
            <span className="truncate">{w.text ?? names[w.condition]}</span>
          </p>
        </div>
        {facts.length > 0 && <p className="mt-2 text-[12px] opacity-85">{facts.join("  ·  ")}</p>}
      </div>
      {n > 1 && (
        <div className={cn("relative border-t px-2 pb-2 pt-3", ink ? "border-black/10 bg-white/20" : "border-white/15 bg-black/15")}>
          <svg viewBox={`0 0 ${n} 34`} preserveAspectRatio="none" height={34} className="block w-full overflow-visible" aria-hidden>
            <defs>
              <linearGradient id={gradient} x2="0" y2="1">
                <stop stopColor="currentColor" stopOpacity={0.2} />
                <stop offset="1" stopColor="currentColor" stopOpacity={0} />
              </linearGradient>
            </defs>
            <path d={`${line}V34H0Z`} fill={`url(#${gradient})`} />
            <path d={line} fill="none" stroke="currentColor" strokeOpacity={0.75} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
          </svg>
          <ol className="mt-1.5 grid text-center text-[12px] leading-[18px] tabular-nums" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
            {w.days.map((d, i) => {
              const Icon = ICONS[d.condition];
              return (
                <li key={i} className="flex min-w-0 flex-col items-center">
                  <span className="text-[14px] font-medium">{degrees(d.high)}</span>
                  {d.low !== undefined && <span className="opacity-70">{degrees(d.low)}</span>}
                  <Icon className="my-1 h-4 w-4" aria-label={names[d.condition]} role="img" />
                  <span className="w-full truncate px-0.5">{d.label}</span>
                  {w.days.some((x) => x.rain) && <span className="h-[18px] opacity-80">{d.rain ? `${d.rain} %` : ""}</span>}
                </li>
              );
            })}
          </ol>
        </div>
      )}
      {w.source && (
        <p className={cn("relative px-4 pb-2 pt-1 text-[11px]", n > 1 && (ink ? "bg-white/20" : "bg-black/15"))}>
          <span className="opacity-75">{t.dataFrom.replace("{name}", w.source)}</span>
        </p>
      )}
    </div>
  );
});
