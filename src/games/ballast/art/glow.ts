/**
 * Multi-mip bilinear bloom for BALLAST.
 *
 * Emissive elements (god rays, stained glass beams, votive candles, censers,
 * the bell's lantern and wake) draw into a half-resolution layer in CSS pixel
 * coordinates. Instead of running software-expensive `ctx.filter = blur(...)`
 * passes every frame, we cascade down three bilinear mip levels (1/4, 1/8,
 * 1/16) and add them back with `lighter` compositing. The result is a wide,
 * smooth cathedral halo at a fraction of the frame cost, especially at 3x DPR.
 */

const SOURCE_SCALE = 0.5

export interface CathedralGlow {
  readonly ctx: CanvasRenderingContext2D
  resize(width: number, height: number): void
  begin(): void
  composite(target: CanvasRenderingContext2D, width: number, height: number, strength: number): void
}

interface Layer {
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
}

function makeLayer(width: number, height: number, scale: number): Layer {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.ceil(width * scale))
  canvas.height = Math.max(1, Math.ceil(height * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas 2D is not available for the glow pass')
  ctx.imageSmoothingEnabled = true
  return { canvas, ctx }
}

function downsample(src: Layer, dst: Layer): void {
  dst.ctx.setTransform(1, 0, 0, 1, 0, 0)
  dst.ctx.clearRect(0, 0, dst.canvas.width, dst.canvas.height)
  dst.ctx.imageSmoothingEnabled = true
  dst.ctx.drawImage(src.canvas, 0, 0, dst.canvas.width, dst.canvas.height)
}

export function createCathedralGlow(width: number, height: number): CathedralGlow {
  let cssWidth = width
  let cssHeight = height
  let source = makeLayer(width, height, SOURCE_SCALE)
  let mip1 = makeLayer(width, height, 0.25)
  let mip2 = makeLayer(width, height, 0.125)
  let mip3 = makeLayer(width, height, 0.0625)

  source.ctx.setTransform(SOURCE_SCALE, 0, 0, SOURCE_SCALE, 0, 0)

  return {
    get ctx() {
      return source.ctx
    },

    resize(nextWidth, nextHeight) {
      if (nextWidth === cssWidth && nextHeight === cssHeight) return
      cssWidth = nextWidth
      cssHeight = nextHeight
      source = makeLayer(nextWidth, nextHeight, SOURCE_SCALE)
      mip1 = makeLayer(nextWidth, nextHeight, 0.25)
      mip2 = makeLayer(nextWidth, nextHeight, 0.125)
      mip3 = makeLayer(nextWidth, nextHeight, 0.0625)
      source.ctx.setTransform(SOURCE_SCALE, 0, 0, SOURCE_SCALE, 0, 0)
    },

    begin() {
      source.ctx.setTransform(1, 0, 0, 1, 0, 0)
      source.ctx.clearRect(0, 0, source.canvas.width, source.canvas.height)
      source.ctx.setTransform(SOURCE_SCALE, 0, 0, SOURCE_SCALE, 0, 0)
    },

    composite(target, w, h, strength) {
      if (strength <= 0) return

      downsample(source, mip1)
      downsample(mip1, mip2)
      downsample(mip2, mip3)

      target.save()
      target.globalCompositeOperation = 'lighter'
      target.imageSmoothingEnabled = true

      target.globalAlpha = 0.42 * strength
      target.drawImage(mip3.canvas, 0, 0, w, h)

      target.globalAlpha = 0.46 * strength
      target.drawImage(mip2.canvas, 0, 0, w, h)

      target.globalAlpha = 0.42 * strength
      target.drawImage(mip1.canvas, 0, 0, w, h)

      // Crisp unblurred core keeps small sparks and lantern highlights sharp.
      target.globalAlpha = 0.38 * strength
      target.drawImage(source.canvas, 0, 0, w, h)
      target.restore()
    },
  }
}
