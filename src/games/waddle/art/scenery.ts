import { COLS, MEDIAN_ROW, NEST_ROW, POND_ROW, ROWS, isRiver, type LevelTheme, type WaddleState } from '../simulation.ts'
import * as P from './palette.ts'

interface ThemePalette {
  backdropTop: string
  backdropBottom: string
  dapple: string
  grass: string
  grassStripe: string
  grassDark: string
  sand: string
  sandDark: string
  riverTop: string
  riverBottom: string
  road: string
  roadDark: string
  roadLine: string
  pondTop: string
  pondBottom: string
  blossoms: readonly string[]
  waterStreak: string
  fallenLeaves?: boolean
  puddles?: boolean
  sunsetGlow?: boolean
}

const THEMES: Record<LevelTheme, ThemePalette> = {
  park: {
    backdropTop: P.BACKDROP_TOP,
    backdropBottom: P.BACKDROP_BOTTOM,
    dapple: 'rgba(120, 200, 120, 0.06)',
    grass: P.GRASS,
    grassStripe: P.GRASS_STRIPE,
    grassDark: P.GRASS_DARK,
    sand: P.SAND,
    sandDark: P.SAND_DARK,
    riverTop: P.RIVER_TOP,
    riverBottom: P.RIVER_BOTTOM,
    road: P.ROAD,
    roadDark: P.ROAD_DARK,
    roadLine: P.ROAD_LINE,
    pondTop: P.POND_TOP,
    pondBottom: P.POND_BOTTOM,
    blossoms: ['#ffffff', '#ffe066', '#ff9fc4', '#b9a6ff'],
    waterStreak: 'rgba(255, 255, 255, 0.32)',
  },
  // Delivery Rush — golden autumn park with warm fallen leaves.
  lorries: {
    backdropTop: '#4a311c',
    backdropBottom: '#2b1b0f',
    dapple: 'rgba(245, 175, 85, 0.08)',
    grass: '#c7a94e',
    grassStripe: '#ba9b42',
    grassDark: '#8b6f26',
    sand: '#e8c78a',
    sandDark: '#cca362',
    riverTop: '#569ec9',
    riverBottom: '#3c7eb0',
    road: '#66606b',
    roadDark: '#59535e',
    roadLine: '#faecd2',
    pondTop: '#6ac4b4',
    pondBottom: '#4ca69a',
    blossoms: ['#e66d3b', '#f2a93b', '#cf4836', '#f7cf63'],
    waterStreak: 'rgba(255, 240, 210, 0.34)',
    fallenLeaves: true,
  },
  // Turtle Tide — cozy rainy park with puddles and cool showers.
  turtles: {
    backdropTop: '#163747',
    backdropBottom: '#0d222e',
    dapple: 'rgba(130, 205, 245, 0.07)',
    grass: '#5ea86c',
    grassStripe: '#539c61',
    grassDark: '#397847',
    sand: '#d4c9a2',
    sandDark: '#b3a77e',
    riverTop: '#4896cf',
    riverBottom: '#3077b3',
    road: '#4f5769',
    roadDark: '#444c5e',
    roadLine: '#e0ecfa',
    pondTop: '#54b4c9',
    pondBottom: '#3b96b0',
    blossoms: ['#e6f4ff', '#a8d8ff', '#d6c4ff', '#ffffff'],
    waterStreak: 'rgba(220, 244, 255, 0.38)',
    puddles: true,
  },
  // Swift Current — rose-gold sunset dusk along the river.
  rapids: {
    backdropTop: '#3a2447',
    backdropBottom: '#1f132b',
    dapple: 'rgba(255, 175, 130, 0.08)',
    grass: '#89ad5e',
    grassStripe: '#7ca052',
    grassDark: '#567a38',
    sand: '#ecc696',
    sandDark: '#cf9e69',
    riverTop: '#6390d4',
    riverBottom: '#446db5',
    road: '#615973',
    roadDark: '#544c66',
    roadLine: '#ffe6b3',
    pondTop: '#63b5bf',
    pondBottom: '#4694a6',
    blossoms: ['#ffd17a', '#ff9982', '#fff0c4', '#f7a6d6'],
    waterStreak: 'rgba(255, 214, 165, 0.42)',
    sunsetGlow: true,
  },
  // Rush Hour (Level 8+) — crisp twilight park with warm amber road markings.
  express: {
    backdropTop: '#16263b',
    backdropBottom: '#0b1524',
    dapple: 'rgba(255, 215, 120, 0.06)',
    grass: '#629968',
    grassStripe: '#568c5c',
    grassDark: '#3d6e46',
    sand: '#d8c598',
    sandDark: '#b8a274',
    riverTop: '#4584bd',
    riverBottom: '#2d68a1',
    road: '#4a4f63',
    roadDark: '#3f4457',
    roadLine: '#ffd978',
    pondTop: '#50a6b8',
    pondBottom: '#39869c',
    blossoms: ['#ffe37a', '#fff2b3', '#b8e0ff', '#ffb8d4'],
    waterStreak: 'rgba(210, 232, 255, 0.36)',
  },
}

export function themeBackdropBottom(theme: LevelTheme): string {
  return THEMES[theme].backdropBottom
}

/**
 * Where the board sits on the canvas. `ext` is how many squares of the world
 * are drawn past each side of the board — on a wide screen the lanes run on
 * beyond the playfield instead of stopping at a black edge.
 */
export interface Layout {
  tile: number
  ox: number
  oy: number
  w: number
  h: number
  ext: number
  /** Short landscape screen: the strip and hint sit beside the board, not under it. */
  side: boolean
}

/** Cheap deterministic noise, so cached scenery is the same every time it is painted. */
export function hash(i: number): number {
  const s = Math.sin(i * 12.9898 + 78.233) * 43758.5453
  return s - Math.floor(s)
}

/** The leafy backdrop behind the board. */
export function paintBackdrop(ctx: CanvasRenderingContext2D, width: number, height: number, theme: LevelTheme = 'park'): void {
  const pal = THEMES[theme]
  const back = ctx.createLinearGradient(0, 0, 0, height)
  back.addColorStop(0, pal.backdropTop)
  back.addColorStop(1, pal.backdropBottom)
  ctx.fillStyle = back
  ctx.fillRect(0, 0, width, height)
  // Dappled leaf shade.
  for (let i = 0; i < 70; i++) {
    const x = hash(i) * width
    const y = hash(i + 100) * height
    const r = 18 + hash(i + 200) * 46
    ctx.beginPath()
    ctx.ellipse(x, y, r, r * 0.7, hash(i + 300) * Math.PI, 0, Math.PI * 2)
    ctx.fillStyle = hash(i + 400) > 0.5 ? pal.dapple : 'rgba(0, 0, 0, 0.08)'
    ctx.fill()
  }
}

/**
 * The backdrop again, masked so it fades in over the world past the board's
 * edges: dim right beside the board, solid where the drawn world stops. Drawn
 * over the moving lanes every frame, so cars slide out of view instead of
 * vanishing at a hard edge.
 */
export function paintVeil(ctx: CanvasRenderingContext2D, layout: Layout, width: number, height: number, theme: LevelTheme = 'park'): void {
  const { tile: T, ox, w, ext } = layout
  paintBackdrop(ctx, width, height, theme)
  const at = (x: number) => clamp01(x / width)
  const mask = ctx.createLinearGradient(0, 0, width, 0)
  mask.addColorStop(0, 'rgba(0,0,0,1)')
  mask.addColorStop(at(ox - ext * T), 'rgba(0,0,0,1)')
  mask.addColorStop(at(ox), 'rgba(0,0,0,0.45)')
  mask.addColorStop(at(ox + 0.5), 'rgba(0,0,0,0)')
  mask.addColorStop(at(ox + w - 0.5), 'rgba(0,0,0,0)')
  mask.addColorStop(at(ox + w), 'rgba(0,0,0,0.45)')
  mask.addColorStop(at(ox + w + ext * T), 'rgba(0,0,0,1)')
  mask.addColorStop(1, 'rgba(0,0,0,1)')
  ctx.globalCompositeOperation = 'destination-in'
  ctx.fillStyle = mask
  ctx.fillRect(0, 0, width, height)
  ctx.globalCompositeOperation = 'source-over'
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v))
}

/** Everything that never moves, painted once per canvas size, level, and theme into `ctx`. */
export function paintScenery(
  ctx: CanvasRenderingContext2D, layout: Layout, width: number, height: number, level = 1, theme: LevelTheme = 'park',
): void {
  const { tile: T, ox, oy, w, h, ext } = layout
  const pal = THEMES[theme]
  paintBackdrop(ctx, width, height, theme)
  // Soft shade behind the shell's top HUD so its labels read cleanly on every theme.
  if (!layout.side && oy > 24) {
    const canopy = ctx.createLinearGradient(0, 0, 0, oy + 12)
    canopy.addColorStop(0, 'rgba(6, 12, 16, 0.52)')
    canopy.addColorStop(0.75, 'rgba(6, 12, 16, 0.22)')
    canopy.addColorStop(1, 'rgba(6, 12, 16, 0)')
    ctx.fillStyle = canopy
    ctx.fillRect(0, 0, width, oy + 12)
  }
  const seedShift = (level - 1) * 37

  ctx.save()
  ctx.translate(ox, oy)
  // The board casts a soft shadow onto the backdrop.
  ctx.fillStyle = 'rgba(0, 0, 0, 0.25)'
  ctx.fillRect(4, 8, w, h)

  const x0 = -ext * T
  const x1 = w + ext * T
  const span = x1 - x0
  ctx.beginPath()
  ctx.rect(x0, 0, span, h)
  ctx.clip()

  // Banks and median: striped mown grass.
  for (const row of [NEST_ROW, MEDIAN_ROW]) {
    ctx.fillStyle = pal.grass
    ctx.fillRect(x0, row * T, span, T)
    ctx.fillStyle = pal.grassStripe
    for (let c = Math.floor(-ext); c < COLS + ext; c += 2) ctx.fillRect(c * T, row * T, T, T)
    tufts(ctx, x0, span, row, T, row * 7, pal.grassDark)
  }

  // River.
  const river = ctx.createLinearGradient(0, T, 0, MEDIAN_ROW * T)
  river.addColorStop(0, pal.riverTop)
  river.addColorStop(1, pal.riverBottom)
  ctx.fillStyle = river
  ctx.fillRect(x0, T, span, (MEDIAN_ROW - 1) * T)
  if (pal.sunsetGlow) {
    const glow = ctx.createLinearGradient(0, T, 0, MEDIAN_ROW * T)
    glow.addColorStop(0, 'rgba(255, 190, 120, 0.24)')
    glow.addColorStop(0.5, 'rgba(255, 150, 130, 0.08)')
    glow.addColorStop(1, 'rgba(255, 150, 130, 0)')
    ctx.fillStyle = glow
    ctx.fillRect(x0, T, span, (MEDIAN_ROW - 1) * T)
  }
  ctx.strokeStyle = 'rgba(20, 70, 130, 0.16)'
  ctx.lineWidth = Math.max(1, T * 0.03)
  for (let row = 2; row < MEDIAN_ROW; row++) {
    ctx.beginPath()
    ctx.moveTo(x0, row * T)
    ctx.lineTo(x1, row * T)
    ctx.stroke()
  }

  // Sandy riverbanks with an ink edge where land meets water.
  bankEdge(ctx, x0, span, T, T, -1, pal.sand, pal.sandDark)
  bankEdge(ctx, x0, span, MEDIAN_ROW * T, T, 1, pal.sand, pal.sandDark)

  // Road.
  for (let row = MEDIAN_ROW + 1; row < POND_ROW; row++) {
    ctx.fillStyle = row % 2 === 0 ? pal.road : pal.roadDark
    ctx.fillRect(x0, row * T, span, T)
  }
  // Wet sheen on rainy roads.
  if (pal.puddles) {
    ctx.fillStyle = 'rgba(170, 220, 255, 0.1)'
    for (let i = 0; i < span / T * 2.5; i++) {
      const rx = x0 + hash(i + 610 + seedShift) * span
      const ry = (MEDIAN_ROW + 1.2 + hash(i + 640 + seedShift) * (POND_ROW - MEDIAN_ROW - 1.4)) * T
      ctx.beginPath()
      ctx.ellipse(rx, ry, T * (0.25 + hash(i + 670) * 0.25), T * 0.07, 0, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  // Grit speckles.
  for (let i = 0; i < span / T * 40; i++) {
    const x = x0 + hash(i + 900) * span
    const y = (MEDIAN_ROW + 1 + hash(i + 1300) * (POND_ROW - MEDIAN_ROW - 1)) * T
    ctx.fillStyle = hash(i + 1700) > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.08)'
    ctx.fillRect(x, y, 2, 2)
  }
  ctx.fillStyle = pal.roadLine
  const dash = T * 0.42
  for (let row = MEDIAN_ROW + 2; row < POND_ROW; row++) {
    for (let x = x0 + T * 0.1; x < x1; x += T) {
      ctx.globalAlpha = 0.85
      ctx.fillRect(x, row * T - T * 0.03, dash, T * 0.06)
    }
  }
  ctx.globalAlpha = 1
  kerb(ctx, x0, span, (MEDIAN_ROW + 1) * T, T)
  kerb(ctx, x0, span, POND_ROW * T, T)

  // Pond.
  const pond = ctx.createLinearGradient(0, POND_ROW * T, 0, ROWS * T)
  pond.addColorStop(0, pal.pondTop)
  pond.addColorStop(1, pal.pondBottom)
  ctx.fillStyle = pond
  ctx.fillRect(x0, POND_ROW * T + T * 0.08, span, T * 0.92)
  for (let c = Math.floor(-ext); c < COLS + ext; c++) {
    if (hash(c + 50 + seedShift) < 0.55) continue
    lilyPad(ctx, (c + 0.2 + hash(c + 60 + seedShift) * 0.6) * T, (POND_ROW + 0.55 + hash(c + 70 + seedShift) * 0.25) * T, T * 0.2, hash(c + 80 + seedShift) * Math.PI * 2, hash(c + 90 + seedShift) > 0.7)
  }

  // Bank details: puddles in rain, fallen leaves in autumn, flowers otherwise.
  if (pal.puddles) {
    for (let i = 0; i < span / T * 1.1; i++) {
      const x = x0 + hash(i + 1850 + seedShift) * span
      const y = (MEDIAN_ROW + 0.3 + hash(i + 1880 + seedShift) * 0.45) * T
      ctx.beginPath()
      ctx.ellipse(x, y, T * 0.22, T * 0.09, 0, 0, Math.PI * 2)
      ctx.fillStyle = 'rgba(135, 210, 250, 0.42)'
      ctx.fill()
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)'
      ctx.lineWidth = Math.max(1, T * 0.02)
      ctx.stroke()
    }
  }

  for (let i = 0; i < span / T * 2.4; i++) {
    const row = hash(i + 2000 + seedShift) > 0.5 ? NEST_ROW : MEDIAN_ROW
    const x = x0 + hash(i + 2100 + seedShift) * span
    const y = (row + 0.25 + hash(i + 2200 + seedShift) * 0.55) * T
    // Keep nests clear on the far bank.
    if (row === NEST_ROW && Math.abs(((x / T) % 2 + 2) % 2 - 0.5) < 0.6) continue
    const colour = pal.blossoms[(i + level) % pal.blossoms.length] ?? '#ffffff'
    if (pal.fallenLeaves) leaf(ctx, x, y, T * 0.11, hash(i + 2300) * Math.PI * 2, colour)
    else flower(ctx, x, y, T * 0.07, colour)
  }

  ctx.restore()
}

function tufts(ctx: CanvasRenderingContext2D, x0: number, span: number, row: number, T: number, seed: number, colour: string): void {
  ctx.strokeStyle = colour
  ctx.lineWidth = Math.max(1, T * 0.03)
  ctx.lineCap = 'round'
  ctx.beginPath()
  for (let i = 0; i < span / T * 5; i++) {
    const x = x0 + hash(seed * 1000 + i) * span
    const y = (row + 0.2 + hash(seed * 1000 + i + 500) * 0.7) * T
    const s = T * (0.06 + hash(i + seed) * 0.05)
    ctx.moveTo(x - s, y)
    ctx.lineTo(x - s * 0.4, y - s * 1.4)
    ctx.moveTo(x + s * 0.2, y)
    ctx.lineTo(x + s * 0.6, y - s * 1.6)
  }
  ctx.stroke()
}

/** A strip of sand between grass and water. `side` -1 is above the water, 1 below. */
function bankEdge(ctx: CanvasRenderingContext2D, x0: number, span: number, y: number, T: number, side: number, sand: string, sandDark: string): void {
  const depth = T * 0.14
  ctx.fillStyle = sand
  ctx.beginPath()
  ctx.moveTo(x0, y)
  for (let x = x0; x <= x0 + span + T * 0.25; x += T * 0.25) {
    const wob = Math.sin(x / T * 4.1) * T * 0.025
    ctx.lineTo(x, y - side * (depth + wob))
  }
  ctx.lineTo(x0 + span, y)
  ctx.closePath()
  ctx.fill()
  ctx.strokeStyle = sandDark
  ctx.lineWidth = Math.max(1, T * 0.035)
  ctx.beginPath()
  ctx.moveTo(x0, y)
  ctx.lineTo(x0 + span, y)
  ctx.stroke()
  // Foam where the water laps the sand.
  ctx.strokeStyle = 'rgba(255,255,255,0.6)'
  ctx.lineWidth = Math.max(1, T * 0.03)
  ctx.setLineDash([T * 0.3, T * 0.25])
  ctx.beginPath()
  ctx.moveTo(x0, y + side * T * 0.06)
  ctx.lineTo(x0 + span, y + side * T * 0.06)
  ctx.stroke()
  ctx.setLineDash([])
}

function kerb(ctx: CanvasRenderingContext2D, x0: number, span: number, y: number, T: number): void {
  const k = T * 0.09
  ctx.fillStyle = P.KERB
  ctx.fillRect(x0, y - k / 2, span, k)
  ctx.fillStyle = 'rgba(0,0,0,0.12)'
  for (let x = x0; x < x0 + span; x += T * 0.5) ctx.fillRect(x, y - k / 2, Math.max(1, T * 0.02), k)
  ctx.strokeStyle = P.INK
  ctx.globalAlpha = 0.35
  ctx.lineWidth = 1
  ctx.strokeRect(x0, y - k / 2, span, k)
  ctx.globalAlpha = 1
}

export function lilyPad(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, angle: number, bloom: boolean): void {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angle)
  ctx.beginPath()
  ctx.moveTo(0, 0)
  ctx.arc(0, 0, r, 0.35, Math.PI * 2 - 0.35)
  ctx.closePath()
  ctx.fillStyle = P.LILY
  ctx.fill()
  ctx.strokeStyle = P.LILY_DARK
  ctx.lineWidth = Math.max(1, r * 0.12)
  ctx.stroke()
  ctx.restore()
  if (bloom) {
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2
      ctx.beginPath()
      ctx.ellipse(x + Math.cos(a) * r * 0.25, y - r * 0.2 + Math.sin(a) * r * 0.15, r * 0.28, r * 0.14, a, 0, Math.PI * 2)
      ctx.fillStyle = P.LOTUS
      ctx.fill()
    }
    ctx.beginPath()
    ctx.arc(x, y - r * 0.2, r * 0.12, 0, Math.PI * 2)
    ctx.fillStyle = '#ffe066'
    ctx.fill()
  }
}

function leaf(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, angle: number, colour: string): void {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angle)
  ctx.beginPath()
  ctx.ellipse(0, 0, r, r * 0.52, 0, 0, Math.PI * 2)
  ctx.fillStyle = colour
  ctx.fill()
  ctx.strokeStyle = P.INK
  ctx.globalAlpha = 0.45
  ctx.lineWidth = Math.max(1, r * 0.16)
  ctx.stroke()
  ctx.restore()
}

function flower(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, colour: string): void {
  ctx.fillStyle = colour
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2
    ctx.beginPath()
    ctx.arc(x + Math.cos(a) * r, y + Math.sin(a) * r, r * 0.8, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.beginPath()
  ctx.arc(x, y, r * 0.6, 0, Math.PI * 2)
  ctx.fillStyle = '#ffb84a'
  ctx.fill()
}

/** Moving water: foam streaks racing along each river lane, ripples on the pond, and soft rain in rainy themes. */
export function drawWater(ctx: CanvasRenderingContext2D, state: WaddleState, time: number, layout: Layout): void {
  const { tile: T, ext, w, h } = layout
  const pal = THEMES[state.theme]
  ctx.save()
  ctx.strokeStyle = pal.waterStreak
  ctx.lineWidth = Math.max(1, T * 0.04)
  ctx.lineCap = 'round'
  ctx.beginPath()
  for (const lane of state.lanes) {
    if (!isRiver(lane.row)) continue
    const period = 1.7
    const offset = ((state.clock * lane.speed * 1.5 * lane.dir) % period + period) % period
    for (let k = Math.floor(-ext / period) - 1; k < (COLS + ext) / period + 1; k++) {
      const x = (k * period + offset + hash(k * 7 + lane.row) * 0.4) * T
      const y = (lane.row + 0.22 + hash(k * 3 + lane.row * 11) * 0.56) * T
      const len = T * (0.25 + hash(k + lane.row) * 0.3)
      ctx.moveTo(x, y)
      ctx.lineTo(x + len, y)
    }
  }
  ctx.stroke()

  // Pond ripples.
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)'
  ctx.lineWidth = Math.max(1, T * 0.025)
  for (let i = 0; i < 4; i++) {
    const t = (time * 0.3 + i * 0.25) % 1
    ctx.globalAlpha = 1 - t
    ctx.beginPath()
    ctx.ellipse((1 + i * 2.3) * T, (POND_ROW + 0.5) * T, t * T * 0.8, t * T * 0.25, 0, 0, Math.PI * 2)
    ctx.stroke()
  }

  // Soft storybook drizzle for the rainy Turtle Tide theme.
  if (pal.puddles) {
    ctx.globalAlpha = 0.22
    ctx.strokeStyle = '#d8f1ff'
    ctx.lineWidth = Math.max(1, T * 0.025)
    ctx.beginPath()
    for (let i = 0; i < 24; i++) {
      const rx = ((hash(i + 300) * (w + ext * T * 2) - time * T * 2.4) % (w + ext * T * 2) + (w + ext * T * 2)) % (w + ext * T * 2) - ext * T
      const ry = ((hash(i + 350) * h + time * T * 7.5) % h + h) % h
      ctx.moveTo(rx, ry)
      ctx.lineTo(rx - T * 0.12, ry + T * 0.32)
    }
    ctx.stroke()
  }
  ctx.restore()
}

/** An ink frame round the playfield. */
export function drawFrame(ctx: CanvasRenderingContext2D, layout: Layout): void {
  const { tile: T, w, h } = layout
  ctx.save()
  ctx.strokeStyle = P.INK
  ctx.lineWidth = Math.max(2, T * 0.06)
  ctx.strokeRect(0, 0, w, h)
  ctx.restore()
}
