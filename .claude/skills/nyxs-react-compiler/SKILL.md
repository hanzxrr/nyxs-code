---
name: nyxs-react-compiler
description: How the React Compiler is set up in Nyxs and the bugs it causes. Use when changing vite.config.ts's plugins, when a component shows a stale value only in the built app, when reading module-level or global state during render, or when dev builds get slow or time out.
---

# The React Compiler in Nyxs

`vite.config.ts` runs `babel({ presets: [reactCompilerPreset()] })` with **`apply: "build"`**:
it memoizes components in the built app only.

## Why only in the build

In dev, Babel ran on Vite's main thread and took seconds per file (App.tsx about 16 s cold):
the dev server stopped answering, Windows dropped the window's connections
(`ERR_CONNECTION_TIMED_OUT`), Settings showed a red error screen and Plugins took seconds to open.
Don't turn it on for `serve`. `src/App.tsx` is excluded too (`exclude`), and has `"use no memo"`.

## The bug it causes: a value read once

A compiled component that reads a value from outside React during render (a module variable, a
`Map`, `localStorage`, `Date.now()`) keeps the **first** value it read: the compiler memoizes the
render as if that read were pure. It works in dev (not compiled) and breaks only in the release.

Read outside state through a subscription:

```ts
const value = useSyncExternalStore(subscribe, () => store.get(key));
```

- The snapshot function must return the same object while nothing changed (keep a cached
  snapshot and replace it on change), or React loops.
- For the time, use `useMinuteClock()` (`src/lib/time.ts`) or a ticker state, not `Date.now()`
  in render.
- Examples: `SessionRecap.tsx` (recaps map), `sessionDirectory.ts`, `ultracode.ts`,
  `claudeCodeTasks.ts` (`getClaudeCodeTasks` snapshot).

## What `npm run lint` rejects (the compiler's rules)

The lint runs the compiler's React Hooks rules on every file, dev or not:

- **An impure call reachable from render** (`performance.now()`, `Date.now()`, `Math.random()`):
  also inside a handler built during render, like a `onKey` passed to a hook. Move the work out
  of render: call it through a ref the component refreshes in an effect
  (`latest.current = { pasteSystem, … }`, then `latest.current.pasteSystem()` from the
  handler), or into a module-level function the handler calls.
- **A function used before it's declared** in the component body (a `useCallback` defined
  below the handler that calls it): reach it through `latest.current` too, or reorder.
- **Fast refresh: a `.tsx` exports only components.** A helper or a module variable exported
  from a component file (a `scrubMerges()` next to the fields that use it) fails the lint; put it
  in `src/lib/…` (`src/lib/artifacts/design/scrub.ts`) and import it from both sides.

## Opting out

A file that misbehaves under the compiler gets `"use no memo"` at the top, with a comment saying
why. Prefer fixing the read.

## Other build-time pieces

`zodSetup.ts` (imported first in `main.tsx`/`quick.tsx`) sets Zod to `jitless`, so it never
probes `eval` against the CSP. `lazyRetry` (`src/lib/lazyRetry.ts`) wraps lazy views: it retries a
failed chunk and reloads at most once a minute.
