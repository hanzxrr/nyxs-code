#!/usr/bin/env node
// Adds (or, with --replace, changes) keys of one namespace in src/locales/types.ts and the ten
// locale files, from a JSON file { "key": { "en-US": "…", "es-ES": "…", … }, … }.
//
//   node scripts/add-locale-keys.mjs <namespace> <keys.json> [--replace]
//
// A key goes at the end of the namespace's block (`  <namespace>: {` … `  },`, two-space
// indent at the top level). Every key needs all ten languages, or nothing is written. Without
// --replace a key that already exists is left alone and reported; with it, its text changes in
// every language. Values are written with JSON.stringify, so quotes and line breaks stay escaped.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const LOCALES = ["en-US", "es-ES", "fr-FR", "de-DE", "it-IT", "pt-BR", "id-ID", "ja-JP", "ko-KR", "hi-IN"];
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [ns, file, ...flags] = process.argv.slice(2);
if (!ns || !file) {
  console.error("usage: node scripts/add-locale-keys.mjs <namespace> <keys.json> [--replace]");
  process.exit(2);
}
const replace = flags.includes("--replace");
const keys = JSON.parse(fs.readFileSync(file, "utf8"));

const missing = Object.entries(keys).flatMap(([k, v]) => LOCALES.filter((l) => typeof v?.[l] !== "string" || !v[l].trim()).map((l) => `${k}: ${l}`));
if (missing.length) {
  console.error(`missing translations, nothing written:\n  ${missing.join("\n  ")}`);
  process.exit(1);
}

/** The namespace's block in a file: where its body starts, where its closing `  }` is, and the
 *  block's line ending (the locale files mix CRLF and LF; a new line takes its block's). */
function block(s, where) {
  const head = s.match(new RegExp(`\\r?\\n  ${ns}: \\{(\\r?\\n)`));
  if (!head) throw new Error(`${where}: no "${ns}" block`);
  const eol = head[1];
  const start = head.index + head[0].length - eol.length;
  const end = s.indexOf(`${eol}  }`, start);
  return { start, end, eol };
}

const keyLine = (k) => new RegExp(`\\r?\\n    ${k}\\??: `);
const report = { added: [], kept: [], replaced: [] };

const typesPath = path.join(root, "src/locales/types.ts");
let types = fs.readFileSync(typesPath, "utf8");
{
  const { start, end, eol } = block(types, "types.ts");
  const body = types.slice(start, end);
  const add = Object.keys(keys).filter((k) => !keyLine(k).test(body)).map((k) => `${eol}    ${k}: string;`).join("");
  types = types.slice(0, end) + add + types.slice(end);
}

const out = { [typesPath]: types };
for (const loc of LOCALES) {
  const p = path.join(root, `src/locales/${loc}.ts`);
  let s = fs.readFileSync(p, "utf8");
  const { start, end, eol } = block(s, `${loc}.ts`);
  let body = s.slice(start, end);
  let add = "";
  for (const [k, v] of Object.entries(keys)) {
    const line = `${eol}    ${k}: ${JSON.stringify(v[loc])},`;
    if (!keyLine(k).test(body)) {
      add += line;
      if (loc === "en-US") report.added.push(k);
      continue;
    }
    if (!replace) {
      if (loc === "en-US") report.kept.push(k);
      continue;
    }
    // Only a one-line string literal is replaced; a function or a multi-line value is left to the editor.
    const existing = body.match(new RegExp(`\\r?\\n    ${k}: ?(?:"(?:[^"\\\\\\n]|\\\\.)*"|'(?:[^'\\\\\\n]|\\\\.)*'|\`(?:[^\`\\\\\\n]|\\\\.)*\`),`));
    if (!existing) throw new Error(`${loc}.ts: "${ns}.${k}" isn't a one-line string; change it by hand`);
    body = body.replace(existing[0], () => line);
    if (loc === "en-US") report.replaced.push(k);
  }
  out[p] = s.slice(0, start) + body + add + s.slice(end);
}

for (const [p, s] of Object.entries(out)) fs.writeFileSync(p, s);
console.log(`${ns}: ${report.added.length} added${report.replaced.length ? `, ${report.replaced.length} replaced` : ""}${report.kept.length ? `, already there (use --replace to change): ${report.kept.join(", ")}` : ""}`);
