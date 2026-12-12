import { sakuraDriftNightSvg, sakuraDriftSvg } from './scenes/sakura-drift'

/** One of Nyxs' themes: what the list says, the glass over the scene, the kind of window it's made for, and its scene. */
export type NyxsTheme = {
  id: string
  title: string
  blurb: string
  window: 'light' | 'dark'
  /** The same scene made for the other kind of window, by its id, where there is one. */
  twin?: string
  glass: { blur: number; tint: string; opacity: number }
  /** The app's surfaces and text over the scene, where its own greys would clash with it. */
  colors?: Record<string, string>
  scene: () => string
}

export const THEMES: readonly NyxsTheme[] = [
  {
    id: 'sakura-drift',
    title: 'Sakura Drift',
    blurb: 'Cherry boughs on washi paper, petals drifting down and turning as they fall.',
    window: 'light',
    twin: 'sakura-drift-night',
    glass: { blur: 12, tint: '#fbf1f3', opacity: 0.55 },
    scene: sakuraDriftSvg,
  },
  {
    id: 'sakura-drift-night',
    title: 'Sakura Drift, Night',
    blurb: 'The same cherry boughs by moonlight, petals drifting down on indigo paper.',
    window: 'dark',
    twin: 'sakura-drift',
    glass: { blur: 12, tint: '#1b1526', opacity: 0.7 },
    colors: {
      'surface-0': '#1b1526',
      'surface-1': '#241c30',
      'surface-2': '#32283f',
      'text-primary': '#f0eaf0',
      'text-secondary': '#c4b9c6',
      'text-muted': '#bab0be',
      accent: '#6ba3ee',
    },
    scene: sakuraDriftNightSvg,
  },
]

const keyOf = (name: string) => name.trim().toLowerCase().replace(/[\s_,]+/g, '-')

/** The theme a name points at: its id or its title, in any case, spaces, commas or hyphens alike. */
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
 * at most, such as "sakura-drif" or "sakura". A theme and its twin count as one, the first of them, until the name says
 * which ("sakura-drift-n"). Nothing when no theme, or more than one, is that close.
 */
export function themeMeant(name: string): NyxsTheme | undefined {
  const key = keyOf(name)
  if (key.length < 4) return undefined
  const close = THEMES.filter(t => t.id.startsWith(key) || distance(key, t.id) <= 2)
  const apart = close.filter(t => !close.some(other => other.id === t.twin && THEMES.indexOf(other) < THEMES.indexOf(t)))
  return apart.length === 1 ? apart[0] : undefined
}
