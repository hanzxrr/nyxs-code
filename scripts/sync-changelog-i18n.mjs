#!/usr/bin/env node
// Copies the changelog's translations from the website repo into the app, so What's new shows
// each version in the user's language. The website keeps them (translated at each release with
// its scripts/changelog/i18n-tool.mjs); the app keeps a slim copy: each version's added /
// improved / fixed lists, one file per language, loaded only when What's new opens.
//
// Usage: node scripts/sync-changelog-i18n.mjs [<site landing dir>]
// The dir defaults to $NYXS_SITE_DIR, then ../nyxsdev/landing, then ../nyxs-backend/landing.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const candidates = [process.argv[2], process.env.NYXS_SITE_DIR, join(root, "../nyxsdev/landing"), join(root, "../nyxs-backend/landing")];
const site = candidates.find((d) => d && existsSync(join(d, "scripts/changelog/i18n")));
if (!site) {
  console.error("sync-changelog-i18n: no website checkout found; pass its landing dir.");
  process.exit(1);
}

// The website's language codes, and the app's.
const LANGS = { es: "es-ES", fr: "fr-FR", de: "de-DE", it: "it-IT", pt: "pt-BR", id: "id-ID", ja: "ja-JP", ko: "ko-KR", hi: "hi-IN" };
const out = join(root, "src/lib/changelogI18n");
mkdirSync(out, { recursive: true });

for (const [code, lang] of Object.entries(LANGS)) {
  const file = join(site, "scripts/changelog/i18n", `${code}.json`);
  const data = JSON.parse(readFileSync(file, "utf8"));
  const versions = {};
  for (const [version, t] of Object.entries(data.versions ?? {})) {
    const lists = {};
    for (const k of ["added", "improved", "fixed"]) if (Array.isArray(t[k]) && t[k].length) lists[k] = t[k];
    if (Object.keys(lists).length) versions[version] = lists;
  }
  writeFileSync(join(out, `${lang}.json`), `${JSON.stringify(versions, null, 1)}\n`);
  console.log(`${lang}: ${Object.keys(versions).length} versions`);
}
