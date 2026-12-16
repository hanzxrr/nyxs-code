import { save as saveDialog } from "@tauri-apps/plugin-dialog";
import { invoke } from "@/lib/ipc";
import { saveFileBytes } from "@/lib/saveImage";

function fileNameOf(title: string, extension: string): string {
  const slug = title.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `${slug || "visual"}.${extension}`;
}

/** A picture of what `box` shows on screen, as base64. */
async function pictureOf(box: HTMLElement): Promise<string> {
  box.scrollIntoView({ block: "nearest" });
  // Let the menu close and the scroll settle: the picture is taken from the screen.
  await new Promise((r) => setTimeout(r, 180));
  const r = box.getBoundingClientRect();
  return invoke<string>("preview_capture_png", { x: r.left, y: r.top, width: r.width, height: r.height });
}

/** Copies what `box` shows to the clipboard as a picture; answers whether it worked. */
export async function copyVisualImage(box: HTMLElement): Promise<boolean> {
  try {
    const png = await pictureOf(box);
    const blob = await (await fetch(`data:image/png;base64,${png}`)).blob();
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    return true;
  } catch {
    return false;
  }
}

const askPath = (title: string, extension: string) =>
  saveDialog({ defaultPath: fileNameOf(title, extension), filters: [{ name: extension.toUpperCase(), extensions: [extension] }] }).catch(() => null);

/** The capture is base64 already: it goes as it came, not decoded here to be sent as bytes. */
const savePngBase64 = (path: string, data: string) => invoke("nyxs_artifact_save_bytes", { path, data }).then(() => true, () => false);

/** Saves what `box` shows as a picture where the user chooses; answers false only if it failed. */
export async function saveVisualImage(box: HTMLElement, title: string): Promise<boolean> {
  // Taken before asking: the save dialog could cover the visual.
  const png = await pictureOf(box).catch(() => null);
  if (!png) return false;
  const path = await askPath(title, "png");
  return path ? savePngBase64(path, png) : true;
}

/** A visual that is one SVG drawing, as a file of its own with the theme it was shown in; null for
 *  any other visual. */
export function svgFile(html: string, themeCss: string): string | null {
  if (!/<svg\b/i.test(html) || /<script\b/i.test(html)) return null;
  const { body } = new DOMParser().parseFromString(html, "text/html");
  const drawn = [...body.children].filter((el) => !el.matches(".sr-only, style, title"));
  if (drawn.length !== 1 || drawn[0].tagName.toLowerCase() !== "svg") return null;
  const svg = drawn[0] as SVGSVGElement;
  svg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  const style = svg.ownerDocument.createElementNS("http://www.w3.org/2000/svg", "style");
  const own = [...body.querySelectorAll(":scope > style")].map((s) => s.textContent).join("\n");
  // Without the fonts and the icons: they would weigh far more than the drawing.
  style.textContent = `${themeCss.replace(/@import[^;]*;|@font-face\{[^}]*\}/g, "")}\n${own}`;
  svg.prepend(style);
  return new XMLSerializer().serializeToString(svg);
}

/** Saves an SVG where the user chooses; answers false only if writing failed. */
export async function saveSvg(svg: string, title: string): Promise<boolean> {
  const path = await askPath(title, "svg");
  if (!path) return true;
  return saveFileBytes(path, new TextEncoder().encode(svg)).then(() => true, () => false);
}

/** Saves a visual as an HTML file where the user chooses; answers false only if writing failed. */
export async function saveVisualHtml(id: string, title: string): Promise<boolean> {
  const path = await askPath(title, "html");
  if (!path) return true;
  return invoke("preview_mockup_save", { id, path }).then(() => true, () => false);
}
