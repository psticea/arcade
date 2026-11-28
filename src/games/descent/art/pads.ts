import { approachQuality, padAt, padFuelPips, type DescentState, type Pad } from '../simulation.ts'
import {
  APPROACH_GOOD,
  EXHAUST,
  HULL_BRASS,
  HULL_DARK,
  HULL_INK,
  LAMP,
  approachColour,
  css,
  shade,
  tierColour,
  type Rgb,
} from './palette.ts'
import type { DescentFrame } from './frame.ts'
import { beamSprite, stampGlow } from './sprites.ts'

/**
 * Landing pads.
 *
 * Each pad has both a distinct silhouette (fuel canisters flanking the x1
 * depot, a survey dish on x3, twin golden pylons on x8) and greyscale-safe
 * approach cues (solid deck + inward chevrons + brackets when good, dashed
 * deck when fair, diagonal hazard stripes + flashing double-ring strobes +
 * warning chevrons when too fast or too tilted).
 */

const DECK = 0.48
const BEAM = 16

export function drawPads(frame: DescentFrame, state: DescentState): void {
  const quality = state.holding ? 1 : approachQuality(state)
  const target = state.holding ? undefined : padAt(state.terrain, state.ship.x)
  const landedPad = state.phase === 'landed' ? padAt(state.terrain, state.ship.x) : undefined

  for (const pad of state.terrain.pads) {
    if (pad.right < frame.viewLeft - 6 || pad.left > frame.viewRight + 6) continue
    drawPad(frame, state, pad, pad === target, pad === landedPad, quality)
  }

  // Celebratory touchdown sparks & fuel transfer beads streaming into the drone.
  drawCelebration(frame, state)
}

function drawPad(
  frame: DescentFrame,
  state: DescentState,
  pad: Pad,
  isTarget: boolean,
  isLanded: boolean,
  quality: number,
): void {
  const { ctx, palette, view } = frame
  const width = pad.right - pad.left
  const cx = (pad.left + pad.right) / 2
  const tier = tierColour(pad.multiplier)
  const colour: Rgb = isLanded
    ? (state.lastLanding?.perfect ? APPROACH_GOOD : tier)
    : isTarget ? approachColour(quality) : tier
  const strength = isTarget || isLanded ? 1 : 0.78
  const glow = frame.glow
  const light = frame.light
  const band: 'good' | 'fair' | 'bad' = !isTarget || isLanded
    ? 'good'
    : quality > 0.66 ? 'good' : quality > 0.33 ? 'fair' : 'bad'

  // --- Light column (cached sprite: zero per-frame gradient allocations) ------
  const shimmer = frame.reducedMotion ? 0.92 : 0.85 + Math.sin(view.time * 1.7 + pad.multiplier) * 0.15
  const beam = beamSprite(tier)
  if (frame.drawLight) {
    light.globalAlpha = 0.44 * shimmer
    light.drawImage(beam, pad.left - 0.6, pad.y - BEAM, width + 1.2, BEAM)
    light.globalAlpha = 1
  }

  glow.globalAlpha = (isLanded ? 0.28 : 0.2) * shimmer
  glow.drawImage(beam, pad.left + width * 0.08, pad.y - BEAM * 0.78, width * 0.84, BEAM * 0.78)
  glow.globalAlpha = 1

  // --- Support struts & tier/supply-specific world props ----------------------
  ctx.strokeStyle = css(HULL_INK, 0.92)
  ctx.lineWidth = 0.22
  ctx.beginPath()
  for (const side of [-1, 1]) {
    const x = pad.left + width * (0.5 + side * 0.38)
    ctx.moveTo(x, pad.y)
    ctx.lineTo(x + side * 0.5, pad.y + 1.7)
  }
  ctx.stroke()

  const pips = padFuelPips(pad)
  if (pad.multiplier === 1 || (pad.multiplier === 3 && pips >= 2)) {
    // Fuel canisters directly show THIS cavern's supply: 2 glowing amber tanks
    // for 3 pips, 1 glowing + 1 empty for 2 pips, dim dark tanks when dry (1 pip).
    const fullCount = pips === 3 ? 2 : pips === 2 ? 1 : 0
    const sides = pad.multiplier === 1 ? [-1, 1] : [1]
    sides.forEach((side, idx) => {
      const tx = cx + side * (width * 0.34)
      const lit = idx < fullCount
      ctx.fillStyle = lit ? css(EXHAUST, 0.92) : css(HULL_DARK, 0.85)
      ctx.strokeStyle = css(HULL_INK, 0.9)
      ctx.lineWidth = 0.08
      ctx.beginPath()
      ctx.roundRect(tx - 0.55, pad.y + 0.12, 1.1, 0.72, 0.22)
      ctx.fill()
      ctx.stroke()
      if (lit) {
        ctx.fillStyle = css(LAMP, 0.75)
        ctx.fillRect(tx - 0.32, pad.y + 0.25, 0.64, 0.16)
      }
    })
  }
  if (pad.multiplier === 3) {
    // Compact survey dish mounted off the left strut.
    const dx = pad.left + 0.55
    const dy = pad.y - 1.1
    ctx.strokeStyle = css(HULL_INK, 0.85)
    ctx.lineWidth = 0.1
    ctx.beginPath()
    ctx.moveTo(dx, pad.y - DECK * 0.5)
    ctx.lineTo(dx, dy)
    ctx.stroke()
    ctx.strokeStyle = css(tier, 0.9)
    ctx.lineWidth = 0.12
    ctx.beginPath()
    ctx.arc(dx, dy - 0.1, 0.35, Math.PI * 0.8, Math.PI * 1.8)
    ctx.stroke()
  } else if (pad.multiplier >= 8) {
    // Twin brass-gold vault trims framing the narrow chasm deck.
    ctx.fillStyle = css(HULL_BRASS, 0.92)
    ctx.strokeStyle = css(HULL_INK, 0.9)
    ctx.lineWidth = 0.08
    for (const side of [-1, 1]) {
      const px = side < 0 ? pad.left - 0.22 : pad.right - 0.18
      ctx.fillRect(px, pad.y - 1.25, 0.4, 1.35)
      ctx.strokeRect(px, pad.y - 1.25, 0.4, 1.35)
    }
  }

  // --- Steel deck with crisp ink outline (flat two-band fill, no gradient alloc)
  ctx.fillStyle = shade(palette.rockDark, 0.26)
  ctx.fillRect(pad.left, pad.y - DECK * 0.5, width, DECK)
  ctx.fillStyle = shade(palette.rim, -0.18, 0.45)
  ctx.fillRect(pad.left, pad.y - DECK * 0.5, width, DECK * 0.38)
  ctx.strokeStyle = css(HULL_INK, 0.9)
  ctx.lineWidth = 0.09
  ctx.strokeRect(pad.left, pad.y - DECK * 0.5, width, DECK)

  // --- Greyscale-safe approach patterns on the deck ---------------------------
  const topY = pad.y - DECK * 0.5
  if (band === 'bad') {
    // High-contrast diagonal hazard bars: gentle ~0.7 Hz breath, static under reduced motion.
    ctx.save()
    ctx.beginPath()
    ctx.rect(pad.left, topY, width, DECK)
    ctx.clip()
    const pulse = frame.reducedMotion ? 1 : 0.76 + 0.24 * Math.sin(view.time * 4.5)
    ctx.strokeStyle = css(LAMP, 0.9 * pulse)
    ctx.lineWidth = 0.26
    for (let sx = pad.left - DECK; sx < pad.right + DECK; sx += 0.72) {
      ctx.beginPath()
      ctx.moveTo(sx, topY + DECK)
      ctx.lineTo(sx + DECK, topY)
      ctx.stroke()
    }
    ctx.restore()

    // Downward warning chevrons hovering above the pad ("TOO FAST / LEVEL OUT").
    const bounce = frame.reducedMotion ? 0 : Math.sin(view.time * 4.5) * 0.14
    ctx.strokeStyle = css(colour, 0.95)
    ctx.lineWidth = 0.16
    ctx.lineCap = 'round'
    for (const ox of [-width * 0.24, width * 0.24]) {
      const wx = cx + ox
      const wy = pad.y - 1.9 + bounce
      ctx.beginPath()
      ctx.moveTo(wx - 0.36, wy - 0.34)
      ctx.lineTo(wx, wy)
      ctx.lineTo(wx + 0.36, wy - 0.34)
      ctx.stroke()
    }
  } else if (band === 'fair') {
    // Dashed caution deck line.
    ctx.save()
    ctx.strokeStyle = css(colour, 0.92)
    ctx.lineWidth = 0.18
    ctx.setLineDash([0.55, 0.42])
    ctx.beginPath()
    ctx.moveTo(pad.left, topY)
    ctx.lineTo(pad.right, topY)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.restore()
  } else {
    // GOOD / idle: solid bright deck line + inward landing chevrons.
    ctx.strokeStyle = css(colour, 0.55 * strength)
    ctx.lineWidth = 0.11
    const chevrons = pad.multiplier === 8 ? 2 : pad.multiplier === 3 ? 3 : 4
    ctx.beginPath()
    for (let i = 1; i <= chevrons; i++) {
      const t = i / (chevrons + 1)
      for (const side of [-1, 1]) {
        const x = pad.left + width * (0.5 + side * t * 0.5)
        ctx.moveTo(x, topY)
        ctx.lineTo(x - side * width * 0.06, topY - 0.34)
      }
    }
    ctx.stroke()

    ctx.strokeStyle = css(colour, 0.98 * strength)
    ctx.lineWidth = isTarget || isLanded ? 0.22 : 0.16
    ctx.beginPath()
    ctx.moveTo(pad.left, topY)
    ctx.lineTo(pad.right, topY)
    ctx.stroke()

    // Crisp bright core highlight for luminance pop in greyscale.
    if (isTarget || isLanded) {
      ctx.strokeStyle = css(LAMP, 0.75)
      ctx.lineWidth = 0.08
      ctx.beginPath()
      ctx.moveTo(pad.left + 0.2, topY)
      ctx.lineTo(pad.right - 0.2, topY)
      ctx.stroke()
    }
  }

  glow.strokeStyle = css(colour, 0.55 * strength)
  glow.lineWidth = 0.32
  glow.beginPath()
  glow.moveTo(pad.left, topY)
  glow.lineTo(pad.right, topY)
  glow.stroke()

  // --- Side alignment brackets when approaching smoothly ----------------------
  if (isTarget && band === 'good') {
    const bH = 1.5
    ctx.strokeStyle = css(LAMP, 0.65)
    ctx.lineWidth = 0.11
    for (const side of [-1, 1]) {
      const bx = side < 0 ? pad.left + 0.15 : pad.right - 0.15
      ctx.beginPath()
      ctx.moveTo(bx - side * 0.35, topY - bH)
      ctx.lineTo(bx, topY - bH)
      ctx.lineTo(bx, topY - 0.2)
      ctx.stroke()
    }
  }

  // --- Beacons ----------------------------------------------------------------
  const urgency = isLanded ? 1.6 : isTarget ? 1 + (1 - quality) * 1.1 : 0.85
  for (const side of [-1, 1]) {
    const x = side < 0 ? pad.left : pad.right
    const phase = (view.time * (0.9 * urgency) + (side < 0 ? 0 : 0.5)) % 1
    const flash = frame.reducedMotion ? 0.55 : Math.max(0, 1 - phase * 3)
    const mast = 0.95 + (isTarget || isLanded ? 0.28 : 0)

    ctx.strokeStyle = css(HULL_INK, 0.9)
    ctx.lineWidth = 0.14
    ctx.beginPath()
    ctx.moveTo(x, topY)
    ctx.lineTo(x, pad.y - mast)
    ctx.stroke()

    const bulb = 0.18 + flash * 0.11
    ctx.fillStyle = css(colour, (0.62 + flash * 0.38) * strength)
    ctx.beginPath()
    ctx.arc(x, pad.y - mast, bulb, 0, Math.PI * 2)
    ctx.fill()

    // In BAD approach, draw a high-contrast pulsing warning halo ring around each beacon.
    if (band === 'bad') {
      ctx.strokeStyle = css(LAMP, 0.85 * flash)
      ctx.lineWidth = 0.1
      ctx.beginPath()
      ctx.arc(x, pad.y - mast, bulb * (1.9 + (1 - flash) * 1.2), 0, Math.PI * 2)
      ctx.stroke()
    }

    stampGlow(glow, colour, x, pad.y - mast, bulb * 2.4, (0.4 + flash * 0.6) * strength)
    if (frame.drawLight) {
      stampGlow(light, colour, x, pad.y - mast, 3.8 + flash * 2.4, (0.4 + flash * 0.4) * strength)
    }
  }

  // --- Touchdown celebration shockwave ring on the landed pad -----------------
  if (isLanded && view.landedFor < 1.1) {
    const t = view.landedFor / 1.1
    const ringW = width * (0.15 + t * 0.65)
    const alpha = Math.max(0, 1 - t)
    ctx.strokeStyle = css(LAMP, alpha * 0.85)
    ctx.lineWidth = 0.18 * alpha
    ctx.beginPath()
    ctx.ellipse(state.ship.x, topY - 0.05, ringW, 0.32 + t * 0.5, 0, 0, Math.PI * 2)
    ctx.stroke()

    glow.strokeStyle = css(colour, alpha * 0.36)
    glow.lineWidth = 0.28 * alpha
    glow.beginPath()
    glow.ellipse(state.ship.x, topY - 0.05, ringW, 0.35 + t * 0.55, 0, 0, Math.PI * 2)
    glow.stroke()
  }

  if (isTarget && frame.drawLight) {
    light.globalAlpha = 0.32
    light.drawImage(beamSprite(colour), pad.left - 1, pad.y - 7, width + 2, 7)
    light.globalAlpha = 1
  }
}

/** Celebratory touchdown spark fountains and glowing fuel transfer beads. */
function drawCelebration(frame: DescentFrame, state: DescentState): void {
  const { ctx, glow, light, view } = frame
  const paletteForKind = (k: number): Rgb =>
    k === 1 ? APPROACH_GOOD : k === 2 ? LAMP : EXHAUST

  for (const s of view.sparks) {
    if (s.life <= 0) continue
    const t = s.life / s.maxLife
    const col = paletteForKind(s.kind)
    ctx.fillStyle = css(col, t * 0.92)
    ctx.beginPath()
    ctx.arc(s.x, s.y, s.size * (0.42 + t * 0.55), 0, Math.PI * 2)
    ctx.fill()
    if (t > 0.45) {
      stampGlow(glow, col, s.x, s.y, s.size * 2.2, t * 0.22)
    }
  }

  // Fuel beads arc gracefully from the pad canisters up into the drone's hull.
  const targetX = state.ship.x
  const targetY = state.ship.y + 0.15
  for (const b of view.fuelBeads) {
    if (!b.active || b.delay > 0) continue
    const p = b.progress
    const ease = p * p * (3 - 2 * p)
    const x = b.startX + (targetX - b.startX) * ease
    const arc = Math.sin(p * Math.PI) * 1.4
    const y = b.startY + (targetY - b.startY) * ease - arc
    const r = 0.16 * (1 - p * 0.35)
    ctx.fillStyle = css(EXHAUST, 0.95)
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = css(LAMP, 0.9)
    ctx.beginPath()
    ctx.arc(x, y, r * 0.48, 0, Math.PI * 2)
    ctx.fill()
    stampGlow(glow, EXHAUST, x, y, r * 2.4, 0.32)
    if (frame.drawLight) stampGlow(light, EXHAUST, x, y, 2.0, 0.24)
  }
}
