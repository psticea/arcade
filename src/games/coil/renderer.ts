import { MAX_PHASE_CHARGES, type CoilState } from './simulation.ts'
import { renderParticles, type Juice } from '../../lib/juice.ts'
import { computeLayout, type BoardLayout } from './art/layout.ts'
import { getBoardLayer, type BoardCache } from './art/board.ts'
import { drawPickupLight, drawPickups } from './art/pickups.ts'
import { drawSnake } from './art/snake.ts'
import { PALETTE } from './art/palette.ts'
import type { CoilView } from './art/view.ts'

export interface RenderCache {
  board?: BoardCache
}

export function render(
  ctx: CanvasRenderingContext2D,
  state: CoilState,
  view: CoilView,
  juice: Juice,
  width: number,
  height: number,
  touch: boolean,
  cache: RenderCache,
): BoardLayout {
  const layout = computeLayout(width, height, touch)
  cache.board = getBoardLayer(cache.board, width, height, layout)

  const sx = juice.shakeX
  const sy = juice.shakeY
  ctx.fillStyle = PALETTE.bgBottom
  ctx.fillRect(0, 0, width, height)
  ctx.drawImage(cache.board.canvas, sx, sy, width, height)

  const { cell } = layout
  ctx.save()
  ctx.translate(layout.originX + sx, layout.originY + sy)

  if (view.bankFlash > 0) {
    ctx.fillStyle = PALETTE.gold
    ctx.globalAlpha = view.bankFlash * 0.1
    ctx.fillRect(0, 0, layout.boardW, layout.boardH)
    ctx.globalAlpha = 1
  }

  drawPickupLight(ctx, state, view, cell)
  if (!state.started) drawStartCue(ctx, state, view, cell)
  drawPickups(ctx, state, view, cell)

  const hot = state.pickups.find((p) => p.kind === 'hot')
  const lookAt = hot ? { x: (hot.x + 0.5) * cell, y: (hot.y + 0.5) * cell } : undefined
  drawSnake(ctx, state, view, cell, lookAt)

  renderParticles(ctx, juice.particles)
  drawPopups(ctx, view, cell, layout)

  if (view.deathAge >= 0 && state.cause !== 'timeup') {
    const t = Math.min(1, view.deathAge / 0.2)
    ctx.fillStyle = PALETTE.danger
    ctx.globalAlpha = 0.16 * (1 - Math.min(1, view.deathAge / 0.9)) * t
    ctx.fillRect(0, 0, layout.boardW, layout.boardH)
    ctx.globalAlpha = 1
  }
  ctx.restore()

  drawPhaseCharges(ctx, state, layout, touch)
  if (!state.started) drawStartHint(ctx, layout, touch, view)
  return layout
}

/** Four chevrons breathing around the waiting head: any direction starts. */
function drawStartCue(ctx: CanvasRenderingContext2D, state: CoilState, view: CoilView, cell: number): void {
  const head = state.snake[0]
  if (!head) return
  const cx = (head.x + 0.5) * cell
  const cy = (head.y + 0.5) * cell
  const pulse = (view.time * 1.4) % 1
  ctx.save()
  ctx.strokeStyle = PALETTE.text
  ctx.lineWidth = Math.max(2, cell * 0.09)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const [dx, dy] of [[0, -1], [1, 0], [-1, 0], [0, 1]] as const) {
    const d = cell * (1.05 + pulse * 0.5)
    const x = cx + dx * d
    const y = cy + dy * d
    const s = cell * 0.2
    ctx.globalAlpha = 0.75 * (1 - pulse)
    ctx.beginPath()
    ctx.moveTo(x - dy * s - dx * s, y - dx * s - dy * s)
    ctx.lineTo(x, y)
    ctx.lineTo(x + dy * s - dx * s, y + dx * s - dy * s)
    ctx.stroke()
  }
  ctx.restore()
}

function drawStartHint(ctx: CanvasRenderingContext2D, layout: BoardLayout, touch: boolean, view: CoilView): void {
  const x = layout.originX + layout.boardW / 2
  const y = layout.originY + layout.boardH * 0.82
  const text = touch ? 'SWIPE TO MOVE' : 'ARROWS TO MOVE'
  ctx.save()
  ctx.font = `700 ${Math.round(Math.max(12, layout.cell * 0.55))}px Orbitron, system-ui, sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  // A dark pill, so the hint stays legible even if a pickup sits beneath it.
  const w = ctx.measureText(text).width + layout.cell * 1.2
  const h = layout.cell * 1.3
  ctx.fillStyle = 'rgba(6, 10, 10, 0.8)'
  ctx.beginPath()
  ctx.roundRect(x - w / 2, y - h / 2, w, h, h / 2)
  ctx.fill()
  ctx.globalAlpha = 0.7 + 0.3 * Math.sin(view.time * 3)
  ctx.fillStyle = PALETTE.text
  ctx.fillText(text, x, y + 1)
  ctx.restore()
}

function drawPopups(ctx: CanvasRenderingContext2D, view: CoilView, cell: number, layout: BoardLayout): void {
  ctx.save()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  for (const popup of view.popups) {
    const k = popup.age / popup.life
    const rise = 1 - Math.pow(1 - Math.min(1, k * 1.6), 3)
    const scale = k < 0.12 ? 0.6 + (k / 0.12) * 0.5 : 1.1 - Math.min(0.1, (k - 0.12))
    const size = Math.round(popup.size * cell * scale)
    ctx.font = `800 ${size}px Orbitron, system-ui, sans-serif`
    const half = ctx.measureText(popup.text).width / 2 + 4
    const x = Math.max(half, Math.min(layout.boardW - half, (popup.x + 0.5) * cell))
    const y = Math.max(cell * 0.6, (popup.y + 0.5) * cell - rise * cell * 1.4)
    ctx.globalAlpha = k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1
    ctx.lineWidth = Math.max(3, size * 0.22)
    ctx.strokeStyle = 'rgba(8, 10, 10, 0.9)'
    ctx.strokeText(popup.text, x, y)
    ctx.fillStyle = popup.color
    ctx.fillText(popup.text, x, y)
  }
  ctx.restore()
}

/** PHASE charges as two pearls of light under the board's left corner. */
function drawPhaseCharges(
  ctx: CanvasRenderingContext2D,
  state: CoilState,
  layout: BoardLayout,
  touch: boolean,
): void {
  const r = Math.max(5, layout.cell * 0.24)
  const gap = r * 2.8
  const y = layout.originY + layout.boardH + Math.max(18, layout.cell * 0.9)
  const startX = layout.originX + r + 4
  ctx.save()
  for (let i = 0; i < MAX_PHASE_CHARGES; i++) {
    const x = startX + i * gap
    const filled = i < state.phaseCharges
    ctx.beginPath()
    ctx.moveTo(x, y - r)
    ctx.lineTo(x + r, y)
    ctx.lineTo(x, y + r)
    ctx.lineTo(x - r, y)
    ctx.closePath()
    if (filled) {
      ctx.fillStyle = state.phaseTimer > 0 && i === state.phaseCharges - 1 ? PALETTE.text : PALETTE.phase
      ctx.globalAlpha = 0.9
      ctx.fill()
    }
    ctx.globalAlpha = filled ? 1 : 0.35
    ctx.strokeStyle = PALETTE.phase
    ctx.lineWidth = 1.5
    ctx.stroke()
  }
  ctx.globalAlpha = state.phaseTimer > 0 ? 1 : 0.55
  ctx.fillStyle = PALETTE.phase
  ctx.font = `700 ${Math.round(Math.max(10, r * 1.6))}px Orbitron, system-ui, sans-serif`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  const label = state.phaseTimer > 0 ? 'PHASING' : touch ? 'PHASE' : 'PHASE · SPACE'
  ctx.fillText(label, startX + gap * (MAX_PHASE_CHARGES - 1) + r * 2, y)
  ctx.restore()
}
