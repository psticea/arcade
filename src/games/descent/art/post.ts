/**
 * DESCENT post-processing: fast mip-pyramid bloom and adaptive light map.
 *
 * Canvas `filter: blur(...)` runs a software Gaussian blur on mobile/headless
 * targets and can blow past a 16 ms budget at 3x pixel density. A bilinear
 * downsample-upsample pyramid produces a wide, multi-radius optical bloom with
 * zero filter passes, and merges the wide/mid/core glow on a tiny buffer so
 * the full-resolution canvas pays only a single additive blit.
 */

export interface FastBloom {
  readonly ctx: CanvasRenderingContext2D
  resize(width: number, height: number, coarse: boolean): void
  begin(): void
  composite(target: CanvasRenderingContext2D, width: number, height: number, strength: number): void
}

export interface AdaptiveLightMap {
  readonly ctx: CanvasRenderingContext2D
  resize(width: number, height: number, coarse: boolean): void
  begin(ambient: string): void
  composite(target: CanvasRenderingContext2D, width: number, height: number): void
}

interface Buffer {
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
}

function makeBuffer(w: number, h: number): Buffer {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(2, Math.ceil(w))
  canvas.height = Math.max(2, Math.ceil(h))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas 2D is not available for DESCENT post-processing')
  ctx.imageSmoothingEnabled = true
  return { canvas, ctx }
}

export function createFastBloom(width: number, height: number, coarse: boolean): FastBloom {
  let cssW = width
  let cssH = height
  let isCoarse = coarse
  let scale = coarse ? 0.28 : 0.4

  let source: Buffer
  let mip1: Buffer
  let mip2: Buffer
  let mip3: Buffer

  function allocate(w: number, h: number, coarseFlag: boolean): void {
    cssW = w
    cssH = h
    isCoarse = coarseFlag
    scale = coarseFlag ? 0.28 : 0.4
    const sw = Math.max(8, Math.ceil(w * scale))
    const sh = Math.max(8, Math.ceil(h * scale))
    source = makeBuffer(sw, sh)
    mip1 = makeBuffer(Math.max(4, Math.ceil(sw * 0.5)), Math.max(4, Math.ceil(sh * 0.5)))
    mip2 = makeBuffer(Math.max(3, Math.ceil(sw * 0.25)), Math.max(3, Math.ceil(sh * 0.25)))
    mip3 = makeBuffer(Math.max(2, Math.ceil(sw * 0.125)), Math.max(2, Math.ceil(sh * 0.125)))
  }

  allocate(width, height, coarse)

  return {
    get ctx() {
      return source.ctx
    },

    resize(nextW, nextH, nextCoarse) {
      if (nextW === cssW && nextH === cssH && nextCoarse === isCoarse) return
      allocate(nextW, nextH, nextCoarse)
    },

    begin() {
      source.ctx.setTransform(1, 0, 0, 1, 0, 0)
      source.ctx.clearRect(0, 0, source.canvas.width, source.canvas.height)
      source.ctx.setTransform(scale, 0, 0, scale, 0, 0)
    },

    composite(target, w, h, strength) {
      if (strength <= 0) return

      // Downsample pyramid: each step spreads highlights cleanly in hardware/bilinear space.
      mip1.ctx.globalCompositeOperation = 'source-over'
      mip1.ctx.globalAlpha = 1
      mip1.ctx.clearRect(0, 0, mip1.canvas.width, mip1.canvas.height)
      mip1.ctx.drawImage(source.canvas, 0, 0, mip1.canvas.width, mip1.canvas.height)

      mip2.ctx.globalCompositeOperation = 'source-over'
      mip2.ctx.globalAlpha = 1
      mip2.ctx.clearRect(0, 0, mip2.canvas.width, mip2.canvas.height)
      mip2.ctx.drawImage(mip1.canvas, 0, 0, mip2.canvas.width, mip2.canvas.height)

      mip3.ctx.globalCompositeOperation = 'source-over'
      mip3.ctx.globalAlpha = 1
      mip3.ctx.clearRect(0, 0, mip3.canvas.width, mip3.canvas.height)
      mip3.ctx.drawImage(mip2.canvas, 0, 0, mip3.canvas.width, mip3.canvas.height)

      // Merge wide, medium, and tight core onto mip1 (tiny buffer) before one blit to main.
      mip1.ctx.globalCompositeOperation = 'lighter'
      mip1.ctx.globalAlpha = 0.6
      mip1.ctx.drawImage(mip3.canvas, 0, 0, mip1.canvas.width, mip1.canvas.height)
      mip1.ctx.globalAlpha = 0.55
      mip1.ctx.drawImage(mip2.canvas, 0, 0, mip1.canvas.width, mip1.canvas.height)
      mip1.ctx.globalAlpha = 0.45
      mip1.ctx.drawImage(source.canvas, 0, 0, mip1.canvas.width, mip1.canvas.height)

      target.save()
      target.globalCompositeOperation = 'lighter'
      target.imageSmoothingEnabled = true
      target.globalAlpha = strength
      target.drawImage(mip1.canvas, 0, 0, w, h)
      target.restore()
    },
  }
}

export function createAdaptiveLightMap(width: number, height: number, coarse: boolean): AdaptiveLightMap {
  let cssW = width
  let cssH = height
  let isCoarse = coarse
  let scale = coarse ? 0.3 : 0.45
  let buffer = makeBuffer(Math.max(8, width * scale), Math.max(8, height * scale))

  function allocate(w: number, h: number, coarseFlag: boolean): void {
    cssW = w
    cssH = h
    isCoarse = coarseFlag
    scale = coarseFlag ? 0.3 : 0.45
    buffer = makeBuffer(Math.max(8, w * scale), Math.max(8, h * scale))
  }

  return {
    get ctx() {
      return buffer.ctx
    },

    resize(nextW, nextH, nextCoarse) {
      if (nextW === cssW && nextH === cssH && nextCoarse === isCoarse) return
      allocate(nextW, nextH, nextCoarse)
    },

    begin(ambient) {
      const { ctx, canvas } = buffer
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.globalCompositeOperation = 'source-over'
      ctx.globalAlpha = 1
      ctx.fillStyle = ambient
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.setTransform(scale, 0, 0, scale, 0, 0)
      ctx.globalCompositeOperation = 'lighter'
    },

    composite(target, w, h) {
      target.save()
      target.globalCompositeOperation = 'multiply'
      target.imageSmoothingEnabled = true
      target.drawImage(buffer.canvas, 0, 0, w, h)
      target.restore()
    },
  }
}
