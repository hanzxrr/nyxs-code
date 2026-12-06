---
name: nyxs-webview-security
description: How Nyxs shows HTML, pictures and pages it didn't write (artifacts, artboards, previews, pasted or dropped content) without giving them the app's origin, and the rules its security tests enforce. Use whenever adding an iframe, a preview of markup, an image built from HTML, raw HTML in a component, a clipboard or drag-and-drop handler, a WebView2 permission, or a change to the CSP in src-tauri/tauri.conf.json; also when securityBoundary.test.ts or securityConfig.test.ts fails.
---

# Foreign content in the app's webview

The app's page has the Tauri IPC: anything that runs with its origin can call the backend
(files, shell, git). Every page, artifact or snippet Nyxs didn't write is shown so that it
can't.

## The rules the tests enforce

`src/lib/__tests__/securityBoundary.test.ts` and `securityConfig.test.ts` walk `src/` and fail on:

- **An iframe without `sandbox`**, or with `allow-same-origin` (only the files listed in
  `SAME_ORIGIN` may, one preview iframe each), or with `allow-top-navigation`.
- **Raw HTML written into the app's page**: `dangerouslySetInnerHTML`, `.innerHTML =`,
  `.outerHTML =`, `insertAdjacentHTML`, `document.write(`. Even "trusted" markup: an
  `<img onerror>` in it runs with the app's origin.
- **`srcDoc=` anywhere**, sandboxed or not: a srcdoc frame takes the app's origin and CSP.
- **`eval(` / `new Function(`** outside the page scripts that run in a webview's own page
  (`nyxs-page-scripts`).
- The CSP: a real one in production, the dev one only relaxing what Vite needs.

## What to do instead

- **A real page** (an artifact, an artboard, a preview): an iframe whose `src` is on its own
  origin (the preview protocol, e.g. `boardSrc(PREVIEW_ORIGIN, …)` in `ArtboardFrame.tsx`),
  `sandbox="allow-scripts allow-forms"` as needed, no `allow-same-origin`. Talk to it with
  `postMessage` and check the message's `source` (`boardBridge.ts`).
- **A still picture of some markup** (a drag preview, a thumbnail of an element): serialize it
  as XHTML with `new XMLSerializer().serializeToString(node)` (so `<br>` becomes `<br />`; plain
  `outerHTML` breaks the XML), wrap it and show it as an image:

  ```tsx
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject width="100%" height="100%">${xhtml}</foreignObject></svg>`;
  <img alt="" src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`} />
  ```
  An SVG used as an image runs no scripts and loads nothing from outside: inline the styles
  (computed styles on the clone) and, if pictures matter, their data. The CSP's `img-src`
  allows `data:` and `blob:`. The design editor's drag preview and its Copy as PNG work this way.
- **Rich text from an agent or a page**: render Markdown with the app's renderer, or strip to
  plain text; never inject its HTML.

## The CSP

`src-tauri/tauri.conf.json` has two policies (`csp` and `devCsp`): `default-src`/`script-src`
`'self'`; `img-src` and `media-src` allow `asset:`, the preview origin, `data:`, `blob:` (and
`https:` for images); `frame-src` the preview origin and local dev servers. Adding a source is a
security decision: prefer fetching through a Rust command (as `nyxs_design_fetch_resource` does
for a design's pictures and fonts: only the artifact's files or https, size-capped, cached) over
opening the CSP.

## Permissions and input

- **WebView2 permissions** (clipboard read, camera…): answered in Rust on `PermissionRequested`,
  granted only to the app's own origin and only the kind needed (`clipboard_permission.rs`; see
  `nyxs-rust-backend`). A site in the built-in browser still asks the user.
- **Pasting**: read `clipboardData` in the `paste` event; `navigator.clipboard.read()` only for an
  explicit user action (Ctrl+Shift+V). Pasted HTML is data: a design asks before keeping
  scripts or `on*` handlers from pasted artboards ("Paste with code?").
- **Drops**: a drop zone that takes files calls `preventDefault()` in `dragover` and `drop`;
  window-level handlers (the composer's attachments) skip events that are `defaultPrevented`, so
  one drop never lands in two places.

## Checks

`node node_modules/vitest/vitest.mjs run src/lib/__tests__/securityBoundary.test.ts src/lib/__tests__/securityConfig.test.ts`
after touching any of the above; they take seconds.
