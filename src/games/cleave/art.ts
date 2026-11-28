import {
  CAPTURE_CELLS, CLAIMED, COLS, INTERIOR, QIX_HIT, ROWS,
  index, isCoast, type CleaveState, type Qix,
} from './simulation.ts'
import { clamp } from '../../lib/math.ts'
import * as P from './palette.ts'

/** Deterministic tiny hash in [0, 1) for static sand details (shells, pebbles). */
function cellHash(x: number, y: number, salt = 0): number {
  let h = (x * 374761393 + y * 668265263 + salt * 1442695041) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/**
 * Paint the static water + claimed sandbar + boardwalk layer to an offscreen
 * canvas whenever `state.version` changes.
 */
export function paintBoard(
  ctx: CanvasRenderingContext2D,
  state: CleaveState,
  cell: number,
  biome: P.Biome,
): void {
  const { grid, edge } = state
  const w = COLS * cell
  const h = ROWS * cell

  // 1. Sunlit open ocean depth gradient + subtle nautical chart dots.
  const sea = ctx.createRadialGradient(w * 0.45, h * 0.35, cell * 2, w * 0.5, h * 0.5, Math.max(w, h) * 0.78)
  sea.addColorStop(0, biome.seaInner)
  sea.addColorStop(1, biome.seaOuter)
  ctx.fillStyle = sea
  ctx.fillRect(0, 0, w, h)

  // Subtle sea-chart depth ripples and navigation grid dots.
  ctx.save()
  ctx.strokeStyle = 'rgba(180, 238, 255, 0.08)'
  ctx.lineWidth = Math.max(1, cell * 0.12)
  for (let y = 3; y < ROWS - 2; y += 5) {
    ctx.beginPath()
    for (let x = 1; x < COLS - 1; x += 2) {
      const px = (x + 0.5) * cell
      const py = (y + 0.5) * cell + Math.sin(x * 0.6 + y) * cell * 0.3
      if (x === 1) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    }
    ctx.stroke()
  }
  ctx.fillStyle = 'rgba(215, 245, 255, 0.12)'
  for (let y = 2; y < ROWS - 1; y += 3) {
    for (let x = 2; x < COLS - 1; x += 3) {
      if (grid[index(x, y)] === CLAIMED) continue
      ctx.beginPath()
      ctx.arc((x + 0.5) * cell, (y + 0.5) * cell, Math.max(0.8, cell * 0.08), 0, Math.PI * 2)
      ctx.fill()
    }
  }
  ctx.restore()

  // 2. Build horizontal runs path for claimed sandbar.
  const runs = new Path2D()
  for (let y = 0; y < ROWS; y++) {
    let start = -1
    for (let x = 0; x <= COLS; x++) {
      const claimed = x < COLS && grid[index(x, y)] === CLAIMED
      if (claimed && start < 0) start = x
      if (!claimed && start >= 0) {
        runs.rect(start * cell, y * cell, (x - start) * cell + 0.4, cell + 0.4)
        start = -1
      }
    }
  }

  // Build coastline segments once for shallow surf halo, foam, and dark ink border.
  const coastPath = new Path2D()
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      if (grid[index(x, y)] !== CLAIMED) continue
      const px = x * cell
      const py = y * cell
      if (x > 0 && grid[index(x - 1, y)] !== CLAIMED) { coastPath.moveTo(px, py); coastPath.lineTo(px, py + cell) }
      if (x < COLS - 1 && grid[index(x + 1, y)] !== CLAIMED) { coastPath.moveTo(px + cell, py); coastPath.lineTo(px + cell, py + cell) }
      if (y > 0 && grid[index(x, y - 1)] !== CLAIMED) { coastPath.moveTo(px, py); coastPath.lineTo(px + cell, py) }
      if (y < ROWS - 1 && grid[index(x, y + 1)] !== CLAIMED) { coastPath.moveTo(px, py + cell); coastPath.lineTo(px + cell, py + cell) }
    }
  }

  // 3. Shallow turquoise surf band glowing just outside the coast in the water.
  ctx.save()
  ctx.strokeStyle = biome.shallow
  ctx.globalAlpha = 0.42
  ctx.lineWidth = Math.max(4, cell * 1.1)
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.stroke(coastPath)
  ctx.restore()

  // 4. Warm sunlit sandbar fill + clipped contour bands + storybook beach details.
  ctx.save()
  ctx.fillStyle = biome.sand
  ctx.fill(runs)
  ctx.clip(runs)

  // Soft diagonal warm sand ripples.
  ctx.strokeStyle = biome.sandAccent
  ctx.globalAlpha = 0.55
  ctx.lineWidth = Math.max(1.2, cell * 0.22)
  ctx.beginPath()
  const spacing = Math.max(7, cell * 1.25)
  for (let d = -h; d < w + h; d += spacing) {
    ctx.moveTo(d, h)
    ctx.lineTo(d + h * 0.7, 0)
  }
  ctx.stroke()

  // Tiny deterministic coastal pebbles, shells & occasional tiny starfish on interior sand.
  ctx.globalAlpha = 1
  for (let y = 1; y < ROWS - 1; y++) {
    for (let x = 1; x < COLS - 1; x++) {
      const c = index(x, y)
      if (grid[c] !== CLAIMED || edge[c] === 1 || isCoast(grid, c)) continue
      const r = cellHash(x, y, state.level)
      if (r < 0.014) {
        // Tiny warm-coral five-point starfish resting on the sand.
        const px = (x + 0.5) * cell
        const py = (y + 0.5) * cell
        const rad = cell * 0.42
        const rot = cellHash(x, y, 6) * Math.PI * 2
        ctx.save()
        ctx.translate(px, py)
        ctx.rotate(rot)
        ctx.beginPath()
        for (let k = 0; k < 10; k++) {
          const a = (k / 10) * Math.PI * 2
          const rr = k % 2 === 0 ? rad : rad * 0.44
          if (k === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr)
          else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr)
        }
        ctx.closePath()
        ctx.fillStyle = '#e87a5d'
        ctx.globalAlpha = 0.65
        ctx.fill()
        ctx.restore()
      } else if (r < 0.095) {
        const px = (x + 0.25 + cellHash(x, y, 2) * 0.5) * cell
        const py = (y + 0.25 + cellHash(x, y, 3) * 0.5) * cell
        const rad = cell * (0.14 + cellHash(x, y, 4) * 0.14)
        ctx.fillStyle = r < 0.05 ? biome.sandDetail : biome.foam
        ctx.globalAlpha = r < 0.05 ? 0.55 : 0.68
        ctx.beginPath()
        ctx.ellipse(px, py, rad * 1.2, rad * 0.85, cellHash(x, y, 5) * Math.PI, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  }

  // Creamy seafoam rim along the inside of the shoreline.
  ctx.strokeStyle = biome.foam
  ctx.globalAlpha = 0.9
  ctx.lineWidth = Math.max(2, cell * 0.42)
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.stroke(coastPath)

  // 5. Wooden boardwalks along buried walkable trails (`edge` cells inland).
  const railW = Math.max(2.6, cell * 0.52)
  const railPath = new Path2D()
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const c = index(x, y)
      if (!edge[c] || isCoast(grid, c)) continue
      const cx = (x + 0.5) * cell
      const cy = (y + 0.5) * cell
      if (x < COLS - 1 && edge[c + 1]) { railPath.moveTo(cx, cy); railPath.lineTo(cx + cell, cy) }
      if (y < ROWS - 1 && edge[c + COLS]) { railPath.moveTo(cx, cy); railPath.lineTo(cx, cy + cell) }
      if (x > 0 && edge[c - 1] && isCoast(grid, c - 1)) { railPath.moveTo(cx, cy); railPath.lineTo(cx - cell, cy) }
      if (y > 0 && edge[c - COLS] && isCoast(grid, c - COLS)) { railPath.moveTo(cx, cy); railPath.lineTo(cx, cy - cell) }
    }
  }
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.strokeStyle = P.BOARDWALK_DARK
  ctx.lineWidth = railW + Math.max(1.4, cell * 0.16)
  ctx.stroke(railPath)
  ctx.strokeStyle = P.BOARDWALK
  ctx.lineWidth = railW
  ctx.stroke(railPath)
  // Cross-plank dashes for boardwalk texture.
  ctx.setLineDash([Math.max(1.5, cell * 0.18), Math.max(2.5, cell * 0.34)])
  ctx.strokeStyle = 'rgba(72, 42, 18, 0.45)'
  ctx.lineWidth = railW * 0.85
  ctx.stroke(railPath)
  ctx.setLineDash([])

  ctx.restore()

  // 6. Crisp storybook dark-ink coastline on top of everything.
  ctx.save()
  ctx.strokeStyle = P.INK
  ctx.lineWidth = Math.max(1.6, cell * 0.18)
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.stroke(coastPath)
  ctx.restore()
}

/** Sunlit underwater caustic ribbons (skipped when reduced motion is enabled). */
export function drawCaustics(
  ctx: CanvasRenderingContext2D,
  state: CleaveState,
  cell: number,
  time: number,
  reducedMotion: boolean,
): void {
  if (reducedMotion) return
  const w = COLS * cell
  const h = ROWS * cell
  ctx.save()
  ctx.strokeStyle = 'rgba(205, 248, 255, 0.08)'
  ctx.lineWidth = Math.max(1.2, cell * 0.18)
  ctx.lineCap = 'round'
  // Clip to open water via subtle shimmer arcs across the board, kept very light.
  const bands = 6
  for (let i = 0; i < bands; i++) {
    const baseY = ((i + 0.5) / bands) * h
    ctx.beginPath()
    for (let x = cell; x <= w - cell; x += cell * 2.5) {
      const cx = clamp(Math.floor(x / cell), 0, COLS - 1)
      const cy = clamp(Math.floor(baseY / cell), 0, ROWS - 1)
      if (state.grid[index(cx, cy)] === CLAIMED) continue
      const y = baseY + Math.sin(x * 0.045 + time * 1.15 + i * 1.9) * cell * 0.65
      ctx.moveTo(x - cell * 0.9, y)
      ctx.quadraticCurveTo(x, y - cell * 0.3, x + cell * 0.9, y)
    }
    ctx.stroke()
  }
  ctx.restore()
}

/** Little wooden tugboat / skiff pointing along +x. */
export function drawBoat(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  size: number,
  options: { wake?: number; surging?: boolean; drawing?: boolean; time?: number } = {},
): void {
  const { wake = 0, surging = false, drawing = false, time = 0 } = options
  const inkW = Math.max(1.4, size * 0.14)

  ctx.save()
  ctx.translate(x, y)

  // Grounding drop shadow (world-space offset, independent of boat heading).
  ctx.save()
  ctx.translate(size * 0.12, size * 0.18)
  ctx.rotate(angle)
  boatHullPath(ctx, size)
  ctx.fillStyle = P.WATER_SHADOW
  ctx.fill()
  ctx.restore()

  ctx.rotate(angle)

  // V-shaped seafoam wake behind the stern.
  if (wake > 0) {
    const len = size * (0.7 + wake * 0.9) * (0.9 + Math.sin(time * 32) * 0.1)
    const spread = size * (0.48 + wake * 0.25)
    ctx.save()
    ctx.beginPath()
    ctx.moveTo(-size * 0.65, -size * 0.26)
    ctx.lineTo(-size * 0.65 - len, -spread)
    ctx.lineTo(-size * 0.65 - len * 0.72, 0)
    ctx.lineTo(-size * 0.65 - len, spread)
    ctx.lineTo(-size * 0.65, size * 0.26)
    ctx.closePath()
    ctx.fillStyle = surging ? P.BOAT_SURGE : 'rgba(255, 252, 244, 0.85)'
    ctx.globalAlpha = surging ? 0.92 : 0.75
    ctx.fill()
    ctx.restore()
  }

  // Hull base.
  boatHullPath(ctx, size)
  ctx.fillStyle = P.BOAT_HULL
  ctx.fill()

  // Subtle lower hull shading along bottom edge.
  ctx.save()
  ctx.clip()
  ctx.fillStyle = P.BOAT_SHADE
  ctx.fillRect(-size, 0, size * 2.2, size)
  ctx.restore()

  // Red gunwale stripe along the bow rim.
  boatHullPath(ctx, size * 0.8)
  ctx.strokeStyle = surging ? P.BOAT_SURGE : drawing ? P.LINE_CORE : P.BOAT_TRIM
  ctx.lineWidth = Math.max(1.4, size * 0.18)
  ctx.stroke()

  // Outer dark storybook ink outline.
  boatHullPath(ctx, size)
  ctx.strokeStyle = P.INK
  ctx.lineWidth = inkW
  ctx.lineJoin = 'round'
  ctx.stroke()

  // Cabin roof + bright teal window.
  ctx.beginPath()
  ctx.roundRect(-size * 0.42, -size * 0.34, size * 0.72, size * 0.68, size * 0.22)
  ctx.fillStyle = P.BOAT_CABIN
  ctx.fill()
  ctx.strokeStyle = P.INK
  ctx.lineWidth = Math.max(1, size * 0.1)
  ctx.stroke()

  // Specular highlight on cabin glass.
  ctx.beginPath()
  ctx.ellipse(size * 0.04, -size * 0.14, size * 0.18, size * 0.08, -0.2, 0, Math.PI * 2)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.75)'
  ctx.fill()

  // Warm bow lantern dot so nose direction is unmistakable at any size.
  ctx.beginPath()
  ctx.arc(size * 0.66, 0, Math.max(1.5, size * 0.16), 0, Math.PI * 2)
  ctx.fillStyle = surging ? '#ffffff' : P.GOLD
  ctx.fill()
  ctx.strokeStyle = P.INK
  ctx.lineWidth = Math.max(0.9, size * 0.08)
  ctx.stroke()

  ctx.restore()
}

function boatHullPath(ctx: CanvasRenderingContext2D, size: number): void {
  ctx.beginPath()
  ctx.moveTo(size * 1.05, 0)
  ctx.quadraticCurveTo(size * 0.55, size * 0.74, -size * 0.58, size * 0.62)
  ctx.lineTo(-size * 0.75, size * 0.38)
  ctx.lineTo(-size * 0.75, -size * 0.38)
  ctx.lineTo(-size * 0.58, -size * 0.62)
  ctx.quadraticCurveTo(size * 0.55, -size * 0.74, size * 1.05, 0)
  ctx.closePath()
}

/**
 * Expressive storybook jellyfish (Qix).
 * Its round bell matches `QIX_HIT * cell` exactly so collision is 100% honest.
 * Eyes track the player (or lock onto the live line when alerted), it scowls
 * when chasing, and panics with flying sweat beads when cornered.
 */
export function drawJellyfish(
  ctx: CanvasRenderingContext2D,
  q: Qix,
  i: number,
  time: number,
  cell: number,
  player: { x: number; y: number },
  danger: number,
  reducedMotion: boolean,
): void {
  const R = QIX_HIT * cell
  const x = q.x * cell
  const y = q.y * cell
  const t = (reducedMotion ? 0 : time * (6 + q.alert * 5)) + i * 2.1
  const scared = q.room <= Math.max(CAPTURE_CELLS * 2.4, INTERIOR * 0.28)
  const hunting = !scared && (q.alert > 0.25 || danger > 0.22)
  const tilt = clamp(Math.cos(q.heading), -1, 1) * 0.16

  ctx.save()
  ctx.translate(x, y)

  // Soft underwater contact shadow beneath the bell.
  ctx.beginPath()
  ctx.arc(R * 0.12, R * 0.2, R * 1.02, 0, Math.PI * 2)
  ctx.fillStyle = P.WATER_SHADOW
  ctx.fill()

  // Lock-on alert ripple when the jellyfish is actively pursuing a long line!
  if (hunting && q.alert > 0.25) {
    const pulse = reducedMotion ? 0.5 : (time * 2.4 + i * 0.4) % 1
    ctx.beginPath()
    ctx.arc(0, 0, R * (1.06 + pulse * 0.65), 0, Math.PI * 2)
    ctx.strokeStyle = P.JELLY_ALERT
    ctx.globalAlpha = (1 - pulse) * 0.7 * q.alert
    ctx.lineWidth = Math.max(1.5, cell * 0.2)
    ctx.stroke()
    ctx.globalAlpha = 1
  }

  ctx.rotate(tilt)

  // Trailing ribbon tentacles (decoration only, clearly thinner than the inked bell).
  ctx.save()
  ctx.lineCap = 'round'
  for (let k = 0; k < 5; k++) {
    const bx = (-0.52 + k * 0.26) * R
    const by = Math.sqrt(Math.max(0, R * R - bx * bx)) * 0.88
    ctx.beginPath()
    ctx.moveTo(bx, by)
    for (let s = 1; s <= 3; s++) {
      const sy = by + s * R * 0.19
      const sx = bx + Math.sin(t + k * 1.4 + s * 0.9) * R * 0.09 * s
      ctx.lineTo(sx, sy)
    }
    ctx.strokeStyle = P.INK
    ctx.globalAlpha = 0.55
    ctx.lineWidth = Math.max(2.2, R * 0.18)
    ctx.stroke()
    ctx.strokeStyle = hunting ? P.JELLY_ALERT : P.JELLY_LIGHT
    ctx.globalAlpha = 0.88
    ctx.lineWidth = Math.max(1.2, R * 0.09)
    ctx.stroke()
  }
  ctx.restore()

  // Circular bell dome (exact hitbox!).
  const domeGrad = ctx.createRadialGradient(-R * 0.3, -R * 0.35, R * 0.1, 0, 0, R)
  domeGrad.addColorStop(0, P.JELLY_LIGHT)
  domeGrad.addColorStop(0.55, hunting ? '#df58c8' : P.JELLY_DOME)
  domeGrad.addColorStop(1, P.JELLY_DEEP)
  ctx.beginPath()
  ctx.arc(0, 0, R, 0, Math.PI * 2)
  ctx.fillStyle = domeGrad
  ctx.fill()

  // Scalloped skirt line inside the lower half.
  ctx.save()
  ctx.beginPath()
  const hem = R * 0.44
  const scallops = 4
  const half = R * 0.88
  ctx.moveTo(half, hem)
  for (let k = 0; k < scallops; k++) {
    const x0 = half - (k * 2 * half) / scallops
    const x1 = half - ((k + 1) * 2 * half) / scallops
    const sway = Math.sin(t + k) * R * 0.05
    ctx.quadraticCurveTo((x0 + x1) / 2, hem + R * 0.22 + sway, x1, hem)
  }
  ctx.strokeStyle = 'rgba(255, 240, 255, 0.72)'
  ctx.lineWidth = Math.max(1.2, R * 0.09)
  ctx.stroke()
  ctx.restore()

  // Bright glossy top highlight crescent.
  ctx.beginPath()
  ctx.ellipse(-R * 0.28, -R * 0.48, R * 0.34, R * 0.16, -0.5, 0, Math.PI * 2)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.52)'
  ctx.fill()

  // Crisp dark storybook ink outline around the exact collision circle.
  ctx.beginPath()
  ctx.arc(0, 0, R, 0, Math.PI * 2)
  ctx.strokeStyle = P.INK
  ctx.lineWidth = Math.max(1.8, R * 0.13)
  ctx.stroke()

  // Expressive face — pupils track the boat or its locked line target.
  const aimX = hunting ? q.targetX : player.x
  const aimY = hunting ? q.targetY : player.y
  const lookX = clamp((aimX - q.x) / 6, -1, 1)
  const lookY = clamp((aimY - q.y) / 6, -1, 1)
  const eyeR = R * (scared ? 0.27 : 0.23)
  const jitter = scared && !reducedMotion ? Math.sin(time * 40) * R * 0.03 : 0

  for (const side of [-1, 1]) {
    const ex = side * R * 0.35 + jitter
    const ey = -R * 0.08
    ctx.beginPath()
    ctx.ellipse(ex, ey, eyeR, eyeR * 1.18, 0, 0, Math.PI * 2)
    ctx.fillStyle = '#ffffff'
    ctx.fill()
    ctx.strokeStyle = P.INK
    ctx.lineWidth = Math.max(1, R * 0.07)
    ctx.stroke()

    // Pupil + tiny white catchlight.
    const px = ex + lookX * eyeR * 0.38
    const py = ey + lookY * eyeR * 0.42
    const pr = scared ? eyeR * 0.34 : eyeR * 0.56
    ctx.beginPath()
    ctx.arc(px, py, pr, 0, Math.PI * 2)
    ctx.fillStyle = P.INK
    ctx.fill()
    ctx.beginPath()
    ctx.arc(px - pr * 0.3, py - pr * 0.3, Math.max(0.7, pr * 0.28), 0, Math.PI * 2)
    ctx.fillStyle = '#ffffff'
    ctx.fill()

    // Expressive eyebrows: worried inner-high arches when cornered, fierce V-scowl when hunting.
    ctx.beginPath()
    if (scared) {
      ctx.moveTo(ex - side * eyeR * 0.75, ey - eyeR * 1.65)
      ctx.lineTo(ex + side * eyeR * 0.95, ey - eyeR * 1.12)
    } else if (hunting) {
      ctx.moveTo(ex - side * eyeR * 1.05, ey - eyeR * 1.0)
      ctx.lineTo(ex + side * eyeR * 0.9, ey - eyeR * 1.58)
    }
    ctx.strokeStyle = P.INK
    ctx.lineWidth = Math.max(1.4, R * 0.11)
    ctx.lineCap = 'round'
    ctx.stroke()
  }

  // Mouth: worried "o" when cornered, jagged snarl when hunting, friendly grin otherwise.
  ctx.beginPath()
  ctx.strokeStyle = P.INK
  ctx.lineWidth = Math.max(1.3, R * 0.09)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  if (scared) {
    ctx.ellipse(0, R * 0.28, R * 0.11, R * 0.14 + Math.sin(t * 2) * R * 0.02, 0, 0, Math.PI * 2)
    ctx.fillStyle = '#531b66'
    ctx.fill()
    ctx.stroke()
  } else if (hunting) {
    const mw = R * 0.34
    ctx.moveTo(-mw, R * 0.25)
    for (let k = 1; k <= 6; k++) {
      ctx.lineTo(-mw + (k * 2 * mw) / 6, R * (k % 2 === 0 ? 0.25 : 0.35))
    }
    ctx.stroke()
  } else {
    ctx.arc(0, R * 0.14, R * 0.21, Math.PI * 0.18, Math.PI * 0.82)
    ctx.stroke()
  }

  // Flying sweat bead when cornered!
  if (scared) {
    const drop = reducedMotion ? 0.35 : (time * 1.6) % 1
    const sx = R * 1.02
    const sy = -R * 0.42 + drop * R * 0.58
    ctx.beginPath()
    ctx.moveTo(sx, sy - R * 0.22)
    ctx.quadraticCurveTo(sx + R * 0.16, sy + R * 0.06, sx, sy + R * 0.14)
    ctx.quadraticCurveTo(sx - R * 0.16, sy + R * 0.06, sx, sy - R * 0.22)
    ctx.fillStyle = P.JELLY_SWEAT
    ctx.globalAlpha = 1 - drop * 0.78
    ctx.fill()
    ctx.strokeStyle = P.INK
    ctx.lineWidth = Math.max(1, R * 0.07)
    ctx.stroke()
    ctx.globalAlpha = 1
  }

  ctx.restore()
}

/** Snappy coastal Reef Crab (Sparx) patrolling the sand & boardwalks. */
export function drawCrab(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  cell: number,
  time: number,
  indexNum: number,
  player: { x: number; y: number },
  cx: number,
  cy: number,
  reducedMotion: boolean,
): void {
  const r = cell * 0.98
  const snap = reducedMotion ? 0 : Math.sin(time * 11 + indexNum * 2.7)
  const scuttle = reducedMotion ? 0 : Math.sin(time * 16 + indexNum * 3) * r * 0.08

  ctx.save()
  ctx.translate(x, y + scuttle * 0.5)

  // Contact shadow on the sand.
  ctx.beginPath()
  ctx.ellipse(r * 0.1, r * 0.26, r * 1.05, r * 0.72, 0, 0, Math.PI * 2)
  ctx.fillStyle = P.LAND_SHADOW
  ctx.fill()

  // Scuttling legs on left & right.
  ctx.strokeStyle = P.INK
  ctx.lineWidth = Math.max(1.5, r * 0.18)
  ctx.lineCap = 'round'
  for (const side of [-1, 1]) {
    for (let leg = 0; leg < 3; leg++) {
      const ly = (-0.1 + leg * 0.28) * r
      const wiggle = Math.sin(time * 18 + leg * 2 + side) * r * (reducedMotion ? 0 : 0.12)
      ctx.beginPath()
      ctx.moveTo(side * r * 0.65, ly)
      ctx.lineTo(side * r * 1.18, ly + r * 0.16 + wiggle)
      ctx.stroke()
    }
  }

  // Two raised snapping pincers up front.
  for (const side of [-1, 1]) {
    const px = side * r * 0.85
    const py = -r * 0.72 - Math.abs(snap) * r * 0.12
    ctx.beginPath()
    ctx.moveTo(side * r * 0.52, -r * 0.35)
    ctx.lineTo(px, py)
    ctx.strokeStyle = P.INK
    ctx.lineWidth = Math.max(2, r * 0.24)
    ctx.stroke()

    ctx.beginPath()
    ctx.arc(px, py, r * 0.34, 0.25 * Math.PI, 1.85 * Math.PI)
    ctx.lineTo(px, py)
    ctx.closePath()
    ctx.fillStyle = P.CRAB_SHELL
    ctx.fill()
    ctx.strokeStyle = P.INK
    ctx.lineWidth = Math.max(1.2, r * 0.13)
    ctx.stroke()
  }

  // Oval crab shell carapace.
  ctx.beginPath()
  ctx.ellipse(0, 0, r * 0.95, r * 0.72, 0, 0, Math.PI * 2)
  ctx.fillStyle = P.CRAB_SHELL
  ctx.fill()

  // Top warm highlight.
  ctx.beginPath()
  ctx.ellipse(-r * 0.15, -r * 0.22, r * 0.45, r * 0.22, -0.2, 0, Math.PI * 2)
  ctx.fillStyle = P.CRAB_LIGHT
  ctx.fill()

  // Ink border.
  ctx.beginPath()
  ctx.ellipse(0, 0, r * 0.95, r * 0.72, 0, 0, Math.PI * 2)
  ctx.strokeStyle = P.INK
  ctx.lineWidth = Math.max(1.5, r * 0.15)
  ctx.stroke()

  // Glaring stalked eyes looking at the boat.
  const lookX = clamp((player.x - cx) / 5, -1, 1) * r * 0.11
  const lookY = clamp((player.y - cy) / 5, -1, 1) * r * 0.11
  for (const side of [-1, 1]) {
    const ex = side * r * 0.34
    const ey = -r * 0.22
    ctx.beginPath()
    ctx.arc(ex, ey, r * 0.24, 0, Math.PI * 2)
    ctx.fillStyle = '#ffffff'
    ctx.fill()
    ctx.strokeStyle = P.INK
    ctx.lineWidth = Math.max(1, r * 0.1)
    ctx.stroke()

    ctx.beginPath()
    ctx.arc(ex + lookX, ey + lookY, r * 0.12, 0, Math.PI * 2)
    ctx.fillStyle = P.INK
    ctx.fill()

    // Determined little brow!
    ctx.beginPath()
    ctx.moveTo(ex - side * r * 0.24, ey - r * 0.3)
    ctx.lineTo(ex + side * r * 0.16, ey - r * 0.14)
    ctx.strokeStyle = P.INK
    ctx.lineWidth = Math.max(1.1, r * 0.12)
    ctx.stroke()
  }

  ctx.restore()
}

/** Luminous golden sea pearl nestled in a scalloped pink shell. */
export function drawPearl(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  time: number,
  indexNum: number,
  alpha = 1,
): void {
  const s = size
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.translate(x, y)

  // Soft sunlit halo on the water.
  ctx.beginPath()
  ctx.arc(0, 0, s * 0.95, 0, Math.PI * 2)
  ctx.fillStyle = 'rgba(255, 226, 110, 0.24)'
  ctx.fill()

  // Open scalloped shell behind/under the pearl.
  ctx.beginPath()
  ctx.ellipse(0, s * 0.16, s * 0.72, s * 0.46, 0, 0, Math.PI * 2)
  ctx.fillStyle = P.PEARL_SHELL
  ctx.fill()
  ctx.strokeStyle = P.INK
  ctx.lineWidth = Math.max(1.2, s * 0.12)
  ctx.stroke()

  // Inner golden pearl sphere.
  const grad = ctx.createRadialGradient(-s * 0.18, -s * 0.22, s * 0.05, 0, -s * 0.04, s * 0.48)
  grad.addColorStop(0, '#ffffff')
  grad.addColorStop(0.45, P.PEARL_CORE)
  grad.addColorStop(1, P.PEARL_GOLD)
  ctx.beginPath()
  ctx.arc(0, -s * 0.04, s * 0.46, 0, Math.PI * 2)
  ctx.fillStyle = grad
  ctx.fill()
  ctx.strokeStyle = P.INK
  ctx.lineWidth = Math.max(1.1, s * 0.1)
  ctx.stroke()

  // Periodic four-point star twinkle.
  const tw = Math.sin(time * 2.6 + indexNum * 2.1)
  if (tw > 0.35) {
    const r = s * 0.5 * ((tw - 0.35) / 0.65)
    const tx = s * 0.38
    const ty = -s * 0.42
    ctx.fillStyle = '#ffffff'
    ctx.beginPath()
    ctx.moveTo(tx, ty - r)
    ctx.quadraticCurveTo(tx, ty, tx + r, ty)
    ctx.quadraticCurveTo(tx, ty, tx, ty + r)
    ctx.quadraticCurveTo(tx, ty, tx - r, ty)
    ctx.quadraticCurveTo(tx, ty, tx, ty - r)
    ctx.fill()
  }

  ctx.restore()
}
