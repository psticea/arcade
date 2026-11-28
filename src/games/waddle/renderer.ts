import {
  COLS, NEST_COLS, NEST_ROW, POND_ROW, ROWS, RING,
  diveStage, duckPosition, flapTarget, hopperPosition, isRoad,
  type Hopper, type Lane, type LevelTheme, type WaddleState,
} from './simulation.ts'
import type { Juice } from '../../lib/juice.ts'
import { clamp } from '../../lib/math.ts'
import * as P from './art/palette.ts'
import { drawFrame, drawWater, paintScenery, paintVeil, themeBackdropBottom, type Layout } from './art/scenery.ts'
import { bubble, drawCar, drawLog, drawTruck, drawTurtles, ink } from './art/traffic.ts'
import { drawDuckling, drawHeart, drawMama, drawNest, type Facing, type MamaMood } from './art/family.ts'
import {
  drawBanner, drawParticles, drawPopups, updateParticles,
  type Banner, type Particle, type Popup,
} from './art/fx.ts'

export type { Layout }

/**
 * Room above the board for the shell's HUD, and below it for lives, family and
 * the hint. On touch the canvas runs the full height of the screen with the
 * FLAP button in the bottom-right corner, so the board sits at the top and the
 * space under it is left as a thumb pad for swiping.
 *
 * On a short, wide screen (a phone on its side) there is no room above and
 * below, but plenty either side: the board takes the full height between the
 * HUD's corners, and lives, family and hint move out to its flanks (`side`).
 */
export function computeLayout(width: number, height: number, touch = false): Layout {
  if (width > height * 1.25 && height < 600) {
    const tile = Math.max(8, (height - 16) / ROWS)
    const w = tile * COLS
    const ox = (width - w) / 2
    if (ox >= 100) return { tile, w, h: tile * ROWS, ox, oy: 8, ext: Math.min(1.2, ox / tile), side: true }
  }
  const top = width < 560 ? 88 : 104
  const bottom = touch ? 140 : 58
  const tile = Math.max(8, Math.min((width - 12) / COLS, (height - top - bottom) / ROWS))
  const w = tile * COLS
  const h = tile * ROWS
  const ox = (width - w) / 2
  const slack = touch ? 0 : Math.max(0, (height - top - bottom - h) / 2)
  return { tile, w, h, ox, oy: top + slack, ext: Math.min(2.5, ox / tile), side: false }
}

/** A duckling running back to its nest after being caught. */
interface Runaway { nest: number; x: number; y: number; age: number; life: number }

/** A duckling that made it home, paddling about the pond. */
interface Swimmer { x: number; vx: number }

export interface View {
  time: number
  popups: Popup[]
  banner?: Banner
  particles: Particle[]
  runaways: Runaway[]
  swimmers: Map<number, Swimmer>
  /** Which way each following duckling last looked, by nest. */
  lineLeft: Map<number, boolean>
  /** Brief happy face after a pickup or a delivery. */
  joy: number
  /** Whether to word the hint for a touchscreen. */
  touch: boolean
  /** The last bump was the rapids, so Mama is drawn tumbling in the water. */
  sweptAway: boolean
  /** 0..1 while a thumb holds still after a swipe; fills a ring under Mama before hops repeat. */
  holdCharge: number
  /** Seconds of pond celebration left after a delivery. */
  cheer: number
  /** Brief coaching tip shown below the board after a line break or early road bump. */
  coach?: { text: string; timer: number }
  scenery?: HTMLCanvasElement
  veil?: HTMLCanvasElement
  sceneryKey: string
}

export function createView(touch = false): View {
  return {
    time: 0, popups: [], particles: [], runaways: [], swimmers: new Map(), lineLeft: new Map(),
    joy: 0, touch, sweptAway: false, holdCharge: 0, cheer: 0, sceneryKey: '',
  }
}

export function addPopup(view: View, x: number, y: number, text: string, colour: string, size = 1, drift?: number): void {
  view.popups.push({ x, y, text, colour, size, age: 0, life: 1.1 + size * 0.25, drift })
}

export function showCoach(view: View, text: string, duration = 3.8): void {
  view.coach = { text, timer: duration }
}

export function showBanner(view: View, title: string, sub: string, colour: string, life = 1.6): void {
  view.banner = { title, sub, colour, age: 0, life }
}

export function addRunaway(view: View, nest: number, x: number, y: number): void {
  view.runaways.push({ nest, x, y, age: 0, life: 0.5 + Math.min(0.5, y * 0.05) })
}

export function addSwimmer(view: View, nest: number, x: number): void {
  view.swimmers.set(nest, { x, vx: (Math.random() < 0.5 ? -1 : 1) * (0.25 + Math.random() * 0.3) })
}

export function updateView(view: View, state: WaddleState, dt: number): void {
  view.time += dt
  view.joy = Math.max(0, view.joy - dt)
  view.cheer = Math.max(0, view.cheer - dt)
  if (view.coach) {
    view.coach.timer -= dt
    if (view.coach.timer <= 0) view.coach = undefined
  }
  for (const p of view.popups) p.age += dt
  view.popups = view.popups.filter((p) => p.age < p.life)
  if (view.banner) {
    view.banner.age += dt
    if (view.banner.age >= view.banner.life) view.banner = undefined
  }
  updateParticles(view.particles, dt)
  for (const r of view.runaways) r.age += dt
  view.runaways = view.runaways.filter((r) => r.age < r.life)

  state.nests.forEach((s, nest) => {
    if (s !== 'home') view.swimmers.delete(nest)
    else if (!view.swimmers.has(nest)) addSwimmer(view, nest, Math.random() * (COLS - 1))
  })
  for (const s of view.swimmers.values()) {
    s.x += s.vx * dt
    if (s.x < 0.1 || s.x > COLS - 1.1) s.vx = -s.vx
    s.x = clamp(s.x, 0.1, COLS - 1.1)
  }
  for (const dl of state.line) {
    const dx = dl.x - dl.fromX
    if (Math.abs(dx) > 0.05) view.lineLeft.set(dl.nest, dx < 0)
  }
}

export function render(
  ctx: CanvasRenderingContext2D,
  state: WaddleState,
  view: View,
  juice: Juice,
  width: number,
  height: number,
): void {
  const layout = computeLayout(width, height, view.touch)
  const { tile: T, ox, oy, w, h, ext } = layout
  const sx = juice.shakeX
  const sy = juice.shakeY

  if (sx !== 0 || sy !== 0) {
    ctx.fillStyle = themeBackdropBottom(state.theme)
    ctx.fillRect(0, 0, width, height)
  }
  cacheScenery(view, layout, width, height, state.level, state.theme)
  if (view.scenery) ctx.drawImage(view.scenery, sx, sy, width, height)

  ctx.save()
  ctx.translate(ox + sx, oy + sy)
  ctx.beginPath()
  ctx.rect(-ext * T, 0, w + ext * T * 2, h)
  ctx.clip()

  drawWater(ctx, state, view.time, layout)
  const threats = findThreats(state)
  drawThreatLanes(ctx, threats, view, layout)
  drawSwimmers(ctx, view, T)
  drawFlapPreview(ctx, state, view, T)

  // Row by row, so whatever is further down the screen overlaps what is behind it.
  const hoppers = hopperRows(state, threats)
  for (let row = 0; row < ROWS; row++) {
    if (row === NEST_ROW) drawNests(ctx, state, view, T)
    for (const lane of state.lanes) if (lane.row === row) drawLane(ctx, state, view, lane, layout)
    for (const draw of hoppers[row] ?? []) draw(ctx, view, T)
  }
  drawRunaways(ctx, view, T)
  ctx.restore()

  drawVeil(ctx, view, layout, sx, sy)

  ctx.save()
  ctx.translate(ox + sx, oy + sy)
  drawFrame(ctx, layout)
  drawParticles(ctx, view.particles, T)
  drawPopups(ctx, view.popups, T, w, h)
  ctx.restore()

  drawStrip(ctx, state, view, layout)
  drawHint(ctx, state, view, layout, width)
  if (view.touch && !layout.side) drawSwipePad(ctx, state, view, layout, width, height)
  drawBanner(ctx, view.banner, ox + w / 2, oy + h * 0.42, w)
}

/**
 * A faint pad marking the empty space under the board as somewhere to swipe,
 * so the thumb never has to cover the board. The whole canvas takes swipes;
 * this is only a suggestion. Kept clear of the FLAP button on the right.
 */
function drawSwipePad(ctx: CanvasRenderingContext2D, state: WaddleState, view: View, layout: Layout, width: number, height: number): void {
  const top = layout.oy + layout.h + (hintShowing(state, view) ? 76 : 40)
  const bottom = height - 16
  const left = 14
  const right = width - 150
  if (bottom - top < 70 || right - left < 120) return
  const cx = (left + right) / 2
  const cy = (top + bottom) / 2
  const r = Math.min(right - left, bottom - top) * 0.32
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(left, top, right - left, bottom - top, 18)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.05)'
  ctx.fill()
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)'
  ctx.lineWidth = 1.5
  ctx.setLineDash([6, 6])
  ctx.stroke()
  ctx.setLineDash([])
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)'
  ctx.lineWidth = 3
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  const nudge = Math.sin(view.time * 2.5) * 3
  for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]] as const) {
    const tx = cx + dx * (r + nudge)
    const ty = cy + dy * (r + nudge)
    const s = 7
    ctx.beginPath()
    ctx.moveTo(tx - dy * s - dx * s, ty - dx * s - dy * s)
    ctx.lineTo(tx, ty)
    ctx.lineTo(tx + dy * s - dx * s, ty + dx * s - dy * s)
    ctx.stroke()
  }
  ctx.font = `700 11px ${P.FONT}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = 'rgba(255, 255, 255, 0.4)'
  if (r > 32) ctx.fillText('SWIPE', cx, cy)
  ctx.restore()
}

/**
 * Blit only the veil's two side strips, where the lanes run past the board:
 * over the board it is fully transparent, and a full-screen blit every frame
 * is the most expensive thing a phone would do here.
 */
function drawVeil(ctx: CanvasRenderingContext2D, view: View, layout: Layout, sx: number, sy: number): void {
  const veil = view.veil
  if (!veil) return
  const { tile: T, ox, oy, w, h, ext } = layout
  const dpr = veil.width / Math.max(1, ox * 2 + w)
  const strip = ext * T + 2
  const top = oy - 2
  const tall = h + 12
  for (const x of [ox - strip, ox + w - 2]) {
    if (strip <= 2) continue
    ctx.drawImage(veil, x * dpr, top * dpr, (strip + 2) * dpr, tall * dpr, x + sx, top + sy, strip + 2, tall)
  }
}

/** Static scenery and the edge veil, repainted only when the canvas size, level, or theme changes. */
function cacheScenery(view: View, layout: Layout, width: number, height: number, level = 1, theme: LevelTheme = 'park'): void {
  const dpr = typeof window === 'undefined' ? 1 : Math.min(window.devicePixelRatio || 1, 3)
  const key = `${width}x${height}@${dpr}:${layout.tile.toFixed(2)}:L${level}:${theme}`
  if (view.scenery && view.veil && view.sceneryKey === key) return
  view.sceneryKey = key
  const paint = (canvas: HTMLCanvasElement, fn: (c: CanvasRenderingContext2D) => void) => {
    canvas.width = Math.ceil(width * dpr)
    canvas.height = Math.ceil(height * dpr)
    const c = canvas.getContext('2d')
    if (!c) return
    c.setTransform(dpr, 0, 0, dpr, 0, 0)
    fn(c)
  }
  view.scenery ??= document.createElement('canvas')
  view.veil ??= document.createElement('canvas')
  paint(view.scenery, (c) => paintScenery(c, layout, width, height, level, theme))
  paint(view.veil, (c) => paintVeil(c, layout, width, height, theme))
}

/* ------------------------------------------------------------------ lanes */

function drawLane(ctx: CanvasRenderingContext2D, state: WaddleState, view: View, lane: Lane, layout: Layout): void {
  const { tile: T, ext } = layout
  for (const thing of lane.things) {
    for (const offset of [-RING, 0, RING]) {
      const left = thing.x + offset
      if (left > COLS + ext || left + thing.len < -ext) continue
      const x = left * T
      const y = lane.row * T
      switch (lane.kind) {
        case 'car': drawCar(ctx, x, y, T, lane.dir, thing, view.time); break
        case 'truck': drawTruck(ctx, x, y, T, lane.dir, thing, view.time); break
        case 'log': drawLog(ctx, x, y, thing.len * T, T, thing, view.time); break
        case 'turtle': drawTurtles(ctx, state, x, y, T, lane.dir, thing, view.time); break
      }
    }
  }
}

/* ------------------------------------------------------------------ family */

function drawNests(ctx: CanvasRenderingContext2D, state: WaddleState, view: View, T: number): void {
  const mama = duckPosition(state)
  NEST_COLS.forEach((col, i) => {
    const x = (col + 0.5) * T
    const y = (NEST_ROW + 0.7) * T
    drawNest(ctx, x, y, T)
    const s = state.nests[i]
    if (s === 'waiting' && !view.runaways.some((r) => r.nest === i)) {
      const near = Math.abs(mama.x - col) < 2.5 && mama.y < 3
      drawDuckling(ctx, x, y - T * 0.24, T * 0.22, {
        facingLeft: mama.x < col, mood: near ? 'excited' : 'waiting', time: view.time + i * 0.7, flat: true,
      })
    } else if (s === 'home') {
      const bob = Math.sin(view.time * 3 + i) * T * 0.03
      drawHeart(ctx, x, y - T * 0.2 + bob, T * 0.13, P.HEART)
    }
  })
}

type Drawable = (ctx: CanvasRenderingContext2D, view: View, T: number) => void

/** Mama and her line, bucketed by the row each is drawn on. */
function hopperRows(state: WaddleState, threats: Map<Hopper, Threat>): Drawable[][] {
  const rows: Drawable[][] = Array.from({ length: ROWS }, () => [])
  const put = (y: number, d: Drawable) => rows[clamp(Math.floor(y + 0.5), 0, ROWS - 1)]?.push(d)
  // Further-back ducklings first, so the line overlaps toward Mama.
  for (let i = state.line.length - 1; i >= 0; i--) {
    const dl = state.line[i]
    if (!dl) continue
    put(hopperPosition(dl).y, (ctx, view, T) => drawLineDuckling(ctx, view, dl, threats.has(dl), T))
  }
  put(duckPosition(state).y, (ctx, view, T) => drawMamaNow(ctx, state, view, T))
  return rows
}

function drawLineDuckling(ctx: CanvasRenderingContext2D, view: View, dl: WaddleState['line'][number], scared: boolean, T: number): void {
  const pos = hopperPosition(dl)
  const hopping = dl.hop < 1
  const dist = Math.hypot(dl.x - dl.fromX, dl.y - dl.fromY)
  const lift = hopping ? Math.sin(dl.hop * Math.PI) * T * (0.12 + Math.min(0.2, dist * 0.06)) : 0
  // Freshly picked up: still in the nest, peeking out beside Mama.
  const nudge = dl.fresh ? -0.3 : 0
  const swimming = !hopping && dl.y === POND_ROW
  const x = (pos.x + 0.5 + nudge) * T
  const y = (pos.y + 0.6) * T
  drawDuckling(ctx, x, y, T * 0.24, {
    facingLeft: view.lineLeft.get(dl.nest) ?? false,
    mood: scared ? 'scared' : 'following',
    time: view.time + dl.nest * 0.9,
    lift,
    swimming,
  })
  if (scared) {
    const pulse = 1 + Math.sin(view.time * 16) * 0.15
    bubble(ctx, x + T * 0.18, y - T * 0.62 - lift, T * 0.22 * pulse, '!', T)
  }
}

function facingOf(state: WaddleState): Facing {
  const f = state.duck.facing
  return f.x < 0 ? 'left' : f.x > 0 ? 'right' : f.y < 0 ? 'up' : 'down'
}

function drawMamaNow(ctx: CanvasRenderingContext2D, state: WaddleState, view: View, T: number): void {
  const d = state.duck
  const pos = duckPosition(state)
  const hopping = d.hop < 1
  const bumped = state.phase === 'bumped' || state.phase === 'over'
  const sunk = bumped && view.sweptAway
  const lift = hopping ? Math.sin(d.hop * Math.PI) * T * (d.flying ? 0.6 : 0.18) : 0
  const mood: MamaMood = bumped ? 'dizzy' : view.joy > 0 ? 'joy' : danger(state, d) ? 'worried' : 'calm'
  drawMama(ctx, (pos.x + 0.5) * T, (pos.y + 0.58) * T, T, {
    facing: bumped ? 'down' : facingOf(state),
    lift: sunk ? -T * 0.1 : lift,
    squash: hopping ? 1 - Math.sin(d.hop * Math.PI) * 0.12 : state.phase === 'bumped' && !sunk ? 0.85 : 1,
    flying: d.flying,
    swimming: sunk || (!hopping && d.y === POND_ROW),
    mood,
    time: view.time,
    spin: sunk ? Math.sin(view.time * 9) * 0.5 : 0,
  })
  // A thumb holding after a swipe: the ring fills, then the hops repeat.
  if (view.holdCharge > 0.15 && state.phase === 'play') {
    const cx = (pos.x + 0.5) * T
    const cy = (pos.y + 0.86) * T
    ctx.save()
    ctx.lineCap = 'round'
    ctx.lineWidth = Math.max(2, T * 0.06)
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)'
    ctx.beginPath()
    ctx.ellipse(cx, cy, T * 0.42, T * 0.16, 0, 0, Math.PI * 2)
    ctx.stroke()
    ctx.strokeStyle = P.GOLD
    ctx.beginPath()
    ctx.ellipse(cx, cy, T * 0.42, T * 0.16, 0, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * view.holdCharge)
    ctx.stroke()
    ctx.restore()
  }
}

/** Something about to catch a bird: the row, and where the threat is coming from. */
interface Threat { row: number; x: number; from: number }

/**
 * Traffic about to arrive at this bird, or a turtle about to dive under it.
 * The warning window scales with lane speed, so fast lanes warn as early as
 * slow ones (about 0.7 s ahead).
 */
function threatTo(state: WaddleState, h: Hopper): Threat | null {
  const pos = hopperPosition(h)
  const row = Math.round(pos.y)
  const lane = state.lanes.find((l) => l.row === row)
  if (!lane) return null
  const centre = pos.x + 0.5
  for (const t of lane.things) {
    for (const o of [-RING, 0, RING]) {
      const left = t.x + o
      if (lane.kind === 'turtle') {
        if (diveStage(state, t) === 1 && centre > left && centre < left + t.len) return { row, x: pos.x, from: pos.x }
        continue
      }
      if (!isRoad(row)) continue
      // Only what is coming toward the bird counts.
      const ahead = lane.dir > 0 ? centre - (left + t.len) : left - centre
      if (ahead > -0.4 && ahead < Math.max(1.4, lane.speed * 0.7)) {
        return { row, x: pos.x, from: lane.dir > 0 ? left + t.len : left }
      }
    }
  }
  return null
}

function danger(state: WaddleState, h: Hopper): boolean {
  return threatTo(state, h) !== null
}

/** Threats to the line, by duckling. Mama's own peril shows on her face instead. */
function findThreats(state: WaddleState): Map<Hopper, Threat> {
  const found = new Map<Hopper, Threat>()
  if (state.phase !== 'play') return found
  for (const dl of state.line) {
    const t = threatTo(state, dl)
    if (t) found.set(dl, t)
  }
  return found
}

/** Light up the stretch of lane between an oncoming car and the duckling it is about to hit. */
function drawThreatLanes(ctx: CanvasRenderingContext2D, threats: Map<Hopper, Threat>, view: View, layout: Layout): void {
  if (threats.size === 0) return
  const { tile: T, w, ext } = layout
  const pulse = 0.5 + Math.sin(view.time * 14) * 0.5
  ctx.save()
  for (const t of threats.values()) {
    ctx.fillStyle = `rgba(255, 107, 107, ${0.14 + pulse * 0.1})`
    ctx.fillRect(-ext * T, t.row * T, w + ext * T * 2, T)
    const a = Math.min(t.from, t.x + 0.5) * T
    const b = Math.max(t.from, t.x + 0.5) * T
    ctx.fillStyle = `rgba(255, 80, 80, ${0.3 + pulse * 0.25})`
    ctx.fillRect(a, t.row * T + T * 0.08, Math.max(T * 0.3, b - a), T * 0.84)
  }
  ctx.restore()
}

function drawSwimmers(ctx: CanvasRenderingContext2D, view: View, T: number): void {
  let i = 0
  for (const [nest, s] of view.swimmers) {
    // After a delivery the whole pond family bobs and splashes for joy.
    const hop = view.cheer > 0 ? Math.abs(Math.sin(view.time * 9 + nest * 1.3)) * T * 0.18 * Math.min(1, view.cheer) : 0
    const y = (POND_ROW + 0.55) * T + Math.sin(view.time * 3 + nest) * T * 0.03 - hop
    drawDuckling(ctx, (s.x + 0.5) * T, y, T * 0.18, {
      facingLeft: s.vx < 0, mood: 'happy', time: view.time + i, swimming: hop < T * 0.04,
    })
    i++
  }
}

function drawRunaways(ctx: CanvasRenderingContext2D, view: View, T: number): void {
  for (const r of view.runaways) {
    const t = r.age / r.life
    const ease = 1 - (1 - t) * (1 - t)
    const col = NEST_COLS[r.nest] ?? 0
    const x = r.x + (col - r.x) * ease
    const y = r.y + (NEST_ROW - r.y) * ease
    drawDuckling(ctx, (x + 0.5) * T, (y + 0.6) * T, T * 0.24, {
      facingLeft: col < r.x, mood: 'scared', time: view.time * 1.5,
      lift: Math.abs(Math.sin(t * Math.PI * 6)) * T * 0.18,
    })
  }
}

/** A dashed ring where a flap would land, whenever one is charged. */
function drawFlapPreview(ctx: CanvasRenderingContext2D, state: WaddleState, view: View, T: number): void {
  const target = flapTarget(state)
  if (!target || state.duck.hop < 1) return
  const x = (target.x + 0.5) * T
  const y = (target.y + 0.6) * T
  ctx.save()
  ctx.globalAlpha = 0.55 + Math.sin(view.time * 5) * 0.15
  ctx.setLineDash([T * 0.1, T * 0.08])
  ctx.lineDashOffset = -view.time * T * 0.3
  ctx.strokeStyle = '#ffffff'
  ctx.lineWidth = Math.max(1.5, T * 0.05)
  ctx.beginPath()
  ctx.ellipse(x, y, T * 0.34, T * 0.2, 0, 0, Math.PI * 2)
  ctx.stroke()
  ctx.restore()
}

/* ------------------------------------------------------------------ strip */

/**
 * Lives, the family and what the current line would pay. Under the board in
 * portrait: lives left, family right, the line's worth between. Beside it on a
 * short landscape screen: lives stacked on the left flank, family on the right.
 */
function drawStrip(ctx: CanvasRenderingContext2D, state: WaddleState, view: View, layout: Layout): void {
  const { ox, oy, w, h, tile: T, side, ext } = layout
  const livesCount = Math.max(0, state.lives)
  const baseS = side ? 11 : clamp(T * 0.3, 8, 13)
  const s = !side && livesCount > 3 ? baseS * 0.82 : baseS
  const lifeStep = !side && livesCount > 3 ? s * 2.15 : s * 2.6
  const r = baseS * 0.62
  const flank = ext * T + 18
  const lifeAt = (i: number): [number, number] => side
    ? [ox - flank - s * 1.6, oy + h - s - 4 - i * s * 2.4]
    : [ox + s + 4 + i * lifeStep, oy + h + 16]
  const nestAt = (i: number): [number, number] => side
    ? [ox + w + flank + r, oy + h - r - 6 - (NEST_COLS.length - 1 - i) * r * 3]
    : [ox + w - r * 1.5 - (NEST_COLS.length - 1 - i) * r * 3.1, oy + h + 16]

  for (let i = 0; i < livesCount; i++) {
    const [x, y] = lifeAt(i)
    ctx.beginPath()
    ctx.arc(x, y, s, 0, Math.PI * 2)
    ctx.fillStyle = P.MAMA
    ctx.fill()
    ctx.strokeStyle = P.INK
    ctx.lineWidth = ink(T) * 0.8
    ctx.stroke()
    ctx.beginPath()
    ctx.ellipse(x + s * 1.05, y + s * 0.15, s * 0.55, s * 0.28, 0, 0, Math.PI * 2)
    ctx.fillStyle = P.BILL
    ctx.fill()
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(x + s * 0.3, y - s * 0.2, s * 0.17, 0, Math.PI * 2)
    ctx.fillStyle = P.INK
    ctx.fill()
  }

  state.nests.forEach((n, i) => {
    const [x, y] = nestAt(i)
    ctx.save()
    ctx.globalAlpha = n === 'waiting' ? 0.35 : 1
    drawDuckling(ctx, x, y + r * 0.2, r, {
      facingLeft: false, mood: n === 'home' ? 'happy' : n === 'following' ? 'excited' : 'waiting', time: view.time + i, flat: true,
    })
    ctx.restore()
  })

  const family = state.line.length + state.trip
  if (family > 0) {
    ctx.save()
    ctx.font = `800 ${Math.round(clamp(T * 0.32, 11, 15))}px ${P.FONT}`
    ctx.textBaseline = 'middle'
    ctx.lineJoin = 'round'
    const text = `LINE OF ${family}  ×${family * family}`
    const fy = nestAt(0)[1]
    const leftBound = livesCount > 0 ? lifeAt(livesCount - 1)[0] + s * 1.9 : ox + 8
    const rightBound = nestAt(0)[0] - r * 1.6
    const maxW = side ? undefined : Math.max(60, rightBound - leftBound - 8)
    const x = side ? ox + w + flank : (leftBound + rightBound) / 2
    const y = side ? fy - r * 3 : oy + h + 17
    ctx.textAlign = side ? 'left' : 'center'
    ctx.lineWidth = 4
    ctx.strokeStyle = P.INK
    if (maxW !== undefined) ctx.strokeText(text, x, y, maxW)
    else ctx.strokeText(text, x, y)
    ctx.fillStyle = family >= 3 ? P.GOLD : '#ffffff'
    if (maxW !== undefined) ctx.fillText(text, x, y, maxW)
    else ctx.fillText(text, x, y)
    ctx.restore()
  }
}

function hintShowing(state: WaddleState, view: View): boolean {
  return (state.phase === 'play' && view.coach !== undefined)
    || (state.level === 1 && state.stats.delivered === 0 && state.phase === 'play')
}

/**
 * Level 1 teaches itself with a short hint until the first family gets home,
 * and a brief coaching prompt appears after a line break or early road bump.
 * On touch it stays left of the FLAP button, breaking onto two lines at the
 * "·"; on a landscape screen it sits on the board's left flank.
 */
function drawHint(ctx: CanvasRenderingContext2D, state: WaddleState, view: View, layout: Layout, width: number): void {
  if (!hintShowing(state, view)) return
  const waiting = state.nests.some((s) => s === 'waiting')
  const coaching = view.coach !== undefined
  const text = view.coach?.text ?? (
    state.line.length === 0 && state.trip === 0
      ? (view.touch ? 'SWIPE OR TAP TO HOP · FETCH A DUCKLING' : 'ARROWS OR CLICK TO HOP · FETCH A DUCKLING')
      : state.duck.y === NEST_ROW && waiting
        ? 'MORE DUCKLINGS PAY MORE · BUT THE LINE GROWS'
        : 'LEAD THE LINE HOME · TO THE POND'
  )
  const size = Math.round(clamp(layout.tile * 0.3, 11, 14))
  ctx.save()
  ctx.textBaseline = 'middle'
  ctx.font = `700 ${size}px ${P.FONT}`
  const fade = view.coach && view.coach.timer < 0.6 ? view.coach.timer / 0.6 : 1
  ctx.globalAlpha = (coaching ? 0.92 : 0.75 + Math.sin(view.time * 4) * 0.2) * fade
  ctx.fillStyle = coaching ? P.GOLD : '#ffffff'

  const left = 12
  let right = width - 12
  let top = layout.oy + layout.h + 40
  if (layout.side) {
    right = layout.ox - layout.ext * layout.tile - 20
    top = layout.oy + layout.h * 0.45
  } else if (view.touch) {
    right = width - 150
  }
  const room = right - left
  const lines = ctx.measureText(text).width <= room ? [text] : text.split(' · ')
  ctx.textAlign = 'center'
  lines.forEach((line, i) => ctx.fillText(line, (left + right) / 2, top + i * (size + 5), room))
  ctx.restore()
}