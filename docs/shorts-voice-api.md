# `voice`: narration for Nyxs Video

The shape of the tool, for whoever writes a recipe or a pilot on top of it. MCP name
`mcp__nyxs-video__voice`; built-in models call it `VideoVoice`. Same for `voices` / `VideoVoices`.

## Engines

| `engine` | Needs | Cost | Languages | Word times |
|---|---|---|---|---|
| `local` (default) | Nothing: Nyxs downloads the voice once (about 115 MB) | Free | English (American and British voices) | Exact, from the model |
| `cartesia` | The user's API key | The user's credits, 1 per character | 44 | From the service |
| `elevenlabs` | The user's API key | The user's credits, 1 per character (0.5 on Flash) | 29 to 90, by model | From the service |

`local` is Kokoro-82M (Apache-2.0, commercial use allowed). The services need a paid plan for
commercial use: Cartesia Pro (5 USD a month, 100,000 credits) or ElevenLabs Starter (6 USD a month,
30,000 credits). A 45 s short is about 900 characters.

## A new narration

```json
{
  "lines": ["This man found a lottery ticket in the trash.", { "text": "It was worth $1,000,000!", "pause_ms": 250 }],
  "engine": "local",
  "voice": "am_fenrir",
  "pace": 3.7,
  "captions": { "words": 2 }
}
```

- `lines`: one sentence per line; a line is a string or
  `{ text, speed?, pause_ms?, pronunciations?, speaker?, quote?, parts? }`.
  `pause_ms` is the silence after it. Or `text`: one string, split into sentences.
  End every line with its punctuation: it shapes the tone and starts a new caption.
- `voice`: an id or name from `voices`; `am_fenrir` by default on `local`, required on a service.
- `speed`: 1 by default; on `local` it's calibrated, so the same speed is about the same pace in every
  voice (local 0.5 to 2, Cartesia 0.6 to 1.5, ElevenLabs 0.7 to 1.2).
- `pace`: target words per second, instead of `speed`. Local only: on a service it would pay twice. The
  local voices' pace jumps, so it ends on the nearest it finds and says the real one.
- `language`: `en` by default.
- `pronunciations`: `{ "Kelce": "kelsee", "3M": "three em" }`. The caption keeps the written word.
- `gap_ms` (90): silence between lines. `max_pause_ms` (200): longer pauses inside a line are cut.
- `loudness` (-16): LUFS of the finished file.
- `from`, `track_id`, `name`: where the clip goes; frame 0 of a new "Voice" track by default.
- `captions`: `{ words: 1..3, mode?, style?, y? }` also makes the captions clip, with no transcription.
- `preview: true`: only writes a file to listen to, nothing on the timeline.
- `max_credits`, `non_commercial`: see "What it costs".
- `model`, `emotion`: service models; `emotion` (for example `excited`) is Cartesia's.
- `tone`: ElevenLabs' settings, as in its own page; each is the voice's own when missing. `stability`
  (0 to 1: low is more expressive, high steadier), `similarity` (0 to 1), `style` (0 to 1, not on v4),
  `speaker_boost` (not on v4), `clone_strength` (0 to 1, v4 with a professional clone only), `filter` (an
  audio effect preset, `phone`, `old_radio`…) and `distance` (0 to 1). A cast member takes its own `tone`,
  over the narration's when it has the narration's engine. A line made with settings has its own place in
  the cache; lines made without them keep theirs.
- Audio tags: on ElevenLabs' `eleven_v4` and `eleven_v3`, words between brackets in a line (`[laughs]`,
  `[whispers]`, `[sighs]`, `[excited]`, `[sarcastic]`, or free ones like `[quietly curious]`) say how the
  line is said. They never reach the captions, and the other models never get them (they would read them).

## Several voices (a cast)

```json
{
  "voice": "am_fenrir",
  "pace": 3.7,
  "cast": { "frances": "af_heart", "expert": { "voice": "bm_george", "pitch": -1 } },
  "lines": [
    { "text": "Her excuse? \"I go to see the fairies.\"", "quote": "frances" },
    { "text": "One expert calls them \"entirely genuine.\"", "quote": "expert" },
    { "text": "I drew them myself.", "speaker": "frances" },
    { "parts": [{ "text": "She says" }, { "text": "it was a joke.", "speaker": "frances" }] }
  ],
  "captions": { "words": 2 }
}
```

- Whatever no character says is the narrator's. `cast.narrator` sets the narrator's voice, speed or pitch.
- `quote`: who says what's between quotes; the narrator says the rest of the line. A name, or a list with
  one per quote. `speaker`: who says the whole line. `parts`: any other way of sharing it.
- A member is a voice, or `{ voice, speed?, pitch?, tone? }`. Without `speed` it follows the narrator's pace.
  `pitch` is in semitones, -4 to 4; the timbre moves with it, so past 2 it sounds unnatural.
- `turn_ms` (160): least silence when another voice starts. Every stretch is leveled to the same LUFS and
  the answer gives each speaker's.
- `tracks: "speakers"`: one track and file per character, in step; by default one for everyone.
  Captions, word times and lines are the same either way.
- `engine` in a member mixes services: the narrator from ElevenLabs and the characters from the free
  voices. A local voice's id (`bf_emma`) is local on its own. A service's character never follows
  `pace` (it would be paid again): give it `speed`.
- Give a character only words that are a quote in the script. A summary said in a character's voice
  passes for what that person really said.

It answers with the clip, the asset, the length, the real pace in words per second, the loudness,
each line's start and end (seconds and composition frames) and every word's start:

```
Added voice clip voice-k3j2 (asset asset-…, media/voice.wav): 12 lines, 41.82 s, 3.68 words/s at speed 1.15, -16 LUFS, peak -1.5 dB, local voice am_fenrir.
Lines (composition frames at 30 fps):
1. 0–71 (0.00–2.37 s) This man found a lottery ticket in the trash.
…
Words (line: start in seconds from the narration's start):
1: 0.00 This, 0.17 man, 0.41 found, …
```

Scenes are placed from those frames: line 2 starts at frame 74, so does its scene.

## What it costs (Cartesia and ElevenLabs)

Nothing is paid without the user's yes. A call with paid lines that aren't in the cache answers with
the plan, and makes nothing: characters, about how many credits, the ones left, the account's plan,
and what stops or affects it. Then the same call with `max_credits` (what the user agreed to) makes it.

- It says each model, its characters and credits, and whether that price is the account's own or the
  public list's. A model whose price isn't known isn't made.
- ElevenLabs doesn't tell a personal key's own credit limit, so the plan only warns about it. If the key
  runs out halfway, the pieces made are kept and the error says how many; asking again pays the rest.
- It can't be made: not enough credits, a library voice on the Free plan, a voice outside the plan, or
  one already taken out of the library.
- Warnings: the Free plan isn't for videos that earn money (`non_commercial: true` when it won't), a
  voice that will be taken away and when, its owner's notice, and a voice that multiplies credits.
- A redo, another take or another voice asks again: the agreement is for one call. Lines already made
  are never paid twice, and the same line has the same `seed` and the lines around it.
- It never falls back to a free voice by itself. That changes the channel's voice, so the user decides.

ElevenLabs uses `eleven_multilingual_v2` by default, in 24 kHz PCM (the best raw format of Starter).
`model: "eleven_v4"` goes through Text to Dialogue, which has no speed, style or speaker boost: there
`tone` sends `stability`, `similarity` and `clone_strength`. Tried with a real key on 2026-12-04: three
lines with `[laughing]`, `[whispers]` and `[excited]`, 149 characters for 149 credits, 8.7 s.

The key: Settings > Voice, kept in the system's secret store. Permissions it needs on ElevenLabs:
`text_to_speech` and `voices_read`; `user_read` and `models_read` to know the credits; and
`add_voice_from_voice_library` (or `voices_write`) only to add voices; `sound_generation` for the sound
effects (`sfx`), which are recorded once into the user's library (`sound_library`).

## Redo a line

```json
{ "clip_id": "voice-k3j2", "redo": [{ "line": 4, "text": "And nobody believed him." }] }
```

Only that line is generated (and paid for). The others come from Nyxs' cache, the clip and its
captions are replaced in one undo step, and the answer says how many frames each later line moved.
The local voice always says the same text the same way: change the text, `speed` or
`pronunciations`. A service gives a new take.

A line redone with a new text is cut at its quotes as before; `speaker`, `quote` and `parts` change who
says it. To give a character another voice, pass `cast` with `clip_id`: only its lines are made again.

```json
{ "clip_id": "voice-k3j2", "cast": { "frances": "bf_emma" } }
```

## Captions later

```json
{ "clip_id": "voice-k3j2", "captions": { "words": 1 } }
```

Captions clips now have `maxWords`: how many words each caption shows (1 to 3 for shorts).

## `voices`

The catalog. `{ engine?, query?, gender?, language? }` lists voices with their ids, accent, authors'
grade, measured pitch (Hz and how far it moves), and what the user decided: approved (with what for),
vetoed or not heard. Vetoed voices are never offered, and `voice` refuses them. It also says which
services have a key. It spends no credits.

With `library: true` it searches ElevenLabs' public library by name or description (needs its key): the 5
best, the exact name and the language asked (English by default) first. With an ElevenLabs key it also
says which voices the account's plan can use.

## `voice_add`

`{ voice, query? }` adds a library voice to the user's own voices, only when they ask for it, from its
id or a link they paste. A share link says whose it is; for the others pass the voice's name as
`query`. It answers with the id to use, which can be another one.

## `voice_mark`

`{ voice, status: "approved" | "vetoed" | "unheard", note?, engine? }` keeps the user's word on a voice
they heard, for every project (`~/.nyxs/voice-engine/choices.json`). Only what the user said.

## Errors

No key, rejected key, missing permission, no credit, plan without that voice, unknown or removed
voice, too many requests, an answer cut halfway, no internet: each says which and what to do. Stopping the turn cancels the job; lines already made stay
in the cache, so running it again doesn't pay for them twice.
