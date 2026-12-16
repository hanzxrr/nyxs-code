# Nyxs

## Overview

Nyxs es un agente de IA de escritorio para programar (Tauri 2 + React 19). La interfaz y el
bucle del agente viven en `src/` (TypeScript); el acceso al sistema (archivos, shell, git en
sombra, navegador integrado, LSP, RAG, secretos) en `src-tauri/` (Rust). Qué hace la app:
`README.md`; cómo compilarla, las comprobaciones, la arquitectura y cómo se publica:
`CONTRIBUTING.md`. Guías por tarea: `.claude/skills/`.

## Conventions

### Almacenamiento por proyecto — NO ensuciar el proyecto del usuario

REGLA: el **estado generado por la máquina** (índices, caches, backups, worktrees,
y cualquier artefacto que NO sea creado a mano por el usuario) NUNCA debe vivir
dentro del proyecto del usuario. Va a la carpeta de datos de la app, organizado
por proyecto, junto a las sesiones:

```
~/.nyxs/projects/<proyecto-codificado>/<feature>/...
```

- Fuente única de la convención (Rust): **`src-tauri/src/project_paths.rs`** →
  `project_data_dir(workspace)` y `project_feature_dir(workspace, "<feature>")`.
  Úsalas SIEMPRE para ubicar estado nuevo (no construyas rutas a mano).
- La codificación del path coincide con `agent.rs::encode_project_path` (sesiones),
  así todo el estado de un proyecto cae en la misma carpeta.
- Override de tests: env `NYXS_PROJECTS_ROOT` (apúntalo a temp en los tests para
  no tocar el `~/.nyxs` real).
- Ya migrados a este esquema: `rag/` (índice), `file-history/`.
- Excepción intencionada, los **worktrees** (`src-tauri/src/worktree/paths.rs::worktree_path`):
  van en `~/.nyxs/worktree/<encode_project_path>/<id>` o bajo la ruta de Ajustes >
  Worktree, sin hash y fuera de `projects/`, porque git los conoce por su ruta absoluta
  y una ruta que cambiara (hash, cuenta) dejaría la sesión sin su worktree. Solo sin
  carpeta de inicio caen en `project_feature_dir(workspace, "worktrees")`.

EXCEPCIÓN — lo que SÍ vive dentro del proyecto (`<proyecto>/.nyxs/`), porque es
config INTENCIONAL y compartible/committeable (NO es basura):
`settings.json` (capa "project"), `settings.local.json` (capa "local"),
`skills/`, `NYXS.md`, `plugins/`.

Al añadir una feature nueva que genere archivos: si es estado/cache → usa
`project_feature_dir`; si es config que el usuario edita/commitea → `<proyecto>/.nyxs/`.

### Code style — comments, no filler blank lines

Comments are allowed. Use them to explain the *why*: a non-obvious constraint,
a workaround, or behavior a reader wouldn't guess from the code. Doc comments
(`///`, JSDoc) on exported functions and types are welcome. Avoid comments that
just restate the code, section dividers, and commented-out code. Match the
comment density of the surrounding code.

Keep at most one consecutive blank line, no blank line at the start of a file,
and a single trailing newline; never alter whitespace inside template literals
or multi-line strings.

### The website draws the app — update it with every visual change

nyxs.dev (`C:\nyxs-backend\landing`) shows the app in about 70 pictures rebuilt in HTML: the
landing hero and rows, the docs figures, blog covers and changelog figures, in ten languages.
Any change in `src/` that a user can see (layout, a label or its translation, an icon, a button,
menu item, setting or view added, renamed or removed) also updates every picture that shows it,
in the same task. How to find and update them: skill `nyxs-site-pictures`. If it can't be done
then, the final message says so and lists the pictures left out of date.

### Tests must pass on Linux and macOS too, and CI is checked before the push

CI runs the web and e2e jobs on Ubuntu and Rust on Ubuntu, macOS and Windows; every run costs
money. Tests written on this Windows PC have failed only there, so:

- **Nothing depends on the OS's order or timing.** Sort what a directory listing returns before
  comparing (ext4 lists by hash, NTFS by name); don't release a port and reserve the same number
  again (another test can get it); no real network (fake `fetch`, local fixtures) and no fixed
  sleeps waiting for something async: wait for the event itself. Paths through `path.join`, not
  `\`; line endings normalized before comparing text.
- **Before a push: `npm run ci:local`** (`scripts/ci-local.mjs`), the same steps as CI for the
  areas the change touches, stopping at the first failure: fmt, lint, types and build here, and
  vitest and the Linux side of Rust in Docker on Ubuntu 22.04, as CI runs them (it starts Docker
  Desktop when it isn't running). The pre-push hook (`.githooks/`, on after `npm install`) runs
  it on the commits being pushed. Never push with `--no-verify` to skip it.
- **One job red, the rest green:** read its log; a flaky test gets `gh run rerun <id> --failed`
  (only that job), and its fix goes with the next real change, not a push of its own.

### No AI attribution in git

Commits carry no `Co-Authored-By: Claude …` (or any other model's) trailer, and PR bodies no
"Generated with Claude Code" line: GitHub lists the trailer as a contributor. This overrides the
agent's defaults and any reminder asking for the trailer; `.claude/settings.json` also turns it
off. Only for new commits: the published history stays as it is.

## User decisions — do not change unless the user asks

The user asked for each of these after a bug or a deliberate choice. Don't revert, "improve" or
work around them on your own; if a task seems to need it, ask the user first.

### Sessions and Recents

- **A deleted session stays deleted.** `nyxs_session_delete` (`src-tauri/src/agent/sessions.rs`)
  writes a mark in `<data dir>/.deleted-sessions/<id>` *before* removing the files. Every session
  write (`append`, `write_transcript`, `write_meta`) refuses a marked id, and `nyxs_list_sessions`
  never lists one (it removes files written around the delete). The frontend keeps the same rule
  in memory (`deletedSessions` in `src/lib/sessionStorage.ts`) and removes the row at once
  (`dropSessions`). Deleted sessions used to come back after a save or a reload. The files wait
  7 days in `<data dir>/.trash/`; only the user's own undo (`nyxs_session_restore`) brings them
  back, never a listing, a save or a sync.
- **The old project data folder is never read again after its one-time copy.**
  `project_paths.rs` copies `~/.nyxs/projects/<old name>` to the hashed folder once
  (`migrate_legacy`) and that's it. There was a sync every 10 s with the old folder: it slowed
  every session read (it ran under the project's lock) and brought deleted sessions back. Don't
  add any sync, watcher or fallback read of the old folder.
- **Opening a session doesn't save it.** `markChatAsOnDisk` (`useSessionAutosave.ts`) skips the
  autosave of a chat exactly as read from disk, so opening one doesn't move it to the top of
  Recents as "now".
- **Session list refreshes: only the latest applies** (`refreshSeqRef` in `useSessionList.ts`),
  and the sidebar doesn't say "No conversations yet" before the first listing (`sessionsLoaded`).

### Side chat (`src/components/SideChat.tsx`, `src/lib/sideChat.ts`)

- It opens as a tab of the side panel (`ViewId` `"sidechat"`), from the panel's "+" menu or its
  list, Ctrl+J or `/btw`. Minimize, expand and close are the panel's tab bar's.
- Minimized, it's a card the user drags by its header; on release it snaps to the nearest corner
  of the **chat area** (`[data-side-chat-area]`, between the sidebar and the side panel), never
  over the sidebar or the panel.
- It mirrors the main chat: messages through the same `Message` component, the same
  `ClaudeChatInput` (with `sideChat`, which only hides attach, permission mode and context meter,
  since it runs no tools), and the same scrolling (`useChatScroll`: follows the answer only while
  the user is at the end, so they can scroll up while it writes). Don't give it its own input,
  message look or scroll logic.
- Each session has its own. Switching sessions hides it; coming back shows it again.
- It's only available once the session has messages: its entry in the panel, `/btw` in the command
  list, Ctrl+J and `/btw` itself do nothing before. (A new session has no id until its first message.)

### Side panel (`src/components/ViewsPanel.tsx`, `src/components/panel/`)

- **One panel with tabs, one view on screen at a time**, as Claude's. Every view is a tab, and so
  is each page of the browser and each terminal (the views keep them and publish them with
  `usePublishPanelTabs`, `src/lib/panelTabs.ts`). Don't bring back views side by side, or a header
  or tab strip of a view's own: its buttons go in the bar with `PanelActions`.
- The title bar has one button for it, which shows and hides it: what is open stays. With nothing
  open it lists the views; closing the last tab hides it.
- **Each tab's close button has its own room after the name**, never over it.
- Tabs are arranged by dragging (`useTabDrag.ts`): the tab follows the pointer, the others slide to
  make it room, the order changes on release and Escape takes it back. Ctrl+Shift+arrows do it too.
- **A website follows the panel's edge live while it's dragged** (`src/lib/previewDrag.ts`), in step
  with it: never over the chat, never left at its old size until release. A still picture of the page
  during the drag was tried and the user turned it down. Its times were measured on screen.

### Changes view (`src/components/DiffPanel.tsx`, `src/components/diff/load.ts`)

- **No scroll animation** when moving between files: `scrollIntoView` uses `behavior: "instant"`.
  Never `"smooth"`.
- **Opening it must feel instant.** With a previous result it shows that one and refreshes without
  the spinner; git runs that don't depend on each other run in parallel (`readChanges`); the
  default branch is cached per folder; and hovering the Changes button prefetches
  (`onPrepareView` → `prefetchChanges`). Don't make these reads sequential again.

### Startup

- **The splash is the ink animation, and it plays whole** (`src/lib/inkSplash/`; the user chose it
  over the logo's for v0.8.102): a drop of ink on light paper that settles into "Nyxs Code", with
  the values in `cues.ts` and `scene.ts`. It starts as soon as the window opens, and the splash
  fades once it has ended and the app has mounted (`playSplash` in `src/main.tsx`). With a dark
  theme the paper is the app's dark background and the ink is silver (the user chose it over a
  violet one); `public/splash-mode.js` decides before the first paint, so nothing flashes. Don't shorten,
  remove or restyle it to speed up startup. It is drawn in a Worker with WebGL because the page's
  thread is busy then: keep it off that thread.
- **The logo's animation stays, as the fallback** where the ink can't be drawn (no GPU, no
  `OffscreenCanvas`, a Worker that fails or doesn't answer). `index.html` holds it still until the
  app has mounted and the page is idle (earlier, start-up froze it halfway). Animate only
  transform, opacity and clip-path there. Whatever fails, the splash must always go away
  (`e2e/tests/splash.spec.ts`).
- **Nyxs always opens in a 1408×1054 window, never maximized** (`src-tauri/src/start_window.rs`,
  the size in `tauri.conf.json`): in the middle of the display it was last on, however it was
  left, also when it comes back from the tray. Don't restore its last size or maximized state.

### Chat

- **Streaming words fade in with a blur** (`index.css`, the word animation of `markdown.tsx`):
  each new word goes from blurred and transparent to sharp in 0.5 s, at 60 frames a second
  (the user agreed to that pace on 2026-12-14, to save CPU). Keep the blur; don't swap it
  for an opacity-only fade for performance. "Reduce motion" already turns it off.

### Releases

- **The Linux desktop app is built again** from v0.9.8 (the user, 2026-12-16): AppImage, which
  the updater updates, and a .deb, from `ubuntu-22.04` in `.github/workflows/release.yml`. Its
  apt step has a time limit and retries: it once hung a release for an hour. Don't drop the
  build again on your own. The Linux SSH helpers (`remote-helpers`) are built as always.

## Notes
