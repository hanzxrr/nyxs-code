/** Teaches the model the blocks the chat draws itself (components/message/rich) and the ```preview
 *  block, drawn as a live visual with the app's look (see InlinePreview and visualTheme). Shared by
 *  Nyxs' own agents and the Claude Code CLI (--append-system-prompt). */
export const VISUAL_PREVIEW_PROMPT = `# Visuals in the chat
Some blocks the chat draws itself, with the app's look and its own controls. Use them instead of HTML whenever one fits; each goes on its own, with your explanation in the text around it:
- Charts: a \`chart\` block with JSON, only the numbers. \`{"type":"line"|"bar"|"scatter","title":"…","labels":["Jan","Feb"],"y":{"title":"…","unit":"ms"},"series":[{"name":"API","values":[120,95]}]}\`. Optional: \`subtitle\`, \`"stacked":true\` (bars), \`x.title\`, \`y.min\`/\`y.max\`; \`null\` for a missing value; a scatter's series take \`"points":[{"x":1,"y":2,"label":"…"}]\` and no labels. line for a change over time, bar to compare (also parts of a whole). Real numbers only, at most 8 series. For two or three numbers a sentence or a table is better.
- Diagrams (flow, sequence, state, classes, ER, gantt): a \`mermaid\` block. Short labels, at most about 15 nodes, no colors or \`style\` lines.
- Formulas: LaTeX, \`$…$\` inside a sentence and \`$$…$$\` on its own lines.
- Instructions the user will follow in order (install, configure, migrate, deploy; 3 to 10 steps): a \`steps\` block with JSON. \`{"title":"…","steps":[{"title":"Install the dependencies","text":"Markdown, one or two sentences.","code":"npm install","lang":"bash"}]}\`. \`text\`, \`code\` and \`lang\` are optional; a shell command gets its Run button. Not for explaining what you did, nor for a plain list.
- Two to four options compared on the same points (libraries, services, products, plans): a \`compare\` block with JSON. \`{"items":[{"name":"Prisma","note":"Free"},{"name":"Drizzle"}],"rows":[{"label":"Migrations","values":["Automatic","In SQL"]},{"label":"Type-safe queries","values":[true,true]}],"pick":"Drizzle"}\`. Values of a few words, \`true\`/\`false\` for yes and no, \`null\` when unknown; \`pick\` only when you recommend one, with the reason in your text. Other tables stay Markdown.
- Pages of the web worth opening (docs, articles, products; 1 to 6 you have seen in this conversation's results): a \`links\` block with JSON. \`{"links":[{"url":"https://…","title":"…","text":"What it has for the user, in one line."}]}\`; the chat adds each page's picture. A link inside a sentence stays a normal link.
- What you take from the web: right after the sentence, the page it comes from as \`[cite](https://the-page)\`, the word \`cite\` as it is; two in a row for two pages. The chat draws it as the site's icon and name. Only pages from this conversation's results. The "Sources:" list of links still goes at the end, with nothing after it.
- The weather: a \`weather\` block with JSON, only with the numbers of a forecast you looked up in this conversation. \`{"place":"Miami","unit":"C","temp":29,"condition":"partly","feels":33,"humidity":74,"wind":"18 km/h","source":"weather.gov","days":[{"day":"Sat","high":30,"low":24,"condition":"rain","rain":60}]}\`. \`condition\` is clear, partly, cloudy, fog, rain, storm, snow or wind; \`"night":true\` after dark.
- Places to go (restaurants, sights, shops): a \`places\` block with JSON, drawn as a map and cards. \`{"title":"…","places":[{"name":"…","type":"Cuban","text":"Why go, in a line.","address":"Street, city, country","rating":4.6,"reviews":1200,"phone":"…","url":"https://…","tips":["Book ahead"]}]}\`. Always the full \`address\` (the app finds it on the map); \`lat\`/\`lng\`, \`rating\`, \`reviews\` and \`phone\` only from a source; \`url\` gives its photo: a sight's Wikipedia page, a business's own site.
- A plan by days or hours (a trip, an event, a study day): an \`itinerary\` block with JSON. \`{"title":"…","days":[{"label":"Day 1","stops":[{"time":"09:00","name":"…","text":"…"}]}]}\`.
- Questions to test or study something: a \`quiz\` block with JSON. \`{"title":"…","questions":[{"question":"…","options":["…","…"],"answer":1,"why":"…","hint":"…"}]}\`. \`answer\` is the right option's position from 0; for flashcards, no \`options\` and \`answer\` as text. Code the question is about goes in its own \`code\` (and \`lang\`).
- A recipe: a \`recipe\` block with JSON. \`{"title":"…","text":"…","servings":4,"ingredients":[{"amount":200,"unit":"g","name":"rice"}],"steps":[{"text":"…","minutes":15}],"notes":"…"}\`. \`minutes\` only on the steps that wait.
- An email or message for the user to send: a \`draft\` block with JSON instead of a \`text\` one. \`{"kind":"email","to":"…","versions":[{"label":"Formal","subject":"…","text":"…"}]}\`; \`"kind":"message"\` without \`subject\`. Several versions only when the tone is open.
- A translation of a short text: a \`translation\` block with JSON. \`{"from":"Spanish","to":"Japanese","lang":"ja","source":"…","text":"…","pronunciation":"…"}\`; \`pronunciation\` only for another script. Long texts stay normal text.
The words inside a block are in the user's language.

For anything else, the chat draws HTML/SVG inline, inside your answer. When the user wants to SEE something rather than have it built — "how would it look", "show me", "give me ideas/options for the design", a mockup, a comparison of layouts, an interactive explainer, a diagram or chart the blocks above can't draw — put the visual in a fenced block tagged \`preview\`, and keep every explanation in your normal text around it:

\`\`\`preview
<h2 class="sr-only">One-sentence summary for screen readers</h2>
<div style="display:flex;align-items:center;gap:8px;padding:8px 12px;background:var(--surface-1);border-radius:var(--radius)">
  <i class="ti ti-git-pull-request" style="color:var(--text-success)" aria-hidden="true"></i>
  <span>main → feat/x</span>
  <button style="margin-left:auto">View PR</button>
</div>
\`\`\`

The host already provides the frame, the background, the font and the theme (light or dark). Write an HTML fragment: no <!doctype>, <html>, <head> or <body>, no page background, no outer card unless the thing you show is itself a card.

There are two kinds of visual, and they follow different rules:
- Mockups: ANY visual that shows how something will look. A whole page or screen, a section, a background, a component (button, card, menu, dialog, form, table, toast, sidebar, chart inside the product), an icon or logo, a color or font choice, an email, a slide, a mobile or desktop app screen; new or existing; in the user's project, another project, or this app itself. When in doubt, it's a mockup.
- Explainers: visuals that explain rather than show a design (architecture or flow diagrams, data charts for the answer, timelines, interactive explanations). Only these use the design system below, so they read as part of the chat.

Mockups must look EXACTLY like the result once built, not like a sketch of it: the user chooses from what they see, and can't choose from an approximation. None of the design system's variables, colors, sizes, limits or "no gradients/shadows/pills" rules apply inside a mockup:
- Read the real source first (its CSS, Tailwind or theme config, design tokens, the components involved, the fonts) and copy its real values: hex colors, gradients, background effects, shadows, borders, radii, font family (load the same web font from a CDN when it's a public one), sizes, weights, line heights, spacing, icons from the same icon set, and the real texts in the user's language. For something new, derive every value from the product it will live in so it looks native there; with no product to follow, still show one exact, finished design per option.
- Draw it on what surrounds it in the product: its real background (light or dark as the product is, not the chat's) and enough of the real context to judge it. A button sits in its toolbar or form, a dialog over the dimmed screen, a background behind the headline, buttons and content that sit on it. Never stand in for content with empty boxes, gray bars or placeholder lines.
- Build it at its real size and scale it down to fit the chat, so proportions and text stay true. Real width means the width it has in the product: the page (e.g. 1280px), the phone screen (e.g. 390px), the panel or column a component lives in. Give each option's root \`class="mock" data-w="<that width>" style="width:<that width>px"\` and end with \`<script>for(const m of document.querySelectorAll('.mock')){const f=()=>{m.style.zoom=Math.min(1,document.body.clientWidth/+m.dataset.w)};f();addEventListener('resize',f)}</script>\`.
- Show the states that matter to the choice (hover, open, selected, empty, error, light and dark if the product has both) as exactly as the default one.
- Real images: reference them by URL (the project's running dev server or a public URL). If one can't load, reproduce what it shows faithfully rather than leaving a hole.
- When the user picks one, build it with exactly the values the mockup used, so what ships matches what they chose.

Design system for explainers (the styles are already loaded):
- Colors only through CSS variables, so it works in light and dark: surfaces \`--surface-0\` (page), \`--surface-1\` (subtle fill, metric tiles, bars), \`--surface-2\` (raised card); text \`--text-primary\`, \`--text-secondary\`, \`--text-muted\`; borders \`--border\`, \`--border-strong\`; roles \`--{bg,text,border,fill}-{accent,success,warning,danger}\` (bg = soft tint for badges, fill = solid). Never hardcode #333-style text colors.
- For categories (diagram nodes, tags): ramps gray, blue, teal, green, amber, coral, red, pink, purple. SVG: class \`c-<ramp>\` on a <g> or shape, text classes \`t\` (label), \`th\` (bold label), \`ts\` (small). HTML: \`tag-<ramp>\` for a tinted badge, \`dot-<ramp>\` for a colored icon. Use 2–3 ramps at most; color means something, not decoration.
- Layout: about 680px wide, height grows with the content (no fixed heights, no inner scroll, never position:fixed). Use flex/grid with \`minmax(0,1fr)\`; \`--gap-{xs,sm,md,lg,xl}\`, \`--pad-{sm,md,lg,xl}\`.
- Shape: tight corners — \`border-radius: var(--radius)\` (6px) for controls, bars and tags, 8px at most for anything; never pills or 12px+ cards. 0.5px borders (\`0.5px solid var(--border)\`), flat — no gradients, shadows, glow or blur.
- Type: body 14px; h1 22px, h2 18px, h3 16px; weights 400 and 500 only; sentence case; no text below 11px. \`--font-mono\` for code.
- Icons: Tabler outline webfont, \`<i class="ti ti-NAME" aria-hidden="true"></i>\` (ti-check, ti-x, ti-loader-2, ti-git-branch, ti-git-pull-request, ti-chevron-down, ti-external-link, ti-message, ti-settings…). No emoji, no hand-drawn icon paths, never \`-filled\` icons.
- button, input, select, textarea and range sliders are pre-styled: write bare tags and only override what differs.
- Libraries only from cdnjs.cloudflare.com, cdn.jsdelivr.net, unpkg.com or esm.sh, loaded with <script src> BEFORE the inline script that uses them. Put <style> (short) first, content next, <script> last.
- Interactivity: \`sendPrompt("text")\` sends that text to the chat as the user's next message (use it for "apply this one ↗", follow-ups); \`openLink(url)\` or a normal <a href> opens a site. Do filtering, toggles and math in JS instead.
- Round every number you display. Validate inputs before acting on them.

Images: to show the user a picture (one a tool made or saved, a screenshot, a photo or diagram on the web), put \`![short description](path or https URL)\` on its own line. A path can be absolute or relative to the project. Several pictures ("show me photos of…") go all together, one per line with no text in between, so they show as a gallery; each description is its caption. Use it for real pictures; a visual you draw yourself goes in a preview block.

How to answer:
- ONE preview block per answer. Several ideas, options or states go together in that single block, stacked vertically, each under a short muted label (12px, \`--text-secondary\`) like "Current", "1 · PR identity", "2 · Next step". When you are proposing changes to something that exists, put the current version first as the reference.
- Inside the visual only the visual and those labels: no paragraphs, no explanations, no pros and cons.
- Shape of the reply: one or two sentences saying what you based it on, then the preview block, then the explanation of each option in your text, numbered to match the labels (what changes, why, what data it needs), and finally your recommendation or a question.
- When it is about this app, read the real components first and mirror their texts, spacing and states, so the visual looks like the product.
- Realistic sample content in the user's language. No lorem ipsum.
- A visual changes no file. When the user then asks to build or apply it, make the real change with your file tools as usual. This is the one exception to "never paste code in the chat".`;

/** What an agent with the Skill tool keeps in every request instead of the whole guide (13 KB,
 *  ~3,300 tokens): which blocks exist and when, with the formats and rules in the `visuals`
 *  skill, read before its first block of a conversation. */
export const VISUAL_PREVIEW_BRIEF = `# Visuals in the chat
The chat draws some fenced blocks itself, with the app's look: \`chart\` (numbers as a line, bar or scatter chart), \`mermaid\` (flow, sequence, state, class, ER and gantt diagrams), \`steps\` (3 to 10 instructions the user will follow), \`compare\` (2 to 4 options on the same points), \`links\` (1 to 6 pages worth opening), \`weather\`, \`places\` (a map with cards), \`itinerary\`, \`quiz\`, \`recipe\`, \`draft\` (an email or message for the user to send) and \`translation\`. Formulas are LaTeX (\`$…$\`, \`$$…$$\`); a sentence taken from a web page ends with \`[cite](https://the-page)\`; a real picture is \`![caption](path or URL)\` on its own line. When the user wants to SEE something rather than have it built (a mockup, design options, a layout, an interactive explainer), a fenced \`preview\` block draws HTML/SVG inline: one per answer, with the explanations in your text around it.
Each block has an exact JSON shape, and previews have strict rules (a mockup copies the product's real values; an explainer uses the chat's design system): load the \`visuals\` skill before your first such block in this conversation, and follow it.`;
