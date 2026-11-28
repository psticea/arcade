import {
  TERRAIN_STEP,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  type Terrain,
} from '../simulation.ts'
import { hash2, hash3, fbm2 } from '../../../lib/noise.ts'
import { css, shade, LAMP, EXHAUST, APPROACH_GOOD, TIER_8, type Rgb } from './palette.ts'
import type { DescentFrame } from './frame.ts'
import { stampGlow } from './sprites.ts'

/**
 * The cave.
 *
 * Static rock geometry — floor, roof, side walls, sedimentary strata, grain,
 * depth shading, ink contour and biome geology (moss, crystals, glowing
 * mushrooms, magma veins) — is baked once per cavern into an offscreen canvas.
 * That cuts per-frame terrain rasterization from ~30 clipped polygon passes to
 * a single blit, while letting each biome carry rich, painterly detail.
 *
 * Live elements — sunlit god-rays, drifting spores, thermal updrafts, floating
 * survey cores, mineral seam glow and the lamp-reactive rock rim — animate on
 * top each frame.
 */

const BEDDING = 2.6
const BEDDING_BANDS = 7
const PARALLAX_STEP = 1.8

// Tighter bake padding lets us bake at 22 px/world-unit on 3x phones without
// bloating texture memory; drawCavern seamlessly fills rockDark outside bounds.
const BAKE_PAD_X = 12
const BAKE_PAD_TOP = 16
const BAKE_PAD_BOTTOM = 20
const BAKE_LEFT = -BAKE_PAD_X
const BAKE_TOP = -BAKE_PAD_TOP
const BAKE_W = WORLD_WIDTH + BAKE_PAD_X * 2
const BAKE_H = WORLD_HEIGHT + BAKE_PAD_TOP + BAKE_PAD_BOTTOM

export interface CavernArt {
  layers: ParallaxLayer[]
  bakedFor: Terrain | undefined
  bakedCoarse: boolean
  bakedCanvas: HTMLCanvasElement | undefined
}

interface ParallaxLayer {
  offset: number
  depth: number
  amplitude: number
  floor: Map<number, number>
  roof: Map<number, number>
}

export function createCavernArt(): CavernArt {
  return {
    layers: [
      { offset: 137.4, depth: 0.34, amplitude: 1.45, floor: new Map(), roof: new Map() },
      { offset: 61.9, depth: 0.58, amplitude: 1.15, floor: new Map(), roof: new Map() },
    ],
    bakedFor: undefined,
    bakedCoarse: false,
    bakedCanvas: undefined,
  }
}

function parallaxWobble(layer: ParallaxLayer, k: number, roof: boolean): number {
  const cache = roof ? layer.roof : layer.floor
  let value = cache.get(k)
  if (value === undefined) {
    const x = k * PARALLAX_STEP
    value = roof
      ? fbm2(x * 0.07 + layer.offset * 1.7, 90 + layer.offset * 0.2, 2) - 0.5
      : fbm2(x * 0.06 + layer.offset, layer.offset * 0.4, 2) - 0.5
    cache.set(k, value)
  }
  return value
}

function sampleFloor(terrain: Terrain, x: number): number {
  const raw = x / TERRAIN_STEP
  const index = Math.max(0, Math.min(terrain.heights.length - 1, Math.round(raw)))
  return terrain.heights[index] ?? WORLD_HEIGHT
}

function sampleRoof(terrain: Terrain, x: number): number {
  const raw = x / TERRAIN_STEP
  const index = Math.max(0, Math.min(terrain.ceilings.length - 1, Math.round(raw)))
  return terrain.ceilings[index] ?? 0
}

/**
 * Distant subterranean vistas behind the playfield: painted depth backdrop,
 * distant rock ridges, natural cathedral pillars, and biome light shafts.
 */
export function drawParallax(frame: DescentFrame, art: CavernArt, terrain: Terrain): void {
  const { ctx, palette } = frame

  // Painted subterranean air gradient behind the cave.
  const air = ctx.createLinearGradient(0, -10, 0, WORLD_HEIGHT + 10)
  air.addColorStop(0, css(palette.skyTop))
  air.addColorStop(0.55, css(palette.skyBottom))
  air.addColorStop(1, css(palette.rockDark))
  ctx.fillStyle = air
  ctx.fillRect(
    frame.viewLeft - 4,
    frame.viewTop - 4,
    frame.viewRight - frame.viewLeft + 8,
    frame.viewBottom - frame.viewTop + 8,
  )

  const first = Math.floor((frame.viewLeft - 10) / PARALLAX_STEP)
  const last = Math.ceil((frame.viewRight + 10) / PARALLAX_STEP)

  for (let li = 0; li < art.layers.length; li++) {
    const layer = art.layers[li]!
    const drift = (1 - layer.depth) * 14

    // Distant stone columns / natural pillars give vast subterranean scale.
    if (li === 0) {
      ctx.fillStyle = shade(palette.haze, -0.34)
      for (let col = 6; col < WORLD_WIDTH - 4; col += 15) {
        const h = hash2(col, 29)
        if (h < 0.25) continue
        const px = col + (h - 0.5) * 4
        const pw = 1.6 + hash2(col, 31) * 2.4
        ctx.beginPath()
        ctx.moveTo(px - pw * 0.7, -12)
        ctx.quadraticCurveTo(px - pw * 0.35, WORLD_HEIGHT * 0.45, px - pw * 0.85, WORLD_HEIGHT + 12)
        ctx.lineTo(px + pw * 0.85, WORLD_HEIGHT + 12)
        ctx.quadraticCurveTo(px + pw * 0.35, WORLD_HEIGHT * 0.45, px + pw * 0.7, -12)
        ctx.closePath()
        ctx.fill()
      }
    }

    ctx.beginPath()
    ctx.moveTo(first * PARALLAX_STEP, WORLD_HEIGHT + 100)
    for (let k = first; k <= last; k++) {
      const x = k * PARALLAX_STEP
      const base = sampleFloor(terrain, x + drift)
      const wobble = parallaxWobble(layer, k, false) * 8 * layer.amplitude
      ctx.lineTo(x, base + wobble * 0.55 - 4.5 * (1 - layer.depth))
    }
    ctx.lineTo(last * PARALLAX_STEP, WORLD_HEIGHT + 100)
    ctx.closePath()
    ctx.fillStyle = shade(palette.haze, -0.28 + layer.depth * 0.36)
    ctx.fill()

    ctx.beginPath()
    ctx.moveTo(first * PARALLAX_STEP, -100)
    for (let k = first; k <= last; k++) {
      const x = k * PARALLAX_STEP
      const base = sampleRoof(terrain, x + drift)
      const wobble = parallaxWobble(layer, k, true) * 6.5 * layer.amplitude
      ctx.lineTo(x, base + wobble * 0.55 + 3 * (1 - layer.depth))
    }
    ctx.lineTo(last * PARALLAX_STEP, -100)
    ctx.closePath()
    ctx.fillStyle = shade(palette.haze, -0.32 + layer.depth * 0.34)
    ctx.fill()
  }

  // Atmospheric light shafts for every biome so deep vaults glow warmly instead of reading near-black.
  drawBiomeShafts(frame, terrain)
}

function drawBiomeShafts(frame: DescentFrame, terrain: Terrain): void {
  const { ctx, light, palette, view } = frame
  const shafts = [
    { x: 18, w: 7, slant: 5 },
    { x: 41, w: 11, slant: 6 },
    { x: 64, w: 6.5, slant: 5 },
  ]
  const isMagma = terrain.biome === 'magma'
  const sceneAlpha = frame.coarse
    ? 0
    : terrain.biome === 'grotto' ? 0.17 : terrain.biome === 'hollow' ? 0.14 : 0.13
  const lightAlpha = terrain.biome === 'grotto' ? 0.32 : 0.24

  if (sceneAlpha > 0) ctx.save()
  if (sceneAlpha > 0) ctx.globalCompositeOperation = 'lighter'
  for (let i = 0; i < shafts.length; i++) {
    const s = shafts[i]!
    const sway = frame.reducedMotion ? 0 : Math.sin(view.time * 0.45 + i * 2.1) * 0.7
    const topY = sampleRoof(terrain, s.x) - 0.4
    const botY = WORLD_HEIGHT - 2

    if (sceneAlpha > 0) {
      const grad = isMagma
        ? ctx.createLinearGradient(s.x + s.slant, botY, s.x, topY)
        : ctx.createLinearGradient(s.x, topY, s.x + s.slant, botY)
      grad.addColorStop(0, css(palette.accent, sceneAlpha))
      grad.addColorStop(0.55, css(palette.accent, sceneAlpha * 0.4))
      grad.addColorStop(1, css(palette.accent, 0))
      ctx.fillStyle = grad
      ctx.beginPath()
      ctx.moveTo(s.x - s.w * 0.42 + sway, topY)
      ctx.lineTo(s.x + s.w * 0.42 + sway, topY)
      ctx.lineTo(s.x + s.slant + s.w * 0.8 + sway, botY)
      ctx.lineTo(s.x + s.slant - s.w * 0.8 + sway, botY)
      ctx.closePath()
      ctx.fill()
    }

    const lGrad = isMagma
      ? light.createLinearGradient(s.x + s.slant, botY, s.x, topY)
      : light.createLinearGradient(s.x, topY, s.x + s.slant, botY)
    lGrad.addColorStop(0, css(palette.accent, lightAlpha))
    lGrad.addColorStop(0.7, css(palette.accent, lightAlpha * 0.38))
    lGrad.addColorStop(1, css(palette.accent, 0))
    light.fillStyle = lGrad
    light.beginPath()
    light.moveTo(s.x - s.w * 0.48 + sway, topY)
    light.lineTo(s.x + s.w * 0.48 + sway, topY)
    light.lineTo(s.x + s.slant + s.w * 0.85 + sway, botY)
    light.lineTo(s.x + s.slant - s.w * 0.85 + sway, botY)
    light.closePath()
    light.fill()
  }
  if (sceneAlpha > 0) ctx.restore()
}

/**
 * Draw the cavern rock (one cached blit) plus crisp vector silhouette on close-ups
 * and dynamic lamp-reactive rim & seams.
 */
export function drawCavern(frame: DescentFrame, art: CavernArt, terrain: Terrain): void {
  if (art.bakedFor !== terrain || art.bakedCoarse !== frame.coarse || !art.bakedCanvas) {
    art.bakedCanvas = bakeCavern(terrain, frame.palette, frame.coarse)
    art.bakedFor = terrain
    art.bakedCoarse = frame.coarse
  }
  const { ctx, palette } = frame
  ctx.drawImage(art.bakedCanvas, BAKE_LEFT, BAKE_TOP, BAKE_W, BAKE_H)

  // Seamless dark rock continuation beyond the baked canvas bounds for tall viewports.
  const bakeBottom = BAKE_TOP + BAKE_H
  if (frame.viewBottom > bakeBottom - 1) {
    ctx.fillStyle = css(palette.rockDark)
    ctx.fillRect(
      frame.viewLeft - 4,
      bakeBottom - 0.5,
      frame.viewRight - frame.viewLeft + 8,
      frame.viewBottom - bakeBottom + 8,
    )
  }
  if (frame.viewTop < BAKE_TOP + 1) {
    ctx.fillStyle = css(palette.rockDark)
    ctx.fillRect(
      frame.viewLeft - 4,
      frame.viewTop - 4,
      frame.viewRight - frame.viewLeft + 8,
      BAKE_TOP - frame.viewTop + 5,
    )
  }

  // On close-up approaches, draw a crisp live vector ink contour so the rock
  // edge stays razor-sharp at 3x DPR while the painted strata remain a single blit.
  if (frame.scale > 10) {
    drawCrispContour(frame, terrain.heights)
    drawCrispContour(frame, terrain.ceilings)
  }

  drawLiveSeams(frame, terrain, false)
  drawLiveSeams(frame, terrain, true)
  drawArris(frame, terrain.heights, -1)
  drawArris(frame, terrain.ceilings, 1)
}

function drawCrispContour(frame: DescentFrame, profile: number[]): void {
  const { ctx, palette } = frame
  const from = Math.max(0, Math.floor((frame.viewLeft - 2) / TERRAIN_STEP))
  const to = Math.min(profile.length - 1, Math.ceil((frame.viewRight + 2) / TERRAIN_STEP))
  ctx.beginPath()
  for (let i = from; i <= to; i++) {
    const x = i * TERRAIN_STEP
    const y = profile[i] ?? 0
    if (i === from) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  }
  ctx.strokeStyle = shade(palette.rockDark, -0.45, 0.82)
  ctx.lineWidth = Math.max(0.14, 1.8 / frame.scale)
  ctx.lineJoin = 'round'
  ctx.stroke()
}

/**
 * Bake the static rock mass, sedimentary bedding, rock grain, depth shading,
 * crisp ink edges, and biome-specific geological art once per cavern.
 */
function bakeCavern(
  terrain: Terrain,
  palette: DescentFrame['palette'],
  _coarse: boolean,
): HTMLCanvasElement {
  // 16 px/world-unit (+78% texels vs 12) paired with live vector ink contours on
  // close-ups keeps 3x phone rock crisp while staying inside the frame budget.
  const pxPerUnit = 16
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(BAKE_W * pxPerUnit)
  canvas.height = Math.ceil(BAKE_H * pxPerUnit)
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas

  ctx.save()
  ctx.scale(pxPerUnit, pxPerUnit)
  ctx.translate(-BAKE_LEFT, -BAKE_TOP)

  bakeMass(ctx, terrain, palette, false)
  bakeMass(ctx, terrain, palette, true)
  bakeWalls(ctx, terrain, palette)
  bakeBiomeFeatures(ctx, terrain, palette)

  ctx.restore()
  return canvas
}

function bakeMass(
  ctx: CanvasRenderingContext2D,
  terrain: Terrain,
  palette: DescentFrame['palette'],
  roof: boolean,
): void {
  const profile = roof ? terrain.ceilings : terrain.heights
  const direction = roof ? -1 : 1
  const capY = roof ? BAKE_TOP - 4 : BAKE_TOP + BAKE_H + 4

  const buildPath = () => {
    ctx.beginPath()
    ctx.moveTo(BAKE_LEFT, capY)
    ctx.lineTo(BAKE_LEFT, profile[0] ?? (roof ? 0 : WORLD_HEIGHT))
    for (let i = 0; i < profile.length; i++) {
      ctx.lineTo(i * TERRAIN_STEP, profile[i] ?? (roof ? 0 : WORLD_HEIGHT))
    }
    ctx.lineTo(BAKE_LEFT + BAKE_W, profile[profile.length - 1] ?? (roof ? 0 : WORLD_HEIGHT))
    ctx.lineTo(BAKE_LEFT + BAKE_W, capY)
    ctx.closePath()
  }

  buildPath()
  const body = ctx.createLinearGradient(0, roof ? BAKE_TOP : WORLD_HEIGHT + 16, 0, roof ? 18 : 16)
  body.addColorStop(0, css(palette.rockDark))
  body.addColorStop(0.55, shade(palette.rock, -0.45))
  body.addColorStop(1, shade(palette.rock, -0.18))
  ctx.fillStyle = body
  ctx.fill()

  ctx.save()
  ctx.clip()

  // Sedimentary bedding bands (computed once during bake!).
  const drifts = Array.from({ length: BEDDING_BANDS + 1 }, (_, band) => {
    const row = new Float32Array(profile.length)
    for (let i = 0; i < row.length; i++) {
      const x = i * TERRAIN_STEP
      row[i] = (fbm2(x * 0.028 + band * 12.7, band * 3.1, 2) - 0.5) * BEDDING * 1.8
    }
    return row
  })
  const offsetAt = (i: number, band: number) =>
    (profile[i] ?? 0) + direction * (band * BEDDING * (0.75 + band * 0.1) + (drifts[band]?.[i] ?? 0))

  for (let band = 0; band < BEDDING_BANDS; band++) {
    const tone = hash2(band, roof ? 1 : 0)
    ctx.beginPath()
    for (let i = 0; i < profile.length; i += 2) ctx.lineTo(i * TERRAIN_STEP, offsetAt(i, band))
    for (let i = profile.length - 1; i >= 0; i -= 2) ctx.lineTo(i * TERRAIN_STEP, offsetAt(i, band + 1))
    ctx.closePath()
    ctx.fillStyle = tone > 0.5
      ? shade(palette.rock, -0.42, 0.45)
      : shade(palette.rockDark, 0.15, 0.52)
    ctx.fill()

    ctx.beginPath()
    for (let i = 0; i < profile.length; i += 2) ctx.lineTo(i * TERRAIN_STEP, offsetAt(i, band))
    ctx.strokeStyle = css(palette.rockDark, 0.65)
    ctx.lineWidth = 0.12
    ctx.stroke()
  }

  // Rock grain pattern.
  drawGrainTo(ctx, roof ? 41 : 0, BAKE_LEFT, BAKE_TOP, BAKE_W, BAKE_H)

  // Depth shadow receding into rock bulk.
  ctx.fillStyle = css(palette.rockDark, 0.28)
  for (const depth of [2.2, 5.2, 9.5]) {
    ctx.beginPath()
    ctx.moveTo(0, capY)
    for (let i = 0; i < profile.length; i += 2) {
      ctx.lineTo(i * TERRAIN_STEP, (profile[i] ?? 0) + direction * depth)
    }
    ctx.lineTo(WORLD_WIDTH, capY)
    ctx.closePath()
    ctx.fill()
  }

  // Soft warm sunlit / ambient top bevel inside the rock skin.
  ctx.beginPath()
  for (let i = 0; i < profile.length; i++) {
    const x = i * TERRAIN_STEP
    const y = (profile[i] ?? 0) + direction * 0.32
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  }
  ctx.strokeStyle = css(palette.rim, 0.26)
  ctx.lineWidth = 0.65
  ctx.lineJoin = 'round'
  ctx.stroke()

  ctx.restore()

  // Crisp painterly ink outline grounding the rock silhouette cleanly.
  ctx.beginPath()
  for (let i = 0; i < profile.length; i++) {
    const x = i * TERRAIN_STEP
    const y = profile[i] ?? 0
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  }
  ctx.strokeStyle = shade(palette.rockDark, -0.45, 0.85)
  ctx.lineWidth = 0.26
  ctx.lineJoin = 'round'
  ctx.stroke()

  // Subtle base rim so the cave contour always reads cleanly even away from the lamp.
  ctx.strokeStyle = css(palette.rim, 0.34)
  ctx.lineWidth = 0.13
  ctx.stroke()
}

function bakeWalls(
  ctx: CanvasRenderingContext2D,
  terrain: Terrain,
  palette: DescentFrame['palette'],
): void {
  const last = terrain.heights.length - 1
  const sides: [number, number, number, number][] = [
    [0, -1, terrain.ceilings[0] ?? 0, terrain.heights[0] ?? WORLD_HEIGHT],
    [WORLD_WIDTH, 1, terrain.ceilings[last] ?? 0, terrain.heights[last] ?? WORLD_HEIGHT],
  ]
  for (const [x, dir, roof, floor] of sides) {
    const left = dir < 0 ? BAKE_LEFT : x
    const width = dir < 0 ? -BAKE_LEFT : BAKE_LEFT + BAKE_W - x
    const grad = ctx.createLinearGradient(x, 0, x + dir * 14, 0)
    grad.addColorStop(0, shade(palette.rock, -0.38))
    grad.addColorStop(1, css(palette.rockDark))
    ctx.fillStyle = grad
    ctx.fillRect(left, BAKE_TOP, width, BAKE_H)

    ctx.save()
    ctx.beginPath()
    ctx.rect(left, BAKE_TOP, width, BAKE_H)
    ctx.clip()
    drawGrainTo(ctx, 83, left, BAKE_TOP, width, BAKE_H)
    ctx.strokeStyle = css(palette.rockDark, 0.65)
    ctx.lineWidth = 0.14
    for (const depth of [2.4, 5.4, 9.2, 14]) {
      ctx.beginPath()
      const sx = x + dir * depth
      for (let y = BAKE_TOP; y <= BAKE_TOP + BAKE_H; y += 2.5) {
        const wobble = (hash2(Math.round(y), depth * 7 + dir) - 0.5) * 0.8
        if (y === BAKE_TOP) ctx.moveTo(sx + wobble, y)
        else ctx.lineTo(sx + wobble, y)
      }
      ctx.stroke()
    }
    ctx.restore()

    ctx.strokeStyle = shade(palette.rockDark, -0.4, 0.8)
    ctx.lineWidth = 0.24
    ctx.beginPath()
    ctx.moveTo(x, roof)
    ctx.lineTo(x, floor)
    ctx.stroke()

    ctx.strokeStyle = css(palette.rim, 0.36)
    ctx.lineWidth = 0.12
    ctx.beginPath()
    ctx.moveTo(x, roof)
    ctx.lineTo(x, floor)
    ctx.stroke()
  }
}

/** Paint biome-specific flora and geology right onto the baked cavern rock. */
function bakeBiomeFeatures(
  ctx: CanvasRenderingContext2D,
  terrain: Terrain,
  palette: DescentFrame['palette'],
): void {
  const onPad = (x: number) => terrain.pads.some((p) => x >= p.left - 1.2 && x <= p.right + 1.2)

  if (terrain.biome === 'grotto' || terrain.biome === 'cistern') {
    // Lush draped moss cushions along gentle floor ledges + hanging vines off the roof.
    const mossBase: Rgb = terrain.biome === 'grotto' ? [88, 146, 98] : [64, 142, 134]
    const mossLit: Rgb = terrain.biome === 'grotto' ? [146, 204, 126] : [118, 206, 192]

    for (let i = 4; i < terrain.heights.length - 4; i += 3) {
      const x = i * TERRAIN_STEP
      if (onPad(x)) continue
      const y = terrain.heights[i] ?? WORLD_HEIGHT
      const slope = Math.abs((terrain.heights[i + 2] ?? y) - (terrain.heights[i - 2] ?? y))
      if (slope > 1.2 || hash2(i, 91) < 0.42) continue
      const w = 1.1 + hash2(i, 92) * 1.4
      ctx.fillStyle = css(mossBase, 0.85)
      ctx.beginPath()
      ctx.ellipse(x, y + 0.12, w, 0.42, 0, Math.PI, 0)
      ctx.fill()
      ctx.fillStyle = css(mossLit, 0.7)
      ctx.beginPath()
      ctx.ellipse(x, y + 0.04, w * 0.72, 0.22, 0, Math.PI, 0)
      ctx.fill()
    }

    // Hanging roof vines / fern fronds.
    for (let i = 6; i < terrain.ceilings.length - 6; i += 5) {
      const h = hash2(i, 103)
      if (h < 0.55) continue
      const x = i * TERRAIN_STEP
      const y = terrain.ceilings[i] ?? 4
      const len = 1.4 + hash2(i, 104) * 2.8
      ctx.strokeStyle = css(mossBase, 0.75)
      ctx.lineWidth = 0.1
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.quadraticCurveTo(x + (h - 0.75) * 1.2, y + len * 0.55, x + (h - 0.75) * 0.6, y + len)
      ctx.stroke()
      // Little leaf dots along the vine.
      ctx.fillStyle = css(mossLit, 0.7)
      for (let t = 0.3; t <= 0.95; t += 0.3) {
        const lx = x + (h - 0.75) * t * 0.8
        const ly = y + len * t
        ctx.beginPath()
        ctx.arc(lx + (t > 0.5 ? 0.14 : -0.14), ly, 0.13, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  } else if (terrain.biome === 'crystal') {
    // Faceted amethyst & turquoise crystal clusters sprouting from floor & roof.
    for (let i = 5; i < terrain.heights.length - 5; i += 6) {
      const x = i * TERRAIN_STEP
      if (onPad(x) || hash2(i, 121) < 0.48) continue
      drawCrystalCluster(ctx, x, terrain.heights[i] ?? WORLD_HEIGHT, -1, i, palette.seam, palette.accent)
    }
    for (let i = 7; i < terrain.ceilings.length - 7; i += 9) {
      const x = i * TERRAIN_STEP
      if (hash2(i, 127) < 0.58) continue
      drawCrystalCluster(ctx, x, terrain.ceilings[i] ?? 5, 1, i + 50, palette.accent, palette.seam)
    }
  } else if (terrain.biome === 'hollow') {
    // Charming bioluminescent cave mushrooms on calm floor ledges.
    for (let i = 5; i < terrain.heights.length - 5; i += 5) {
      const x = i * TERRAIN_STEP
      if (onPad(x) || hash2(i, 141) < 0.45) continue
      const y = terrain.heights[i] ?? WORLD_HEIGHT
      const slope = Math.abs((terrain.heights[i + 2] ?? y) - (terrain.heights[i - 2] ?? y))
      if (slope > 1.3) continue
      const count = hash2(i, 142) > 0.5 ? 3 : 2
      for (let m = 0; m < count; m++) {
        const mx = x + (m - (count - 1) / 2) * 0.65
        const my = sampleFloor(terrain, mx)
        const mh = 0.55 + hash3(i, m, 143) * 0.65
        const mw = 0.32 + hash3(i, m, 144) * 0.28
        const capCol = m % 2 === 0 ? palette.seam : palette.accent
        // Stem
        ctx.strokeStyle = css(palette.rim, 0.7)
        ctx.lineWidth = 0.12
        ctx.beginPath()
        ctx.moveTo(mx, my + 0.05)
        ctx.lineTo(mx, my - mh)
        ctx.stroke()
        // Domed glowing cap with crisp dark outline
        ctx.beginPath()
        ctx.ellipse(mx, my - mh, mw, mw * 0.62, 0, Math.PI, 0)
        ctx.closePath()
        ctx.fillStyle = css(capCol, 0.9)
        ctx.fill()
        ctx.strokeStyle = css(palette.rockDark, 0.9)
        ctx.lineWidth = 0.07
        ctx.stroke()
      }
    }
  }
}

function drawCrystalCluster(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  dir: number,
  seed: number,
  primary: Rgb,
  secondary: Rgb,
): void {
  const shards = 3
  for (let s = 0; s < shards; s++) {
    const tilt = (s - 1) * 0.42 + (hash2(seed, s + 2) - 0.5) * 0.2
    const len = 0.9 + hash2(seed, s + 10) * 1.15
    const w = 0.2 + hash2(seed, s + 20) * 0.16
    const col = s === 1 ? primary : secondary
    ctx.save()
    ctx.translate(x + (s - 1) * 0.24, y - dir * 0.12)
    ctx.rotate(tilt)
    ctx.beginPath()
    ctx.moveTo(-w, 0)
    ctx.lineTo(-w * 0.6, dir * len * 0.72)
    ctx.lineTo(0, dir * len)
    ctx.lineTo(w * 0.6, dir * len * 0.72)
    ctx.lineTo(w, 0)
    ctx.closePath()
    ctx.fillStyle = css(col, 0.72)
    ctx.fill()
    // Bright highlight facet on one half of the crystal.
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.lineTo(0, dir * len)
    ctx.lineTo(-w * 0.6, dir * len * 0.72)
    ctx.lineTo(-w, 0)
    ctx.closePath()
    ctx.fillStyle = css(LAMP, 0.35)
    ctx.fill()
    ctx.strokeStyle = 'rgba(20,16,32,0.75)'
    ctx.lineWidth = 0.07
    ctx.stroke()
    ctx.restore()
  }
}

/**
 * Dynamic lamp-reactive rock bevel: illuminates the rock silhouette warmly
 * wherever the drone's lamp reaches, without painting a uniform neon outline.
 */
function drawArris(frame: DescentFrame, profile: number[], rimDirection: number): void {
  const { ctx, palette, glow } = frame
  const from = Math.max(0, Math.floor((frame.viewLeft - 2) / TERRAIN_STEP))
  const to = Math.min(profile.length - 1, Math.ceil((frame.viewRight + 2) / TERRAIN_STEP))
  const chunk = 6
  const reach = 26

  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  glow.lineJoin = 'round'

  for (let start = from; start < to; start += chunk) {
    const end = Math.min(to, start + chunk)
    const mid = Math.round((start + end) / 2)
    const midX = mid * TERRAIN_STEP
    const midY = profile[mid] ?? 0
    const distance = Math.hypot(midX - frame.lightX, midY - frame.lightY)
    if (distance >= reach) continue
    const lit = 1 - distance / reach
    const lit2 = lit * lit

    ctx.beginPath()
    for (let i = start; i <= end; i++) {
      const x = i * TERRAIN_STEP
      const y = profile[i] ?? 0
      if (i === start) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.strokeStyle = css(palette.rim, 0.16 + lit2 * 0.62)
    ctx.lineWidth = Math.max(0.14, 1.4 / frame.scale)
    ctx.stroke()

    if (lit2 > 0.12) {
      glow.beginPath()
      for (let i = start; i <= end; i++) {
        const x = i * TERRAIN_STEP
        const y = (profile[i] ?? 0) + rimDirection * 0.04
        if (i === start) glow.moveTo(x, y)
        else glow.lineTo(x, y)
      }
      glow.strokeStyle = css(palette.rim, lit2 * 0.34)
      glow.lineWidth = 0.28
      glow.stroke()
    }
  }
}

/** Pulsing mineral seams & biome crystal/mushroom bioluminescence. */
function drawLiveSeams(frame: DescentFrame, terrain: Terrain, roof: boolean): void {
  const { ctx, palette, view, glow, light } = frame
  const profile = roof ? terrain.ceilings : terrain.heights
  const direction = roof ? -1 : 1

  const first = Math.floor((frame.viewLeft - 6) / 7)
  const last = Math.ceil((frame.viewRight + 6) / 7)

  for (let cell = first; cell <= last; cell++) {
    const seed = hash2(cell, roof ? 7 : 3)
    if (seed < 0.48) continue

    const x = cell * 7 + hash3(cell, 1, roof ? 1 : 0) * 5
    if (x < 1 || x > WORLD_WIDTH - 1) continue
    const surface = profile[Math.max(0, Math.min(profile.length - 1, Math.round(x / TERRAIN_STEP)))] ?? 0
    const depth = 1.4 + hash3(cell, 2, 0) * 3.8
    const y = surface + direction * depth
    const length = 1.5 + hash3(cell, 3, 0) * 3.1
    const angle = (hash3(cell, 4, 0) - 0.5) * 2.2
    const pulse = 0.55 + 0.45 * Math.sin(view.time * (0.65 + seed * 0.6) + cell)

    const dx = Math.cos(angle) * length * 0.5
    const dy = Math.sin(angle) * length * 0.5
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(x - dx, y - dy)
    ctx.lineTo(x + dx, y + dy)
    ctx.strokeStyle = css(palette.seam, 0.3 + pulse * 0.24)
    ctx.lineWidth = 0.09
    ctx.stroke()

    glow.strokeStyle = css(palette.seam, 0.22 * pulse)
    glow.lineWidth = 0.18
    glow.lineCap = 'round'
    glow.beginPath()
    glow.moveTo(x - dx, y - dy)
    glow.lineTo(x + dx, y + dy)
    glow.stroke()

    stampGlow(light, palette.seam, x, y, length * 2.1, 0.26 * pulse)
  }
}

/**
 * Thermal updraft columns: visibly telegraphed warm air currents with rising
 * shimmer ribbons and buoyant embers so pilots can surf them to save fuel.
 */
export function drawUpdrafts(frame: DescentFrame, terrain: Terrain): void {
  if (terrain.updrafts.length === 0) return
  const { ctx, glow, light, view, palette } = frame

  for (let idx = 0; idx < terrain.updrafts.length; idx++) {
    const u = terrain.updrafts[idx]!
    if (u.x + u.width < frame.viewLeft - 2 || u.x - u.width > frame.viewRight + 2) continue
    const half = u.width / 2
    const span = Math.max(4, u.bottomY - u.topY)
    const tint: Rgb = terrain.biome === 'magma' ? EXHAUST : palette.accent

    const motion = frame.reducedMotion ? 0 : 1
    // Tapered organic plume silhouette: tight glowing throat at the vent,
    // billowing gently outward as it rises, feathering out cleanly at the top.
    const steps = 10
    const buildPlume = (targetCtx: CanvasRenderingContext2D, widthScale: number, swayAmp: number) => {
      targetCtx.beginPath()
      for (let i = 0; i <= steps; i++) {
        const t = i / steps
        const y = u.bottomY - t * span
        const profile = (0.34 + 0.72 * Math.pow(t, 0.72)) * half * widthScale
        const sway = motion * Math.sin(view.time * 2.2 - t * 5.2 + idx * 1.7) * swayAmp * t
        const x = u.x - profile + sway
        if (i === 0) targetCtx.moveTo(x, y)
        else targetCtx.lineTo(x, y)
      }
      for (let i = steps; i >= 0; i--) {
        const t = i / steps
        const y = u.bottomY - t * span
        const profile = (0.34 + 0.72 * Math.pow(t, 0.72)) * half * widthScale
        const sway = motion * Math.sin(view.time * 2.2 - t * 5.2 + idx * 1.7) * swayAmp * t
        targetCtx.lineTo(u.x + profile + sway, y)
      }
      targetCtx.closePath()
    }

    const outerGrad = ctx.createLinearGradient(0, u.bottomY, 0, u.topY)
    outerGrad.addColorStop(0, css(tint, 0.34))
    outerGrad.addColorStop(0.35, css(tint, 0.16))
    outerGrad.addColorStop(0.8, css(tint, 0.05))
    outerGrad.addColorStop(1, css(tint, 0))
    ctx.fillStyle = outerGrad
    buildPlume(ctx, 1.05, 0.45)
    ctx.fill()

    const coreGrad = ctx.createLinearGradient(0, u.bottomY, 0, u.topY + span * 0.2)
    coreGrad.addColorStop(0, css(LAMP, 0.36))
    coreGrad.addColorStop(0.45, css(tint, 0.22))
    coreGrad.addColorStop(1, css(tint, 0))
    ctx.fillStyle = coreGrad
    buildPlume(ctx, 0.52, 0.32)
    ctx.fill()

    glow.fillStyle = coreGrad
    buildPlume(glow, 0.55, 0.3)
    glow.fill()
    stampGlow(light, tint, u.x, u.bottomY - 1.2, u.width * 1.6, 0.52)

    // Sculpted rocky fumarole vent stones framing the mouth.
    ctx.fillStyle = shade(palette.rockDark, 0.22)
    ctx.strokeStyle = shade(palette.rockDark, -0.4, 0.9)
    ctx.lineWidth = 0.1
    ctx.beginPath()
    ctx.moveTo(u.x - half * 0.68, u.bottomY + 0.35)
    ctx.lineTo(u.x - half * 0.44, u.bottomY - 0.48)
    ctx.lineTo(u.x + half * 0.44, u.bottomY - 0.48)
    ctx.lineTo(u.x + half * 0.68, u.bottomY + 0.35)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()

    ctx.fillStyle = css(LAMP, 0.72)
    ctx.beginPath()
    ctx.ellipse(u.x, u.bottomY - 0.35, half * 0.32, 0.14, 0, 0, Math.PI * 2)
    ctx.fill()

    // Rising sinuous airflow wisps + upward chevrons (legible in greyscale).
    ctx.save()
    ctx.lineCap = 'round'
    for (let r = -1; r <= 1; r++) {
      const phase = frame.reducedMotion
        ? 0.25 + (r + 1) * 0.24
        : ((view.time * 0.55 + idx * 0.37 + (r + 1) * 0.33) % 1)
      const spread = 0.35 + 0.65 * Math.pow(phase, 0.7)
      const rx = u.x + r * half * 0.38 * spread
      const yBottom = u.bottomY - 0.6 - phase * (span - 1.2)
      const segLen = Math.min(3.2, span * 0.22)
      const alpha = Math.sin(phase * Math.PI) * 0.62
      if (alpha <= 0.02) continue

      const sway = motion * Math.sin(phase * 10 + r * 2) * 0.28
      ctx.strokeStyle = css(tint, alpha)
      ctx.lineWidth = 0.11
      ctx.beginPath()
      ctx.moveTo(rx + sway, yBottom)
      ctx.quadraticCurveTo(rx - sway * 0.8, yBottom - segLen * 0.5, rx + sway * 0.5, yBottom - segLen)
      ctx.stroke()

      const tipX = rx + sway * 0.5
      const tipY = yBottom - segLen
      ctx.strokeStyle = css(LAMP, alpha * 0.9)
      ctx.beginPath()
      ctx.moveTo(tipX - 0.32, tipY + 0.38)
      ctx.lineTo(tipX, tipY)
      ctx.lineTo(tipX + 0.32, tipY + 0.38)
      ctx.stroke()
    }
    ctx.restore()
  }
}

/**
 * Floating mid-cavern survey core: a warm faceted crystal pod offering bonus
 * points and a small fuel boost for pilots who weave through open airspace.
 */
export function drawSurveyBeacon(frame: DescentFrame, terrain: Terrain): void {
  const b = terrain.beacon
  if (!b || b.collected) return
  if (b.x < frame.viewLeft - 3 || b.x > frame.viewRight + 3) return

  const { ctx, glow, light, view } = frame
  const bob = Math.sin(view.time * 2.8) * 0.26
  const y = b.y + bob
  const pulse = 0.78 + Math.sin(view.time * 4.5) * 0.22
  const r = frame.scale < 9 ? 1.15 : 0.72

  // Soft outer telemetry ring (high-luminance cue in greyscale).
  ctx.save()
  ctx.translate(b.x, y)
  ctx.strokeStyle = css(LAMP, 0.55 * pulse)
  ctx.lineWidth = Math.max(0.08, 1.1 / frame.scale)
  ctx.setLineDash([0.35, 0.28])
  ctx.beginPath()
  ctx.arc(0, 0, r * 1.45, view.time * 0.8, view.time * 0.8 + Math.PI * 2)
  ctx.stroke()
  ctx.setLineDash([])

  // Faceted diamond survey crystal with dark ink outline.
  ctx.beginPath()
  ctx.moveTo(0, -r)
  ctx.lineTo(r * 0.75, 0)
  ctx.lineTo(0, r)
  ctx.lineTo(-r * 0.75, 0)
  ctx.closePath()
  ctx.fillStyle = css(TIER_8, 0.95)
  ctx.fill()
  ctx.strokeStyle = 'rgba(20,16,28,0.88)'
  ctx.lineWidth = 0.1
  ctx.stroke()

  // Crisp bright inner star highlight.
  ctx.beginPath()
  ctx.moveTo(0, -r * 0.55)
  ctx.lineTo(r * 0.38, 0)
  ctx.lineTo(0, r * 0.55)
  ctx.lineTo(-r * 0.38, 0)
  ctx.closePath()
  ctx.fillStyle = css(LAMP, 0.95)
  ctx.fill()
  ctx.restore()

  stampGlow(glow, TIER_8, b.x, y, r * 2.8, 0.55 * pulse)
  stampGlow(light, TIER_8, b.x, y, 6.5, 0.52 * pulse)
}

/** Ambient living details: sunlit pollen, cistern water drips, hollow fireflies, magma cinders. */
export function drawAirborneDust(frame: DescentFrame, terrain: Terrain): void {
  const { ctx, glow, palette, view } = frame
  if (frame.scale < 6) return

  // Cistern falling water droplets from stalactites.
  if (terrain.biome === 'cistern') {
    ctx.strokeStyle = css(palette.accent, 0.55)
    ctx.lineWidth = 0.08
    for (let d = 0; d < 10; d++) {
      const x = 6 + hash2(d, 201) * (WORLD_WIDTH - 12)
      if (x < frame.viewLeft - 1 || x > frame.viewRight + 1) continue
      const roof = sampleRoof(terrain, x)
      const floor = sampleFloor(terrain, x)
      const span = Math.max(4, floor - roof)
      const phase = ((view.time * (0.45 + hash2(d, 202) * 0.35) + hash2(d, 203)) % 1)
      const y = roof + phase * phase * span
      ctx.beginPath()
      ctx.moveTo(x, y - 0.35)
      ctx.lineTo(x, y)
      ctx.stroke()
    }
  }

  // Hollow fireflies / grotto pollen / crystal sparkles / magma embers.
  const cell = frame.scale < 10 ? 6 : 4.2
  const first = Math.floor(frame.viewLeft / cell)
  const last = Math.ceil(frame.viewRight / cell)
  const top = Math.floor(frame.viewTop / cell)
  const bottom = Math.ceil(frame.viewBottom / cell)
  const rising = terrain.biome === 'magma'
  const glowing = terrain.biome === 'hollow' || terrain.biome === 'magma' || terrain.biome === 'crystal'
  const moteColor: Rgb = terrain.biome === 'hollow'
    ? APPROACH_GOOD
    : terrain.biome === 'magma' ? EXHAUST : palette.accent

  ctx.fillStyle = css(moteColor, 0.7)
  for (let cx = first; cx <= last; cx++) {
    for (let cy = top; cy <= bottom; cy++) {
      const n = hash2(cx, cy)
      if (n < 0.62) continue
      const drift = view.time * (0.14 + n * 0.22)
      const x = cx * cell + hash3(cx, cy, 1) * cell + Math.sin(drift + cx) * 0.45
      const yOff = rising ? -((view.time * 0.8 + n * 5) % cell) : Math.cos(drift * 0.8 + cy) * 0.45
      const y = cy * cell + hash3(cx, cy, 2) * cell + yOff
      if (x < frame.viewLeft || x > frame.viewRight) continue
      const twinkle = 0.35 + 0.65 * Math.abs(Math.sin(view.time * (1.2 + n) + cx * 3 + cy))
      ctx.globalAlpha = (glowing ? 0.28 : 0.16) + twinkle * (glowing ? 0.42 : 0.2)
      const size = 0.06 + hash3(cx, cy, 4) * 0.08
      ctx.fillRect(x, y, size, size)
      if (glowing && n > 0.88 && frame.scale >= 9) {
        stampGlow(glow, moteColor, x, y, 0.55, 0.28 * twinkle)
      }
    }
  }
  ctx.globalAlpha = 1
}

export function surfaceAt(terrain: Terrain, x: number): number {
  return sampleFloor(terrain, Math.max(0, Math.min(WORLD_WIDTH, x)))
}

/** Seamless tiling rock-grain canvas (speckle, blotches, hairline fractures). */
const GRAIN_PX = 160
const GRAIN_WORLD = 11
let grainTile: HTMLCanvasElement | undefined

function buildGrainTile(): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = GRAIN_PX
  canvas.height = GRAIN_PX
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas

  const cells = 8
  const size = GRAIN_PX / cells
  const value = (i: number, j: number) => hash2(((i % cells) + cells) % cells, ((j % cells) + cells) % cells)
  for (let py = 0; py < GRAIN_PX; py += 4) {
    for (let px = 0; px < GRAIN_PX; px += 4) {
      const gx = px / size
      const gy = py / size
      const i = Math.floor(gx)
      const j = Math.floor(gy)
      const fx = gx - i
      const fy = gy - j
      const sx = fx * fx * (3 - 2 * fx)
      const sy = fy * fy * (3 - 2 * fy)
      const top = value(i, j) + (value(i + 1, j) - value(i, j)) * sx
      const bottom = value(i, j + 1) + (value(i + 1, j + 1) - value(i, j + 1)) * sx
      const n = top + (bottom - top) * sy - 0.5
      ctx.fillStyle = n > 0 ? `rgba(255,244,225,${n * 0.12})` : `rgba(0,0,0,${-n * 0.28})`
      ctx.fillRect(px, py, 4, 4)
    }
  }

  for (let py = 0; py < GRAIN_PX; py += 2) {
    for (let px = 0; px < GRAIN_PX; px += 2) {
      const h = hash3(px, py, 5)
      if (h > 0.93) {
        ctx.fillStyle = `rgba(255,245,235,${(h - 0.93) * 1.3})`
        ctx.fillRect(px, py, 2, 2)
      } else if (h < 0.1) {
        ctx.fillStyle = `rgba(0,0,0,${0.07 + h * 0.85})`
        ctx.fillRect(px, py, 2, 2)
      }
    }
  }

  ctx.lineCap = 'round'
  for (let c = 0; c < 6; c++) {
    let x = hash2(c, 11) * GRAIN_PX
    let y = hash2(c, 12) * GRAIN_PX
    const points: [number, number][] = [[x, y]]
    let heading = hash2(c, 13) * Math.PI * 2
    for (let s = 0; s < 6; s++) {
      heading += (hash3(c, s, 14) - 0.5) * 1.4
      x += Math.cos(heading) * 9
      y += Math.sin(heading) * 9
      points.push([x, y])
    }
    for (const ox of [-GRAIN_PX, 0, GRAIN_PX]) {
      for (const oy of [-GRAIN_PX, 0, GRAIN_PX]) {
        ctx.beginPath()
        points.forEach(([px, py], k) => (k === 0 ? ctx.moveTo(px + ox, py + oy) : ctx.lineTo(px + ox, py + oy)))
        ctx.strokeStyle = 'rgba(0,0,0,0.34)'
        ctx.lineWidth = 1.5
        ctx.stroke()
      }
    }
  }
  return canvas
}

function drawGrainTo(
  ctx: CanvasRenderingContext2D,
  offset: number,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  grainTile ??= buildGrainTile()
  const pattern = ctx.createPattern(grainTile, 'repeat')
  if (!pattern || typeof DOMMatrix === 'undefined') return
  const scale = GRAIN_WORLD / GRAIN_PX
  pattern.setTransform(new DOMMatrix([scale, 0, 0, scale, offset, offset * 0.37]))
  ctx.fillStyle = pattern
  ctx.fillRect(x, y, w, h)
}
