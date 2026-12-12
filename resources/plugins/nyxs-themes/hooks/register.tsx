import type { Register } from 'claude-code'
import { THEMES, themeMeant, themeNamed, type NyxsTheme } from './themes'

// Nyxs' own themes, offered through the theme-examples plugin's /custom-theme so there is one place to pick a look.
// Nyxs loads this mod before the others, so it hears the command first: a name of its own it applies itself, after
// asking theme-examples to forget its choice ("off"), so that at the next session start only one of the two shows a
// theme; anything else it passes on, forgetting its own choice when another theme is applied or "off" is asked.
// theme-examples' card lists ours too: Nyxs hands it over drawn (ThemeCard) and this mod adds its rows, in either
// window's group, and hears the picks of the others, so that its own choice gives way to them there as well.

const COMMAND = 'custom-theme'
const PLUGIN = 'nyxs-themes'
/** How long a look on trial stays, as theme-examples' own. */
const PREVIEW_MS = 20_000

/** The choice being changed by the command: a theme cleared meanwhile is part of it, not one to bring ours back over. */
let choosing = 0

// The hooks' `$`, as the helpers below take it (the engine's own type isn't exported by name).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Engine = any

/** Where a choice is kept: the project's (its folder) or the session's own. */
async function keys($: Engine): Promise<{ project: string; session: string }> {
  const root = (await $.session.root().catch(() => null)) ?? (await $.session.cwd().catch(() => ''))
  const id = await $.session.id().catch(() => '')
  return { project: `project:${root}`, session: `session:${id}` }
}

async function chosen($: Engine): Promise<NyxsTheme | undefined> {
  const k = await keys($)
  const own = await $.store.get(k.session)
  const name = typeof own === 'string' ? own : await $.store.get(k.project)
  return typeof name === 'string' ? themeNamed(name) : undefined
}

async function forget($: Engine, scope: 'project' | 'session' | 'both'): Promise<void> {
  const k = await keys($)
  if (scope !== 'session') await $.store.delete(k.project)
  if (scope !== 'project') await $.store.delete(k.session)
}

function lookOf(theme: NyxsTheme) {
  return {
    backdrop: { scene: theme.id, glass: theme.glass },
    overrideColorScheme: theme.window,
    ...(theme.colors ? { colors: { v: 1, label: theme.title, inputs: { [theme.window]: theme.colors } } } : {}),
  }
}

const show = ($: Engine, theme: NyxsTheme): Promise<unknown> => $.theme.set(lookOf(theme))

/** Where a theme's twin is, for the answers that name it: " (for dark windows: sakura-drift-night)". */
function twinNote(theme: NyxsTheme): string {
  const twin = THEMES.find(t => t.id === theme.twin)
  return twin ? ` (for ${twin.window} windows: ${twin.id})` : ''
}

/** What follows the command, read as theme-examples reads it: a name, and "session" as the last word for this session only. */
function parse(args: string): { name: string; session: boolean } {
  const words = args.trim().split(/\s+/).filter(Boolean)
  const session = words.length > 1 && words[words.length - 1].toLowerCase() === 'session'
  return { name: (session ? words.slice(0, -1) : words).join(' '), session }
}

/** Applies one of ours: theme-examples forgets its own choice for the same scope, then this theme takes the window. */
async function apply($: Engine, e: Engine, next: Engine, theme: NyxsTheme, session: boolean) {
  await next({ ...e, args: session ? 'off session' : 'off' })
  const k = await keys($)
  await $.store.set(session ? k.session : k.project, theme.id)
  if (!session) await $.store.delete(k.session)
  await show($, theme)
  return {
    text: `${theme.title} applied to ${session ? 'this session' : 'this project'} (${theme.window} window)${twinNote(theme)}. /${COMMAND} off clears it.`,
  }
}

const listLines = () =>
  `\n\nFrom Nyxs:\n${THEMES.map(t => `- ${t.id}: ${t.title} (${t.window} window). ${t.blurb}${twinNote(t)}`).join('\n')}`

/** What a name after /custom-theme does: one of ours is applied; any other goes on to theme-examples, and ours gives way to it. */
async function run($: Engine, e: Engine, next: Engine, name: string, session: boolean, theme: NyxsTheme | undefined) {
  if (theme) return apply($, e, next, theme, session)
  const answer = await next(e)
  const text = typeof answer?.text === 'string' ? answer.text : ''
  if (/^No theme named/i.test(text)) {
    // Not a name theme-examples knows either: a near miss of one of ours ("sakura-drif") is taken as meant, and
    // otherwise the error names ours too, since its own hint counts only theme-examples' themes.
    const meant = themeMeant(name)
    if (meant) return apply($, e, next, meant, session)
    return { ...answer, text: `${text} Nyxs adds: ${THEMES.map(t => t.id).join(', ')}.` }
  }
  // Another theme, or off: this mod's choice gives way to it.
  await forget($, session ? 'session' : 'both')
  return answer
}

// A drawn element as the engine hands it: its name, its props (a handler is an opaque mark) and what it holds.
type Drawn = { $el: string; props: Record<string, unknown>; children: (Drawn | string)[] }

const isDrawn = (node: unknown): node is Drawn => typeof node === 'object' && node !== null && typeof (node as Drawn).$el === 'string'
const textOf = (node: Drawn | string): string => (typeof node === 'string' ? node : node.children.map(textOf).join(''))

/** The first element in the drawing that `is` says yes to. */
function findDrawn(node: Drawn | string, is: (node: Drawn) => boolean): Drawn | undefined {
  if (!isDrawn(node)) return undefined
  if (is(node)) return node
  for (const child of node.children) {
    const found = findDrawn(child, is)
    if (found) return found
  }
  return undefined
}

/** Runs /custom-theme as if typed, so the card and the command choose a theme the same way. */
async function choose($: Engine, args: string): Promise<void> {
  const said = await $.command.run(COMMAND, args)
  if (/^(No theme|Theme could not|.* could not be)/i.test(String(said))) $.ui.toast(String(said))
}

/** One of our themes as a row of the card, drawn as the card draws its own. */
function cardRow($: Engine, theme: NyxsTheme, state: { applied: 'project' | 'session' | undefined; isPreviewing: boolean }, close: unknown) {
  const { Box, Text, Button } = $.ui.resolve()
  const twin = THEMES.find(t => t.id === theme.twin)
  const { applied } = state
  return (
    <Box key={`theme-${theme.id}`} flexDirection="column" gap="xs">
      <Box flexDirection="row" flexWrap="wrap" justifyContent="space-between" columnGap="md" rowGap="xs">
        <Text bold={applied !== undefined}>
          {applied ? '✓ ' : ''}
          {theme.title}
        </Text>
        <Box flexDirection="row" gap={1}>
          <Button key={`apply-${theme.id}`} label={applied === 'project' ? 'Applied' : 'Apply'} onPress={() => choose($, theme.id)} alsoPress={close} />
          <Button
            key={`session-${theme.id}`}
            label={applied === 'session' ? '✓ This session' : 'This session'}
            onPress={() => choose($, `${theme.id} session`)}
            alsoPress={close}
          />
          <Button
            key={`preview-${theme.id}`}
            label={state.isPreviewing ? 'Previewing' : 'Preview'}
            onPress={() => $.theme.preview(lookOf(theme), PREVIEW_MS)}
          />
        </Box>
      </Box>
      <Text dimColor>{theme.blurb}</Text>
      {twin ? <Text key={`twin-${theme.id}`} dimColor>{`For ${twin.window} windows: ${twin.title}`}</Text> : null}
    </Box>
  )
}

/**
 * theme-examples' card with our themes at the top of the group each belongs to. Its own buttons stay its own; those
 * that change the choice also make ours give way, and "No theme" goes through the command, which clears both.
 */
async function withOurThemes($: Engine, card: Drawn, showing: { plugin?: string; scene?: string } | null, isPreview: boolean) {
  const close = findDrawn(card, n => n.$el === 'Button' && n.props.role === 'dismiss')?.props.onPress
  const mine = await chosen($)
  const own = await $.store.get((await keys($)).session)
  const shown = showing?.plugin === PLUGIN ? showing.scene : undefined
  // Over our chosen theme, one of theirs only on trial: closing the card brings ours back, without the rest of its seconds.
  const says = (label: RegExp) => findDrawn(card, n => n.$el === 'Button' && label.test(String(n.props.label)))
  const back = mine && shown === undefined && says(/^Previewing$/) && !says(/^(Applied|✓ This session)$/) ? mine : undefined
  const isGroup = (node: Drawn, window: string) =>
    node.$el === 'Box' && node.children.some(c => isDrawn(c) && c.$el === 'Text' && textOf(c) === `For ${window} windows`)

  const walk = (node: Drawn | string): Drawn | string => {
    if (!isDrawn(node)) return node
    const key = String(node.props.key ?? '')
    if (node.$el === 'Button' && node.props.onPress) {
      if (key === 'off') return { ...node, props: { ...node.props, onPress: () => choose($, 'off'), alsoPress: close } }
      if (node.props.role === 'dismiss') {
        const onPress = () => (back ? show($, back) : $.theme.preview(null))
        return { ...node, props: { ...node.props, onPress, alsoPress: node.props.onPress } }
      }
      const scope = key.startsWith('apply-') ? 'both' : key.startsWith('session-') ? 'session' : undefined
      if (scope) return { ...node, props: { ...node.props, onPress: () => forget($, scope), alsoPress: node.props.onPress } }
      return node
    }
    const children = node.children.map(walk)
    for (const window of ['light', 'dark'] as const) {
      if (!isGroup(node, window)) continue
      const rows = THEMES.filter(t => t.window === window).map(t => {
        const applied = mine?.id === t.id && shown === t.id && !isPreview ? (typeof own === 'string' ? ('session' as const) : ('project' as const)) : undefined
        return cardRow($, t, { applied, isPreviewing: isPreview && shown === t.id }, close) as unknown as Drawn
      })
      const head = node.children.findIndex(c => isDrawn(c) && textOf(c) === `For ${window} windows`)
      children.splice(head + 1, 0, ...rows)
    }
    return { ...node, children }
  }
  return walk(card)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const theme = await chosen($).catch(() => undefined)
    if (theme) await show($, theme)
    return next(e)
  })

  on('command.run', { command: COMMAND }, async ($, e, next) => {
    const { name, session } = parse(String(e.args ?? ''))
    const lower = name.toLowerCase()
    if (lower === 'list') {
      const answer = await next(e)
      const text = typeof answer?.text === 'string' ? answer.text : ''
      return { ...answer, text: text + listLines() }
    }
    const theme = name ? themeNamed(name) : undefined
    if (!name) return next(e)
    choosing += 1
    try {
      return await run($, e, next, name, session, theme)
    } finally {
      choosing -= 1
    }
  })

  // theme-examples cleared the window (a look of its own that ended, say) while our theme is the one chosen: it comes back.
  on('theme.cleared' as never, async ($: Engine, e: Engine, next: Engine) => {
    const theme = choosing ? undefined : await chosen($)
    if (theme && !choosing) await show($, theme)
    return next(e)
  })

  on('ui.render', { component: 'ThemeCard' as never }, async ($: Engine, e: Engine, next: Engine) => {
    const card = e.props?.tree
    return isDrawn(card) ? withOurThemes($, card, e.props.showing ?? null, !!e.props.isPreview) : next(e)
  })

  on('ui.render', { component: 'Backdrop' }, ($, e, next) => {
    if (e.props?.plugin !== PLUGIN) return next(e)
    const theme = themeNamed(String(e.props.scene ?? e.props.id ?? ''))
    if (!theme) return next(e)
    const { Svg } = $.ui.resolve(e)
    return <Svg source={theme.scene()} alt={`${theme.title}: ${theme.blurb}`} />
  })
}
