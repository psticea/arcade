import { clamp, formatScore } from '../../../lib/math.ts'
import {
  FUEL_CAPACITY,
  WORLD_WIDTH,
  biomeName,
  padFuelPips,
  type DescentState,
  type Pad,
} from '../simulation.ts'
import {
  APPROACH_BAD,
  APPROACH_FAIR,
  APPROACH_GOOD,
  EXHAUST,
  EXHAUST_HARD,
  LAMP,
  TIER_8,
  css,
  shade,
  tierColour,
} from './palette.ts'
import { toScreen, type DescentFrame, type WorldCamera } from './frame.ts'
import { stampGlow } from './sprites.ts'

/**
 * Everything between the camera and the rock: dust, cached haze & vignette,
 * greyscale-safe pad labels, high-contrast touchdown celebration card, pickup
 * popups, and desktop mouse-drag reticle.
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
  ctx.font = `700 15px ${DISPLAY_FONT}`
  const placed: { x: number; y: number }[] = []

  for (const pad of state.terrain.pads) {
    const centre = (pad.left + pad.right) / 2
    const colour = tierColour(pad.multiplier)
    const label = `×${pad.multiplier}`
    toScreen(camera, centre, pad.y, point)
    const onScreen = point.x > 24 && point.x < frame.width - 24
      && point.y > frame.insetTop
      && (frame.sideControls
        ? point.y < frame.height - 14
        : point.y + 32 < frame.height - frame.insetBottom + 10)

    if (onScreen) {
      const y = frame.sideControls ? Math.min(point.y + 20, frame.height - 18) : point.y + 20
      const w = pad.multiplier >= 8 ? 50 : 46
      ctx.fillStyle = 'rgba(10,13,22,0.84)'
      pill(ctx, point.x, y, w, 24)
      ctx.fill()
      ctx.strokeStyle = css(colour, 0.85)
      ctx.lineWidth = pad.multiplier >= 8 ? 1.8 : 1.1
      ctx.stroke()
      if (pad.multiplier >= 8) {
        // Double outer accent ring marks the x8 crown pad even in greyscale.
        ctx.strokeStyle = css(LAMP, 0.5)
        ctx.lineWidth = 0.8
        pill(ctx, point.x, y, w + 5, 29)
        ctx.stroke()
      }
      ctx.fillStyle = css(colour)
      ctx.fillText(label, point.x, y + 0.5)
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
    ctx.fillStyle = css(colour, 0.94)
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
    ctx.fillStyle = 'rgba(10,13,22,0.82)'
    pill(ctx, lx, ly, 44, 22)
    ctx.fill()
    ctx.strokeStyle = css(colour, 0.6)
    ctx.lineWidth = 1
    ctx.stroke()
    ctx.fillStyle = css(colour)
    ctx.fillText(label, lx, ly + 0.5)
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

function legendSubtitle(pad: Pad, pips: 1 | 2 | 3): string {
  if (pad.multiplier >= 8) return 'CHASM'
  if (pad.multiplier >= 3) return pips === 3 ? 'FUEL CACHE' : 'OUTPOST'
  return pips === 3 ? 'DEPOT' : pips === 2 ? 'LOW DEPOT' : 'DRY DEPOT'
}

function getLegendStrip(frame: DescentFrame, state: DescentState): LegendCache {
  const tiers = [...state.terrain.pads].sort((a, b) => a.multiplier - b.multiplier)
  const gap = 10
  const cardH = 80
  const cardW = Math.min(118, (frame.width - 32 - gap * 2) / 3)
  const totalW = Math.ceil(cardW * 3 + gap * 2 + 4)
  const totalH = cardH + 4
  const dpr = Math.min(typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1, 3)
  const sig = tiers.map((p) => `${p.multiplier}:${padFuelPips(p)}`).join(',')
  const key = `${totalW}x${totalH}@${dpr}:${sig}`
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

      lctx.beginPath()
      lctx.roundRect(x, y, cardW, cardH, 10)
      lctx.fillStyle = 'rgba(10,13,24,0.86)'
      lctx.fill()
      lctx.strokeStyle = css(colour, pips === 3 || pad.multiplier >= 8 ? 0.85 : 0.56)
      lctx.lineWidth = pips === 3 || pad.multiplier >= 8 ? 1.5 : 1
      lctx.stroke()

      lctx.fillStyle = css(colour)
      lctx.font = `900 22px ${DISPLAY_FONT}`
      lctx.fillText(`×${pad.multiplier}`, mid, y + 23)

      lctx.font = `700 10px ${DISPLAY_FONT}`
      lctx.fillStyle = pips === 3 ? css(EXHAUST, 0.95) : css(LAMP, 0.72)
      lctx.fillText(legendSubtitle(pad, pips), mid, y + 45)

      lctx.fillStyle = css(LAMP, 0.65)
      lctx.textAlign = 'right'
      lctx.fillText('FUEL', mid - 4, y + 65)
      lctx.textAlign = 'center'
      for (let p = 0; p < 3; p++) {
        lctx.beginPath()
        lctx.arc(mid + 9 + p * 10, y + 64.5, 3.3, 0, Math.PI * 2)
        lctx.fillStyle = p < pips
          ? css(pips >= 2 ? EXHAUST : APPROACH_FAIR, pips === 3 ? 1 : pips === 2 ? 0.85 : 0.45)
          : 'rgba(255,255,255,0.14)'
        lctx.fill()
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
  const cardH = 80
  const minTop = point.y + 34
  const maxTop = rect.bottom - cardH - 8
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
 * Screen-space callouts: cavern & biome banner while holding, high-contrast
 * touchdown celebration plate, mid-flight beacon pickup popup, and mouse reticle.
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
    const title = `CAVERN ${state.cavern + 1} · ${biomeName(state.terrain.biome)}`
    const prompt = touch ? 'PRESS THRUST TO DROP' : 'PRESS ↑ OR CLICK TO DROP'

    let airY: number
    if (portrait) {
      // On portrait, tuck the banner cleanly above the cave roof so the entire
      // cavern interior (drone, beacon, sun shafts and all 3 pads) is unobstructed.
      airY = rect.top + 32
    } else {
      const highestPad = Math.min(...state.terrain.pads.map((pad) => pad.y))
      toScreen(camera, WORLD_WIDTH / 2, (state.ship.y + highestPad) / 2, point)
      airY = clamp(point.y, rect.top + 44, rect.bottom - 34)
    }

    const pillW = Math.min(frame.width - 24, small ? 286 : 340)
    const pillH = small ? 48 : 56
    ctx.fillStyle = 'rgba(10,14,24,0.82)'
    ctx.beginPath()
    ctx.roundRect(cx - pillW / 2, airY - pillH / 2, pillW, pillH, 12)
    ctx.fill()
    ctx.strokeStyle = css(frame.palette.accent, 0.48)
    ctx.lineWidth = 1
    ctx.stroke()

    ctx.font = `700 ${small ? 11 : 13}px ${DISPLAY_FONT}`
    ctx.fillStyle = css(frame.palette.accent, 0.94)
    ctx.fillText(title, cx, airY - (small ? 10 : 12))

    const pulse = 0.75 + Math.sin(view.time * 3.4) * 0.22
    ctx.font = `700 ${small ? 13 : 15}px ${DISPLAY_FONT}`
    ctx.fillStyle = css(LAMP, pulse)
    ctx.fillText(prompt, cx, airY + (small ? 10 : 12))

    drawPadLegend(frame, state, camera, rect)
  }

  if (state.surveying && !state.holding && state.phase === 'flying') {
    ctx.fillStyle = 'rgba(10,14,24,0.78)'
    pill(ctx, cx, rect.top + 24, 210, 26)
    ctx.fill()
    ctx.font = `700 ${small ? 11 : 13}px ${DISPLAY_FONT}`
    ctx.fillStyle = css(LAMP, 0.9)
    ctx.fillText('SURVEY · TIME STOPPED', cx, rect.top + 24.5)
  }

  if (state.phase === 'flying' && !state.holding && state.fuel <= 0) {
    const pulse = 0.65 + Math.sin(view.time * 7) * 0.35
    ctx.fillStyle = 'rgba(24,8,12,0.82)'
    pill(ctx, cx, rect.top + 28, small ? 250 : 290, 28)
    ctx.fill()
    ctx.strokeStyle = css(APPROACH_BAD, pulse)
    ctx.lineWidth = 1.2
    ctx.stroke()
    ctx.font = `700 ${small ? 12 : 14}px ${DISPLAY_FONT}`
    ctx.fillStyle = css(APPROACH_BAD, pulse)
    ctx.fillText('TANKS DRY — GLIDE TO A PAD', cx, rect.top + 28.5)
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
      ? `+${formatScore(bp.points)} · +${Math.round(bp.fuel)} FUEL`
      : `+${formatScore(bp.points)}`
    ctx.font = `700 ${small ? 12 : 14}px ${DISPLAY_FONT}`
    const tw = Math.max(130, ctx.measureText(text).width + 22)
    ctx.fillStyle = 'rgba(10,14,24,0.84)'
    pill(ctx, point.x, point.y, tw, 24)
    ctx.fill()
    ctx.strokeStyle = css(TIER_8, 0.85)
    ctx.lineWidth = 1.2
    ctx.stroke()
    ctx.fillStyle = css(TIER_8)
    ctx.fillText(text, point.x, point.y + 0.5)
    ctx.restore()
  }

  // --- High-contrast Touchdown Celebration Card -------------------------------
  const landing = state.lastLanding
  if (state.phase === 'landed' && landing) {
    const t = view.landedFor
    const pop = 1 + Math.max(0, 0.24 - t) * 1.15
    const fadeOut = clamp((1.55 - t) / 0.28, 0, 1)
    const colour = landing.perfect ? APPROACH_GOOD : tierColour(landing.padMultiplier)

    // Keep the card well above the landed hull & pad flare so text is never washed out.
    toScreen(camera, state.ship.x, state.ship.y, point)
    const cardW = small ? 248 : 300
    const cardH = small ? 108 : 122
    const preferredY = short
      ? rect.top + cardH * 0.5 + 8
      : Math.min(rect.top + cardH * 0.5 + 16, point.y - cardH * 0.5 - 52)
    const cardY = clamp(preferredY, rect.top + cardH * 0.5 + 8, rect.bottom - cardH * 0.5 - 12) - Math.min(t, 0.8) * 6

    ctx.save()
    ctx.globalAlpha = fadeOut
    ctx.translate(cx, cardY)
    ctx.scale(pop, pop)

    // Deep glass plate guarantees >10:1 contrast against any pad flare or flash.
    ctx.fillStyle = 'rgba(9,12,22,0.9)'
    ctx.beginPath()
    ctx.roundRect(-cardW / 2, -cardH / 2, cardW, cardH, 14)
    ctx.fill()
    ctx.strokeStyle = css(colour, 0.92)
    ctx.lineWidth = landing.perfect ? 2.2 : 1.5
    ctx.stroke()

    if (landing.perfect) {
      ctx.strokeStyle = css(TIER_8, 0.55)
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.roundRect(-cardW / 2 - 4, -cardH / 2 - 4, cardW + 8, cardH + 8, 17)
      ctx.stroke()
    }

    // Score headline.
    ctx.font = `900 ${small ? 30 : 38}px ${DISPLAY_FONT}`
    ctx.fillStyle = 'rgba(0,0,0,0.65)'
    ctx.fillText(`+${formatScore(landing.points)}`, 1.5, -cardH * 0.18 + 2)
    ctx.fillStyle = css(tierColour(landing.padMultiplier))
    ctx.fillText(`+${formatScore(landing.points)}`, 0, -cardH * 0.18)

    // Quality badge.
    const quality = landing.perfect
      ? `★ PERFECT · RUN ×${state.runMultiplier}`
      : landing.softness > 0.6 ? 'SMOOTH TOUCHDOWN' : landing.softness > 0.3 ? 'FIRM LANDING' : 'HEAVY LANDING'
    const qualityColour = landing.perfect ? APPROACH_GOOD : landing.softness > 0.3 ? LAMP : APPROACH_FAIR
    ctx.font = `700 ${small ? 12 : 14}px ${DISPLAY_FONT}`
    ctx.fillStyle = css(qualityColour)
    ctx.fillText(quality, 0, cardH * 0.11)

    // High-contrast Fuel pill — completely immune to bloom washout!
    const refuelInt = Math.round(landing.refuel)
    const fuelText = landing.onFumes
      ? `ON FUMES · FUEL +${refuelInt}`
      : refuelInt > 0 ? `FUEL +${refuelInt}` : 'TANK FULL'
    const fuelPillW = small ? 168 : 196
    const fuelY = cardH * 0.34
    ctx.fillStyle = 'rgba(255,182,86,0.16)'
    pill(ctx, 0, fuelY, fuelPillW, 22)
    ctx.fill()
    ctx.strokeStyle = css(EXHAUST, 0.72)
    ctx.lineWidth = 1
    ctx.stroke()
    ctx.font = `700 ${small ? 11 : 12}px ${DISPLAY_FONT}`
    ctx.fillStyle = css(EXHAUST)
    ctx.fillText(fuelText, 0, fuelY + 0.5)

    ctx.restore()
  }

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

  if (view.fade > 0.001) {
    ctx.fillStyle = `rgba(3,3,6,${view.fade})`
    ctx.fillRect(0, 0, frame.width, frame.height)
  }
}
