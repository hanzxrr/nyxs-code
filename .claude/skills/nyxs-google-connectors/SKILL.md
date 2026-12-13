---
name: nyxs-google-connectors
description: Where the connectors' tokens and keys live (Rust only), how Nyxs talks to remote MCP servers, and what Google Workspace's (Gmail, Calendar, Drive…) need, with their confirmations. Use when changing src-tauri/src/connectors/, src/lib/mcp.ts, src/lib/connectorSecrets.ts, src/lib/mcpOAuth.ts, src/lib/mcpElicitation.ts, anything that signs in to a connector or uses its token, a connector's "Allow once / Don't allow" question, or when a Google connector answers "Header missing", "Header mismatch" or "requires user confirmation".
---

# Connectors and Google's Workspace MCP servers

## Tokens stay in Rust

`src-tauri/src/connectors/` signs in, keeps, renews and sends every connector's token and key.
The interface names a connector and what to ask it, and gets the result.

- **Never add a command that returns a token or key**, nor one that sends it to an address the
  interface gives. `nyxs_secret_get/set/delete` refuse the connectors' accounts (`is_reserved`).
- Each secret is saved with the address (or local command) it was given for, and `store.rs` only
  gives it out for that one (`tokens_for`, `private_for`, `client_secret`). Another address gets
  the request without it.
- Requests carrying a secret use `net.strict`, which doesn't follow a redirect to another origin.
- In localStorage a connector only says what it has: `oauth`, `privateHeaders`, `privateEnv`
  (`connectorSecrets.ts`). `moveConnectorSecrets` moves what older versions left there, at start-up.
  Headers of a settings file or plugin aren't secret from the interface: it reads those files.
- Another API that takes a connector's token (GitHub's) gets its own command with a fixed host and
  a list of paths (`connector_github`).
- Tests: the wire is tested in `connectors/tests.rs` against local servers; TypeScript tests fake
  the commands with `fixtures/remoteMcp.ts`.

## Google's Workspace servers

Gmail, Calendar and the other Workspace connectors are remote MCP servers
(`gmailmcp.googleapis.com`, `calendarmcp…`; `isGoogleWorkspaceMcp`). Guide:
https://developers.google.com/workspace/guides/mcp-elicitation

## What every tools call needs

From `workspace` in `src-tauri/src/connectors/mcp.rs`, for `tools/*` methods:

- Headers `MCP-Protocol-Version: 2026-07-28`, `Mcp-Method: <method>`, and on `tools/call`
  `Mcp-Name: <tool>`. Missing → "Header missing"; not matching the body → "Header mismatch"
  (-32020).
- **`Accept-Language: <app language>`** (`getLanguage()`, sent with each command): Google writes the confirmation question
  and its choices in it; without it, everything comes in English.
- `params._meta` with `clientCapabilities.elicitation.form`: a client that doesn't say it can
  show a form gets "This action requires user confirmation, which this client does not support",
  and mail it didn't send hidden.

## Confirmations

A call that needs approval answers `resultType: "input_required"` with an `elicitation/create`
form: one `approval_choice` field whose `title` is the question, `enum` the codes and
`enumNames` the labels, plus a Markdown `message` preview. Nyxs asks it in the chat's question
card (`askMcpApproval`) and repeats the same call with the answer (`answerInputRequests`).

- Show the server's choices as it sends them; **don't replace them with Nyxs' own labels**. The
  codes are `ALLOW_ONCE`, `DENY_ONCE`, `ALLOW_TOOL_ALWAYS`, `ALLOW_RESOURCE_ALWAYS`,
  `ALLOW_AUDIENCE_ALWAYS`, `ALLOW_OWNER_ALWAYS`, and each prompt offers a subset with wording that
  depends on the resource ("for this email", "for these recipients"). The language comes from
  `Accept-Language`.
- The question and preview are an outside server's words, and the user decides by them: they're
  shown as plain text (`approvalText.ts`), with every link's address written out. Never render them
  with the chat's Markdown, which loads remote pictures and lets a link hide its address.
- Dismissing the card declines; no chat to ask in cancels. Google treats both as "don't allow".
- The `message` preview may stay in English: the guide doesn't say it's localized.

## Tests

`src/lib/__tests__/mcpElicitation.test.ts` has a fake Workspace server for the confirmation flow;
the headers are checked in `connectors/tests.rs` (`workspace_calls_say_what_google_checks`). `localStorage` is stubbed there
(`vi.stubGlobal`) because the test runs in node.
