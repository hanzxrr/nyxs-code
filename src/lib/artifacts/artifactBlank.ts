import type { ArtifactKind } from "./types";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * The page of an artifact made from a "Make something new" tile, before anything is in it, as
 * Claude's empty canvas: a grey board, one line saying it's empty, and a button that asks Nyxs
 * for the first piece in the chat (`sendPrompt`, given to the page by the preview bridge).
 */
export function blankArtifactPage(kind: ArtifactKind, text: string, action: string, lang: string): string {
  // The button's prompt goes into the page as JavaScript: quoted as JSON, then kept out of the
  // closing script tag. The content is fixed in the middle: the canvas adds its own layers to the
  // body after it.
  const prompt = JSON.stringify(action).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="${esc(lang)}" data-nyxs-blank="${kind}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(action)}</title>
<style>
  html,body{height:100%;margin:0}
  body{background:#ebebea;color:#5f5e5a;font:13px/1.5 Inter,"Segoe UI",system-ui,sans-serif}
  main{position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;text-align:center;padding:24px;box-sizing:border-box}
  p{margin:0;max-width:520px}
  button{font:inherit;color:#1f1e1d;background:#dcdbd7;border:0;border-radius:6px;padding:5px 10px;cursor:pointer}
  button:hover{background:#d2d1cc}
  @media (prefers-color-scheme:dark){body{background:#262624;color:#a3a29c}button{color:#ececec;background:#3a3a37}button:hover{background:#454540}}
</style>
</head>
<body>
<main>
<p>${esc(text)}</p>
<button type="button" onclick="window.sendPrompt && window.sendPrompt(${esc(prompt)})">${esc(action)}</button>
</main>
</body>
</html>
`;
}
