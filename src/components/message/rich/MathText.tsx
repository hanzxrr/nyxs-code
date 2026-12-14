import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import type katexModule from "katex";
import { useTranslations } from "@/lib/i18n";
import { copyText } from "@/lib/rich/copyText";
import { CopyAction } from "./CardAction";

type Katex = typeof katexModule;

// Loaded with the first formula, and kept: the ones after it draw at once.
let katex: Katex | null = null;
let loading: Promise<Katex> | null = null;

function loadKatex(): Promise<Katex> {
  loading ??= Promise.all([import("katex"), import("katex/dist/katex.min.css")]).then(
    ([m]) => (katex = m.default),
    (e: unknown) => {
      loading = null;
      throw e;
    },
  );
  return loading;
}

/** A formula of a message. Until KaTeX has loaded, or when it can't read the LaTeX (half of it
 *  still being written, a command it doesn't know), the source shows as text. */
export const MathText = memo(function MathText({ tex, display = false }: { tex: string; display?: boolean }) {
  const [lib, setLib] = useState<Katex | null>(katex);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (lib) return;
    let alive = true;
    loadKatex().then((k) => alive && setLib(() => k), () => undefined);
    return () => {
      alive = false;
    };
  }, [lib]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    try {
      if (!lib) throw new Error("not loaded");
      // `trust` stays off: no links, images or HTML from a formula. KaTeX builds the nodes itself.
      lib.render(tex, el, { displayMode: display, throwOnError: true, strict: false, trust: false, maxSize: 40, maxExpand: 500 });
    } catch {
      el.textContent = tex;
    }
  }, [lib, tex, display]);
  return <span ref={ref} className={display ? "block" : undefined} />;
});

/** A formula on lines of its own, centred; a wide one scrolls. */
export const MathBlock = memo(function MathBlock({ tex }: { tex: string }) {
  const t = useTranslations().richBlocks;
  return (
    <div className="group/math relative my-3">
      <div className="overflow-x-auto overflow-y-hidden custom-scrollbar px-8 py-1 text-[16px] text-text-100 [&_.katex-display]:my-1">
        <MathText tex={tex} display />
      </div>
      <div className="absolute right-0 top-0 opacity-0 transition-opacity focus-within:opacity-100 group-hover/math:opacity-100">
        <CopyAction label={t.copyFormula} copy={() => copyText(tex)} />
      </div>
    </div>
  );
});
