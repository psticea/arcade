/**
 * Multi-mip bilinear bloom for BALLAST.
 *
 * Emissive elements (god rays, stained glass beams, votive candles, censers,
 * the bell's lantern and wake) draw into a low-resolution layer in CSS pixel
 * coordinates. We cascade down three bilinear mip levels, combine all layers
 * inside a single low-res merge buffer, and blit ONCE onto the main canvas.
 *
 * Doing the 4-layer additive merge at ~0.5x CSS resolution (~36x fewer pixels
 * than a 3x phone canvas) keeps 3x frame times matching 2x (~16 ms) while
 * keeping the exact same wide, painterly cathedral halo.
 */

const SOURCE_SCALE = 0.5
/** Cap internal glow dimensions so 3x phones and 4K desktops stay within budget. */
const MAX_GLOW_DIM = 460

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

function makeLayer(w: number, h: number): Layer {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, w)
  canvas.height = Math.max(1, h)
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

function glowScaleFor(width: number, height: number): number {
  const maxDim = Math.max(width, height, 1)
  return Math.min(SOURCE_SCALE, MAX_GLOW_DIM / maxDim)
}

export function createCathedralGlow(width: number, height: number): CathedralGlow {
  let cssWidth = width
  let cssHeight = height
  let scale = glowScaleFor(width, height)

  const build = (w: number, h: number) => {
    scale = glowScaleFor(w, h)
    const sw = Math.max(8, Math.ceil(w * scale))
    const sh = Math.max(8, Math.ceil(h * scale))
    const src = makeLayer(sw, sh)
    src.ctx.setTransform(scale, 0, 0, scale, 0, 0)
    return {
      source: src,
      merged: makeLayer(sw, sh),
      mip1: makeLayer(Math.max(4, sw >> 1), Math.max(4, sh >> 1)),
      mip2: makeLayer(Math.max(2, sw >> 2), Math.max(2, sh >> 2)),
      mip3: makeLayer(Math.max(2, sw >> 3), Math.max(2, sh >> 3)),
    }
  }

  let layers = build(width, height)

  return {
    get ctx() {
      return layers.source.ctx
    },

    resize(nextWidth, nextHeight) {
      if (nextWidth === cssWidth && nextHeight === cssHeight) return
      cssWidth = nextWidth
      cssHeight = nextHeight
      layers = build(nextWidth, nextHeight)
    },

    begin() {
      const { source } = layers
      source.ctx.setTransform(1, 0, 0, 1, 0, 0)
      source.ctx.clearRect(0, 0, source.canvas.width, source.canvas.height)
      source.ctx.setTransform(scale, 0, 0, scale, 0, 0)
    },

    composite(target, w, h, strength) {
      if (strength <= 0) return

      const { source, merged, mip1, mip2, mip3 } = layers
      downsample(source, mip1)
      downsample(mip1, mip2)
      downsample(mip2, mip3)

      // Merge all four glow levels at low resolution first (cheap).
      const mctx = merged.ctx
      const mw = merged.canvas.width
      const mh = merged.canvas.height
      mctx.setTransform(1, 0, 0, 1, 0, 0)
      mctx.globalCompositeOperation = 'source-over'
      mctx.globalAlpha = 1
      mctx.clearRect(0, 0, mw, mh)
      mctx.imageSmoothingEnabled = true

      mctx.globalAlpha = 0.44 * strength
      mctx.drawImage(mip3.canvas, 0, 0, mw, mh)

      mctx.globalCompositeOperation = 'lighter'
      mctx.globalAlpha = 0.46 * strength
      mctx.drawImage(mip2.canvas, 0, 0, mw, mh)

      mctx.globalAlpha = 0.4 * strength
      mctx.drawImage(mip1.canvas, 0, 0, mw, mh)

      mctx.globalAlpha = 0.34 * strength
      mctx.drawImage(source.canvas, 0, 0, mw, mh)

      // One single additive blit onto the full-resolution main canvas.
      target.save()
      target.globalCompositeOperation = 'lighter'
      target.imageSmoothingEnabled = true
      target.globalAlpha = 1
      target.drawImage(merged.canvas, 0, 0, w, h)
      target.restore()
    },
  }
}
