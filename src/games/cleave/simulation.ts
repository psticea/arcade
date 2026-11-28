/**
 * CLEAVE — Qix, kept honest.
 *
 * The board is a grid. The outer ring starts as claimed land. Leave the land
 * and you draw a line through the open field; get back to land and every open
 * pocket without a Qix in it becomes yours. Claim 75% to clear the level.
 *
 * The whole game is five rules:
 *   1. On land you run along the coast while an arrow is held. In the field you
 *      never stop — arrows steer.
 *   2. If a Qix touches your line, or you run into your own line, you lose a life.
 *   3. Closing a line fills every pocket that has no Qix in it. Bigger cuts pay
 *      a higher multiplier, so greed is always on the table.
 *   4. Gems are collected by claiming the cell they sit on — drive over one, or
 *      fence it in. Trap a Qix in a small enough pocket and it is captured.
 *   5. From level 2, Sparx run along the coast toward you. They cannot enter
 *      the field, so the field is where you go to get away from them.
 *
 * Pure: no DOM, no canvas. `step()` mutates state and returns events for the
 * presentation layer to react to.
 */
import type { Rng } from '../../lib/prng.ts'

export const COLS = 36
export const ROWS = 52
export const OPEN = 0
export const CLAIMED = 1
export const TRAIL = 2

/** Every cell except the starting border ring — what the percentage is of. */
export const INTERIOR = (COLS - 2) * (ROWS - 2)
export const TARGET = 0.75
export const START_LIVES = 3
export const MAX_LIVES = 5
export const FIRST_EXTRA_LIFE = 100_000
export const EXTRA_LIFE_EVERY = 200_000

/** A pocket this small or smaller with a Qix inside captures the Qix. */
export const CAPTURE_CELLS = 140

export const LAND_SPEED = 18
export const FIELD_SPEED = 11.5
/** Alerted jellyfish stay strictly slower than the boat so medium boxes stay viable on later reefs. */
export const MAX_QIX_SPEED = FIELD_SPEED * 0.90
export const SURGE_MULTIPLIER = 1.7
/** Seconds of surge from a full meter, and seconds to refill it from empty. */
export const SURGE_SECONDS = 1.35
export const SURGE_REFILL_SECONDS = 3.2
/**
 * Holding an arrow along the coast into an inside corner does not launch you
 * into the field unless you keep pushing this long — or press the arrow fresh.
 */
export const LEDGE_HOLD = 0.16

/** Qix body radius in cells. Collision and the drawn body use the same number. */
export const QIX_HIT = 1.6
/** How far ahead of its centre a Qix probes for land: its whole body, so it never overlaps land. */
export const QIX_RADIUS = QIX_HIT

export const READY_TIME = 1.1
/** Fresh input can begin play once this much of the intro beat has elapsed. */
export const READY_SKIP_AFTER = 0.2
export const DYING_TIME = 1.0
export const CLEAR_TIME = 2.2
export const INVULNERABLE_TIME = 1.6

/** Single-cut area above this share of the board pays at a tapered rate, so one lucky bisector never dominates. */
export const CUT_DIMINISH_SHARE = 0.24
export const CUT_DIMINISH_RATE = 0.30
export const MAX_STREAK = 6
export const CLOSE_CALL_MARGIN = 2.4

export const POINTS = {
  perCell: 7,
  gem: 2_500,
  trap: 15_000,
  closeCall: 1_000,
  /** The clear bonus starts here and ticks down while you play, Donkey Kong style. */
  clearStart: 20_000,
  clearFloor: 4_000,
  clearDrainPerSecond: 180,
  overshootPerPercent: 1_000,
} as const

/** After a cut, no Sparx is left closer than this many coast steps to the ship. */
export const SPARX_SAFE_STEPS = 7

/** What clearing the level right now would pay, before any overshoot. */
export function clearBonus(state: CleaveState): number {
  const ticked = POINTS.clearStart - POINTS.clearDrainPerSecond * state.levelTime
  return Math.max(POINTS.clearFloor, Math.round(ticked / 10) * 10) * state.level
}

export type Phase = 'ready' | 'play' | 'dying' | 'clear' | 'over'
export type DeathCause = 'qix' | 'sparx' | 'self'

export interface Dir { x: number; y: number }

export interface Player {
  x: number
  y: number
  /** Cell the player is moving from, for render interpolation. */
  px: number
  py: number
  dir: Dir
  /** Turns pressed while drawing, applied one per cell. At most two queued. */
  turns: Dir[]
  /** 0..1 progress from (px,py) to (x,y). */
  progress: number
  moveTimer: number
  /** Seconds spent pushing from the coast into the field without a fresh press. */
  ledge: number
  drawing: boolean
  /** Land cell the current line left from. */
  startX: number
  startY: number
}

export interface Qix {
  x: number
  y: number
  heading: number
  speed: number
  turnTimer: number
  /** Cells in the open pocket this Qix lives in. Small means nearly trapped. */
  room: number
  /** 0..1 aggression when locking onto a long exposed line. */
  alert: number
  /** Point on the live line this Qix is currently eyeing. */
  targetX: number
  targetY: number
  /** Brief grace after a wall bounce so pursuit glides around peninsulas. */
  bounceLock: number
}

export interface Sparx {
  x: number
  y: number
  px: number
  py: number
  progress: number
  moveTimer: number
  speed: number
}

export interface Gem {
  x: number
  y: number
  taken: boolean
}

export interface DeathRecord {
  cause: DeathCause
  /** Distance from launch cell to nearest jellyfish when this line began (Infinity if on shore). */
  launchDist: number
  /** Trail length in cells at the moment of death. */
  trailLen: number
  /** Whether the player used SURGE during this exposed cut. */
  surged: boolean
  level: number
}

export interface ReefStats {
  cuts: number
  cleanCuts: number
  bestCut: number
  bestStreak: number
  gems: number
  trapped: number
  closeCalls: number
}

export interface CleaveState {
  grid: Uint8Array
  /**
   * Land that stays walkable for good: the border ring and every finished line.
   * Together they always form one connected network, so the player and the
   * Sparx can always reach each other — even across land with no field beside it.
   */
  edge: Uint8Array
  /** Pre-claimed coral rock outcrops that give each reef its own shape and tactical coves. */
  rock: Uint8Array
  /** Open water cells at the start of the current reef (INTERIOR minus coral rock outcrops). */
  openStart: number
  /** Named formation for this reef (e.g. "CORAL COVE", "TWIN CAPES"). */
  reefShape: string
  /** Bumped whenever claimed land changes, so the renderer can cache it. */
  version: number
  player: Player
  trail: number[]
  qix: Qix[]
  sparx: Sparx[]
  gems: Gem[]
  level: number
  lives: number
  score: number
  nextExtraLife: number
  claimed: number
  phase: Phase
  phaseTimer: number
  /** Seconds of play on this level. The clear bonus counts down with it. */
  levelTime: number
  /** Seconds spent out in open water on the current unfinished line. */
  cutTime: number
  /** Distance to nearest jellyfish when the current line launched. */
  launchQixDist: number
  /** Whether SURGE was used during the current line. */
  cutSurged: boolean
  /** Closest any Qix came to the current line while it was open. */
  minQixDist: number
  /** Consecutive clean cuts without losing a boat (0..MAX_STREAK). */
  streak: number
  /** Cause of the most recent life loss, so the end card stays honest. */
  lastDeathCause?: DeathCause
  /** Detailed record of each lost boat for specific, coaching end-card feedback. */
  deathLog: DeathRecord[]
  invulnerable: number
  surge: number
  surging: boolean
  /** Emptied surge stays off until SPACE is released. */
  surgeLocked: boolean
  elapsed: number
  reefStats: ReefStats
  stats: {
    cuts: number
    cleanCuts: number
    bigCuts: number
    bestCut: number
    bestStreak: number
    closeCalls: number
    gems: number
    trapped: number
    levelsCleared: number
  }
}

export interface CleaveInput {
  /** Held direction. Moves you along the coast. */
  dx: number
  dy: number
  /** An arrow pressed fresh this step. Steers in the field and launches off the coast. */
  turn?: Dir | null
  surge: boolean
}

export interface ClaimEvent {
  cells: number[]
  percent: number
  /** Size tier: 1 (<5%), 2 (5–12%), 3 (12–22%), 4 (22%+). */
  tier: number
  /** Size multiplier for this cut (1.0, 1.5, 2.2, 2.8). */
  sizeMult: number
  /** True when the cut was compact, tidy, and substantial enough to build streak. */
  clean: boolean
  /** Number of 90-degree turns in the drawn line. */
  bends: number
  /** Cells claimed per cell of drawn line. */
  efficiency: number
  /** Active chain streak count after this cut. */
  streak: number
  /** True when a Qix came within a hair of the line before it closed. */
  closeCall: boolean
  /**
   * The line split jellyfish into separate pockets and so filled nothing but
   * itself — legal, but it looks like a failed cut unless the game says so.
   */
  split: boolean
  points: number
  gems: number
  trapped: number
  /** Where the line closed, which is where the fill radiates from. */
  originX: number
  originY: number
  /** Centroid of everything claimed, for the score popup. */
  cx: number
  cy: number
}

export interface CutPreview {
  /** Cells that would be claimed if the boat sailed straight ahead to shore. */
  cells: number[]
  percent: number
  tier: number
  /** If sailing straight ahead would hit your own line, the impact cell. */
  selfHit?: { x: number; y: number }
  /** Projected straight path cells from the boat to shore or selfHit. */
  path: { x: number; y: number }[]
  /** Land cell where straight continuation would close. */
  landX?: number
  landY?: number
}

export interface CleaveEvents {
  startedCut?: boolean
  moved?: boolean
  claimed?: ClaimEvent
  died?: { cause: DeathCause; x: number; y: number; trail: number[]; startX: number; startY: number }
  levelClear?: { level: number; bonus: number; percent: number; perfect: boolean }
  levelStart?: number
  respawned?: boolean
  extraLife?: boolean
  gameOver?: boolean
}

export const index = (x: number, y: number): number => y * COLS + x
export const cellX = (i: number): number => i % COLS
export const cellY = (i: number): number => Math.floor(i / COLS)
export const inBounds = (x: number, y: number): boolean =>
  x >= 0 && y >= 0 && x < COLS && y < ROWS

export function claimedPercent(state: CleaveState): number {
  const denom = Math.max(1, state.openStart)
  return (state.claimed / denom) * 100
}

/**
 * Land you can stand on: claimed, and touching open field or a line on any of
 * its eight sides. Deep inland is out of bounds — it is not where the game is.
 */
export function isCoast(grid: Uint8Array, cell: number): boolean {
  if (grid[cell] !== CLAIMED) return false
  const x = cellX(cell)
  const y = cellY(cell)
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue
      const nx = x + dx
      const ny = y + dy
      if (!inBounds(nx, ny)) continue
      if (grid[index(nx, ny)] !== CLAIMED) return true
    }
  }
  return false
}

/**
 * Where the player and Sparx may stand: the coast, plus the border and every
 * finished line. Deep inland is out of bounds — it is not where the game is.
 */
export function isWalkable(state: Pick<CleaveState, 'grid' | 'edge'>, cell: number): boolean {
  if (state.grid[cell] !== CLAIMED) return false
  return state.edge[cell] === 1 || isCoast(state.grid, cell)
}

/** Difficulty for a level, all in one place so the briefing can quote it. */
export function levelParams(level: number) {
  return {
    qix: level >= 7 ? 3 : level >= 4 ? 2 : 1,
    qixSpeed: Math.min(8.2, 6.8 + 0.35 * (level - 1)),
    sparx: level <= 1 ? 0 : Math.min(4, 1 + Math.floor((level - 2) / 2)),
    sparxSpeed: Math.min(10.5, 6.2 + 0.55 * (level - 1)),
    gems: Math.min(6, 2 + level),
  }
}

/** Cut size tier: 1 (<5%), 2 (5–12%), 3 (12–22%), 4 (22%+). */
export function cutTier(cells: number, totalOpen = INTERIOR): number {
  const pct = (cells / Math.max(1, totalOpen)) * 100
  if (pct >= 22) return 4
  if (pct >= 12) return 3
  if (pct >= 5) return 2
  return 1
}

/** Capped size multiplier: rewards bold 12–24% cuts without letting giant reckless dives dominate. */
export function cutMultiplier(cells: number, totalOpen = INTERIOR): number {
  const tier = cutTier(cells, totalOpen)
  return tier === 4 ? 2.4 : tier === 3 ? 2.0 : tier === 2 ? 1.5 : 1.0
}

/** Streak multiplier for consecutive clean cuts (×1.0 up to ×2.75) — resets on death so survival wins. */
export function streakMultiplier(streak: number): number {
  const clamped = Math.max(0, Math.min(MAX_STREAK, streak))
  return 1 + Math.max(0, clamped - 1) * 0.35
}

/** Points for one cut: tapered area × size tier × chain streak × clean bonus × level. */
export function cutPoints(cells: number, level: number, streak = 1, clean = false, totalOpen = INTERIOR): number {
  const cap = totalOpen * CUT_DIMINISH_SHARE
  const effective = cells <= cap ? cells : cap + (cells - cap) * CUT_DIMINISH_RATE
  const cleanBonus = clean ? 1.2 : 1.0
  return Math.round(effective * POINTS.perCell * cutMultiplier(cells, totalOpen) * streakMultiplier(streak) * cleanBonus * level)
}

function emptyReefStats(): ReefStats {
  return { cuts: 0, cleanCuts: 0, bestCut: 0, bestStreak: 0, gems: 0, trapped: 0, closeCalls: 0 }
}

export function createState(rng: Rng): CleaveState {
  const state: CleaveState = {
    grid: new Uint8Array(COLS * ROWS),
    edge: new Uint8Array(COLS * ROWS),
    rock: new Uint8Array(COLS * ROWS),
    openStart: INTERIOR,
    reefShape: 'CORAL COVE',
    version: 0,
    player: {
      x: 0, y: 0, px: 0, py: 0,
      dir: { x: 0, y: -1 }, turns: [],
      progress: 1, moveTimer: 0, ledge: 0, drawing: false, startX: 0, startY: 0,
    },
    trail: [],
    qix: [],
    sparx: [],
    gems: [],
    level: 1,
    lives: START_LIVES,
    score: 0,
    nextExtraLife: FIRST_EXTRA_LIFE,
    claimed: 0,
    phase: 'ready',
    phaseTimer: READY_TIME,
    levelTime: 0,
    cutTime: 0,
    launchQixDist: Infinity,
    cutSurged: false,
    minQixDist: Infinity,
    streak: 0,
    lastDeathCause: undefined,
    deathLog: [],
    invulnerable: 0,
    surge: 1,
    surging: false,
    surgeLocked: false,
    elapsed: 0,
    reefStats: emptyReefStats(),
    stats: {
      cuts: 0, cleanCuts: 0, bigCuts: 0, bestCut: 0, bestStreak: 0, closeCalls: 0,
      gems: 0, trapped: 0, levelsCleared: 0,
    },
  }
  setupLevel(state, rng)
  return state
}

/** Paint a rounded rocky coral outcrop connected to the border, keeping spawn safe. */
function carveOutcrop(
  grid: Uint8Array,
  rock: Uint8Array,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  roundCorners = true,
): void {
  const lx = Math.max(1, Math.min(x0, x1))
  const rx = Math.min(COLS - 2, Math.max(x0, x1))
  const ty = Math.max(1, Math.min(y0, y1))
  const by = Math.min(ROWS - 9, Math.max(y0, y1))
  if (lx > rx || ty > by) return
  for (let y = ty; y <= by; y++) {
    for (let x = lx; x <= rx; x++) {
      if (roundCorners && rx - lx >= 2 && by - ty >= 2) {
        const atCorner = (x === lx || x === rx) && (y === ty || y === by)
        // Only round corners that face open water (not touching the outer wall).
        if (atCorner && x > 1 && x < COLS - 2 && y > 1 && y < ROWS - 2) continue
      }
      const c = index(x, y)
      grid[c] = CLAIMED
      rock[c] = 1
    }
  }
}

const REEF_SHAPES = ['CORAL COVE', 'TWIN CAPES', 'REEF JETTY', 'THREE SHOALS', 'LAGOON ARCH'] as const

/** Generate seeded coastal coral rock formations so every reef has a distinct layout. */
function buildReefShape(state: CleaveState, rng: Rng): number {
  const { grid, rock } = state
  const mirrorX = rng.chance(0.5)
  const fx = (x: number) => (mirrorX ? COLS - 1 - x : x)
  // Reef 1 always uses the welcoming Coral Cove (or Three Shoals) with gentle size; later reefs cycle & vary by seed.
  const idx = state.level === 1
    ? (rng.chance(0.65) ? 0 : 3)
    : ((state.level - 1 + rng.int(0, 2)) % REEF_SHAPES.length)
  const shape = REEF_SHAPES[idx] ?? 'CORAL COVE'
  state.reefShape = shape

  if (shape === 'CORAL COVE') {
    const cy = rng.int(16, 26)
    const reach = rng.int(5, 7)
    const thick = rng.int(6, 8)
    carveOutcrop(grid, rock, fx(1), cy, fx(reach), cy + thick)
    // Smaller rocky shelf in the opposite upper corner
    const sx = rng.int(5, 7)
    const sy = rng.int(5, 7)
    carveOutcrop(grid, rock, fx(COLS - 1 - sx), 1, fx(COLS - 2), sy)
  } else if (shape === 'TWIN CAPES') {
    const yLeft = rng.int(12, 18)
    const yRight = rng.int(27, 34)
    const reachL = rng.int(7, 9)
    const reachR = rng.int(7, 9)
    carveOutcrop(grid, rock, fx(1), yLeft, fx(reachL), yLeft + 5)
    carveOutcrop(grid, rock, fx(COLS - 1 - reachR), yRight, fx(COLS - 2), yRight + 5)
  } else if (shape === 'REEF JETTY') {
    const jx = rng.int(12, 20)
    const jLen = rng.int(9, 12)
    carveOutcrop(grid, rock, fx(jx), 1, fx(jx + 3), jLen)
    // Rounded tidepool bulb at tip of jetty
    carveOutcrop(grid, rock, fx(jx - 1), jLen - 3, fx(jx + 4), jLen + 1)
    // Small side shoal lower down
    const sy = rng.int(28, 35)
    carveOutcrop(grid, rock, fx(1), sy, fx(5), sy + 5)
  } else if (shape === 'THREE SHOALS') {
    const topX = rng.int(11, 20)
    carveOutcrop(grid, rock, fx(topX), 1, fx(topX + 6), 4)
    const ly = rng.int(14, 21)
    carveOutcrop(grid, rock, fx(1), ly, fx(5), ly + 6)
    const ry = rng.int(25, 33)
    carveOutcrop(grid, rock, fx(COLS - 6), ry, fx(COLS - 2), ry + 6)
  } else {
    // LAGOON ARCH: hooked coral headland creating a sheltered pocket
    const ay = rng.int(14, 22)
    const reach = rng.int(8, 10)
    carveOutcrop(grid, rock, fx(1), ay, fx(reach), ay + 3)
    carveOutcrop(grid, rock, fx(reach - 2), ay, fx(reach), ay + 9)
    const ry = rng.int(30, 36)
    carveOutcrop(grid, rock, fx(COLS - 6), ry, fx(COLS - 2), ry + 5)
  }

  let rockCount = 0
  for (let i = 0; i < rock.length; i++) {
    if (rock[i] === 1) rockCount += 1
  }
  return rockCount
}

export function setupLevel(state: CleaveState, rng: Rng): void {
  const { grid, edge, rock } = state
  grid.fill(OPEN)
  edge.fill(0)
  rock.fill(0)
  for (let x = 0; x < COLS; x++) {
    grid[index(x, 0)] = CLAIMED
    grid[index(x, ROWS - 1)] = CLAIMED
    edge[index(x, 0)] = 1
    edge[index(x, ROWS - 1)] = 1
  }
  for (let y = 0; y < ROWS; y++) {
    grid[index(0, y)] = CLAIMED
    grid[index(COLS - 1, y)] = CLAIMED
    edge[index(0, y)] = 1
    edge[index(COLS - 1, y)] = 1
  }

  const rockCount = buildReefShape(state, rng)
  state.openStart = INTERIOR - rockCount
  state.levelTime = 0
  state.cutTime = 0
  state.launchQixDist = Infinity
  state.cutSurged = false
  state.minQixDist = Infinity
  state.claimed = 0
  state.trail = []
  state.reefStats = emptyReefStats()
  state.version += 1

  const player = state.player
  player.x = player.px = Math.floor(COLS / 2)
  player.y = player.py = ROWS - 1
  player.dir = { x: 0, y: -1 }
  player.turns = []
  player.progress = 1
  player.moveTimer = 0
  player.ledge = 0
  player.drawing = false

  const params = levelParams(state.level)

  const clearForQix = (qx: number, qy: number): boolean => {
    const r = Math.ceil(QIX_RADIUS) + 1
    const cx = Math.floor(qx)
    const cy = Math.floor(qy)
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (!inBounds(cx + dx, cy + dy)) return false
        if (grid[index(cx + dx, cy + dy)] !== OPEN) return false
      }
    }
    return true
  }

  state.qix = []
  for (let i = 0; i < params.qix; i++) {
    let qx = COLS * 0.5
    let qy = ROWS * 0.42
    for (let attempt = 0; attempt < 200; attempt++) {
      const tx = rng.range(COLS * 0.24, COLS * 0.76)
      const ty = rng.range(ROWS * 0.2, ROWS * 0.62)
      const farFromOthers = state.qix.every((o) => Math.hypot(o.x - tx, o.y - ty) >= 7)
      if (clearForQix(tx, ty) && farFromOthers) {
        qx = tx
        qy = ty
        break
      }
    }
    state.qix.push({
      x: qx,
      y: qy,
      heading: rng.range(0, Math.PI * 2),
      speed: params.qixSpeed,
      turnTimer: rng.range(0.3, 1),
      room: state.openStart,
      alert: 0,
      targetX: qx,
      targetY: qy,
      bounceLock: 0,
    })
  }

  // Crabs enter from the top corners and the top middle — always on guaranteed border cells.
  const sparxStarts: [number, number][] = [
    [1, 0], [COLS - 2, 0], [Math.floor(COLS / 2), 0], [0, Math.floor(ROWS / 3)],
  ]
  state.sparx = []
  for (let i = 0; i < params.sparx; i++) {
    const start = sparxStarts[i % sparxStarts.length] ?? [1, 0]
    state.sparx.push({
      x: start[0], y: start[1], px: start[0], py: start[1],
      progress: 1, moveTimer: 0, speed: params.sparxSpeed,
    })
  }

  state.gems = []
  for (let attempt = 0; attempt < 500 && state.gems.length < params.gems; attempt++) {
    const x = rng.int(3, COLS - 4)
    const y = rng.int(3, ROWS - 5)
    if (grid[index(x, y)] !== OPEN) continue
    const crowded = state.gems.some((g) => Math.abs(g.x - x) + Math.abs(g.y - y) < 8)
    const nearQix = state.qix.some((q) => Math.hypot(q.x - x, q.y - y) < 4.5)
    if (!crowded && !nearQix) state.gems.push({ x, y, taken: false })
  }

  state.phase = 'ready'
  state.phaseTimer = READY_TIME
  state.invulnerable = 0
  state.surge = 1
  state.surging = false
  state.surgeLocked = false
}

function playerInterval(state: CleaveState): number {
  const base = state.player.drawing ? FIELD_SPEED : LAND_SPEED
  return 1 / (base * (state.surging ? SURGE_MULTIPLIER : 1))
}

const isReverse = (a: Dir, b: Dir): boolean => a.x === -b.x && a.y === -b.y && (a.x !== 0 || a.y !== 0)
const sameDir = (a: Dir, b: Dir): boolean => a.x === b.x && a.y === b.y

export function step(state: CleaveState, input: CleaveInput, dt: number, rng: Rng): CleaveEvents {
  const events: CleaveEvents = {}
  state.elapsed += dt

  switch (state.phase) {
    case 'over':
      return events
    case 'ready':
      moveQix(state, dt, rng)
      state.phaseTimer -= dt
      if (state.phaseTimer <= 0 || (input.turn && state.phaseTimer <= READY_TIME - READY_SKIP_AFTER)) {
        state.phase = 'play'
      }
      return events
    case 'dying':
      state.phaseTimer -= dt
      if (state.phaseTimer <= 0) {
        if (state.lives <= 0) {
          state.phase = 'over'
          events.gameOver = true
        } else {
          state.phase = 'play'
          state.invulnerable = INVULNERABLE_TIME
          events.respawned = true
        }
      }
      return events
    case 'clear':
      state.phaseTimer -= dt
      if (state.phaseTimer <= 0) {
        state.level += 1
        setupLevel(state, rng)
        events.levelStart = state.level
      }
      return events
    case 'play':
      break
  }

  const held: Dir = { x: Math.sign(input.dx), y: input.dx !== 0 ? 0 : Math.sign(input.dy) }
  state.levelTime += dt
  if (state.player.drawing) state.cutTime += dt
  const moving = state.player.drawing || held.x !== 0 || held.y !== 0
  updateSurge(state, input.surge, moving, dt)
  if (state.player.drawing && state.surging) state.cutSurged = true
  state.invulnerable = Math.max(0, state.invulnerable - dt)

  movePlayer(state, held, input.turn ?? null, dt, events)
  if (state.phase !== 'play') return events

  moveQix(state, dt, rng)
  if (state.player.drawing) {
    state.minQixDist = Math.min(state.minQixDist, qixLineDistance(state))
    if (state.invulnerable <= 0 && qixCutsLine(state)) {
      die(state, 'qix', events)
      return events
    }
  }

  moveSparx(state, dt, rng)
  if (!state.player.drawing && state.invulnerable <= 0 && sparxCatches(state)) {
    die(state, 'sparx', events)
  }
  return events
}

function updateSurge(state: CleaveState, held: boolean, moving: boolean, dt: number): void {
  if (!held) state.surgeLocked = false
  state.surging = held && moving && !state.surgeLocked && state.surge > 0
  if (state.surging) {
    state.surge = Math.max(0, state.surge - dt / SURGE_SECONDS)
    if (state.surge <= 0) state.surgeLocked = true
  } else {
    state.surge = Math.min(1, state.surge + dt / SURGE_REFILL_SECONDS)
  }
}

function movePlayer(state: CleaveState, held: Dir, turn: Dir | null, dt: number, events: CleaveEvents): void {
  const player = state.player

  if (player.drawing) {
    // In the field the heading persists; fresh presses queue turns. Held keys
    // are ignored, so a key still down from before can never undo a turn.
    if (turn) {
      const last = player.turns[player.turns.length - 1] ?? player.dir
      if (!isReverse(turn, last) && !sameDir(turn, last) && player.turns.length < 2) player.turns.push(turn)
    }
  } else {
    const wanted = turn ?? held
    if (wanted.x === 0 && wanted.y === 0) {
      // Idle on land: prime the timer so the next press moves at once.
      player.moveTimer = playerInterval(state)
      player.px = player.x
      player.py = player.y
      player.progress = 1
      player.ledge = 0
      return
    }
    if (!sameDir(wanted, player.dir)) player.ledge = 0
    player.dir = wanted
    // A fresh press moves at once, even between steps of a run along the coast.
    if (turn) player.moveTimer = Math.max(player.moveTimer, playerInterval(state))
    // A fresh press at the coast launches at once; a held key has to lean on
    // the ledge for a moment, so running along the coast never drops you in.
    const tx = player.x + wanted.x
    const ty = player.y + wanted.y
    if (inBounds(tx, ty) && state.grid[index(tx, ty)] === OPEN) {
      player.ledge = turn ? LEDGE_HOLD : player.ledge + dt
      if (player.ledge < LEDGE_HOLD) {
        player.moveTimer = playerInterval(state)
        player.progress = 1
        return
      }
    }
  }

  player.moveTimer += dt
  let interval = playerInterval(state)
  while (player.moveTimer >= interval) {
    player.moveTimer -= interval
    stepPlayer(state, events)
    if (state.phase !== 'play') return
    interval = playerInterval(state)
    if (!player.drawing && events.claimed) {
      // Closing a line ends the run of movement — do not carry on inland.
      player.moveTimer = 0
      break
    }
  }
  player.progress = Math.min(1, player.moveTimer / interval)
}

/** Advance the player exactly one cell. */
function stepPlayer(state: CleaveState, events: CleaveEvents): void {
  const player = state.player
  const { grid } = state

  if (player.drawing) {
    const next = player.turns.shift()
    if (next && !isReverse(next, player.dir)) player.dir = next
  }
  const tx = player.x + player.dir.x
  const ty = player.y + player.dir.y
  player.px = player.x
  player.py = player.y

  if (!inBounds(tx, ty)) return
  const target = index(tx, ty)
  const kind = grid[target]

  if (!player.drawing) {
    if (isWalkable(state, target)) {
      player.x = tx
      player.y = ty
      events.moved = true
    } else if (kind === OPEN) {
      player.drawing = true
      player.startX = player.x
      player.startY = player.y
      player.turns = []
      player.ledge = 0
      player.x = tx
      player.y = ty
      grid[target] = TRAIL
      state.trail = [target]
      state.cutTime = 0
      state.cutSurged = state.surging
      state.launchQixDist = state.qix.reduce(
        (m, q) => Math.min(m, Math.hypot(player.startX + 0.5 - q.x, player.startY + 0.5 - q.y)),
        Infinity,
      )
      state.minQixDist = Infinity
      events.startedCut = true
      events.moved = true
    }
    return
  }

  if (kind === TRAIL) {
    player.x = tx
    player.y = ty
    die(state, 'self', events)
    return
  }

  player.x = tx
  player.y = ty
  events.moved = true
  if (kind === OPEN) {
    grid[target] = TRAIL
    state.trail.push(target)
  } else {
    closeCut(state, events)
  }
}

/** Count 90-degree turns along a trail from `(startX, startY)` through `trail` to `(endX, endY)`. */
function countTrailBends(startX: number, startY: number, trail: number[], endX: number, endY: number): number {
  let prevX = startX
  let prevY = startY
  let prevDx = 0
  let prevDy = 0
  let bends = 0
  const visit = (x: number, y: number) => {
    const dx = Math.sign(x - prevX)
    const dy = Math.sign(y - prevY)
    if (dx !== 0 || dy !== 0) {
      if ((prevDx !== 0 || prevDy !== 0) && (dx !== prevDx || dy !== prevDy)) bends += 1
      prevDx = dx
      prevDy = dy
    }
    prevX = x
    prevY = y
  }
  for (const cell of trail) visit(cellX(cell), cellY(cell))
  visit(endX, endY)
  return bends
}

/**
 * The line reached land. Turn it into land, then fill every open pocket that
 * has no Qix in it — and every pocket small enough to trap one.
 */
export function closeCut(state: CleaveState, events: CleaveEvents): void {
  const { grid } = state
  const player = state.player
  const claimedCells: number[] = []
  const bends = countTrailBends(player.startX, player.startY, state.trail, player.x, player.y)

  for (const cell of state.trail) {
    grid[cell] = CLAIMED
    state.edge[cell] = 1
    claimedCells.push(cell)
  }
  state.trail = []
  state.cutTime = 0
  player.drawing = false
  player.turns = []

  const regions = findOpenRegions(grid)
  const qixRegion = state.qix.map((q) => regions.id[index(Math.floor(q.x), Math.floor(q.y))] ?? -1)
  const trappedQix = new Set<number>()
  const lineOnly = claimedCells.length

  regions.cells.forEach((cells, id) => {
    const holders = qixRegion.flatMap((r, qi) => (r === id ? [qi] : []))
    const trap = holders.length > 0 && cells.length <= CAPTURE_CELLS
    if (holders.length > 0 && !trap) {
      for (const qi of holders) {
        const q = state.qix[qi]
        if (q) q.room = cells.length
      }
      return
    }
    for (const qi of holders) trappedQix.add(qi)
    for (const cell of cells) {
      grid[cell] = CLAIMED
      claimedCells.push(cell)
    }
  })

  state.qix = state.qix.filter((_, qi) => !trappedQix.has(qi))

  // Every Qix captured: there is nothing left to defend the rest of the field.
  if (state.qix.length === 0) {
    for (let i = 0; i < grid.length; i++) {
      if (grid[i] === OPEN) {
        grid[i] = CLAIMED
        claimedCells.push(i)
      }
    }
  }

  let gems = 0
  for (const gem of state.gems) {
    if (!gem.taken && grid[index(gem.x, gem.y)] === CLAIMED) {
      gem.taken = true
      gems += 1
    }
  }

  state.claimed += claimedCells.length
  state.version += 1

  // Land behind the new coast is no longer walkable; step back onto the coast.
  // A Sparx must never be put down on top of the ship that just scored.
  snapToCoast(state, player)
  const fromPlayer = coastDistances(state, index(player.x, player.y))
  for (const s of state.sparx) {
    snapToCoast(state, s)
    keepAway(state, s, fromPlayer)
  }

  const denom = Math.max(1, state.openStart)
  const percent = (claimedCells.length / denom) * 100
  const tier = cutTier(claimedCells.length, denom)
  const sizeMult = cutMultiplier(claimedCells.length, denom)
  const split = claimedCells.length === lineOnly && new Set(qixRegion).size > 1
  const efficiency = claimedCells.length / Math.max(1, lineOnly)
  const clean = !split && percent >= 4.5 && bends <= 3 && efficiency >= 2.6
  if (clean) {
    state.streak = Math.min(MAX_STREAK, state.streak + 1)
    state.stats.cleanCuts += 1
    state.reefStats.cleanCuts += 1
  } else if (bends > 4) {
    state.streak = Math.max(0, state.streak - 1)
  }
  state.stats.bestStreak = Math.max(state.stats.bestStreak, state.streak)
  state.reefStats.bestStreak = Math.max(state.reefStats.bestStreak, state.streak)

  const closeCall = !split && percent >= 4 && state.minQixDist < QIX_HIT + CLOSE_CALL_MARGIN
  if (closeCall) {
    state.stats.closeCalls += 1
    state.reefStats.closeCalls += 1
  }
  state.minQixDist = Infinity
  state.cutSurged = false

  const points = cutPoints(claimedCells.length, state.level, Math.max(1, state.streak), clean, denom)
    + gems * POINTS.gem * state.level
    + trappedQix.size * POINTS.trap * state.level
    + (closeCall ? POINTS.closeCall * state.level : 0)

  let sx = 0
  let sy = 0
  for (const cell of claimedCells) {
    sx += cellX(cell)
    sy += cellY(cell)
  }
  const count = Math.max(1, claimedCells.length)

  state.stats.cuts += 1
  if (percent >= 12) state.stats.bigCuts += 1
  state.stats.bestCut = Math.max(state.stats.bestCut, percent)
  state.stats.gems += gems
  state.stats.trapped += trappedQix.size

  state.reefStats.cuts += 1
  state.reefStats.bestCut = Math.max(state.reefStats.bestCut, percent)
  state.reefStats.gems += gems
  state.reefStats.trapped += trappedQix.size

  events.claimed = {
    cells: claimedCells,
    percent,
    tier,
    sizeMult,
    clean,
    bends,
    efficiency,
    streak: state.streak,
    closeCall,
    split,
    points,
    gems,
    trapped: trappedQix.size,
    originX: player.x,
    originY: player.y,
    cx: sx / count,
    cy: sy / count,
  }
  addScore(state, points, events)

  const total = claimedPercent(state)
  if (total >= TARGET * 100 || state.qix.length === 0) {
    const over = Math.max(0, Math.floor(total) - TARGET * 100)
    const bonus = (clearBonus(state) + over * POINTS.overshootPerPercent * state.level)
    addScore(state, bonus, events)
    state.stats.levelsCleared += 1
    state.phase = 'clear'
    state.phaseTimer = CLEAR_TIME
    events.levelClear = { level: state.level, bonus, percent: total, perfect: state.qix.length === 0 }
  }
}

/**
 * Predict what would happen if the boat sailed straight ahead until shore or
 * its own line. Pure and fast enough to run whenever the boat advances a cell.
 */
export function previewCut(state: CleaveState): CutPreview | null {
  const player = state.player
  if (!player.drawing || state.trail.length === 0) return null
  const dir = player.turns[0] ?? player.dir
  if (dir.x === 0 && dir.y === 0) return null

  const path: { x: number; y: number }[] = []
  let x = player.x + dir.x
  let y = player.y + dir.y
  let landX: number | undefined
  let landY: number | undefined

  while (inBounds(x, y)) {
    const kind = state.grid[index(x, y)]
    if (kind === TRAIL) {
      return { cells: [], percent: 0, tier: 1, selfHit: { x, y }, path }
    }
    if (kind === CLAIMED) {
      landX = x
      landY = y
      break
    }
    path.push({ x, y })
    x += dir.x
    y += dir.y
  }

  if (landX === undefined || landY === undefined) return null

  const copy = new Uint8Array(state.grid)
  const cells: number[] = []
  for (const c of state.trail) {
    copy[c] = CLAIMED
    cells.push(c)
  }
  for (const p of path) {
    const c = index(p.x, p.y)
    copy[c] = CLAIMED
    cells.push(c)
  }

  const regions = findOpenRegions(copy)
  const qixRegion = state.qix.map((q) => regions.id[index(Math.floor(q.x), Math.floor(q.y))] ?? -1)
  regions.cells.forEach((regionCells, id) => {
    const holders = qixRegion.filter((r) => r === id).length
    if (holders > 0 && regionCells.length > CAPTURE_CELLS) return
    for (const c of regionCells) cells.push(c)
  })

  const denom = Math.max(1, state.openStart)
  const percent = (cells.length / denom) * 100
  return {
    cells,
    percent,
    tier: cutTier(cells.length, denom),
    path,
    landX,
    landY,
  }
}

/** Move something standing inland to the nearest coast cell. */
function snapToCoast(state: CleaveState, who: { x: number; y: number; px: number; py: number }): void {
  const { grid } = state
  const from = index(who.x, who.y)
  if (isWalkable(state, from) || grid[from] !== CLAIMED) return
  const seen = new Uint8Array(grid.length)
  seen[from] = 1
  const queue = [from]
  for (let head = 0; head < queue.length; head++) {
    const cell = queue[head] as number
    if (isWalkable(state, cell)) {
      who.x = who.px = cellX(cell)
      who.y = who.py = cellY(cell)
      return
    }
    for (const next of neighbours(cell)) {
      if (grid[next] === CLAIMED && !seen[next]) {
        seen[next] = 1
        queue.push(next)
      }
    }
  }
}

/** Walk a Sparx along the coast until it is at least `SPARX_SAFE_STEPS` from the ship. */
function keepAway(state: CleaveState, s: Sparx, fromPlayer: Int32Array): void {
  const start = index(s.x, s.y)
  const d = fromPlayer[start] ?? -1
  if (d === -1 || d >= SPARX_SAFE_STEPS) return
  const seen = new Uint8Array(state.grid.length)
  seen[start] = 1
  const queue = [start]
  for (let head = 0; head < queue.length; head++) {
    const cell = queue[head] as number
    if ((fromPlayer[cell] ?? -1) >= SPARX_SAFE_STEPS) {
      s.x = s.px = cellX(cell)
      s.y = s.py = cellY(cell)
      s.moveTimer = 0
      return
    }
    for (const next of neighbours(cell)) {
      if (!seen[next] && isWalkable(state, next)) {
        seen[next] = 1
        queue.push(next)
      }
    }
  }
}

function addScore(state: CleaveState, points: number, events: CleaveEvents): void {
  state.score += points
  while (state.score >= state.nextExtraLife) {
    state.nextExtraLife += EXTRA_LIFE_EVERY
    if (state.lives < MAX_LIVES) {
      state.lives += 1
      events.extraLife = true
    }
  }
}

/** Label every connected open area. Lines and land both count as walls. */
export function findOpenRegions(grid: Uint8Array): { id: Int32Array; cells: number[][] } {
  const id = new Int32Array(grid.length).fill(-1)
  const cells: number[][] = []
  const stack: number[] = []
  for (let start = 0; start < grid.length; start++) {
    if (grid[start] !== OPEN || id[start] !== -1) continue
    const region: number[] = []
    id[start] = cells.length
    stack.push(start)
    while (stack.length > 0) {
      const cell = stack.pop() as number
      region.push(cell)
      const x = cellX(cell)
      const y = cellY(cell)
      if (x > 0) visit(cell - 1)
      if (x < COLS - 1) visit(cell + 1)
      if (y > 0) visit(cell - COLS)
      if (y < ROWS - 1) visit(cell + COLS)
    }
    cells.push(region)
  }
  return { id, cells }

  function visit(next: number): void {
    if (grid[next] === OPEN && id[next] === -1) {
      id[next] = cells.length
      stack.push(next)
    }
  }
}

function die(state: CleaveState, cause: DeathCause, events: CleaveEvents): void {
  const player = state.player
  const trail = state.trail
  state.deathLog.push({
    cause,
    launchDist: player.drawing ? state.launchQixDist : Infinity,
    trailLen: trail.length,
    surged: state.cutSurged,
    level: state.level,
  })
  for (const cell of trail) state.grid[cell] = OPEN
  events.died = { cause, x: player.x, y: player.y, trail, startX: player.startX, startY: player.startY }
  state.trail = []
  state.cutTime = 0
  state.launchQixDist = Infinity
  state.cutSurged = false
  state.minQixDist = Infinity
  state.streak = 0
  state.lastDeathCause = cause
  for (const q of state.qix) q.alert = 0

  if (player.drawing) {
    player.x = player.px = player.startX
    player.y = player.py = player.startY
    player.drawing = false
  }
  player.turns = []
  player.progress = 1
  player.moveTimer = 0
  player.ledge = 0

  state.lives -= 1
  state.phase = 'dying'
  state.phaseTimer = DYING_TIME
  state.surging = false
  scatterSparx(state)
}

/** After a death, send every Sparx to the far side of the coast. */
function scatterSparx(state: CleaveState): void {
  if (state.sparx.length === 0) return
  const distance = coastDistances(state, index(state.player.x, state.player.y))
  let farthest = 0
  for (let i = 0; i < distance.length; i++) {
    if ((distance[i] ?? -1) > (distance[farthest] ?? -1)) farthest = i
  }
  state.sparx.forEach((s, i) => {
    // Spread them a little so they do not arrive as one.
    let cell = farthest
    for (let n = 0; n < i * 3; n++) {
      const here = distance[cell] ?? 0
      const next = neighbours(cell).find((c) => (distance[c] ?? -1) >= 0 && (distance[c] ?? 0) < here)
      if (next === undefined) break
      cell = next
    }
    s.x = s.px = cellX(cell)
    s.y = s.py = cellY(cell)
    s.progress = 1
    s.moveTimer = 0
  })
}

function neighbours(cell: number): number[] {
  const x = cellX(cell)
  const y = cellY(cell)
  const out: number[] = []
  if (x > 0) out.push(cell - 1)
  if (x < COLS - 1) out.push(cell + 1)
  if (y > 0) out.push(cell - COLS)
  if (y < ROWS - 1) out.push(cell + COLS)
  return out
}

/** Breadth-first distance along the coast from one cell. -1 is unreachable. */
export function coastDistances(state: Pick<CleaveState, 'grid' | 'edge'>, from: number): Int32Array {
  const { grid } = state
  const distance = new Int32Array(grid.length).fill(-1)
  if (!isWalkable(state, from)) return distance
  distance[from] = 0
  const queue = [from]
  for (let head = 0; head < queue.length; head++) {
    const cell = queue[head] as number
    const d = distance[cell] as number
    for (const next of neighbours(cell)) {
      if (distance[next] === -1 && isWalkable(state, next)) {
        distance[next] = d + 1
        queue.push(next)
      }
    }
  }
  return distance
}

function wrapAngle(a: number): number {
  let d = (a + Math.PI) % (Math.PI * 2)
  if (d < 0) d += Math.PI * 2
  return d - Math.PI
}

function nearestLinePoint(state: CleaveState, q: Qix): { x: number; y: number; dist: number } {
  const ship = shipCentre(state)
  let bx = ship.x
  let by = ship.y
  let best = Math.hypot(ship.x - q.x, ship.y - q.y)
  const ahead = state.trail[state.trail.length - 1]
  for (const cell of state.trail) {
    if (cell === ahead) continue
    const cx = cellX(cell) + 0.5
    const cy = cellY(cell) + 0.5
    const d = Math.hypot(cx - q.x, cy - q.y)
    if (d < best) {
      best = d
      bx = cx
      by = cy
    }
  }
  return { x: bx, y: by, dist: best }
}

function moveQix(state: CleaveState, dt: number, rng: Rng): void {
  const { grid } = state
  const passable = (x: number, y: number): boolean => {
    const cx = Math.floor(x)
    const cy = Math.floor(y)
    if (!inBounds(cx, cy)) return false
    return grid[index(cx, cy)] !== CLAIMED
  }

  const exposed = state.phase === 'play' && state.player.drawing && state.trail.length >= 4

  for (const q of state.qix) {
    q.bounceLock = Math.max(0, q.bounceLock - dt)

    if (exposed) {
      const target = nearestLinePoint(state, q)
      q.targetX = target.x
      q.targetY = target.y
      const lenFactor = Math.max(0, Math.min(1, (state.trail.length - 8) / 18))
      const timeFactor = Math.max(0, Math.min(1, (state.cutTime - 0.65) / 1.7))
      const proxFactor = Math.max(0, Math.min(1, 1 - (target.dist - 4) / 18))
      const rawAlert = Math.max(lenFactor, timeFactor) * (0.48 + 0.52 * proxFactor)
        + (lenFactor > 0.45 ? 0.35 : 0)
      const want = Math.max(0, Math.min(1, rawAlert))
      q.alert += (want - q.alert) * Math.min(1, dt * 4.5)
    } else {
      q.alert = Math.max(0, q.alert - dt * 2.5)
    }

    q.turnTimer -= dt
    if (q.turnTimer <= 0) {
      // Calm patrol wanders widely; an alerted jellyfish stays focused on the line.
      const wander = 1.15 * (1 - q.alert * 0.7)
      q.heading += rng.range(-wander, wander)
      q.turnTimer = rng.range(0.32, 1.05)
    }

    if (exposed && q.alert > 0.1 && q.bounceLock <= 0 && q.speed > 0) {
      const desired = Math.atan2(q.targetY - q.y, q.targetX - q.x)
      const diff = wrapAngle(desired - q.heading)
      // Later reefs escalate via sharper pursuit turns & extra jellyfish rather than outrunning the boat.
      const maxTurn = q.alert * (2.6 + (state.level - 1) * 0.45) * dt
      q.heading += Math.max(-maxTurn, Math.min(maxTurn, diff))
    }

    const activeSpeed = Math.min(MAX_QIX_SPEED, q.speed * (1 + q.alert * 0.38))
    const vx = Math.cos(q.heading) * activeSpeed
    const vy = Math.sin(q.heading) * activeSpeed
    let blockedX = false
    let blockedY = false

    // Probe at several depths so the probe can never step clean over a
    // one-cell wall, and at the full body radius so the bell never sinks
    // into land where it would seem to touch a ship it cannot hurt.
    const clearX = (x: number) => {
      const s = Math.sign(vx)
      return passable(x, q.y) && passable(x + s * QIX_RADIUS * 0.5, q.y) && passable(x + s * QIX_RADIUS, q.y)
    }
    const clearY = (y: number) => {
      const s = Math.sign(vy)
      return passable(q.x, y) && passable(q.x, y + s * QIX_RADIUS * 0.5) && passable(q.x, y + s * QIX_RADIUS)
    }

    const nx = q.x + vx * dt
    if (clearX(nx)) q.x = nx
    else blockedX = true

    const ny = q.y + vy * dt
    if (clearY(ny)) q.y = ny
    else blockedY = true

    if (blockedX) {
      q.heading = Math.PI - q.heading
      q.bounceLock = 0.2
    }
    if (blockedY) {
      q.heading = -q.heading
      q.bounceLock = 0.2
    }
  }
}

/** Shortest distance from any Qix to the player or any cell of the line, in cells. */
export function qixLineDistance(state: CleaveState): number {
  let nearest = Infinity
  const ship = shipCentre(state)
  const ahead = state.trail[state.trail.length - 1]
  for (const q of state.qix) {
    nearest = Math.min(nearest, Math.hypot(ship.x - q.x, ship.y - q.y))
    for (const cell of state.trail) {
      if (cell === ahead) continue
      nearest = Math.min(nearest, Math.hypot(cellX(cell) + 0.5 - q.x, cellY(cell) + 0.5 - q.y))
    }
  }
  return nearest
}

/** Where the ship is drawn: between the cell it left and the cell it is entering. */
export function shipCentre(state: CleaveState): { x: number; y: number } {
  const p = state.player
  const t = p.progress < 0 ? 0 : p.progress > 1 ? 1 : p.progress
  return { x: p.px + (p.x - p.px) * t + 0.5, y: p.py + (p.y - p.py) * t + 0.5 }
}

/**
 * Collision uses exactly what is drawn: the ship where it is on screen, and
 * every line cell it has already passed. The cell it is still flying into is
 * not line yet as far as the eye can tell, so it does not count.
 */
function qixCutsLine(state: CleaveState): boolean {
  const { grid } = state
  const ship = shipCentre(state)
  const ahead = state.trail[state.trail.length - 1]
  for (const q of state.qix) {
    if (Math.hypot(ship.x - q.x, ship.y - q.y) < QIX_HIT) return true
    const x0 = Math.max(0, Math.floor(q.x - QIX_HIT))
    const x1 = Math.min(COLS - 1, Math.floor(q.x + QIX_HIT))
    const y0 = Math.max(0, Math.floor(q.y - QIX_HIT))
    const y1 = Math.min(ROWS - 1, Math.floor(q.y + QIX_HIT))
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const cell = index(x, y)
        if (grid[cell] !== TRAIL || cell === ahead) continue
        if (Math.hypot(x + 0.5 - q.x, y + 0.5 - q.y) < QIX_HIT) return true
      }
    }
  }
  return false
}

/**
 * Sparx hunt along the coast. While you are out in the field they cannot reach
 * you, so they go and wait where you left — come back somewhere else.
 */
function moveSparx(state: CleaveState, dt: number, rng: Rng): void {
  if (state.sparx.length === 0) return
  const player = state.player
  const targetX = player.drawing ? player.startX : player.x
  const targetY = player.drawing ? player.startY : player.y
  let distance: Int32Array | undefined

  for (const s of state.sparx) {
    s.moveTimer += dt
    const interval = 1 / s.speed
    while (s.moveTimer >= interval) {
      s.moveTimer -= interval
      s.px = s.x
      s.py = s.y
      if (s.x === targetX && s.y === targetY) continue
      distance ??= coastDistances(state, index(targetX, targetY))
      const field = distance
      const here = index(s.x, s.y)
      const best = field[here] ?? -1
      const options = neighbours(here).filter((c) => {
        const d = field[c] ?? -1
        return d !== -1 && (best === -1 || d < best)
      })
      if (options.length === 0) continue
      const next = options.length === 1 ? options[0] as number : rng.pick(options)
      s.x = cellX(next)
      s.y = cellY(next)
    }
    s.progress = Math.min(1, s.moveTimer / interval)
  }
}

function sparxCatches(state: CleaveState): boolean {
  const p = state.player
  return state.sparx.some((s) =>
    (s.x === p.x && s.y === p.y) ||
    (s.x === p.px && s.y === p.py && s.px === p.x && s.py === p.y))
}
