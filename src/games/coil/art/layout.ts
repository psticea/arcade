import { GRID_H, GRID_W } from '../simulation.ts'

/**
 * Where the board sits on screen.
 *
 * The HUD overlays the top of the canvas and, on a phone, the PHASE button sits
 * in the bottom-right corner, so the board is fitted into the band between them
 * and sized by whichever axis runs out first. On a portrait phone that is the
 * width, so the board spans nearly edge to edge.
 */
export interface BoardLayout {
  originX: number
  originY: number
  cell: number
  boardW: number
  boardH: number
}

const TOP_RESERVE = 74
const BOTTOM_RESERVE_TOUCH = 146
const BOTTOM_RESERVE_DESK = 48
const SIDE_MARGIN = 12

/**
 * Where the shell's PHASE button sits on a touch screen, mirrored from the
 * `.touch-split` / `.touch-thrust` rules in theme.css so the canvas can ring
 * the button with its charges. The button is DOM, drawn over the canvas.
 */
export function phaseButton(width: number, height: number): { x: number; y: number; r: number } {
  const landscape = width > height && height <= 460
  const size = landscape ? 92 : width <= 380 ? 108 : 120
  return { x: width - 10 - size / 2, y: height - 8 - size / 2, r: size / 2 }
}

export function computeLayout(width: number, height: number, touch: boolean): BoardLayout {
  const top = height > 520 ? TOP_RESERVE : 56
  const bottom = touch ? BOTTOM_RESERVE_TOUCH : BOTTOM_RESERVE_DESK
  const availW = Math.max(60, width - SIDE_MARGIN * 2)
  const availH = Math.max(60, height - top - bottom)
  const cell = Math.max(4, Math.floor(Math.min(availW / GRID_W, availH / GRID_H) * 2) / 2)
  const boardW = cell * GRID_W
  const boardH = cell * GRID_H
  return {
    originX: Math.round((width - boardW) / 2),
    originY: Math.round(top + (availH - boardH) / 2),
    cell,
    boardW,
    boardH,
  }
}
