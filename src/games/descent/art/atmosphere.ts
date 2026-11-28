import { clamp, formatScore } from '../../../lib/math.ts'
import { FUEL_CAPACITY, WORLD_HEIGHT, WORLD_WIDTH, padRefuel, type DescentState } from '../simulation.ts'
import {
  APPROACH_FAIR,
  APPROACH_GOOD,
  APPROACH_BAD,
  EXHAUST,
  EXHAUST_HARD,
  LAMP,
  css,
  shade,
  tierColour,
} from './palette.ts'
import { toScreen, type DescentFrame, type WorldCamera } from './frame.ts'
import { stampGlow } from './sprites.ts'

/**
 * Everything between the camera and the rock: dust, haze, and the screen-space
 * furniture that has to stay upright and readable while the world banks.
 */

const DISPLAY_FONT = 'Orbitron, "Segoe UI", system-ui, sans-serif'

/** Ground-effect dust, in world space so it stays stuck to the rock. */
export function drawDust(frame: DescentFrame): void {
  const { ctx, view } = frame
  ctx.save()
  for (const mote of view.dust) {
    if (mote.life <= 0) continue
    const t = mote.life / mote.maxLife
    const colour = mote.heat > 0.5 ? EXHAUST_HARD : EXHAUST
    ctx.globalAlpha = t * 0.55
    ctx.fillStyle = shade(colour, -0.25 - (1 - t) * 0.35)
    const size = mote.size * (1 + (1 - t) * 1.6)
    ctx.fillRect(mote.x - size / 2, mote.y - size / 2, size, size)
  }
  ctx.restore()

  // The brightest motes light the rock a little, which is what sells the blast
  // as heat rather than as grey confetti. Every other one is plenty.
  const light = frame.light
  for (let i = 0; i < view.dust.length; i += 2) {
    const mote = view.dust[i]
    if (!mote || mote.life <= 0) continue
    const t = mote.life / mote.maxLife
    if (t < 0.5) continue
    stampGlow(light, mote.heat > 0.5 ? EXHAUST_HARD : EXHAUST, mote.x, mote.y, mote.size * 10, 0.4 * t)
  }
}

/**
 * Distance haze, in screen space after the light pass: it is scattering
 * between the camera and the rock, so it lifts the far cave out of black
 * wherever the lamp is not pointing.
 */
export function drawHaze(frame: DescentFrame): void {
  const { ctx, palette } = frame
  const gradient = ctx.createRadialGradient(
    frame.width / 2, frame.height * 0.42, frame.height * 0.12,
    frame.width / 2, frame.height * 0.5, frame.height * 0.95,
  )
  gradient.addColorStop(0, css(palette.haze, 0.04))
  gradient.addColorStop(0.55, css(palette.haze, 0.18))
  gradient.addColorStop(1, css(palette.haze, 0.36))
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, frame.width, frame.height)
}

export function drawVignette(frame: DescentFrame, fuel: number): void {
  const { ctx, palette } = frame
  const gradient = ctx.createRadialGradient(
    frame.width / 2, frame.height * 0.45, Math.min(frame.width, frame.height) * 0.35,
    frame.width / 2, frame.height * 0.5, Math.max(frame.width, frame.height) * 0.72,
  )
  // Low fuel bleeds red into the edges, pulsing faster as it runs out.
  const low = clamp(1 - fuel / (FUEL_CAPACITY * 0.2), 0, 1)
  const pulse = low > 0 ? low * (0.5 + 0.5 * Math.sin(frame.view.time * (4 + low * 6))) : 0
  const edge = pulse > 0
    ? `rgba(${Math.round(90 * pulse)},6,12,${0.5 + palette.depth * 0.12})`
    : `rgba(0,0,0,${0.5 + palette.depth * 0.12})`
  gradient.addColorStop(0, 'rgba(0,0,0,0)')
  gradient.addColorStop(1, edge)
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, frame.width, frame.height)
}

const point = { x: 0, y: 0 }

/** The usable screen rectangle, inside the HUD and clear of the thumbs. */
function usable(frame: DescentFrame, margin: number) {
  return {
    left: margin,
    right: frame.width - margin,
    top: frame.insetTop + margin,
    bottom: frame.height - frame.insetBottom - margin,
  }
}

/** Where a ray from (cx, cy) leaves a rectangle. */
function edgePoint(
  rect: { left: number; right: number; top: number; bottom: number },
  cx: number, cy: number, angle: number,
): { x: number; y: number } {
  const dx = Math.cos(angle)
  const dy = Math.sin(angle)
  let t = Infinity
  if (dx > 1e-6) t = Math.min(t, (rect.right - cx) / dx)
  if (dx < -1e-6) t = Math.min(t, (rect.left - cx) / dx)
  if (dy > 1e-6) t = Math.min(t, (rect.bottom - cy) / dy)
  if (dy < -1e-6) t = Math.min(t, (rect.top - cy) / dy)
  if (!Number.isFinite(t) || t < 0) t = 0
  return { x: cx + dx * t, y: cy + dy * t }
}

function pill(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  const r = h / 2
  ctx.beginPath()
  ctx.moveTo(x - w / 2 + r, y - r)
  ctx.lineTo(x + w / 2 - r, y - r)
  ctx.arc(x + w / 2 - r, y, r, -Math.PI / 2, Math.PI / 2)
  ctx.lineTo(x - w / 2 + r, y + r)
  ctx.arc(x - w / 2 + r, y, r, Math.PI / 2, Math.PI * 1.5)
  ctx.closePath()
}

/**
 * Pad worth, as a label under each deck, and a chevron on the screen edge for
 * every pad out of frame.
 *
 * Choosing a pad is the decision the game turns on, so its worth is the one
 * thing allowed to be written down: "×8" in the pad's colour, upright whatever
 * the camera is doing, and big enough to read on a phone at arm's length.
 */
export function drawPadLabels(frame: DescentFrame, state: DescentState, camera: WorldCamera): void {
  const { ctx } = frame
  const rect = usable(frame, 22)
  // Landscape thumbs sit at the sides, so keep edge markers inboard of them.
  if (frame.sideControls) {
    rect.left += 110
    rect.right -= 110
  }
  const cx = frame.width / 2
  const cy = (rect.top + rect.bottom) / 2
  ctx.save()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = `700 16px ${DISPLAY_FONT}`
  const placed: { x: number; y: number }[] = []

  for (const pad of state.terrain.pads) {
    const centre = (pad.left + pad.right) / 2
    const colour = tierColour(pad.multiplier)
    const label = `×${pad.multiplier}`
    toScreen(camera, centre, pad.y, point)
    // A deck whose label would land behind the thumb controls counts as off
    // screen, so it gets an edge marker instead of hiding under a button.
    const onScreen = point.x > 24 && point.x < frame.width - 24
      && point.y > frame.insetTop && point.y + 32 < frame.height - frame.insetBottom + 10

    if (onScreen) {
      const y = point.y + 20
      ctx.fillStyle = 'rgba(6,7,14,0.72)'
      pill(ctx, point.x, y, 46, 24)
      ctx.fill()
      ctx.strokeStyle = css(colour, 0.7)
      ctx.lineWidth = 1
      ctx.stroke()
      ctx.fillStyle = css(colour)
      ctx.fillText(label, point.x, y + 0.5)
      continue
    }

    const angle = Math.atan2(point.y - cy, point.x - cx)
    const edge = edgePoint(rect, cx, cy, angle)
    // Two pads in the same direction would stack their markers into one smudge.
    for (const other of placed) {
      if (Math.abs(other.x - edge.x) < 70 && Math.abs(other.y - edge.y) < 38) {
        const onSide = edge.x <= rect.left + 1 || edge.x >= rect.right - 1
        if (onSide) edge.y = other.y + (edge.y >= other.y ? 40 : -40)
        else edge.x = other.x + (edge.x >= other.x ? 76 : -76)
      }
    }
    placed.push({ x: edge.x, y: edge.y })
    ctx.save()
    ctx.translate(edge.x, edge.y)
    ctx.rotate(angle)
    ctx.fillStyle = css(colour, 0.9)
    ctx.beginPath()
    ctx.moveTo(12, 0)
    ctx.lineTo(-5, -10)
    ctx.lineTo(-1, 0)
    ctx.lineTo(-5, 10)
    ctx.closePath()
    ctx.fill()
    ctx.restore()

    const lx = edge.x - Math.cos(angle) * 32
    const ly = edge.y - Math.sin(angle) * 32
    ctx.fillStyle = 'rgba(6,7,14,0.66)'
    pill(ctx, lx, ly, 44, 22)
    ctx.fill()
    ctx.fillStyle = css(colour)
    ctx.fillText(label, lx, ly + 0.5)
  }
  ctx.restore()
}

/**
 * The pad legend, shown under the cave while the drone holds at the top.
 *
 * Points are written on the pads; what they cost is not. The x1 refuels best
 * and the x8 worst, which is the half of the choice a player cannot see — so
 * on a portrait phone, where the whole cave fits in a strip with half the
 * screen spare below it, that space spells the trade out once per cavern.
 */
function drawPadLegend(
  frame: DescentFrame,
  state: DescentState,
  camera: WorldCamera,
  rect: { left: number; right: number; top: number; bottom: number },
): void {
  const { ctx } = frame
  toScreen(camera, WORLD_WIDTH / 2, WORLD_HEIGHT, point)
  const top = point.y + 18
  const cardH = 78
  if (top + cardH > rect.bottom - 6) return

  const gap = 10
  const cardW = Math.min(120, (frame.width - 32 - gap * 2) / 3)
  const startX = frame.width / 2 - (cardW * 3 + gap * 2) / 2
  const tiers = [...state.terrain.pads].sort((a, b) => a.multiplier - b.multiplier)
  const fade = clamp(frame.view.time * 2, 0, 1)

  ctx.save()
  ctx.globalAlpha = fade
  tiers.forEach((pad, i) => {
    const colour = tierColour(pad.multiplier)
    const x = startX + i * (cardW + gap)
    const mid = x + cardW / 2

    ctx.beginPath()
    const r = 10
    ctx.moveTo(x + r, top)
    ctx.arcTo(x + cardW, top, x + cardW, top + cardH, r)
    ctx.arcTo(x + cardW, top + cardH, x, top + cardH, r)
    ctx.arcTo(x, top + cardH, x, top, r)
    ctx.arcTo(x, top, x + cardW, top, r)
    ctx.closePath()
    ctx.fillStyle = 'rgba(6,7,14,0.72)'
    ctx.fill()
    ctx.strokeStyle = css(colour, 0.55)
    ctx.lineWidth = 1
    ctx.stroke()

    ctx.fillStyle = css(colour)
    ctx.font = `900 22px ${DISPLAY_FONT}`
    ctx.fillText(`×${pad.multiplier}`, mid, top + 22)

    ctx.font = `700 10px ${DISPLAY_FONT}`
    ctx.fillStyle = css(LAMP, 0.55)
    ctx.fillText(pad.multiplier >= 8 ? 'NARROW' : pad.multiplier >= 3 ? 'MEDIUM' : 'WIDE', mid, top + 44)

    // Fuel returned, as pips: three for the depot, one for the chasm.
    const refuel = padRefuel(pad.multiplier)
    const pips = refuel >= 1.1 ? 3 : refuel >= 0.8 ? 2 : 1
    ctx.fillStyle = css(LAMP, 0.55)
    ctx.textAlign = 'right'
    ctx.fillText('FUEL', mid - 4, top + 63)
    ctx.textAlign = 'center'
    for (let p = 0; p < 3; p++) {
      ctx.beginPath()
      ctx.arc(mid + 9 + p * 10, top + 62.5, 3.2, 0, Math.PI * 2)
      ctx.fillStyle = p < pips ? css(EXHAUST) : 'rgba(255,255,255,0.14)'
      ctx.fill()
    }
  })
  ctx.restore()
}

/**
 * Text over the frame: the cavern title and prompt while holding, the landing
 * result, and the dry-tank warning. Everything else stays wordless.
 */
export function drawCallouts(
  frame: DescentFrame,
  state: DescentState,
  camera: WorldCamera,
  touch: boolean,
): void {
  const { ctx, view } = frame
  const rect = usable(frame, 0)
  const cx = frame.width / 2
  const small = frame.width < 520
  // On a short landscape screen the cave fills the height: the title moves into
  // the free strip between the HUD blocks, the prompt between the thumb pads.
  const short = frame.sideControls || frame.height < 460

  ctx.save()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'

  if (state.holding && state.phase === 'flying') {
    // In the open air of the cave, between the drone at the roof and the pads
    // on the floor: the one part of the overview that is always empty.
    const highestPad = Math.min(...state.terrain.pads.map((pad) => pad.y))
    toScreen(camera, state.ship.x, (state.ship.y + highestPad) / 2, point)
    const airY = clamp(point.y, rect.top + 40, rect.bottom - 30)
    ctx.font = `700 ${small ? 12 : 14}px ${DISPLAY_FONT}`
    ctx.fillStyle = css(LAMP, 0.6)
    ctx.fillText(state.cavern === 0 ? 'CHOOSE A PAD' : `CAVERN ${state.cavern + 1}`, cx, airY - (small ? 14 : 18))

    const pulse = 0.6 + Math.sin(view.time * 3.4) * 0.3
    ctx.font = `700 ${small ? 14 : 16}px ${DISPLAY_FONT}`
    ctx.fillStyle = css(LAMP, pulse)
    ctx.fillText(touch ? 'PRESS THRUST TO DROP' : 'PRESS ↑ TO DROP', cx, airY + (small ? 12 : 16))

    drawPadLegend(frame, state, camera, rect)
  }

  if (state.surveying && !state.holding && state.phase === 'flying') {
    ctx.font = `700 ${small ? 12 : 14}px ${DISPLAY_FONT}`
    ctx.fillStyle = css(LAMP, 0.7)
    ctx.fillText('SURVEY · TIME STOPPED', cx, rect.top + 24)
  }

  if (state.phase === 'flying' && !state.holding && state.fuel <= 0) {
    const pulse = 0.55 + Math.sin(view.time * 7) * 0.35
    ctx.font = `700 ${small ? 13 : 15}px ${DISPLAY_FONT}`
    ctx.fillStyle = css(APPROACH_BAD, pulse)
    ctx.fillText('TANKS DRY — GLIDE TO A PAD', cx, rect.top + 30)
  }

  const landing = state.lastLanding
  if (state.phase === 'landed' && landing) {
    const t = view.landedFor
    const pop = 1 + Math.max(0, 0.3 - t) * 1.4
    const fadeOut = clamp((1.5 - t) / 0.3, 0, 1)
    const y = (short ? 40 : rect.top + (rect.bottom - rect.top) * 0.2) - Math.min(t, 1) * 10
    const colour = tierColour(landing.padMultiplier)

    ctx.globalAlpha = fadeOut
    ctx.save()
    ctx.translate(cx, y)
    ctx.scale(pop, pop)
    ctx.font = `900 ${small ? 34 : 44}px ${DISPLAY_FONT}`
    ctx.fillStyle = 'rgba(0,0,0,0.5)'
    ctx.fillText(`+${formatScore(landing.points)}`, 2, 3)
    ctx.fillStyle = css(colour)
    ctx.fillText(`+${formatScore(landing.points)}`, 0, 0)
    ctx.restore()

    const quality = landing.perfect
      ? `PERFECT · RUN ×${state.runMultiplier}`
      : landing.softness > 0.6 ? 'SMOOTH' : landing.softness > 0.3 ? 'FIRM' : 'HEAVY'
    const qualityColour = landing.perfect ? APPROACH_GOOD : landing.softness > 0.3 ? LAMP : APPROACH_FAIR
    ctx.font = `700 ${small ? 14 : 16}px ${DISPLAY_FONT}`
    ctx.fillStyle = css(qualityColour, 0.95)
    ctx.fillText(quality, cx, y + (small ? 34 : 42))

    ctx.font = `700 ${small ? 12 : 14}px ${DISPLAY_FONT}`
    ctx.fillStyle = css(LAMP, 0.7)
    const fuelLine = `FUEL +${Math.round(landing.refuel)}`
    ctx.fillText(landing.onFumes ? `ON FUMES · ${fuelLine}` : fuelLine, cx, y + (small ? 58 : 70))
  }

  ctx.restore()
}

/**
 * A flash of heat when the run ends, and a slow drain of light after it. The
 * impact should be *seen* before the score screen arrives.
 */
export function drawImpact(frame: DescentFrame, state: DescentState): void {
  const { ctx, view } = frame
  if (state.phase === 'wrecked' || state.phase === 'stranded') {
    const t = clamp(view.wreckedFor / 1.3, 0, 1)
    if (state.phase === 'wrecked') {
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      ctx.fillStyle = css(EXHAUST_HARD, Math.max(0, 1 - t * 2.2) * 0.4)
      ctx.fillRect(0, 0, frame.width, frame.height)
      ctx.restore()
    }
    ctx.fillStyle = `rgba(4,3,6,${t * 0.45})`
    ctx.fillRect(0, 0, frame.width, frame.height)
  } else {
    if (view.landFlash > 0.001) {
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      ctx.fillStyle = css(LAMP, view.landFlash * view.landFlash * 0.18)
      ctx.fillRect(0, 0, frame.width, frame.height)
      ctx.restore()
    }
    if (view.scrapeFlash > 0.001) {
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      ctx.fillStyle = css(EXHAUST, view.scrapeFlash * 0.1)
      ctx.fillRect(0, 0, frame.width, frame.height)
      ctx.restore()
    }
  }

  if (view.fade > 0.001) {
    ctx.fillStyle = `rgba(3,3,6,${view.fade})`
    ctx.fillRect(0, 0, frame.width, frame.height)
  }
}
