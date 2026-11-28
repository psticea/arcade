import { approachQuality, padAt, type DescentState, type Pad } from '../simulation.ts'
import { approachColour, css, shade, tierColour, type Rgb } from './palette.ts'
import type { DescentFrame } from './frame.ts'
import { stampGlow } from './sprites.ts'

/**
 * Landing pads.
 *
 * A pad is the only engineered thing in the cave, so it is the only thing with
 * straight lines: a steel deck on driven legs, chevrons pointing at the centre,
 * a beacon at each end, and a column of light standing up off it so it can be
 * found from across the cavern. The column carries the pad's worth as colour;
 * the deck and beacons of the pad under the drone switch to the approach
 * colour — green, amber, red — which *is* the velocity and attitude readout
 * the game refuses to print as a number.
 */

/** Deck thickness, in world units. */
const DECK = 0.42
/** How far the light column rises off a pad, in world units. */
const BEAM = 16

export function drawPads(frame: DescentFrame, state: DescentState): void {
  const quality = state.holding ? 1 : approachQuality(state)
  const target = state.holding ? undefined : padAt(state.terrain, state.ship.x)

  for (const pad of state.terrain.pads) {
    if (pad.right < frame.viewLeft - 6 || pad.left > frame.viewRight + 6) continue
    drawPad(frame, pad, pad === target, quality)
  }
}

function drawPad(frame: DescentFrame, pad: Pad, isTarget: boolean, quality: number): void {
  const { ctx, palette, view } = frame
  const width = pad.right - pad.left
  const tier = tierColour(pad.multiplier)
  const colour: Rgb = isTarget ? approachColour(quality) : tier
  const strength = isTarget ? 1 : 0.7
  const glow = frame.glow
  const light = frame.light

  // --- Light column -------------------------------------------------------------
  // Rising off the deck in the pad's worth colour. Drawn into the light map so
  // it lights the rock either side, and faintly into bloom so it reads as air
  // glowing rather than a stripe painted on the scene.
  const shimmer = 0.85 + Math.sin(view.time * 1.7 + pad.multiplier) * 0.15
  const column = light.createLinearGradient(0, pad.y - BEAM, 0, pad.y)
  column.addColorStop(0, css(tier, 0))
  column.addColorStop(0.7, css(tier, 0.16 * shimmer))
  column.addColorStop(1, css(tier, 0.42 * shimmer))
  light.fillStyle = column
  light.fillRect(pad.left - 0.6, pad.y - BEAM, width + 1.2, BEAM)

  const haze = glow.createLinearGradient(0, pad.y - BEAM * 0.8, 0, pad.y)
  haze.addColorStop(0, css(tier, 0))
  haze.addColorStop(1, css(tier, 0.2 * shimmer))
  glow.fillStyle = haze
  glow.fillRect(pad.left + width * 0.1, pad.y - BEAM * 0.8, width * 0.8, BEAM * 0.8)

  // --- Structure ----------------------------------------------------------------
  ctx.strokeStyle = css(palette.rockDark, 0.95)
  ctx.lineWidth = 0.18
  ctx.beginPath()
  for (const side of [-1, 1]) {
    const x = pad.left + width * (0.5 + side * 0.36)
    ctx.moveTo(x, pad.y)
    ctx.lineTo(x + side * 0.5, pad.y + 1.6)
  }
  ctx.stroke()

  const deck = ctx.createLinearGradient(0, pad.y - DECK, 0, pad.y + DECK)
  deck.addColorStop(0, shade(palette.rim, -0.2))
  deck.addColorStop(0.5, shade(palette.rockDark, 0.3))
  deck.addColorStop(1, css(palette.rockDark))
  ctx.fillStyle = deck
  ctx.fillRect(pad.left, pad.y - DECK * 0.5, width, DECK)

  // Chevrons pointing at the touchdown point, tightening on the richer pads.
  ctx.strokeStyle = css(colour, 0.45 * strength)
  ctx.lineWidth = 0.1
  const chevrons = pad.multiplier === 8 ? 2 : pad.multiplier === 3 ? 3 : 4
  ctx.beginPath()
  for (let i = 1; i <= chevrons; i++) {
    const t = i / (chevrons + 1)
    for (const side of [-1, 1]) {
      const x = pad.left + width * (0.5 + side * t * 0.5)
      ctx.moveTo(x, pad.y - DECK * 0.5)
      ctx.lineTo(x - side * width * 0.06, pad.y - DECK * 0.5 - 0.34)
    }
  }
  ctx.stroke()

  // --- The lit deck edge --------------------------------------------------------
  ctx.strokeStyle = css(colour, 0.95 * strength)
  ctx.lineWidth = 0.16
  ctx.beginPath()
  ctx.moveTo(pad.left, pad.y - DECK * 0.5)
  ctx.lineTo(pad.right, pad.y - DECK * 0.5)
  ctx.stroke()

  glow.strokeStyle = css(colour, 0.6 * strength)
  glow.lineWidth = 0.3
  glow.beginPath()
  glow.moveTo(pad.left, pad.y - DECK * 0.5)
  glow.lineTo(pad.right, pad.y - DECK * 0.5)
  glow.stroke()

  // --- Beacons --------------------------------------------------------------------
  // They sweep inward, so the pair reads as an approach path rather than two
  // lamps. The target pad's beacons run faster the worse the approach is.
  const urgency = isTarget ? 1 + (1 - quality) * 2.6 : 1

  for (const side of [-1, 1]) {
    const x = side < 0 ? pad.left : pad.right
    const phase = (view.time * (1.1 * urgency) + (side < 0 ? 0 : 0.5)) % 1
    const flash = Math.max(0, 1 - phase * 3)
    const mast = 0.9 + (isTarget ? 0.25 : 0)

    ctx.strokeStyle = css(palette.rockDark, 0.9)
    ctx.lineWidth = 0.12
    ctx.beginPath()
    ctx.moveTo(x, pad.y - DECK * 0.5)
    ctx.lineTo(x, pad.y - mast)
    ctx.stroke()

    const bulb = 0.16 + flash * 0.1
    ctx.fillStyle = css(colour, (0.55 + flash * 0.45) * strength)
    ctx.beginPath()
    ctx.arc(x, pad.y - mast, bulb, 0, Math.PI * 2)
    ctx.fill()

    stampGlow(glow, colour, x, pad.y - mast, bulb * 2.4, (0.4 + flash * 0.6) * strength)
    stampGlow(light, colour, x, pad.y - mast, 3.6 + flash * 2.4, (0.4 + flash * 0.4) * strength)
  }

  if (isTarget) {
    // A soft wash over the deck, so the pad being flown to is unmistakable in
    // peripheral vision without adding another symbol to read.
    const wash = light.createLinearGradient(0, pad.y - 7, 0, pad.y)
    wash.addColorStop(0, css(colour, 0))
    wash.addColorStop(1, css(colour, 0.32))
    light.fillStyle = wash
    light.fillRect(pad.left - 1, pad.y - 7, width + 2, 7)
  }
}
