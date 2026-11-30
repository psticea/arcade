import { clamp } from '../../../lib/math.ts'
import {
  FUEL_CAPACITY,
  LEG_SPREAD,
  SHIP_RADIUS,
  altitude,
  approachQuality,
  padAt,
  safeSpeedFor,
  type DescentState,
} from '../simulation.ts'
import {
  EXHAUST,
  EXHAUST_HARD,
  HULL,
  HULL_BRASS,
  HULL_DARK,
  HULL_INK,
  LAMP,
  VISOR_GLOW,
  approachColour,
  css,
  shade,
  type Rgb,
} from './palette.ts'
import type { DescentFrame } from './frame.ts'
import { lampSprite, stampGlow } from './sprites.ts'

const PRINT_AMBER: Rgb = [255, 176, 0]

/**
 * The expedition survey drone.
 *
 * A warm ivory-and-brass probe with crisp ink contours, an expressive glass
 * visor eye, sprung shock-absorber landing legs, a belly lamp housing, and
 * greyscale-safe crown beacon & velocity vector cues.
 */

const HULL_HALF = 0.64

export function drawLander(frame: DescentFrame, state: DescentState, hardBurn: boolean): void {
  const { ctx, view } = frame
  const { ship } = state
  const wrecked = state.phase === 'wrecked'

  drawLamp(frame, state)
  if (wrecked) {
    drawDebris(frame)
    return
  }

  const bob = state.holding ? Math.sin(view.time * 2.2) * 0.12 : 0
  // Zoomed out over the whole cave, or high above the rock, the drone is drawn
  // larger than its hitbox so a child finds it first; in the last few metres it
  // returns to true size so the feet visibly meet the deck.
  const height = state.holding ? Infinity : altitude(state)
  const lift = 1 + clamp((height - 2.5) / 5, 0, 1) * 0.4
  const size = Math.max(clamp(15 / frame.scale, 1, 3), lift)
  const quality = state.holding ? 1 : approachQuality(state)

  ctx.save()
  ctx.translate(ship.x, ship.y + bob)
  ctx.rotate(ship.angle)
  ctx.scale(size, size)

  drawExhaust(frame, state, hardBurn, state.holding ? 0.32 : ship.throttle, bob, size)
  drawLegs(frame, view.legs, false)

  // --- Warm ivory-and-brass pressure hull with a heavy ink keyline -----------
  const traceHull = () => {
    ctx.beginPath()
    ctx.moveTo(0, -SHIP_RADIUS * 1.15)
    ctx.quadraticCurveTo(HULL_HALF * 0.85, -SHIP_RADIUS * 0.72, HULL_HALF, SHIP_RADIUS * 0.32)
    ctx.lineTo(HULL_HALF * 0.64, SHIP_RADIUS * 0.72)
    ctx.lineTo(-HULL_HALF * 0.64, SHIP_RADIUS * 0.72)
    ctx.lineTo(-HULL_HALF, SHIP_RADIUS * 0.32)
    ctx.quadraticCurveTo(-HULL_HALF * 0.85, -SHIP_RADIUS * 0.72, 0, -SHIP_RADIUS * 1.15)
    ctx.closePath()
  }

  // Off-register amber print behind the hull, like the poster's title.
  ctx.save()
  ctx.translate(0.13, 0.11)
  traceHull()
  ctx.fillStyle = css(PRINT_AMBER)
  ctx.fill()
  ctx.restore()

  traceHull()

  const shell = ctx.createLinearGradient(-HULL_HALF, -SHIP_RADIUS, HULL_HALF, SHIP_RADIUS)
  shell.addColorStop(0, css(HULL))
  shell.addColorStop(0.55, shade(HULL, -0.22))
  shell.addColorStop(1, css(HULL_DARK))
  ctx.fillStyle = shell
  ctx.fill()

  // Brass waist band gives the probe warm expedition character.
  ctx.save()
  ctx.clip()
  ctx.fillStyle = css(HULL_BRASS, 0.92)
  ctx.fillRect(-HULL_HALF, SHIP_RADIUS * 0.2, HULL_HALF * 2, SHIP_RADIUS * 0.28)
  ctx.fillStyle = css(LAMP, 0.32)
  ctx.fillRect(-HULL_HALF, SHIP_RADIUS * 0.2, HULL_HALF * 1.2, SHIP_RADIUS * 0.1)
  ctx.restore()

  ctx.strokeStyle = css(HULL_INK, 0.95)
  ctx.lineWidth = 0.13
  ctx.lineJoin = 'round'
  ctx.stroke()

  // --- Expressive glass visor eye ---------------------------------------------
  drawVisor(ctx, state, view.time, quality)

  // --- Belly lamp housing -----------------------------------------------------
  const lampGlow = view.lamp
  ctx.beginPath()
  ctx.ellipse(0, SHIP_RADIUS * 0.66, 0.25, 0.15, 0, 0, Math.PI * 2)
  ctx.fillStyle = css(LAMP, 0.95 * lampGlow)
  ctx.fill()
  ctx.strokeStyle = css(HULL_INK, 0.8)
  ctx.lineWidth = 0.05
  ctx.stroke()

  // --- Greyscale-safe crown attitude beacon (colour + shape!) -----------------
  {
    const beacon = approachColour(quality)
    const by = -SHIP_RADIUS * 1.18
    ctx.save()
    ctx.translate(0, by)
    if (quality > 0.66) {
      // GOOD: solid bright circle
      ctx.beginPath()
      ctx.arc(0, 0, 0.14, 0, Math.PI * 2)
      ctx.fillStyle = css(beacon, 0.98)
      ctx.fill()
      ctx.strokeStyle = css(HULL_INK, 0.85)
      ctx.lineWidth = 0.045
      ctx.stroke()
    } else if (quality > 0.33) {
      // FAIR: diamond outline
      ctx.beginPath()
      ctx.moveTo(0, -0.19)
      ctx.lineTo(0.17, 0)
      ctx.lineTo(0, 0.19)
      ctx.lineTo(-0.17, 0)
      ctx.closePath()
      ctx.fillStyle = css(beacon, 0.95)
      ctx.fill()
      ctx.strokeStyle = css(HULL_INK, 0.9)
      ctx.lineWidth = 0.05
      ctx.stroke()
    } else {
      // BAD: gentle pulsing warning triangle (static under reduced motion)
      const pulse = frame.reducedMotion ? 1.05 : 1 + Math.sin(view.time * 4.5) * 0.1
      ctx.scale(pulse, pulse)
      ctx.beginPath()
      ctx.moveTo(0, -0.24)
      ctx.lineTo(0.22, 0.14)
      ctx.lineTo(-0.22, 0.14)
      ctx.closePath()
      ctx.fillStyle = css(beacon, 0.98)
      ctx.fill()
      ctx.strokeStyle = css(LAMP, 0.95)
      ctx.lineWidth = 0.06
      ctx.stroke()
    }
    ctx.restore()

    const glow = frame.glow
    glow.save()
    glow.translate(ship.x, ship.y + bob)
    glow.rotate(ship.angle)
    glow.scale(size, size)
    glow.beginPath()
    glow.arc(0, by, 0.34, 0, Math.PI * 2)
    glow.fillStyle = css(beacon, 0.65)
    glow.fill()
    glow.restore()
  }

  ctx.restore()

  // Subtle updraft lift aura around the hull when surfing a thermal.
  if (view.updraftGlow > 0.05 && state.phase === 'flying') {
    ctx.strokeStyle = css(frame.palette.accent, view.updraftGlow * 0.55)
    ctx.lineWidth = 0.1
    ctx.beginPath()
    ctx.arc(ship.x, ship.y + bob, SHIP_RADIUS * 1.45, Math.PI * 0.15, Math.PI * 0.85)
    ctx.stroke()
  }

  // Zoomed out, a thin warm ring keeps the drone instantly findable.
  if (frame.scale < 10) {
    const radius = Math.max(15, 8.5 * size) / frame.scale
    const pulse = 0.55 + Math.sin(view.time * 3.2) * 0.2
    ctx.strokeStyle = css(LAMP, pulse)
    ctx.lineWidth = 1.6 / frame.scale
    ctx.beginPath()
    ctx.arc(ship.x, ship.y + bob, radius, 0, Math.PI * 2)
    ctx.stroke()
  }

  if (!state.holding && state.phase === 'flying') drawVelocityVector(frame, state)
}

/** Expressive glass porthole visor on the drone's hull. */
function drawVisor(
  ctx: CanvasRenderingContext2D,
  state: DescentState,
  time: number,
  quality: number,
): void {
  const vx = clamp(state.ship.vx * 0.025, -0.09, 0.09)
  const vy = clamp(state.ship.vy * 0.02, -0.06, 0.08)
  const cy = -SHIP_RADIUS * 0.24

  // Dark porthole frame.
  ctx.beginPath()
  ctx.arc(0, cy, 0.31, 0, Math.PI * 2)
  ctx.fillStyle = css(HULL_INK, 0.94)
  ctx.fill()
  ctx.strokeStyle = css(HULL_BRASS, 0.9)
  ctx.lineWidth = 0.065
  ctx.stroke()

  if (state.phase === 'landed') {
    // Happy curved celebration visor eye (`^`)!
    ctx.strokeStyle = css(VISOR_GLOW, 0.98)
    ctx.lineWidth = 0.085
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.arc(0, cy + 0.05, 0.14, Math.PI * 1.15, Math.PI * 1.85)
    ctx.stroke()
    return
  }

  if (quality <= 0.33 && !state.holding) {
    // Worried brows and a wide alert iris when coming in too hot or too tilted.
    ctx.strokeStyle = css(HULL_INK, 0.95)
    ctx.lineWidth = 0.08
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(-0.36, cy - 0.36)
    ctx.lineTo(-0.12, cy - 0.47)
    ctx.moveTo(0.36, cy - 0.36)
    ctx.lineTo(0.12, cy - 0.47)
    ctx.stroke()
    ctx.strokeStyle = css(approachColour(0), 0.98)
    ctx.lineWidth = 0.075
    ctx.beginPath()
    ctx.arc(vx, cy + vy, 0.16, 0, Math.PI * 2)
    ctx.stroke()
    ctx.fillStyle = css(LAMP, 0.95)
    ctx.beginPath()
    ctx.arc(vx, cy + vy, 0.06, 0, Math.PI * 2)
    ctx.fill()
    return
  }

  // Calm curious explorer eye with a tiny specular glint (blinks gently).
  const blink = (time % 4.6) > 4.46
  const lowFuel = state.fuel < FUEL_CAPACITY * 0.2
  if (blink) {
    ctx.strokeStyle = css(VISOR_GLOW, 0.85)
    ctx.lineWidth = 0.06
    ctx.beginPath()
    ctx.moveTo(-0.12 + vx, cy + vy)
    ctx.lineTo(0.12 + vx, cy + vy)
    ctx.stroke()
  } else {
    ctx.fillStyle = lowFuel ? css(EXHAUST, 0.95) : css(VISOR_GLOW, 0.95)
    ctx.beginPath()
    ctx.arc(vx, cy + vy, 0.13, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = 'rgba(255,255,255,0.95)'
    ctx.beginPath()
    ctx.arc(vx - 0.04, cy + vy - 0.04, 0.04, 0, Math.PI * 2)
    ctx.fill()
  }
}

function drawLegs(frame: DescentFrame, compression: number, wrecked: boolean): void {
  const { ctx } = frame
  const travel = compression * 0.3
  const footY = SHIP_RADIUS * 1.25 - travel
  const splay = LEG_SPREAD + compression * 0.12

  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  for (const side of [-1, 1]) {
    const kneeX = side * (HULL_HALF * 0.92 + splay * 0.25)
    const kneeY = SHIP_RADIUS * 0.55 - travel * 0.35

    // Ink backing stroke so legs stay crisp against bright rock or light columns.
    ctx.strokeStyle = css(HULL_INK, 0.92)
    ctx.lineWidth = 0.17
    ctx.beginPath()
    ctx.moveTo(side * HULL_HALF * 0.7, SHIP_RADIUS * 0.22)
    ctx.lineTo(kneeX, kneeY)
    ctx.lineTo(side * splay, footY)
    ctx.stroke()

    ctx.strokeStyle = wrecked ? css(HULL_DARK) : css(HULL_BRASS, 0.95)
    ctx.lineWidth = 0.095
    ctx.stroke()

    // Inner damper brace.
    ctx.strokeStyle = css(HULL, 0.8)
    ctx.lineWidth = 0.075
    ctx.beginPath()
    ctx.moveTo(side * HULL_HALF * 0.35, SHIP_RADIUS * 0.68)
    ctx.lineTo(kneeX, kneeY)
    ctx.stroke()

    // Broad footpad shoe.
    ctx.strokeStyle = css(HULL_INK, 0.95)
    ctx.lineWidth = 0.18
    ctx.beginPath()
    ctx.moveTo(side * splay - 0.16, footY)
    ctx.lineTo(side * splay + 0.16, footY)
    ctx.stroke()
    ctx.strokeStyle = css(HULL, 0.95)
    ctx.lineWidth = 0.095
    ctx.stroke()
  }
}

function drawExhaust(
  frame: DescentFrame,
  state: DescentState,
  hardBurn: boolean,
  throttle: number,
  bob: number,
  size: number,
): void {
  const { ctx, view } = frame
  const { ship, fuel } = state
  if (throttle <= 0.02 || fuel <= 0) return

  const fuelFraction = clamp(fuel / FUEL_CAPACITY, 0, 1)
  const length = (0.9 + throttle * 1.9) * (0.4 + fuelFraction * 0.6) * (hardBurn ? 1.55 : 1)
  const flicker = 0.86 + Math.sin(view.time * 46) * 0.09 + Math.sin(view.time * 91) * 0.05
  const reach = length * flicker
  const hot: Rgb = hardBurn ? EXHAUST_HARD : EXHAUST
  const root = SHIP_RADIUS * 0.74

  // Brass engine bell.
  ctx.beginPath()
  ctx.moveTo(-0.2, root - 0.1)
  ctx.lineTo(0.2, root - 0.1)
  ctx.lineTo(0.28, root + 0.14)
  ctx.lineTo(-0.28, root + 0.14)
  ctx.closePath()
  ctx.fillStyle = css(HULL_DARK)
  ctx.fill()
  ctx.strokeStyle = css(HULL_INK, 0.9)
  ctx.lineWidth = 0.05
  ctx.stroke()

  // Flame plume.
  ctx.beginPath()
  ctx.moveTo(-0.26, root)
  ctx.quadraticCurveTo(-0.1, root + reach * 0.7, 0, root + reach)
  ctx.quadraticCurveTo(0.1, root + reach * 0.7, 0.26, root)
  ctx.closePath()
  const plume = ctx.createLinearGradient(0, root, 0, root + reach)
  plume.addColorStop(0, css(LAMP, 0.95))
  plume.addColorStop(0.35, css(hot, 0.85))
  plume.addColorStop(1, css(hot, 0))
  ctx.fillStyle = plume
  ctx.fill()

  const glow = frame.glow
  glow.save()
  glow.translate(state.ship.x, state.ship.y + bob)
  glow.rotate(state.ship.angle)
  glow.scale(size, size)
  glow.beginPath()
  glow.moveTo(-0.32, root)
  glow.quadraticCurveTo(-0.12, root + reach * 0.7, 0, root + reach * 1.1)
  glow.quadraticCurveTo(0.12, root + reach * 0.7, 0.32, root)
  glow.closePath()
  const bloom = glow.createLinearGradient(0, root, 0, root + reach)
  bloom.addColorStop(0, css(LAMP, 0.72))
  bloom.addColorStop(0.4, css(hot, 0.5))
  bloom.addColorStop(1, css(hot, 0))
  glow.fillStyle = bloom
  glow.fill()
  glow.restore()

  if (frame.drawLight) {
    const tipX = ship.x - Math.sin(ship.angle) * (root + reach * 0.8)
    const tipY = ship.y + bob + Math.cos(ship.angle) * (root + reach * 0.8)
    stampGlow(frame.light, hot, tipX, tipY, 3 + reach * 2.2, throttle * (hardBurn ? 0.75 : 0.45) * flicker)
  }
}

function drawLamp(frame: DescentFrame, state: DescentState): void {
  if (!frame.drawLight) return
  const light = frame.light
  const { ship } = state
  const dead = state.phase === 'wrecked' || state.phase === 'stranded'
  const strength = dead ? frame.view.lamp : frame.view.lamp * frame.lampBoost
  const sprite = lampSprite(LAMP, 26)

  light.save()
  light.translate(ship.x, ship.y)
  light.rotate(ship.angle)
  light.globalAlpha = clamp(strength, 0, 1)
  light.drawImage(sprite.canvas, sprite.left, sprite.top, sprite.width, sprite.height)
  light.restore()
}

function drawDebris(frame: DescentFrame): void {
  const { ctx, view } = frame
  for (const piece of view.debris) {
    if (piece.size <= 0) continue
    const s = piece.size
    ctx.save()
    ctx.translate(piece.x, piece.y)
    ctx.rotate(piece.angle)
    ctx.beginPath()
    if (piece.shape === 0) {
      ctx.moveTo(-s, -s * 0.5); ctx.lineTo(s, -s * 0.3); ctx.lineTo(s * 0.2, s * 0.7)
    } else if (piece.shape === 1) {
      ctx.rect(-s, -s * 0.25, s * 2, s * 0.5)
    } else {
      ctx.moveTo(-s * 0.6, -s); ctx.lineTo(s * 0.8, -s * 0.2); ctx.lineTo(s * 0.3, s); ctx.lineTo(-s, s * 0.4)
    }
    ctx.closePath()
    ctx.fillStyle = shade(HULL, -0.3)
    ctx.fill()
    ctx.strokeStyle = piece.heat > 0.05 ? css(EXHAUST_HARD, 0.45 + piece.heat * 0.55) : css(HULL_INK)
    ctx.lineWidth = 0.07
    ctx.stroke()
    ctx.restore()

    if (piece.heat > 0.05) {
      stampGlow(frame.glow, EXHAUST_HARD, piece.x, piece.y, s * 2.4, piece.heat * 0.75)
      if (frame.drawLight) stampGlow(frame.light, EXHAUST, piece.x, piece.y, s * 7, piece.heat * 0.5)
    }
  }

  if (frame.drawLight && view.wreckedFor < 2.5) {
    const flicker = 0.75 + Math.sin(view.time * 31) * 0.15 + Math.sin(view.time * 13) * 0.1
    const heat = Math.max(0, 1 - view.wreckedFor / 2.5) * flicker
    stampGlow(frame.light, EXHAUST_HARD, frame.lightX, frame.lightY, 9, heat * 0.9)
  }
}

/**
 * Greyscale-safe velocity vector:
 * - Safe speed: thin dotted line + single arrowhead.
 * - Caution speed: medium dashed line + crossbar tick.
 * - Unsafe speed (> safe landing speed): thick solid line + bold double arrowhead + cap.
 */
function drawVelocityVector(frame: DescentFrame, state: DescentState): void {
  const { ctx } = frame
  const { ship } = state
  const speed = Math.hypot(ship.vx, ship.vy)
  if (speed < 0.1) return

  const pad = padAt(state.terrain, ship.x)
  const limit = safeSpeedFor(state.cavern, pad)
  const length = Math.min(speed * 1.5, 14)
  const nx = ship.vx / speed
  const ny = ship.vy / speed
  const unsafe = speed > limit
  const caution = !unsafe && speed > limit * 0.62
  const colour: Rgb = unsafe ? approachColour(0) : caution ? approachColour(0.5) : approachColour(1)

  const startX = ship.x + nx * SHIP_RADIUS * 1.4
  const startY = ship.y + ny * SHIP_RADIUS * 1.4
  const tipX = ship.x + nx * length
  const tipY = ship.y + ny * length

  ctx.save()
  ctx.strokeStyle = css(colour, unsafe ? 0.95 : 0.78)
  ctx.lineWidth = unsafe ? 0.17 : caution ? 0.12 : 0.09
  ctx.lineCap = 'round'
  ctx.setLineDash(unsafe ? [] : caution ? [0.65, 0.35] : [0.3, 0.35])
  ctx.beginPath()
  ctx.moveTo(startX, startY)
  ctx.lineTo(tipX, tipY)
  ctx.stroke()
  ctx.setLineDash([])

  const wing = unsafe ? 0.62 : 0.48
  const drawHead = (hx: number, hy: number) => {
    ctx.beginPath()
    ctx.moveTo(hx - nx * wing + ny * wing * 0.58, hy - ny * wing - nx * wing * 0.58)
    ctx.lineTo(hx, hy)
    ctx.lineTo(hx - nx * wing - ny * wing * 0.58, hy - ny * wing + nx * wing * 0.58)
    ctx.stroke()
  }

  drawHead(tipX, tipY)
  if (unsafe) {
    // Double chevron + warning crossbar makes overspeed unmistakable in greyscale!
    drawHead(tipX - nx * 0.65, tipY - ny * 0.65)
    ctx.strokeStyle = css(LAMP, 0.9)
    ctx.lineWidth = 0.1
    ctx.beginPath()
    ctx.moveTo(tipX + ny * 0.48, tipY - nx * 0.48)
    ctx.lineTo(tipX - ny * 0.48, tipY + nx * 0.48)
    ctx.stroke()
  }
  ctx.restore()

  const glow = frame.glow
  glow.strokeStyle = css(colour, unsafe ? 0.65 : 0.45)
  glow.lineWidth = unsafe ? 0.22 : 0.16
  glow.lineCap = 'round'
  glow.beginPath()
  glow.moveTo(tipX - nx * wing + ny * wing * 0.55, tipY - ny * wing - nx * wing * 0.55)
  glow.lineTo(tipX, tipY)
  glow.lineTo(tipX - nx * wing - ny * wing * 0.55, tipY - ny * wing + nx * wing * 0.55)
  glow.stroke()
}
