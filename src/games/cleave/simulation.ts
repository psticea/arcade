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

export const COLS = 64
export const ROWS = 44
export const OPEN = 0
export const CLAIMED = 1
export const TRAIL = 2

/** Every cell except the starting border ring — what the percentage is of. */
export const INTERIOR = (COLS - 2) * (ROWS - 2)
export const TARGET = 0.75
export const START_LIVES = 3
export const MAX_LIVES = 5
export const FIRST_EXTRA_LIFE = 50_000
export const EXTRA_LIFE_EVERY = 100_000

/** A pocket this small or smaller with a Qix inside captures the Qix. */
export const CAPTURE_CELLS = 200

export const LAND_SPEED = 20
export const FIELD_SPEED = 13
export const SURGE_MULTIPLIER = 1.7
/** Seconds of surge from a full meter, and seconds to refill it from empty. */
export const SURGE_SECONDS = 1.3
export const SURGE_REFILL_SECONDS = 3.5
/**
 * Holding an arrow along the coast into an inside corner does not launch you
 * into the field unless you keep pushing this long — or press the arrow fresh.
 */
export const LEDGE_HOLD = 0.15

/** Qix body radius in cells. Collision and the drawn body use the same number. */
export const QIX_HIT = 1.7
/** How far ahead of its centre a Qix probes for land: its whole body, so it never overlaps land. */
export const QIX_RADIUS = QIX_HIT

export const READY_TIME = 1.5
export const DYING_TIME = 1.1
export const CLEAR_TIME = 1.8
export const INVULNERABLE_TIME = 1.6

export const POINTS = {
  perCell: 5,
  gem: 2_500,
  trap: 15_000,
  /** The clear bonus starts here and ticks down while you play, Donkey Kong style. */
  clearStart: 20_000,
  clearFloor: 5_000,
  clearDrainPerSecond: 150,
  overshootPerPercent: 1_000,
} as const

/** After a cut, no Sparx is left closer than this many coast steps to the ship. */
export const SPARX_SAFE_STEPS = 8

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

export interface CleaveState {
  grid: Uint8Array
  /**
   * Land that stays walkable for good: the border ring and every finished line.
   * Together they always form one connected network, so the player and the
   * Sparx can always reach each other — even across land with no field beside it.
   */
  edge: Uint8Array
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
  invulnerable: number
  surge: number
  surging: boolean
  /** Emptied surge stays off until SPACE is released. */
  surgeLocked: boolean
  elapsed: number
  stats: {
    cuts: number
    bestCut: number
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
  /** Size multiplier: ×1 under 10%, ×2 from 10%, ×3 from 20%… */
  tier: number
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
  return (state.claimed / INTERIOR) * 100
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
    qixSpeed: Math.min(18, 8.5 + 1.1 * (level - 1)),
    sparx: level <= 1 ? 0 : Math.min(4, 1 + Math.floor((level - 2) / 2)),
    sparxSpeed: Math.min(14, 7 + 0.7 * (level - 1)),
    gems: Math.min(6, 2 + level),
  }
}

/** ×1 under 10% of the board, ×2 from 10%, ×3 from 20%, and so on. */
export function cutTier(cells: number): number {
  return 1 + Math.floor((cells / INTERIOR) * 10)
}

/** Points for one cut: area times a size multiplier, times the level. */
export function cutPoints(cells: number, level: number): number {
  return cells * POINTS.perCell * cutTier(cells) * level
}

export function createState(rng: Rng): CleaveState {
  const state: CleaveState = {
    grid: new Uint8Array(COLS * ROWS),
    edge: new Uint8Array(COLS * ROWS),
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
    invulnerable: 0,
    surge: 1,
    surging: false,
    surgeLocked: false,
    elapsed: 0,
    stats: { cuts: 0, bestCut: 0, gems: 0, trapped: 0, levelsCleared: 0 },
  }
  setupLevel(state, rng)
  return state
}

export function setupLevel(state: CleaveState, rng: Rng): void {
  const { grid, edge } = state
  grid.fill(OPEN)
  edge.fill(0)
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
  state.levelTime = 0
  state.claimed = 0
  state.trail = []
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

  state.qix = []
  for (let i = 0; i < params.qix; i++) {
    state.qix.push({
      x: rng.range(COLS * 0.3, COLS * 0.7),
      y: rng.range(ROWS * 0.2, ROWS * 0.55),
      heading: rng.range(0, Math.PI * 2),
      speed: params.qixSpeed,
      turnTimer: rng.range(0.3, 1),
      room: INTERIOR,
    })
  }

  // Sparx enter from the top corners and the top middle — as far from the
  // player's start as the land allows.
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
  for (let attempt = 0; attempt < 400 && state.gems.length < params.gems; attempt++) {
    const x = rng.int(5, COLS - 6)
    const y = rng.int(5, ROWS - 6)
    const crowded = state.gems.some((g) => Math.abs(g.x - x) + Math.abs(g.y - y) < 10)
    const nearQix = state.qix.some((q) => Math.hypot(q.x - x, q.y - y) < 5)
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
      if (state.phaseTimer <= 0) state.phase = 'play'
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
  const moving = state.player.drawing || held.x !== 0 || held.y !== 0
  updateSurge(state, input.surge, moving, dt)
  state.invulnerable = Math.max(0, state.invulnerable - dt)

  movePlayer(state, held, input.turn ?? null, dt, events)
  if (state.phase !== 'play') return events

  moveQix(state, dt, rng)
  if (state.player.drawing && state.invulnerable <= 0 && qixCutsLine(state)) {
    die(state, 'qix', events)
    return events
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

/**
 * The line reached land. Turn it into land, then fill every open pocket that
 * has no Qix in it — and every pocket small enough to trap one.
 */
export function closeCut(state: CleaveState, events: CleaveEvents): void {
  const { grid } = state
  const player = state.player
  const claimedCells: number[] = []

  for (const cell of state.trail) {
    grid[cell] = CLAIMED
    state.edge[cell] = 1
    claimedCells.push(cell)
  }
  state.trail = []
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

  const percent = (claimedCells.length / INTERIOR) * 100
  const tier = cutTier(claimedCells.length)
  const points = cutPoints(claimedCells.length, state.level)
    + gems * POINTS.gem * state.level
    + trappedQix.size * POINTS.trap * state.level

  let sx = 0
  let sy = 0
  for (const cell of claimedCells) {
    sx += cellX(cell)
    sy += cellY(cell)
  }
  const count = Math.max(1, claimedCells.length)

  state.stats.cuts += 1
  state.stats.bestCut = Math.max(state.stats.bestCut, percent)
  state.stats.gems += gems
  state.stats.trapped += trappedQix.size

  events.claimed = {
    cells: claimedCells,
    percent,
    tier,
    split: claimedCells.length === lineOnly && new Set(qixRegion).size > 1,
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
  for (const cell of trail) state.grid[cell] = OPEN
  events.died = { cause, x: player.x, y: player.y, trail, startX: player.startX, startY: player.startY }
  state.trail = []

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

function moveQix(state: CleaveState, dt: number, rng: Rng): void {
  const { grid } = state
  const passable = (x: number, y: number): boolean => {
    const cx = Math.floor(x)
    const cy = Math.floor(y)
    if (!inBounds(cx, cy)) return false
    return grid[index(cx, cy)] !== CLAIMED
  }

  for (const q of state.qix) {
    q.turnTimer -= dt
    if (q.turnTimer <= 0) {
      q.heading += rng.range(-1.2, 1.2)
      q.turnTimer = rng.range(0.3, 1.1)
    }

    const vx = Math.cos(q.heading) * q.speed
    const vy = Math.sin(q.heading) * q.speed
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

    if (blockedX) q.heading = Math.PI - q.heading
    if (blockedY) q.heading = -q.heading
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
