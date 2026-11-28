import {
  COLS, QIX_HIT, ROWS, TARGET,
  cellX, cellY, claimedPercent, previewCut, qixLineDistance, streakMultiplier,
  type CleaveState, type CutPreview,
} from './simulation.ts'
import { renderParticles, type Juice } from '../../lib/juice.ts'
import { angleDelta, clamp, formatScore } from '../../lib/math.ts'
import * as P from './palette.ts'
import { drawBoat, drawCaustics, drawCrab, drawJellyfish, drawPearl, paintBoard, paintSurround } from './art.ts'

export function levelColour(level: number): string {
  return P.biomeFor(level).accent
}

export interface Layout {
  cell: number
  ox: number
  oy: number
  w: number
  h: number
  /** True on short, wide landscape phones where HUD widgets move to the flanks. */
  side: boolean
}

/**
 * Fit the portrait 36×52 reef below the shell's HUD and above the status
 * footer (plus touch thumb-zone & SURGE button on mobile).
 *
 * On a landscape phone (`width > height * 1.25 && height < 600`), keep the
 * full vertical height and place status widgets in the wide side flanks.
 */
export function computeLayout(width: number, height: number, touch = false): Layout {
  if (width > height * 1.25 && height < 600) {
    const cell = Math.max(4, (height - 20) / ROWS)
    const w = cell * COLS
    const h = cell * ROWS
    const ox = (width - w) / 2
    if (ox >= 96) {
      return { cell, w, h, ox, oy: (height - h) / 2, side: true }
    }
  }
  const top = width < 560 ? 90 : 104
  const bottom = touch ? 138 : 66
  const sidePad = width < 560 ? 8 : 16
  const cell = Math.max(4, Math.min((width - sidePad * 2) / COLS, (height - top - bottom) / ROWS))
  const w = cell * COLS
  const h = cell * ROWS
  const ox = (width - w) / 2
  const slack = touch ? 0 : Math.max(0, (height - top - bottom - h) / 2)
  return { cell, w, h, ox, oy: top + slack, side: false }
}

interface Popup {
  x: number
  y: number
  text: string
  colour: string
  size: number
  age: number
  life: number
}

interface Flash {
  cells: number[]
  ox: number
  oy: number
  age: number
  colour: string
}

interface Unzip {
  points: { x: number; y: number }[]
  age: number
}

interface Impact {
  x: number
  y: number
  colour: string
  age: number
}

interface Banner {
  title: string
  sub: string
  colour: string
  age: number
  life: number
}

export interface ClearSummary {
  level: number
  bonus: number
  percent: number
  perfect: boolean
}

export interface View {
  layer?: HTMLCanvasElement
  layerKey: string
  surround?: HTMLCanvasElement
  surroundKey: string
  popups: Popup[]
  flashes: Flash[]
  unzips: Unzip[]
  impacts: Impact[]
  banner?: Banner
  /** Reef-complete card shown during `state.phase === 'clear'`. */
  clearCard?: ClearSummary
  /** Cached projected-cut preview so flood-fill runs only when the boat moves a cell. */
  preview?: CutPreview | null
  previewKey: string
  /** The boat turns smoothly rather than snapping between four headings. */
  shipAngle: number
  time: number
  touch: boolean
  reducedMotion: boolean
}

export function createView(touch = false): View {
  const reducedMotion = typeof window !== 'undefined'
    && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
  return {
    layerKey: '',
    surroundKey: '',
    popups: [],
    flashes: [],
    unzips: [],
    impacts: [],
    clearCard: undefined,
    preview: null,
    previewKey: '',
    shipAngle: -Math.PI / 2,
    time: 0,
    touch,
    reducedMotion,
  }
}

export function addPopup(view: View, x: number, y: number, text: string, colour: string, size = 1): void {
  view.popups.push({ x, y, text, colour, size, age: 0, life: 1.25 + size * 0.25 })
}

export function addFlash(view: View, cells: number[], ox: number, oy: number, colour: string): void {
  view.flashes.push({ cells, ox, oy, age: 0, colour })
}

export function addUnzip(view: View, trail: number[], startX: number, startY: number): void {
  if (trail.length === 0) return
  const points = [
    { x: startX + 0.5, y: startY + 0.5 },
    ...trail.map((c) => ({ x: cellX(c) + 0.5, y: cellY(c) + 0.5 })),
  ]
  view.unzips.push({ points, age: 0 })
}

export function addImpact(view: View, x: number, y: number, colour: string): void {
  view.impacts.push({ x: x + 0.5, y: y + 0.5, colour, age: 0 })
}

export function showBanner(view: View, title: string, sub: string, colour: string, life = 1.5): void {
  view.banner = { title, sub, colour, age: 0, life }
}

export function showClearCard(view: View, summary: ClearSummary): void {
  view.clearCard = summary
  view.banner = undefined
}

/** Advance presentation-only animation. Called at the simulation rate. */
export function updateView(view: View, state: CleaveState, dt: number): void {
  view.time += dt
  if (state.phase !== 'clear') view.clearCard = undefined
  for (const p of view.popups) p.age += dt
  view.popups = view.popups.filter((p) => p.age < p.life)
  for (const f of view.flashes) f.age += dt
  view.flashes = view.flashes.filter((f) => f.age < 1.2)
  for (const u of view.unzips) u.age += dt
  view.unzips = view.unzips.filter((u) => u.age < 0.85)
  for (const imp of view.impacts) imp.age += dt
  view.impacts = view.impacts.filter((imp) => imp.age < 0.95)
  if (view.banner) {
    view.banner.age += dt
    if (view.banner.age >= view.banner.life) view.banner = undefined
  }

  const dir = state.player.dir
  const target = Math.atan2(dir.y, dir.x)
  view.shipAngle += angleDelta(view.shipAngle, target) * (1 - Math.exp(-dt * 22))
}

export function render(
  ctx: CanvasRenderingContext2D,
  state: CleaveState,
  view: View,
  juice: Juice,
  width: number,
  height: number,
): void {
  const layout = computeLayout(width, height, view.touch)
  const { cell, ox, oy, w, h } = layout
  const biome = P.biomeFor(state.level)

  // Illustrated ocean & coastal chart surround, cached offscreen at up to 3× DPR.
  drawSurround(ctx, state, view, layout, biome, width, height)

  ctx.save()
  ctx.translate(ox + juice.shakeX, oy + juice.shakeY)

  // Warm wooden chart frame around the sunlit reef.
  drawBoardFrame(ctx, w, h, cell)

  // Clip static terrain, water caustics, and preview cleanly inside the rounded frame.
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(0, 0, w, h, Math.max(4, cell * 0.45))
  ctx.clip()

  drawLand(ctx, state, view, layout, biome)
  drawCaustics(ctx, state, cell, view.time, view.reducedMotion)
  drawCutPreview(ctx, state, view, cell, w, h)
  drawFlashes(ctx, view, cell)
  drawGems(ctx, state, view, cell)
  drawLine(ctx, state, view, cell)
  drawUnzips(ctx, view, cell)
  drawImpacts(ctx, view, cell)
  ctx.restore()

  // Draw characters, self-cross warning, particles, hints & popups unclipped on top!
  drawSparx(ctx, state, view, cell)
  drawQix(ctx, state, view, cell)
  drawPlayer(ctx, state, view, cell)
  drawSelfCrossWarning(ctx, state, view, cell)
  renderParticles(ctx, juice.particles)
  drawHint(ctx, state, view, cell, w, h)
  drawPopups(ctx, view, cell, w)

  ctx.restore()

  drawStrip(ctx, state, view, layout, biome, width, height)
  if (state.phase === 'clear' && view.clearCard) {
    drawClearCard(ctx, state, view.clearCard, ox + w / 2, oy + h / 2, w, biome)
  } else {
    drawBanner(ctx, view, ox + w / 2, oy + h / 2, w)
  }
}

function drawSurround(
  ctx: CanvasRenderingContext2D,
  state: CleaveState,
  view: View,
  layout: Layout,
  biome: P.Biome,
  width: number,
  height: number,
): void {
  // On narrow portrait phones (no wide flanks for compass/atolls), a direct gradient fill
  // avoids blitting a 3M-pixel offscreen canvas every frame and keeps 3x phones locked at 60 fps.
  if (layout.ox < 110) {
    const bg = ctx.createLinearGradient(0, 0, 0, height)
    bg.addColorStop(0, '#0a2536')
    bg.addColorStop(0.45, biome.seaDeep)
    bg.addColorStop(1, '#081e2c')
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, width, height)
    return
  }

  const dpr = typeof window === 'undefined' ? 1 : Math.min(window.devicePixelRatio || 1, 3)
  const key = `${Math.round(width)}:${Math.round(height)}:${state.level}:${dpr}`
  if (view.surroundKey !== key || !view.surround) {
    view.surround ??= document.createElement('canvas')
    view.surround.width = Math.max(1, Math.ceil(width * dpr))
    view.surround.height = Math.max(1, Math.ceil(height * dpr))
    const sctx = view.surround.getContext('2d')
    if (sctx) {
      sctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      paintSurround(sctx, width, height, layout.ox, layout.oy, layout.w, biome, state.level)
    }
    view.surroundKey = key
  }
  ctx.drawImage(view.surround, 0, 0, width, height)
}

function drawBoardFrame(ctx: CanvasRenderingContext2D, w: number, h: number, cell: number): void {
  const pad = Math.max(4, cell * 0.42)
  const rad = Math.max(6, cell * 0.65)
  ctx.save()
  // Soft drop shadow behind the chart frame.
  ctx.fillStyle = 'rgba(2, 10, 18, 0.48)'
  ctx.beginPath()
  ctx.roundRect(-pad + 2, -pad + 4, w + pad * 2, h + pad * 2, rad)
  ctx.fill()

  // Warm timber frame.
  ctx.fillStyle = '#5c3c24'
  ctx.beginPath()
  ctx.roundRect(-pad, -pad, w + pad * 2, h + pad * 2, rad)
  ctx.fill()

  // Lighter inner wooden bevel.
  ctx.strokeStyle = '#996d43'
  ctx.lineWidth = Math.max(1.5, cell * 0.16)
  ctx.beginPath()
  ctx.roundRect(-pad + 1.5, -pad + 1.5, w + pad * 2 - 3, h + pad * 2 - 3, Math.max(4, rad - 1))
  ctx.stroke()

  // Outer ink edge.
  ctx.strokeStyle = P.INK
  ctx.lineWidth = 1.6
  ctx.beginPath()
  ctx.roundRect(-pad, -pad, w + pad * 2, h + pad * 2, rad)
  ctx.stroke()
  ctx.restore()
}

/**
 * Land is redrawn into an offscreen layer only when it changes, at up to 3×
 * pixel density so phone screens stay crisp.
 */
function drawLand(
  ctx: CanvasRenderingContext2D,
  state: CleaveState,
  view: View,
  layout: Layout,
  biome: P.Biome,
): void {
  const { cell, w, h } = layout
  const dpr = typeof window === 'undefined' ? 1 : Math.min(window.devicePixelRatio || 1, 3)
  const key = `${state.version}:${state.level}:${cell.toFixed(3)}:${dpr}`
  if (view.layerKey !== key || !view.layer) {
    view.layer ??= document.createElement('canvas')
    view.layer.width = Math.ceil(w * dpr)
    view.layer.height = Math.ceil(h * dpr)
    const layerCtx = view.layer.getContext('2d')
    if (layerCtx) {
      layerCtx.setTransform(dpr, 0, 0, dpr, 0, 0)
      paintBoard(layerCtx, state, cell, biome)
    }
    view.layerKey = key
  }
  ctx.drawImage(view.layer, 0, 0, w, h)
}

/**
 * Live projected-cut preview while drawing: highlights the pocket that would
 * fill if you sailed straight ahead, or warns with a red marker if straight
 * ahead crosses your own line.
 */
function drawCutPreview(
  ctx: CanvasRenderingContext2D,
  state: CleaveState,
  view: View,
  cell: number,
  boardW: number,
  boardH: number,
): void {
  const p = state.player
  if (!p.drawing || state.trail.length < 2 || state.phase !== 'play') {
    view.preview = null
    view.previewKey = ''
    return
  }

  const nextDir = p.turns[0] ?? p.dir
  const key = `${state.version}:${p.x},${p.y}:${nextDir.x},${nextDir.y}:${state.trail.length}`
  if (view.previewKey !== key) {
    view.previewKey = key
    view.preview = previewCut(state)
  }
  const preview = view.preview
  if (!preview || preview.selfHit) return

  const head = playerPosition(state)
  if (preview.cells.length === 0 || preview.landX === undefined || preview.landY === undefined) return

  // Soft seamless sunlit-gold wash over the cells that would be claimed (single Path2D = zero grid seams).
  ctx.save()
  const wash = new Path2D()
  for (const c of preview.cells) {
    wash.rect(cellX(c) * cell, cellY(c) * cell, cell, cell)
  }
  ctx.fillStyle = P.PREVIEW_FILL
  ctx.fill(wash)

  // Subtle dashed sightline from boat to projected shore landing.
  const lx = (preview.landX + 0.5) * cell
  const ly = (preview.landY + 0.5) * cell
  ctx.setLineDash([Math.max(3, cell * 0.4), Math.max(3, cell * 0.35)])
  ctx.strokeStyle = P.PREVIEW_STROKE
  ctx.globalAlpha = 0.78
  ctx.lineWidth = Math.max(1.4, cell * 0.16)
  ctx.beginPath()
  ctx.moveTo(head.x * cell, head.y * cell)
  ctx.lineTo(lx, ly)
  ctx.stroke()
  ctx.setLineDash([])

  // Compact percentage pill near the landing point so players can weigh risk vs reward.
  if (preview.percent >= 1) {
    const label = `~${Math.round(preview.percent)}%`
    const fontSize = Math.round(clamp(cell * 1.05, 10, 13))
    ctx.font = `800 ${fontSize}px ${P.FONT}`
    const tw = ctx.measureText(label).width
    const pw = tw + 12
    const ph = fontSize + 7
    const bx = clamp(lx, pw / 2 + 6, boardW - pw / 2 - 6)
    const by = clamp(ly + (ly < boardH * 0.2 ? ph + 6 : -ph - 4), ph / 2 + 6, boardH - ph / 2 - 6)

    ctx.globalAlpha = 0.92
    ctx.fillStyle = P.INK
    ctx.beginPath()
    ctx.roundRect(bx - pw / 2, by - ph / 2, pw, ph, ph / 2)
    ctx.fill()
    ctx.strokeStyle = preview.tier >= 3 ? P.GOLD : P.PREVIEW_STROKE
    ctx.lineWidth = 1.4
    ctx.stroke()

    ctx.fillStyle = preview.tier >= 3 ? P.GOLD : '#fffaf0'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(label, bx, by + 0.5)
  }
  ctx.restore()
}

/** Newly claimed land floods out from where the line closed as a warm sunlit wave. */
function drawFlashes(ctx: CanvasRenderingContext2D, view: View, cell: number): void {
  if (view.flashes.length === 0) return
  ctx.save()
  for (const flash of view.flashes) {
    ctx.fillStyle = '#fff9df'
    for (const c of flash.cells) {
      const x = cellX(c)
      const y = cellY(c)
      const delay = view.reducedMotion ? 0 : Math.hypot(x - flash.ox, y - flash.oy) * 0.01
      const t = flash.age - delay
      if (t < 0 || t > 0.42) continue
      ctx.globalAlpha = (view.reducedMotion ? 0.35 : 0.72) * (1 - t / 0.42)
      ctx.fillRect(x * cell, y * cell, cell + 0.4, cell + 0.4)
    }
  }
  ctx.restore()
}

function drawGems(ctx: CanvasRenderingContext2D, state: CleaveState, view: View, cell: number): void {
  for (const [i, gem] of state.gems.entries()) {
    if (gem.taken) continue
    const bob = view.reducedMotion ? 0 : Math.sin(view.time * 2.8 + i * 1.7) * cell * 0.16
    const x = (gem.x + 0.5) * cell
    const y = (gem.y + 0.5) * cell + bob
    drawPearl(ctx, x, y, cell * 1.25, view.time, i)
  }
}

function playerPosition(state: CleaveState): { x: number; y: number } {
  const p = state.player
  const t = clamp(p.progress, 0, 1)
  return { x: p.px + (p.x - p.px) * t + 0.5, y: p.py + (p.y - p.py) * t + 0.5 }
}

/** 0..1 — how close the nearest Qix is to any part of the line. */
function lineDanger(state: CleaveState): number {
  if (!state.player.drawing) return 0
  return clamp(1 - (qixLineDistance(state) - QIX_HIT) / 5.5, 0, 1)
}

function drawLine(ctx: CanvasRenderingContext2D, state: CleaveState, view: View, cell: number): void {
  const player = state.player
  if (!player.drawing || state.trail.length === 0) return
  const points = [{ x: (player.startX + 0.5) * cell, y: (player.startY + 0.5) * cell }]
  for (let i = 0; i < state.trail.length - 1; i++) {
    const c = state.trail[i] as number
    points.push({ x: (cellX(c) + 0.5) * cell, y: (cellY(c) + 0.5) * cell })
  }
  const head = playerPosition(state)
  points.push({ x: head.x * cell, y: head.y * cell })

  const danger = lineDanger(state)
  const w = Math.max(2.6, cell * 0.34)

  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.beginPath()
  points.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)))

  // Dark ink casing so the rope stays crisp against water in colour and greyscale.
  ctx.strokeStyle = P.INK
  ctx.lineWidth = w + Math.max(2, cell * 0.22)
  ctx.stroke()

  // Bright coral-vermilion rope core (pulses hot crimson when jellyfish is close).
  ctx.strokeStyle = danger > 0.4 ? P.LINE_DANGER : P.LINE_CORE
  ctx.lineWidth = w
  ctx.stroke()

  // Crisp bright floating buoy dashes down the centre for high greyscale contrast.
  ctx.setLineDash([Math.max(2.5, cell * 0.32), Math.max(4, cell * 0.55)])
  ctx.lineDashOffset = view.reducedMotion ? 0 : -view.time * cell * 2.5
  ctx.strokeStyle = danger > 0.4 ? '#fff4b8' : P.LINE_BRIGHT
  ctx.lineWidth = Math.max(1.2, w * 0.42)
  ctx.stroke()
  ctx.setLineDash([])
  ctx.restore()
}

/** A lost line unwinds back to where it started in urgent red. */
function drawUnzips(ctx: CanvasRenderingContext2D, view: View, cell: number): void {
  for (const u of view.unzips) {
    const remaining = Math.ceil(u.points.length * (1 - u.age / 0.58))
    if (remaining < 2) continue
    ctx.save()
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.beginPath()
    for (let i = 0; i < remaining; i++) {
      const pt = u.points[i] as { x: number; y: number }
      if (i === 0) ctx.moveTo(pt.x * cell, pt.y * cell)
      else ctx.lineTo(pt.x * cell, pt.y * cell)
    }
    ctx.strokeStyle = P.INK
    ctx.lineWidth = Math.max(4, cell * 0.48)
    ctx.globalAlpha = 0.75
    ctx.stroke()
    ctx.strokeStyle = P.WARN_RED
    ctx.lineWidth = Math.max(2.2, cell * 0.3)
    ctx.globalAlpha = 0.95
    ctx.stroke()
    ctx.restore()
  }
}

/** Expanding ring at the exact point of a snip / pinch / self-cross so failure is legible. */
function drawImpacts(ctx: CanvasRenderingContext2D, view: View, cell: number): void {
  for (const imp of view.impacts) {
    const t = imp.age / 0.95
    const r = cell * (0.9 + t * 3.0)
    ctx.save()
    ctx.beginPath()
    ctx.arc(imp.x * cell, imp.y * cell, r, 0, Math.PI * 2)
    ctx.strokeStyle = imp.colour
    ctx.globalAlpha = (1 - t) * 0.9
    ctx.lineWidth = Math.max(2, cell * 0.28 * (1 - t * 0.5))
    ctx.stroke()
    ctx.restore()
  }
}

function drawQix(ctx: CanvasRenderingContext2D, state: CleaveState, view: View, cell: number): void {
  const player = playerPosition(state)
  const danger = lineDanger(state)
  state.qix.forEach((q, i) => {
    drawJellyfish(ctx, q, i, view.time, cell, player, danger, view.reducedMotion)
  })
}

function drawSparx(ctx: CanvasRenderingContext2D, state: CleaveState, view: View, cell: number): void {
  const player = playerPosition(state)
  for (const [i, s] of state.sparx.entries()) {
    const t = clamp(s.progress, 0, 1)
    const cx = s.px + (s.x - s.px) * t + 0.5
    const cy = s.py + (s.y - s.py) * t + 0.5
    drawCrab(ctx, cx * cell, cy * cell, cell, view.time, i, player, cx, cy, view.reducedMotion)
  }
}

function drawPlayer(ctx: CanvasRenderingContext2D, state: CleaveState, view: View, cell: number): void {
  if (state.phase === 'dying' || state.phase === 'over') return
  if (state.invulnerable > 0 && Math.floor(view.time * 14) % 2 === 0) return
  const pos = playerPosition(state)
  const x = pos.x * cell
  const y = pos.y * cell
  const drawing = state.player.drawing
  const moving = drawing || state.player.progress < 1
  const size = cell * 1.48

  if (!drawing) {
    const ring = view.reducedMotion ? 0.35 : (view.time * 1.3) % 1
    ctx.save()
    ctx.beginPath()
    ctx.arc(x, y, size * (0.95 + ring * 1.2), 0, Math.PI * 2)
    ctx.strokeStyle = '#fffaf0'
    ctx.globalAlpha = 0.55 * (1 - ring)
    ctx.lineWidth = Math.max(1.5, cell * 0.16)
    ctx.stroke()
    ctx.restore()
  }
  drawBoat(ctx, x, y, view.shipAngle, size, {
    wake: state.surging ? 1.1 : moving ? 0.55 : 0,
    surging: state.surging,
    drawing,
    time: view.time,
  })
}

/** Draw text clamped cleanly inside `maxW` so hints never overflow the board. */
function drawFittedPillText(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  maxW: number,
  baseSize: number,
): void {
  let size = baseSize
  ctx.font = `800 ${size}px ${P.FONT}`
  while (size > 9 && ctx.measureText(text).width + 20 > maxW) {
    size -= 1
    ctx.font = `800 ${size}px ${P.FONT}`
  }
  const tw = ctx.measureText(text).width
  const pw = Math.min(maxW, tw + 20)
  const ph = size + 12

  ctx.save()
  ctx.fillStyle = 'rgba(13, 34, 48, 0.84)'
  ctx.beginPath()
  ctx.roundRect(cx - pw / 2, cy - ph / 2, pw, ph, ph / 2)
  ctx.fill()
  ctx.strokeStyle = 'rgba(255, 245, 220, 0.45)'
  ctx.lineWidth = 1.4
  ctx.stroke()

  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = '#fffaf0'
  ctx.fillText(text, cx, cy + 0.5, pw - 12)
  ctx.restore()
}

/** Drawn ABOVE the boat & trail so the red × self-crossing marker is never obscured. */
function drawSelfCrossWarning(
  ctx: CanvasRenderingContext2D,
  state: CleaveState,
  view: View,
  cell: number,
): void {
  const selfHit = view.preview?.selfHit
  if (!selfHit || !state.player.drawing || state.phase !== 'play') return
  const head = playerPosition(state)
  const tx = (selfHit.x + 0.5) * cell
  const ty = (selfHit.y + 0.5) * cell
  const pulse = view.reducedMotion ? 1 : 0.92 + Math.sin(view.time * 18) * 0.14

  ctx.save()
  ctx.setLineDash([Math.max(3, cell * 0.42), Math.max(3, cell * 0.32)])
  ctx.strokeStyle = '#ffffff'
  ctx.lineWidth = Math.max(3, cell * 0.34)
  ctx.beginPath()
  ctx.moveTo(head.x * cell, head.y * cell)
  ctx.lineTo(tx, ty)
  ctx.stroke()
  ctx.strokeStyle = P.WARN_RED
  ctx.lineWidth = Math.max(1.8, cell * 0.2)
  ctx.stroke()
  ctx.setLineDash([])

  const r = cell * 0.9 * pulse
  ctx.beginPath()
  ctx.arc(tx, ty, r, 0, Math.PI * 2)
  ctx.fillStyle = P.WARN_RED
  ctx.fill()
  ctx.strokeStyle = '#fffaf0'
  ctx.lineWidth = Math.max(1.8, cell * 0.18)
  ctx.stroke()

  ctx.beginPath()
  ctx.moveTo(tx - r * 0.42, ty - r * 0.42)
  ctx.lineTo(tx + r * 0.42, ty + r * 0.42)
  ctx.moveTo(tx + r * 0.42, ty - r * 0.42)
  ctx.lineTo(tx - r * 0.42, ty + r * 0.42)
  ctx.strokeStyle = '#fffaf0'
  ctx.lineWidth = Math.max(2, cell * 0.22)
  ctx.lineCap = 'round'
  ctx.stroke()
  ctx.restore()
}

/** Level 1 teaches itself in two quick, never-overflowing prompts until the first cut lands. */
function drawHint(
  ctx: CanvasRenderingContext2D,
  state: CleaveState,
  view: View,
  cell: number,
  boardW: number,
  boardH: number,
): void {
  if (state.level !== 1 || state.stats.cuts > 0 || state.phase !== 'play') return
  const pulse = view.reducedMotion ? 1 : 0.88 + Math.sin(view.time * 4.5) * 0.12
  const maxW = boardW - 18
  const baseSize = Math.round(clamp(cell * 1.15, 11, 15))

  ctx.save()
  ctx.globalAlpha = pulse
  if (!state.player.drawing) {
    const text = view.touch ? 'SWIPE INTO WATER TO CAST A LINE' : '↑  PRESS INTO WATER TO DRAW'
    drawFittedPillText(ctx, text, boardW / 2, boardH - cell * 4.6, maxW, baseSize)
  } else {
    const text = view.touch ? 'SWIPE BACK TO SHORE TO CLAIM' : 'STEER BACK TO SHORE TO CLAIM'
    // Always sit on the opposite vertical half from the ~% preview pill so they never collide.
    const previewTop = view.preview?.landY !== undefined && view.preview.landY < ROWS * 0.42
    const hintY = previewTop ? boardH - cell * 4.2 : cell * 3.8
    drawFittedPillText(ctx, text, boardW / 2, hintY, maxW, baseSize)
  }
  ctx.restore()
}

function drawPopups(ctx: CanvasRenderingContext2D, view: View, cell: number, boardW: number): void {
  ctx.save()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  for (const p of view.popups) {
    const t = p.age / p.life
    const pop = t < 0.12 ? 0.65 + (t / 0.12) * 0.48 : 1.13 - Math.min(0.13, (t - 0.12) * 0.45)
    const size = Math.round(clamp(cell * 1.45, 11, 20) * p.size * pop)
    ctx.font = `900 ${size}px ${P.FONT}`
    ctx.globalAlpha = t > 0.7 ? 1 - (t - 0.7) / 0.3 : 1
    const tw = ctx.measureText(p.text).width
    const x = clamp(p.x * cell, tw / 2 + 8, boardW - tw / 2 - 8)
    const y = p.y * cell - t * cell * 2.8
    ctx.lineWidth = Math.max(3, size * 0.24)
    ctx.lineJoin = 'round'
    ctx.strokeStyle = P.INK
    ctx.strokeText(p.text, x, y)
    ctx.fillStyle = p.colour
    ctx.fillText(p.text, x, y)
  }
  ctx.restore()
}

/**
 * Status strip: guaranteed zero overlap on every phone and desktop viewport.
 *
 * - Landscape phone (`layout.side`): widgets live cleanly in the left & right flanks.
 * - Portrait & desktop: a crisp two-row footer directly beneath the board:
 *     Row 1: wide claim progress bar (`19%` on left, `GOAL 75%` on right).
 *     Row 2: spare boats on left, active chain pill in centre, remaining pearls on right.
 */
function drawStrip(
  ctx: CanvasRenderingContext2D,
  state: CleaveState,
  view: View,
  layout: Layout,
  biome: P.Biome,
  width: number,
  height: number,
): void {
  const pct = clamp(claimedPercent(state) / 100, 0, 1)
  const pctText = `${Math.floor(pct * 100)}%`
  const leftGems = state.gems.filter((g) => !g.taken).length
  const lives = Math.max(0, state.lives)

  if (layout.side) {
    drawSideFlanks(ctx, state, view, layout, biome, width, height, pct, pctText, lives, leftGems)
    return
  }

  const { ox, oy, w, h } = layout
  const row1Y = oy + h + 18
  const row2Y = oy + h + 44

  // Row 1: Percentage + full-width claim bar + Goal label (zero collisions!).
  ctx.save()
  ctx.font = `800 12px ${P.FONT}`
  ctx.textBaseline = 'middle'
  const leftLabelW = 36
  const rightLabelW = 62
  const barX = ox + leftLabelW + 6
  const barW = Math.max(60, w - leftLabelW - rightLabelW - 12)
  const barH = 10

  ctx.textAlign = 'left'
  ctx.fillStyle = pct >= TARGET ? P.GOOD_GREEN : '#fffaf0'
  ctx.fillText(pctText, ox + 2, row1Y)

  // Track
  ctx.fillStyle = 'rgba(255, 250, 240, 0.14)'
  ctx.beginPath()
  ctx.roundRect(barX, row1Y - barH / 2, barW, barH, barH / 2)
  ctx.fill()

  // Claimed fill
  if (pct > 0) {
    ctx.fillStyle = pct >= TARGET ? P.GOOD_GREEN : biome.accent
    ctx.beginPath()
    ctx.roundRect(barX, row1Y - barH / 2, Math.max(barH, barW * pct), barH, barH / 2)
    ctx.fill()
  }

  // Ink frame + 75% target notch
  ctx.strokeStyle = P.INK
  ctx.lineWidth = 1.4
  ctx.beginPath()
  ctx.roundRect(barX, row1Y - barH / 2, barW, barH, barH / 2)
  ctx.stroke()

  const markX = barX + barW * TARGET
  ctx.strokeStyle = '#fffaf0'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(markX, row1Y - barH / 2 - 3)
  ctx.lineTo(markX, row1Y + barH / 2 + 3)
  ctx.stroke()

  ctx.textAlign = 'right'
  ctx.fillStyle = 'rgba(255, 250, 240, 0.72)'
  ctx.fillText(`GOAL ${Math.round(TARGET * 100)}%`, ox + w - 2, row1Y)
  ctx.restore()

  // Row 2: Spare boats on left, active chain streak in centre, pearls on right.
  const boatStep = 22
  for (let i = 0; i < lives; i++) {
    drawBoat(ctx, ox + 11 + i * boatStep, row2Y, -Math.PI / 2, 8.2)
  }

  if (state.streak >= 2) {
    const mult = streakMultiplier(state.streak)
    const label = `CHAIN ×${mult.toFixed(2).replace(/0$/, '')}`
    ctx.save()
    ctx.font = `800 11px ${P.FONT}`
    const tw = ctx.measureText(label).width
    const pw = tw + 14
    const cx = ox + w / 2
    ctx.fillStyle = 'rgba(255, 212, 71, 0.18)'
    ctx.beginPath()
    ctx.roundRect(cx - pw / 2, row2Y - 10, pw, 20, 10)
    ctx.fill()
    ctx.strokeStyle = P.GOLD
    ctx.lineWidth = 1.2
    ctx.stroke()
    ctx.fillStyle = P.GOLD
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(label, cx, row2Y + 0.5)
    ctx.restore()
  }

  // Remaining pearls on right (up to 6 compactly spaced, guaranteed clear of boats).
  const pearlStep = 19
  for (let i = 0; i < leftGems; i++) {
    drawPearl(ctx, ox + w - 10 - i * pearlStep, row2Y, 10, view.time, i)
  }

  // On touch portrait, draw a clean WADDLE-style swipe pad in the bottom-left thumb zone
  // (safely clear of the bottom-right SURGE button).
  const padTop = row2Y + 20
  const padBottom = height - 14
  const padLeft = Math.max(12, ox)
  const padRight = width - (width <= 380 ? 128 : 142)
  const padW = padRight - padLeft
  const padH = padBottom - padTop
  if (view.touch && padW >= 120 && padH >= 64) {
    const cx = padLeft + padW / 2
    const cy = padTop + padH / 2
    const alpha = state.level === 1 && state.stats.cuts < 2 ? 0.52 : 0.24
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.fillStyle = 'rgba(255, 250, 240, 0.05)'
    ctx.beginPath()
    ctx.roundRect(padLeft, padTop, padW, padH, 16)
    ctx.fill()
    ctx.setLineDash([6, 6])
    ctx.strokeStyle = 'rgba(255, 250, 240, 0.34)'
    ctx.lineWidth = 1.4
    ctx.stroke()
    ctx.setLineDash([])

    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = '#fffaf0'
    ctx.font = `800 11px ${P.FONT}`
    ctx.fillText('SWIPE', cx, cy)
    ctx.font = `700 13px ${P.FONT}`
    ctx.fillText('▲', cx, cy - 22)
    ctx.fillText('▼', cx, cy + 22)
    ctx.fillText('◀', cx - 38, cy)
    ctx.fillText('▶', cx + 38, cy)
    ctx.restore()
  }
}

function drawSideFlanks(
  ctx: CanvasRenderingContext2D,
  state: CleaveState,
  view: View,
  layout: Layout,
  biome: P.Biome,
  width: number,
  height: number,
  pct: number,
  pctText: string,
  lives: number,
  leftGems: number,
): void {
  const { ox, w } = layout
  const leftW = ox - 18
  const rightX = ox + w + 14
  const rightW = width - rightX - 12

  // Left flank (below the top-left HUD score & surge bar): progress + boats + chain.
  const lx = 16
  const barW = Math.min(180, leftW - 12)
  const barY = Math.max(122, height * 0.44)

  ctx.save()
  ctx.font = `800 11px ${P.FONT}`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = 'rgba(255, 250, 240, 0.72)'
  ctx.fillText(`CLAIMED ${pctText} / ${Math.round(TARGET * 100)}%`, lx, barY - 14)

  ctx.fillStyle = 'rgba(255, 250, 240, 0.14)'
  ctx.beginPath()
  ctx.roundRect(lx, barY - 5, barW, 10, 5)
  ctx.fill()
  if (pct > 0) {
    ctx.fillStyle = pct >= TARGET ? P.GOOD_GREEN : biome.accent
    ctx.beginPath()
    ctx.roundRect(lx, barY - 5, Math.max(10, barW * pct), 10, 5)
    ctx.fill()
  }
  const markX = lx + barW * TARGET
  ctx.strokeStyle = '#fffaf0'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(markX, barY - 8)
  ctx.lineTo(markX, barY + 8)
  ctx.stroke()

  // Spare boats
  const boatsY = barY + 32
  for (let i = 0; i < lives; i++) {
    drawBoat(ctx, lx + 10 + i * 24, boatsY, -Math.PI / 2, 8.5)
  }

  if (state.streak >= 2) {
    const mult = streakMultiplier(state.streak)
    ctx.fillStyle = P.GOLD
    ctx.font = `800 12px ${P.FONT}`
    ctx.fillText(`CHAIN ×${mult.toFixed(2).replace(/0$/, '')}`, lx, boatsY + 28)
  }

  // Right flank (below top-right HUD, well above bottom-right SURGE button): pearls.
  const pearlsY = Math.max(108, height * 0.36)
  ctx.fillStyle = 'rgba(255, 250, 240, 0.72)'
  ctx.font = `800 11px ${P.FONT}`
  ctx.textAlign = 'left'
  ctx.fillText(leftGems > 0 ? `PEARLS (${leftGems})` : 'ALL PEARLS FOUND', rightX, pearlsY)
  const cols = Math.max(1, Math.floor(rightW / 24))
  for (let i = 0; i < leftGems; i++) {
    const px = rightX + 10 + (i % cols) * 24
    const py = pearlsY + 22 + Math.floor(i / cols) * 24
    drawPearl(ctx, px, py, 10.5, view.time, i)
  }
  ctx.restore()
}

function drawBanner(ctx: CanvasRenderingContext2D, view: View, cx: number, cy: number, boardW: number): void {
  const banner = view.banner
  if (!banner) return
  const t = banner.age / banner.life
  const scale = t < 0.14 ? 0.74 + (t / 0.14) * 0.26 : 1
  const alpha = t > 0.78 ? 1 - (t - 0.78) / 0.22 : 1
  const maxW = boardW - 20
  let size = Math.round(clamp(boardW * 0.115, 24, 52) * scale)

  ctx.save()
  ctx.globalAlpha = alpha
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = `900 ${size}px ${P.FONT}`
  while (size > 16 && ctx.measureText(banner.title).width > maxW) {
    size -= 2
    ctx.font = `900 ${size}px ${P.FONT}`
  }

  // Warm pill card behind banner so it reads crisply over both sand and sea.
  const subSize = Math.round(clamp(size * 0.36, 11, 18))
  const cardH = banner.sub ? size + subSize + 28 : size + 24
  ctx.font = `700 ${subSize}px ${P.FONT}`
  const subW = banner.sub ? Math.min(maxW, ctx.measureText(banner.sub).width) : 0
  ctx.font = `900 ${size}px ${P.FONT}`
  const titleW = Math.min(maxW, ctx.measureText(banner.title).width)
  const cardW = Math.min(boardW - 12, Math.max(titleW, subW) + 34)

  ctx.fillStyle = 'rgba(13, 34, 48, 0.88)'
  ctx.beginPath()
  ctx.roundRect(cx - cardW / 2, cy - cardH / 2, cardW, cardH, 14)
  ctx.fill()
  ctx.strokeStyle = banner.colour
  ctx.lineWidth = 2.2
  ctx.stroke()

  const titleY = banner.sub ? cy - subSize * 0.55 : cy
  ctx.lineWidth = Math.max(3, size * 0.14)
  ctx.lineJoin = 'round'
  ctx.strokeStyle = P.INK
  ctx.strokeText(banner.title, cx, titleY, maxW)
  ctx.fillStyle = banner.colour
  ctx.fillText(banner.title, cx, titleY, maxW)

  if (banner.sub) {
    ctx.font = `700 ${subSize}px ${P.FONT}`
    ctx.fillStyle = '#fffaf0'
    ctx.fillText(banner.sub, cx, titleY + size * 0.62, maxW)
  }
  ctx.restore()
}

/** Short storybook summary card shown between reefs with best cut, chain, and next reef teaser. */
function drawClearCard(
  ctx: CanvasRenderingContext2D,
  state: CleaveState,
  clear: ClearSummary,
  cx: number,
  cy: number,
  boardW: number,
  biome: P.Biome,
): void {
  const cardW = clamp(boardW - 22, 230, 340)
  const cardH = 178
  const x0 = cx - cardW / 2
  const y0 = cy - cardH / 2
  const rs = state.reefStats
  const chainStr = rs.bestStreak >= 2
    ? `×${streakMultiplier(rs.bestStreak).toFixed(2).replace(/0$/, '')}`
    : '×1'
  const nextLv = clear.level + 1
  const nextTeaser = nextLv === 2
    ? 'NEXT: REEF 2 · SHORE CRABS ARRIVE'
    : nextLv === 4
      ? 'NEXT: REEF 4 · TWO JELLYFISH!'
      : nextLv === 7
        ? 'NEXT: REEF 7 · THREE JELLYFISH!'
        : `NEXT: REEF ${nextLv} · ${P.biomeFor(nextLv).name}`

  ctx.save()
  ctx.fillStyle = 'rgba(11, 30, 44, 0.97)'
  ctx.beginPath()
  ctx.roundRect(x0, y0, cardW, cardH, 16)
  ctx.fill()
  ctx.strokeStyle = biome.accent
  ctx.lineWidth = 2.4
  ctx.stroke()

  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'

  // Title
  const title = clear.perfect ? 'TOTAL CAPTURE!' : `REEF ${clear.level} CLAIMED!`
  ctx.font = `900 ${Math.round(clamp(cardW * 0.082, 18, 26))}px ${P.FONT}`
  ctx.fillStyle = biome.accent
  ctx.fillText(title, cx, y0 + 30, cardW - 24)

  // Percentage + Bonus
  ctx.font = `700 12px ${P.FONT}`
  ctx.fillStyle = '#fffaf0'
  ctx.fillText(`${Math.floor(clear.percent)}% CLAIMED  ·  BONUS +${formatScore(clear.bonus)}`, cx, y0 + 54, cardW - 24)

  // Three compact stat tiles
  const stats = [
    { label: 'BEST CUT', value: `${rs.bestCut.toFixed(1)}%` },
    { label: 'BEST CHAIN', value: chainStr },
    rs.trapped > 0
      ? { label: 'CAPTURED', value: String(rs.trapped) }
      : { label: 'CLEAN CUTS', value: `${rs.cleanCuts}/${rs.cuts}` },
  ]
  const gap = 8
  const tileW = (cardW - 28 - gap * 2) / 3
  const tileY = y0 + 74
  const tileH = 54
  stats.forEach((st, i) => {
    const tx = x0 + 14 + i * (tileW + gap)
    ctx.fillStyle = 'rgba(255, 250, 240, 0.08)'
    ctx.beginPath()
    ctx.roundRect(tx, tileY, tileW, tileH, 10)
    ctx.fill()
    ctx.strokeStyle = 'rgba(255, 250, 240, 0.16)'
    ctx.lineWidth = 1
    ctx.stroke()

    ctx.font = `700 9px ${P.FONT}`
    ctx.fillStyle = 'rgba(255, 250, 240, 0.65)'
    ctx.fillText(st.label, tx + tileW / 2, tileY + 17, tileW - 6)
    ctx.font = `900 15px ${P.FONT}`
    ctx.fillStyle = i === 1 && rs.bestStreak >= 2 ? P.GOLD : '#fffaf0'
    ctx.fillText(st.value, tx + tileW / 2, tileY + 37, tileW - 6)
  })

  // Next reef teaser bar
  ctx.font = `800 11px ${P.FONT}`
  ctx.fillStyle = P.GOOD_GREEN
  ctx.fillText(nextTeaser, cx, y0 + cardH - 22, cardW - 24)
  ctx.restore()
}
