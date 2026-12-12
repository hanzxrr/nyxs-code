import type { Register } from 'claude-code'
import { THEMES, themeMeant, themeNamed, type NyxsTheme } from './themes'

// Nyxs' own themes, offered through the theme-examples plugin's /custom-theme so there is one place to pick a look.
// Nyxs loads this mod before the others, so it hears the command first: a name of its own it applies itself, after
// asking theme-examples to forget its choice ("off"), so that at the next session start only one of the two shows a
// theme; anything else it passes on, forgetting its own choice when another theme is applied or "off" is asked.
// A theme picked on theme-examples' card isn't seen here: that mod then shows its own, set after this one's.

const COMMAND = 'custom-theme'
const PLUGIN = 'nyxs-themes'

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

function show($: Engine, theme: NyxsTheme): Promise<unknown> {
  return $.theme.set({
    backdrop: { scene: theme.id, glass: theme.glass },
    overrideColorScheme: theme.window,
    ...(theme.colors ? { colors: { v: 1, label: theme.title, inputs: { [theme.window]: theme.colors } } } : {}),
  })
}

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
    if (theme) return apply($, e, next, theme, session)
    if (!name) return next(e)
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
  })

  on('ui.render', { component: 'Backdrop' }, ($, e, next) => {
    if (e.props?.plugin !== PLUGIN) return next(e)
    const theme = themeNamed(String(e.props.scene ?? e.props.id ?? ''))
    if (!theme) return next(e)
    const { Svg } = $.ui.resolve(e)
    return <Svg source={theme.scene()} alt={`${theme.title}: ${theme.blurb}`} />
  })
}
