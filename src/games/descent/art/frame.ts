import type { CavernPalette } from './palette.ts'
import type { DescentView } from './view.ts'

/**
 * Per-frame drawing context.
 *
 * DESCENT draws three passes into three canvases that must all share the same
 * world transform: the **scene** (fully lit colour), the **light map**
 * (multiplied over the scene, so anything it misses falls to ambient) and the
 * **glow** layer (blurred and added back as bloom). Keeping the transform in
 * one place is what stops a light drifting away from the thing casting it.
 */
export interface DescentFrame {
  ctx: CanvasRenderingContext2D
  light: CanvasRenderingContext2D
  glow: CanvasRenderingContext2D
  width: number
  height: number
  /** Screen pixels per world unit. */
  scale: number
  /** Screen pixels per world unit when the whole cave is framed, for parallax. */
  overviewScale: number
  palette: CavernPalette
  view: DescentView
  /** World position of the drone's lamp, for distance-based edge lighting. */
  lightX: number
  lightY: number
  /** World-space rectangle currently on screen, for culling. */
  viewLeft: number
  viewRight: number
  viewTop: number
  viewBottom: number
  /** Multiplier on the drone's lamp; small screens get a stronger one. */
  lampBoost: number
  /** Screen pixels at the top and bottom covered by the HUD and the thumbs. */
  insetTop: number
  insetBottom: number
  /** Landscape phone: the thumb controls sit in the side corners, not along the bottom. */
  sideControls: boolean
  /** Coarse-pointer / high-DPR screen (phone): bake rock sharper and trim light res. */
  coarse: boolean
  /** Honour prefers-reduced-motion: no flashing stripes, pulses or screen flashes. */
  reducedMotion: boolean
  /** False when the cached light map is reused unchanged this frame. */
  drawLight: boolean
  /** Touch layout: prompts name the on-screen buttons instead of keys. */
  touch: boolean
  /** Centre and radius of the on-screen THRUST button, when there is one. */
  thrustButton: { x: number; y: number; radius: number } | undefined
}

export interface WorldCamera {
  /** Screen position the world is anchored to. */
  screenX: number
  screenY: number
  angle: number
  scale: number
  worldX: number
  worldY: number
}

/** Apply the world transform to one context. Multiplies, never replaces. */
export function pushWorld(ctx: CanvasRenderingContext2D, camera: WorldCamera): void {
  ctx.save()
  ctx.translate(camera.screenX, camera.screenY)
  ctx.rotate(camera.angle)
  ctx.scale(camera.scale, camera.scale)
  ctx.translate(-camera.worldX, -camera.worldY)
}

export function popWorld(ctx: CanvasRenderingContext2D): void {
  ctx.restore()
}

/** Project a world point to screen pixels through the camera, into `out`. */
export function toScreen(
  camera: WorldCamera,
  x: number,
  y: number,
  out: { x: number; y: number },
): { x: number; y: number } {
  const dx = (x - camera.worldX) * camera.scale
  const dy = (y - camera.worldY) * camera.scale
  const cos = Math.cos(camera.angle)
  const sin = Math.sin(camera.angle)
  out.x = camera.screenX + dx * cos - dy * sin
  out.y = camera.screenY + dx * sin + dy * cos
  return out
}

/** Run `draw` inside the world transform on all three passes' contexts. */
export function inWorld(frame: DescentFrame, camera: WorldCamera, draw: () => void): void {
  pushWorld(frame.ctx, camera)
  if (frame.drawLight) pushWorld(frame.light, camera)
  pushWorld(frame.glow, camera)
  draw()
  popWorld(frame.glow)
  if (frame.drawLight) popWorld(frame.light)
  popWorld(frame.ctx)
}
