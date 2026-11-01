import {
  CAPTURE_CELLS, CLAIMED, COLS, INTERIOR, QIX_HIT, ROWS, TARGET,
  cellX, cellY, claimedPercent, index, isCoast, qixLineDistance,
  type CleaveState, type Qix,
} from './simulation.ts'
import { glowDot, neonCircle, neonLine, neonPolyline, strokeNeonPath } from '../../lib/neon.ts'
import { renderParticles, type Juice } from '../../lib/juice.ts'
import { angleDelta, clamp } from '../../lib/math.ts'

/**
 * One land colour per level, cycling. Every character keeps one colour of its
 * own that no level ever uses: line pink, jellyfish violet, Sparx orange, gems
 * gold, ship white.
 */
export const LEVEL_COLOURS = ['#00e5ff', '#7dff5c', '#3d7bff', '#00ffa8'] as const
const LINE_COLOUR = '#ff2a6d'
const QIX_COLOUR = '#c86bff'
const QIX_FILL = '#2a0d45'
const SHIP_COLOUR = '#ffffff'
const SPARX_COLOUR = '#ff7a1a'
const GEM_COLOUR = '#ffd84a'
const FONT = 'Orbitron, "Segoe UI", monospace'

export function levelColour(level: number): string {
  return LEVEL_COLOURS[(level - 1) % LEVEL_COLOURS.length] ?? '#00e5ff'
}

export interface Layout {
  cell: number
  ox: number
  oy: number
  w: number
  h: number
}

/** Fit the board below the HUD and above the lives/progress strip. */
export function computeLayout(width: number, height: number): Layout {
  const top = width < 560 ? 92 : 104
  const bottom = 52
  const side = 14
  const cell = Math.max(2, Math.min((width - side * 2) / COLS, (height - top - bottom) / ROWS))
  const w = cell * COLS
  const h = cell * ROWS
  return { cell, w, h, ox: (width - w) / 2, oy: top + Math.max(0, (height - top - bottom - h) / 2) }
}

interface Popup {
  x: number
  y: number
  text: string
  colour: string
  size: number
  age: number
  life: number
}

interface Flash {
  cells: number[]
  ox: number
  oy: number
  age: number
  colour: string
}

interface Unzip {
  points: { x: number; y: number }[]
  age: number
}

interface Banner {
  title: string
  sub: string
  colour: string
  age: number
  life: number
}

export interface View {
  layer?: HTMLCanvasElement
  layerKey: string
  popups: Popup[]
  flashes: Flash[]
  unzips: Unzip[]
  banner?: Banner
  /** Recent Qix positions, newest first, for a faint motion smear. */
  ghosts: { x: number; y: number }[][]
  ghostClock: number
  /** The ship turns smoothly rather than snapping between four headings. */
  shipAngle: number
  time: number
  scanlines?: CanvasPattern | null
}

export function createView(): View {
  return {
    layerKey: '', popups: [], flashes: [], unzips: [], ghosts: [], ghostClock: 0,
    shipAngle: -Math.PI / 2, time: 0,
  }
}

export function addPopup(view: View, x: number, y: number, text: string, colour: string, size = 1): void {
  view.popups.push({ x, y, text, colour, size, age: 0, life: 1.3 + size * 0.25 })
}

export function addFlash(view: View, cells: number[], ox: number, oy: number, colour: string): void {
  view.flashes.push({ cells, ox, oy, age: 0, colour })
}

export function addUnzip(view: View, trail: number[], startX: number, startY: number): void {
  if (trail.length === 0) return
  const points = [{ x: startX + 0.5, y: startY + 0.5 }, ...trail.map((c) => ({ x: cellX(c) + 0.5, y: cellY(c) + 0.5 }))]
  view.unzips.push({ points, age: 0 })
}

export function showBanner(view: View, title: string, sub: string, colour: string, life = 1.6): void {
  view.banner = { title, sub, colour, age: 0, life }
}

/** Advance presentation-only animation. Called at the simulation rate. */
export function updateView(view: View, state: CleaveState, dt: number): void {
  view.time += dt
  for (const p of view.popups) p.age += dt
  view.popups = view.popups.filter((p) => p.age < p.life)
  for (const f of view.flashes) f.age += dt
  view.flashes = view.flashes.filter((f) => f.age < 1.4)
  for (const u of view.unzips) u.age += dt
  view.unzips = view.unzips.filter((u) => u.age < 0.9)
  if (view.banner) {
    view.banner.age += dt
    if (view.banner.age >= view.banner.life) view.banner = undefined
  }

  const dir = state.player.dir
  const target = Math.atan2(dir.y, dir.x)
  view.shipAngle += angleDelta(view.shipAngle, target) * (1 - Math.exp(-dt * 22))

  view.ghostClock += dt
  if (view.ghostClock >= 1 / 20) {
    view.ghostClock = 0
    view.ghosts.length = state.qix.length
    state.qix.forEach((q, i) => {
      const trail = view.ghosts[i] ?? []
      trail.unshift({ x: q.x, y: q.y })
      if (trail.length > 5) trail.length = 5
      view.ghosts[i] = trail
    })
  }
}

export function render(
  ctx: CanvasRenderingContext2D,
  state: CleaveState,
  view: View,
  juice: Juice,
  width: number,
  height: number,
): void {
  const layout = computeLayout(width, height)
  const { cell, ox, oy, w, h } = layout
  const colour = levelColour(state.level)

  ctx.fillStyle = '#03040a'
  ctx.fillRect(0, 0, width, height)

  ctx.save()
  ctx.translate(ox + juice.shakeX, oy + juice.shakeY)

  drawLand(ctx, state, view, layout, colour)
  drawFlashes(ctx, view, cell)
  drawGems(ctx, state, view, cell)
  drawLine(ctx, state, view, cell)
  drawUnzips(ctx, view, cell)
  drawSparx(ctx, state, view, cell)
  drawQix(ctx, state, view, cell)
  drawPlayer(ctx, state, view, cell)
  renderParticles(ctx, juice.particles)
  drawHint(ctx, state, view, cell, w)
  drawPopups(ctx, view, cell)

  ctx.restore()

  drawStrip(ctx, state, view, layout, colour)
  drawBanner(ctx, view, width, oy + h / 2, w)
  drawScanlines(ctx, view, width, height)
}

/**
 * Land is redrawn into an offscreen layer only when it changes. A fill can
 * claim two thousand cells; redrawing every one every frame would be waste.
 */
function drawLand(
  ctx: CanvasRenderingContext2D,
  state: CleaveState,
  view: View,
  layout: Layout,
  colour: string,
): void {
  const { cell, w, h } = layout
  const dpr = typeof window === 'undefined' ? 1 : Math.min(window.devicePixelRatio || 1, 2)
  const key = `${state.version}:${state.level}:${cell.toFixed(3)}:${dpr}`
  if (view.layerKey !== key || !view.layer) {
    view.layer ??= document.createElement('canvas')
    view.layer.width = Math.ceil(w * dpr)
    view.layer.height = Math.ceil(h * dpr)
    const layerCtx = view.layer.getContext('2d')
    if (layerCtx) {
      layerCtx.setTransform(dpr, 0, 0, dpr, 0, 0)
      paintLand(layerCtx, state, cell, colour)
    }
    view.layerKey = key
  }
  ctx.drawImage(view.layer, 0, 0, w, h)
}

function paintLand(ctx: CanvasRenderingContext2D, state: CleaveState, cell: number, colour: string): void {
  const { grid } = state
  const w = COLS * cell
  const h = ROWS * cell

  // The field: deep space with a faint dot grid so motion reads against it.
  const sky = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.max(w, h) * 0.7)
  sky.addColorStop(0, '#0b0f26')
  sky.addColorStop(1, '#04050d')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, w, h)
  ctx.fillStyle = 'rgba(140, 170, 255, 0.10)'
  for (let y = 1; y < ROWS - 1; y += 2) {
    for (let x = 1; x < COLS - 1; x += 2) {
      ctx.fillRect((x + 0.5) * cell - 0.75, (y + 0.5) * cell - 0.75, 1.5, 1.5)
    }
  }

  // Claimed land as horizontal runs, used both to fill and to clip the hatch.
  const runs = new Path2D()
  for (let y = 0; y < ROWS; y++) {
    let start = -1
    for (let x = 0; x <= COLS; x++) {
      const claimed = x < COLS && grid[index(x, y)] === CLAIMED
      if (claimed && start < 0) start = x
      if (!claimed && start >= 0) {
        runs.rect(start * cell, y * cell, (x - start) * cell + 0.5, cell + 0.5)
        start = -1
      }
    }
  }

  ctx.save()
  ctx.fillStyle = colour
  ctx.globalAlpha = 0.22
  ctx.fill(runs)
  ctx.globalAlpha = 1
  ctx.clip(runs)
  ctx.strokeStyle = colour
  ctx.globalAlpha = 0.3
  ctx.lineWidth = Math.max(1, cell * 0.14)
  ctx.beginPath()
  const spacing = Math.max(4, cell * 0.9)
  for (let d = -h; d < w; d += spacing) {
    ctx.moveTo(d, h)
    ctx.lineTo(d + h, 0)
  }
  ctx.stroke()
  ctx.restore()

  // The coastline: every edge where land meets field, stroked once as neon.
  ctx.beginPath()
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      if (grid[index(x, y)] !== CLAIMED) continue
      const px = x * cell
      const py = y * cell
      if (x > 0 && grid[index(x - 1, y)] !== CLAIMED) { ctx.moveTo(px, py); ctx.lineTo(px, py + cell) }
      if (x < COLS - 1 && grid[index(x + 1, y)] !== CLAIMED) { ctx.moveTo(px + cell, py); ctx.lineTo(px + cell, py + cell) }
      if (y > 0 && grid[index(x, y - 1)] !== CLAIMED) { ctx.moveTo(px, py); ctx.lineTo(px + cell, py) }
      if (y < ROWS - 1 && grid[index(x, y + 1)] !== CLAIMED) { ctx.moveTo(px, py + cell); ctx.lineTo(px + cell, py + cell) }
    }
  }
  strokeNeonPath(ctx, { color: colour, width: Math.max(1.2, cell * 0.16), glow: 1.1 })

  ctx.beginPath()
  ctx.rect(0.5, 0.5, w - 1, h - 1)
  strokeNeonPath(ctx, { color: colour, width: Math.max(1.5, cell * 0.2), glow: 1.3 })

  // Rails: old lines and border now buried inland are still walkable, so they
  // must be visible. A thin centreline through each, joined to its neighbours.
  const edge = state.edge
  ctx.beginPath()
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const c = index(x, y)
      if (!edge[c] || isCoast(grid, c)) continue
      const cx = (x + 0.5) * cell
      const cy = (y + 0.5) * cell
      if (x < COLS - 1 && edge[c + 1]) { ctx.moveTo(cx, cy); ctx.lineTo(cx + cell, cy) }
      if (y < ROWS - 1 && edge[c + COLS]) { ctx.moveTo(cx, cy); ctx.lineTo(cx, cy + cell) }
      if (x > 0 && edge[c - 1] && isCoast(grid, c - 1)) { ctx.moveTo(cx, cy); ctx.lineTo(cx - cell, cy) }
      if (y > 0 && edge[c - COLS] && isCoast(grid, c - COLS)) { ctx.moveTo(cx, cy); ctx.lineTo(cx, cy - cell) }
    }
  }
  strokeNeonPath(ctx, { color: colour, width: Math.max(1, cell * 0.12), glow: 0.7, alpha: 0.75 })
}

/** Newly claimed land floods out from where the line closed, as a bright wave. */
function drawFlashes(ctx: CanvasRenderingContext2D, view: View, cell: number): void {
  if (view.flashes.length === 0) return
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  for (const flash of view.flashes) {
    ctx.fillStyle = flash.colour
    for (const c of flash.cells) {
      const x = cellX(c)
      const y = cellY(c)
      const t = flash.age - Math.hypot(x - flash.ox, y - flash.oy) * 0.011
      if (t < 0 || t > 0.45) continue
      ctx.globalAlpha = 0.85 * (1 - t / 0.45)
      ctx.fillRect(x * cell, y * cell, cell + 0.5, cell + 0.5)
    }
  }
  ctx.restore()
}

/** A cut jewel: flat table, faceted crown, pointed pavilion. */
function drawJewel(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, alpha = 1): void {
  const girdle = y - s * 0.12
  const table = y - s * 0.5
  const culet = y + s * 0.62
  const outline = [
    { x: x - s * 0.62, y: girdle },
    { x: x - s * 0.34, y: table },
    { x: x + s * 0.34, y: table },
    { x: x + s * 0.62, y: girdle },
    { x, y: culet },
  ]
  ctx.save()
  ctx.beginPath()
  outline.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)))
  ctx.closePath()
  ctx.fillStyle = GEM_COLOUR
  ctx.globalAlpha = 0.28 * alpha
  ctx.fill()
  ctx.restore()
  neonPolyline(ctx, outline, { color: GEM_COLOUR, width: Math.max(1.2, s * 0.1), glow: 1.2, close: true, alpha })
  ctx.save()
  ctx.strokeStyle = '#fff4c2'
  ctx.globalAlpha = 0.7 * alpha
  ctx.lineWidth = Math.max(0.8, s * 0.05)
  ctx.beginPath()
  ctx.moveTo(x - s * 0.62, girdle); ctx.lineTo(x + s * 0.62, girdle)
  ctx.moveTo(x - s * 0.34, table); ctx.lineTo(x - s * 0.15, girdle); ctx.lineTo(x, culet)
  ctx.moveTo(x + s * 0.34, table); ctx.lineTo(x + s * 0.15, girdle); ctx.lineTo(x, culet)
  ctx.moveTo(x - s * 0.15, girdle); ctx.lineTo(x, table); ctx.lineTo(x + s * 0.15, girdle)
  ctx.stroke()
  ctx.restore()
}

/** A four-point twinkle. */
function drawTwinkle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, alpha: number): void {
  if (alpha <= 0) return
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = alpha
  ctx.fillStyle = '#ffffff'
  ctx.beginPath()
  ctx.moveTo(x, y - r)
  ctx.quadraticCurveTo(x, y, x + r, y)
  ctx.quadraticCurveTo(x, y, x, y + r)
  ctx.quadraticCurveTo(x, y, x - r, y)
  ctx.quadraticCurveTo(x, y, x, y - r)
  ctx.fill()
  ctx.restore()
}

function drawGems(ctx: CanvasRenderingContext2D, state: CleaveState, view: View, cell: number): void {
  for (const [i, gem] of state.gems.entries()) {
    if (gem.taken) continue
    const bob = Math.sin(view.time * 3 + i * 1.7) * cell * 0.15
    const x = (gem.x + 0.5) * cell
    const y = (gem.y + 0.5) * cell + bob
    const s = cell * 1.25
    glowDot(ctx, x, y, cell * 0.35, GEM_COLOUR, 0.5)
    drawJewel(ctx, x, y, s)
    const twinkle = Math.sin(view.time * 2.2 + i * 2.4)
    drawTwinkle(ctx, x + s * 0.35, y - s * 0.45, cell * 0.55, Math.max(0, twinkle - 0.4) * 1.6)
  }
}

function playerPosition(state: CleaveState): { x: number; y: number } {
  const p = state.player
  const t = clamp(p.progress, 0, 1)
  return { x: p.px + (p.x - p.px) * t + 0.5, y: p.py + (p.y - p.py) * t + 0.5 }
}

/** 0..1 — how close the nearest Qix is to any part of the line. */
function lineDanger(state: CleaveState): number {
  if (!state.player.drawing) return 0
  return clamp(1 - (qixLineDistance(state) - QIX_HIT) / 5, 0, 1)
}

function drawLine(ctx: CanvasRenderingContext2D, state: CleaveState, view: View, cell: number): void {
  const player = state.player
  if (!player.drawing || state.trail.length === 0) return
  const points = [{ x: (player.startX + 0.5) * cell, y: (player.startY + 0.5) * cell }]
  // The last line cell is the one the ship is moving into; the ship itself
  // draws the end of the line, so the stroke never runs ahead of it.
  for (let i = 0; i < state.trail.length - 1; i++) {
    const c = state.trail[i] as number
    points.push({ x: (cellX(c) + 0.5) * cell, y: (cellY(c) + 0.5) * cell })
  }
  const head = playerPosition(state)
  points.push({ x: head.x * cell, y: head.y * cell })

  const danger = lineDanger(state)
  const flicker = danger > 0 ? 0.75 + Math.sin(view.time * (18 + danger * 30)) * 0.25 : 1
  neonPolyline(ctx, points, {
    color: danger > 0.45 ? '#ff4040' : LINE_COLOUR,
    width: Math.max(1.6, cell * 0.28),
    glow: 1 + danger * 1.5,
    alpha: flicker,
  })
}

/** A lost line unwinds back to where it started, in red. */
function drawUnzips(ctx: CanvasRenderingContext2D, view: View, cell: number): void {
  for (const u of view.unzips) {
    const remaining = Math.ceil(u.points.length * (1 - u.age / 0.6))
    if (remaining < 2) continue
    const pts = u.points.slice(0, remaining).map((p) => ({ x: p.x * cell, y: p.y * cell }))
    neonPolyline(ctx, pts, { color: '#ff3030', width: Math.max(1.6, cell * 0.3), glow: 1.6, alpha: 0.9 })
  }
}

/**
 * The Qix: a neon jellyfish. Its round bell is exactly the collision circle,
 * so what you see is what cuts you. Its eyes follow you; it scowls when your
 * line comes close and panics when its pocket is small enough to trap it.
 */
function drawQix(ctx: CanvasRenderingContext2D, state: CleaveState, view: View, cell: number): void {
  const player = playerPosition(state)
  const danger = lineDanger(state)
  state.qix.forEach((q, i) => {
    const ghosts = view.ghosts[i] ?? []
    ghosts.forEach((g, k) => {
      if (k === 0) return
      neonCircle(ctx, g.x * cell, g.y * cell, QIX_HIT * cell * (1 - k * 0.08), {
        color: QIX_COLOUR, width: 1, glow: 0.6, alpha: 0.14 - k * 0.025,
      })
    })
    drawJellyfish(ctx, q, i, view, cell, player, danger)
  })
}

function drawJellyfish(
  ctx: CanvasRenderingContext2D,
  q: Qix,
  i: number,
  view: View,
  cell: number,
  player: { x: number; y: number },
  danger: number,
): void {
  const R = QIX_HIT * cell
  const x = q.x * cell
  const y = q.y * cell
  const t = view.time * 7 + i * 2
  // Cornered: its pocket is down to about a third of the board.
  const scared = q.room <= Math.max(CAPTURE_CELLS * 2.5, INTERIOR * 0.3)
  const tilt = clamp(Math.cos(q.heading), -1, 1) * 0.18
  const shimmer = 0.85 + Math.sin(view.time * 3 + i) * 0.15

  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(tilt)

  // Short, faint tentacles trailing under the bell — decoration, not reach.
  ctx.save()
  ctx.strokeStyle = QIX_COLOUR
  ctx.lineCap = 'round'
  ctx.globalCompositeOperation = 'lighter'
  for (let k = 0; k < 5; k++) {
    const bx = (-0.5 + k * 0.25) * R
    const by = Math.sqrt(Math.max(0, R * R - bx * bx)) * 0.92
    ctx.beginPath()
    ctx.moveTo(bx, by)
    for (let s = 1; s <= 3; s++) {
      const sy = by + s * R * 0.16
      const sx = bx + Math.sin(t + k * 1.3 + s * 0.9) * R * 0.07 * s
      ctx.lineTo(sx, sy)
    }
    ctx.globalAlpha = 0.25
    ctx.lineWidth = Math.max(2, R * 0.14)
    ctx.stroke()
    ctx.globalAlpha = 0.6
    ctx.lineWidth = Math.max(1, R * 0.05)
    ctx.stroke()
  }
  ctx.restore()

  // The bell is a full circle of exactly the collision radius.
  ctx.beginPath()
  ctx.arc(0, 0, R, 0, Math.PI * 2)
  ctx.fillStyle = QIX_FILL
  ctx.globalAlpha = 0.94
  ctx.fill()
  ctx.globalAlpha = 1
  strokeNeonPath(ctx, { color: QIX_COLOUR, width: Math.max(1.6, R * 0.12), glow: 1.4 * shimmer })

  // A scalloped hem drawn inside the lower half makes it read as a jellyfish.
  ctx.save()
  ctx.beginPath()
  const hem = R * 0.42
  const scallops = 4
  const half = R * 0.9
  ctx.moveTo(half, hem)
  for (let k = 0; k < scallops; k++) {
    const x0 = half - (k * 2 * half) / scallops
    const x1 = half - ((k + 1) * 2 * half) / scallops
    const sway = Math.sin(t + k) * R * 0.05
    ctx.quadraticCurveTo((x0 + x1) / 2, hem + R * 0.22 + sway, x1, hem)
  }
  ctx.strokeStyle = QIX_COLOUR
  ctx.globalAlpha = 0.55
  ctx.lineWidth = Math.max(1, R * 0.07)
  ctx.stroke()
  ctx.restore()

  // A highlight on the dome so it reads as a soft, round body.
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  ctx.strokeStyle = '#ffffff'
  ctx.globalAlpha = 0.35
  ctx.lineWidth = Math.max(1, R * 0.07)
  ctx.beginPath()
  ctx.arc(0, 0, R * 0.75, Math.PI * 1.15, Math.PI * 1.45)
  ctx.stroke()
  ctx.restore()

  // Face. Pupils look at the player.
  const lookX = clamp((player.x - q.x) / 6, -1, 1)
  const lookY = clamp((player.y - q.y) / 6, -1, 1)
  const eyeR = R * (scared ? 0.27 : 0.22)
  const jitter = scared ? Math.sin(view.time * 40) * R * 0.02 : 0
  for (const side of [-1, 1]) {
    const ex = side * R * 0.36 + jitter
    const ey = -R * 0.12
    ctx.beginPath()
    ctx.ellipse(ex, ey, eyeR, eyeR * 1.2, 0, 0, Math.PI * 2)
    ctx.fillStyle = '#ffffff'
    ctx.fill()
    ctx.beginPath()
    const pr = scared ? eyeR * 0.3 : eyeR * 0.55
    ctx.arc(ex + lookX * eyeR * 0.4, ey + lookY * eyeR * 0.45, pr, 0, Math.PI * 2)
    ctx.fillStyle = '#0a0418'
    ctx.fill()

    // Brows: angled down in a scowl when the line is near, raised in panic.
    ctx.beginPath()
    if (scared) {
      ctx.moveTo(ex - eyeR, ey - eyeR * 1.55)
      ctx.lineTo(ex + eyeR, ey - eyeR * 1.85 * (side === -1 ? 0.85 : 1.15))
    } else if (danger > 0.2) {
      ctx.moveTo(ex - side * eyeR * 1.1, ey - eyeR * 1.7)
      ctx.lineTo(ex + side * eyeR * 0.9, ey - eyeR * 1.05)
    }
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = Math.max(1.2, R * 0.09)
    ctx.lineCap = 'round'
    ctx.stroke()
  }

  // Mouth: a grin while hunting, a jagged snarl near the line, an "o" in panic.
  ctx.beginPath()
  ctx.strokeStyle = '#ffffff'
  ctx.lineWidth = Math.max(1.2, R * 0.08)
  if (scared) {
    ctx.ellipse(0, R * 0.28, R * 0.1, R * 0.13 + Math.sin(view.time * 12) * R * 0.02, 0, 0, Math.PI * 2)
  } else if (danger > 0.2) {
    const mw = R * 0.36
    ctx.moveTo(-mw, R * 0.24)
    for (let k = 1; k <= 6; k++) ctx.lineTo(-mw + (k * 2 * mw) / 6, R * (k % 2 === 0 ? 0.24 : 0.34))
  } else {
    ctx.arc(0, R * 0.12, R * 0.22, Math.PI * 0.2, Math.PI * 0.8)
  }
  ctx.stroke()

  // A bead of sweat when it is nearly cornered.
  if (scared) {
    const drop = (view.time * 1.5) % 1
    ctx.beginPath()
    ctx.arc(R * 0.85, -R * 0.4 + drop * R * 0.5, R * 0.09, 0, Math.PI * 2)
    ctx.fillStyle = '#9fe8ff'
    ctx.globalAlpha = 1 - drop
    ctx.fill()
    ctx.globalAlpha = 1
  }

  ctx.restore()
}

/** Sparx: angry little balls of static that run along the coast. */
function drawSparx(ctx: CanvasRenderingContext2D, state: CleaveState, view: View, cell: number): void {
  const player = playerPosition(state)
  for (const [i, s] of state.sparx.entries()) {
    const t = clamp(s.progress, 0, 1)
    const cx = s.px + (s.x - s.px) * t + 0.5
    const cy = s.py + (s.y - s.py) * t + 0.5
    const x = cx * cell
    const y = cy * cell
    const r = cell * 1.0
    const time = view.time * 30 + i * 9

    // Crackling fur: a jagged ring that never holds still.
    ctx.beginPath()
    const spikes = 14
    for (let k = 0; k <= spikes * 2; k++) {
      const a = (k / (spikes * 2)) * Math.PI * 2
      const len = k % 2 === 0 ? r * (1.25 + 0.3 * Math.sin(time + k * 2.3)) : r * 0.85
      const px = x + Math.cos(a) * len
      const py = y + Math.sin(a) * len
      if (k === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    }
    ctx.closePath()
    ctx.fillStyle = '#3a1200'
    ctx.globalAlpha = 0.9
    ctx.fill()
    ctx.globalAlpha = 1
    strokeNeonPath(ctx, { color: SPARX_COLOUR, width: Math.max(1, cell * 0.12), glow: 1.4 })

    // A stray arc of lightning.
    if (Math.sin(time * 0.37) > 0.3) {
      const a = time * 0.21
      const pts = [0, 1, 2, 3].map((k) => ({
        x: x + Math.cos(a) * r * (1.2 + k * 0.45) + Math.sin(time + k * 5) * r * 0.25,
        y: y + Math.sin(a) * r * (1.2 + k * 0.45) + Math.cos(time + k * 3) * r * 0.25,
      }))
      neonPolyline(ctx, pts, { color: '#ffe0a0', width: 1, glow: 0.8, alpha: 0.8 })
    }

    // Angry eyes, glaring at the ship.
    const lookX = clamp((player.x - cx) / 5, -1, 1) * r * 0.12
    const lookY = clamp((player.y - cy) / 5, -1, 1) * r * 0.12
    for (const side of [-1, 1]) {
      const ex = x + side * r * 0.32
      const ey = y - r * 0.05
      ctx.beginPath()
      ctx.arc(ex, ey, r * 0.24, 0, Math.PI * 2)
      ctx.fillStyle = '#fff4dc'
      ctx.fill()
      ctx.beginPath()
      ctx.arc(ex + lookX, ey + lookY, r * 0.12, 0, Math.PI * 2)
      ctx.fillStyle = '#1a0500'
      ctx.fill()
      ctx.beginPath()
      ctx.moveTo(ex - side * r * 0.32, ey - r * 0.38)
      ctx.lineTo(ex + side * r * 0.2, ey - r * 0.18)
      ctx.strokeStyle = '#fff4dc'
      ctx.lineWidth = Math.max(1, r * 0.12)
      ctx.lineCap = 'round'
      ctx.stroke()
    }
  }
}

/** The player's ship, pointing along +x. `size` is nose-to-tail half length. */
function shipPath(ctx: CanvasRenderingContext2D, size: number): void {
  ctx.beginPath()
  ctx.moveTo(size, 0)
  ctx.lineTo(-size * 0.65, size * 0.72)
  ctx.lineTo(-size * 0.35, size * 0.26)
  ctx.lineTo(-size * 0.5, 0)
  ctx.lineTo(-size * 0.35, -size * 0.26)
  ctx.lineTo(-size * 0.65, -size * 0.72)
  ctx.closePath()
}

export function drawShip(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, angle: number, size: number,
  options: { flame?: number; colour?: string; time?: number } = {},
): void {
  const { flame = 0, colour = SHIP_COLOUR, time = 0 } = options
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angle)

  if (flame > 0) {
    const len = size * (0.5 + flame * 0.7) * (0.85 + Math.sin(time * 50) * 0.15)
    ctx.beginPath()
    ctx.moveTo(-size * 0.45, -size * 0.18)
    ctx.lineTo(-size * 0.45 - len, 0)
    ctx.lineTo(-size * 0.45, size * 0.18)
    ctx.closePath()
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.fillStyle = flame > 0.8 ? '#ff7ad9' : '#ff9a3c'
    ctx.globalAlpha = 0.85
    ctx.fill()
    ctx.restore()
  }

  shipPath(ctx, size)
  ctx.fillStyle = '#10142e'
  ctx.fill()
  strokeNeonPath(ctx, { color: colour, width: Math.max(1.4, size * 0.14), glow: 1.3 })

  // Cockpit canopy and wingtip lights give it a front and a back.
  ctx.beginPath()
  ctx.ellipse(size * 0.18, 0, size * 0.26, size * 0.14, 0, 0, Math.PI * 2)
  ctx.fillStyle = '#5ff3ff'
  ctx.fill()
  glowDot(ctx, -size * 0.62, size * 0.66, Math.max(1, size * 0.08), '#ff3b5c', 1)
  glowDot(ctx, -size * 0.62, -size * 0.66, Math.max(1, size * 0.08), '#3bff8a', 1)
  ctx.restore()
}

function drawPlayer(ctx: CanvasRenderingContext2D, state: CleaveState, view: View, cell: number): void {
  if (state.phase === 'dying' || state.phase === 'over') return
  if (state.invulnerable > 0 && Math.floor(view.time * 14) % 2 === 0) return
  const pos = playerPosition(state)
  const x = pos.x * cell
  const y = pos.y * cell
  const drawing = state.player.drawing
  const moving = drawing || state.player.progress < 1
  const size = cell * 1.5

  if (!drawing) {
    // A slow pulse ring on land says "this is you" at a glance.
    const ring = (view.time * 1.4) % 1
    neonCircle(ctx, x, y, size * (0.9 + ring * 1.4), { color: '#ffffff', width: 1, glow: 0.6, alpha: 0.45 * (1 - ring) })
  }
  drawShip(ctx, x, y, view.shipAngle, size, {
    flame: state.surging ? 1 : moving ? 0.45 : 0,
    colour: drawing ? '#ffd0e4' : SHIP_COLOUR,
    time: view.time,
  })
}

/** Level 1 teaches itself: two short prompts until the first cut lands. */
function drawHint(ctx: CanvasRenderingContext2D, state: CleaveState, view: View, cell: number, boardW: number): void {
  if (state.level !== 1 || state.stats.cuts > 0 || state.phase !== 'play') return
  const pulse = 0.8 + Math.sin(view.time * 5) * 0.2
  ctx.save()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = `700 ${Math.round(clamp(cell * 1.1, 11, 16))}px ${FONT}`
  ctx.globalAlpha = pulse
  ctx.fillStyle = '#ffffff'
  if (!state.player.drawing) {
    const pos = playerPosition(state)
    ctx.fillText('↑  LEAVE THE EDGE TO DRAW A LINE', clamp(pos.x * cell, 150, boardW - 150), pos.y * cell - cell * 3.2)
  } else {
    ctx.fillText('NOW STEER BACK TO THE EDGE TO FILL', boardW / 2, cell * 3)
  }
  ctx.restore()
}

function drawPopups(ctx: CanvasRenderingContext2D, view: View, cell: number): void {
  ctx.save()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  for (const p of view.popups) {
    const t = p.age / p.life
    const pop = t < 0.12 ? 0.6 + (t / 0.12) * 0.55 : 1.15 - Math.min(0.15, (t - 0.12) * 0.5)
    const size = Math.round(clamp(cell * 1.5, 12, 22) * p.size * pop)
    ctx.font = `900 ${size}px ${FONT}`
    ctx.globalAlpha = t > 0.7 ? 1 - (t - 0.7) / 0.3 : 1
    const x = p.x * cell
    const y = p.y * cell - t * cell * 3
    ctx.lineWidth = 4
    ctx.strokeStyle = 'rgba(3,4,10,0.85)'
    ctx.strokeText(p.text, x, y)
    ctx.fillStyle = p.colour
    ctx.fillText(p.text, x, y)
  }
  ctx.restore()
}

/** Ships in reserve on the left, the claim bar in the middle, gems left on the right. */
function drawStrip(ctx: CanvasRenderingContext2D, state: CleaveState, view: View, layout: Layout, colour: string): void {
  const { ox, oy, w, h } = layout
  const y = oy + h + 24

  for (let i = 0; i < Math.max(0, state.lives); i++) {
    drawShip(ctx, ox + 12 + i * 26, y, -Math.PI / 2, 9)
  }

  const barW = Math.min(w * 0.34, 260)
  const barX = ox + (w - barW) / 2
  const pct = clamp(claimedPercent(state) / 100, 0, 1)
  ctx.fillStyle = 'rgba(255,255,255,0.08)'
  ctx.fillRect(barX, y - 4, barW, 8)
  ctx.fillStyle = colour
  ctx.globalAlpha = 0.9
  ctx.fillRect(barX, y - 4, barW * pct, 8)
  ctx.globalAlpha = 1
  const markX = barX + barW * TARGET
  neonLine(ctx, markX, y - 9, markX, y + 9, { color: '#ffffff', width: 2, glow: 1 })

  ctx.save()
  ctx.font = `700 12px ${FONT}`
  ctx.textBaseline = 'middle'
  ctx.fillStyle = pct >= TARGET ? '#ffffff' : 'rgba(233,236,245,0.75)'
  ctx.textAlign = 'right'
  ctx.fillText(`${Math.floor(pct * 100)}%`, barX - 10, y)
  ctx.textAlign = 'left'
  ctx.fillStyle = 'rgba(233,236,245,0.45)'
  ctx.fillText(`GOAL ${TARGET * 100}%`, barX + barW + 10, y)
  ctx.restore()

  const left = state.gems.filter((g) => !g.taken).length
  for (let i = 0; i < left; i++) {
    drawJewel(ctx, ox + w - 10 - i * 22, y, 13, 0.6 + 0.4 * Math.max(0, Math.sin(view.time * 2 + i)))
  }
}

function drawBanner(ctx: CanvasRenderingContext2D, view: View, width: number, cy: number, boardW: number): void {
  const banner = view.banner
  if (!banner) return
  const t = banner.age / banner.life
  const scale = t < 0.15 ? 0.7 + (t / 0.15) * 0.3 : 1
  const alpha = t > 0.8 ? 1 - (t - 0.8) / 0.2 : 1
  const size = Math.round(clamp(boardW * 0.085, 28, 64) * scale)

  ctx.save()
  ctx.globalAlpha = alpha
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = `900 ${size}px ${FONT}`
  ctx.lineWidth = 6
  ctx.strokeStyle = 'rgba(3,4,10,0.9)'
  ctx.strokeText(banner.title, width / 2, cy - size * 0.2)
  ctx.globalCompositeOperation = 'lighter'
  ctx.fillStyle = banner.colour
  ctx.globalAlpha = alpha * 0.35
  ctx.fillText(banner.title, width / 2 + 2, cy - size * 0.2 + 2)
  ctx.globalAlpha = alpha
  ctx.fillText(banner.title, width / 2, cy - size * 0.2)
  ctx.globalCompositeOperation = 'source-over'
  if (banner.sub) {
    ctx.font = `700 ${Math.round(size * 0.32)}px ${FONT}`
    ctx.fillStyle = '#ffffff'
    ctx.strokeText(banner.sub, width / 2, cy + size * 0.6)
    ctx.fillText(banner.sub, width / 2, cy + size * 0.6)
  }
  ctx.restore()
}

/** A whisper of CRT: horizontal scanlines, cached as a pattern. */
function drawScanlines(ctx: CanvasRenderingContext2D, view: View, width: number, height: number): void {
  if (view.scanlines === undefined) {
    const tile = document.createElement('canvas')
    tile.width = 1
    tile.height = 3
    const tctx = tile.getContext('2d')
    if (tctx) {
      tctx.fillStyle = 'rgba(0,0,0,0.22)'
      tctx.fillRect(0, 2, 1, 1)
    }
    view.scanlines = ctx.createPattern(tile, 'repeat')
  }
  if (!view.scanlines) return
  ctx.save()
  ctx.fillStyle = view.scanlines
  ctx.fillRect(0, 0, width, height)
  ctx.restore()
}
