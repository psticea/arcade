import { moveProgress, type Cell, type CoilState } from '../simulation.ts'
import { PALETTE, mixHex } from './palette.ts'
import { SWALLOW_SPEED, type CoilView } from './view.ts'

/**
 * The snake: a tapered jade body that warms to ember as the chain grows.
 *
 * Movement is drawn interpolated: the head slides from its previous cell into
 * the current one and the tail draws in behind it, so the snake glides instead
 * of jumping a cell at a time. Interpolating *behind* the simulation (rather
 * than guessing ahead) means every turn is drawn exactly where it happened.
 */

interface Point {
  x: number
  y: number
}

const DEAD_GREY = '#5b605c'

function centre(c: Cell, cell: number): Point {
  return { x: (c.x + 0.5) * cell, y: (c.y + 0.5) * cell }
}

function lerp(a: Point, b: Point, t: number): Point {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }
}

/** Points along the drawn body, head first, in board pixels. */
export function bodyPoints(state: CoilState, cell: number): Point[] {
  const { snake } = state
  const head = snake[0]
  if (!head) return []
  const t = moveProgress(state)
  const neck = snake[1]
  const points: Point[] = [neck ? lerp(centre(neck, cell), centre(head, cell), t) : centre(head, cell)]
  for (let i = 1; i < snake.length; i++) {
    const c = snake[i]
    if (c) points.push(centre(c, cell))
  }
  const tail = snake[snake.length - 1]
  if (state.lastTail && tail && snake.length > 1) {
    points.push(lerp(centre(state.lastTail, cell), centre(tail, cell), t))
  }
  return points
}

export function drawSnake(
  ctx: CanvasRenderingContext2D,
  state: CoilState,
  view: CoilView,
  cell: number,
  lookAt: Point | undefined,
): void {
  const points = bodyPoints(state, cell)
  const head = points[0]
  if (!head) return

  const dying = view.deathAge >= 0 && state.cause !== 'timeup'
  const fade = dying ? Math.min(1, view.deathAge / 0.35) : 0
  const tint = (jade: string, gold: string, ember: string) => {
    // Jade → gold → ember: going through gold keeps the middle of the ramp
    // vivid instead of the olive a straight jade-to-orange blend gives.
    const h = view.heat
    const warm = h < 0.5 ? mixHex(jade, gold, h * 2) : mixHex(gold, ember, (h - 0.5) * 2)
    return dying ? mixHexRgb(warm, DEAD_GREY, fade) : warm
  }
  const outline = tint(PALETTE.jadeOutline, PALETTE.goldOutline, PALETTE.emberOutline)
  const body = tint(PALETTE.jadeBody, PALETTE.goldBody, PALETTE.emberBody)
  const light = tint(PALETTE.jadeLight, PALETTE.goldLight, PALETTE.emberLight)
  const spot = tint(PALETTE.jadeSpot, PALETTE.goldSpot, PALETTE.emberSpot)

  const phasing = state.phaseTimer > 0
  ctx.save()
  if (phasing) ctx.globalAlpha = 0.45 + 0.15 * Math.sin(view.time * 40)

  const base = cell * 0.74
  const taperFrom = Math.max(1, points.length - 7)
  const widthAt = (i: number) => {
    if (i < taperFrom) return base
    const k = (i - taperFrom) / Math.max(1, points.length - 1 - taperFrom)
    return base * (1 - 0.6 * k)
  }

  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  const strokeLayer = (color: string, extra: number, scale: number, dx: number, dy: number) => {
    ctx.strokeStyle = color
    // The untapered run is one path; only the tail's few segments vary in width.
    ctx.beginPath()
    ctx.moveTo(head.x + dx, head.y + dy)
    for (let i = 1; i <= Math.min(taperFrom, points.length - 1); i++) {
      const p = points[i]
      if (p) ctx.lineTo(p.x + dx, p.y + dy)
    }
    ctx.lineWidth = base * scale + extra
    ctx.stroke()
    for (let i = taperFrom; i < points.length - 1; i++) {
      const a = points[i]
      const b = points[i + 1]
      if (!a || !b) continue
      ctx.beginPath()
      ctx.moveTo(a.x + dx, a.y + dy)
      ctx.lineTo(b.x + dx, b.y + dy)
      ctx.lineWidth = ((widthAt(i) + widthAt(i + 1)) / 2) * scale + extra
      ctx.stroke()
    }
  }

  // Belly shadow on the tray, then outline, body and a lit ridge.
  if (!phasing) {
    ctx.globalAlpha = 0.35
    strokeLayer('#000000', 0, 1, cell * 0.06, cell * 0.14)
    ctx.globalAlpha = 1
  }
  strokeLayer(outline, cell * 0.12, 1, 0, 0)
  strokeLayer(body, 0, 1, 0, 0)

  // Swallowed pickups bulge down the body toward the tail.
  for (const swallow of view.swallows) {
    const at = swallow.age * SWALLOW_SPEED
    const i = Math.floor(at)
    const a = points[i]
    const b = points[i + 1]
    if (!a || !b) continue
    const p = lerp(a, b, at - i)
    const r = widthAt(i) * 0.62
    ctx.fillStyle = outline
    ctx.beginPath()
    ctx.arc(p.x, p.y, r + cell * 0.06, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = swallow.hot ? mixHex(PALETTE.hotMid, PALETTE.goldBody, 0.3) : body
    ctx.beginPath()
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2)
    ctx.fill()
  }

  // Markings: paired dark scales every other cell, the snake's rhythm.
  ctx.fillStyle = spot
  ctx.beginPath()
  for (let i = 2; i < points.length - 1; i += 2) {
    const p = points[i]
    const q = points[i + 1]
    if (!p || !q) continue
    const r = widthAt(i) * 0.15
    const nx = -(q.y - p.y) / cell
    const ny = (q.x - p.x) / cell
    for (const side of [-1, 1]) {
      const sx = p.x + nx * side * widthAt(i) * 0.2
      const sy = p.y + ny * side * widthAt(i) * 0.2
      ctx.moveTo(sx + r, sy)
      ctx.arc(sx, sy, r, 0, Math.PI * 2)
    }
  }
  ctx.fill()

  ctx.globalAlpha = (phasing ? 0.4 : 0.55)
  strokeLayer(light, 0, 0.26, -cell * 0.1, -cell * 0.12)
  ctx.globalAlpha = phasing ? 0.6 : 1

  if (phasing) {
    ctx.setLineDash([cell * 0.25, cell * 0.2])
    ctx.lineDashOffset = -view.time * cell * 4
    strokeLayer(PALETTE.phase, -base + 2, 1, 0, 0)
    ctx.setLineDash([])
  }

  drawHead(ctx, state, view, points, cell, { outline, body, light }, lookAt, dying)
  ctx.restore()
}

/** rgb() strings from mixHex blended toward a hex. */
function mixHexRgb(rgb: string, hex: string, t: number): string {
  const m = /rgb\((\d+), (\d+), (\d+)\)/.exec(rgb)
  if (!m) return hex
  const n = parseInt(hex.slice(1), 16)
  const parts = [Number(m[1]), Number(m[2]), Number(m[3])]
  const target = [(n >> 16) & 255, (n >> 8) & 255, n & 255]
  const out = parts.map((v, i) => Math.round(v + ((target[i] ?? 0) - v) * t))
  return `rgb(${out[0]}, ${out[1]}, ${out[2]})`
}

function drawHead(
  ctx: CanvasRenderingContext2D,
  state: CoilState,
  view: CoilView,
  points: Point[],
  cell: number,
  colors: { outline: string; body: string; light: string },
  lookAt: Point | undefined,
  dying: boolean,
): void {
  const head = points[0]
  if (!head) return
  const neck = points[1]
  let fx = state.direction.x
  let fy = state.direction.y
  if (neck && (Math.abs(head.x - neck.x) + Math.abs(head.y - neck.y)) > cell * 0.05) {
    const len = Math.hypot(head.x - neck.x, head.y - neck.y)
    fx = (head.x - neck.x) / len
    fy = (head.y - neck.y) / len
  }
  // Pressed against something: shiver, so the save-it-now moment is visible.
  let hx = head.x
  let hy = head.y
  if (state.stalled) {
    hx += Math.sin(view.time * 90) * cell * 0.05
    hy += Math.cos(view.time * 77) * cell * 0.05
  }

  const angle = Math.atan2(fy, fx)
  const gulp = view.gulp
  const along = cell * (0.5 + gulp * 0.08)
  const across = cell * (0.44 + gulp * 0.1)

  ctx.save()
  ctx.translate(hx, hy)
  ctx.rotate(angle)

  ctx.beginPath()
  ctx.ellipse(cell * 0.06, 0, along + cell * 0.06, across + cell * 0.06, 0, 0, Math.PI * 2)
  ctx.fillStyle = state.stalled ? PALETTE.danger : colors.outline
  ctx.fill()
  ctx.beginPath()
  ctx.ellipse(cell * 0.06, 0, along, across, 0, 0, Math.PI * 2)
  ctx.fillStyle = colors.body
  ctx.fill()
  ctx.globalAlpha *= 0.55
  ctx.beginPath()
  ctx.ellipse(cell * 0.02, -across * 0.38, along * 0.55, across * 0.22, 0, 0, Math.PI * 2)
  ctx.fillStyle = colors.light
  ctx.fill()
  ctx.globalAlpha /= 0.55

  // Tongue: a flick every couple of seconds while alive.
  const flick = (view.time % 2.3) / 2.3
  if (!dying && flick < 0.12) {
    const out = Math.sin((flick / 0.12) * Math.PI)
    ctx.strokeStyle = PALETTE.tongue
    ctx.lineWidth = Math.max(1.2, cell * 0.06)
    ctx.lineCap = 'round'
    const base = along + cell * 0.02
    const tip = base + cell * 0.32 * out
    ctx.beginPath()
    ctx.moveTo(base, 0)
    ctx.lineTo(tip, 0)
    ctx.moveTo(tip, 0)
    ctx.lineTo(tip + cell * 0.1 * out, -cell * 0.07)
    ctx.moveTo(tip, 0)
    ctx.lineTo(tip + cell * 0.1 * out, cell * 0.07)
    ctx.stroke()
  }

  // Eyes watch the hot pickup — a quiet pointer to where the greed is.
  const blink = (view.time % 3.7) < 0.1
  for (const side of [-1, 1]) {
    const ex = cell * 0.16
    const ey = side * across * 0.5
    const r = cell * 0.13
    if (dying) {
      ctx.strokeStyle = PALETTE.eyeWhite
      ctx.lineWidth = Math.max(1, cell * 0.05)
      ctx.beginPath()
      ctx.moveTo(ex - r, ey - r)
      ctx.lineTo(ex + r, ey + r)
      ctx.moveTo(ex + r, ey - r)
      ctx.lineTo(ex - r, ey + r)
      ctx.stroke()
      continue
    }
    ctx.fillStyle = PALETTE.eyeWhite
    ctx.beginPath()
    ctx.ellipse(ex, ey, r, blink ? r * 0.15 : r, 0, 0, Math.PI * 2)
    ctx.fill()
    if (blink) continue
    let px = 1
    let py = 0
    if (lookAt) {
      // Look direction in the head's rotated frame.
      const wx = lookAt.x - hx
      const wy = lookAt.y - hy
      const cos = Math.cos(-angle)
      const sin = Math.sin(-angle)
      const lx = wx * cos - wy * sin
      const ly = wx * sin + wy * cos
      const len = Math.hypot(lx, ly) || 1
      px = lx / len
      py = ly / len
    }
    ctx.fillStyle = PALETTE.pupil
    ctx.beginPath()
    ctx.arc(ex + px * r * 0.45, ey + py * r * 0.45, r * 0.55, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}
