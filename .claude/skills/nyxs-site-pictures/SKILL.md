---
name: nyxs-site-pictures
description: Keep the pictures of the app on nyxs.dev (landing hero and rows, docs figures, blog covers, changelog figures, all drawn in code) identical to the app. Use whenever a change in src/ alters anything a user sees - a component's layout, size, spacing or colour, a label or its translation in src/locales, an icon, a button, menu item, setting, view or panel added, renamed, moved or removed - and when the user says a picture of the site or docs looks old. The site's copy is updated in the same task as the app change.
---

# The site draws the app: keep every picture in step

nyxs.dev (`E:\nyxs-backend\landing`) shows the app in about 70 pictures, each the app's real
markup rebuilt in HTML with its texts, icons and colours, in ten languages. When the app changes
and they don't, the site shows a product that no longer exists. That happened with the sidebar,
the composer and the account button in the landing hero.

**Rule: a visible change in `src/` isn't finished until every picture that shows it matches.**
Do it in the same task. If you can't (no access to the site repo, or the user says not now), say
so in your final message and list the pictures that are now out of date.

## 1. Find every picture that shows what you changed

Search the site's picture sources for the strings, icon names and class names of the component
you touched: its old texts (from `src/locales/en-US.ts`), the lucide icons it uses, and its
distinctive words.

```bash
cd /e/nyxs-backend/landing
grep -rln --include=*.html --include=*.css --include=*.mjs --include=*.cjs \
  -e "Old label" -e "icon-name" \
  index.html docs/_src/mocks blog/_src scripts/changelog css/shots.css css/mockups.css
```

Where the pictures live:

| Picture | Markup | Styles |
|---|---|---|
| Landing hero: the whole window, a live demo | `index.html`, `#app-frame` (+ `js/app-demo.js`, `SESSIONS`) | `css/mockups.css`, `css/app-demo.css` |
| Landing feature rows | `index.html`, `.rows` (copied from docs mocks) | `css/shots.css` (written by `scripts/landing/copy-shots.cjs`) |
| Docs figures | `docs/_src/mocks/<name>.html` | `docs/_src/mocks/<name>.css` |
| Docs home | copies the hero (`landingApp()` in `docs/_src/build.mjs`) | same as the hero |
| Blog covers and figures | `blog/_src/covers/`, figures inside posts | `css/blog-shots.css`, `css/blog/<post>.css` |
| Changelog figures | `scripts/changelog/figures.mjs` | `css/changelog.css` |

Parts of the app that appear most often, and where. Check the list with the search above, since
pictures get added:

- **Sidebar** (session list, its menu items, projects, account button): landing hero,
  docs `overview-window`, `sessions-menu`, `projects-page`, `projects-new`, `routines-panel`.
- **Title bar and view buttons**: hero, `views-titlebar`, `views-layout`, `overview-window`,
  `concepts-views`.
- **Composer** (input, mode, model, effort, context meter, git bar): hero, `chat-composer`,
  `quickstart-modes`, `permission-modes-card`, `worktrees-composer`, `context-meter`, `git-bar`,
  `models-selector`.
- **Messages and tool steps**: hero, `agent-live`, `agent-trace`, `quickstart-edited`,
  `chat-selection`, `planning-*`, `undo-*`.
- **Settings and Customize**: `settings-general`, `changes-settings`, `cloud-settings`,
  `computer-use-setting`, `models-api-key`, `plugins-*`, `skills-install`, `mcp-add-connector`.
- **Views** (browser, terminal, files, changes, video, music): `browser-*`, `terminal-*`,
  `files-*`, `changes-header`, `video-editor`, `music-player`, and the hero's panes.

## 2. Update each copy from the app's code

Follow the `nyxs-landing` skill in the site repo (`E:\nyxs-backend\.claude\skills\nyxs-landing\SKILL.md`,
section "Pictures of the app"). In short:

1. Copy from the component itself: sizes (Tailwind → px), spacing, texts, lucide icons, colours
   (`--a-*` tokens). Never from a screenshot or from memory.
2. Docs mock first, then its landing copy: from `landing/`,
   `node scripts/landing/copy-shots.cjs docs/_src/mocks <out dir>` writes `shots.css` (copy it
   over `css/shots.css`) and `shots.json` (each figure's tagged HTML, to paste into its `.rows`
   entry, and its new `shot.*` strings for the ten locales); the figures it copies are listed at
   its top. Then the hero and any blog or changelog figure that shows the same part.
3. Texts in every language with the app's own translations:
   `node landing/docs/_src/i18n.mjs ui es "Label"` (docs), the `shot.*` / `demo.*` / `win.*` keys
   in `landing/locales/*.json` (landing).
4. New icons: landing sprite (`scripts/landing/app-icons.cjs`); the docs build adds its own.
5. Light and dark: every picture dark all the way through in the dark theme.

Something removed from the app is removed from the pictures too. Something renamed is renamed in
the picture and in the docs text that names it.

## 3. Rebuild, check, show

From `E:\nyxs-backend` (all generators, since several copy the same markup):

```bash
node landing/scripts/build-landing.mjs        # the landing in each language
node landing/docs/_src/build.mjs --check
node landing/blog/_src/build.mjs
node landing/scripts/build-changelog.mjs
node landing/scripts/build-sitemap.mjs --check
```

Then serve `landing/` (`python -m http.server <port>`) and look at each picture you touched,
next to the app, in light and dark: same texts, icons, order and proportions. Show the user the
before and after. Commit only the site paths you changed; pushing deploys nyxs.dev, so ask
first, and purge Cloudflare's cache afterwards (Caching → Configuration → Purge everything).
