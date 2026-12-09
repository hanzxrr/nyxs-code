// Renders the installer artwork into src-tauri/installer/: the NSIS welcome/finish sidebar
// (164x314) and page header (150x57) as 24-bit BMP, which is what NSIS loads, and the DMG
// window background (660x400 PNG). The style is the one of Nyxs' posts on X (the night drawn in
// dots, the monospace kicker pill, the lavender gradient) and the logo is the app icon itself
// (src-tauri/icons/icon.png), never a redrawing. Needs network for the fonts.
// Run: node scripts/installer-art.mjs
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "src-tauri", "installer");
const icon = `data:image/png;base64,${readFileSync(join(root, "src-tauri", "icons", "icon.png")).toString("base64")}`;

// Opaque area of icon.png (512x512): the logo is cropped to it so sizes refer to the mark itself.
const MARK = { x: 127, y: 39, w: 257, h: 434 };

/** The logo at `height` px tall, cropped to its visible pixels. */
function logo(height, style = "") {
  const s = height / MARK.h;
  return `<div style="position:absolute;width:${MARK.w * s}px;height:${height}px;overflow:hidden;${style}">
    <img src="${icon}" style="display:block;width:${512 * s}px;height:${512 * s}px;margin:${-MARK.y * s}px 0 0 ${-MARK.x * s}px"></div>`;
}

const head = `<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@fontsource/inter@5/latin-700.css">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@fontsource/jetbrains-mono@5/latin-500.css">
<style>
*{margin:0;box-sizing:border-box}
#frame{position:relative;overflow:hidden;font-family:Inter,sans-serif}
canvas{position:absolute;inset:0}
.kick{font-family:"JetBrains Mono",monospace;font-weight:500;letter-spacing:.08em;color:#cfc2f7;background:rgba(106,79,207,.22);border:1px solid rgba(143,117,227,.45);border-radius:999px}
.grad{background:linear-gradient(90deg,#cfc2f7,#8f75e3 55%,#6a4fcf);-webkit-background-clip:text;background-clip:text;color:transparent}
</style>`;

// The night in dots of the X posts (deterministic, so a re-render looks the same), scaled by `k`
// to each artwork's size.
function night(c, o) {
  const g = c.getContext("2d"), W = c.width, H = c.height, k = o.k;
  let s = o.seed;
  const rnd = () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  g.fillStyle = "#08080b"; g.fillRect(0, 0, W, H);
  const gl = g.createRadialGradient(o.glow[0], o.glow[1], 40 * k, o.glow[0], o.glow[1], o.glow[2]);
  gl.addColorStop(0, "rgba(106,79,207,.34)"); gl.addColorStop(.5, "rgba(106,79,207,.12)"); gl.addColorStop(1, "rgba(106,79,207,0)");
  g.fillStyle = gl; g.fillRect(0, 0, W, H);
  for (let i = 0; i < o.stars; i++) {
    const x = rnd() * W, y = rnd() * H * .7, r = rnd() < .9 ? .8 : 1.4;
    g.fillStyle = `rgba(220,214,245,${.15 + rnd() * .5})`; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  }
  if (o.moon) {
    const [mx, my, mr, st] = o.moon;
    for (let y = -mr; y <= mr; y += st) for (let x = -mr; x <= mr; x += st) {
      const d = Math.hypot(x, y); if (d > mr) continue;
      const sh = Math.hypot(x + mr * .47, y - mr * .26) < mr * .9 ? .18 : .7;
      g.fillStyle = `rgba(230,224,250,${sh * (1 - d / mr * .35)})`; g.beginPath(); g.arc(mx + x, my + y, Math.max(.9, 1.96 * k), 0, 7); g.fill();
    }
  }
  for (const [base, amp, sd, a, st] of o.ridges || []) {
    for (let x = 0; x <= W; x += st) {
      const top = base - amp * (.5 + .5 * Math.sin(x / (160 * k) + sd) * Math.cos(x / (97 * k) + sd * 2)) - 18 * k * Math.sin(x / (41 * k) + sd);
      for (let y = top; y < H; y += st) {
        g.fillStyle = `rgba(143,117,227,${a * (1 - (y - top) / (H - top + 1) * .6)})`; g.beginPath(); g.arc(x, y, 1, 0, 7); g.fill();
      }
    }
  }
  const im = g.getImageData(0, 0, W, H), p = im.data;
  for (let i = 0; i < p.length; i += 4) { const n = (rnd() - .5) * 10; p[i] += n; p[i + 1] += n; p[i + 2] += n; }
  g.putImageData(im, 0, 0);
}

const page = (w, h, cfg, body) => `${head}
<div id="frame" style="width:${w}px;height:${h}px"><canvas width="${w}" height="${h}"></canvas>${body}</div>
<script>(${night})(document.querySelector("canvas"), ${JSON.stringify(cfg)});</script>`;

const sidebar = page(164, 314,
  { seed: 164314, k: .5, stars: 34, glow: [82, 96, 170], moon: [136, 28, 13, 3.4], ridges: [[278, 40, 1.3, .18, 5], [298, 26, 4.1, .28, 4.5]] },
  `${logo(92, "left:55px;top:50px")}
  <div style="position:absolute;top:158px;width:100%;text-align:center;color:#fff;font-weight:700;font-size:27px;letter-spacing:-.01em">Nyxs</div>
  <div style="position:absolute;top:198px;width:100%;display:flex;justify-content:center"><span class="kick" style="font-size:9.5px;padding:3px 8px">NYXS.DEV</span></div>`);

// The header sits on the white band of NSIS' inner pages: it fades to white on its right edge.
const header = page(150, 57,
  { seed: 15057, k: .3, stars: 10, glow: [30, 28, 90] },
  `<div style="position:absolute;inset:0;background:linear-gradient(90deg,rgba(255,255,255,0) 68%,#fff 100%)"></div>
  ${logo(37, "left:16px;top:10px")}
  <div style="position:absolute;left:46px;top:15px;color:#fff;font-weight:700;font-size:19px">Nyxs</div>`);

// Finder centres each icon on bundle.macOS.dmg.appPosition / applicationFolderPosition (194,214
// and 466,214) and writes its name under it, black in light mode and white in dark mode: the plate
// under each name is a mid tone (#7f6abd, ~4.5:1 against both) so the name reads in either.
const plate = (cx) =>
  `<div style="position:absolute;left:${cx - 60}px;top:284px;width:120px;height:26px;border-radius:6px;background:#7f6abd"></div>`;
const dmg = page(660, 400,
  { seed: 660400, k: .75, stars: 90, glow: [194, 214, 360], moon: [600, 58, 26, 4], ridges: [[352, 62, 1.3, .16, 6], [384, 40, 4.1, .26, 5]] },
  `<div style="position:absolute;top:30px;width:100%;display:flex;justify-content:center"><span class="kick" style="font-size:12px;padding:5px 11px">NYXS FOR MAC</span></div>
  <div style="position:absolute;top:66px;width:100%;text-align:center;font-weight:700;font-size:32px;line-height:1.15;letter-spacing:-.02em;color:#fff">Drag Nyxs <span class="grad">to Applications</span></div>
  <svg width="120" height="40" viewBox="0 0 120 40" style="position:absolute;left:270px;top:194px">
    <path d="M6 20 H104" stroke="#cfc2f7" stroke-width="3" stroke-dasharray="2 9" stroke-linecap="round"/>
    <path d="M98 9 L112 20 L98 31" fill="none" stroke="#cfc2f7" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>
  ${plate(194)}${plate(466)}`);

/** 24-bit bottom-up BMP from RGBA pixels (alpha dropped: every artwork here is opaque). */
function bmp(width, height, rgba) {
  const row = Math.ceil((width * 3) / 4) * 4;
  const buf = Buffer.alloc(54 + row * height);
  buf.write("BM", 0);
  buf.writeUInt32LE(buf.length, 2);
  buf.writeUInt32LE(54, 10);
  buf.writeUInt32LE(40, 14);
  buf.writeInt32LE(width, 18);
  buf.writeInt32LE(height, 22);
  buf.writeUInt16LE(1, 26);
  buf.writeUInt16LE(24, 28);
  buf.writeUInt32LE(row * height, 34);
  buf.writeInt32LE(2835, 38);
  buf.writeInt32LE(2835, 42);
  for (let y = 0; y < height; y++) {
    const dst = 54 + (height - 1 - y) * row;
    for (let x = 0; x < width; x++) {
      const s = (y * width + x) * 4;
      buf[dst + x * 3] = rgba[s + 2];
      buf[dst + x * 3 + 1] = rgba[s + 1];
      buf[dst + x * 3 + 2] = rgba[s];
    }
  }
  return buf;
}

const browser = await chromium.launch();
const tab = await browser.newPage({ deviceScaleFactor: 1 });
mkdirSync(out, { recursive: true });

async function render(html, width, height) {
  await tab.setViewportSize({ width, height });
  await tab.setContent(html, { waitUntil: "networkidle" });
  await tab.evaluate(async () => {
    // A face only loads once something uses it: ask for both so a missing font fails loudly
    // instead of falling back silently.
    const faces = await Promise.all([document.fonts.load("700 12px Inter"), document.fonts.load('500 12px "JetBrains Mono"')]);
    if (faces.some((f) => !f.length)) throw new Error("fonts did not load");
    await document.fonts.ready;
    await Promise.all([...document.images].map((i) => i.decode()));
  });
  return tab.screenshot({ clip: { x: 0, y: 0, width, height } });
}

async function pixels(png, width, height) {
  const data = await tab.evaluate(
    async ({ src, width, height }) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = width;
      c.height = height;
      const ctx = c.getContext("2d");
      ctx.drawImage(img, 0, 0);
      return Array.from(ctx.getImageData(0, 0, width, height).data);
    },
    { src: `data:image/png;base64,${png.toString("base64")}`, width, height },
  );
  return Uint8Array.from(data);
}

for (const [name, html, w, h] of [
  ["sidebar.bmp", sidebar, 164, 314],
  ["header.bmp", header, 150, 57],
]) {
  const png = await render(html, w, h);
  writeFileSync(join(out, name), bmp(w, h, await pixels(png, w, h)));
}
writeFileSync(join(out, "dmg-background.png"), await render(dmg, 660, 400));
await browser.close();
console.log(`Wrote ${out}`);
