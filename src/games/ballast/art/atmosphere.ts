import type { Rng } from '../../../lib/prng.ts'
import { clamp } from '../../../lib/math.ts'
import { SHAFT_WIDTH, type ShaftZone } from '../simulation.ts'
import { css, shade, LANTERN_COOL, type Rgb } from './palette.ts'
import { noise1 } from '../../../lib/noise.ts'
import { sx, sy, depthAt, type Frame } from './frame.ts'

/**
 * Water, light and everything drifting in it.
 *
 * The failing light *is* the difficulty curve: rays and caustics carry most of
 * the readability near the surface and are gone by 700 m, which forces the
 * player onto silhouette exactly as the shaft gets faster. Nothing here is
 * gameplay-critical on its own, so it can all be dialled down for reduced
 * motion without changing what the player has to do.
 */

const WARM_WHITE: Rgb = [255, 246, 222]

interface WaterCache {
  canvas: HTMLCanvasElement
  bucket: number
  shaftFrac: number
}

let waterCache: WaterCache | undefined

/**
 * The base water column, cached on a tiny 96x192 offscreen buffer and redrawn
 * only when the depth bucket changes (every 12 m). Replaces two full-screen
 * per-frame gradients at 3x DPR with a single smooth upsampled blit.
 */
export function paintWater(frame: Frame): void {
  const { ctx, palette } = frame
  const bucket = Math.floor(frame.depth / 12)
  const shaftFrac = Math.round(((SHAFT_WIDTH * frame.scale) / Math.max(1, frame.width)) * 50) / 50

  if (!waterCache || waterCache.bucket !== bucket || waterCache.shaftFrac !== shaftFrac) {
    const cw = 96
    const ch = 192
    const canvas = waterCache?.canvas ?? document.createElement('canvas')
    if (canvas.width !== cw) canvas.width = cw
    if (canvas.height !== ch) canvas.height = ch
    const wctx = canvas.getContext('2d')
    if (wctx) {
      const gradient = wctx.createLinearGradient(0, 0, 0, ch)
      gradient.addColorStop(0, css(palette.waterTop))
      gradient.addColorStop(0.55, css(palette.waterDeep))
      gradient.addColorStop(1, shade(palette.waterDeep, -0.4))
      wctx.fillStyle = gradient
      wctx.fillRect(0, 0, cw, ch)

      const half = cw * shaftFrac * 0.5
      const centre = cw * 0.5
      const column = wctx.createLinearGradient(centre - half, 0, centre + half, 0)
      column.addColorStop(0, css(palette.waterTop, 0))
      column.addColorStop(0.5, css(palette.waterTop, 0.28 + palette.daylight * 0.2))
      column.addColorStop(1, css(palette.waterTop, 0))
      wctx.fillStyle = column
      wctx.fillRect(centre - half, 0, half * 2, ch)
    }
    waterCache = { canvas, bucket, shaftFrac }
  }

  ctx.drawImage(waterCache.canvas, 0, 0, frame.width, frame.height)
}

/**
 * God rays through the broken rose window, far above and slightly off-centre.
 *
 * Drawn into the emissive layer so the bloom pass softens them; a hard-edged
 * wedge reads as a polygon, a bloomed one reads as light.
 */
export function drawGodRays(frame: Frame): void {
  const strength = frame.palette.daylight
  if (strength < 0.015) return

  const glow = frame.glow
  const originX = frame.width * 0.44
  const originY = -frame.height * 1.15
  const length = frame.height * 2.5

  glow.save()
  glow.globalCompositeOperation = 'lighter'
  glow.translate(originX, originY)

  const rays = 5
  for (let i = 0; i < rays; i++) {
    const seed = i * 3.7
    const angle = -0.34 + (i / (rays - 1)) * 0.68 + Math.sin(frame.view.time * 0.13 + seed) * 0.018
    const breathe = 0.55 + 0.45 * Math.sin(frame.view.time * 0.31 + seed * 1.7)
    const near = frame.width * (0.014 + noise1(seed) * 0.022)
    const far = near * (5 + noise1(seed + 9) * 5.5)
    const alpha = strength * (0.055 + 0.07 * breathe)

    glow.save()
    glow.rotate(angle)
    const gradient = glow.createLinearGradient(0, 0, 0, length)
    gradient.addColorStop(0, css(frame.palette.ray, alpha * 1.45))
    gradient.addColorStop(0.45, css(frame.palette.ray, alpha * 0.75))
    gradient.addColorStop(1, css(frame.palette.ray, 0))
    glow.fillStyle = gradient
    glow.beginPath()
    glow.moveTo(-near, 0)
    glow.lineTo(near, 0)
    glow.lineTo(far, length)
    glow.lineTo(-far, length)
    glow.closePath()
    glow.fill()
    glow.restore()
  }
  glow.restore()
}

/**
 * Caustics crawling across the masonry.
 *
 * Drawn into the low-res glow layer with plain stroked segments (no per-band
 * gradients), which keeps them luminous while eliminating ~40 gradient
 * allocations per frame.
 */
export function drawCaustics(frame: Frame): void {
  const strength = frame.palette.daylight
  if (strength < 0.025) return

  const glow = frame.glow
  const leftEdge = sx(frame, 0)
  const rightEdge = sx(frame, SHAFT_WIDTH)
  const drift = frame.depth * frame.scale
  const falloff = frame.scale * 22

  glow.save()
  glow.globalCompositeOperation = 'lighter'
  glow.lineCap = 'round'

  const bands = 8
  const spacing = frame.height / 4.5
  for (let i = 0; i < bands; i++) {
    const phase = i * 1.7
    const y = ((i * spacing - drift * 0.6) % (frame.height + spacing * 2) + frame.height + spacing * 2)
      % (frame.height + spacing * 2) - spacing
    if (y < -20 || y > frame.height + 20) continue
    const wobble = Math.sin(frame.view.time * 0.9 + phase) * frame.height * 0.02
    const alpha = strength * (0.06 + 0.055 * Math.sin(frame.view.time * 1.3 + phase))
    if (alpha <= 0.004) continue

    for (const [edge, direction] of [[leftEdge, -1], [rightEdge, 1]] as const) {
      if (direction < 0 && edge < 4) continue
      if (direction > 0 && frame.width - edge < 4) continue

      glow.beginPath()
      const steps = 4
      for (let s = 0; s <= steps; s++) {
        const t = s / steps
        const x = edge + direction * falloff * t
        const yy = y + wobble * Math.sin(t * 3.1 + frame.view.time * 1.1 + phase)
          + Math.sin(t * 7 + phase) * frame.scale * 1.4
        if (s === 0) glow.moveTo(x, yy)
        else glow.lineTo(x, yy)
      }
      glow.strokeStyle = css(frame.palette.ray, alpha * 0.55)
      glow.lineWidth = frame.scale * 2.2
      glow.stroke()

      glow.strokeStyle = css(WARM_WHITE, alpha * 0.75)
      glow.lineWidth = frame.scale * 0.65
      glow.stroke()
    }
  }
  glow.restore()
}

/** Silt and bubbles. Their upward drift is the only cue for sink speed. */
export function drawDrift(frame: Frame): void {
  const { ctx, palette, view } = frame

  ctx.save()
  ctx.fillStyle = css(palette.stoneLit, 1)
  for (const mote of view.motes) {
    const x = mote.x + Math.sin(view.time * 0.7 + mote.phase) * 3 * mote.layer
    ctx.globalAlpha = mote.alpha * (0.35 + palette.daylight * 0.65)
    ctx.fillRect(x, mote.y, mote.size, mote.size * 2.6)
  }
  ctx.restore()

  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  for (const bubble of view.bubbles) {
    const x = bubble.x + Math.sin(view.time * 2.1 + bubble.phase) * bubble.wobble
    const alpha = 0.06 + bubble.layer * 0.05
    ctx.strokeStyle = css(palette.stoneLit, alpha * 1.6)
    ctx.lineWidth = Math.max(0.6, bubble.radius * 0.34)
    ctx.beginPath()
    ctx.arc(x, bubble.y, bubble.radius, 0, Math.PI * 2)
    ctx.stroke()
    // The specular pip is what makes a circle read as a bubble.
    ctx.fillStyle = css(WARM_WHITE, alpha * 2.4)
    ctx.beginPath()
    ctx.arc(x - bubble.radius * 0.35, bubble.y - bubble.radius * 0.4, Math.max(0.4, bubble.radius * 0.24), 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

/** Sparks struck off the stone while the multiplier is climbing. */
export function drawSparks(frame: Frame): void {
  const glow = frame.glow
  glow.save()
  glow.globalCompositeOperation = 'lighter'
  for (const spark of frame.view.sparks) {
    if (spark.life <= 0) continue
    const t = spark.life / spark.maxLife
    const x = sx(frame, spark.x)
    const y = sy(frame, spark.depth)
    if (y < -20 || y > frame.height + 20) continue
    const color: Rgb = [255, Math.round(232 - spark.warmth * 70), Math.round(190 - spark.warmth * 120)]
    glow.fillStyle = css(color, t * 0.9)
    const size = spark.size * frame.scale * 0.5 * (0.4 + t)
    glow.fillRect(x - size / 2, y - size / 2, size, size * 1.6)
  }
  glow.restore()
}

/**
 * The surface, visible only for the first stretch of the descent.
 * Seeing it leave is what sells the descent as one-way.
 */
export function drawSurface(frame: Frame): void {
  const y = sy(frame, 0)
  if (y < -40) return
  const { ctx, palette } = frame

  ctx.save()
  const above = ctx.createLinearGradient(0, y - frame.height, 0, y)
  above.addColorStop(0, css(palette.ray, 0.5))
  above.addColorStop(0.75, css(palette.ray, 0.16))
  above.addColorStop(1, css(palette.ray, 0.04))
  ctx.fillStyle = above
  ctx.fillRect(0, y - frame.height, frame.width, frame.height)

  // A ripple line rather than a hard edge — a straight rule would read as a UI
  // divider, and this is water.
  ctx.globalCompositeOperation = 'lighter'
  ctx.strokeStyle = css(WARM_WHITE, 0.5)
  ctx.lineWidth = Math.max(1.5, frame.scale * 0.5)
  ctx.beginPath()
  for (let x = 0; x <= frame.width; x += 8) {
    const yy = y + Math.sin(x * 0.04 + frame.view.time * 1.7) * 2.4
      + Math.sin(x * 0.11 + frame.view.time * 2.6) * 1.2
    if (x === 0) ctx.moveTo(x, yy)
    else ctx.lineTo(x, yy)
  }
  ctx.stroke()
  ctx.restore()
}

let vignetteCache: { canvas: HTMLCanvasElement; w: number; h: number } | undefined

function getVignetteCanvas(width: number, height: number): HTMLCanvasElement {
  const cw = Math.max(64, Math.min(160, Math.ceil(width * 0.2)))
  const ch = Math.max(64, Math.min(320, Math.ceil(height * 0.2)))
  if (vignetteCache && vignetteCache.w === cw && vignetteCache.h === ch) {
    return vignetteCache.canvas
  }
  const canvas = document.createElement('canvas')
  canvas.width = cw
  canvas.height = ch
  const vctx = canvas.getContext('2d')
  if (vctx) {
    const gradient = vctx.createRadialGradient(
      cw / 2, ch * 0.42, ch * 0.18,
      cw / 2, ch * 0.5, ch * 0.82,
    )
    gradient.addColorStop(0, 'rgba(0,0,0,0)')
    gradient.addColorStop(0.6, 'rgba(0,0,0,0.22)')
    gradient.addColorStop(1, 'rgba(0,0,0,0.72)')
    vctx.fillStyle = gradient
    vctx.fillRect(0, 0, cw, ch)

    // Subtle top header scrim so the HUD stays legible even when a bright
    // stained-glass bay scrolls behind it on a 360px phone.
    const head = vctx.createLinearGradient(0, 0, 0, ch * 0.15)
    head.addColorStop(0, 'rgba(2,8,12,0.62)')
    head.addColorStop(0.6, 'rgba(2,8,12,0.28)')
    head.addColorStop(1, 'rgba(2,8,12,0)')
    vctx.fillStyle = head
    vctx.fillRect(0, 0, cw, ch * 0.15)

    // Soft bottom depth haze + grounding scrim folded into the same cached layer
    // so bottom touch prompts stay crisp without an extra full-screen pass.
    const foot = vctx.createLinearGradient(0, ch * 0.62, 0, ch)
    foot.addColorStop(0, 'rgba(2,8,12,0)')
    foot.addColorStop(0.65, 'rgba(2,8,12,0.34)')
    foot.addColorStop(1, 'rgba(2,8,12,0.72)')
    vctx.fillStyle = foot
    vctx.fillRect(0, ch * 0.62, cw, ch * 0.38)
  }
  vignetteCache = { canvas, w: cw, h: ch }
  return canvas
}

/** Pressure at the edges of the frame. Warms as the multiplier climbs. */
export function drawVignette(frame: Frame): void {
  const { ctx, glow, palette, view } = frame
  const cached = getVignetteCanvas(frame.width, frame.height)
  ctx.save()
  ctx.globalAlpha = 0.86 + palette.depthFraction * 0.14
  ctx.drawImage(cached, 0, 0, frame.width, frame.height)
  ctx.restore()

  // Warm pressure glow routes through the low-res glow layer instead of a 3x
  // full-canvas radial gradient.
  const warm = view.earn * 0.5 + view.heat * 0.5
  if (warm > 0.04) {
    const edge = glow.createRadialGradient(
      frame.width / 2, frame.height * 0.42, frame.height * 0.32,
      frame.width / 2, frame.height * 0.5, frame.height * 0.85,
    )
    edge.addColorStop(0, 'rgba(255,180,90,0)')
    edge.addColorStop(1, `rgba(255,170,80,${0.18 * warm})`)
    glow.save()
    glow.globalCompositeOperation = 'lighter'
    glow.fillStyle = edge
    glow.fillRect(0, 0, frame.width, frame.height)
    glow.restore()
  }
}

export interface GrainTexture {
  canvas: HTMLCanvasElement
  pattern: CanvasPattern | null
  size: number
}

/**
 * Suspended particulate, baked once as a low-alpha pattern.
 */
export function createGrain(rng: Rng, size = 128): GrainTexture {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return { canvas, pattern: null, size }
  const image = ctx.createImageData(size, size)
  for (let i = 0; i < image.data.length; i += 4) {
    const bright = rng.next() > 0.5
    const v = bright ? 220 : 12
    image.data[i] = v
    image.data[i + 1] = v
    image.data[i + 2] = v
    image.data[i + 3] = Math.floor(rng.next() * 11)
  }
  ctx.putImageData(image, 0, 0)
  return { canvas, pattern: ctx.createPattern(canvas, 'repeat'), size }
}

export function drawGrain(frame: Frame, grain: GrainTexture): void {
  if (!grain.pattern) return
  // Skip the 3M-pixel full-canvas grain pass at 3x DPR; high-density ashlar,
  // motes, and bubbles already break up banding cleanly without the fill cost.
  if (typeof window !== 'undefined' && (window.devicePixelRatio || 1) > 2) return
  const { ctx, view } = frame
  const offsetX = -Math.floor(((view.time * 61) % grain.size))
  const offsetY = -Math.floor(((view.time * 97) % grain.size))
  ctx.save()
  ctx.translate(offsetX, offsetY)
  ctx.fillStyle = grain.pattern
  ctx.fillRect(-offsetX, -offsetY, frame.width, frame.height)
  ctx.restore()
}

/**
 * Depth haze is folded into the cached vignette scrim so we avoid an extra
 * full-width 3x gradient pass every frame. Kept exported for callers.
 */
export function drawDepthHaze(_frame: Frame): void {
  // Folded into getVignetteCanvas() for 3x frame-rate parity.
}

/** The toll flash on a depth milestone: a pressure wave, not a strobe. */
export function drawToll(frame: Frame): void {
  const pulse = frame.view.tollPulse
  if (pulse <= 0.001) return
  const glow = frame.glow
  const t = 1 - pulse
  const radius = frame.height * (0.1 + t * 1.1)
  const centre = sx(frame, SHAFT_WIDTH / 2)
  const y = frame.anchorY

  glow.save()
  glow.globalCompositeOperation = 'lighter'
  const ring = glow.createRadialGradient(centre, y, radius * 0.72, centre, y, radius)
  ring.addColorStop(0, css(frame.palette.rim, 0))
  ring.addColorStop(0.65, css(frame.palette.rim, 0.16 * pulse * pulse))
  ring.addColorStop(1, css(frame.palette.rim, 0))
  glow.fillStyle = ring
  glow.fillRect(0, 0, frame.width, frame.height)
  glow.restore()
}

/** How far the player has strayed from the light, for subtle exposure drift. */
export function exposure(depth: number): number {
  return clamp(1 - depth / 3000, 0.35, 1)
}

/**
 * Visible horizontal current filaments sweeping across 'current' zones, so
 * lateral drift is immediately legible even in greyscale.
 */
export function drawCurrentStreams(frame: Frame, zones: readonly ShaftZone[]): void {
  const topDepth = depthAt(frame, -20)
  const bottomDepth = depthAt(frame, frame.height + 20)
  const { ctx, glow, view } = frame
  const leftEdge = sx(frame, 0)
  const rightEdge = sx(frame, SHAFT_WIDTH)
  const shaftW = rightEdge - leftEdge

  for (const zone of zones) {
    if (zone.kind !== 'current') continue
    if (zone.endDepth < topDepth || zone.startDepth > bottomDepth) continue

    const y0 = Math.max(0, sy(frame, zone.startDepth))
    const y1 = Math.min(frame.height, sy(frame, zone.endDepth))
    if (y1 - y0 < 8) continue

    const dir = zone.strength >= 0 ? 1 : -1
    const count = 9

    ctx.save()
    ctx.beginPath()
    ctx.rect(leftEdge, y0, shaftW, y1 - y0)
    ctx.clip()

    for (let i = 0; i < count; i++) {
      const frac = (i + 0.5) / count
      const y = y0 + frac * (y1 - y0)
      const phase = ((view.time * 0.85 * dir + i * 0.37) % 1 + 1) % 1
      const segW = shaftW * 0.28
      const xStart = leftEdge + phase * (shaftW + segW) - segW
      const xEnd = xStart + segW

      ctx.strokeStyle = css(LANTERN_COOL, 0.22)
      ctx.lineWidth = Math.max(1.2, frame.scale * 0.38)
      ctx.beginPath()
      ctx.moveTo(xStart, y)
      ctx.lineTo(xEnd, y)
      // Tiny directional arrowhead on the leading tip.
      const tipX = dir > 0 ? xEnd : xStart
      const tipSize = Math.max(3, frame.scale * 1.1)
      ctx.moveTo(tipX - dir * tipSize, y - tipSize * 0.65)
      ctx.lineTo(tipX, y)
      ctx.lineTo(tipX - dir * tipSize, y + tipSize * 0.65)
      ctx.stroke()

      glow.save()
      glow.globalCompositeOperation = 'lighter'
      glow.strokeStyle = css(LANTERN_COOL, 0.14)
      glow.lineWidth = Math.max(2, frame.scale * 0.8)
      glow.beginPath()
      glow.moveTo(xStart, y)
      glow.lineTo(xEnd, y)
      glow.stroke()
      glow.restore()
    }
    ctx.restore()
  }
}

/**
 * Lantern-only darkness shroud for 'dark' abyssal stretches: dims the shaft
 * away from the diving bell while leaving the lantern cone clear.
 */
export function drawDarkShroud(frame: Frame, bellX: number, bellY: number, darkness: number): void {
  if (darkness <= 0.02) return
  const { ctx } = frame
  const inner = Math.max(46, frame.scale * 22)
  const outer = Math.max(150, frame.scale * 62)
  const shroud = ctx.createRadialGradient(bellX, bellY, inner, bellX, bellY, outer)
  shroud.addColorStop(0, 'rgba(1, 5, 9, 0)')
  shroud.addColorStop(0.55, `rgba(1, 5, 9, ${(0.52 * darkness).toFixed(3)})`)
  shroud.addColorStop(1, `rgba(1, 5, 9, ${(0.84 * darkness).toFixed(3)})`)
  ctx.save()
  ctx.fillStyle = shroud
  ctx.fillRect(0, 0, frame.width, frame.height)
  ctx.restore()
}
