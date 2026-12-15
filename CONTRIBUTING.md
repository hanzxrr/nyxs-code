# Contributing to Nyxs

Issues and pull requests are welcome.

1. Read [`NYXS.md`](NYXS.md) first: it holds the conventions (where generated state goes, code
   style) and a list of deliberate decisions not to change without asking.
2. Keep changes focused, and add or update tests for what you change.
3. Run the [checks](#checks) before opening the PR.

Found a security issue? Please don't open a public issue: report it privately through
[GitHub security advisories](https://github.com/nyxs-code/nyxs-code/security/advisories/new).

## Build from source

**Requirements:** Node.js (see [`.nvmrc`](.nvmrc)) with npm, and Rust stable. On Windows,
WebView2 (preinstalled on Windows 10/11) and the MSVC build tools; on macOS, the Xcode command
line tools. Optional: [Go](https://go.dev/dl/), for the WhatsApp connector's helper
(`src-tauri/whatsapp`), which `tauri dev` builds when it changes; without Go the app runs and
only that connector is missing.

```bash
git clone https://github.com/nyxs-code/nyxs-code.git
cd nyxs-code
npm install
npm run tauri dev      # desktop app with hot reload (Vite on port 1420)
npm run tauri build    # installer for your platform
```

On macOS, `tauri dev` signs the app it runs with your "Apple Development" certificate, if you have
one (Xcode creates it for free), so the keychain remembers "Always Allow" between builds. Without
one the app runs the same, but the keychain asks again after every Rust change. To use another
certificate, put its name in `NYXS_DEV_SIGN_IDENTITY`; `-` turns the signing off.

## Checks

The same ones CI runs, for the parts your change touches, stopping at the first failure:

```bash
npm run ci:local                     # fmt, lint, types and build here; vitest and Rust on Ubuntu in Docker
npm run ci:local -- --all            # every part, whatever changed
npm run ci:local -- --no-linux       # without Docker (vitest then runs on Windows, which CI never does)
```

`npm install` turns on a pre-push hook (`.githooks/pre-push`) that runs them on the commits you
push. Tests that pass on Windows have failed on
CI's Linux on directory order, port reuse and timing: see "Tests must pass on Linux and macOS too"
in `NYXS.md`.

Component tests (`*.test.tsx`) use jsdom and Testing Library; the rest run in Node.

**End-to-end tests** (`e2e/`, also in CI) run the real UI in a browser with Playwright, against
an in-memory fake of the Tauri backend (`e2e/backend.ts`) and a scripted model (`FakeModel` in
`e2e/fixtures.ts`). They cover sign-in, chat, permission modes, tools and sessions; the Rust
side is covered by `cargo test`.

```bash
npm run test:e2e           # starts its own Vite on port 1431; uses your installed Edge locally
npx playwright test --ui   # step through a test
```

If a new flow calls a command the fake backend doesn't know, it gets `null` and the name is
recorded in `window.__E2E__.unknown`: add a stub to `e2e/backend.ts`.

## Architecture

```
┌──────────────────────────── src/ (TypeScript, React 19) ────────────────────────────┐
│  UI: chat, panels, settings          Agent loop: agentTurn.ts, assistantTurn.ts      │
│  Tools: src/tools/                   Providers: src/lib/models.ts (Vercel AI SDK)    │
└───────────────────────────────────────┬──────────────────────────────────────────────┘
                                        │ Tauri IPC
┌───────────────────────────────────────┴───── src-tauri/ (Rust, Tauri 2) ─────────────┐
│  Files · shell · shadow git (undo) · built-in browser · LSP · semantic search (RAG)  │
│  Secrets store · SSH remote machines · video editor · headless mode                  │
└──────────────────────────────────────────────────────────────────────────────────────┘
```

| Path | What's there |
| --- | --- |
| `src/` | The interface (React 19, TypeScript, Vite, Tailwind CSS 4) and the agent: the turn loop, tools and model providers |
| `src-tauri/` | The Rust backend: system access, the embedded browser, LSP, RAG, secrets, SSH helpers |
| `e2e/`, `e2e-native/` | Browser end-to-end tests with a fake backend, and native tests against a real build |
| `resources/plugins/` | Plugins bundled with the app |
| `scripts/` | Release, versioning and build helpers |
| `docs/assets/readme/` | Pictures used by the README |
| `NYXS.md` | Project conventions, for people and agents working on Nyxs |
| `.claude/skills/` | Task guides: dialogs, corner radius, tooltips, the Rust backend, the design and video editors, releases… |

## Releases

A release is a `vX.Y.Z` tag: [`.github/workflows/release.yml`](.github/workflows/release.yml)
builds every platform, signs the updater artifacts and publishes them to this repo's Releases. Before
tagging, set the version with `node scripts/set-version.mjs X.Y.Z` and add the entry to
[`src/lib/changelog.ts`](src/lib/changelog.ts). The full process is in
[`.claude/skills/nyxs-release/SKILL.md`](.claude/skills/nyxs-release/SKILL.md).
