import { clamp } from '../../../lib/math.ts'
import { WORLD_HEIGHT, WORLD_WIDTH, type BiomeId } from '../simulation.ts'
import type { DescentFrame } from './frame.ts'
import grottoUrl from './backdrops/grotto.webp'
import crystalUrl from './backdrops/crystal.webp'
import cisternUrl from './backdrops/cistern.webp'
import hollowUrl from './backdrops/hollow.webp'
import magmaUrl from './backdrops/magma.webp'

/**
 * Printed backdrop plates.
 *
 * Each biome has one screen-print plate in the same inks as the DESCENT poster:
 * layered paper-cut ledges, grain, and soft beams from the roof. It sits behind
 * the procedural cave as the far distance, so it moves and zooms less than the
 * rock does and stays out of the way of anything the pilot needs to read.
 */

const URLS: Record<BiomeId, string> = {
  grotto: grottoUrl,
  crystal: crystalUrl,
  cistern: cisternUrl,
  hollow: hollowUrl,
  magma: magmaUrl,
}

/** Per-plate dimming, so warm plates never compete with the amber lamp and UI. */
const STRENGTH: Record<BiomeId, number> = {
  grotto: 0.92,
  crystal: 0.9,
  cistern: 0.88,
  hollow: 0.72,
  magma: 0.86,
}

const ASPECT = 1.5
/** World units the plate spans at the overview zoom. */
const PLATE_WIDTH = WORLD_WIDTH + 30
/** How far the plate follows the camera: 0 pinned to the world, 1 pinned to the screen. */
const FOLLOW = 0.55
/** How much of the camera's zoom the plate takes: 1 zooms with the rock, 0 never zooms. */
const ZOOM_SHARE = 0.4

const images = new Map<BiomeId, HTMLImageElement>()

export function preloadBackdrop(biome: BiomeId): void {
  if (images.has(biome) || typeof Image === 'undefined') return
  const image = new Image()
  image.decoding = 'async'
  image.src = URLS[biome]
  images.set(biome, image)
}

function readyBackdrop(biome: BiomeId): HTMLImageElement | undefined {
  preloadBackdrop(biome)
  const image = images.get(biome)
  return image && image.complete && image.naturalWidth > 0 ? image : undefined
}

/**
 * Draw the plate in world space. Returns false while it is still loading, so
 * the caller can keep its plain gradient for that frame.
 */
export function drawBackdrop(frame: DescentFrame, biome: BiomeId): boolean {
  const image = readyBackdrop(biome)
  if (!image) return false

  const { ctx } = frame
  const viewW = frame.viewRight - frame.viewLeft
  const viewH = frame.viewBottom - frame.viewTop
  const viewX = (frame.viewLeft + frame.viewRight) / 2
  const viewY = (frame.viewTop + frame.viewBottom) / 2
  const zoom = Math.max(1, frame.scale / Math.max(0.001, frame.overviewScale))

  let width = PLATE_WIDTH / Math.pow(zoom, 1 - ZOOM_SHARE)
  width = Math.max(width, viewW * 1.08, viewH * ASPECT * 1.08)
  const height = width / ASPECT

  const homeX = WORLD_WIDTH / 2
  const homeY = WORLD_HEIGHT * 0.5
  let cx = homeX + (viewX - homeX) * FOLLOW
  let cy = homeY + (viewY - homeY) * FOLLOW
  cx = clamp(cx, frame.viewRight - width / 2, frame.viewLeft + width / 2)
  cy = clamp(cy, frame.viewBottom - height / 2, frame.viewTop + height / 2)

  ctx.save()
  ctx.globalAlpha = STRENGTH[biome]
  ctx.drawImage(image, cx - width / 2, cy - height / 2, width, height)
  ctx.restore()
  return true
}
