// Sakura Drift: cherry branches on washi paper, by day for light windows and by night, under a full moon, for dark
// ones: the same drawing in two palettes. A bough reaches in from the top right corner, a
// lower one rises from the bottom left (mostly under the sidebar's glass, where it melts into a tone), and petals fall
// across the whole sheet, leaning left and turning as they go; under the chat's veil they soften to a blush.
// The boughs taper and carry the cherry's banded bark; blossoms hang in clusters on their stalks, open, half open or
// still in bud, with notched petals, stamens and a few young leaves. Every blossom is a <use> of a few shapes in
// <defs>, which keeps the picture detailed and the markup small.
// Pure string building: no DOM, no imports. Two exports: sakuraDriftSvg and sakuraDriftNightSvg.

const WIDTH = 1600
const HEIGHT = 1000

type Point = [number, number]
/** A place on a bough where a cluster grows: x, y, the way it leans (degrees, 0 is right, -90 up) and its size. */
type Node = [number, number, number, number]
/** A cluster's markup by layer, so a bough can stack all stalks under all leaves under all blossoms. */
type Cluster = { stalks: string; leaves: string; flowers: string; scales: string }

/** A gradient's colors: how far along (0 to 1) and which. */
type Stops = [number, string][]

/** What the scene is painted with: the paper, the blossoms, the wood and what falls. */
type Palette = {
  washi: Stops
  /** The glow on the paper behind the top bough, as a whole gradient named "blush". */
  blush: string
  /** The two open blossoms' petals, the bud, the leaf and the two falling petals. */
  blossomA: Stops
  blossomB: Stops
  bud: Stops
  leaf: Stops
  fallA: Stops
  fallB: Stops
  petalVein: string
  stamen: string
  anther: string
  heart: string
  pistil: string
  calyx: string
  budShine: string
  budScale: string
  leafVein: string
  /** Bark, its lit rim and its bands. */
  wood: [string, string, string]
  knot: string
  stalk: string
  farWood: string
  farOpacity: string
  /** How solid the falling petals are: the least, and how much more at most. */
  fall: [number, number]
  /** What hangs behind the boughs, over the paper. */
  sky: () => string
}

const DAY: Palette = {
  washi: [[0, '#fdf7f2'], [0.6, '#faefea'], [1, '#f6e6e3']],
  blush: '<radialGradient id="blush" cx=".9" cy=".12" r=".5"><stop offset="0" stop-color="#fbd9e2" stop-opacity=".9"/><stop offset="1" stop-color="#fbd9e2" stop-opacity="0"/></radialGradient>',
  blossomA: [[0, '#e37a97'], [0.3, '#f4aac0'], [0.75, '#f9cdd9'], [1, '#fde9ef']],
  blossomB: [[0, '#ea8ca6'], [0.35, '#f8c3d1'], [0.8, '#fde4eb'], [1, '#fff6f8']],
  bud: [[0, '#e2768f'], [1, '#f6b9c9']],
  leaf: [[0, '#8b9b55'], [0.6, '#a38c5a'], [1, '#b8735e']],
  fallA: [[0, '#fde4eb'], [1, '#f1a3b9']],
  fallB: [[0, '#fbd2dd'], [1, '#ea8ea8']],
  petalVein: '#d26d89',
  stamen: '#e27c97',
  anther: '#e3ad4f',
  heart: '#d55c7c',
  pistil: '#c9d38a',
  calyx: '#a4524c',
  budShine: '#fbd6e0',
  budScale: '#9a4b45',
  leafVein: '#6f6a3e',
  wood: ['#4c302a', '#86604f', '#33201c'],
  knot: '#6b463b',
  stalk: '#86744a',
  farWood: '#b79a94',
  farOpacity: '.3',
  fall: [0.7, 0.28],
  sky: () => '',
}

/** The same boughs by moonlight on indigo paper: deeper pinks, plum bark, the moon behind the top bough. */
const NIGHT: Palette = {
  washi: [[0, '#141220'], [0.55, '#1b1628'], [1, '#251a2c']],
  blush: '<radialGradient id="blush" gradientUnits="userSpaceOnUse" cx="1512" cy="196" r="620"><stop offset="0" stop-color="#c58aa8" stop-opacity=".42"/><stop offset=".35" stop-color="#7d5578" stop-opacity=".22"/><stop offset="1" stop-color="#4a3358" stop-opacity="0"/></radialGradient>',
  blossomA: [[0, '#8f3f63'], [0.3, '#bf6a8d'], [0.75, '#dc9bb3'], [1, '#efc6d3']],
  blossomB: [[0, '#a14d70'], [0.35, '#d08ca8'], [0.8, '#e9bccb'], [1, '#f7dfe6']],
  bud: [[0, '#97405f'], [1, '#d98ea9']],
  leaf: [[0, '#4f5c40'], [0.6, '#665645'], [1, '#7d4a4c']],
  fallA: [[0, '#f1c7d5'], [1, '#b9658a']],
  fallB: [[0, '#e2a6bc'], [1, '#a0527a']],
  petalVein: '#8a3f60',
  stamen: '#b45a7f',
  anther: '#e8c078',
  heart: '#7d2f52',
  pistil: '#a9b273',
  calyx: '#6b3540',
  budShine: '#efc2d0',
  budScale: '#63323b',
  leafVein: '#33382a',
  wood: ['#3a2732', '#8d7086', '#1a1119'],
  knot: '#523845',
  stalk: '#6d6350',
  farWood: '#6f5a78',
  farOpacity: '.34',
  fall: [0.55, 0.3],
  sky: () => stars() + MOON,
}

const stops = (colors: Stops) =>
  colors.map(([at, color]) => `<stop offset="${String(at).replace(/^0\./, '.')}" stop-color="${color}"/>`).join('')

/** A fixed sequence of numbers in [0, 1): the scene is the same picture every time it is built. */
function sequence(seed: number): () => number {
  let state = seed
  return () => {
    state = (state * 16807) % 2147483647
    return state / 2147483647
  }
}

const fixed = (value: number, digits = 1) => value.toFixed(digits)
const between = (next: () => number, low: number, high: number) => low + next() * (high - low)

/** The full moon with its faint seas, where the top bough crosses it; the chat's column ends before it on a wide window. */
const MOON = `<radialGradient id="moon" cx=".42" cy=".4" r=".62"><stop offset="0" stop-color="#fdf1ea"/><stop offset=".7" stop-color="#f3dcda"/><stop offset="1" stop-color="#e2bfc8"/></radialGradient><circle cx="1512" cy="196" r="78" fill="url(#moon)" opacity=".92"/><g fill="#d9b3c0" opacity=".22"><ellipse cx="1490" cy="174" rx="20" ry="15"/><ellipse cx="1532" cy="216" rx="24" ry="17"/><ellipse cx="1526" cy="162" rx="9" ry="7"/></g>`

/** A few faint stars. They have a sequence of their own, so the boughs and petals stay where they are by day. */
function stars(): string {
  const next = sequence(71)
  let markup = ''
  for (let i = 0; i < 70; i += 1) {
    const x = fixed(next() * WIDTH, 0)
    const y = fixed(next() * HEIGHT * 0.8, 0)
    markup += `<circle cx="${x}" cy="${y}" r="${fixed(0.5 + next() * 0.8)}" opacity="${fixed(0.14 + next() * 0.34, 2)}"/>`
  }
  return `<g fill="#e9d9ea">${markup}</g>`
}

/** One petal, notched at the tip like a cherry's, with faint veins; its fill comes from the <use> that draws it. */
const petal = (ink: Palette) => `<g id="pt"><path d="M0 0C-7 -4 -11.5 -12 -8.8 -18.2C-6.8 -21.8 -2.8 -21.8 0 -18.4C2.8 -21.8 6.8 -21.8 8.8 -18.2C11.5 -12 7 -4 0 0Z"/><path d="M0 -3V-16.5M0 -5Q-3.4 -10 -4.8 -15.6M0 -5Q3.4 -10 4.8 -15.6" fill="none" stroke="${ink.petalVein}" stroke-width=".5" opacity=".32"/></g>`

/** The ring of stamens in an open blossom: pink filaments, golden anthers. */
function stamens(ink: Palette, next: () => number): string {
  let lines = ''
  let tips = ''
  for (let i = 0; i < 18; i += 1) {
    const angle = ((i * 20 + between(next, -6, 6)) * Math.PI) / 180
    const reach = between(next, 5.5, 8.6)
    const x = fixed(Math.cos(angle) * reach)
    const y = fixed(Math.sin(angle) * reach)
    lines += `M0 0L${x} ${y}`
    tips += `<circle cx="${x}" cy="${y}" r=".95"/>`
  }
  return `<path d="${lines}" stroke="${ink.stamen}" stroke-width=".55"/><g fill="${ink.anther}">${tips}</g>`
}

/** An open blossom: five petals in one of the two pinks, stamens, and the green eye of the pistil. */
function openBlossom(ink: Palette, id: string, fill: string, next: () => number): string {
  let ring = ''
  for (let k = 0; k < 5; k += 1) ring += `<use href="#pt"${k ? ` transform="rotate(${k * 72 + Math.round(between(next, -4, 4))})"` : ''}/>`
  return `<g id="${id}"><g fill="url(#${fill})">${ring}</g><circle r="3.4" fill="${ink.heart}" opacity=".55"/>${stamens(ink, next)}<circle r="1.5" fill="${ink.pistil}"/></g>`
}

/** Shapes the blossoms are drawn from: petal, two open blossoms, a half open one, a bud, a young leaf, and gradients. */
function defs(ink: Palette, next: () => number): string {
  return `<defs>
<linearGradient id="washi" x1="0" y1="0" x2="1" y2="1">${stops(ink.washi)}</linearGradient>
${ink.blush}
<radialGradient id="pa" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="21">${stops(ink.blossomA)}</radialGradient>
<radialGradient id="pb" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="21">${stops(ink.blossomB)}</radialGradient>
<linearGradient id="bd" x1="0" y1="1" x2="0" y2="0">${stops(ink.bud)}</linearGradient>
<linearGradient id="lf" x1="0" y1="1" x2="0" y2="0">${stops(ink.leaf)}</linearGradient>
<linearGradient id="pf" x1="0" y1="0" x2="0" y2="1">${stops(ink.fallA)}</linearGradient>
<linearGradient id="pg" x1="0" y1="0" x2="0" y2="1">${stops(ink.fallB)}</linearGradient>
${petal(ink)}
${openBlossom(ink, 'fa', 'pa', next)}
${openBlossom(ink, 'fb', 'pb', next)}
<g id="fh"><path d="M-5.5 1.5C-4.5 7 4.5 7 5.5 1.5L3 -1.5 0 1 -3 -1.5Z" fill="${ink.calyx}"/><path d="M0 1C-6 -3 -7 -12 0 -18C7 -12 6 -3 0 1Z" fill="url(#pa)"/><path d="M-1 -12L-2.5 -21M1 -12L2.5 -21M0 -12V-22" stroke="${ink.stamen}" stroke-width=".55"/><g fill="${ink.anther}"><circle cx="-2.5" cy="-21" r=".9"/><circle cx="2.5" cy="-21" r=".9"/><circle cy="-22" r=".9"/></g><path d="M0 1.5C-9 0 -13.5 -9 -10 -16C-8 -14.5 -6.5 -15.5 -5.5 -13.8C-3.5 -9 -2 -4 0 1.5Z" fill="url(#pb)"/><path d="M0 1.5C9 0 13.5 -9 10 -16C8 -14.5 6.5 -15.5 5.5 -13.8C3.5 -9 2 -4 0 1.5Z" fill="url(#pb)"/></g>
<g id="bu"><path d="M0 0C-5.5 -4 -5.5 -12.5 0 -18C5.5 -12.5 5.5 -4 0 0Z" fill="url(#bd)"/><path d="M-1 -2C-4 -6 -3.5 -11.5 0 -15.5" stroke="${ink.budShine}" stroke-width=".9" fill="none"/><path d="M-4.6 -1C-3 3 3 3 4.6 -1L2.2 -5 0 -1.5 -2.2 -5Z" fill="${ink.budScale}"/></g>
<g id="le"><path d="M0 0C5.5 -5 6.5 -16 0 -27C-6.5 -16 -5.5 -5 0 0Z" fill="url(#lf)"/><path d="M0 -1V-24M0 -8L3 -12M0 -8L-3 -12M0 -15L2.6 -18.5M0 -15L-2.6 -18.5" stroke="${ink.leafVein}" stroke-width=".5" fill="none" opacity=".6"/></g>
</defs>`
}

/**
 * A tapering limb through the given points: a smooth curve cut into segments whose width shrinks from `from` to `to`,
 * drawn as dark bark, a light rim on the side facing the top left, and the horizontal bands of a cherry's bark.
 */
function limb(points: Point[], from: number, to: number): [string, string, string] {
  let bark = ''
  let rim = ''
  let bands = ''
  const last = points.length - 1
  for (let i = 0; i < last; i += 1) {
    const [p0, p1, p2, p3] = [points[Math.max(0, i - 1)], points[i], points[i + 1], points[Math.min(last, i + 2)]]
    const c1: Point = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6]
    const c2: Point = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6]
    const width = from + ((to - from) * (i + 0.5)) / last
    const d = `M${fixed(p1[0])} ${fixed(p1[1])}C${fixed(c1[0])} ${fixed(c1[1])} ${fixed(c2[0])} ${fixed(c2[1])} ${fixed(p2[0])} ${fixed(p2[1])}`
    const length = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) || 1
    let nx = (p2[1] - p1[1]) / length
    let ny = -(p2[0] - p1[0]) / length
    if (ny + nx * 0.4 > 0) [nx, ny] = [-nx, -ny]
    const shift = width * 0.24
    bark += `<path d="${d}" stroke-width="${fixed(width)}"/>`
    rim += `<path d="${d}" stroke-width="${fixed(width * 0.34)}" transform="translate(${fixed(nx * shift)} ${fixed(ny * shift)})"/>`
    if (width > 3.5) bands += `<path d="${d}" stroke-width="${fixed(width * 0.62)}" stroke-dasharray="1.4 ${fixed(7 + width * 0.5)}"/>`
  }
  return [bark, rim, bands]
}

/** Several limbs drawn together, so every bark sits under every rim and band. */
function wood(limbs: [Point[], number, number][], colors: [string, string, string]): string {
  const parts = limbs.map(([points, from, to]) => limb(points, from, to))
  const layer = (index: number) => parts.map((part) => part[index]).join('')
  const [bark, rim, bands] = colors
  return `<g fill="none" stroke-linecap="round"><g stroke="${bark}">${layer(0)}</g><g stroke="${rim}" opacity=".7">${layer(1)}</g><g stroke="${bands}" opacity=".45">${layer(2)}</g></g>`
}

/**
 * A cluster at one node: bud scales on the bark, two to four stalks fanning out from it, each ending in an open
 * blossom (seen face on or tilted), a half open one or a bud, and now and then a young leaf.
 */
function cluster(ink: Palette, [x, y, lean, size]: Node, next: () => number): Cluster {
  let stalks = ''
  let leaves = ''
  let flowers = ''
  const count = 2 + Math.floor(next() * 3)
  for (let i = 0; i < count; i += 1) {
    const angle = ((lean + between(next, -55, 55)) * Math.PI) / 180
    const reach = between(next, 12, 30) * size
    const ex = x + Math.cos(angle) * reach
    const ey = y + Math.sin(angle) * reach
    const bend = between(next, -8, 8)
    stalks += `M${fixed(x)} ${fixed(y)}Q${fixed((x + ex) / 2 + bend)} ${fixed((y + ey) / 2 - Math.abs(bend))} ${fixed(ex)} ${fixed(ey)}`
    const kind = next()
    const scale = size * between(next, 0.82, 1.08)
    if (kind < 0.72) {
      const tilt = between(next, 0.62, 1)
      flowers += `<use href="#${next() < 0.55 ? 'fa' : 'fb'}" transform="translate(${fixed(ex)} ${fixed(ey)}) rotate(${Math.round(next() * 360)}) scale(${fixed(scale, 2)} ${fixed(scale * tilt, 2)})"/>`
    } else {
      const facing = (angle * 180) / Math.PI + 90
      flowers += `<use href="#${kind < 0.87 ? 'fh' : 'bu'}" transform="translate(${fixed(ex)} ${fixed(ey)}) rotate(${Math.round(facing)}) scale(${fixed(scale * 0.95, 2)})"/>`
    }
  }
  if (next() < 0.45) {
    const turn = Math.round(lean + between(next, -70, 70) + 90)
    leaves += `<use href="#le" transform="translate(${fixed(x)} ${fixed(y)}) rotate(${turn}) scale(${fixed(size * between(next, 0.75, 1), 2)})"/>`
  }
  const scales = `<ellipse cx="${fixed(x)}" cy="${fixed(y)}" rx="${fixed(3.4 * size)}" ry="${fixed(2.2 * size)}" fill="${ink.knot}" transform="rotate(${Math.round(lean)} ${fixed(x)} ${fixed(y)})"/>`
  return { stalks, leaves, flowers, scales }
}

/** Every cluster of a bough: stalks under leaves under blossoms, so no stalk crosses a flower. */
function clusters(ink: Palette, nodes: Node[], next: () => number): string {
  const all = nodes.map((node) => cluster(ink, node, next))
  return `<path d="${all.map((c) => c.stalks).join('')}" fill="none" stroke="${ink.stalk}" stroke-width="1.1" stroke-linecap="round"/>${all.map((c) => c.scales).join('')}${all.map((c) => c.leaves).join('')}${all.map((c) => c.flowers).join('')}`
}

/** The top right bough: from the corner toward the middle, stopping where the chat's column begins on a wide window. */
function topBough(ink: Palette, next: () => number): string {
  const limbs: [Point[], number, number][] = [
    [[[1700, -5], [1640, 30], [1580, 64], [1500, 120], [1440, 190], [1370, 262], [1310, 305], [1258, 332]], 19, 3.5],
    [[[1500, 120], [1522, 170], [1529, 215], [1520, 262]], 8, 2.5],
    [[[1440, 190], [1402, 166], [1366, 152], [1328, 156]], 7, 2],
    [[[1582, 66], [1602, 108], [1609, 150], [1598, 194]], 7, 2],
    [[[1356, 274], [1334, 320], [1318, 358], [1298, 392]], 5, 1.5],
    [[[1404, 228], [1376, 230], [1346, 236]], 3.2, 1.2],
    [[[1300, 311], [1272, 318], [1244, 332]], 3, 1.2],
    [[[1640, 30], [1652, 62], [1650, 92]], 4, 1.4],
  ]
  const nodes: Node[] = [
    [1600, 56, -90, 1.4], [1556, 82, 100, 1.2], [1520, 112, -60, 1.4], [1476, 150, 110, 1.1], [1442, 186, -120, 1.4],
    [1410, 222, 80, 1.1], [1372, 262, 100, 1.2], [1328, 292, -100, 1.1], [1260, 332, 160, 1.25], [1520, 262, 90, 1.3],
    [1528, 212, 0, 1.1], [1328, 156, -150, 1.2], [1368, 152, -80, 1], [1598, 194, 90, 1.2], [1608, 142, 10, 1],
    [1298, 392, 110, 1.1], [1320, 352, 180, 1], [1346, 236, 170, 1], [1244, 332, 150, 1], [1650, 92, 120, 1.3],
    [1464, 138, -80, 1], [1404, 166, -70, 0.95], [1524, 168, -20, 1],
  ]
  return wood(limbs, ink.wood) + clusters(ink, nodes, next)
}

/** The bottom left bough: low, under the sidebar, reaching out into the gap beside the chat. */
function lowBough(ink: Palette, next: () => number): string {
  const limbs: [Point[], number, number][] = [
    [[[-60, 996], [60, 906], [160, 862], [260, 840], [370, 798], [460, 722], [492, 680]], 17, 3],
    [[[260, 840], [300, 800], [320, 760], [322, 708]], 7, 2],
    [[[140, 882], [150, 830], [140, 792], [118, 758]], 6, 2],
    [[[370, 798], [410, 790], [442, 800]], 3.4, 1.3],
    [[[60, 906], [40, 872], [46, 840]], 3.4, 1.3],
  ]
  const nodes: Node[] = [
    [492, 680, -60, 1.3], [462, 720, -10, 1.1], [430, 756, -100, 1.2], [400, 776, 80, 1], [322, 708, -90, 1.4],
    [316, 760, 0, 1], [118, 758, -110, 1.2], [148, 815, 10, 1], [230, 848, 90, 1.1], [60, 906, -100, 1.3],
    [442, 800, 30, 1], [46, 840, -120, 1], [200, 856, -80, 1], [370, 798, -80, 1.1],
  ]
  return wood(limbs, ink.wood) + clusters(ink, nodes, next)
}

/** Boughs far behind, pale and small, so the paper has depth: one hanging from the top, one from the right edge. */
function farBoughs(ink: Palette, next: () => number): string {
  const limbs: [Point[], number, number][] = [
    [[[1120, -10], [1150, 30], [1190, 58], [1240, 70]], 5, 1.4],
    [[[1150, 30], [1132, 62], [1128, 92]], 2.6, 1],
    [[[1660, 640], [1600, 618], [1548, 612], [1500, 620]], 5, 1.4],
    [[[1600, 618], [1584, 586], [1590, 560]], 2.4, 1],
  ]
  const nodes: Node[] = [
    [1240, 70, 30, 0.7], [1190, 58, 80, 0.65], [1128, 92, 100, 0.7], [1500, 620, 170, 0.7], [1548, 612, 90, 0.65],
    [1590, 560, -90, 0.7], [1630, 630, 60, 0.6],
  ]
  return `<g opacity="${ink.farOpacity}">${wood(limbs, [ink.farWood, ink.farWood, ink.farWood])}${clusters(ink, nodes, next)}</g>`
}

/** Falling petals: each falls on its own clock, sways side to side and turns, so no two keep step. */
function petals(ink: Palette, next: () => number): string {
  let markup = ''
  for (let i = 0; i < 54; i += 1) {
    const x = -40 + next() * 1720
    const fall = 16 + next() * 14
    const fallDelay = -next() * 30
    const fill = next() < 0.5 ? 'pf' : 'pg'
    const size = 0.7 + next() * 0.55
    const sway = 3 + next() * 3
    const swayDelay = -next() * 6
    const opacity = ink.fall[0] + next() * ink.fall[1]
    const turn = 2.5 + next() * 3
    markup += `<g class="fall" style="animation-duration:${fixed(fall)}s;animation-delay:${fixed(fallDelay)}s"><g transform="translate(${fixed(x, 0)} -40) scale(${fixed(size, 2)})"><g class="sway" style="animation-duration:${fixed(sway)}s;animation-delay:${fixed(swayDelay)}s"><path class="turn" style="animation-duration:${fixed(turn)}s" d="M0 -9C5.5 -7.5 7 0 3 7.5C2 9.2 .8 9 0 7.4C-.8 9 -2 9.2 -3 7.5C-7 0 -5.5 -7.5 0 -9Z" fill="url(#${fill})" opacity="${fixed(opacity, 2)}"/></g></g></g>`
  }
  return markup
}

/** The scene in one palette: washi paper, two cherry boughs that breathe and petals drifting down. */
function scene(ink: Palette): string {
  const next = sequence(23)
  const shapes = defs(ink, next)
  const far = farBoughs(ink, next)
  const top = topBough(ink, next)
  const low = lowBough(ink, next)
  const fall = petals(ink, next)
  const style = `
.fall{animation:fall 20s linear infinite}
.sway{animation:sway 4s ease-in-out infinite alternate}
.turn{transform-box:fill-box;transform-origin:center;animation:turn 4s linear infinite}
.bough{animation:breathe 9s ease-in-out infinite alternate}
.bough.low{animation-duration:11s;animation-direction:alternate-reverse}
@keyframes fall{to{transform:translate(-220px,1120px)}}
@keyframes sway{from{transform:translateX(-14px)}to{transform:translateX(14px)}}
@keyframes turn{0%{transform:rotate(0) scaleX(1)}50%{transform:rotate(180deg) scaleX(.35)}100%{transform:rotate(360deg) scaleX(1)}}
@keyframes breathe{to{transform:rotate(1.2deg)}}
@media (prefers-reduced-motion: reduce){*{animation:none!important}}`
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="100%" height="100%" preserveAspectRatio="xMidYMid slice"><style>${style}</style>${shapes}
<rect width="${WIDTH}" height="${HEIGHT}" fill="url(#washi)"/>
<rect width="${WIDTH}" height="${HEIGHT}" fill="url(#blush)"/>
${ink.sky()}${far}
<g class="bough" style="transform-origin:1700px -5px">${top}</g>
<g class="bough low" style="transform-origin:-60px 996px">${low}</g>
${fall}
</svg>`
}

/** Sakura Drift by day, for light windows. */
export const sakuraDriftSvg = (): string => scene(DAY)

/** Sakura Drift by night, under a full moon, for dark windows. */
export const sakuraDriftNightSvg = (): string => scene(NIGHT)
