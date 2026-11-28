import { GRID_H, GRID_W } from '../simulation.ts'
import type { BoardLayout } from './layout.ts'
import { PALETTE } from './palette.ts'

/**
 * The static backdrop: room, lacquered tray, brass rim and the cell checker.
 *
 * None of it changes during a run, so it is painted once into an offscreen
 * canvas (including the one soft shadow, which would be far too costly per
 * frame) and blitted each frame.
 */
export interface BoardCache {
  canvas: HTMLCanvasElement
  key: string
}

export function getBoardLayer(
  cache: BoardCache | undefined,
  width: number,
  height: number,
  layout: BoardLayout,
): BoardCache {
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const key = `${width}x${height}@${dpr}:${layout.cell}`
  if (cache && cache.key === key) return cache

  const canvas = cache?.canvas ?? document.createElement('canvas')
  canvas.width = Math.round(width * dpr)
  canvas.height = Math.round(height * dpr)
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    paintBackdrop(ctx, width, height, layout)
  }
  return { canvas, key }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function paintBackdrop(ctx: CanvasRenderingContext2D, width: number, height: number, layout: BoardLayout): void {
  const { originX: ox, originY: oy, cell, boardW, boardH } = layout

  // Room: a dark lacquer wall with one warm lamp somewhere above the board.
  const room = ctx.createLinearGradient(0, 0, 0, height)
  room.addColorStop(0, PALETTE.bgTop)
  room.addColorStop(1, PALETTE.bgBottom)
  ctx.fillStyle = room
  ctx.fillRect(0, 0, width, height)
  const lamp = ctx.createRadialGradient(width / 2, oy - boardH * 0.1, 0, width / 2, oy, Math.max(width, height) * 0.8)
  lamp.addColorStop(0, PALETTE.lamp)
  lamp.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = lamp
  ctx.fillRect(0, 0, width, height)

  const rim = Math.max(5, Math.round(cell * 0.3))
  const radius = Math.max(8, cell * 0.55)

  // Tray shadow, painted once.
  ctx.save()
  ctx.shadowColor = 'rgba(0, 0, 0, 0.65)'
  ctx.shadowBlur = cell * 1.6
  ctx.shadowOffsetY = cell * 0.5
  roundRect(ctx, ox - rim, oy - rim, boardW + rim * 2, boardH + rim * 2, radius + rim)
  ctx.fillStyle = PALETTE.rimDark
  ctx.fill()
  ctx.restore()

  // Brass rim: lit from above, so the top edge catches and the bottom falls off.
  const brass = ctx.createLinearGradient(0, oy - rim, 0, oy + boardH + rim)
  brass.addColorStop(0, PALETTE.rimLight)
  brass.addColorStop(0.06, PALETTE.rimMid)
  brass.addColorStop(0.7, '#6b4f29')
  brass.addColorStop(1, PALETTE.rimDark)
  roundRect(ctx, ox - rim, oy - rim, boardW + rim * 2, boardH + rim * 2, radius + rim)
  ctx.fillStyle = brass
  ctx.fill()
  ctx.strokeStyle = 'rgba(255, 236, 190, 0.35)'
  ctx.lineWidth = 1
  roundRect(ctx, ox - rim + 0.5, oy - rim + 0.5, boardW + rim * 2 - 1, boardH + rim * 2 - 1, radius + rim)
  ctx.stroke()

  // Tray.
  ctx.save()
  roundRect(ctx, ox, oy, boardW, boardH, radius)
  ctx.clip()
  ctx.fillStyle = PALETTE.tray
  ctx.fillRect(ox, oy, boardW, boardH)

  const inset = Math.max(1, cell * 0.05)
  const tile = Math.max(2, cell * 0.2)
  for (let y = 0; y < GRID_H; y++) {
    for (let x = 0; x < GRID_W; x++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? PALETTE.cellA : PALETTE.cellB
      roundRect(ctx, ox + x * cell + inset, oy + y * cell + inset, cell - inset * 2, cell - inset * 2, tile)
      ctx.fill()
    }
  }

  // Lacquer sheen: a broad soft highlight across the upper board, and an inner
  // shadow under the rim so the tray reads as recessed.
  const sheen = ctx.createLinearGradient(ox, oy, ox + boardW * 0.6, oy + boardH * 0.6)
  sheen.addColorStop(0, 'rgba(255, 245, 220, 0.07)')
  sheen.addColorStop(0.5, 'rgba(255, 245, 220, 0)')
  ctx.fillStyle = sheen
  ctx.fillRect(ox, oy, boardW, boardH)

  const inner = cell * 0.7
  const edges: [number, number, number, number, number, number, number, number][] = [
    [ox, oy, ox, oy + inner, ox, oy, boardW, inner],
    [ox, oy + boardH, ox, oy + boardH - inner, ox, oy + boardH - inner, boardW, inner],
    [ox, oy, ox + inner, oy, ox, oy, inner, boardH],
    [ox + boardW, oy, ox + boardW - inner, oy, ox + boardW - inner, oy, inner, boardH],
  ]
  for (const [x0, y0, x1, y1, rx, ry, rw, rh] of edges) {
    const g = ctx.createLinearGradient(x0, y0, x1, y1)
    g.addColorStop(0, 'rgba(0, 0, 0, 0.45)')
    g.addColorStop(1, 'rgba(0, 0, 0, 0)')
    ctx.fillStyle = g
    ctx.fillRect(rx, ry, rw, rh)
  }
  ctx.restore()

  // Four brass studs at the rim corners.
  const studs: [number, number][] = [
    [ox - rim / 2, oy - rim / 2], [ox + boardW + rim / 2, oy - rim / 2],
    [ox - rim / 2, oy + boardH + rim / 2], [ox + boardW + rim / 2, oy + boardH + rim / 2],
  ]
  for (const [sx, sy] of studs) {
    const stud = ctx.createRadialGradient(sx - rim * 0.2, sy - rim * 0.2, 0, sx, sy, rim * 0.9)
    stud.addColorStop(0, '#fff0c8')
    stud.addColorStop(0.5, PALETTE.rimMid)
    stud.addColorStop(1, PALETTE.rimDark)
    ctx.fillStyle = stud
    ctx.beginPath()
    ctx.arc(sx, sy, rim * 0.75, 0, Math.PI * 2)
    ctx.fill()
  }
}
