import * as P from './palette.ts'
import { ink } from './traffic.ts'

export type Facing = 'left' | 'right' | 'up' | 'down'
export type MamaMood = 'calm' | 'worried' | 'joy' | 'dizzy'

export interface MamaPose {
  facing: Facing
  /** Height above the ground, in pixels. */
  lift: number
  /** Vertical squash: below 1 is squashed, above 1 stretched. */
  squash: number
  flying: boolean
  swimming: boolean
  mood: MamaMood
  time: number
  /** Spin for a tumble in the rapids, radians. */
  spin: number
}

function outline(ctx: CanvasRenderingContext2D, fill: string, T: number): void {
  ctx.fillStyle = fill
  ctx.fill()
  ctx.strokeStyle = P.INK
  ctx.lineWidth = ink(T)
  ctx.lineJoin = 'round'
  ctx.stroke()
}

/** Mama Duck: white, orange bill and feet, teal neckerchief. Seen from the side, front or back. */
export function drawMama(ctx: CanvasRenderingContext2D, x: number, groundY: number, T: number, o: MamaPose): void {
  const R = T * 0.34

  if (o.swimming) {
    ctx.beginPath()
    ctx.ellipse(x, groundY + R * 0.55, R * 1.35, R * 0.32, 0, 0, Math.PI * 2)
    ctx.strokeStyle = 'rgba(255,255,255,0.7)'
    ctx.lineWidth = Math.max(1, T * 0.03)
    ctx.stroke()
  } else {
    ctx.beginPath()
    ctx.ellipse(x, groundY + R * 0.78, R * (1.05 - Math.min(0.4, o.lift / T)), R * 0.26, 0, 0, Math.PI * 2)
    ctx.fillStyle = P.SHADOW
    ctx.fill()
  }

  ctx.save()
  ctx.translate(x, groundY - o.lift + (o.swimming ? R * 0.2 : 0))
  if (o.spin) ctx.rotate(o.spin)
  ctx.scale(1 / o.squash, o.squash)
  if (o.facing === 'left' || o.facing === 'right') drawSide(ctx, R, T, o)
  else drawFrontBack(ctx, R, T, o)
  ctx.restore()

  if (o.mood === 'dizzy') {
    for (let i = 0; i < 3; i++) {
      const a = o.time * 5 + (i * Math.PI * 2) / 3
      drawStar(ctx, x + Math.cos(a) * R * 0.8, groundY - o.lift - R * 1.5 + Math.sin(a) * R * 0.25, R * 0.2, P.GOLD, T)
    }
  }
  if (o.mood === 'worried') {
    const t = (o.time * 1.6) % 1
    ctx.beginPath()
    ctx.arc(x - R * 0.7, groundY - o.lift - R * 1.0 + t * R * 0.45, R * 0.1, 0, Math.PI * 2)
    ctx.fillStyle = '#8fd8ff'
    ctx.globalAlpha = 1 - t
    ctx.fill()
    ctx.globalAlpha = 1
  }
}

function feet(ctx: CanvasRenderingContext2D, R: number, lift: number, xs: number[], T: number): void {
  for (const fx of xs) {
    ctx.beginPath()
    ctx.ellipse(fx, R * 0.78 + (lift > 0 ? R * 0.12 : 0), R * 0.22, R * 0.1, 0, 0, Math.PI * 2)
    outline(ctx, P.BILL, T * 0.7)
  }
}

function drawSide(ctx: CanvasRenderingContext2D, R: number, T: number, o: MamaPose): void {
  ctx.scale(o.facing === 'left' ? -1 : 1, 1)
  if (!o.swimming) feet(ctx, R, o.lift, [-R * 0.25, R * 0.25], T)

  // Tail tuft.
  ctx.beginPath()
  ctx.moveTo(-R * 0.95, R * 0.05)
  ctx.lineTo(-R * 1.4, -R * 0.4)
  ctx.lineTo(-R * 0.8, -R * 0.2)
  ctx.closePath()
  outline(ctx, P.MAMA, T)

  ctx.beginPath()
  ctx.ellipse(0, R * 0.2, R * 1.1, R * 0.68, 0, 0, Math.PI * 2)
  outline(ctx, P.MAMA, T)
  ctx.beginPath()
  ctx.ellipse(0, R * 0.42, R * 0.9, R * 0.36, 0, 0, Math.PI)
  ctx.fillStyle = P.MAMA_SHADE
  ctx.fill()

  wing(ctx, R, T, o, -R * 0.1, R * 0.05, 1)

  const hx = R * 0.82
  const hy = -R * 0.58
  ctx.beginPath()
  ctx.arc(hx, hy, R * 0.52, 0, Math.PI * 2)
  outline(ctx, P.MAMA, T)

  // Neckerchief.
  ctx.beginPath()
  ctx.moveTo(hx - R * 0.48, hy + R * 0.32)
  ctx.lineTo(hx + R * 0.38, hy + R * 0.4)
  ctx.lineTo(hx - R * 0.12, hy + R * 0.88)
  ctx.closePath()
  outline(ctx, P.SCARF, T * 0.8)

  // Bill.
  if (o.mood === 'joy') {
    ctx.beginPath()
    ctx.moveTo(hx + R * 0.38, hy - R * 0.04)
    ctx.lineTo(hx + R * 1.05, hy - R * 0.28)
    ctx.lineTo(hx + R * 0.98, hy - R * 0.02)
    ctx.closePath()
    outline(ctx, P.BILL, T * 0.7)
    ctx.beginPath()
    ctx.moveTo(hx + R * 0.38, hy + R * 0.08)
    ctx.lineTo(hx + R * 0.95, hy + R * 0.3)
    ctx.lineTo(hx + R * 0.95, hy + R * 0.1)
    ctx.closePath()
    outline(ctx, P.BILL, T * 0.7)
  } else {
    ctx.beginPath()
    ctx.ellipse(hx + R * 0.66, hy + R * 0.06, R * 0.34, R * 0.15, 0, 0, Math.PI * 2)
    outline(ctx, P.BILL, T * 0.7)
  }

  face(ctx, hx + R * 0.16, hy - R * 0.12, R, o.mood, 1)
}

/** Front (facing down) and back (facing up). */
function drawFrontBack(ctx: CanvasRenderingContext2D, R: number, T: number, o: MamaPose): void {
  const front = o.facing === 'down'
  if (!o.swimming) feet(ctx, R, o.lift, [-R * 0.35, R * 0.35], T)

  if (!front) {
    // A perky tail tuft, the first thing you see of a duck walking away.
    ctx.beginPath()
    ctx.moveTo(-R * 0.34, R * 0.62)
    ctx.quadraticCurveTo(-R * 0.1, R * 1.25, 0, R * 1.12)
    ctx.quadraticCurveTo(R * 0.1, R * 1.25, R * 0.34, R * 0.62)
    ctx.closePath()
    outline(ctx, P.MAMA, T)
    ctx.beginPath()
    ctx.moveTo(0, R * 0.7)
    ctx.lineTo(0, R * 1.05)
    ctx.strokeStyle = P.INK
    ctx.lineWidth = ink(T) * 0.6
    ctx.stroke()
  }

  ctx.beginPath()
  ctx.ellipse(0, R * 0.25, R * 0.85, R * 0.66, 0, 0, Math.PI * 2)
  outline(ctx, P.MAMA, T)
  if (!front) {
    // Her back: a soft shaded saddle between the wings.
    ctx.beginPath()
    ctx.ellipse(0, R * 0.32, R * 0.45, R * 0.42, 0, 0, Math.PI * 2)
    ctx.fillStyle = P.MAMA_SHADE
    ctx.fill()
  }
  wing(ctx, R, T, o, -R * 0.62, R * 0.15, -1, !front)
  wing(ctx, R, T, o, R * 0.62, R * 0.15, 1, !front)

  const hy = -R * 0.5
  if (!front) {
    // Her bill pokes out past her head: unmistakably a duck, even from behind.
    ctx.beginPath()
    ctx.ellipse(0, hy - R * 0.55, R * 0.24, R * 0.18, 0, 0, Math.PI * 2)
    outline(ctx, P.BILL, T * 0.8)
  }
  ctx.beginPath()
  ctx.arc(0, hy, R * 0.52, 0, Math.PI * 2)
  outline(ctx, P.MAMA, T)

  if (front) {
    ctx.beginPath()
    ctx.moveTo(-R * 0.42, hy + R * 0.36)
    ctx.lineTo(R * 0.42, hy + R * 0.36)
    ctx.lineTo(0, hy + R * 0.86)
    ctx.closePath()
    outline(ctx, P.SCARF, T * 0.8)
    face(ctx, -R * 0.2, hy - R * 0.12, R, o.mood, 0)
    face(ctx, R * 0.2, hy - R * 0.12, R, o.mood, 0, true)
    ctx.beginPath()
    if (o.mood === 'joy') {
      ctx.ellipse(0, hy + R * 0.16, R * 0.26, R * 0.2, 0, 0, Math.PI * 2)
    } else {
      ctx.ellipse(0, hy + R * 0.14, R * 0.28, R * 0.13, 0, 0, Math.PI * 2)
    }
    outline(ctx, P.BILL, T * 0.7)
  } else {
    // The knot of her neckerchief, seen from behind.
    ctx.beginPath()
    ctx.moveTo(-R * 0.4, hy + R * 0.38)
    ctx.lineTo(R * 0.4, hy + R * 0.38)
    ctx.lineTo(R * 0.3, hy + R * 0.52)
    ctx.lineTo(-R * 0.3, hy + R * 0.52)
    ctx.closePath()
    outline(ctx, P.SCARF, T * 0.8)
    ctx.beginPath()
    ctx.arc(0, hy + R * 0.45, R * 0.1, 0, Math.PI * 2)
    outline(ctx, P.SCARF, T * 0.6)
    // A little feather curl on top of the head.
    ctx.beginPath()
    ctx.arc(0, hy - R * 0.5, R * 0.12, Math.PI * 0.2, Math.PI * 1.4)
    ctx.strokeStyle = P.INK
    ctx.lineWidth = ink(T) * 0.8
    ctx.stroke()
  }
}

function wing(ctx: CanvasRenderingContext2D, R: number, T: number, o: MamaPose, x: number, y: number, side: number, feathers = false): void {
  const beat = o.flying ? Math.sin(o.time * 40) : 0
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(side, 1)
  ctx.rotate(o.flying ? -0.9 + beat * 0.7 : 0.1)
  ctx.beginPath()
  ctx.ellipse(-R * 0.2, 0, R * 0.6, R * 0.3, 0, 0, Math.PI * 2)
  outline(ctx, P.MAMA_SHADE, T * 0.8)
  if (feathers) {
    // Two flight-feather lines so the wing reads at a glance.
    ctx.strokeStyle = P.INK
    ctx.lineWidth = ink(T) * 0.55
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(-R * 0.55, -R * 0.02)
    ctx.lineTo(R * 0.1, -R * 0.06)
    ctx.moveTo(-R * 0.5, R * 0.13)
    ctx.lineTo(R * 0.05, R * 0.1)
    ctx.stroke()
  }
  ctx.restore()
}

/** One eye and brow. `look` is the pupil's sideways lean; `mirror` flips the brow for a front view's right eye. */
function face(ctx: CanvasRenderingContext2D, ex: number, ey: number, R: number, mood: MamaMood, look: number, mirror = false): void {
  if (mood === 'dizzy') {
    ctx.strokeStyle = P.INK
    ctx.lineWidth = Math.max(1.5, R * 0.1)
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(ex - R * 0.12, ey - R * 0.12)
    ctx.lineTo(ex + R * 0.12, ey + R * 0.12)
    ctx.moveTo(ex + R * 0.12, ey - R * 0.12)
    ctx.lineTo(ex - R * 0.12, ey + R * 0.12)
    ctx.stroke()
    return
  }
  if (mood === 'joy') {
    ctx.strokeStyle = P.INK
    ctx.lineWidth = Math.max(1.5, R * 0.1)
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.arc(ex, ey + R * 0.04, R * 0.13, Math.PI * 1.1, Math.PI * 1.9)
    ctx.stroke()
    return
  }
  const r = R * (mood === 'worried' ? 0.19 : 0.16)
  ctx.beginPath()
  ctx.arc(ex, ey, r, 0, Math.PI * 2)
  ctx.fillStyle = '#ffffff'
  ctx.fill()
  ctx.strokeStyle = P.INK
  ctx.lineWidth = Math.max(1, R * 0.06)
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(ex + look * R * 0.05, ey + R * 0.02, r * 0.55, 0, Math.PI * 2)
  ctx.fillStyle = P.INK
  ctx.fill()
  ctx.beginPath()
  ctx.arc(ex + look * R * 0.05 + r * 0.2, ey - r * 0.2, r * 0.18, 0, Math.PI * 2)
  ctx.fillStyle = '#ffffff'
  ctx.fill()
  // Brow: determined normally, raised when worried.
  const s = mirror ? -1 : 1
  ctx.beginPath()
  ctx.strokeStyle = P.INK
  ctx.lineWidth = Math.max(1.5, R * 0.09)
  ctx.lineCap = 'round'
  if (mood === 'worried') {
    ctx.moveTo(ex - s * R * 0.2, ey - R * 0.26)
    ctx.lineTo(ex + s * R * 0.18, ey - R * 0.38)
  } else {
    ctx.moveTo(ex - s * R * 0.2, ey - R * 0.32)
    ctx.lineTo(ex + s * R * 0.18, ey - R * 0.24)
  }
  ctx.stroke()
}

export type DucklingMood = 'waiting' | 'excited' | 'following' | 'scared' | 'happy'

export interface DucklingPose {
  facingLeft: boolean
  mood: DucklingMood
  time: number
  lift?: number
  swimming?: boolean
  /** Skip the ground shadow — for icons. */
  flat?: boolean
}

/** A yellow fluffball with a tiny bill and enormous eyes. `r` is its body radius. */
export function drawDuckling(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, o: DucklingPose): void {
  const lift = o.lift ?? 0
  const bounce = o.mood === 'excited' ? Math.abs(Math.sin(o.time * 9)) * r * 0.5
    : o.mood === 'happy' ? Math.abs(Math.sin(o.time * 4)) * r * 0.15
      : o.mood === 'scared' ? Math.abs(Math.sin(o.time * 22)) * r * 0.25 : 0
  const lw = Math.max(1, r * 0.16)

  if (o.swimming) {
    ctx.beginPath()
    ctx.ellipse(x, y + r * 0.75, r * 1.3, r * 0.3, 0, 0, Math.PI * 2)
    ctx.strokeStyle = 'rgba(255,255,255,0.7)'
    ctx.lineWidth = Math.max(1, r * 0.12)
    ctx.stroke()
  } else if (!o.flat) {
    ctx.beginPath()
    ctx.ellipse(x, y + r * 0.92, r * 0.9, r * 0.24, 0, 0, Math.PI * 2)
    ctx.fillStyle = P.SHADOW
    ctx.fill()
  }

  ctx.save()
  ctx.translate(x, y - bounce - lift)
  ctx.scale(o.facingLeft ? -1 : 1, 1)

  const fill = (colour: string) => {
    ctx.fillStyle = colour
    ctx.fill()
    ctx.strokeStyle = P.INK
    ctx.lineWidth = lw
    ctx.lineJoin = 'round'
    ctx.stroke()
  }

  if (!o.swimming) {
    ctx.beginPath()
    ctx.ellipse(r * 0.1, r * 0.86, r * 0.28, r * 0.12, 0, 0, Math.PI * 2)
    fill(P.BILL)
  }
  ctx.beginPath()
  ctx.ellipse(-r * 0.12, r * 0.25, r * 0.92, r * 0.68, 0, 0, Math.PI * 2)
  fill(P.DUCKLING)
  ctx.beginPath()
  ctx.arc(r * 0.36, -r * 0.45, r * 0.6, 0, Math.PI * 2)
  fill(P.DUCKLING)
  // Fluff on top.
  ctx.beginPath()
  ctx.moveTo(r * 0.22, -r * 1.0)
  ctx.quadraticCurveTo(r * 0.3, -r * 1.35, r * 0.44, -r * 1.02)
  ctx.strokeStyle = P.INK
  ctx.lineWidth = lw
  ctx.stroke()

  ctx.beginPath()
  ctx.ellipse(r * 0.98, -r * 0.33, r * 0.3, r * 0.15, 0, 0, Math.PI * 2)
  fill(P.BILL)

  // Eye: tears when scared, closed happy arcs when home.
  const ex = r * 0.5
  const ey = -r * 0.58
  if (o.mood === 'happy') {
    ctx.beginPath()
    ctx.arc(ex, ey + r * 0.05, r * 0.16, Math.PI * 1.1, Math.PI * 1.9)
    ctx.strokeStyle = P.INK
    ctx.lineWidth = lw
    ctx.lineCap = 'round'
    ctx.stroke()
  } else {
    const er = r * (o.mood === 'scared' ? 0.27 : 0.23)
    ctx.beginPath()
    ctx.arc(ex, ey, er, 0, Math.PI * 2)
    ctx.fillStyle = '#ffffff'
    ctx.fill()
    ctx.beginPath()
    ctx.arc(ex + r * 0.06, ey + r * 0.02, er * (o.mood === 'scared' ? 0.4 : 0.6), 0, Math.PI * 2)
    ctx.fillStyle = P.INK
    ctx.fill()
    ctx.beginPath()
    ctx.arc(ex + r * 0.1, ey - r * 0.06, er * 0.22, 0, Math.PI * 2)
    ctx.fillStyle = '#ffffff'
    ctx.fill()
    if (o.mood === 'scared') {
      const t = (o.time * 3) % 1
      ctx.beginPath()
      ctx.arc(ex - r * 0.05, ey + r * 0.3 + t * r * 0.5, r * 0.1, 0, Math.PI * 2)
      ctx.fillStyle = '#8fd8ff'
      ctx.globalAlpha = 1 - t
      ctx.fill()
      ctx.globalAlpha = 1
    }
  }

  // Wing: waving while it waits, flapping when Mama is close or it is running.
  const wave = o.mood === 'excited' || o.mood === 'scared' ? Math.sin(o.time * 18)
    : o.mood === 'waiting' ? Math.sin(o.time * 3) * 0.6 : Math.sin(o.time * 6) * 0.15
  ctx.save()
  ctx.translate(-r * 0.25, r * 0.15)
  ctx.rotate(-0.4 - wave * 0.8)
  ctx.beginPath()
  ctx.ellipse(-r * 0.32, 0, r * 0.42, r * 0.2, 0, 0, Math.PI * 2)
  fill(P.DUCKLING_SHADE)
  ctx.restore()

  ctx.restore()
}

export function drawHeart(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, colour: string): void {
  ctx.beginPath()
  ctx.moveTo(x, y + s * 0.9)
  ctx.bezierCurveTo(x - s * 1.6, y - s * 0.2, x - s * 0.6, y - s * 1.2, x, y - s * 0.35)
  ctx.bezierCurveTo(x + s * 0.6, y - s * 1.2, x + s * 1.6, y - s * 0.2, x, y + s * 0.9)
  ctx.fillStyle = colour
  ctx.fill()
}

export function drawStar(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, colour: string, T: number): void {
  ctx.beginPath()
  for (let k = 0; k < 10; k++) {
    const a = -Math.PI / 2 + (k * Math.PI) / 5
    const rr = k % 2 === 0 ? r : r * 0.45
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr)
  }
  ctx.closePath()
  ctx.fillStyle = colour
  ctx.fill()
  ctx.strokeStyle = P.INK
  ctx.lineWidth = Math.max(1, ink(T) * 0.6)
  ctx.stroke()
}

/** A twig nest. Drawn under its duckling. */
export function drawNest(ctx: CanvasRenderingContext2D, x: number, y: number, T: number): void {
  ctx.beginPath()
  ctx.ellipse(x, y, T * 0.4, T * 0.17, 0, 0, Math.PI * 2)
  ctx.fillStyle = P.NEST_DARK
  ctx.fill()
  ctx.beginPath()
  ctx.ellipse(x, y + T * 0.04, T * 0.4, T * 0.15, 0, 0, Math.PI)
  ctx.lineTo(x - T * 0.4, y + T * 0.04)
  ctx.fillStyle = P.NEST
  ctx.fill()
  ctx.beginPath()
  ctx.ellipse(x, y + T * 0.02, T * 0.4, T * 0.17, 0, 0, Math.PI * 2)
  ctx.strokeStyle = P.INK
  ctx.lineWidth = ink(T)
  ctx.stroke()
  // Twig strokes.
  ctx.strokeStyle = P.NEST_DARK
  ctx.lineWidth = Math.max(1, T * 0.025)
  ctx.beginPath()
  for (let k = 0; k < 4; k++) {
    const sx = x - T * 0.3 + k * T * 0.18
    ctx.moveTo(sx, y + T * 0.08)
    ctx.lineTo(sx + T * 0.14, y + T * 0.13)
  }
  ctx.stroke()
}
