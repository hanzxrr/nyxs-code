import type mermaidModule from "mermaid";
import { interDataUrl } from "@/lib/visualTheme";

/** A diagram as a picture. It is shown in an `<img>`, where an SVG can neither run scripts nor
 *  load anything: the code comes from a model and the app's page can reach the disk. */
export interface DiagramPicture {
  src: string;
  width: number;
  height: number;
}

let loading: Promise<typeof mermaidModule> | null = null;

function load(): Promise<typeof mermaidModule> {
  loading ??= import("mermaid").then(
    (m) => m.default,
    (e: unknown) => {
      loading = null;
      throw e;
    },
  );
  return loading;
}

function themeVariables(): Record<string, string | boolean> {
  const root = document.documentElement;
  const css = getComputedStyle(root);
  const v = (name: string) => css.getPropertyValue(name).trim();
  const dark = root.classList.contains("dark");
  const series = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`pie${i + 1}`, v(`--chart-${i + 1}`)]));
  return {
    darkMode: dark,
    fontFamily: css.fontFamily || v("--font-sans"),
    fontSize: "14px",
    background: v("--bg-100"),
    primaryColor: v("--bg-200"),
    primaryTextColor: v("--text-100"),
    primaryBorderColor: v("--text-500"),
    secondaryColor: v("--bg-300"),
    secondaryTextColor: v("--text-100"),
    tertiaryColor: v("--bg-0"),
    tertiaryTextColor: v("--text-200"),
    tertiaryBorderColor: v("--bg-300"),
    lineColor: v("--text-400"),
    textColor: v("--text-200"),
    edgeLabelBackground: v("--bg-100"),
    clusterBkg: v("--bg-0"),
    clusterBorder: v("--bg-300"),
    actorLineColor: v("--bg-300"),
    signalColor: v("--text-400"),
    signalTextColor: v("--text-200"),
    sequenceNumberColor: v("--bg-0"),
    noteBkgColor: v("--bg-300"),
    noteTextColor: v("--text-100"),
    noteBorderColor: v("--text-500"),
    gridColor: v("--bg-300"),
    todayLineColor: v("--danger"),
    sectionBkgColor: v("--bg-200"),
    sectionBkgColor2: v("--bg-200"),
    altSectionBkgColor: v("--bg-100"),
    taskBkgColor: v("--bg-300"),
    taskBorderColor: v("--text-500"),
    taskTextColor: v("--text-100"),
    taskTextLightColor: v("--text-100"),
    taskTextOutsideColor: v("--text-200"),
    pieTitleTextColor: v("--text-100"),
    pieLegendTextColor: v("--text-200"),
    pieStrokeColor: v("--bg-100"),
    pieOuterStrokeColor: v("--bg-100"),
    pieOpacity: "1",
    ...series,
  };
}

let count = 0;

/** Draws a diagram with the app's colours, or throws when its code has an error. */
export async function drawMermaid(code: string): Promise<DiagramPicture> {
  const [mermaid, font] = await Promise.all([load(), interDataUrl()]);
  mermaid.initialize({
    startOnLoad: false,
    // Labels are text, never HTML, and links and click handlers are dropped.
    securityLevel: "strict",
    htmlLabels: false,
    theme: "base",
    look: "classic",
    themeVariables: themeVariables(),
    // Tighter than Mermaid's own, so a diagram fits the chat's column with its text still readable.
    flowchart: { nodeSpacing: 32, rankSpacing: 36, padding: 10 },
    sequence: { mirrorActors: false, width: 120, height: 40, actorMargin: 48, messageMargin: 30, boxMargin: 8, actorFontSize: 14, messageFontSize: 13, noteFontSize: 13 },
    gantt: { useWidth: 700, barHeight: 22, barGap: 6, topPadding: 44, leftPadding: 70, fontSize: 12, sectionFontSize: 12, axisFormat: "%m-%d" },
    suppressErrorRendering: true,
  });
  const { svg } = await mermaid.render(`nyxs-diagram-${++count}`, code);
  const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
  const root = doc.documentElement;
  const box = root.getAttribute("viewBox")?.split(/[\s,]+/).map(Number);
  if (root.nodeName !== "svg" || !box || box.length !== 4 || !box.every(Number.isFinite)) throw new Error("no drawing");
  const [width, height] = [Math.max(1, Math.ceil(box[2])), Math.max(1, Math.ceil(box[3]))];
  // Without HTML labels Mermaid starts a state's name at the left of its box.
  for (const label of root.querySelectorAll(".statediagram-state > rect.label-container + .label")) {
    label.setAttribute("transform", (label.getAttribute("transform") ?? "").replace(/translate\([^,]+,/, "translate(0,"));
    label.setAttribute("text-anchor", "middle");
  }
  // A picture of its own: its size, its font and the colour behind it travel inside.
  root.setAttribute("width", String(width));
  root.setAttribute("height", String(height));
  root.setAttribute("style", `background:${getComputedStyle(document.documentElement).getPropertyValue("--bg-100").trim()}`);
  if (font) {
    const style = doc.createElementNS("http://www.w3.org/2000/svg", "style");
    style.textContent = `@font-face{font-family:"Inter Variable";font-weight:100 900;src:url(${font}) format("woff2")}`;
    root.prepend(style);
  }
  return { src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(root))}`, width, height };
}
