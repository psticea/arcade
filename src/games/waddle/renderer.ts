import {
  COLS, MEDIAN_ROW, NEST_COLS, NEST_ROW, POND_ROW, ROWS, RING,
  diveStage, duckPosition, isRiver,
  type Lane, type Thing, type WaddleState,
} from './simulation.ts'
import { glowDot, neonLine, strokeNeonPath } from '../../lib/neon.ts'
import { renderParticles, type Juice } from '../../lib/juice.ts'
import { clamp } from '../../lib/math.ts'

const FONT = 'Orbitron, "Segoe UI", monospace'
const CAR_COLOURS = ['#ff4fd8', '#00e5ff', '#7dff5c', '#ffb000', '#9d7bff', '#ff6b4a'] as const
const DUCKLING = '#ffd84a'
const DUCKLING_DARK = '#c99a12'
const BILL = '#ff9a2e'

export interface Layout {
  tile: number
  ox: number
  oy: number
  w: number
  h: number
}

/** Fit the board below the HUD and above the lives strip. */
export function computeLayout(width: number, height: number): Layout {
  const top = width < 560 ? 92 : 104
  const bottom = 48
  const tile = Math.max(8, Math.min((width - 20) / COLS, (height - top - bottom) / ROWS))
  const w = tile * COLS
  const h = tile * ROWS
  return { tile, w, h, ox: (width - w) / 2, oy: top + Math.max(0, (height - top - bottom - h) / 2) }
}

interface Popup { x: number; y: number; text: string; colour: string; size: number; age: number; life: number }
interface Banner { title: string; sub: string; colour: string; age: number; life: number }

export interface View {
  time: number
  popups: Popup[]
  banner?: Banner
  /** Mama faces left or right; she keeps her last sideways look when hopping up or down. */
  facingLeft: boolean
  /** Brief happy face after a pickup or a delivery. */
  joy: number
  background?: HTMLCanvasElement
  backgroundKey: string
  scanlines?: CanvasPattern | null
}

export function createView(): View {
  return { time: 0, popups: [], facingLeft: false, joy: 0, backgroundKey: '' }
}

export function addPopup(view: View, x: number, y: number, text: string, colour: string, size = 1): void {
  view.popups.push({ x, y, text, colour, size, age: 0, life: 1.2 + size * 0.25 })
}

export function showBanner(view: View, title: string, sub: string, colour: string, life = 1.6): void {
  view.banner = { title, sub, colour, age: 0, life }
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
  const facing = state.duck.facing
  if (facing.x !== 0) view.facingLeft = facing.x < 0
}

export function render(
  ctx: CanvasRenderingContext2D,
  state: WaddleState,
  view: View,
  juice: Juice,
  width: number,
  height: number,
): void {
  const layout = computeLayout(width, height)
  const { tile: T, ox, oy, w, h } = layout

  ctx.fillStyle = '#03040a'
  ctx.fillRect(0, 0, width, height)

  ctx.save()
  ctx.translate(ox + juice.shakeX, oy + juice.shakeY)
  ctx.beginPath()
  ctx.rect(0, 0, w, h)
  ctx.clip()

  drawBackground(ctx, view, layout)
  drawWater(ctx, state, view, T)
  drawNests(ctx, state, view, T)
  drawPondFamily(ctx, state, view, T)
  for (const lane of state.lanes) drawLane(ctx, state, view, lane, T)
  drawMama(ctx, state, view, T)
  renderParticles(ctx, juice.particles)
  drawPopups(ctx, view, T)
  ctx.restore()

  ctx.save()
  ctx.translate(ox, oy)
  ctx.beginPath()
  ctx.rect(0.5, 0.5, w - 1, h - 1)
  strokeNeonPath(ctx, { color: '#7dff5c', width: 2, glow: 1.1, alpha: 0.7 })
  ctx.restore()

  drawStrip(ctx, state, view, layout)
  drawHint(ctx, state, view, layout, width)
  drawBanner(ctx, view, width, oy + h / 2, w)
  drawScanlines(ctx, view, width, height)
}

/* ------------------------------------------------------------------ board */

/** Static scenery — banks, road, river bed — cached until the size changes. */
function drawBackground(ctx: CanvasRenderingContext2D, view: View, layout: Layout): void {
  const { tile: T, w, h } = layout
  const dpr = typeof window === 'undefined' ? 1 : Math.min(window.devicePixelRatio || 1, 2)
  const key = `${T.toFixed(2)}:${dpr}`
  if (!view.background || view.backgroundKey !== key) {
    view.background ??= document.createElement('canvas')
    view.background.width = Math.ceil(w * dpr)
    view.background.height = Math.ceil(h * dpr)
    const bg = view.background.getContext('2d')
    if (bg) {
      bg.setTransform(dpr, 0, 0, dpr, 0, 0)
      paintBackground(bg, T, w)
    }
    view.backgroundKey = key
  }
  ctx.drawImage(view.background, 0, 0, w, h)
}

function paintBackground(ctx: CanvasRenderingContext2D, T: number, w: number): void {
  const band = (row: number, rows: number, top: string, bottom: string) => {
    const g = ctx.createLinearGradient(0, row * T, 0, (row + rows) * T)
    g.addColorStop(0, top)
    g.addColorStop(1, bottom)
    ctx.fillStyle = g
    ctx.fillRect(0, row * T, w, rows * T)
  }

  band(NEST_ROW, 1, '#0d3a1a', '#0a2a14')
  band(1, MEDIAN_ROW - 1, '#06204a', '#0a2c63')
  band(MEDIAN_ROW, 1, '#0f3d1c', '#0b2f15')
  band(MEDIAN_ROW + 1, POND_ROW - MEDIAN_ROW - 1, '#14151f', '#191a26')
  band(POND_ROW, 1, '#063a44', '#0a4d58')

  // Grass tufts on the banks and the median.
  ctx.strokeStyle = 'rgba(125, 255, 92, 0.35)'
  ctx.lineWidth = 1.2
  for (const row of [NEST_ROW, MEDIAN_ROW]) {
    for (let i = 0; i < COLS * 3; i++) {
      const x = (i + 0.3 + ((i * 37) % 7) / 10) * (T / 3)
      const y = (row + 0.75 + ((i * 13) % 5) / 25) * T
      ctx.beginPath()
      ctx.moveTo(x - 3, y)
      ctx.lineTo(x - 1, y - T * 0.14)
      ctx.moveTo(x, y)
      ctx.lineTo(x + 1, y - T * 0.18)
      ctx.moveTo(x + 3, y)
      ctx.lineTo(x + 4, y - T * 0.12)
      ctx.stroke()
    }
  }

  // Reeds and little flowers along the median.
  for (let i = 0; i < COLS; i += 2) {
    const x = (i + 0.85) * T
    const y = (MEDIAN_ROW + 0.5) * T
    glowDot(ctx, x, y, Math.max(1.5, T * 0.05), i % 4 === 0 ? '#ff9ad5' : '#fff37a', 0.6)
  }

  // Road markings: dashed neon lines between lanes, solid kerbs.
  for (let row = MEDIAN_ROW + 2; row < POND_ROW; row++) {
    ctx.save()
    ctx.setLineDash([T * 0.45, T * 0.35])
    neonLine(ctx, 0, row * T, w, row * T, { color: '#ffd23f', width: Math.max(1, T * 0.04), glow: 0.6, alpha: 0.55 })
    ctx.restore()
  }
  neonLine(ctx, 0, (MEDIAN_ROW + 1) * T, w, (MEDIAN_ROW + 1) * T, { color: '#e9ecf5', width: 1.5, glow: 0.6, alpha: 0.5 })
  neonLine(ctx, 0, POND_ROW * T, w, POND_ROW * T, { color: '#e9ecf5', width: 1.5, glow: 0.6, alpha: 0.5 })

  // Riverbanks.
  neonLine(ctx, 0, T, w, T, { color: '#3fd0ff', width: 1.5, glow: 0.8, alpha: 0.6 })
  neonLine(ctx, 0, MEDIAN_ROW * T, w, MEDIAN_ROW * T, { color: '#3fd0ff', width: 1.5, glow: 0.8, alpha: 0.6 })

  // Lily pads in the pond.
  for (let i = 0; i < COLS; i += 3) {
    const x = (i + 0.4) * T
    const y = (POND_ROW + 0.7) * T
    ctx.beginPath()
    ctx.ellipse(x, y, T * 0.24, T * 0.1, 0, 0.3, Math.PI * 2 - 0.3)
    ctx.lineTo(x, y)
    ctx.closePath()
    ctx.fillStyle = 'rgba(60, 170, 80, 0.55)'
    ctx.fill()
  }
}

/** Rapids: foam streaks racing along each river lane, plus ripples on the pond. */
function drawWater(ctx: CanvasRenderingContext2D, state: WaddleState, view: View, T: number): void {
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  ctx.strokeStyle = 'rgba(160, 220, 255, 0.28)'
  ctx.lineWidth = Math.max(1, T * 0.035)
  ctx.lineCap = 'round'
  for (const lane of state.lanes) {
    if (!isRiver(lane.row)) continue
    const offset = (state.clock * lane.speed * 1.6 * lane.dir) % 3
    ctx.beginPath()
    for (let k = -1; k < COLS / 1.5 + 2; k++) {
      const x = (k * 1.5 + offset + ((k * 7) % 3) * 0.2) * T
      const y = (lane.row + 0.25 + ((k * 5) % 3) * 0.22) * T
      ctx.moveTo(x, y)
      ctx.lineTo(x + T * 0.45, y)
    }
    ctx.stroke()
  }
  ctx.restore()

  // Gentle pond ripples.
  ctx.save()
  ctx.strokeStyle = 'rgba(120, 240, 255, 0.25)'
  ctx.lineWidth = 1
  for (let i = 0; i < 4; i++) {
    const r = ((view.time * 0.35 + i * 0.25) % 1) * T * 0.9
    ctx.globalAlpha = 1 - r / (T * 0.9)
    ctx.beginPath()
    ctx.ellipse((2 + i * 3) * T, (POND_ROW + 0.55) * T, r, r * 0.35, 0, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.restore()
}

/* ------------------------------------------------------------------ nests */

function drawNests(ctx: CanvasRenderingContext2D, state: WaddleState, view: View, T: number): void {
  const mama = duckPosition(state)
  NEST_COLS.forEach((col, i) => {
    const x = (col + 0.5) * T
    const y = (NEST_ROW + 0.62) * T
    // Twig ring.
    ctx.beginPath()
    ctx.ellipse(x, y + T * 0.1, T * 0.38, T * 0.16, 0, 0, Math.PI * 2)
    ctx.fillStyle = '#4a2f12'
    ctx.fill()
    ctx.strokeStyle = '#c98d4a'
    ctx.lineWidth = Math.max(1, T * 0.05)
    ctx.stroke()

    const s = state.nests[i]
    if (s === 'waiting') {
      const near = Math.abs(mama.x - col) < 2.5 && mama.y < 3
      drawDuckling(ctx, x, y - T * 0.12, T * 0.26, {
        facingLeft: mama.x < col, mood: near ? 'excited' : 'waiting', time: view.time + i * 0.7,
      })
    } else if (s === 'home') {
      ctx.save()
      ctx.globalAlpha = 0.6
      drawHeart(ctx, x, y - T * 0.12, T * 0.16, '#ff6fa8')
      ctx.restore()
    }
  })
}

/** Delivered ducklings paddle in the pond, in a little row behind a lily pad. */
function drawPondFamily(ctx: CanvasRenderingContext2D, state: WaddleState, view: View, T: number): void {
  const home = state.nests.filter((s) => s === 'home').length
  for (let i = 0; i < home; i++) {
    const swim = view.time * 0.5 + i * 0.9
    const x = ((i * 2.1 + view.time * 0.25) % (COLS + 1) - 0.5) * T
    const y = (POND_ROW + 0.55) * T + Math.sin(swim * 3) * T * 0.03
    drawDuckling(ctx, x, y, T * 0.2, { facingLeft: false, mood: 'happy', time: view.time + i, swimming: true })
  }
}

/* ------------------------------------------------------------------ lanes */

function drawLane(ctx: CanvasRenderingContext2D, state: WaddleState, view: View, lane: Lane, T: number): void {
  for (const thing of lane.things) {
    for (const offset of [-RING, 0, RING]) {
      const left = thing.x + offset
      if (left > COLS + 0.5 || left + thing.len < -0.5) continue
      const x = left * T
      const y = lane.row * T
      switch (lane.kind) {
        case 'car': drawCar(ctx, x, y, T, lane.dir, thing, view); break
        case 'truck': drawTruck(ctx, x, y, T, lane.dir, thing, view); break
        case 'log': drawLog(ctx, x, y, thing.len * T, T); break
        case 'turtle': drawTurtles(ctx, state, x, y, T, lane.dir, thing, view); break
      }
    }
  }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + rr, y)
  ctx.arcTo(x + w, y, x + w, y + h, rr)
  ctx.arcTo(x + w, y + h, x, y + h, rr)
  ctx.arcTo(x, y + h, x, y, rr)
  ctx.arcTo(x, y, x + w, y, rr)
  ctx.closePath()
}

/** A cartoon beetle-car: round body, bubble cab, a headlight for an eye and a grin. */
function drawCar(ctx: CanvasRenderingContext2D, x: number, y: number, T: number, dir: number, thing: Thing, view: View): void {
  const colour = CAR_COLOURS[thing.look % CAR_COLOURS.length] ?? '#ff4fd8'
  const w = T * 0.92
  const bx = x + (T - w) / 2
  const by = y + T * 0.3
  const bh = T * 0.42
  ctx.save()
  // Mirror so the face always leads.
  ctx.translate(bx + w / 2, 0)
  ctx.scale(dir, 1)
  ctx.translate(-(bx + w / 2), 0)

  // Bubble cab.
  ctx.beginPath()
  ctx.ellipse(bx + w * 0.45, by + T * 0.02, w * 0.28, T * 0.2, 0, Math.PI, 0)
  ctx.fillStyle = '#1a2240'
  ctx.fill()
  strokeNeonPath(ctx, { color: '#bfe9ff', width: Math.max(1, T * 0.03), glow: 0.6, alpha: 0.8 })

  roundRect(ctx, bx, by, w, bh, bh * 0.45)
  ctx.fillStyle = colour
  ctx.globalAlpha = 0.85
  ctx.fill()
  ctx.globalAlpha = 1
  strokeNeonPath(ctx, { color: colour, width: Math.max(1.2, T * 0.04), glow: 1 })

  // Headlight eye at the front, looking where it is going.
  const ex = bx + w * 0.84
  const ey = by + bh * 0.4
  ctx.beginPath()
  ctx.arc(ex, ey, T * 0.09, 0, Math.PI * 2)
  ctx.fillStyle = '#ffffff'
  ctx.fill()
  ctx.beginPath()
  ctx.arc(ex + T * 0.03, ey, T * 0.045, 0, Math.PI * 2)
  ctx.fillStyle = '#10121e'
  ctx.fill()
  // A cheeky grin on the bumper.
  ctx.beginPath()
  ctx.arc(bx + w * 0.82, by + bh * 0.62, T * 0.08, 0.2, Math.PI * 0.8)
  ctx.strokeStyle = '#10121e'
  ctx.lineWidth = Math.max(1, T * 0.03)
  ctx.stroke()

  drawWheel(ctx, bx + w * 0.24, by + bh, T * 0.11, view.time * 9)
  drawWheel(ctx, bx + w * 0.74, by + bh, T * 0.11, view.time * 9)
  ctx.restore()
}

/** A big grumpy truck: cab with a scowl, and a striped trailer. */
function drawTruck(ctx: CanvasRenderingContext2D, x: number, y: number, T: number, dir: number, thing: Thing, view: View): void {
  const colour = thing.look % 2 === 0 ? '#ffb000' : '#00e5ff'
  const w = T * thing.len - T * 0.08
  const bx = x + T * 0.04
  const by = y + T * 0.16
  const bh = T * 0.56
  ctx.save()
  ctx.translate(bx + w / 2, 0)
  ctx.scale(dir, 1)
  ctx.translate(-(bx + w / 2), 0)

  // Trailer.
  roundRect(ctx, bx, by, w * 0.66, bh, T * 0.06)
  ctx.fillStyle = '#20243a'
  ctx.fill()
  strokeNeonPath(ctx, { color: colour, width: Math.max(1.2, T * 0.04), glow: 0.9 })
  ctx.fillStyle = colour
  ctx.globalAlpha = 0.5
  ctx.fillRect(bx + T * 0.08, by + bh * 0.42, w * 0.66 - T * 0.16, bh * 0.14)
  ctx.globalAlpha = 1

  // Cab.
  const cx = bx + w * 0.69
  const cw = w * 0.31
  roundRect(ctx, cx, by + bh * 0.12, cw, bh * 0.88, T * 0.1)
  ctx.fillStyle = colour
  ctx.globalAlpha = 0.85
  ctx.fill()
  ctx.globalAlpha = 1
  strokeNeonPath(ctx, { color: colour, width: Math.max(1.2, T * 0.04), glow: 1 })

  // Windscreen eye with a heavy brow.
  const ex = cx + cw * 0.62
  const ey = by + bh * 0.42
  ctx.beginPath()
  ctx.ellipse(ex, ey, T * 0.1, T * 0.08, 0, 0, Math.PI * 2)
  ctx.fillStyle = '#ffffff'
  ctx.fill()
  ctx.beginPath()
  ctx.arc(ex + T * 0.035, ey + T * 0.01, T * 0.045, 0, Math.PI * 2)
  ctx.fillStyle = '#10121e'
  ctx.fill()
  ctx.beginPath()
  ctx.moveTo(ex - T * 0.12, ey - T * 0.14)
  ctx.lineTo(ex + T * 0.12, ey - T * 0.07)
  ctx.strokeStyle = '#10121e'
  ctx.lineWidth = Math.max(1.5, T * 0.05)
  ctx.lineCap = 'round'
  ctx.stroke()

  drawWheel(ctx, bx + w * 0.16, by + bh, T * 0.11, view.time * 7)
  drawWheel(ctx, bx + w * 0.5, by + bh, T * 0.11, view.time * 7)
  drawWheel(ctx, cx + cw * 0.55, by + bh, T * 0.11, view.time * 7)
  ctx.restore()
}

function drawWheel(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, spin: number): void {
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fillStyle = '#0b0c14'
  ctx.fill()
  ctx.strokeStyle = '#9aa3c0'
  ctx.lineWidth = Math.max(1, r * 0.25)
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(x + Math.cos(spin) * r * 0.6, y + Math.sin(spin) * r * 0.6)
  ctx.lineTo(x - Math.cos(spin) * r * 0.6, y - Math.sin(spin) * r * 0.6)
  ctx.stroke()
}

function drawLog(ctx: CanvasRenderingContext2D, x: number, y: number, len: number, T: number): void {
  const by = y + T * 0.2
  const bh = T * 0.6
  roundRect(ctx, x + T * 0.04, by, len - T * 0.08, bh, bh * 0.5)
  ctx.fillStyle = '#6b4220'
  ctx.fill()
  strokeNeonPath(ctx, { color: '#e0a060', width: Math.max(1.2, T * 0.04), glow: 0.8 })
  // Bark lines.
  ctx.save()
  ctx.strokeStyle = 'rgba(40, 20, 6, 0.8)'
  ctx.lineWidth = Math.max(1, T * 0.03)
  ctx.beginPath()
  for (let i = 1; i < len / T * 2; i++) {
    const bx = x + i * T * 0.5
    ctx.moveTo(bx, by + bh * 0.3)
    ctx.lineTo(bx + T * 0.2, by + bh * 0.3)
    ctx.moveTo(bx + T * 0.1, by + bh * 0.68)
    ctx.lineTo(bx + T * 0.3, by + bh * 0.68)
  }
  ctx.stroke()
  ctx.restore()
  // Tree rings on the cut end.
  const ex = x + len - T * 0.2
  ctx.beginPath()
  ctx.ellipse(ex, by + bh / 2, T * 0.12, bh * 0.42, 0, 0, Math.PI * 2)
  ctx.fillStyle = '#c98d4a'
  ctx.fill()
  ctx.beginPath()
  ctx.ellipse(ex, by + bh / 2, T * 0.06, bh * 0.22, 0, 0, Math.PI * 2)
  ctx.strokeStyle = '#6b4220'
  ctx.lineWidth = 1
  ctx.stroke()
}

/**
 * A row of turtles. Divers puff their cheeks and widen their eyes before they
 * go under, and while under only a few bubbles show where they are.
 */
function drawTurtles(
  ctx: CanvasRenderingContext2D, state: WaddleState,
  x: number, y: number, T: number, dir: number, thing: Thing, view: View,
): void {
  const stage = diveStage(state, thing)
  for (let i = 0; i < thing.len; i++) {
    const cx = x + (i + 0.5) * T
    const cy = y + T * 0.55
    if (stage === 2) {
      ctx.save()
      ctx.strokeStyle = 'rgba(160, 230, 255, 0.5)'
      ctx.lineWidth = 1
      const r = T * (0.2 + ((view.time * 1.5 + i * 0.3) % 1) * 0.25)
      ctx.beginPath()
      ctx.ellipse(cx, cy, r, r * 0.4, 0, 0, Math.PI * 2)
      ctx.stroke()
      glowDot(ctx, cx + Math.sin(view.time * 4 + i) * T * 0.1, cy - T * 0.15, Math.max(1, T * 0.03), '#bfefff', 0.6)
      ctx.restore()
      continue
    }
    const sink = stage === 1 ? 0.75 + Math.sin(view.time * 20) * 0.04 : 1
    const R = T * 0.34 * sink

    // Head, leading the way.
    const hx = cx + dir * R * 1.05
    const hr = R * (stage === 1 ? 0.5 : 0.4)
    ctx.beginPath()
    ctx.arc(hx, cy - R * 0.05, hr, 0, Math.PI * 2)
    ctx.fillStyle = '#5fd17a'
    ctx.fill()
    ctx.strokeStyle = '#b6ffc8'
    ctx.lineWidth = 1
    ctx.stroke()
    // Eye: sleepy lid normally, wide open before a dive.
    const ex = hx + dir * hr * 0.25
    const ey = cy - R * 0.15
    ctx.beginPath()
    ctx.arc(ex, ey, hr * 0.32, 0, Math.PI * 2)
    ctx.fillStyle = '#ffffff'
    ctx.fill()
    ctx.beginPath()
    ctx.arc(ex + dir * hr * 0.08, ey, hr * 0.16, 0, Math.PI * 2)
    ctx.fillStyle = '#0b1a10'
    ctx.fill()
    if (stage === 0) {
      ctx.beginPath()
      ctx.arc(ex, ey, hr * 0.34, Math.PI * 1.05, Math.PI * 1.95)
      ctx.fillStyle = '#5fd17a'
      ctx.fill()
    }

    // Shell.
    ctx.beginPath()
    ctx.ellipse(cx, cy, R, R * 0.78, 0, 0, Math.PI * 2)
    ctx.fillStyle = stage === 1 ? '#7a5a1a' : '#1f6b3a'
    ctx.fill()
    strokeNeonPath(ctx, { color: stage === 1 ? '#ffb000' : '#7dff5c', width: Math.max(1.2, T * 0.04), glow: 0.9 })
    ctx.save()
    ctx.strokeStyle = 'rgba(200, 255, 200, 0.45)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(cx - R * 0.5, cy)
    ctx.lineTo(cx + R * 0.5, cy)
    ctx.moveTo(cx, cy - R * 0.6)
    ctx.lineTo(cx, cy + R * 0.6)
    ctx.stroke()
    ctx.restore()

    if (stage === 1 && i === 0) {
      ctx.save()
      ctx.font = `900 ${Math.round(T * 0.3)}px ${FONT}`
      ctx.textAlign = 'center'
      ctx.fillStyle = '#ffb000'
      ctx.fillText('!', cx, y + T * 0.12)
      ctx.restore()
    }
  }
}

/* ------------------------------------------------------------------ the family */

interface DucklingOptions {
  facingLeft: boolean
  mood: 'waiting' | 'excited' | 'happy' | 'riding'
  time: number
  swimming?: boolean
}

/** A yellow fluffball with a tiny bill and enormous eyes. */
export function drawDuckling(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, o: DucklingOptions): void {
  const bounce = o.mood === 'excited' ? Math.abs(Math.sin(o.time * 9)) * r * 0.5
    : o.mood === 'happy' ? Math.abs(Math.sin(o.time * 4)) * r * 0.15 : 0
  const s = o.facingLeft ? -1 : 1
  const by = y - bounce

  ctx.save()
  ctx.translate(x, by)
  ctx.scale(s, 1)

  if (o.swimming) {
    ctx.beginPath()
    ctx.ellipse(0, r * 0.75, r * 1.3, r * 0.25, 0, 0, Math.PI * 2)
    ctx.strokeStyle = 'rgba(140, 240, 255, 0.5)'
    ctx.lineWidth = 1
    ctx.stroke()
  }

  // Body and head.
  ctx.beginPath()
  ctx.ellipse(-r * 0.15, r * 0.25, r * 0.95, r * 0.7, 0, 0, Math.PI * 2)
  ctx.fillStyle = DUCKLING
  ctx.fill()
  ctx.beginPath()
  ctx.arc(r * 0.35, -r * 0.45, r * 0.62, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = '#fff4b0'
  ctx.lineWidth = Math.max(1, r * 0.1)
  ctx.stroke()
  // Fluff on top.
  ctx.beginPath()
  ctx.moveTo(r * 0.25, -r * 1.02)
  ctx.lineTo(r * 0.35, -r * 1.3)
  ctx.lineTo(r * 0.45, -r * 1.02)
  ctx.strokeStyle = DUCKLING_DARK
  ctx.stroke()

  // Bill.
  ctx.beginPath()
  ctx.ellipse(r * 0.98, -r * 0.35, r * 0.3, r * 0.15, 0, 0, Math.PI * 2)
  ctx.fillStyle = BILL
  ctx.fill()

  // Big eye.
  ctx.beginPath()
  ctx.arc(r * 0.5, -r * 0.6, r * 0.24, 0, Math.PI * 2)
  ctx.fillStyle = '#ffffff'
  ctx.fill()
  ctx.beginPath()
  ctx.arc(r * 0.56, -r * 0.58, r * 0.14, 0, Math.PI * 2)
  ctx.fillStyle = '#1a1206'
  ctx.fill()
  ctx.beginPath()
  ctx.arc(r * 0.6, -r * 0.64, r * 0.05, 0, Math.PI * 2)
  ctx.fillStyle = '#ffffff'
  ctx.fill()

  // A little wing: waving while it waits, flapping when Mama is close.
  const wave = o.mood === 'excited' ? Math.sin(o.time * 18) : o.mood === 'waiting' ? Math.sin(o.time * 3) * 0.6 : 0.2
  ctx.save()
  ctx.translate(-r * 0.25, r * 0.15)
  ctx.rotate(-0.4 - wave * 0.8)
  ctx.beginPath()
  ctx.ellipse(-r * 0.35, 0, r * 0.45, r * 0.22, 0, 0, Math.PI * 2)
  ctx.fillStyle = DUCKLING_DARK
  ctx.fill()
  ctx.restore()

  ctx.restore()
}

function drawHeart(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, colour: string): void {
  ctx.beginPath()
  ctx.moveTo(x, y + s * 0.9)
  ctx.bezierCurveTo(x - s * 1.6, y - s * 0.2, x - s * 0.6, y - s * 1.2, x, y - s * 0.35)
  ctx.bezierCurveTo(x + s * 0.6, y - s * 1.2, x + s * 1.6, y - s * 0.2, x, y + s * 0.9)
  ctx.fillStyle = colour
  ctx.fill()
}

/** Mama: white duck, orange bill, teal neckerchief and a determined brow. */
function drawMama(ctx: CanvasRenderingContext2D, state: WaddleState, view: View, T: number): void {
  if (state.phase === 'over') return
  const pos = duckPosition(state)
  const d = state.duck
  const hopping = d.hop < 1
  const arc = hopping ? Math.sin(d.hop * Math.PI) * T * (d.flying ? 0.55 : 0.16) : 0
  const x = (pos.x + 0.5) * T
  const y = (pos.y + 0.6) * T
  const bumped = state.phase === 'bumped'
  const worried = !bumped && danger(state)
  const mood = bumped ? 'dizzy' : view.joy > 0 ? 'joy' : worried ? 'worried' : 'calm'
  drawDuck(ctx, x, y, arc, T, {
    facingLeft: view.facingLeft,
    flying: d.flying,
    squash: hopping ? 1 - Math.sin(d.hop * Math.PI) * 0.12 : 1,
    mood,
    time: view.time,
    carried: bumped ? 0 : state.carried.length,
  })
}

/** Something with wheels is close, or she is standing on a turtle about to dive. */
function danger(state: WaddleState): boolean {
  const pos = duckPosition(state)
  for (const lane of state.lanes) {
    if (Math.abs(lane.row - pos.y) > 1) continue
    for (const t of lane.things) {
      if (lane.kind === 'turtle' && lane.row === Math.round(pos.y) && diveStage(state, t) === 1) {
        for (const o of [-RING, 0, RING]) {
          if (pos.x + 0.5 > t.x + o && pos.x + 0.5 < t.x + o + t.len) return true
        }
      }
      if (lane.kind !== 'car' && lane.kind !== 'truck') continue
      for (const o of [-RING, 0, RING]) {
        const centre = t.x + o + t.len / 2
        if (Math.abs(centre - (pos.x + 0.5)) < t.len / 2 + 1.2) return true
      }
    }
  }
  return false
}

interface DuckOptions {
  facingLeft: boolean
  flying: boolean
  squash: number
  mood: 'calm' | 'worried' | 'joy' | 'dizzy'
  time: number
  carried: number
}

export function drawDuck(ctx: CanvasRenderingContext2D, x: number, groundY: number, lift: number, T: number, o: DuckOptions): void {
  const s = o.facingLeft ? -1 : 1
  const R = T * 0.36

  // Shadow stays on the ground while she hops.
  ctx.save()
  ctx.globalAlpha = 0.35 - Math.min(0.2, lift / T * 0.3)
  ctx.beginPath()
  ctx.ellipse(x, groundY + R * 0.75, R * 1.1, R * 0.28, 0, 0, Math.PI * 2)
  ctx.fillStyle = '#000000'
  ctx.fill()
  ctx.restore()

  ctx.save()
  ctx.translate(x, groundY - lift)
  ctx.scale(s / o.squash, o.squash)

  // Feet, dangling when airborne.
  ctx.fillStyle = BILL
  for (const fx of [-R * 0.25, R * 0.25]) {
    ctx.beginPath()
    ctx.ellipse(fx, R * 0.78 + (lift > 0 ? R * 0.1 : 0), R * 0.22, R * 0.09, 0, 0, Math.PI * 2)
    ctx.fill()
  }

  // Tail tuft.
  ctx.beginPath()
  ctx.moveTo(-R * 1.0, R * 0.05)
  ctx.lineTo(-R * 1.45, -R * 0.35)
  ctx.lineTo(-R * 0.85, -R * 0.2)
  ctx.closePath()
  ctx.fillStyle = '#e8ecff'
  ctx.fill()

  // Body.
  ctx.beginPath()
  ctx.ellipse(0, R * 0.2, R * 1.1, R * 0.7, 0, 0, Math.PI * 2)
  ctx.fillStyle = '#f4f6ff'
  ctx.fill()
  strokeNeonPath(ctx, { color: '#ffffff', width: Math.max(1.2, T * 0.03), glow: 0.8, alpha: 0.9 })

  // Ducklings riding on her back, wobbling.
  for (let i = 0; i < o.carried; i++) {
    const wob = Math.sin(o.time * 7 + i * 1.3) * R * 0.08
    drawDuckling(ctx, -R * 0.3 + wob, -R * 0.55 - i * R * 0.62, R * 0.36, {
      facingLeft: false, mood: 'riding', time: o.time + i,
    })
  }

  // Wing: flaps hard in a flap, tucked otherwise.
  const flap = o.flying ? Math.sin(o.time * 40) : 0
  ctx.save()
  ctx.translate(-R * 0.1, R * 0.05)
  ctx.rotate(o.flying ? -0.8 + flap * 0.7 : 0.1)
  ctx.beginPath()
  ctx.ellipse(-R * 0.25, 0, R * 0.65, R * 0.3, 0, 0, Math.PI * 2)
  ctx.fillStyle = '#d6dcf5'
  ctx.fill()
  ctx.strokeStyle = '#ffffff'
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.restore()

  // Neck and head.
  const hx = R * 0.85
  const hy = -R * 0.55
  ctx.beginPath()
  ctx.arc(hx, hy, R * 0.52, 0, Math.PI * 2)
  ctx.fillStyle = '#f4f6ff'
  ctx.fill()
  strokeNeonPath(ctx, { color: '#ffffff', width: Math.max(1.2, T * 0.03), glow: 0.8, alpha: 0.9 })

  // Teal neckerchief.
  ctx.beginPath()
  ctx.moveTo(hx - R * 0.45, hy + R * 0.35)
  ctx.lineTo(hx + R * 0.35, hy + R * 0.42)
  ctx.lineTo(hx - R * 0.1, hy + R * 0.85)
  ctx.closePath()
  ctx.fillStyle = '#18d6c0'
  ctx.fill()

  // Bill — wide open in a joyful quack.
  ctx.fillStyle = BILL
  if (o.mood === 'joy') {
    ctx.beginPath()
    ctx.moveTo(hx + R * 0.4, hy - R * 0.02)
    ctx.lineTo(hx + R * 1.05, hy - R * 0.25)
    ctx.lineTo(hx + R * 0.95, hy - R * 0.02)
    ctx.closePath()
    ctx.fill()
    ctx.beginPath()
    ctx.moveTo(hx + R * 0.4, hy + R * 0.08)
    ctx.lineTo(hx + R * 0.95, hy + R * 0.3)
    ctx.lineTo(hx + R * 0.95, hy + R * 0.1)
    ctx.closePath()
    ctx.fill()
  } else {
    ctx.beginPath()
    ctx.ellipse(hx + R * 0.68, hy + R * 0.05, R * 0.34, R * 0.14, 0, 0, Math.PI * 2)
    ctx.fill()
  }

  // Eye and brow carry the mood.
  const ex = hx + R * 0.15
  const ey = hy - R * 0.12
  if (o.mood === 'dizzy') {
    ctx.strokeStyle = '#1a1a2a'
    ctx.lineWidth = Math.max(1.5, R * 0.1)
    ctx.beginPath()
    ctx.moveTo(ex - R * 0.14, ey - R * 0.14)
    ctx.lineTo(ex + R * 0.14, ey + R * 0.14)
    ctx.moveTo(ex + R * 0.14, ey - R * 0.14)
    ctx.lineTo(ex - R * 0.14, ey + R * 0.14)
    ctx.stroke()
  } else {
    ctx.beginPath()
    ctx.arc(ex, ey, R * (o.mood === 'worried' ? 0.2 : 0.16), 0, Math.PI * 2)
    ctx.fillStyle = '#ffffff'
    ctx.fill()
    ctx.strokeStyle = '#1a1a2a'
    ctx.lineWidth = 1
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(ex + R * 0.05, ey + R * 0.02, R * (o.mood === 'worried' ? 0.07 : 0.09), 0, Math.PI * 2)
    ctx.fillStyle = '#1a1a2a'
    ctx.fill()
    ctx.beginPath()
    ctx.lineWidth = Math.max(1.5, R * 0.09)
    ctx.lineCap = 'round'
    if (o.mood === 'worried') {
      ctx.moveTo(ex - R * 0.2, ey - R * 0.28)
      ctx.lineTo(ex + R * 0.2, ey - R * 0.4)
    } else if (o.mood === 'joy') {
      ctx.arc(ex, ey - R * 0.2, R * 0.18, Math.PI * 1.15, Math.PI * 1.85)
    } else {
      ctx.moveTo(ex - R * 0.22, ey - R * 0.34)
      ctx.lineTo(ex + R * 0.2, ey - R * 0.24)
    }
    ctx.stroke()
  }

  // A bead of sweat when traffic is close.
  if (o.mood === 'worried') {
    const drop = (o.time * 1.6) % 1
    ctx.beginPath()
    ctx.arc(hx - R * 0.45, hy - R * 0.4 + drop * R * 0.4, R * 0.08, 0, Math.PI * 2)
    ctx.fillStyle = '#9fe8ff'
    ctx.globalAlpha = 1 - drop
    ctx.fill()
    ctx.globalAlpha = 1
  }
  ctx.restore()

  // Dizzy stars circle her head after a bump.
  if (o.mood === 'dizzy') {
    for (let i = 0; i < 3; i++) {
      const a = o.time * 5 + (i * Math.PI * 2) / 3
      const sx = x + s * R * 0.85 + Math.cos(a) * R * 0.7
      const sy = groundY - lift - R * 1.25 + Math.sin(a) * R * 0.25
      drawStar(ctx, sx, sy, R * 0.16, '#ffd84a')
    }
  }
}

function drawStar(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, colour: string): void {
  ctx.beginPath()
  for (let k = 0; k < 10; k++) {
    const a = -Math.PI / 2 + (k * Math.PI) / 5
    const rr = k % 2 === 0 ? r : r * 0.45
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr)
  }
  ctx.closePath()
  ctx.fillStyle = colour
  ctx.fill()
}

/* ------------------------------------------------------------------ text */

function hintShowing(state: WaddleState): boolean {
  return state.level === 1 && state.stats.delivered === 0 && state.phase === 'play'
}

/** Level 1 teaches itself with one line of text under the board until the first delivery. */
function drawHint(ctx: CanvasRenderingContext2D, state: WaddleState, view: View, layout: Layout, width: number): void {
  if (!hintShowing(state)) return
  const text = state.carried.length === 0
    ? '↑ HOP ACROSS AND FETCH A DUCKLING'
    : state.carried.length < 3 && state.duck.y === NEST_ROW
      ? 'GRAB MORE — OR ↓ TAKE THEM HOME'
      : '↓ BRING THEM HOME TO THE POND'
  const y = layout.oy + layout.h + 24
  ctx.save()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = `700 ${Math.round(clamp(layout.tile * 0.24, 11, 15))}px ${FONT}`
  ctx.globalAlpha = 0.8 + Math.sin(view.time * 5) * 0.2
  ctx.fillStyle = '#ffffff'
  ctx.fillText(text, width / 2, y)
  ctx.restore()
}

function drawPopups(ctx: CanvasRenderingContext2D, view: View, T: number): void {
  ctx.save()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  for (const p of view.popups) {
    const t = p.age / p.life
    const pop = t < 0.12 ? 0.6 + (t / 0.12) * 0.55 : 1.15 - Math.min(0.15, (t - 0.12) * 0.5)
    const size = Math.round(clamp(T * 0.36, 12, 24) * p.size * pop)
    ctx.font = `900 ${size}px ${FONT}`
    ctx.globalAlpha = t > 0.7 ? 1 - (t - 0.7) / 0.3 : 1
    const x = p.x * T
    const y = p.y * T - t * T * 0.9
    ctx.lineWidth = 4
    ctx.strokeStyle = 'rgba(3,4,10,0.85)'
    ctx.strokeText(p.text, x, y)
    ctx.fillStyle = p.colour
    ctx.fillText(p.text, x, y)
  }
  ctx.restore()
}

/** Lives as little duck heads on the left; the family count on the right. */
function drawStrip(ctx: CanvasRenderingContext2D, state: WaddleState, view: View, layout: Layout): void {
  const { ox, oy, w, h } = layout
  const y = oy + h + 24
  for (let i = 0; i < Math.max(0, state.lives); i++) {
    const x = ox + 14 + i * 30
    ctx.beginPath()
    ctx.arc(x, y, 8, 0, Math.PI * 2)
    ctx.fillStyle = '#f4f6ff'
    ctx.fill()
    ctx.beginPath()
    ctx.ellipse(x + 9, y + 1, 5, 2.5, 0, 0, Math.PI * 2)
    ctx.fillStyle = BILL
    ctx.fill()
    ctx.beginPath()
    ctx.arc(x + 2, y - 2, 1.8, 0, Math.PI * 2)
    ctx.fillStyle = '#1a1a2a'
    ctx.fill()
  }

  ctx.save()
  ctx.font = `700 12px ${FONT}`
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'right'
  ctx.fillStyle = 'rgba(233,236,245,0.6)'
  const home = state.nests.filter((s) => s === 'home').length
  if (!hintShowing(state)) ctx.fillText(`HOME ${home}/${NEST_COLS.length}`, ox + w - NEST_COLS.length * 20 - 12, y)
  ctx.restore()
  state.nests.forEach((s, i) => {
    const x = ox + w - 10 - (NEST_COLS.length - 1 - i) * 20
    ctx.save()
    ctx.globalAlpha = s === 'home' ? 1 : 0.25
    drawDuckling(ctx, x, y + 2, 6, { facingLeft: false, mood: s === 'home' ? 'happy' : 'riding', time: view.time + i })
    ctx.restore()
  })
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
  ctx.lineWidth = 7
  ctx.strokeStyle = 'rgba(3,4,10,0.9)'
  ctx.strokeText(banner.title, width / 2, cy - size * 0.2)
  ctx.fillStyle = banner.colour
  ctx.fillText(banner.title, width / 2, cy - size * 0.2)
  if (banner.sub) {
    ctx.font = `700 ${Math.round(size * 0.32)}px ${FONT}`
    ctx.lineWidth = 5
    ctx.strokeText(banner.sub, width / 2, cy + size * 0.6)
    ctx.fillStyle = '#ffffff'
    ctx.fillText(banner.sub, width / 2, cy + size * 0.6)
  }
  ctx.restore()
}

function drawScanlines(ctx: CanvasRenderingContext2D, view: View, width: number, height: number): void {
  if (view.scanlines === undefined) {
    const tile = document.createElement('canvas')
    tile.width = 1
    tile.height = 3
    const tctx = tile.getContext('2d')
    if (tctx) {
      tctx.fillStyle = 'rgba(0,0,0,0.18)'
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

export { ROWS }
