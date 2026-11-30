import { css, type Rgb } from './palette.ts'

/**
 * The lobby's screen-print language, for anything DESCENT draws on top of the
 * cave: cream paper tags, condensed ink type and a hard offset shadow in one
 * spot colour — the same treatment as the poster titles and the briefing.
 */

export const PAPER: Rgb = [239, 230, 211]
export const PAPER_DEEP: Rgb = [227, 215, 191]
export const INK: Rgb = [23, 24, 29]
export const INK_SOFT: Rgb = [60, 59, 58]
export const AMBER: Rgb = [255, 176, 0]
export const TOMATO: Rgb = [232, 82, 62]

export const POSTER_FONT = '"Big Shoulders Display", "Arial Narrow", "Segoe UI", sans-serif'

export interface TagStyle {
  fill?: Rgb
  border?: Rgb
  shadow?: Rgb
  /** Offset of the hard shadow, in screen pixels. */
  offset?: number
  borderWidth?: number
  alpha?: number
}

/** A centred print tag: hard offset shadow, flat fill, ink keyline. */
export function printTag(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  style: TagStyle = {},
): void {
  const offset = style.offset ?? 3
  const alpha = style.alpha ?? 1
  const left = Math.round(x - w / 2)
  const top = Math.round(y - h / 2)
  if (offset > 0) {
    ctx.fillStyle = css(style.shadow ?? AMBER, alpha)
    ctx.fillRect(left + offset, top + offset, w, h)
  }
  ctx.fillStyle = css(style.fill ?? PAPER, alpha)
  ctx.fillRect(left, top, w, h)
  const line = style.borderWidth ?? 2
  if (line > 0) {
    ctx.strokeStyle = css(style.border ?? INK, alpha)
    ctx.lineWidth = line
    ctx.strokeRect(left + line / 2, top + line / 2, w - line, h - line)
  }
}

/** Set a poster face at a pixel size and weight. */
export function posterFont(ctx: CanvasRenderingContext2D, size: number, weight = 900): void {
  ctx.font = `${weight} ${size}px ${POSTER_FONT}`
}

/** Letter-spacing for poster type, where the browser supports it on canvas. */
export function tracking(ctx: CanvasRenderingContext2D, px: number): void {
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${px}px`
}

/**
 * Whether the poster face has arrived. Cached canvas art keys on this, so a
 * legend baked in the fallback face is rebuilt once the real one loads.
 */
export function posterFontReady(): boolean {
  if (typeof document === 'undefined' || !document.fonts) return true
  try {
    return document.fonts.check(`900 20px "Big Shoulders Display"`)
  } catch {
    return true
  }
}
