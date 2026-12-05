---
name: nyxs-claude-code-stream
description: How Nyxs reads Claude Code's stream-json output and when a turn starts and ends. Use whenever changing src/lib/claudeCode*.ts (claudeCode, claudeCodeStream, claudeCodeProcesses, claudeCodeTasks), the "Working…" state of a Claude Code session, background sub-agents or commands, wake turns, or when a Claude Code session shows working while nothing runs.
---

# Claude Code's stream in Nyxs

Nyxs runs the Claude Code CLI as a long-lived process (`--input-format stream-json
--output-format stream-json --verbose --include-partial-messages --forward-subagent-text
--replay-user-messages --permission-prompt-tool=stdio`, built in
`src-tauri/src/agent/claude_code/args.rs`) and turns its lines into a chat turn.

## When a turn starts and ends

- A turn of ours ends at the `result` line (`onResultMessage` in `claudeCodeStream.ts`), unless
  queued messages are still on their way (`inflight`). Claude Code sends `result` **while
  background sub-agents and commands keep running**: their work is not the turn's.
- After `result`, a message with no turn attached goes to `onUnattended`
  (`claudeCodeProcesses.ts`). Only Claude Code's **own** `assistant` / `stream_event` lines mean
  it started a turn on its own (a wake turn after a task notification): those open a turn the
  app shows.
- **A line with `parent_tool_use_id` is a sub-agent's, never the start of a turn.** Taking it as
  one left the chat on "Working…" until the sub-agent ended, and marked the session busy so the
  next message waited up to two minutes (`AUTONOMOUS_WAIT_MS`). Both checks
  (`onUnattended` and `unattendedDefault`) skip it; keep it that way.

## Hooks Nyxs registers (`claudeCodeProcesses.ts`)

The `initialize` control request carries `hooks` (`hooksFor`); the CLI then sends
`hook_callback` control requests, answered at once in `answerHook`, turn or no turn.

- **`nyxs_wrap_up_ends_turn`** (PostToolUse on `mcp__nyxs-sessions__wrap_up`) answers
  `{ continue: false }`: the turn ends right after the wrap-up. Without it the CLI asked the model
  for one more reply, which was empty ("Your previous response had no visible output…") or a
  repeat of the answer, and cost two extra calls per turn.
- **`nyxs_reply_language`** (PostToolUse, every tool) answers every `LANGUAGE_EVERY` calls of the
  main agent with `hookSpecificOutput.additionalContext`: a short reminder of the language of the
  user's latest message (`proc.replyLanguage`, read from the language check `sendTo` sends). Long
  turns drifted into English among English tool results. A sub-agent's calls (`agent_id`) don't
  count.
- Hooks only go with the `initialize` that hosted MCP servers or prompt suggestions already need:
  an `initialize` for them alone would hold up a CLI that doesn't answer it.
- Checked with the real CLI (haiku): `continue: false` ends with `result` right after the tool's
  `user` line; `additionalContext` reaches the model; a hook without `matcher` runs on every tool.

## Tasks (`claudeCodeTasks.ts`)

| Line | What it means |
|---|---|
| `system/task_started` | A task: `task_type` (`local_agent`, `local_bash`, `monitor`…), `description`, `tool_use_id` (the tool call that started it), `is_backgrounded`. |
| `system/task_progress` | A sub-agent's one-line `description` of what it does now. |
| `system/task_updated` | `patch.status` (`completed`, `failed`, `killed`…). |
| `system/task_notification` | It ended: `status`, `output_file`, and a `summary` of what it found (Markdown). |

- `is_backgrounded: false` is part of the turn, or a step of a background sub-agent (its own
  Bash): never counted as background work of its own (`foreground`).
- Each task keeps the chat it was started from (`chatKey`): the sidebar's "N in background"
  (`runningTasksByChat`) and the Agents card (`AgentsCard.tsx`, matched by `toolUseId`) read it.
- A summary is Markdown: strip it to plain text before showing it in a line.

## Checking the CLI's real behaviour

Don't guess the order of events: run the CLI once with a cheap model and log the lines.

```bash
mkdir -p /tmp/probe && cd /tmp/probe   # a scratch folder outside the project
# probe.mjs: spawn("C:/Users/<you>/.local/bin/claude.exe", ["-p", "--input-format", "stream-json",
#   "--output-format", "stream-json", "--verbose", "--model", "haiku", ...the flags above...]),
# write one {"type":"user","message":{...}} line, print type/subtype and seconds per line.
```

- Claude Code **blocks a plain `sleep`** in Bash: for a long-running test step use
  `ping -n 30 127.0.0.1` (Windows).
- `get_settings` (a control request, no tokens) answers what applies to the session (model,
  effort, `ultracode`, `ultracodeAvailable`…): use it to check a setting without a turn.
- Delete the scratch folder afterwards.

## Tests

`src/lib/__tests__/claudeWake.test.ts` drives a fake CLI (`out({...})`); add a case there for any
change to wake turns or tasks, and check it fails without the fix.
