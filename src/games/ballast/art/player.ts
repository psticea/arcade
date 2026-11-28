import { clamp } from '../../../lib/math.ts'
import { PLAYER_RADIUS, effectiveMultiplier, type BallastState } from '../simulation.ts'
import { css, shade, LANTERN_COOL, LANTERN_HOT, EMBER, mixRgb, type Rgb } from './palette.ts'
import { readTrail, type TrailSample } from './view.ts'
import { sx, sy, type Frame } from './frame.ts'

/**
 * The bell.
 *
 * The player is a diving bell with a lantern inside, and every part of it is
 * doing a job: the **roll and directional chevrons** show which wall gravity is
 * pulling toward, the **lantern colour** shows whether the multiplier is
 * climbing, the **ring gauge** shows how much is riding on the current line
 * (and shrinks over 150 ms during the double-flip grace window), and the
 * **wake** shows the arc that got you here.
 *
 * The drawn body is deliberately a little larger than `PLAYER_RADIUS`: the
 * hitbox is smaller than the silhouette, so a near miss that looked survivable
 * is survivable.
 */

const BODY_SCALE = 1.5
const WARM_WHITE: Rgb = [255, 248, 228]

const trailScratch: TrailSample[] = Array.from({ length: 64 }, () => ({ x: 0, depth: 0, heat: 0 }))
const lanternColor: Rgb = [0, 0, 0]

export function drawWake(frame: Frame): void {
  const count = readTrail(frame.view, trailScratch)
  if (count < 3) return

  const glow = frame.glow
  glow.save()
  glow.globalCompositeOperation = 'lighter'
  glow.lineCap = 'round'
  glow.lineJoin = 'round'

  const radius = PLAYER_RADIUS * frame.scale
  for (let i = 1; i < count; i++) {
    const a = trailScratch[i - 1]
    const b = trailScratch[i]
    if (!a || !b) continue
    const t = i / count
    // Taper down the last two samples right behind the bell so additive wake
    // never piles up over the bell dome and washes it out.
    const headFade = i >= count - 2 ? 0.35 : 1
    const heat = (a.heat + b.heat) * 0.5
    mixRgb(LANTERN_COOL, LANTERN_HOT, clamp(heat * 0.55 + frame.view.heat * 0.55, 0, 1), lanternColor)

    glow.strokeStyle = css(lanternColor, 0.075 * t * (0.35 + heat * 0.7) * headFade)
    glow.lineWidth = radius * 1.85 * t
    glow.beginPath()
    glow.moveTo(sx(frame, a.x), sy(frame, a.depth))
    glow.lineTo(sx(frame, b.x), sy(frame, b.depth))
    glow.stroke()

    glow.strokeStyle = css(lanternColor, 0.22 * t * t * headFade)
    glow.lineWidth = Math.max(0.7, radius * 0.45 * t)
    glow.stroke()
  }
  glow.restore()
}

/**
 * Emissive layer for the bell (lantern field, gauge glow, flip pulses).
 * Drawn BEFORE `glow.composite` so bloom spills softly around the bell while
 * the opaque bronze hull drawn afterward never washes out to white.
 */
export function drawBellGlow(frame: Frame, state: BallastState): void {
  const { view } = frame
  const x = sx(frame, state.x)
  const bob = state.holding ? Math.sin(view.time * 2.6) * frame.scale * 1.1 : 0
  const y = frame.anchorY + bob
  const r = PLAYER_RADIUS * frame.scale * BODY_SCALE
  const heat = clamp(view.heat * 0.55 + view.earn * 0.4, 0, 1)
  mixRgb(LANTERN_COOL, LANTERN_HOT, heat, lanternColor)

  drawLanternField(frame, x, y, r, heat)
  drawGaugeGlow(frame, state, x, y, r)
  drawFlipPulses(frame, x, y, r)
}

export function drawPlayer(frame: Frame, state: BallastState): void {
  const { ctx, view, palette } = frame
  const x = sx(frame, state.x)
  const bob = state.holding ? Math.sin(view.time * 2.6) * frame.scale * 1.1 : 0
  const y = frame.anchorY + bob
  const r = PLAYER_RADIUS * frame.scale * BODY_SCALE
  const heat = clamp(view.heat * 0.55 + view.earn * 0.4, 0, 1)
  mixRgb(LANTERN_COOL, LANTERN_HOT, heat, lanternColor)

  drawPullCue(frame, state, x, y, r)

  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(view.bank * 0.52)

  // --- Body (opaque bronze hull drawn after bloom so it stays razor-crisp) ---
  bellPath(ctx, r)
  const body = ctx.createLinearGradient(-r, -r, r * 0.6, r)
  body.addColorStop(0, shade(palette.stoneLit, 0.12))
  body.addColorStop(0.38, shade(palette.stoneLit, -0.46))
  body.addColorStop(1, css(palette.stoneDark))
  ctx.fillStyle = body
  ctx.fill()

  ctx.save()
  ctx.clip()
  const inner = ctx.createRadialGradient(0, r * 0.25, 0, 0, r * 0.25, r * 1.45)
  inner.addColorStop(0, css(lanternColor, 0.36 * view.lanternFlicker))
  inner.addColorStop(0.55, css(lanternColor, 0.08 * view.lanternFlicker))
  inner.addColorStop(1, css(lanternColor, 0))
  ctx.fillStyle = inner
  ctx.fillRect(-r * 2, -r * 2, r * 4, r * 4)
  ctx.restore()

  bellPath(ctx, r)
  ctx.strokeStyle = css(palette.stoneDark, 0.9)
  ctx.lineWidth = Math.max(1.6, r * 0.16)
  ctx.stroke()
  ctx.strokeStyle = css(WARM_WHITE, 0.55)
  ctx.lineWidth = Math.max(1, r * 0.09)
  ctx.stroke()

  // Two hoops and the crown loop: enough hardware to read as an object.
  ctx.strokeStyle = shade(palette.stoneLit, -0.25, 0.8)
  ctx.lineWidth = Math.max(0.8, r * 0.09)
  ctx.beginPath()
  ctx.moveTo(-r * 0.92, r * 0.34)
  ctx.lineTo(r * 0.92, r * 0.34)
  ctx.moveTo(-r * 0.7, -r * 0.28)
  ctx.lineTo(r * 0.7, -r * 0.28)
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(0, -r * 1.16, r * 0.22, Math.PI * 0.15, Math.PI * 0.85, true)
  ctx.stroke()

  // --- Porthole: the lantern seen through glass -------------------------------
  const portR = r * 0.42
  ctx.beginPath()
  ctx.arc(0, r * 0.02, portR, 0, Math.PI * 2)
  ctx.fillStyle = css(lanternColor, 0.88 * view.lanternFlicker)
  ctx.fill()
  ctx.strokeStyle = css(palette.stoneDark, 0.95)
  ctx.lineWidth = Math.max(1, r * 0.11)
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(-portR, r * 0.02)
  ctx.lineTo(portR, r * 0.02)
  ctx.moveTo(0, r * 0.02 - portR)
  ctx.lineTo(0, r * 0.02 + portR)
  ctx.lineWidth = Math.max(0.7, r * 0.08)
  ctx.stroke()

  ctx.restore()

  drawGauge(frame, state, x, y, r)
}

/**
 * Unmistakable pull-direction indicator attached to the bell.
 *
 * Two luminous chevrons stream gently outward on the wall side gravity is
 * pulling toward, backed by a dark casing stroke so the cue stays readable in
 * greyscale and against sunlit surface water.
 */
function drawPullCue(
  frame: Frame,
  state: BallastState,
  x: number,
  y: number,
  r: number,
): void {
  const { ctx, glow, view } = frame
  const dir = state.pull === 'right' ? 1 : -1
  const cycle = (view.time * 2.4) % 1

  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  for (let i = 0; i < 2; i++) {
    const phase = (cycle + i * 0.5) % 1
    const dist = r * (2.35 + phase * 1.75)
    const cx = x + dir * dist
    const alpha = Math.sin(phase * Math.PI) * (state.holding ? 0.95 : 0.82)
    if (alpha <= 0.04) continue
    const size = r * (0.58 - phase * 0.12)

    const buildChevron = (target: CanvasRenderingContext2D) => {
      target.beginPath()
      target.moveTo(cx - dir * size * 0.55, y - size)
      target.lineTo(cx + dir * size * 0.5, y)
      target.lineTo(cx - dir * size * 0.55, y + size)
    }

    // Dark outline for greyscale / daylight contrast.
    buildChevron(ctx)
    ctx.strokeStyle = `rgba(3,10,14,${0.72 * alpha})`
    ctx.lineWidth = Math.max(2.6, r * 0.36)
    ctx.stroke()

    // Crisp bright core.
    ctx.strokeStyle = css(WARM_WHITE, 0.92 * alpha)
    ctx.lineWidth = Math.max(1.4, r * 0.19)
    ctx.stroke()

    // Soft emissive echo in bloom.
    glow.save()
    glow.globalCompositeOperation = 'lighter'
    glow.lineCap = 'round'
    glow.lineJoin = 'round'
    buildChevron(glow)
    glow.strokeStyle = css(lanternColor, 0.55 * alpha)
    glow.lineWidth = Math.max(1.8, r * 0.28)
    glow.stroke()
    glow.restore()
  }
  ctx.restore()
}

/** The bell silhouette in local coordinates: dome above, flared skirt below. */
function bellPath(ctx: CanvasRenderingContext2D, r: number): void {
  ctx.beginPath()
  ctx.moveTo(-r * 0.98, r * 0.86)
  ctx.bezierCurveTo(-r * 0.92, r * 0.1, -r * 0.86, -r * 0.62, 0, -r * 0.98)
  ctx.bezierCurveTo(r * 0.86, -r * 0.62, r * 0.92, r * 0.1, r * 0.98, r * 0.86)
  ctx.quadraticCurveTo(0, r * 1.18, -r * 0.98, r * 0.86)
  ctx.closePath()
}

/**
 * The light the bell throws, capped so high multipliers never blow out the bell.
 */
function drawLanternField(frame: Frame, x: number, y: number, r: number, heat: number): void {
  const glow = frame.glow
  const flicker = frame.view.lanternFlicker
  const reach = r * (4.8 + heat * 2.2) * (0.94 + flicker * 0.08)
  const lx = x + frame.view.pullDir * r * 1.1

  glow.save()
  glow.globalCompositeOperation = 'lighter'
  const field = glow.createRadialGradient(lx, y, r * 0.4, lx, y, reach)
  field.addColorStop(0, css(lanternColor, 0.07 * flicker))
  field.addColorStop(0.35, css(lanternColor, 0.1 * flicker))
  field.addColorStop(0.7, css(lanternColor, 0.035 * flicker))
  field.addColorStop(1, css(lanternColor, 0))
  glow.fillStyle = field
  glow.fillRect(lx - reach, y - reach, reach * 2, reach * 2)
  glow.restore()
}

function drawGaugeGlow(frame: Frame, state: BallastState, x: number, y: number, r: number): void {
  const { glow, view } = frame
  const value = effectiveMultiplier(state)
  const fill = clamp((value - 1) / 11, 0, 1)
  const grace = view.doubleGrace
  const hasGrace = grace > 0.02 && view.pendingEffective >= 1.15
  if (fill < 0.005 && !hasGrace) return

  const radius = r * 2.05
  const start = -Math.PI / 2
  glow.save()
  glow.globalCompositeOperation = 'lighter'
  glow.lineCap = 'round'

  if (fill >= 0.005) {
    glow.strokeStyle = css(lanternColor, 0.65)
    glow.lineWidth = Math.max(1.6, r * 0.24)
    glow.beginPath()
    glow.arc(x, y, radius, start, start + Math.PI * 2 * fill)
    glow.stroke()
  }

  if (hasGrace) {
    const endAngle = start + Math.PI * 2 * grace
    glow.strokeStyle = css(EMBER, 0.72 * grace)
    glow.lineWidth = Math.max(2.0, r * 0.3)
    glow.beginPath()
    glow.arc(x, y, radius * 1.18, start, endAngle)
    glow.stroke()
  }
  glow.restore()
}

function roundedPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  rad: number,
): void {
  const r = Math.min(rad, w * 0.5, h * 0.5)
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.lineTo(x + w - r, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + r)
  ctx.lineTo(x + w, y + h - r)
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  ctx.lineTo(x + r, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - r)
  ctx.lineTo(x, y + r)
  ctx.quadraticCurveTo(x, y, x + r, y)
  ctx.closePath()
}

/**
 * The multiplier ring on the bell, plus the 150 ms double-flip grace telegraph.
 *
 * Badge text is offset well clear of the outer ring (and capped below the HUD)
 * with a dark backing pill so it never sits on top of the bell silhouette.
 */
function drawGauge(frame: Frame, state: BallastState, x: number, y: number, r: number): void {
  const { ctx, view } = frame
  const value = effectiveMultiplier(state)
  const fill = clamp((value - 1) / 11, 0, 1)
  const grace = view.doubleGrace
  const hasGrace = grace > 0.02 && view.pendingEffective >= 1.15
  if (fill < 0.005 && view.earn < 0.02 && !hasGrace) return

  const radius = r * 2.05
  const start = -Math.PI / 2
  ctx.save()
  ctx.lineCap = 'round'
  ctx.strokeStyle = css(hasGrace ? LANTERN_HOT : lanternColor, hasGrace ? 0.3 : 0.16)
  ctx.lineWidth = Math.max(1.4, r * 0.2)
  ctx.beginPath()
  ctx.arc(x, y, radius, start, start + Math.PI * 2)
  ctx.stroke()

  if (fill >= 0.005) {
    ctx.strokeStyle = css(lanternColor, 0.88)
    ctx.lineWidth = Math.max(1.6, r * 0.22)
    ctx.beginPath()
    ctx.arc(x, y, radius, start, start + Math.PI * 2 * fill)
    ctx.stroke()
  }

  // Shrinking amber arc during the 150 ms double-flip save window.
  if (hasGrace) {
    const endAngle = start + Math.PI * 2 * grace
    ctx.strokeStyle = css(LANTERN_HOT, 0.94 * (0.45 + grace * 0.55))
    ctx.lineWidth = Math.max(2.0, r * 0.26)
    ctx.beginPath()
    ctx.arc(x, y, radius * 1.18, start, endAngle)
    ctx.stroke()

    const bx = x + Math.cos(endAngle) * radius * 1.18
    const by = y + Math.sin(endAngle) * radius * 1.18
    ctx.fillStyle = css(WARM_WHITE, 0.96)
    ctx.beginPath()
    ctx.arc(bx, by, Math.max(2, r * 0.22), 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()

  const shownValue = hasGrace ? view.pendingEffective : value
  if (shownValue >= 1.4) {
    const size = Math.max(12, Math.min(17, Math.round(r * 1.3)))
    const label = hasGrace ? `${shownValue.toFixed(1)}×?` : `${shownValue.toFixed(1)}×`
    const labelY = Math.max(78, y - radius * 1.48 - size * 0.5)
    ctx.save()
    ctx.font = `700 ${size}px Orbitron, ui-monospace, monospace`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const tw = ctx.measureText(label).width
    const padX = 8
    const padY = 4
    const pw = tw + padX * 2
    const ph = size + padY * 2
    roundedPill(ctx, x - pw / 2, labelY - ph / 2, pw, ph, 6)
    ctx.fillStyle = 'rgba(2, 9, 14, 0.88)'
    ctx.fill()
    ctx.strokeStyle = css(hasGrace ? LANTERN_HOT : lanternColor, 0.78)
    ctx.lineWidth = 1.2
    ctx.stroke()
    ctx.fillStyle = hasGrace ? '#fff7e0' : '#edfff7'
    ctx.fillText(label, x, labelY)
    ctx.restore()
  }
}

/**
 * Flip feedback.
 *
 * A flip gets a displaced-water ring; a double flip gets two distinct golden
 * rings chasing each other so the player knows they made the 150 ms window.
 */
function drawFlipPulses(frame: Frame, x: number, y: number, r: number): void {
  const glow = frame.glow
  const { view } = frame

  if (view.flipPulse > 0.001) {
    const t = 1 - view.flipPulse
    glow.save()
    glow.globalCompositeOperation = 'lighter'
    glow.strokeStyle = css(lanternColor, 0.28 * view.flipPulse * view.flipPulse)
    glow.lineWidth = Math.max(1, r * 0.45 * view.flipPulse)
    glow.beginPath()
    glow.ellipse(x, y, r * (1 + t * 5), r * (1 + t * 2.6), 0, 0, Math.PI * 2)
    glow.stroke()
    glow.restore()
  }

  if (view.doublePulse > 0.001) {
    const p = view.doublePulse
    glow.save()
    glow.globalCompositeOperation = 'lighter'
    for (let i = 0; i < 2; i++) {
      const phase = Math.max(0, Math.min(1, (1 - p) * 1.4 - i * 0.28))
      if (phase <= 0) continue
      const fade = (1 - phase) * (1 - phase)
      glow.strokeStyle = css(LANTERN_HOT, 0.65 * fade)
      glow.lineWidth = Math.max(1.4, r * 0.36 * fade)
      glow.beginPath()
      glow.ellipse(x, y, r * (1 + phase * 6.8), r * (1 + phase * 3.6), 0, 0, Math.PI * 2)
      glow.stroke()
    }
    glow.restore()
  }
}

/** High-contrast floating world-space callouts for double-flip saves and claimed censers. */
export function drawCallouts(frame: Frame): void {
  const { ctx, view } = frame
  const size = Math.max(13, Math.min(17, Math.round(frame.scale * 4.0)))
  ctx.save()
  ctx.font = `700 ${size}px Orbitron, ui-monospace, monospace`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  for (const c of view.callouts) {
    if (c.life <= 0) continue
    const t = c.life / c.maxLife
    const alpha = Math.min(1, t * 2.5)
    const x = sx(frame, c.x)
    const y = Math.max(76, sy(frame, c.depth))
    const tw = ctx.measureText(c.text).width
    const pw = tw + 16
    const ph = size + 10
    ctx.globalAlpha = alpha
    roundedPill(ctx, x - pw / 2, y - ph / 2, pw, ph, 6)
    ctx.fillStyle = 'rgba(2, 9, 14, 0.92)'
    ctx.fill()
    ctx.strokeStyle = css(c.warm ? LANTERN_HOT : LANTERN_COOL, 0.88)
    ctx.lineWidth = 1.3
    ctx.stroke()
    ctx.fillStyle = c.warm ? '#fff8e2' : '#ecfff7'
    ctx.fillText(c.text, x, y)
  }
  ctx.restore()
}

/**
 * The tension line: while the bell is inside the earning band, a taut thread
 * connects it to the stone it is riding.
 */
export function drawTension(frame: Frame, state: BallastState, distance: number): void {
  const earn = frame.view.earn
  if (earn < 0.06 || !state.alive || state.holding) return

  const glow = frame.glow
  const x = sx(frame, state.x)
  const y = frame.anchorY
  const towardLeft = state.x < 50
  const stoneX = x + (towardLeft ? -1 : 1) * distance * frame.scale

  glow.save()
  glow.globalCompositeOperation = 'lighter'
  glow.strokeStyle = css(lanternColor, 0.2 * earn)
  glow.lineWidth = Math.max(1, frame.scale * 0.3)
  glow.setLineDash([frame.scale * 1.2, frame.scale * 1.6])
  glow.lineDashOffset = -frame.view.time * frame.scale * 8
  glow.beginPath()
  glow.moveTo(x, y)
  glow.lineTo(stoneX, y)
  glow.stroke()
  glow.setLineDash([])
  glow.restore()
}

/**
 * Stopping-path diagram shown during the quiet 1.15 s death beat.
 *
 * Shows the bell at impact, the stone edge it struck, and the dashed braking
 * arc of its lateral momentum so the player sees *why* they hit and what to
 * adjust on the next run.
 */
export function drawDeathDiagnostic(frame: Frame, state: BallastState): void {
  const death = state.death
  if (state.alive || !death) return

  const { ctx, view } = frame
  const since = Math.max(0, view.time - view.deathTime)
  const reveal = clamp(since / 0.22, 0, 1)
  const x = sx(frame, death.x)
  const y = frame.anchorY
  const r = PLAYER_RADIUS * frame.scale * BODY_SCALE

  // Impact marker on the stone contact edge.
  const hitDir = death.hitSide === 'left' ? -1 : 1
  const impactX = x + hitDir * PLAYER_RADIUS * frame.scale

  ctx.save()
  // Ghosted bell silhouette where it struck.
  ctx.translate(x, y)
  ctx.rotate(view.bank * 0.52)
  bellPath(ctx, r)
  ctx.fillStyle = 'rgba(20, 32, 38, 0.55)'
  ctx.fill()
  ctx.strokeStyle = css(LANTERN_HOT, 0.72)
  ctx.lineWidth = Math.max(1.4, r * 0.14)
  ctx.stroke()
  ctx.restore()

  // Dashed braking arc showing lateral drift momentum from impact toward stoppingX.
  const stopX = sx(frame, death.stoppingX)
  const driftPx = stopX - x
  if (Math.abs(driftPx) > r * 0.6) {
    const endX = x + driftPx * reveal
    const brakingTime = Math.abs(death.vx) / Math.max(1, death.gravity)
    const dropPx = Math.min(frame.height * 0.24, state.sinkSpeed * brakingTime * frame.scale * reveal)

    ctx.save()
    ctx.strokeStyle = css(LANTERN_HOT, 0.85)
    ctx.lineWidth = Math.max(1.8, frame.scale * 0.48)
    ctx.setLineDash([frame.scale * 1.6, frame.scale * 1.4])
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.quadraticCurveTo(x + (endX - x) * 0.68, y + dropPx * 0.35, endX, y + dropPx)
    ctx.stroke()
    ctx.setLineDash([])

    // Stopping point bead at the end of the projected drift.
    ctx.fillStyle = css(WARM_WHITE, 0.9)
    ctx.beginPath()
    ctx.arc(endX, y + dropPx, Math.max(3, frame.scale * 0.95), 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }

  // Impact ring flare right where bell met masonry.
  ctx.save()
  const ringR = r * (0.9 + reveal * 1.15)
  ctx.strokeStyle = css(EMBER, (1 - reveal * 0.35) * 0.9)
  ctx.lineWidth = Math.max(1.6, frame.scale * 0.45)
  ctx.beginPath()
  ctx.arc(impactX, y, ringR, 0, Math.PI * 2)
  ctx.stroke()
  ctx.restore()

  // Counterfactual clearing arc: shows the exact earlier flip point and the
  // safe trajectory that would have threaded past the fatal stone.
  if (death.counterfactualFound && death.safeArc.length >= 2) {
    const pts = death.safeArc
    const count = Math.max(2, Math.round(pts.length * reveal))
    ctx.save()
    ctx.strokeStyle = css(LANTERN_COOL, 0.92)
    ctx.lineWidth = Math.max(2, frame.scale * 0.55)
    ctx.setLineDash([frame.scale * 1.8, frame.scale * 1.2])
    ctx.beginPath()
    for (let i = 0; i < count; i++) {
      const p = pts[i]!
      const px = sx(frame, p.x)
      const py = sy(frame, p.depth)
      if (i === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    }
    ctx.stroke()
    ctx.setLineDash([])

    // Earlier-flip marker bead + timing badge.
    const first = pts[0]!
    const fx = sx(frame, first.x)
    const fy = Math.max(76, sy(frame, first.depth))
    ctx.fillStyle = '#edfff7'
    ctx.beginPath()
    ctx.arc(fx, fy, Math.max(3.5, frame.scale * 1.15), 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = css(LANTERN_COOL, 0.95)
    ctx.lineWidth = 1.6
    ctx.stroke()

    const tag = death.brakeTime < 0.08
      ? 'FLIP ~0.1s EARLIER'
      : `FLIP −${death.brakeTime < 0.5 ? death.brakeTime.toFixed(2) : death.brakeTime.toFixed(1)}s`
    const tagSize = Math.max(11, Math.min(14, Math.round(frame.scale * 3.4)))
    ctx.font = `700 ${tagSize}px Orbitron, ui-monospace, monospace`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const tw = ctx.measureText(tag).width
    const pw = tw + 14
    const ph = tagSize + 8
    const tagX = clamp(fx, sx(frame, 18), sx(frame, 82))
    const tagY = Math.max(76, fy - ph * 0.9)
    roundedPill(ctx, tagX - pw / 2, tagY - ph / 2, pw, ph, 5)
    ctx.fillStyle = 'rgba(2, 9, 14, 0.9)'
    ctx.fill()
    ctx.strokeStyle = css(LANTERN_COOL, 0.85)
    ctx.lineWidth = 1.2
    ctx.stroke()
    ctx.fillStyle = '#edfff7'
    ctx.fillText(tag, tagX, tagY)
    ctx.restore()
  }
}
