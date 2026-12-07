#!/usr/bin/env node
// Writes the README's badges as SVG files in docs/assets/readme/badges/, so the README doesn't
// ask shields.io for them each time someone opens it. GitHub shows README images through its
// camo proxy, which gives up after a few seconds, and shields can take 30 s or answer 520 for a
// badge that reads GitHub's API (release, downloads): those showed up as broken images.
//
// Run it at each release, after scripts/set-version.mjs (the release badge is package.json's
// version and the downloads count is read now):
//   node scripts/readme-badges.mjs
// A badge that can't be fetched keeps its previous file, with a warning.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "docs/assets/readme/badges");
const REPO = "nyxs-code/nyxs-code";
const PURPLE = "6a4fcf";
const WINDOWS_LOGO =
  "data:image/svg%2bxml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCIgZmlsbD0id2hpdGUiPjxwYXRoIGQ9Ik0wIDBoMTEuMzc3djExLjM3Mkgwem0xMi42MjMgMEgyNHYxMS4zNzJIMTIuNjIzek0wIDEyLjYyM2gxMS4zNzdWMjRIMHptMTIuNjIzIDBIMjRWMjRIMTIuNjIzeiIvPjwvc3ZnPg==";

/** Escapes a text for a shields static badge path (`-` and `_` have meanings there). */
const part = (s) => encodeURIComponent(s.replace(/-/g, "--").replace(/_/g, "__"));
const badge = (label, message, color, extra = "") =>
  `https://img.shields.io/badge/${part(label)}-${part(message)}-${color}${extra}`;
const big = (text, color, extra) => `https://img.shields.io/badge/${part(text)}-${color}?style=for-the-badge${extra}`;

/** The downloads of every release, like shields writes them (1.2k, 34k). */
async function downloads() {
  const headers = { Accept: "application/vnd.github+json", "User-Agent": "nyxs-readme-badges" };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  let total = 0;
  for (let page = 1; ; page++) {
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=100&page=${page}`, { headers });
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
    const list = await res.json();
    for (const r of list) for (const a of r.assets ?? []) total += a.download_count ?? 0;
    if (list.length < 100) break;
  }
  if (total < 1000) return String(total);
  const k = total / 1000;
  return k < 10 ? `${k.toFixed(1).replace(/\.0$/, "")}k` : `${Math.round(k)}k`;
}

async function fetchSvg(url) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
      const text = await res.text();
      if (res.ok && text.trimStart().startsWith("<svg")) return text;
      console.warn(`  ${res.status} for ${url} (attempt ${attempt})`);
    } catch (e) {
      console.warn(`  ${e.message} for ${url} (attempt ${attempt})`);
    }
  }
  return null;
}

const version = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;
let count = null;
try {
  count = await downloads();
} catch (e) {
  console.warn(`downloads: ${e.message}; keeping the old badge`);
}

const BADGES = [
  ["release.svg", badge("release", `v${version}`, PURPLE)],
  ["downloads.svg", count && badge("downloads", count, PURPLE)],
  ["license.svg", badge("license", "MIT", "blue")],
  ["platforms.svg", badge("platforms", "Windows | macOS", "lightgrey")],
  ["download-windows.svg", big("Download for Windows", PURPLE, `&logo=${WINDOWS_LOGO}`)],
  ["download-macos.svg", big("Download for macOS", PURPLE, "&logo=apple&logoColor=white")],
  ["website.svg", big("Website", "1f1e1d", "&logo=googlechrome&logoColor=white")],
  ["docs.svg", big("Docs", "1f1e1d", "&logo=readthedocs&logoColor=white")],
];

mkdirSync(out, { recursive: true });
let failed = 0;
await Promise.all(
  BADGES.map(async ([file, url]) => {
    if (!url) return;
    const svg = await fetchSvg(url);
    if (!svg) {
      failed++;
      console.warn(`${file}: not fetched; ${existsSync(join(out, file)) ? "keeping the old one" : "missing"}`);
      return;
    }
    writeFileSync(join(out, file), svg);
    console.log(`${file}: written`);
  }),
);
if (failed) process.exitCode = 1;
