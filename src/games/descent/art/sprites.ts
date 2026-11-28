import { css, type Rgb } from './palette.ts'

/**
 * Pre-rendered light sprites.
 *
 * Every glow in the cave used to be a fresh `createRadialGradient` per light per
 * frame — the lamp alone was twelve of them — which is cheap on a desktop GPU
 * and a frame-time cliff on a mid-range phone. A radial falloff is the same
 * picture every time, so it is drawn once per colour and stamped with
 * `drawImage`, which every canvas implementation accelerates.
 */

const SIZE = 64
const cache = new Map<string, HTMLCanvasElement>()

/** A soft round falloff in `colour`, opaque at the centre and clear at the rim. */
export function glowSprite(colour: Rgb): HTMLCanvasElement {
  const key = `${colour[0] | 0},${colour[1] | 0},${colour[2] | 0}`
  const cached = cache.get(key)
  if (cached) return cached
  if (cache.size > 48) cache.clear()

  const canvas = document.createElement('canvas')
  canvas.width = SIZE
  canvas.height = SIZE
  const ctx = canvas.getContext('2d')
  if (ctx) {
    const gradient = ctx.createRadialGradient(SIZE / 2, SIZE / 2, 0, SIZE / 2, SIZE / 2, SIZE / 2)
    gradient.addColorStop(0, css(colour, 1))
    gradient.addColorStop(0.45, css(colour, 0.42))
    gradient.addColorStop(1, css(colour, 0))
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, SIZE, SIZE)
  }
  cache.set(key, canvas)
  return canvas
}

/** Stamp a glow of radius `r` centred on (x, y) at the given strength. */
export function stampGlow(
  ctx: CanvasRenderingContext2D,
  colour: Rgb,
  x: number,
  y: number,
  r: number,
  alpha: number,
): void {
  if (alpha <= 0.003 || r <= 0) return
  ctx.globalAlpha = Math.min(1, alpha)
  ctx.drawImage(glowSprite(colour), x - r, y - r, r * 2, r * 2)
  ctx.globalAlpha = 1
}

/**
 * The lamp cone, baked once in the drone's local frame (pointing down +y).
 *
 * Built from overlapping soft discs down its axis rather than a clipped wedge:
 * a wedge has straight sides, and straight sides read as a grey polygon lying
 * on the floor instead of as light.
 */
export interface LampSprite {
  canvas: HTMLCanvasElement
  /** Local-space rectangle the sprite covers, in world units. */
  left: number
  top: number
  width: number
  height: number
}

let lamp: LampSprite | undefined

export function lampSprite(colour: Rgb, reach: number): LampSprite {
  if (lamp) return lamp
  const pxPerUnit = 8
  const halfWidth = 1.8 + reach * 0.36
  const top = -6
  const bottom = reach + halfWidth
  const width = halfWidth * 2
  const height = bottom - top

  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(width * pxPerUnit)
  canvas.height = Math.ceil(height * pxPerUnit)
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.scale(pxPerUnit, pxPerUnit)
    ctx.translate(halfWidth, -top)
    ctx.globalCompositeOperation = 'lighter'

    const steps = 10
    for (let i = 1; i <= steps; i++) {
      const t = i / steps
      const distance = reach * t
      const radius = 1.6 + reach * t * 0.36
      // Near-linear falloff: squaring it collapses the cone into a blob around
      // the hull and throws away the point of a directional lamp.
      const fade = (1 - t * 0.86) * 0.32
      const disc = ctx.createRadialGradient(0, distance, 0, 0, distance, radius)
      disc.addColorStop(0, css(colour, fade))
      disc.addColorStop(0.5, css(colour, fade * 0.55))
      disc.addColorStop(1, css(colour, 0))
      ctx.fillStyle = disc
      ctx.fillRect(-radius, distance - radius, radius * 2, radius * 2)
    }

    // A hot core under the lamp, so the rock right below is fully exposed on
    // the last few metres of an approach.
    const core = ctx.createRadialGradient(0, 2, 0, 0, 2, 8)
    core.addColorStop(0, css(colour, 0.85))
    core.addColorStop(0.4, css(colour, 0.3))
    core.addColorStop(1, css(colour, 0))
    ctx.fillStyle = core
    ctx.fillRect(-8, -6, 16, 16)

    // A small pool all round, so the hull is never a silhouette in its own shadow.
    const pool = ctx.createRadialGradient(0, 0, 0, 0, 0, 4.5)
    pool.addColorStop(0, css(colour, 0.45))
    pool.addColorStop(1, css(colour, 0))
    ctx.fillStyle = pool
    ctx.fillRect(-4.5, -4.5, 9, 9)
  }

  lamp = { canvas, left: -halfWidth, top, width, height }
  return lamp
}
