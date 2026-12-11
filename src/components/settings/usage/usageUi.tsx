import { useEffect, useRef, useState } from "react";
import { History, Server } from "lucide-react";
import { PROVIDERS, type ProviderId } from "@/lib/models";
import { ModelLogo } from "@/components/ui/chat-input/ModelLogo";
import { reducedMotion } from "@/lib/appearance";

export function ProviderLogo({ provider, className = "w-4 h-4" }: { provider: string; className?: string }) {
  const p = PROVIDERS[provider as ProviderId];
  // The custom endpoint has no logo: the server mark Providers gives it.
  if (provider === "custom") return <Server className={`${className} shrink-0 text-text-300`} strokeWidth={1.8} aria-hidden />;
  if (!p?.logo) return <History className={`${className} shrink-0 text-text-400`} strokeWidth={1.75} aria-hidden />;
  // Single-colour logos are a masked <span>: inline-block gives it its size.
  return <ModelLogo model={{ logo: p.logo, logoMono: p.logoMono }} className={`${className} inline-block`} />;
}

/** A figure that counts from what it showed to its new value. */
export function CountUp({ value, format, ms = 700 }: { value: number; format: (n: number) => string; ms?: number }) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  const first = useRef(true);
  useEffect(() => {
    const start = first.current ? 0 : from.current;
    first.current = false;
    if (reducedMotion() || start === value) {
      from.current = value;
      setShown(value);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / ms);
      const v = start + (value - start) * (1 - Math.pow(1 - k, 3));
      from.current = v;
      setShown(v);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return <>{format(shown)}</>;
}
