import { useEffect, useLayoutEffect, useRef } from "react";
import { useVoiceCall, type CallState } from "@/lib/claudeVoice/call";
import { useTranslations } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** Above this level the user counts as talking: the orb darkens and its line waves. */
const TALKING_LEVEL = 0.06;
const W = 124;
const H = 80;
const CX = W / 2;
const CY = H / 2;
const R = 31;
/** The line sticks out of the circle on both sides, flat there. */
const LINE_FROM = 8;
const LINE_TO = W - 8;
/** At most this many of the latest words: far more than fit, so the ones dropped are long gone
 *  out of the box on the left (a reply's caption starts over with the next one). */
const CAPTION_WORDS = 200;

type Look = "connecting" | "quiet" | "talking" | "working" | "speaking";

function lookOf(call: CallState): Look {
  if (call.phase === "connecting") return "connecting";
  if (call.phase === "speaking") return "speaking";
  if (call.phase === "thinking") return "working";
  if (!call.muted && call.level > TALKING_LEVEL) return "talking";
  return call.working ? "working" : "quiet";
}

/** How much of the accent the orb takes in each look. */
const FILL: Record<Look, number> = { connecting: 14, quiet: 22, talking: 45, working: 60, speaking: 100 };

/** How high the line waves for a look and a level (0 to 1): speech nearly fills the circle. */
function amplitudeOf(look: Look, level: number): number {
  if (look === "speaking" || look === "talking") return Math.min(R - 5, 7 + Math.min(1, level * 1.8) * 20);
  if (look === "working") return 2.5;
  return 0.8;
}

/** The line across the orb: flat where it leaves the circle, a dense wave in the middle made of
 *  three waves moving at their own pace, so it never repeats. */
function linePath(amp: number, t: number): string {
  let d = "";
  const span = LINE_TO - LINE_FROM;
  for (let x = LINE_FROM; x <= LINE_TO; x += 1.5) {
    const k = (x - CX) / (span / 2);
    const env = Math.exp(-(k * k) / 0.18);
    const wave = Math.sin(x * 0.44 - t * 9) * 0.6 + Math.sin(x * 0.63 + t * 6.5) * 0.25 + Math.sin(x * 0.27 - t * 3.7) * 0.15;
    const y = CY + amp * env * wave;
    d += `${x === LINE_FROM ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)} `;
  }
  return d;
}

/** What is being said, on one line: each word comes in on the right, and the older ones slide
 *  left under the orb, blurring and fading out at the edge. */
function Caption({ text }: { text: string }) {
  // Every word of what is being said: dropping the oldest would shift the line back to the
  // right. They leave the box on the left, under its fade.
  const all = text.split(/\s+/).filter(Boolean);
  const words = all.slice(-CAPTION_WORDS);
  /** Each word's place in all that was said: its key, so a word keeps its node as more come. */
  const first = all.length - words.length;
  const boxRef = useRef<HTMLDivElement>(null);
  const lineRef = useRef<HTMLDivElement>(null);
  // The line's place comes from its transform alone (it is positioned, not centred by the box's
  // layout, which would move it at once while the transform glides). Short, it is centred; past
  // half the box its end stays at 3/4 of it, the same place where the two meet, so the newest
  // word comes in there and the line flows left under the orb without ever going back.
  useLayoutEffect(() => {
    const box = boxRef.current;
    const line = lineRef.current;
    if (!box || !line) return;
    const room = box.clientWidth;
    const width = line.scrollWidth;
    const flowing = width > room * 0.5;
    line.style.transform = `translateX(${flowing ? room * 0.75 - width : (room - width) / 2}px)`;
    box.style.maskImage = flowing ? "linear-gradient(to right, transparent 0, #000 30%)" : "";
  }, [text]);
  return (
    <div ref={boxRef} className="relative mt-1 h-[22px] w-full max-w-[26rem] overflow-hidden">
      <div ref={lineRef} className="absolute left-0 top-0 flex items-center gap-[0.3em] whitespace-nowrap text-[14px] leading-[22px] text-text-100 transition-transform duration-[400ms] ease-linear">
        {words.map((w, i) => {
          const age = words.length - 1 - i;
          return (
            <span
              // By place: a word already shown keeps its node, and only a new one comes in.
              key={first + i}
              className={cn(
                "voice-caption-word transition-[filter,opacity] duration-500",
                age >= 7 ? "opacity-30 blur-[2px]" : age >= 4 ? "opacity-60 blur-[1px]" : "",
              )}
            >
              {w}
            </span>
          );
        })}
      </div>
    </div>
  );
}

/** In the caption's place while nobody talks and the call waits for Claude or Claude Code. It comes
 *  in after a moment (index.css), so a quick answer doesn't flash it. */
function WorkingNote() {
  const t = useTranslations().chatInput;
  return (
    <div role="status" className="voice-working-note mt-1 h-[22px] text-[14px] leading-[22px] text-text-400">
      {t.voiceWorking}
    </div>
  );
}

/** A voice call's orb over the composer: a circle in the accent with a line that waves with
 *  whoever is talking, and under it what is being said. Shown only while this chat's call runs. */
export function VoiceOrb({ chatId }: { chatId: string }) {
  const call = useVoiceCall();
  const on = call.chatId === chatId && call.phase !== "idle" && call.phase !== "error";
  const look = lookOf(call);
  // Not tied to the look: a noise in the room darkens the orb, but only words replace the note.
  const working = !call.caption && (call.phase === "thinking" || (call.phase === "listening" && call.working));
  const lineRef = useRef<SVGPathElement>(null);
  const target = useRef(0);
  const wanted = on ? amplitudeOf(look, call.level) : 0;
  useEffect(() => {
    target.current = wanted;
  }, [wanted]);

  useEffect(() => {
    if (!on) return;
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    let amp = 0;
    let frame = 0;
    const draw = (now: number) => {
      // Up fast, down slowly, so the line follows speech without flickering.
      amp += (target.current - amp) * (target.current > amp ? 0.3 : 0.1);
      lineRef.current?.setAttribute("d", linePath(amp, still ? 0 : now / 1000));
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [on]);

  if (!on) return null;
  return (
    <div className="flex flex-col items-center pb-2 select-none" data-voice-orb={look}>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden className={cn("overflow-visible", look === "connecting" && "animate-pulse")}>
        <circle
          cx={CX}
          cy={CY}
          r={R}
          style={{ fill: `color-mix(in srgb, var(--accent) ${FILL[look]}%, transparent)`, transition: "fill 300ms var(--ease-silk)" }}
        />
        <path ref={lineRef} d={linePath(0, 0)} fill="none" stroke="var(--text-100)" strokeWidth={3.6} strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {working ? <WorkingNote /> : <Caption text={call.caption} />}
    </div>
  );
}
