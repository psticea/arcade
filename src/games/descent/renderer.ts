import { renderParticles, type Juice } from '../../lib/juice.ts'
import { createBloom, type Bloom } from '../../lib/bloom.ts'
import { createLightMap, type LightMap } from '../../lib/lighting.ts'
import { css } from '../../lib/colour.ts'
import { FUEL_CAPACITY, normaliseAngle, type DescentState } from './simulation.ts'
import { createCavernPalette, sampleCavernPalette } from './art/palette.ts'
import { createCavernArt, drawAirborneDust, drawCavern, drawParallax, type CavernArt } from './art/cavern.ts'
import { drawPads } from './art/pads.ts'
import { drawLander } from './art/lander.ts'
import {
  drawCallouts,
  drawDust,
  drawHaze,
  drawImpact,
  drawPadLabels,
  drawVignette,
} from './art/atmosphere.ts'
import { inWorld, type DescentFrame, type WorldCamera } from './art/frame.ts'
import type { DescentView } from './art/view.ts'

export { createView, updateView, updateCamera, type Camera, type DescentView } from './art/view.ts'

/**
 * DESCENT renderer.
 *
 * Three passes, composited in order:
 *
 * 1. **Scene** — the cave painted as if fully lit.
 * 2. **Light** — every lamp, beacon and seam accumulated from an ambient floor,
 *    then *multiplied* over the scene. This is what makes the cave dark: not a
 *    dark palette, but an absence of light, so the drone's own lamp is the
 *    reason anything is visible and where it points is a real decision.
 * 3. **Bloom** — emissive elements blurred and added back on top.
 *
 * All three share one world transform so a light never drifts off the thing
 * casting it. Screen-space text — pad worth, the landing result — goes on last
 * so it stays upright and crisp.
 */

export interface RenderOptions {
  hardBurn: boolean
  /** Touch layout: prompts name the on-screen button instead of a key. */
  touch: boolean
  /** Pixels covered by the HUD at the top and the thumb controls at the bottom. */
  insetTop: number
  insetBottom: number
  /** Lamp strength multiplier; phones get a brighter lamp than monitors. */
  lampBoost: number
  /** Landscape phone: thumb controls in the side corners rather than along the bottom. */
  sideControls: boolean
}

interface Resources {
  bloom: Bloom
  light: LightMap
  cavern: CavernArt
  width: number
  height: number
}

let resources: Resources | undefined

function getResources(width: number, height: number): Resources {
  if (!resources) {
    resources = {
      bloom: createBloom(width, height),
      light: createLightMap(width, height),
      cavern: createCavernArt(),
      width,
      height,
    }
  }
  if (resources.width !== width || resources.height !== height) {
    resources.bloom.resize(width, height)
    resources.light.resize(width, height)
    resources.width = width
    resources.height = height
  }
  return resources
}

const palette = createCavernPalette()
const camera: WorldCamera = {
  screenX: 0, screenY: 0, angle: 0, scale: 1, worldX: 0, worldY: 0,
}
const frame: DescentFrame = {
  ctx: undefined as unknown as CanvasRenderingContext2D,
  light: undefined as unknown as CanvasRenderingContext2D,
  glow: undefined as unknown as CanvasRenderingContext2D,
  width: 0,
  height: 0,
  scale: 1,
  palette,
  view: undefined as unknown as DescentView,
  lightX: 0,
  lightY: 0,
  viewLeft: 0,
  viewRight: 0,
  viewTop: 0,
  viewBottom: 0,
  lampBoost: 1,
  insetTop: 0,
  insetBottom: 0,
  sideControls: false,
}

/**
 * Screen pixels per world unit for a shot.
 *
 * Whichever of the two fits is tighter wins. Scaling by height alone — as this
 * used to — crops an 80-unit cave to a 36-unit slit on a portrait phone, which
 * is exactly where the pads stop being visible and the choice stops existing.
 */
export function shotScale(
  fitW: number,
  fitH: number,
  width: number,
  usableHeight: number,
): number {
  return Math.min(width / fitW, usableHeight / fitH)
}

export function render(
  ctx: CanvasRenderingContext2D,
  state: DescentState,
  view: DescentView,
  juice: Juice,
  width: number,
  height: number,
  options: RenderOptions,
): void {
  const { bloom, light, cavern } = getResources(width, height)
  const shot = view.camera

  sampleCavernPalette(palette, state.cavern)
  bloom.begin()
  light.begin(css(palette.ambient))

  const usableHeight = Math.max(120, height - options.insetTop - options.insetBottom)
  const scale = shotScale(shot.fitW, shot.fitH, width, usableHeight)
  camera.screenX = width / 2 + juice.shakeX
  camera.screenY = options.insetTop + usableHeight * shot.anchor + juice.shakeY
  camera.angle = shot.angle
  camera.scale = scale
  camera.worldX = shot.x
  camera.worldY = shot.y

  frame.ctx = ctx
  frame.light = light.ctx
  frame.glow = bloom.ctx
  frame.width = width
  frame.height = height
  frame.scale = scale
  frame.view = view
  frame.lightX = state.ship.x
  frame.lightY = state.ship.y
  frame.lampBoost = options.lampBoost
  frame.insetTop = options.insetTop
  frame.insetBottom = options.insetBottom
  frame.sideControls = options.sideControls

  // A banked camera means the visible world rectangle is the bounding box of
  // the rotated screen, measured from wherever the look point is anchored.
  const cos = Math.cos(shot.angle)
  const sin = Math.sin(shot.angle)
  let left = Infinity
  let right = -Infinity
  let top = Infinity
  let bottom = -Infinity
  for (const [sx, sy] of [[0, 0], [width, 0], [0, height], [width, height]] as const) {
    const dx = (sx - camera.screenX) / scale
    const dy = (sy - camera.screenY) / scale
    const wx = shot.x + dx * cos + dy * sin
    const wy = shot.y - dx * sin + dy * cos
    left = Math.min(left, wx)
    right = Math.max(right, wx)
    top = Math.min(top, wy)
    bottom = Math.max(bottom, wy)
  }
  frame.viewLeft = left
  frame.viewRight = right
  frame.viewTop = top
  frame.viewBottom = bottom

  ctx.fillStyle = css(palette.rockDark)
  ctx.fillRect(0, 0, width, height)

  inWorld(frame, camera, () => {
    drawParallax(frame, cavern, state.terrain)
    drawCavern(frame, state.terrain)
    drawAirborneDust(frame)
    drawPads(frame, state)
    drawDust(frame)
    drawLander(frame, state, options.hardBurn)
    renderParticles(ctx, juice.particles)
  })

  light.composite(ctx, width, height)
  // Haze goes on *after* the light pass: it is scattering between the camera
  // and the rock, so multiplying it by the lamp would darken the very thing
  // that is meant to lift the far distance out of black.
  drawHaze(frame)
  bloom.composite(ctx, width, height, 1)

  drawVignette(frame, state.phase === 'flying' && !state.holding ? state.fuel : FUEL_CAPACITY)
  drawPadLabels(frame, state, camera)
  drawCallouts(frame, state, camera, options.touch)
  drawImpact(frame, state)
}

export function tiltDegrees(state: DescentState): number {
  return Math.abs(normaliseAngle(state.ship.angle)) * (180 / Math.PI)
}
