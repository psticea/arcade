import { GRID_W, type CoilState, type Pickup } from '../simulation.ts'
import { PALETTE } from './palette.ts'
import type { CoilView } from './view.ts'

/**
 * The two pickups, told apart by shape and temperature, not just hue:
 *
 * - **Ember** (hot): a flickering diamond throwing a warm pool of light and
 *   sparks. Feeds the pot and makes you faster.
 * - **Pearl** (safe): a calm round pearl. When there is a pot riding, a gold
 *   ring and the amount it would bank sit on it, so the choice is spelled out
 *   on the board exactly where the player is looking.
 */

function easeOutBack(t: number): number {
  const c = 1.9
  const k = t - 1
  return 1 + (c + 1) * k * k * k + c * k * k
}

export function drawPickupLight(ctx: CanvasRenderingContext2D, state: CoilState, view: CoilView, cell: number): void {
  for (const pickup of state.pickups) {
    if (pickup.kind !== 'hot') continue
    const x = (pickup.x + 0.5) * cell
    const y = (pickup.y + 0.5) * cell
    const flicker = 1 + Math.sin(view.time * 11) * 0.05 + Math.sin(view.time * 23) * 0.03
    const radius = cell * 2.6 * flicker
    const pool = ctx.createRadialGradient(x, y, 0, x, y, radius)
    pool.addColorStop(0, 'rgba(255, 150, 70, 0.30)')
    pool.addColorStop(0.45, 'rgba(255, 110, 50, 0.10)')
    pool.addColorStop(1, 'rgba(255, 90, 40, 0)')
    ctx.fillStyle = pool
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2)
  }
}

export function drawPickups(ctx: CanvasRenderingContext2D, state: CoilState, view: CoilView, cell: number): void {
  const pop = easeOutBack(Math.min(1, view.spawnAge / 0.28))
  for (const pickup of state.pickups) {
    if (pickup.kind === 'hot') drawEmber(ctx, pickup, view, cell, pop)
    else drawPearl(ctx, pickup, state, view, cell, pop)
  }
}

function drawEmber(ctx: CanvasRenderingContext2D, pickup: Pickup, view: CoilView, cell: number, pop: number): void {
  const x = (pickup.x + 0.5) * cell
  const y = (pickup.y + 0.5) * cell
  const t = view.time
  const flicker = 1 + Math.sin(t * 13) * 0.07 + Math.sin(t * 29 + 1) * 0.04
  const size = cell * 0.4 * flicker * pop

  // Sparks drifting up out of it.
  for (let k = 0; k < 4; k++) {
    const life = (t * 0.85 + k / 4) % 1
    const sx = x + Math.sin(k * 2.3 + t * 2.7) * cell * 0.22
    const sy = y - cell * 0.2 - life * cell * 0.95
    ctx.globalAlpha = (1 - life) * 0.9 * pop
    ctx.fillStyle = life < 0.4 ? PALETTE.hotCore : PALETTE.hotMid
    ctx.beginPath()
    ctx.arc(sx, sy, Math.max(0.8, cell * 0.06 * (1 - life)), 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.globalAlpha = 1

  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(Math.sin(t * 2.2) * 0.12)
  const diamond = () => {
    ctx.beginPath()
    ctx.moveTo(0, -size * 1.18)
    ctx.quadraticCurveTo(size * 0.35, -size * 0.35, size * 0.86, 0)
    ctx.quadraticCurveTo(size * 0.3, size * 0.45, 0, size)
    ctx.quadraticCurveTo(-size * 0.3, size * 0.45, -size * 0.86, 0)
    ctx.quadraticCurveTo(-size * 0.35, -size * 0.35, 0, -size * 1.18)
    ctx.closePath()
  }
  diamond()
  ctx.fillStyle = PALETTE.hotDeep
  ctx.lineWidth = Math.max(2, cell * 0.12)
  ctx.lineJoin = 'round'
  ctx.strokeStyle = PALETTE.hotDeep
  ctx.stroke()
  const fill = ctx.createRadialGradient(0, size * 0.25, 0, 0, 0, size * 1.2)
  fill.addColorStop(0, PALETTE.hotCore)
  fill.addColorStop(0.35, PALETTE.hotMid)
  fill.addColorStop(1, PALETTE.hotEdge)
  ctx.fillStyle = fill
  ctx.fill()
  ctx.restore()
}

function drawPearl(
  ctx: CanvasRenderingContext2D,
  pickup: Pickup,
  state: CoilState,
  view: CoilView,
  cell: number,
  pop: number,
): void {
  const x = (pickup.x + 0.5) * cell
  const y = (pickup.y + 0.5) * cell
  const r = cell * 0.4 * pop

  ctx.globalAlpha = 0.4
  ctx.fillStyle = '#000000'
  ctx.beginPath()
  ctx.ellipse(x + cell * 0.04, y + cell * 0.22, r * 0.95, r * 0.4, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.globalAlpha = 1

  const pearl = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r)
  pearl.addColorStop(0, PALETTE.pearlLight)
  pearl.addColorStop(0.55, PALETTE.pearlMid)
  pearl.addColorStop(1, PALETTE.pearlShade)
  ctx.fillStyle = pearl
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = 'rgba(20, 30, 45, 0.7)'
  ctx.lineWidth = Math.max(1, cell * 0.05)
  ctx.stroke()

  if (state.pot <= 0 || !state.alive) return

  // The pot is riding: ring the pearl in gold — the ring is the fuse, burning
  // down clockwise — and show what eating it would bank.
  const left = state.fuseMax > 0 ? Math.max(0, state.fuse / state.fuseMax) : 1
  const urgent = state.fuse < 1.2
  const breathe = 0.5 + 0.5 * Math.sin(view.time * (urgent ? 16 : 5))
  const ringR = cell * (0.62 + breathe * 0.05) * pop
  ctx.lineWidth = Math.max(2, cell * 0.11)
  ctx.lineCap = 'round'
  ctx.strokeStyle = 'rgba(243, 210, 122, 0.18)'
  ctx.beginPath()
  ctx.arc(x, y, ringR, 0, Math.PI * 2)
  ctx.stroke()
  ctx.strokeStyle = urgent ? PALETTE.hotEdge : PALETTE.gold
  ctx.globalAlpha = 0.7 + breathe * 0.3
  ctx.beginPath()
  ctx.arc(x, y, ringR, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * left)
  ctx.stroke()
  ctx.globalAlpha = 1

  const label = `+${state.pot}`
  const size = Math.round(Math.max(11, cell * 0.52))
  ctx.font = `700 ${size}px Orbitron, system-ui, sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const above = pickup.y > 0
  const ly = above ? y - cell * 1.1 : y + cell * 1.1
  const half = ctx.measureText(label).width / 2 + 3
  const lx = Math.max(half, Math.min(GRID_W * cell - half, x))
  ctx.lineWidth = 4
  ctx.strokeStyle = 'rgba(8, 12, 12, 0.85)'
  ctx.strokeText(label, lx, ly)
  ctx.fillStyle = PALETTE.gold
  ctx.fillText(label, lx, ly)
}
