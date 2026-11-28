import { clamp } from '../../../lib/math.ts'
import { drawHeart, drawStar } from './family.ts'
import * as P from './palette.ts'

/**
 * WADDLE's own particles. The shared ones draw additively, which is right on a
 * black screen and washes out to white on a sunny one; these are ordinary
 * painted shapes. Positions are in squares so a resize never misplaces them.
 */
export type ParticleKind = 'feather' | 'drop' | 'spark' | 'heart' | 'puff'

export interface Particle {
  kind: ParticleKind
  x: number
  y: number
  vx: number
  vy: number
  life: number
  max: number
  size: number
  rot: number
  spin: number
  colour: string
}

const GRAVITY: Record<ParticleKind, number> = { feather: 1.2, drop: 14, spark: 0, heart: -1.5, puff: -0.6 }
const DRAG: Record<ParticleKind, number> = { feather: 2.5, drop: 0.5, spark: 3, heart: 1.5, puff: 3 }
const MAX_PARTICLES = 240

export interface BurstSpec {
  count: number
  speed: [number, number]
  life: [number, number]
  size: [number, number]
  colours: readonly string[]
  /** Emit around this angle instead of in every direction. */
  angle?: number
  spread?: number
}

export function burst(list: Particle[], kind: ParticleKind, x: number, y: number, spec: BurstSpec): void {
  for (let i = 0; i < spec.count; i++) {
    if (list.length >= MAX_PARTICLES) list.shift()
    const a = spec.angle === undefined ? Math.random() * Math.PI * 2 : spec.angle + (Math.random() - 0.5) * (spec.spread ?? 1)
    const v = spec.speed[0] + Math.random() * (spec.speed[1] - spec.speed[0])
    const life = spec.life[0] + Math.random() * (spec.life[1] - spec.life[0])
    list.push({
      kind, x, y,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v,
      life, max: life,
      size: spec.size[0] + Math.random() * (spec.size[1] - spec.size[0]),
      rot: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 8,
      colour: spec.colours[i % spec.colours.length] ?? '#ffffff',
    })
  }
}

export function updateParticles(list: Particle[], dt: number): void {
  let w = 0
  for (const p of list) {
    p.life -= dt
    if (p.life <= 0) continue
    p.vy += GRAVITY[p.kind] * dt
    const drag = Math.exp(-DRAG[p.kind] * dt)
    p.vx *= drag
    p.vy *= drag
    p.x += p.vx * dt
    p.y += p.vy * dt
    p.rot += p.spin * dt
    if (p.kind === 'feather') p.x += Math.sin(p.life * 6 + p.rot) * dt * 0.4
    list[w++] = p
  }
  list.length = w
}

export function drawParticles(ctx: CanvasRenderingContext2D, list: readonly Particle[], T: number): void {
  ctx.save()
  for (const p of list) {
    const t = p.life / p.max
    const x = p.x * T
    const y = p.y * T
    const s = p.size * T
    ctx.globalAlpha = Math.min(1, t * 2)
    switch (p.kind) {
      case 'feather':
        ctx.save()
        ctx.translate(x, y)
        ctx.rotate(p.rot)
        ctx.beginPath()
        ctx.ellipse(0, 0, s, s * 0.38, 0, 0, Math.PI * 2)
        ctx.fillStyle = p.colour
        ctx.fill()
        ctx.strokeStyle = P.INK
        ctx.globalAlpha *= 0.5
        ctx.lineWidth = 1
        ctx.stroke()
        ctx.restore()
        break
      case 'drop':
        ctx.beginPath()
        ctx.arc(x, y, s * (0.6 + t * 0.4), 0, Math.PI * 2)
        ctx.fillStyle = p.colour
        ctx.fill()
        break
      case 'spark':
        drawStar(ctx, x, y, s * (0.5 + t * 0.5), p.colour, T * 0.6)
        break
      case 'heart':
        drawHeart(ctx, x, y, s, p.colour)
        break
      case 'puff':
        ctx.beginPath()
        ctx.arc(x, y, s * (1.6 - t * 0.6), 0, Math.PI * 2)
        ctx.fillStyle = p.colour
        ctx.globalAlpha = t * 0.6
        ctx.fill()
        break
    }
  }
  ctx.restore()
}

export interface Popup { x: number; y: number; text: string; colour: string; size: number; age: number; life: number; drift?: number }
export interface Banner { title: string; sub: string; colour: string; age: number; life: number }

export function drawPopups(
  ctx: CanvasRenderingContext2D, popups: readonly Popup[], T: number, boardW = Infinity, boardH = Infinity,
): void {
  if (popups.length === 0) return
  ctx.save()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'

  const edgePad = Math.max(10, T * 0.3)
  interface Placed { x: number; y: number; halfW: number; halfH: number; size: number; alpha: number; p: Popup }
  const placed: Placed[] = []

  // Place newest popups first so primary callouts keep their natural spot and older ones stack cleanly out of the way.
  for (let i = popups.length - 1; i >= 0; i--) {
    const p = popups[i]
    if (!p) continue
    const t = p.age / p.life
    const pop = t < 0.12 ? 0.6 + (t / 0.12) * 0.55 : 1.15 - Math.min(0.15, (t - 0.12) * 0.5)
    const size = Math.round(clamp(T * 0.4, 13, 26) * p.size * pop)
    ctx.font = `800 ${size}px ${P.FONT}`
    const alpha = t > 0.7 ? 1 - (t - 0.7) / 0.3 : 1
    const halfW = ctx.measureText(p.text).width / 2 + 4
    const halfH = size * 0.62
    const minX = halfW + edgePad
    const maxX = Math.max(minX, boardW - halfW - edgePad)
    const x = Number.isFinite(boardW) ? clamp(p.x * T, minX, maxX) : p.x * T
    const drift = p.drift ?? -0.8
    const minY = halfH + 6
    const maxY = Number.isFinite(boardH) ? Math.max(minY, boardH - halfH - 6) : Infinity
    let y = clamp(p.y * T + t * T * drift, minY, maxY)

    // Stack vertically away from any overlapping popup so labels never collide.
    const pushDown = drift > 0 || y < T * 2.2
    for (let pass = 0; pass < 4; pass++) {
      let moved = false
      for (const other of placed) {
        if (Math.abs(x - other.x) < halfW + other.halfW + 6 && Math.abs(y - other.y) < halfH + other.halfH + 4) {
          const stepY = halfH + other.halfH + 6
          y = clamp(pushDown ? other.y + stepY : other.y - stepY, minY, maxY)
          moved = true
        }
      }
      if (!moved) break
    }
    placed.push({ x, y, halfW, halfH, size, alpha, p })
  }

  for (let i = placed.length - 1; i >= 0; i--) {
    const item = placed[i]
    if (!item) continue
    ctx.font = `800 ${item.size}px ${P.FONT}`
    ctx.globalAlpha = item.alpha
    ctx.lineWidth = Math.max(3, item.size * 0.22)
    ctx.strokeStyle = P.INK
    ctx.strokeText(item.p.text, item.x, item.y)
    ctx.fillStyle = item.p.colour
    ctx.fillText(item.p.text, item.x, item.y)
  }
  ctx.restore()
}

export function drawBanner(ctx: CanvasRenderingContext2D, banner: Banner | undefined, cx: number, cy: number, boardW: number): void {
  if (!banner) return
  const t = banner.age / banner.life
  const scale = t < 0.12 ? 0.6 + (t / 0.12) * 0.5 : t < 0.22 ? 1.1 - ((t - 0.12) / 0.1) * 0.1 : 1
  const alpha = t > 0.8 ? 1 - (t - 0.8) / 0.2 : 1
  const size = Math.round(clamp(boardW * 0.14, 30, 64) * scale)
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  ctx.font = `800 ${size}px ${P.FONT}`
  ctx.lineWidth = Math.max(5, size * 0.2)
  ctx.strokeStyle = P.INK
  ctx.strokeText(banner.title, cx, cy - size * 0.25)
  ctx.fillStyle = banner.colour
  ctx.fillText(banner.title, cx, cy - size * 0.25)
  if (banner.sub) {
    const subSize = Math.round(clamp(boardW * 0.038, 12, 17))
    ctx.font = `700 ${subSize}px ${P.FONT}`
    const w = Math.min(boardW - 16, ctx.measureText(banner.sub).width + subSize * 1.6)
    const y = cy + size * 0.55
    ctx.beginPath()
    ctx.roundRect(cx - w / 2, y - subSize * 0.95, w, subSize * 1.9, subSize)
    ctx.fillStyle = 'rgba(42, 36, 51, 0.88)'
    ctx.fill()
    ctx.fillStyle = '#ffffff'
    ctx.fillText(banner.sub, cx, y + 1, boardW - 28)
  }
  ctx.restore()
}
