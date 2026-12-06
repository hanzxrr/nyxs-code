---
name: nyxs-i18n
description: How every user-facing text of the Nyxs app is translated into its 10 languages, and how to keep the agent and outside services in the user's language. Use whenever adding or changing a visible string in src/ (a label, button, menu item, tooltip, placeholder, empty state, error), a slash command or prompt Nyxs sends on the user's behalf, or a request to a service that writes text the user reads.
---

# Languages in Nyxs

The app speaks 10 languages: `en-US es-ES fr-FR de-DE it-IT pt-BR id-ID ja-JP ko-KR hi-IN`
(`src/locales/<code>.ts`, typed by `src/locales/types.ts`).

## Every visible text comes from the locales

- No visible English literal in a component: `const t = useTranslations().<namespace>` and
  `t.key`. A whole menu once shipped in English ("Organize recents": Status, Group by, Sort by…)
  because its labels were literals.
- A new key goes into **all 10 files and `types.ts`**, in the same namespace and place. `tsc`
  fails on a missing one in `types.ts`, not on a missing translation's quality: write each
  language natively, short (German and Hindi run longest).
- Placeholders are `{name}` and filled with `.replace("{name}", value)`.
- Product names stay as they are ("Ultracode", "YouTube Music", "Claude Code").
- Outside React (lib code) use `getTranslations(getLanguage())`.

## Adding keys to the 10 files

Use `scripts/add-locale-keys.mjs`. Write the texts to a JSON file outside the repo (in
`%TEMP%`), one object per key with all ten languages, then:

```bash
node scripts/add-locale-keys.mjs design C:/Users/<you>/AppData/Local/Temp/keys.json            # add
node scripts/add-locale-keys.mjs design C:/Users/<you>/AppData/Local/Temp/keys.json --replace  # also change existing ones
```

- It adds each key at the end of the namespace's block in `types.ts` and the ten locales, and
  writes values with `JSON.stringify`, so quotes and `\n` stay escaped.
- A key with a language missing or empty: nothing is written, and it lists what's missing.
- A key that already exists is left alone and reported, unless `--replace` (only for one-line
  string values; a function value is changed by hand).
- Write the JSON with the Write tool or a Python `json.dump`, not a shell heredoc: a heredoc
  through Python or sed has turned `\n` in strings into real line breaks several times. On Git
  Bash, give Windows paths (`C:/…`) inside Python or Node code; `/c/…` only works as an
  argument.
- Look for an existing key before adding one (`rg -n "^\s+<key>:" src/locales/en-US.ts`): a
  label like "Close" may already be in the namespace, or only in another one that the
  component doesn't read.

## Text Nyxs sends for the user

- A command's or button's text goes to the model **as the user's message**, and the model answers
  in the language of the last message it got: an English `/commit` switched a Spanish chat to
  English. Every expanded command ends with `COMMAND_LANGUAGE_NOTE` (`withLanguageNote` in
  `src/lib/slashCommand.ts`); keep any new text sent for the user in that path.
- When the chat should show something shorter than what the agent gets (a proposed task's "Do
  it here"), pass a `shown` text (`sendAsUser(chatId, text, shown)`), like commands do.

## Outside services

A service that writes text the user reads gets the app's language: Google's Workspace MCP
servers localize their confirmation question and choices from `Accept-Language`
(`workspaceHeaders` in `src/lib/mcpElicitation.ts`); without it they answer in English. Don't
replace a service's own labels with Nyxs' unless it documents fixed values.

## Checks

`node node_modules/typescript/bin/tsc -p tsconfig.app.json --noEmit` and a test that renders the
component in `en-US` reading the label from `getTranslations("en-US")` (never a hard-coded
English string in the test).
