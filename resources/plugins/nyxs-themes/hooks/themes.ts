import { sakuraDriftSvg } from './scenes/sakura-drift'

/** One of Nyxs' themes: what the list says, the glass over the scene, the kind of window it's made for, and its scene. */
export type NyxsTheme = {
  id: string
  title: string
  blurb: string
  window: 'light' | 'dark'
  glass: { blur: number; tint: string; opacity: number }
  scene: () => string
}

export const THEMES: readonly NyxsTheme[] = [
  {
    id: 'sakura-drift',
    title: 'Sakura Drift',
    blurb: 'Cherry boughs on washi paper, petals drifting down and turning as they fall.',
    window: 'light',
    glass: { blur: 12, tint: '#fbf1f3', opacity: 0.55 },
    scene: sakuraDriftSvg,
  },
]

const keyOf = (name: string) => name.trim().toLowerCase().replace(/[\s_]+/g, '-')

/** The theme a name points at: its id or its title, in any case, spaces or hyphens alike. */
export function themeNamed(name: string): NyxsTheme | undefined {
  const key = keyOf(name)
  return THEMES.find(t => t.id === key || keyOf(t.title) === key)
}

/** How many letters to add, drop or change to turn one word into the other. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i += 1) {
    const prev = row
    row = [i]
    for (let j = 1; j <= b.length; j += 1) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
  }
  return row[b.length]
}

/**
 * The one theme a mistyped name most likely meant: the start of an id (four letters or more), or an id two typos away
 * at most, such as "sakura-drif" or "sakura". Nothing when no theme, or more than one, is that close.
 */
export function themeMeant(name: string): NyxsTheme | undefined {
  const key = keyOf(name)
  if (key.length < 4) return undefined
  const close = THEMES.filter(t => t.id.startsWith(key) || distance(key, t.id) <= 2)
  return close.length === 1 ? close[0] : undefined
}
