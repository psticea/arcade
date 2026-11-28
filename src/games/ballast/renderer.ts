import { clamp } from '../../lib/math.ts'
import { createRng } from '../../lib/prng.ts'
import { renderParticles, type Juice } from '../../lib/juice.ts'
import {
  PROXIMITY_BAND,
  SHAFT_WIDTH,
  darknessAt,
  distanceToStone,
  visibleObstacles,
  visibleShrines,
  type BallastState,
} from './simulation.ts'
import { createPalette, samplePalette, css, LANTERN_COOL } from './art/palette.ts'
import { createCathedralGlow, type CathedralGlow } from './art/glow.ts'
import {
  createStoneTexture,
  createBayAtlas,
  drawBells,
  drawNarrowButtresses,
  drawShrine,
  drawTooth,
  drawWalls,
  type BayAtlas,
  type StoneTexture,
} from './art/cathedral.ts'
import {
  createGrain,
  drawCaustics,
  drawCurrentStreams,
  drawDarkShroud,
  drawDepthHaze,
  drawDrift,
  drawGodRays,
  drawGrain,
  drawSparks,
  drawSurface,
  drawToll,
  drawVignette,
  paintWater,
  type GrainTexture,
} from './art/atmosphere.ts'
import {
  drawBellGlow,
  drawCallouts,
  drawDeathDiagnostic,
  drawPlayer,
  drawTension,
  drawWake,
} from './art/player.ts'
import type { BallastView } from './art/view.ts'
import type { Frame } from './art/frame.ts'

/**
 * BALLAST renderer.
 *
 * Framing first, because it is a gameplay decision before it is an art one.
 * **Read-ahead is fixed in metres**, not in pixels: a phone and a desktop see
 * the same distance down the shaft, because a score is only comparable if
 * everyone gets the same warning. The shaft is then whatever width that scale
 * makes it, capped so it can never overflow a 360 px phone — the masonry is the
 * thing being judged, and a shaft wider than the viewport hides the only edge
 * that matters. On a wide screen the surplus goes to wall, which is what being
 * inside a cathedral should look like.
 */

/** Metres of shaft visible from top to bottom on portrait phones. */
const VIEW_METRES = 250
/** Tighter vertical framing on widescreen desktop so the shaft has bolder presence (~30% wider). */
const VIEW_METRES_WIDE = 192
/** The shaft may never take more of the width than this. */
const MAX_SHAFT_FRACTION = 0.78
/** The bell sits high in the frame, so most of the screen is what comes next. */
const PLAYER_SCREEN_FRACTION = 0.34

export function computeShaftScale(width: number, height: number): number {
  const viewMetres = width > height * 1.1 ? VIEW_METRES_WIDE : VIEW_METRES
  return Math.min(
    height / viewMetres,
    (width * MAX_SHAFT_FRACTION) / SHAFT_WIDTH,
  )
}

/** Exact CSS-pixel position of the bell on screen, for bursts and hit markers. */
export function bellScreenPosition(
  state: BallastState,
  width: number,
  height: number,
): { x: number; y: number } {
  const scale = computeShaftScale(width, height)
  const originX = (width - SHAFT_WIDTH * scale) / 2
  return {
    x: originX + state.x * scale,
    y: height * PLAYER_SCREEN_FRACTION,
  }
}

interface Resources {
  stone: StoneTexture
  bays: BayAtlas
  grain: GrainTexture
  glow: CathedralGlow
  width: number
  height: number
}

let resources: Resources | undefined

function getResources(width: number, height: number): Resources {
  if (!resources) {
    // The ashlar, the windows and the particulate are the same in every
    // descent; only the architecture the generator lays out changes.
    const rng = createRng(0x8a11a57)
    resources = {
      stone: createStoneTexture(rng),
      bays: createBayAtlas(rng),
      grain: createGrain(rng),
      glow: createCathedralGlow(width, height),
      width,
      height,
    }
  }
  if (resources.width !== width || resources.height !== height) {
    resources.glow.resize(width, height)
    resources.width = width
    resources.height = height
  }
  return resources
}

const palette = createPalette()
const frame: Frame = {
  ctx: undefined as unknown as CanvasRenderingContext2D,
  glow: undefined as unknown as CanvasRenderingContext2D,
  width: 0,
  height: 0,
  scale: 1,
  originX: 0,
  anchorY: 0,
  depth: 0,
  palette,
  view: undefined as unknown as BallastView,
  quality: 1,
}

export interface RenderOptions {
  touch?: boolean
}

export function render(
  ctx: CanvasRenderingContext2D,
  state: BallastState,
  juice: Juice,
  view: BallastView,
  width: number,
  height: number,
  options: RenderOptions = {},
): void {
  const { stone, bays, grain, glow } = getResources(width, height)
  const scale = computeShaftScale(width, height)

  samplePalette(palette, state.depth)
  frame.ctx = ctx
  frame.glow = glow.ctx
  frame.width = width
  frame.height = height
  frame.scale = scale
  frame.originX = (width - SHAFT_WIDTH * scale) / 2 + juice.shakeX
  frame.anchorY = height * PLAYER_SCREEN_FRACTION + juice.shakeY
  frame.depth = state.depth
  frame.view = view

  glow.begin()

  // --- Water and the light still reaching it ---------------------------------
  paintWater(frame)
  drawGodRays(frame)
  drawSurface(frame)

  // --- The cathedral ---------------------------------------------------------
  drawWalls(frame, stone, bays, state.pull)
  drawNarrowButtresses(frame, state.zones)
  drawCaustics(frame)
  drawBells(frame)
  drawCurrentStreams(frame, state.zones)

  const distance = distanceToStone(state)
  for (const obstacle of visibleObstacles(state, 340, 170)) {
    const level = Math.abs(obstacle.depth - state.depth) < obstacle.height * 2.4
    const riding = obstacle.kind === 'arch'
      || obstacle.side === (state.x < SHAFT_WIDTH / 2 ? 'left' : 'right')
    drawTooth(frame, obstacle, level && riding ? view.earn : 0)
  }

  for (const shrine of visibleShrines(state, 340, 170)) {
    drawShrine(frame, shrine)
  }

  // --- Everything suspended in the water -------------------------------------
  drawDrift(frame)
  drawDepthHaze(frame)

  // --- The bell emissives & localized earning wash (into low-res glow) -------
  drawWake(frame)
  if (state.alive) {
    drawTension(frame, state, Math.max(0, distance))
    drawBellGlow(frame, state)
    drawEarningBands(frame, state, Math.max(0, distance))
  }
  drawSparks(frame)
  drawToll(frame)

  // --- Post (dark stretch shroud, single merged glow blit, then opaque bell) -
  drawVignette(frame)
  const darkness = darknessAt(state.zones, state.depth)
  if (darkness > 0.02) {
    drawDarkShroud(frame, frame.originX + state.x * frame.scale, frame.anchorY, darkness)
  }
  glow.composite(ctx, width, height, 1)
  if (state.alive) {
    drawPlayer(frame, state)
  }
  renderParticles(ctx, juice.particles)
  drawGrain(frame, grain)
  drawCallouts(frame)
  if (view.zoneBannerLife > 0.01 && state.alive) {
    drawZoneBanner(frame)
  }

  if (view.holdFade > 0.01 && state.alive) {
    drawHoldPrompt(frame, state, options.touch === true)
  }

  if (!state.alive) {
    drawEpitaph(frame, view)
    drawDeathDiagnostic(frame, state)
  }
}

/** Brief, non-intrusive chapter banner when entering a deep-shaft pace change. */
function drawZoneBanner(frame: Frame): void {
  const { ctx, view } = frame
  const text = view.zoneBannerText
  if (!text) return
  const alpha = Math.min(1, view.zoneBannerLife * 1.4, (2.2 - view.zoneBannerLife) * 4.5)
  if (alpha <= 0.02) return

  const cx = frame.width / 2
  const cy = Math.max(82, frame.height * 0.14)
  const size = Math.max(11, Math.min(14, Math.round(frame.width * 0.028)))

  ctx.save()
  ctx.globalAlpha = alpha
  ctx.font = `700 ${size}px Orbitron, ui-monospace, monospace`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const tw = ctx.measureText(text).width
  const pw = tw + 24
  const ph = size + 14
  const rx = cx - pw / 2
  const ry = cy - ph / 2
  const rad = 8

  ctx.beginPath()
  ctx.moveTo(rx + rad, ry)
  ctx.lineTo(rx + pw - rad, ry)
  ctx.quadraticCurveTo(rx + pw, ry, rx + pw, ry + rad)
  ctx.lineTo(rx + pw, ry + ph - rad)
  ctx.quadraticCurveTo(rx + pw, ry + ph, rx + pw - rad, ry + ph)
  ctx.lineTo(rx + rad, ry + ph)
  ctx.quadraticCurveTo(rx, ry + ph, rx, ry + ph - rad)
  ctx.lineTo(rx, ry + rad)
  ctx.quadraticCurveTo(rx, ry, rx + rad, ry)
  ctx.closePath()
  ctx.fillStyle = 'rgba(2, 10, 15, 0.86)'
  ctx.fill()
  ctx.strokeStyle = css(LANTERN_COOL, 0.65)
  ctx.lineWidth = 1.2
  ctx.stroke()
  ctx.fillStyle = '#ebfff6'
  ctx.fillText(text, cx, cy)
  ctx.restore()
}

/** High-contrast start-hold prompt suspended cleanly in the open shaft. */
function drawHoldPrompt(frame: Frame, state: BallastState, touch: boolean): void {
  const { ctx, view } = frame
  const alpha = view.holdFade
  const pulse = 0.84 + 0.16 * Math.sin(view.time * 3.2)
  const cx = frame.width / 2
  // Sit in clear water between the bell (34% height) and the first spur (~65%).
  const cy = Math.min(frame.height * 0.56, frame.anchorY + Math.max(66, frame.height * 0.14))

  const primary = touch ? 'TAP ANYWHERE TO DESCEND' : 'SPACE OR CLICK TO DESCEND'
  const secondary = state.pull === 'right' ? 'GRAVITY PULLS RIGHT  →' : '←  GRAVITY PULLS LEFT'

  const fontSize = Math.max(11, Math.min(15, Math.round(frame.width * 0.032)))
  const subSize = Math.max(10, Math.min(12, fontSize - 2))

  ctx.save()
  ctx.globalAlpha = alpha
  ctx.font = `700 ${fontSize}px Orbitron, ui-monospace, monospace`
  const primaryW = ctx.measureText(primary).width
  ctx.font = `600 ${subSize}px Orbitron, ui-monospace, monospace`
  const subW = ctx.measureText(secondary).width

  const pillW = Math.min(frame.width - 28, Math.max(primaryW, subW) + 34)
  const pillH = fontSize + subSize + 26
  const rx = cx - pillW / 2
  const ry = cy - pillH / 2
  const rad = 10

  // Dark cathedral glass pill so text stays crisp over bright surface water.
  ctx.beginPath()
  ctx.moveTo(rx + rad, ry)
  ctx.lineTo(rx + pillW - rad, ry)
  ctx.quadraticCurveTo(rx + pillW, ry, rx + pillW, ry + rad)
  ctx.lineTo(rx + pillW, ry + pillH - rad)
  ctx.quadraticCurveTo(rx + pillW, ry + pillH, rx + pillW - rad, ry + pillH)
  ctx.lineTo(rx + rad, ry + pillH)
  ctx.quadraticCurveTo(rx, ry + pillH, rx, ry + pillH - rad)
  ctx.lineTo(rx, ry + rad)
  ctx.quadraticCurveTo(rx, ry, rx + rad, ry)
  ctx.closePath()
  ctx.fillStyle = 'rgba(4, 14, 18, 0.78)'
  ctx.fill()
  ctx.strokeStyle = css(LANTERN_COOL, 0.55 * pulse)
  ctx.lineWidth = 1.2
  ctx.stroke()

  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = `700 ${fontSize}px Orbitron, ui-monospace, monospace`
  ctx.fillStyle = `rgba(244, 252, 248, ${0.96 * pulse})`
  ctx.fillText(primary, cx, cy - subSize * 0.58)

  ctx.font = `600 ${subSize}px Orbitron, ui-monospace, monospace`
  ctx.fillStyle = css(LANTERN_COOL, 0.92)
  ctx.fillText(secondary, cx, cy + fontSize * 0.78)
  ctx.restore()
}

/**
 * Localized warm earning halo around the stone being ridden, drawn into the
 * low-res glow layer so it reads as organic lantern warmth rather than a hard
 * full-height vertical stripe (and avoids a 3x additive fill pass).
 */
function drawEarningBands(frame: Frame, state: BallastState, distance: number): void {
  const earn = frame.view.earn
  if (earn < 0.04 || !state.alive || state.holding) return

  const { glow } = frame
  const towardLeft = state.x < SHAFT_WIDTH / 2
  const edge = towardLeft
    ? frame.originX + (state.x - distance) * frame.scale
    : frame.originX + (state.x + distance) * frame.scale
  const radius = Math.max(frame.scale * PROXIMITY_BAND * 1.4, 96)

  const wash = glow.createRadialGradient(edge, frame.anchorY, 0, edge, frame.anchorY, radius)
  wash.addColorStop(0, `rgba(255,205,130,${0.26 * earn})`)
  wash.addColorStop(0.5, `rgba(255,195,115,${0.1 * earn})`)
  wash.addColorStop(1, 'rgba(255,195,115,0)')
  glow.save()
  glow.globalCompositeOperation = 'lighter'
  glow.fillStyle = wash
  glow.fillRect(edge - radius, frame.anchorY - radius, radius * 2, radius * 2)
  glow.restore()
}

/** The water goes still, the colour drains, and the impact plays out before Game Over. */
function drawEpitaph(frame: Frame, view: BallastView): void {
  const since = view.time - view.deathTime
  const t = clamp(since / 1.1, 0, 1)
  const { ctx } = frame

  ctx.save()
  ctx.fillStyle = `rgba(2,6,10,${t * 0.58})`
  ctx.fillRect(0, 0, frame.width, frame.height)
  ctx.globalCompositeOperation = 'lighter'
  ctx.fillStyle = css(frame.palette.rim, (1 - t) * 0.16)
  ctx.fillRect(0, 0, frame.width, frame.height)
  ctx.restore()
}
