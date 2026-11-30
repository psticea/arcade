import { clamp, formatScore } from '../../../lib/math.ts'
import {
  FUEL_CAPACITY,
  PERFECT_SPEED,
  PERFECT_TILT,
  WORLD_WIDTH,
  altitude,
  biomeName,
  canDeploySpare,
  padAt,
  padFuelPips,
  safeSpeedFor,
  type DescentState,
  type LandingResult,
  type Pad,
} from '../simulation.ts'
import {
  APPROACH_GOOD,
  EXHAUST,
  EXHAUST_HARD,
  LAMP,
  TIER_8,
  css,
  shade,
  tierColour,
  type Rgb,
} from './palette.ts'
import { toScreen, type DescentFrame, type WorldCamera } from './frame.ts'
import { stampGlow } from './sprites.ts'
import { AMBER, INK, INK_SOFT, PAPER_DEEP, TOMATO, posterFont, posterFontReady, printTag, tracking } from './print.ts'

/**
 * Everything between the camera and the rock: dust, cached haze & vignette,
 * print-style pad tags, the touchdown card with its landing meters, pickup
 * popups, the braking coach, and the desktop mouse-drag reticle.
 */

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

  if (frame.drawLight) {
    const light = frame.light
    for (let i = 0; i < view.dust.length; i += 2) {
      const mote = view.dust[i]
      if (!mote || mote.life <= 0) continue
      const t = mote.life / mote.maxLife
      if (t < 0.5) continue
      stampGlow(light, mote.heat > 0.5 ? EXHAUST_HARD : EXHAUST, mote.x, mote.y, mote.size * 10, 0.38 * t)
    }
  }
}

interface OverlayCache {
  key: string
  haze: HTMLCanvasElement
  vignette: HTMLCanvasElement
}

let overlayCache: OverlayCache | undefined

function getOverlays(frame: DescentFrame): OverlayCache {
  const { palette, width, height } = frame
  const key = `${width}x${height}:${palette.biome}:${Math.round(palette.depth * 20)}`
  if (overlayCache && overlayCache.key === key) return overlayCache

  // Smooth full-screen radial gradients have zero high-frequency detail; baking
  // them at 1/4 CSS resolution avoids 6M pixels of per-frame sqrt math on 3x phones.
  const w = Math.max(32, Math.ceil(width * 0.25))
  const h = Math.max(32, Math.ceil(height * 0.25))

  const haze = document.createElement('canvas')
  haze.width = w
  haze.height = h
  const hctx = haze.getContext('2d')
  if (hctx) {
    const grad = hctx.createRadialGradient(w / 2, h * 0.42, h * 0.12, w / 2, h * 0.5, h * 0.95)
    grad.addColorStop(0, css(palette.haze, 0.03))
    grad.addColorStop(0.55, css(palette.haze, 0.14))
    grad.addColorStop(1, css(palette.haze, 0.28))
    hctx.fillStyle = grad
    hctx.fillRect(0, 0, w, h)
  }

  const vignette = document.createElement('canvas')
  vignette.width = w
  vignette.height = h
  const vctx = vignette.getContext('2d')
  if (vctx) {
    const grad = vctx.createRadialGradient(
      w / 2, h * 0.45, Math.min(w, h) * 0.36,
      w / 2, h * 0.5, Math.max(w, h) * 0.74,
    )
    grad.addColorStop(0, 'rgba(0,0,0,0)')
    grad.addColorStop(1, `rgba(6,5,10,${0.42 + palette.depth * 0.12})`)
    vctx.fillStyle = grad
    vctx.fillRect(0, 0, w, h)
  }

  overlayCache = { key, haze, vignette }
  return overlayCache
}

/** Distance haze, drawn after the light pass from a cached low-res radial map. */
export function drawHaze(frame: DescentFrame): void {
  const { haze } = getOverlays(frame)
  frame.ctx.drawImage(haze, 0, 0, frame.width, frame.height)
}

export function drawVignette(frame: DescentFrame, fuel: number): void {
  const { ctx } = frame
  const { vignette } = getOverlays(frame)
  ctx.drawImage(vignette, 0, 0, frame.width, frame.height)

  // Low fuel glows a warm crimson frame around the edges (steady under reduced motion).
  const low = clamp(1 - fuel / (FUEL_CAPACITY * 0.2), 0, 1)
  if (low > 0.01) {
    const pulse = frame.reducedMotion
      ? low * 0.75
      : low * (0.55 + 0.45 * Math.sin(frame.view.time * (3.2 + low * 2.8)))
    const edge = Math.min(frame.width, frame.height) * 0.14
    ctx.save()
    ctx.strokeStyle = `rgba(210,32,48,${0.36 * pulse})`
    ctx.lineWidth = edge
    ctx.strokeRect(0, 0, frame.width, frame.height)
    ctx.restore()
  }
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

/** A pad's worth as a paper tag, offset in its tier colour like the lobby's title tags. */
function padTag(ctx: CanvasRenderingContext2D, x: number, y: number, pad: Pad, small: boolean): void {
  const colour = tierColour(pad.multiplier)
  const w = small ? 40 : pad.multiplier >= 8 ? 50 : 46
  const h = small ? 22 : 26
  printTag(ctx, x, y, w, h, { shadow: colour, offset: small ? 3 : 4 })
  if (pad.multiplier >= 8 && !small) {
    // The x8 also carries a second keyline, so it stands out in greyscale too.
    ctx.strokeStyle = css(INK)
    ctx.lineWidth = 1
    ctx.strokeRect(Math.round(x - w / 2) + 4.5, Math.round(y - h / 2) + 4.5, w - 9, h - 9)
  }
  posterFont(ctx, small ? 16 : 19)
  ctx.fillStyle = css(INK)
  ctx.fillText(`×${pad.multiplier}`, x, y + 1)
}

/**
 * Pad worth badges under each deck, and directional chevrons on the screen
 * edge for pads out of frame. Distinct border treatments per tier ensure they
 * separate cleanly in greyscale as well as colour.
 */
export function drawPadLabels(frame: DescentFrame, state: DescentState, camera: WorldCamera): void {
  const { ctx } = frame
  const rect = usable(frame, 22)
  if (frame.sideControls) {
    rect.left += 110
    rect.right -= 110
  }
  const cx = frame.width / 2
  const cy = (rect.top + rect.bottom) / 2
  ctx.save()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const placed: { x: number; y: number }[] = []

  for (const pad of state.terrain.pads) {
    const centre = (pad.left + pad.right) / 2
    const colour = tierColour(pad.multiplier)
    toScreen(camera, centre, pad.y, point)
    const onScreen = point.x > 24 && point.x < frame.width - 24
      && point.y > frame.insetTop
      && (frame.sideControls
        ? point.y < frame.height - 14
        : point.y + 32 < frame.height - frame.insetBottom + 10)

    if (onScreen) {
      const y = frame.sideControls ? Math.min(point.y + 22, frame.height - 18) : point.y + 22
      padTag(ctx, point.x, y, pad, false)
      continue
    }

    const angle = Math.atan2(point.y - cy, point.x - cx)
    const edge = edgePoint(rect, cx, cy, angle)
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
    ctx.beginPath()
    ctx.moveTo(13, 0)
    ctx.lineTo(-6, -11)
    ctx.lineTo(-2, 0)
    ctx.lineTo(-6, 11)
    ctx.closePath()
    ctx.fillStyle = css(colour)
    ctx.fill()
    ctx.strokeStyle = css(INK)
    ctx.lineWidth = 2
    ctx.lineJoin = 'round'
    ctx.stroke()
    ctx.restore()

    padTag(ctx, edge.x - Math.cos(angle) * 34, edge.y - Math.sin(angle) * 34, pad, true)
  }
  ctx.restore()
}

/**
 * The pad legend shown below the cave while holding at the top on portrait screens.
 */
interface LegendCache {
  key: string
  canvas: HTMLCanvasElement
  width: number
  height: number
}

let legendCache: LegendCache | undefined
const LEGEND_H = 82

function legendSubtitle(pad: Pad, pips: 1 | 2 | 3): string {
  if (pad.multiplier >= 8) return 'CHASM'
  if (pad.multiplier >= 3) return pips === 3 ? 'FUEL CACHE' : 'OUTPOST'
  return pips === 3 ? 'DEPOT' : pips === 2 ? 'LOW DEPOT' : 'DRY DEPOT'
}

function getLegendStrip(frame: DescentFrame, state: DescentState): LegendCache {
  const tiers = [...state.terrain.pads].sort((a, b) => a.multiplier - b.multiplier)
  const gap = 12
  const cardH = LEGEND_H
  const cardW = Math.min(112, (frame.width - 36 - gap * 2) / 3)
  const totalW = Math.ceil(cardW * 3 + gap * 2 + 8)
  const totalH = cardH + 8
  const dpr = Math.min(typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1, 3)
  const sig = tiers.map((p) => `${p.multiplier}:${padFuelPips(p)}`).join(',')
  const key = `${totalW}x${totalH}@${dpr}:${sig}:${posterFontReady() ? 1 : 0}`
  if (legendCache && legendCache.key === key) return legendCache

  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.ceil(totalW * dpr))
  canvas.height = Math.max(1, Math.ceil(totalH * dpr))
  const lctx = canvas.getContext('2d')
  if (lctx) {
    lctx.scale(dpr, dpr)
    lctx.textAlign = 'center'
    lctx.textBaseline = 'middle'
    tiers.forEach((pad, i) => {
      const colour = tierColour(pad.multiplier)
      const pips = padFuelPips(pad)
      const x = 2 + i * (cardW + gap)
      const y = 2
      const mid = x + cardW / 2

      printTag(lctx, mid, y + cardH / 2, cardW, cardH, { shadow: colour, offset: 4, borderWidth: 2.5 })
      // A band of the tier's colour across the top ties the card to the glowing deck.
      lctx.fillStyle = css(colour)
      lctx.fillRect(x + 2.5, y + 2.5, cardW - 5, 30)
      lctx.fillStyle = css(INK)
      lctx.fillRect(x + 2.5, y + 32.5, cardW - 5, 2)

      posterFont(lctx, 28)
      lctx.fillStyle = css(INK)
      lctx.fillText(`×${pad.multiplier}`, mid, y + 18.5)

      posterFont(lctx, 15, 800)
      lctx.fillStyle = css(INK)
      lctx.fillText(legendSubtitle(pad, pips), mid, y + 49)

      posterFont(lctx, 13, 800)
      lctx.fillStyle = css(INK_SOFT)
      lctx.textAlign = 'right'
      lctx.fillText('FUEL', mid - 6, y + 69)
      lctx.textAlign = 'center'
      for (let p = 0; p < 3; p++) {
        lctx.beginPath()
        if (p < pips) {
          lctx.arc(mid + 6 + p * 12, y + 68.5, 4.8, 0, Math.PI * 2)
          lctx.fillStyle = css(AMBER)
          lctx.fill()
          lctx.strokeStyle = css(INK)
          lctx.lineWidth = 1.8
          lctx.stroke()
        } else {
          // An empty cell is a small dent, never a ring that reads as the letter O.
          lctx.arc(mid + 6 + p * 12, y + 68.5, 2.2, 0, Math.PI * 2)
          lctx.fillStyle = css(INK_SOFT, 0.55)
          lctx.fill()
        }
      }
    })
  }

  legendCache = { key, canvas, width: totalW, height: totalH }
  return legendCache
}

function drawPadLegend(
  frame: DescentFrame,
  state: DescentState,
  camera: WorldCamera,
  rect: { left: number; right: number; top: number; bottom: number },
): void {
  const { ctx } = frame
  const lowestPad = Math.max(...state.terrain.pads.map((p) => p.y))
  toScreen(camera, WORLD_WIDTH / 2, lowestPad, point)
  const cardH = LEGEND_H
  const minTop = point.y + 44
  const maxTop = rect.bottom - cardH - 2
  if (minTop > maxTop) return
  const top = Math.min(maxTop, Math.max(minTop, maxTop - 10))

  const strip = getLegendStrip(frame, state)
  const fade = clamp(frame.view.time * 2.2, 0, 1)
  ctx.save()
  ctx.globalAlpha = fade
  ctx.drawImage(strip.canvas, frame.width / 2 - strip.width / 2, top - 2, strip.width, strip.height)
  ctx.restore()
}

/**
 * Screen-space callouts, all printed as paper tags: the cave banner while
 * holding, the touchdown card with its speed and level meters, pickups, the
 * survey and dry-tank notices, the spare-drone notice and the braking coach.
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
  const short = frame.sideControls || frame.height < 460

  ctx.save()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'

  if (state.holding && state.phase === 'flying') {
    const portrait = frame.width < frame.height * 0.85
    const title = state.onSpare
      ? `SPARE DRONE · CAVE ${state.cavern + 1}`
      : `CAVE ${state.cavern + 1} · ${biomeName(state.terrain.biome)}`
    const prompt = touch ? 'TAP THRUST TO DROP' : 'PRESS ↑ OR CLICK TO DROP'

    let airY: number
    if (portrait) {
      // Above the cave roof, so the drone, the core and all three pads stay clear.
      airY = rect.top + 36
    } else {
      const highestPad = Math.min(...state.terrain.pads.map((pad) => pad.y))
      toScreen(camera, WORLD_WIDTH / 2, (state.ship.y + highestPad) / 2, point)
      airY = clamp(point.y, rect.top + 44, rect.bottom - 34)
    }

    const tagW = Math.min(frame.width - 40, small ? 292 : 340)
    const tagH = small ? 56 : 62
    printTag(ctx, cx, airY, tagW, tagH, {
      shadow: state.onSpare ? TOMATO : AMBER, offset: 4, borderWidth: 2.5,
    })
    tracking(ctx, 1.5)
    posterFont(ctx, small ? 14 : 16, 800)
    ctx.fillStyle = css(INK_SOFT)
    ctx.fillText(title, cx, airY - (small ? 12 : 13))
    tracking(ctx, 1)
    posterFont(ctx, small ? 23 : 26)
    ctx.fillStyle = css(INK)
    ctx.fillText(prompt, cx, airY + (small ? 10 : 12))
    tracking(ctx, 0)

    drawPadLegend(frame, state, camera, rect)
  }

  if (state.surveying && !state.holding && state.phase === 'flying') {
    printTag(ctx, cx, rect.top + 26, small ? 236 : 270, 34)
    tracking(ctx, 1)
    posterFont(ctx, small ? 19 : 21, 800)
    ctx.fillStyle = css(INK)
    ctx.fillText('SURVEY · TIME STOPPED', cx, rect.top + 27)
    tracking(ctx, 0)
  }

  if (state.phase === 'flying' && !state.holding && state.fuel <= 0) {
    const pulse = frame.reducedMotion ? 4 : 3 + Math.round((Math.sin(view.time * 7) + 1) * 1.5)
    printTag(ctx, cx, rect.top + 28, small ? 262 : 300, 36, { shadow: TOMATO, border: TOMATO, offset: pulse, borderWidth: 3 })
    posterFont(ctx, small ? 20 : 22)
    ctx.fillStyle = css(INK)
    ctx.fillText('TANKS DRY — GLIDE TO A PAD', cx, rect.top + 29)
  }

  if (state.phase === 'wrecked' && canDeploySpare(state) && view.wreckedFor > 0.3) {
    const y = rect.top + 40
    printTag(ctx, cx, y, small ? 252 : 290, 56, { shadow: TOMATO, offset: 4, borderWidth: 2.5 })
    tracking(ctx, 1.5)
    posterFont(ctx, small ? 14 : 16, 800)
    ctx.fillStyle = css(INK_SOFT)
    ctx.fillText('DRONE LOST', cx, y - 12)
    tracking(ctx, 1)
    posterFont(ctx, small ? 23 : 26)
    ctx.fillStyle = css(INK)
    ctx.fillText('SPARE ON ITS WAY', cx, y + 10)
    tracking(ctx, 0)
  }

  // Mid-flight survey core pickup popup.
  if (view.beaconPopup) {
    const bp = view.beaconPopup
    const t = bp.age / 1.5
    toScreen(camera, bp.x, bp.y - t * 2.4, point)
    const alpha = clamp(1 - Math.max(0, t - 0.55) / 0.45, 0, 1)
    ctx.save()
    ctx.globalAlpha = alpha
    const text = bp.fuel > 0.5
      ? `+${formatScore(bp.points)} · FUEL +${Math.round(bp.fuel)}`
      : `+${formatScore(bp.points)}`
    posterFont(ctx, small ? 18 : 20)
    const tw = Math.max(110, ctx.measureText(text).width + 26)
    printTag(ctx, point.x, point.y, tw, 30, { shadow: TIER_8 })
    ctx.fillStyle = css(INK)
    ctx.fillText(text, point.x, point.y + 1)
    ctx.restore()
  }

  const landing = state.lastLanding
  if (state.phase === 'landed' && landing) {
    const t = view.landedFor
    const pop = frame.reducedMotion ? 1 : 1 + Math.max(0, 0.24 - t) * 1.15
    const fadeOut = clamp((1.55 - t) / 0.28, 0, 1)
    const colour = landing.perfect ? APPROACH_GOOD : tierColour(landing.padMultiplier)

    // Keep the card clear of the landed hull and the pad flare.
    toScreen(camera, state.ship.x, state.ship.y, point)
    const cardW = small ? 264 : 300
    const cardH = small ? 170 : 182
    const above = short
      ? rect.top + cardH * 0.5 + 8
      : Math.max(rect.top + cardH * 0.5 + 8, Math.min(rect.top + cardH * 0.5 + 16, point.y - cardH * 0.5 - 52))
    // If the card would sit on the landed drone, print it on the rock below the deck instead.
    const below = point.y + 74 + cardH * 0.5
    const coversDrone = above + cardH * 0.5 > point.y - 40
    const fitsBelow = below + cardH * 0.5 < rect.bottom - 8
    const preferredY = !short && coversDrone && fitsBelow ? below : above
    const cardY = clamp(preferredY, rect.top + cardH * 0.5 + 8, rect.bottom - cardH * 0.5 - 8)
      - (frame.reducedMotion ? 0 : Math.min(t, 0.8) * 6)

    ctx.save()
    ctx.globalAlpha = fadeOut
    ctx.translate(cx, cardY)
    ctx.scale(pop, pop)
    drawTouchdownCard(ctx, landing, state.runMultiplier, cardW, cardH, colour, small)
    ctx.restore()
  }

  drawThrustCoach(frame, state, touch)

  // Subtle desktop mouse-drag steering reticle.
  if (!touch && view.mouseDrag.active && state.phase === 'flying') {
    const md = view.mouseDrag
    ctx.save()
    ctx.strokeStyle = css(md.hardBurn ? EXHAUST_HARD : LAMP, 0.45)
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.arc(md.anchorX, md.anchorY, 18, 0, Math.PI * 2)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(md.anchorX, md.anchorY)
    ctx.lineTo(md.curX, md.curY)
    ctx.stroke()
    ctx.fillStyle = css(md.steer !== 0 ? EXHAUST : LAMP, 0.75)
    ctx.beginPath()
    ctx.arc(md.curX, md.curY, 5, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }

  ctx.restore()
}

/**
 * The touchdown card: points, a one-line verdict, and two meters that show
 * where this landing's speed and lean fell against the PERFECT zone and the
 * pad's safe limit — so a firm landing says how much slower would have counted.
 */
function drawTouchdownCard(
  ctx: CanvasRenderingContext2D,
  landing: LandingResult,
  runMultiplier: number,
  cardW: number,
  cardH: number,
  colour: Rgb,
  small: boolean,
): void {
  printTag(ctx, 0, 0, cardW, cardH, { shadow: colour, offset: 6, borderWidth: 3 })
  const top = -cardH / 2

  const points = `+${formatScore(landing.points)}`
  posterFont(ctx, small ? 42 : 48)
  ctx.fillStyle = css(AMBER)
  ctx.fillText(points, 2.5, top + 32 + 2.5)
  ctx.fillStyle = css(INK)
  ctx.fillText(points, 0, top + 32)

  const verdict = landing.perfect
    ? `★ PERFECT · BONUS ×${runMultiplier}`
    : landing.softness > 0.6 ? 'SMOOTH TOUCHDOWN' : landing.softness > 0.3 ? 'FIRM LANDING' : 'HEAVY LANDING'
  tracking(ctx, 1.2)
  posterFont(ctx, small ? 18 : 20, 800)
  ctx.fillStyle = css(INK)
  ctx.fillText(verdict, 0, top + 66)
  tracking(ctx, 0)

  const left = -cardW / 2 + 16
  const width = cardW - 32
  drawMeter(ctx, 'SPEED', landing.speed, PERFECT_SPEED, landing.speedLimit, left, top + 94, width)
  drawMeter(ctx, 'LEVEL', landing.tilt, PERFECT_TILT, landing.tiltLimit, left, top + 118, width)

  const refuel = Math.round(landing.refuel)
  const fuelText = landing.onFumes
    ? `ON FUMES · FUEL +${refuel}`
    : refuel > 0 ? `FUEL +${refuel}` : 'TANK FULL'
  const fuelY = cardH / 2 - 22
  printTag(ctx, 0, fuelY, small ? 156 : 176, 26, { fill: AMBER, offset: 0 })
  posterFont(ctx, small ? 17 : 18, 800)
  ctx.fillStyle = css(INK)
  ctx.fillText(fuelText, 0, fuelY + 1)
}

/** One landing meter: a green PERFECT zone, the pad's safe range, and a marker. */
function drawMeter(
  ctx: CanvasRenderingContext2D,
  label: string,
  value: number,
  perfect: number,
  limit: number,
  left: number,
  y: number,
  width: number,
): void {
  const safe = Math.max(perfect * 1.5, limit)
  ctx.save()
  tracking(ctx, 1)
  posterFont(ctx, 14, 800)
  ctx.textAlign = 'left'
  ctx.fillStyle = css(INK_SOFT)
  ctx.fillText(label, left, y + 1)
  ctx.restore()

  const trackX = left + 54
  const trackW = width - 54
  const trackH = 12
  const zoneW = trackW * clamp(perfect / safe, 0, 1)
  ctx.fillStyle = css(PAPER_DEEP)
  ctx.fillRect(trackX, y - trackH / 2, trackW, trackH)
  ctx.fillStyle = css(APPROACH_GOOD)
  ctx.fillRect(trackX, y - trackH / 2, zoneW, trackH)
  ctx.strokeStyle = css(INK)
  ctx.lineWidth = 1.5
  ctx.strokeRect(trackX, y - trackH / 2, trackW, trackH)
  ctx.beginPath()
  ctx.moveTo(trackX + zoneW, y - trackH / 2)
  ctx.lineTo(trackX + zoneW, y + trackH / 2)
  ctx.stroke()
  if (zoneW > 14) {
    posterFont(ctx, 11)
    ctx.fillStyle = css(INK)
    ctx.fillText('★', trackX + zoneW / 2, y + 1)
  }

  const markerX = trackX + trackW * clamp(value / safe, 0, 1)
  ctx.fillStyle = css(INK)
  ctx.beginPath()
  ctx.moveTo(markerX - 6, y - trackH / 2 - 7)
  ctx.lineTo(markerX + 6, y - trackH / 2 - 7)
  ctx.lineTo(markerX, y - trackH / 2 + 1)
  ctx.closePath()
  ctx.fill()
  ctx.fillRect(markerX - 1.5, y - trackH / 2, 3, trackH)
}

/**
 * Teach the one move that matters, at the moment it matters: while the drone
 * waits at the top of an early cave, ring THRUST and say TAP; once it is falling
 * too fast with the engine off, ring it again and say HOLD. Fades out after the
 * pilot has landed twice.
 */
function drawThrustCoach(frame: DescentFrame, state: DescentState, touch: boolean): void {
  if (state.phase !== 'flying' || state.surveying) return
  const { ctx, view } = frame
  const ship = state.ship
  let mode: 'tap' | 'hold' | undefined
  if (state.holding) {
    if (state.cavern <= 1 || state.onSpare) mode = 'tap'
  } else if (state.landings < 2 && state.fuel > 0) {
    const speed = Math.hypot(ship.vx, ship.vy)
    const limit = safeSpeedFor(state.cavern, padAt(state.terrain, ship.x))
    if (ship.vy > 0.5 && speed > limit * 0.7 && ship.throttle < 0.25 && altitude(state) < 26) mode = 'hold'
  }
  if (!mode) return

  const accent = mode === 'hold' ? TOMATO : AMBER
  const pulse = frame.reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(view.time * (mode === 'hold' ? 9 : 5))
  const button = frame.thrustButton
  ctx.save()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  if (touch && button) {
    const radius = button.radius + 6 + pulse * 7
    ctx.beginPath()
    ctx.arc(button.x, button.y, radius, 0, Math.PI * 2)
    ctx.strokeStyle = css(INK, 0.9)
    ctx.lineWidth = 7
    ctx.stroke()
    ctx.strokeStyle = css(accent)
    ctx.lineWidth = 4
    ctx.stroke()

    const label = mode === 'hold' ? 'HOLD' : 'TAP'
    const tagX = button.x - button.radius - 40
    const tagY = button.y + 10
    printTag(ctx, tagX, tagY, 60, 32, { shadow: accent, offset: 3 })
    posterFont(ctx, 22)
    ctx.fillStyle = css(INK)
    ctx.fillText(label, tagX - 3, tagY + 1)
    ctx.beginPath()
    ctx.moveTo(tagX + 19, tagY - 6)
    ctx.lineTo(tagX + 26, tagY)
    ctx.lineTo(tagX + 19, tagY + 6)
    ctx.closePath()
    ctx.fill()
  } else if (mode === 'hold') {
    const rect = usable(frame, 0)
    const y = rect.top + 72
    printTag(ctx, frame.width / 2, y, 230, 34, { shadow: accent, offset: 3 + Math.round(pulse * 2) })
    posterFont(ctx, 21)
    ctx.fillStyle = css(INK)
    ctx.fillText('HOLD ↑ TO BRAKE', frame.width / 2, y + 1)
  }
  ctx.restore()
}

export function drawImpact(frame: DescentFrame, state: DescentState): void {
  const { ctx, view } = frame
  if (state.phase === 'wrecked' || state.phase === 'stranded') {
    const t = clamp(view.wreckedFor / 1.3, 0, 1)
    if (state.phase === 'wrecked' && !frame.reducedMotion) {
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      ctx.fillStyle = css(EXHAUST_HARD, Math.max(0, 1 - t * 2.2) * 0.32)
      ctx.fillRect(0, 0, frame.width, frame.height)
      ctx.restore()
    }
    ctx.fillStyle = `rgba(4,3,6,${t * 0.45})`
    ctx.fillRect(0, 0, frame.width, frame.height)
  } else if (!frame.reducedMotion) {
    if (view.landFlash > 0.001) {
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      ctx.fillStyle = css(LAMP, view.landFlash * view.landFlash * 0.1)
      ctx.fillRect(0, 0, frame.width, frame.height)
      ctx.restore()
    }
    if (view.scrapeFlash > 0.001) {
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      ctx.fillStyle = css(EXHAUST, view.scrapeFlash * 0.08)
      ctx.fillRect(0, 0, frame.width, frame.height)
      ctx.restore()
    }
  }
}

/** The cut to black between caves, over everything including the callouts. */
export function drawFade(frame: DescentFrame): void {
  const { ctx, view } = frame
  if (view.fade > 0.001) {
    ctx.fillStyle = `rgba(3,3,6,${view.fade})`
    ctx.fillRect(0, 0, frame.width, frame.height)
  }
}
