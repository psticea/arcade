import { renderParticles, type Juice } from '../../lib/juice.ts'
import { css } from '../../lib/colour.ts'
import { FUEL_CAPACITY, normaliseAngle, type DescentState } from './simulation.ts'
import { createCavernPalette, sampleCavernPalette } from './art/palette.ts'
import {
  createCavernArt,
  drawAirborneDust,
  drawCavern,
  drawParallax,
  drawSurveyBeacon,
  drawUpdrafts,
  type CavernArt,
} from './art/cavern.ts'
import { drawPads } from './art/pads.ts'
import { drawLander } from './art/lander.ts'
import {
  drawCallouts,
  drawDust,
  drawFade,
  drawHaze,
  drawImpact,
  drawPadLabels,
  drawVignette,
} from './art/atmosphere.ts'
import { inWorld, type DescentFrame, type WorldCamera } from './art/frame.ts'
import {
  createAdaptiveLightMap,
  createFastBloom,
  type AdaptiveLightMap,
  type FastBloom,
} from './art/post.ts'
import type { DescentView } from './art/view.ts'
import { OVERVIEW_FIT_H, OVERVIEW_FIT_PORTRAIT, OVERVIEW_FIT_WIDE } from './art/view.ts'

export { createView, updateView, updateCamera, type Camera, type DescentView } from './art/view.ts'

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
  /** Honour prefers-reduced-motion. */
  reducedMotion: boolean
  /** Centre and radius of the on-screen THRUST button, for the braking coach. */
  thrustButton: { x: number; y: number; radius: number } | undefined
}

interface Resources {
  bloom: FastBloom
  light: AdaptiveLightMap
  cavern: CavernArt
  width: number
  height: number
  coarse: boolean
  lastLightKey: string
}

let resources: Resources | undefined

function getResources(width: number, height: number, coarse: boolean): Resources {
  if (!resources) {
    resources = {
      bloom: createFastBloom(width, height, coarse),
      light: createAdaptiveLightMap(width, height, coarse),
      cavern: createCavernArt(),
      width,
      height,
      coarse,
      lastLightKey: '',
    }
  }
  if (resources.width !== width || resources.height !== height || resources.coarse !== coarse) {
    resources.bloom.resize(width, height, coarse)
    resources.light.resize(width, height, coarse)
    resources.width = width
    resources.height = height
    resources.coarse = coarse
    resources.lastLightKey = ''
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
  overviewScale: 1,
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
  coarse: false,
  reducedMotion: false,
  drawLight: true,
  touch: false,
  thrustButton: undefined,
}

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
  const res = getResources(width, height, options.touch)
  const { bloom, light, cavern } = res
  const shot = view.camera

  sampleCavernPalette(palette, state.cavern, state.terrain.biome)
  bloom.begin()

  const usableHeight = Math.max(120, height - options.insetTop - options.insetBottom)
  const scale = shotScale(shot.fitW, shot.fitH, width, usableHeight)
  const portrait = width < height * 0.85
  const overviewScale = shotScale(portrait ? OVERVIEW_FIT_PORTRAIT : OVERVIEW_FIT_WIDE, OVERVIEW_FIT_H, width, usableHeight)
  camera.screenX = width / 2 + juice.shakeX
  camera.screenY = options.insetTop + usableHeight * shot.anchor + juice.shakeY
  camera.angle = shot.angle
  camera.scale = scale
  camera.worldX = shot.x
  camera.worldY = shot.y

  // Skip rebuilding the light map when nothing has meaningfully moved: while
  // holding or surveying, refresh at ~6 Hz instead of 60 Hz; during active
  // flight, refresh whenever the drone, camera, throttle or phase changes.
  const idleShot = (state.holding || state.surveying) && state.phase === 'flying'
  const animTick = options.reducedMotion
    ? 0
    : Math.floor(view.time * (idleShot ? 5 : 24))
  const lightKey = `${state.cavern}:${state.phase}:${options.hardBurn ? 1 : 0}:`
    + `${Math.round(camera.screenX)}:${Math.round(camera.screenY)}:${Math.round(scale * 4)}:${Math.round(shot.angle * 40)}:`
    + `${Math.round(state.ship.x * 8)}:${Math.round(state.ship.y * 8)}:${Math.round(state.ship.angle * 20)}:`
    + `${Math.round(state.ship.throttle * 10)}:${state.terrain.beacon?.collected ? 1 : 0}:${animTick}`
  const drawLight = lightKey !== res.lastLightKey
  if (drawLight) {
    res.lastLightKey = lightKey
    light.begin(css(palette.ambient))
  }

  frame.ctx = ctx
  frame.light = light.ctx
  frame.glow = bloom.ctx
  frame.width = width
  frame.height = height
  frame.scale = scale
  frame.overviewScale = overviewScale
  frame.view = view
  frame.lightX = state.ship.x
  frame.lightY = state.ship.y
  frame.lampBoost = options.lampBoost
  frame.insetTop = options.insetTop
  frame.insetBottom = options.insetBottom
  frame.sideControls = options.sideControls
  frame.coarse = options.touch
  frame.reducedMotion = options.reducedMotion
  frame.drawLight = drawLight
  frame.touch = options.touch
  frame.thrustButton = options.thrustButton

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
    drawUpdrafts(frame, state.terrain)
    drawCavern(frame, cavern, state.terrain)
    drawAirborneDust(frame, state.terrain)
    drawSurveyBeacon(frame, state.terrain)
    drawPads(frame, state)
    drawDust(frame)
    drawLander(frame, state, options.hardBurn)
    renderParticles(ctx, juice.particles)
  })

  light.composite(ctx, width, height)
  drawHaze(frame)
  bloom.composite(ctx, width, height, 1)

  drawVignette(frame, state.phase === 'flying' && !state.holding ? state.fuel : FUEL_CAPACITY)
  drawImpact(frame, state)
  drawPadLabels(frame, state, camera)
  drawCallouts(frame, state, camera, options.touch)
  drawFade(frame)
}

export function tiltDegrees(state: DescentState): number {
  return Math.abs(normaliseAngle(state.ship.angle)) * (180 / Math.PI)
}
