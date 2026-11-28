import {
  COLS, NEST_COLS, NEST_ROW, POND_ROW, ROWS, RING,
  diveStage, duckPosition, flapTarget, hopperPosition, isRoad,
  type Hopper, type Lane, type WaddleState,
} from './simulation.ts'
import type { Juice } from '../../lib/juice.ts'
import { clamp } from '../../lib/math.ts'
import * as P from './art/palette.ts'
import { drawFrame, drawWater, paintScenery, paintVeil, type Layout } from './art/scenery.ts'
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
 */
export function computeLayout(width: number, height: number, touch = false): Layout {
  const top = width < 560 ? 88 : 104
  const bottom = touch ? 140 : 58
  const tile = Math.max(8, Math.min((width - 12) / COLS, (height - top - bottom) / ROWS))
  const w = tile * COLS
  const h = tile * ROWS
  const ox = (width - w) / 2
  const slack = touch ? 0 : Math.max(0, (height - top - bottom - h) / 2)
  return { tile, w, h, ox, oy: top + slack, ext: Math.min(2.5, ox / tile) }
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
  scenery?: HTMLCanvasElement
  veil?: HTMLCanvasElement
  sceneryKey: string
}

export function createView(touch = false): View {
  return {
    time: 0, popups: [], particles: [], runaways: [], swimmers: new Map(), lineLeft: new Map(),
    joy: 0, touch, sweptAway: false, holdCharge: 0, sceneryKey: '',
  }
}

export function addPopup(view: View, x: number, y: number, text: string, colour: string, size = 1): void {
  view.popups.push({ x, y, text, colour, size, age: 0, life: 1.1 + size * 0.25 })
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
    ctx.fillStyle = P.BACKDROP_BOTTOM
    ctx.fillRect(0, 0, width, height)
  }
  cacheScenery(view, layout, width, height)
  if (view.scenery) ctx.drawImage(view.scenery, sx, sy, width, height)

  ctx.save()
  ctx.translate(ox + sx, oy + sy)
  ctx.beginPath()
  ctx.rect(-ext * T, 0, w + ext * T * 2, h)
  ctx.clip()

  drawWater(ctx, state, view.time, layout)
  drawSwimmers(ctx, view, T)
  drawFlapPreview(ctx, state, view, T)

  // Row by row, so whatever is further down the screen overlaps what is behind it.
  const hoppers = hopperRows(state)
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
  drawPopups(ctx, view.popups, T)
  ctx.restore()

  drawStrip(ctx, state, view, layout)
  drawHint(ctx, state, view, layout, width)
  if (view.touch) drawSwipePad(ctx, view, layout, width, height)
  drawBanner(ctx, view.banner, ox + w / 2, oy + h * 0.42, w)
}

/**
 * A faint pad marking the empty space under the board as somewhere to swipe,
 * so the thumb never has to cover the board. The whole canvas takes swipes;
 * this is only a suggestion. Kept clear of the FLAP button on the right.
 */
function drawSwipePad(ctx: CanvasRenderingContext2D, view: View, layout: Layout, width: number, height: number): void {
  const top = layout.oy + layout.h + 62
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
  ctx.fillText('SWIPE', cx, cy)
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

/** Static scenery and the edge veil, repainted only when the canvas size changes. */
function cacheScenery(view: View, layout: Layout, width: number, height: number): void {
  const dpr = typeof window === 'undefined' ? 1 : Math.min(window.devicePixelRatio || 1, 2)
  const key = `${width}x${height}@${dpr}:${layout.tile.toFixed(2)}`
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
  paint(view.scenery, (c) => paintScenery(c, layout, width, height))
  paint(view.veil, (c) => paintVeil(c, layout, width, height))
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
function hopperRows(state: WaddleState): Drawable[][] {
  const rows: Drawable[][] = Array.from({ length: ROWS }, () => [])
  const put = (y: number, d: Drawable) => rows[clamp(Math.floor(y + 0.5), 0, ROWS - 1)]?.push(d)
  // Further-back ducklings first, so the line overlaps toward Mama.
  for (let i = state.line.length - 1; i >= 0; i--) {
    const dl = state.line[i]
    if (!dl) continue
    put(hopperPosition(dl).y, (ctx, view, T) => drawLineDuckling(ctx, state, view, dl, T))
  }
  put(duckPosition(state).y, (ctx, view, T) => drawMamaNow(ctx, state, view, T))
  return rows
}

function drawLineDuckling(ctx: CanvasRenderingContext2D, state: WaddleState, view: View, dl: WaddleState['line'][number], T: number): void {
  const pos = hopperPosition(dl)
  const hopping = dl.hop < 1
  const dist = Math.hypot(dl.x - dl.fromX, dl.y - dl.fromY)
  const lift = hopping ? Math.sin(dl.hop * Math.PI) * T * (0.12 + Math.min(0.2, dist * 0.06)) : 0
  // Freshly picked up: still in the nest, peeking out beside Mama.
  const nudge = dl.fresh ? -0.3 : 0
  const swimming = !hopping && dl.y === POND_ROW
  const scared = danger(state, dl)
  const x = (pos.x + 0.5 + nudge) * T
  const y = (pos.y + 0.6) * T
  drawDuckling(ctx, x, y, T * 0.24, {
    facingLeft: view.lineLeft.get(dl.nest) ?? false,
    mood: scared ? 'scared' : 'following',
    time: view.time + dl.nest * 0.9,
    lift,
    swimming,
  })
  if (scared) bubble(ctx, x + T * 0.12, y - T * 0.5 - lift, T * 0.12, '!', T)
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

/** Traffic about to arrive, or a turtle about to dive, right where this bird is. */
function danger(state: WaddleState, h: Hopper): boolean {
  const pos = hopperPosition(h)
  const row = Math.round(pos.y)
  const lane = state.lanes.find((l) => l.row === row)
  if (!lane) return false
  for (const t of lane.things) {
    for (const o of [-RING, 0, RING]) {
      const left = t.x + o
      if (lane.kind === 'turtle') {
        if (diveStage(state, t) === 1 && pos.x + 0.5 > left && pos.x + 0.5 < left + t.len) return true
        continue
      }
      if (!isRoad(row)) continue
      // Only what is coming toward the bird counts.
      const ahead = lane.dir > 0 ? pos.x + 0.5 - (left + t.len) : left - (pos.x + 0.5)
      if (ahead > -0.4 && ahead < 1.4) return true
    }
  }
  return false
}

function drawSwimmers(ctx: CanvasRenderingContext2D, view: View, T: number): void {
  let i = 0
  for (const [nest, s] of view.swimmers) {
    const y = (POND_ROW + 0.55) * T + Math.sin(view.time * 3 + nest) * T * 0.03
    drawDuckling(ctx, (s.x + 0.5) * T, y, T * 0.16, {
      facingLeft: s.vx < 0, mood: 'happy', time: view.time + i, swimming: true,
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

/** Lives on the left, the family on the right, and what the current line would pay in between. */
function drawStrip(ctx: CanvasRenderingContext2D, state: WaddleState, view: View, layout: Layout): void {
  const { ox, oy, w, h, tile: T } = layout
  const y = oy + h + 16
  const s = clamp(T * 0.3, 8, 13)

  for (let i = 0; i < Math.max(0, state.lives); i++) {
    const x = ox + s + 4 + i * s * 2.6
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

  const r = s * 0.62
  state.nests.forEach((n, i) => {
    const x = ox + w - r * 1.5 - (NEST_COLS.length - 1 - i) * r * 3.1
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
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.lineJoin = 'round'
    const text = `LINE OF ${family}  ×${family * family}`
    ctx.lineWidth = 4
    ctx.strokeStyle = P.INK
    ctx.strokeText(text, ox + w / 2, y + 1)
    ctx.fillStyle = family >= 3 ? P.GOLD : '#ffffff'
    ctx.fillText(text, ox + w / 2, y + 1)
    ctx.restore()
  }
}

function hintShowing(state: WaddleState): boolean {
  return state.level === 1 && state.stats.delivered === 0 && state.phase === 'play'
}

/** Level 1 teaches itself with one line under the strip, until the first family gets home. */
function drawHint(ctx: CanvasRenderingContext2D, state: WaddleState, view: View, layout: Layout, width: number): void {
  if (!hintShowing(state)) return
  const waiting = state.nests.some((s) => s === 'waiting')
  const text = state.line.length === 0 && state.trip === 0
    ? (view.touch ? 'SWIPE OR TAP TO HOP · FETCH A DUCKLING' : 'ARROWS HOP · FETCH A DUCKLING')
    : state.duck.y === NEST_ROW && waiting
      ? 'MORE DUCKLINGS PAY MORE — BUT THE LINE GROWS'
      : 'LEAD THE LINE HOME TO THE POND'
  ctx.save()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = `700 ${Math.round(clamp(layout.tile * 0.3, 11, 14))}px ${P.FONT}`
  ctx.globalAlpha = 0.75 + Math.sin(view.time * 4) * 0.2
  ctx.fillStyle = '#ffffff'
  ctx.fillText(text, width / 2, layout.oy + layout.h + 40, width - 16)
  ctx.restore()
}
