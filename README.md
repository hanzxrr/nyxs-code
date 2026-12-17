<div align="center">

<img src="src-tauri/icons/128x128@2x.png" alt="Nyxs" width="96" height="96" />

<h1>Nyxs</h1>

<p><strong>The coding agent that works on your machine.</strong></p>

<p>
AI coding tools each live in their own window, and none of them can undo what they<br/>
break. Nyxs puts the chat, terminal, browser and diff in one app the agent can use, with<br/>
the model you prefer, and <strong>every change it makes can be rewound.</strong>
</p>

<p>
<a href="https://github.com/nyxs-code/nyxs-code/releases/latest"><img src="docs/assets/readme/badges/release.svg" alt="Latest release"></a>
<a href="https://github.com/nyxs-code/nyxs-code/releases"><img src="docs/assets/readme/badges/downloads.svg" alt="Downloads"></a>
<a href="https://github.com/nyxs-code/nyxs-code/actions/workflows/ci.yml"><img src="https://github.com/nyxs-code/nyxs-code/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
<a href="LICENSE"><img src="docs/assets/readme/badges/license.svg" alt="License: MIT"></a>
<img src="docs/assets/readme/badges/platforms.svg" alt="Platforms: Windows, macOS and Linux">
</p>

<p>
<a href="https://github.com/nyxs-code/nyxs-code/releases/latest"><img src="docs/assets/readme/badges/download-windows.svg" alt="Download for Windows"></a>
<a href="https://github.com/nyxs-code/nyxs-code/releases/latest"><img src="docs/assets/readme/badges/download-macos.svg" alt="Download for macOS"></a>
<a href="https://github.com/nyxs-code/nyxs-code/releases/latest"><img src="docs/assets/readme/badges/download-linux.svg" alt="Download for Linux"></a>
<a href="https://nyxs.dev"><img src="docs/assets/readme/badges/website.svg" alt="Website"></a>
<a href="https://nyxs.dev/docs/"><img src="docs/assets/readme/badges/docs.svg" alt="Docs"></a>
</p>

<a href="https://nyxs.dev/docs/models/">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme/providers-dark.svg" />
    <img src="docs/assets/readme/providers-light.svg" width="830" alt="Works with the models and agents you already pay for: Claude Code, Codex, Cursor, Gemini, Grok, DeepSeek, Mistral, Qwen, OpenRouter, Copilot, Ollama and LM Studio. 20+ providers, 6 agent CLIs and any OpenAI-compatible endpoint." />
  </picture>
</a>

</div>

## Why Nyxs

- **Your models, your accounts.** Use API keys from Anthropic, OpenAI, Google and many more, a
  local model through Ollama or LM Studio, or run Claude Code, Codex, Cursor and other agent
  CLIs inside Nyxs with your existing subscription.
- **Everything an agent needs in one window.** Chat, terminal, file tree, diff review, browser
  preview, background tasks and a video editor open as tabs of one side panel, and the agent can
  use all of them.
- **Safe to let loose.** Every change is tracked in a shadow git repository, so you can rewind
  the code, the conversation or both to any message. Permission modes and per-tool rules
  decide what runs without asking.
- **Your project stays clean.** Indexes, caches, file history and worktrees live in
  `~/.nyxs/projects/`, never inside your repository. Keys live in the OS keychain.

## Features

### Models and agents

- **20+ API providers:** Anthropic, OpenAI, Google, xAI, DeepSeek, Mistral, Qwen, Moonshot,
  MiniMax, Perplexity, Groq, Cerebras, Together, Fireworks, DeepInfra, NVIDIA, OpenRouter,
  Vercel AI Gateway, GitHub Copilot, OpenCode Zen, local models (Ollama, LM Studio) and any
  OpenAI-compatible endpoint.
- **Agent CLIs:** Claude Code, Codex CLI, Cursor CLI, Grok CLI, Antigravity CLI and DeepSeek
  Harness. Nyxs detects them, or installs them and opens their sign-in from Settings. They use
  the built-in browser and respect your permission rules.

### Tools the agent can use

- Read, search and edit files; a persistent terminal (PowerShell on Windows) and background
  processes; git; language servers (LSP); web search and fetch; semantic search over the
  project.
- **Built-in browser:** previews your dev server or any site. The agent navigates, reads the
  page, clicks, fills forms and takes screenshots, and you can point at elements or draw on the
  page to show it what you mean.
- **Computer use:** the agent can operate desktop apps. Nyxs shrinks to a corner and a glowing
  frame marks the screen while it works.
- **Video editor:** a timeline editor the agent drives as fully as you do: cuts, speed curves,
  silence removal, a 9:16 reframe that follows faces, caption styles, titles, transitions,
  camera moves, colour looks, sound effects, music, notes pinned to frames and rendering.
- Subagents and multi-agent workflows, and questions with options when it needs a decision.

### Working with the agent

- **Permission modes:** ask, accept edits, plan, auto and bypass (opt-in in Settings), plus
  your own rules per tool.
- **Undo anything:** rewind to a message restoring the code, the conversation or both; fork a
  chat; revert a whole session.
- **Sessions per project:** history, archive, search across every conversation, and automatic
  archiving when the session's pull request is merged.
- **Side chat** (`/btw`, Ctrl+J) to ask something without interrupting the main task.
- **Remote machines over SSH:** open a folder on a server or another PC and the code,
  commands, terminal, LSP and CLIs all run there.
- **Routines** that run on a schedule, a quick-launch window (Ctrl+Shift+Space) and
  live dictation.

### Extend it

- Skills, plugins, MCP servers, custom `/` commands (`<project>/.nyxs/commands`) and hooks.
- Project memory in `NYXS.md` (it also reads `AGENTS.md` and `CLAUDE.md`).
- **Themes and mods** in Claude Code's mod format: describe a look and the agent writes a theme
  with its own colors and animated background, or pick one of Nyxs' illustrated themes in
  Settings › Appearance.

### And also

- A [headless mode](#headless-mode) for scripts and evaluations.
- An interface in 10 languages: English, Spanish, French, German, Italian, Portuguese,
  Indonesian, Japanese, Korean and Hindi.

## Install

Download the latest build from
[**Releases**](https://github.com/nyxs-code/nyxs-code/releases/latest): the NSIS installer for
Windows 10/11 (x64), the `.dmg` for macOS (Apple Silicon and Intel), or the `.AppImage` or
`.deb` for Linux (x64; built on Ubuntu 22.04, so it needs glibc 2.35 or newer).

On Linux, make the AppImage executable and run it, or install the `.deb` with apt:

```bash
chmod +x Nyxs_*_amd64.AppImage && ./Nyxs_*_amd64.AppImage
sudo apt install ./Nyxs_*_amd64.deb
```

The app updates itself when a new version is out, and every update is verified against the
release signature before it installs. On Linux that is the AppImage; the `.deb` is updated by
installing the new one. Windows builds are code-signed; SmartScreen may still warn about a new
version for its first days, until it builds reputation. macOS builds are signed and notarized.
Windows is the main platform; the macOS and Linux builds are compiled on every release but are
less tested.

Nyxs asks you to sign in with Google the first time it opens.

## Using Claude Code inside Nyxs

With Claude Code selected, Nyxs starts the official CLI with your own login and your Pro or Max
plan. What it adds and what it leaves out:

- **Project instructions:** Claude Code already loads `CLAUDE.md` and `AGENTS.md`; Nyxs adds
  `NYXS.md`, `.nyxs/rules/`, `NYXS.local.md` and `~/.nyxs/NYXS.md`. Edits to any of them apply
  from the next message.
- **claude.ai connectors** (Gmail, Notion…) are off by default, because their tools and
  instructions would ride along with every message and use up your plan. Turn them on in
  **Settings › Agents › Claude Code**. MCP servers from your plugins and `~/.claude.json` do
  load.
- **Your hooks** from `~/.claude/settings.json` also run in Nyxs sessions, which set
  `NYXS_CLAUDE_CODE=1`. A hook that shouldn't run there can start with
  `[ -n "$NYXS_CLAUDE_CODE" ] && exit 0` (PowerShell: `if ($env:NYXS_CLAUDE_CODE) { exit 0 }`).

## Headless mode

Run the installed app (`Nyxs.exe` on Windows) with `-p`:

```bash
Nyxs -p "fix the build" --format json --cwd <folder> --model <provider:model> --permission-mode acceptEdits
```

`--model` takes API models and Claude Code (`claude-code:<model>`). `--max-steps <n>` caps the
steps (1–1000; for Claude Code, its `--max-turns`) and `--save-session <file>` writes the run as
JSON: events, messages with their tool calls, and the result. The format is `HeadlessSession`
in [`src/headless.ts`](src/headless.ts), with an example in
[`src/lib/__tests__/snapshots/headless-session.json`](src/lib/__tests__/snapshots/headless-session.json).

## Where your data lives

| What | Where |
| --- | --- |
| API keys and your session | The OS secure store (Windows Credential Manager, macOS Keychain, the Secret Service on Linux, such as GNOME Keyring or KWallet), never plain files or `localStorage` |
| Per-project state (indexes, file history, worktrees, sessions) | `~/.nyxs/projects/<project>/` |
| Config you share with the project (settings, skills, commands, plugins) | `<project>/.nyxs/` and `NYXS.md` |

The agent's turns go from your machine to the model provider you picked, or to the agent CLI
you run. The Nyxs service (`api.nyxs.dev`) handles sign-in and a few built-in helpers, which
receive the text or audio they work on: session titles, next-message suggestions, dictation
(with a model of the Claude plan, dictation goes to Anthropic instead, with your Claude sign-in),
image descriptions for text-only models and embeddings for semantic search. It also receives
token counts per model and the app version, for usage stats, and the feedback you choose to
send.

A project's own settings that can run commands or change permissions (hooks, MCP servers,
formatters, environment variables, allow rules, and the same keys in its `.claude/` config) stay
off until you trust that folder, so opening a cloned repository doesn't run its code.

## Contributing

Issues and pull requests are welcome. [`CONTRIBUTING.md`](CONTRIBUTING.md) explains how to build
Nyxs from source, run the checks CI runs, and how the code is laid out.

Found a security issue? Please don't open a public issue: report it privately through
[GitHub security advisories](https://github.com/nyxs-code/nyxs-code/security/advisories/new).

<sub><strong>If Nyxs is useful to you, a ⭐ helps other people find it.</strong></sub>

## License

[MIT](LICENSE)
