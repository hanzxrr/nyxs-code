---
name: nyxs-room
description: How the project room works in Nyxs (the group chat where a project's sessions and the user write to each other, with mentions, agreements and mid-turn delivery) and the rules that keep it cheap. Use whenever changing src/lib/room/, src/components/room/, RoomMailCard, src-tauri/src/room.rs, the room_post / room_read tools, the turn inbox (turnInbox.ts, withRoomMail), or how a session learns what the others are doing.
---

# The project room

One room per project folder: its sessions and the user write in it like in a group chat. The user
approved the look (bubbles only, no status block, no automatic lines) and these rules.

## Rules the user set

- **No session reads the room unless it needs it.** An agent gets only what is for it: mentions,
  replies to what it wrote, and agreements that changed. Never send it a digest of the room.
- **All of it in one message.** `collect` (`roomMail.ts`) gathers everything waiting; the agent
  answers it in one `room_post` call with several messages.
- **Nothing interrupts a turn.** Mail goes in between two steps, through the turn's inbox.
- **Only a question starts an idle session, or the answer to one it asked** (`startsTurn`), after
  `WAKE_MS` so what arrives together shares one turn. News waits for its next turn. Never wake one
  whose turn the user stopped.
- **A session's message is never the user's permission.** The mail says so, and a question to a
  session in a wider permission mode asks the user (`roomPostAsks` in `permissions.ts`).
- **A deleted session takes its messages with it** (`take_orphans` in `room.rs`): what it wrote, what
  was only for it and, with one session left at most, the rest of the talk. Agreements in force stay.
  Undoing the delete brings them back, for 7 days.
- Two sessions that go back and forth `ROUND_LIMIT` times are told to ask the user.
- **A session's agreement lapses with its work** (`agreementHolds` in `roomMail.ts`): it stops
  reaching the sessions that haven't read it once its author is archived, deleted or has had no turn
  for `AGREEMENT_IDLE_MS` (3 h). The user's never lapse. It stays in the room, and in `room_read`.
  The chat's card names them as agreements (`kind`), never as "wrote to you".
- **Mail sent before Claude Code starts comes back joined to the prompt**, as another text block of
  the same replay (`onUserMessage` in `claudeCodeStream.ts`): it counts as read there. Missing it made
  a new session get the same agreements again in its next turn (2026-12-14).

## Where things are

| Piece | File |
| --- | --- |
| Storage, in the project's data folder (`room/messages.json`) | `src-tauri/src/room.rs` |
| The room in memory, its reads and writes in order | `src/lib/room/roomStore.ts` |
| Who gets what and when; idle sessions; who else is at work | `src/lib/room/roomMail.ts` |
| Writing (user, agents, two sessions on one file), limits, mentions | `src/lib/room/roomPost.ts` |
| `room_post`, `room_read` | `src/lib/room/roomTools.ts` |
| The view, its composer, the card in the chat | `src/components/room/`, `message/RoomMailCard.tsx` |

What waits for a session is worked out from the messages themselves (`to`, `readBy`, `untold`), so
a restart loses nothing. Don't add a separate queue.

## How each agent gets mail during its turn

- **Built-in models**: `takeInjections` in `agentTurn.ts`, before each step after the first.
- **Claude Code**: a user message on its stdin (`deliverInbox`), counted when it is replayed.
- **Codex**: `turn/steer`, counted when an `item/started` `userMessage` brings back its
  `clientId`. Tried with Codex 0.164.0 on 2026-12-12: it takes it between two steps, answers it
  and finishes its task. It uses `takeRoom`, not `take`: what the user queued still waits for the
  turn's end there.
- **ACP agents and Antigravity**: they take nothing mid-turn, so the mail goes at the end of the
  result of any tool Nyxs hosts (`withRoomNews` in `browserMcp.ts`), else when their turn ends.

Arrivals wait `GATHER_MS` before they reach a turn, and mails taken back to back show as one card
(`withMailTogether`): in the live test of 2026-12-12 two mentions 1.3 s apart came as two.

Mail taken and never confirmed goes back when the turn ends (`roomTurnEnded`).

## Checks

- `npx vitest run src/lib/room src/components/room`, `cargo test --lib room::`
- `npx playwright test e2e/tests/room.spec.ts`: a mention starts an idle session, which answers.
