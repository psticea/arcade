import { diveStage, type Thing, type WaddleState } from '../simulation.ts'
import * as P from './palette.ts'

/** Ink line width for a tile size: thick enough to read on a phone, never hairline. */
export function ink(T: number): number {
  return Math.max(1.25, T * 0.045)
}

export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2))
  ctx.beginPath()
  ctx.moveTo(x + rr, y)
  ctx.arcTo(x + w, y, x + w, y + h, rr)
  ctx.arcTo(x + w, y + h, x, y + h, rr)
  ctx.arcTo(x, y + h, x, y, rr)
  ctx.arcTo(x, y, x + w, y, rr)
  ctx.closePath()
}

function fillInk(ctx: CanvasRenderingContext2D, fill: string, T: number): void {
  ctx.fillStyle = fill
  ctx.fill()
  ctx.strokeStyle = P.INK
  ctx.lineWidth = ink(T)
  ctx.lineJoin = 'round'
  ctx.stroke()
}

function groundShadow(ctx: CanvasRenderingContext2D, cx: number, y: number, rx: number, ry: number): void {
  ctx.beginPath()
  ctx.ellipse(cx, y, rx, ry, 0, 0, Math.PI * 2)
  ctx.fillStyle = P.SHADOW
  ctx.fill()
}

function wheel(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, spin: number, T: number): void {
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  fillInk(ctx, P.TYRE, T)
  ctx.beginPath()
  ctx.arc(x, y, r * 0.45, 0, Math.PI * 2)
  ctx.fillStyle = P.HUB
  ctx.fill()
  ctx.strokeStyle = P.TYRE
  ctx.lineWidth = Math.max(1, r * 0.2)
  ctx.beginPath()
  ctx.moveTo(x + Math.cos(spin) * r * 0.45, y + Math.sin(spin) * r * 0.45)
  ctx.lineTo(x - Math.cos(spin) * r * 0.45, y - Math.sin(spin) * r * 0.45)
  ctx.stroke()
}

/** Big round eye. `look` shifts the pupil toward where the owner is heading. */
function eye(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, look: number): void {
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fillStyle = '#ffffff'
  ctx.fill()
  ctx.strokeStyle = P.INK
  ctx.lineWidth = Math.max(1, r * 0.22)
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(x + look * r * 0.35, y + r * 0.05, r * 0.5, 0, Math.PI * 2)
  ctx.fillStyle = P.INK
  ctx.fill()
  ctx.beginPath()
  ctx.arc(x + look * r * 0.35 + r * 0.15, y - r * 0.15, r * 0.16, 0, Math.PI * 2)
  ctx.fillStyle = '#ffffff'
  ctx.fill()
}

/** A round toy car with a bubble cab, a headlight eye and a grin. Mirrored so the face leads. */
export function drawCar(ctx: CanvasRenderingContext2D, x: number, y: number, T: number, dir: number, thing: Thing, time: number): void {
  const colour = P.CAR_COLOURS[thing.look % P.CAR_COLOURS.length] ?? P.CORAL
  const w = T * 0.9
  const bx = x + (T - w) / 2
  const by = y + T * 0.34
  const bh = T * 0.4
  const bounce = Math.abs(Math.sin(time * 14 + thing.look)) * T * 0.02
  groundShadow(ctx, bx + w / 2, y + T * 0.86, w * 0.5, T * 0.07)
  ctx.save()
  ctx.translate(bx + w / 2, -bounce)
  ctx.scale(dir, 1)
  ctx.translate(-(bx + w / 2), 0)

  // Cab.
  ctx.beginPath()
  ctx.moveTo(bx + w * 0.16, by + 1)
  ctx.quadraticCurveTo(bx + w * 0.2, by - T * 0.22, bx + w * 0.48, by - T * 0.22)
  ctx.quadraticCurveTo(bx + w * 0.7, by - T * 0.22, bx + w * 0.76, by + 1)
  ctx.closePath()
  fillInk(ctx, colour, T)
  ctx.beginPath()
  ctx.moveTo(bx + w * 0.26, by)
  ctx.quadraticCurveTo(bx + w * 0.29, by - T * 0.15, bx + w * 0.47, by - T * 0.15)
  ctx.lineTo(bx + w * 0.47, by)
  ctx.closePath()
  ctx.fillStyle = P.GLASS
  ctx.fill()
  ctx.beginPath()
  ctx.moveTo(bx + w * 0.52, by)
  ctx.lineTo(bx + w * 0.52, by - T * 0.15)
  ctx.quadraticCurveTo(bx + w * 0.64, by - T * 0.15, bx + w * 0.68, by)
  ctx.closePath()
  ctx.fill()

  // Body.
  roundRect(ctx, bx, by, w, bh, bh * 0.45)
  fillInk(ctx, colour, T)
  ctx.fillStyle = 'rgba(255,255,255,0.35)'
  roundRect(ctx, bx + w * 0.1, by + bh * 0.14, w * 0.5, bh * 0.16, bh * 0.08)
  ctx.fill()

  eye(ctx, bx + w * 0.86, by + bh * 0.38, T * 0.085, 1)
  ctx.beginPath()
  ctx.arc(bx + w * 0.8, by + bh * 0.62, T * 0.07, 0.25, Math.PI * 0.85)
  ctx.strokeStyle = P.INK
  ctx.lineWidth = Math.max(1, T * 0.03)
  ctx.lineCap = 'round'
  ctx.stroke()

  wheel(ctx, bx + w * 0.24, by + bh, T * 0.1, time * 9 * dir, T)
  wheel(ctx, bx + w * 0.74, by + bh, T * 0.1, time * 9 * dir, T)
  ctx.restore()
}

/** A big grumpy lorry: a cream box trailer and a cab with a scowl. */
export function drawTruck(ctx: CanvasRenderingContext2D, x: number, y: number, T: number, dir: number, thing: Thing, time: number): void {
  const colour = P.TRUCK_COLOURS[thing.look % P.TRUCK_COLOURS.length] ?? P.CORAL
  const w = T * thing.len - T * 0.1
  const bx = x + T * 0.05
  const by = y + T * 0.14
  const bh = T * 0.6
  groundShadow(ctx, bx + w / 2, y + T * 0.88, w * 0.5, T * 0.08)
  ctx.save()
  ctx.translate(bx + w / 2, 0)
  ctx.scale(dir, 1)
  ctx.translate(-(bx + w / 2), 0)

  roundRect(ctx, bx, by, w * 0.68, bh, T * 0.08)
  fillInk(ctx, '#f3ead7', T)
  ctx.fillStyle = colour
  ctx.fillRect(bx + T * 0.06, by + bh * 0.4, w * 0.68 - T * 0.12, bh * 0.18)

  const cx = bx + w * 0.7
  const cw = w * 0.3
  roundRect(ctx, cx, by + bh * 0.16, cw, bh * 0.84, T * 0.12)
  fillInk(ctx, colour, T)
  roundRect(ctx, cx + cw * 0.45, by + bh * 0.24, cw * 0.42, bh * 0.28, T * 0.05)
  ctx.fillStyle = P.GLASS
  ctx.fill()

  const ex = cx + cw * 0.66
  const ey = by + bh * 0.62
  eye(ctx, ex, ey, T * 0.085, 1)
  ctx.beginPath()
  ctx.moveTo(ex - T * 0.11, ey - T * 0.15)
  ctx.lineTo(ex + T * 0.1, ey - T * 0.08)
  ctx.strokeStyle = P.INK
  ctx.lineWidth = Math.max(1.5, T * 0.05)
  ctx.lineCap = 'round'
  ctx.stroke()

  wheel(ctx, bx + w * 0.16, by + bh, T * 0.11, time * 7 * dir, T)
  wheel(ctx, bx + w * 0.5, by + bh, T * 0.11, time * 7 * dir, T)
  wheel(ctx, cx + cw * 0.55, by + bh, T * 0.11, time * 7 * dir, T)
  ctx.restore()
}

export function drawLog(ctx: CanvasRenderingContext2D, x: number, y: number, len: number, T: number, thing: Thing, time: number): void {
  const by = y + T * 0.18
  const bh = T * 0.64
  const bob = Math.sin(time * 2.4 + thing.look) * T * 0.015
  // Wake.
  ctx.beginPath()
  ctx.ellipse(x + len / 2, y + T * 0.84, len / 2, T * 0.08, 0, 0, Math.PI * 2)
  ctx.fillStyle = 'rgba(255,255,255,0.28)'
  ctx.fill()

  roundRect(ctx, x + T * 0.04, by + bob, len - T * 0.08, bh, bh * 0.5)
  fillInk(ctx, P.BARK, T)
  ctx.save()
  ctx.strokeStyle = P.BARK_DARK
  ctx.lineWidth = Math.max(1, T * 0.035)
  ctx.lineCap = 'round'
  ctx.beginPath()
  for (let i = 0; i < len / T * 2 - 1; i++) {
    const bx = x + T * 0.3 + i * T * 0.5
    const row = i % 2 === 0 ? 0.32 : 0.66
    ctx.moveTo(bx, by + bob + bh * row)
    ctx.lineTo(bx + T * 0.22, by + bob + bh * row)
  }
  ctx.stroke()
  ctx.fillStyle = 'rgba(255,255,255,0.18)'
  roundRect(ctx, x + T * 0.2, by + bob + bh * 0.1, len - T * 0.6, bh * 0.14, bh * 0.07)
  ctx.fill()
  ctx.restore()

  // Cut end with rings.
  const ex = x + len - T * 0.2
  ctx.beginPath()
  ctx.ellipse(ex, by + bob + bh / 2, T * 0.14, bh * 0.44, 0, 0, Math.PI * 2)
  fillInk(ctx, P.BARK_END, T)
  ctx.beginPath()
  ctx.ellipse(ex, by + bob + bh / 2, T * 0.07, bh * 0.22, 0, 0, Math.PI * 2)
  ctx.strokeStyle = P.BARK
  ctx.lineWidth = Math.max(1, T * 0.025)
  ctx.stroke()

  // Some logs sprout a leaf.
  if (thing.look % 3 === 0) {
    const lx = x + len * 0.35
    const ly = by + bob
    ctx.beginPath()
    ctx.ellipse(lx, ly - T * 0.06, T * 0.1, T * 0.05, -0.6, 0, Math.PI * 2)
    fillInk(ctx, P.GRASS_LIGHT, T * 0.6)
  }
}

/**
 * A row of turtles. Divers turn orange, sweat and sink a little before they go
 * under; while under, only bubbles show where they are.
 */
export function drawTurtles(
  ctx: CanvasRenderingContext2D, state: WaddleState,
  x: number, y: number, T: number, dir: number, thing: Thing, time: number,
): void {
  const stage = diveStage(state, thing)
  for (let i = 0; i < thing.len; i++) {
    const cx = x + (i + 0.5) * T
    const cy = y + T * 0.55
    if (stage === 2) {
      ctx.save()
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)'
      ctx.lineWidth = Math.max(1, T * 0.025)
      const r = T * (0.15 + ((time * 1.5 + i * 0.3) % 1) * 0.25)
      ctx.globalAlpha = 1 - ((time * 1.5 + i * 0.3) % 1)
      ctx.beginPath()
      ctx.ellipse(cx, cy, r, r * 0.4, 0, 0, Math.PI * 2)
      ctx.stroke()
      ctx.globalAlpha = 1
      for (let b = 0; b < 2; b++) {
        const t = (time * 1.2 + b * 0.5 + i * 0.37) % 1
        ctx.beginPath()
        ctx.arc(cx + Math.sin(time * 3 + b + i) * T * 0.12, cy - t * T * 0.25, T * 0.04 * (1 - t * 0.5), 0, Math.PI * 2)
        ctx.stroke()
      }
      ctx.restore()
      continue
    }
    const warn = stage === 1
    const sink = warn ? 0.82 + Math.sin(time * 18) * 0.04 : 1
    const R = T * 0.34 * sink
    const paddle = Math.sin(time * 6 + i * 1.7)

    // Flippers.
    ctx.fillStyle = P.TURTLE_SKIN
    for (const s of [-1, 1]) {
      ctx.beginPath()
      ctx.ellipse(cx + s * R * 0.6 + paddle * R * 0.08, cy + R * 0.55, R * 0.25, R * 0.12, s * 0.5, 0, Math.PI * 2)
      ctx.fill()
    }
    // Head, leading.
    const hx = cx + dir * R * 1.05
    const hr = R * 0.38
    ctx.beginPath()
    ctx.arc(hx, cy - R * 0.05, hr, 0, Math.PI * 2)
    fillInk(ctx, P.TURTLE_SKIN, T)
    const ex = hx + dir * hr * 0.3
    const ey = cy - R * 0.15
    ctx.beginPath()
    ctx.arc(ex, ey, hr * (warn ? 0.42 : 0.3), 0, Math.PI * 2)
    ctx.fillStyle = '#ffffff'
    ctx.fill()
    ctx.beginPath()
    ctx.arc(ex + dir * hr * 0.08, ey, hr * (warn ? 0.14 : 0.16), 0, Math.PI * 2)
    ctx.fillStyle = P.INK
    ctx.fill()
    if (!warn) {
      // Sleepy lid.
      ctx.beginPath()
      ctx.arc(ex, ey, hr * 0.33, Math.PI * 1.05, Math.PI * 1.95)
      ctx.closePath()
      ctx.fillStyle = P.TURTLE_SKIN
      ctx.fill()
    }

    // Shell.
    ctx.beginPath()
    ctx.ellipse(cx, cy, R, R * 0.74, 0, Math.PI, 0)
    ctx.quadraticCurveTo(cx + R, cy + R * 0.32, cx, cy + R * 0.32)
    ctx.quadraticCurveTo(cx - R, cy + R * 0.32, cx - R, cy)
    ctx.closePath()
    fillInk(ctx, warn ? P.SHELL_WARN : P.SHELL, T)
    ctx.fillStyle = warn ? '#ffc56a' : P.SHELL_LIGHT
    for (const [sx, sy, sr] of [[0, -0.35, 0.26], [-0.5, -0.12, 0.2], [0.5, -0.12, 0.2]] as const) {
      ctx.beginPath()
      ctx.ellipse(cx + sx * R, cy + sy * R, sr * R, sr * R * 0.75, 0, 0, Math.PI * 2)
      ctx.fill()
    }

    if (warn && i === 0) {
      // Sweat drop and a worried "!" so the dive is never a surprise.
      const t = (time * 2) % 1
      ctx.beginPath()
      ctx.arc(hx - dir * hr * 0.6, cy - R * 0.5 + t * R * 0.4, R * 0.1, 0, Math.PI * 2)
      ctx.fillStyle = '#9fe1ff'
      ctx.globalAlpha = 1 - t
      ctx.fill()
      ctx.globalAlpha = 1
      bubble(ctx, cx, y + T * 0.02, T * 0.16, '!', T)
    }
  }
}

/** A round speech bubble with a single glyph — used for warnings. */
export function bubble(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, glyph: string, T: number): void {
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  fillInk(ctx, '#ffffff', T * 0.8)
  ctx.font = `800 ${Math.round(r * 1.5)}px ${P.FONT}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = P.CORAL
  ctx.fillText(glyph, x, y + r * 0.08)
}
