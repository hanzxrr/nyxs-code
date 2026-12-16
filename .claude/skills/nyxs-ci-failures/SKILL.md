---
name: nyxs-ci-failures
description: How to read and fix a failing Nyxs CI or Release run on GitHub. Use when a CI or Release workflow run fails or is cancelled, before tagging a release on a red commit, or when deciding whether to re-run a job.
---

# When CI fails

`.github/workflows/ci.yml` has jobs `web` (build, vitest, lint), `e2e` (Playwright), `rust`
(fmt, clippy, tests) on three OSes and `remote`. A release is only tagged on a green commit
(see `nyxs-release`).

## Read it

```bash
gh run list --workflow CI --limit 3 --json databaseId,headSha,status,conclusion
gh run view <id> --json jobs --jq '.jobs[] | "\(.name): \(.conclusion)"'
gh run view <id> --log-failed | grep -E "✘|×|FAIL|Error:|Expected|Received" | head -40
```

Read the expected/received of the failing test before deciding anything. A failure that only
happens on CI is a real bug the faster local machine hides until you know otherwise.

## Seen before

- **`web` stops at Tests, and lint/build never ran.** Fix the test, then run `npm run lint`
  locally too: the steps after the failure are unknown.
- **Update card audit (`e2e/tests/updateCard.spec.ts`)**: "`<version> · pt-BR · 220px · slide 4 …`
  is cut". A card text is too long in one language at the narrowest sidebar: shorten that
  language's text in `src/lib/changelog.ts` (never the layout). See `nyxs-update-card`.
- **`securityBoundary.test.ts` "doesn't evaluate strings as code"**: an `eval`/`new Function` in
  `src/`. If it only runs in a webview's own page, see `nyxs-page-scripts`; otherwise remove it.
- **`securityConfig.test.ts` "never renders previews in a same-origin srcdoc iframe"**: any
  `srcDoc=` in `src/` fails it, even with `sandbox=""`. To show a piece of markup, draw it as an
  SVG picture: serialize it with `XMLSerializer` (XHTML, so `<br>` closes), wrap it in
  `<svg xmlns=… width height><foreignObject width="100%" height="100%">…</foreignObject></svg>`
  and use it as an `<img src="data:image/svg+xml;charset=utf-8,…">` (the CSP allows `data:`
  images; a picture runs no code). The design editor's drag preview does this. A real page goes
  in an iframe with a `src` on its own origin (the artifact protocol), never `srcdoc`. See
  `nyxs-webview-security` for every rule those two tests enforce.
- **`cargo fmt --check` in both Rust jobs** while clippy and the tests pass: code from other
  sessions isn't formatted. `cd src-tauri && cargo fmt` before the push (seconds, not a test).
- **A run "cancelled"**: a newer push to `main` cancelled it (concurrency). Only the newest run
  counts; don't push again just to re-run.
- **macOS job cancelled with no log** ("not acquired by Runner"): GitHub's runner capacity.

## Re-run

Re-run **only the failed jobs**: `gh run rerun <id> --failed` (with the account that has access,
see the memory notes), never the whole workflow.

## Push less

Every push to `main` starts a full CI run (paid) and cancels the one before. Batch the fixes and
push once; while a release waits for CI, keep new work in local commits unless it must ship.

Before pushing the fix, run `npm run ci:local` (`scripts/ci-local.mjs`): the same CI steps for
the areas touched, with vitest and the Linux side of Rust in Docker on Ubuntu 22.04, which is
where a failure seen only on CI usually reproduces. The pre-push hook runs it too; never skip it
with `--no-verify`. If it fails, fix it and run it again until it passes; only then push. When
the work is already pushed, it finds no changes against `origin/main`: use `--all`.
