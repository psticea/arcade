import type { Rng } from '../../lib/prng.ts'

/**
 * COIL — pure simulation.
 *
 * A snake with a push-your-luck pot. Every **hot** pickup adds to an unbanked
 * pot (worth more with each one in the chain) and makes you faster; the **safe**
 * pickup banks the pot into your score and cools you back down. Die with an
 * unbanked pot and it is gone. Hot pickups spawn in the tightest pockets on the
 * board, so the question every few seconds is the one the game is about: one
 * more, or cash out?
 *
 * A riding pot burns on a **fuse**. Each ember relights it with exactly enough
 * time to reach the next ember (or the pearl) by the shortest open path, plus a
 * slack that shrinks as the chain grows. Early in a chain the next ember is a
 * stroll; deep in one, only a clean line gets there, and a coiled body in the
 * way means the pearl is the right call. Let the fuse run out and the pot
 * fizzles — the run goes on, the points do not.
 *
 * No rendering and no DOM, so it can be stepped deterministically in tests.
 */

/** Portrait, because the phone it is played on is portrait. */
export const GRID_W = 15
export const GRID_H = 26

export const PHASE_DURATION = 0.5
export const START_PHASE_CHARGES = 1
export const MAX_PHASE_CHARGES = 2
export const SPRINT_SECONDS = 60

export const BASE_SPEED = 6
export const SPEED_PER_COMBO = 0.5
export const MAX_SPEED = 12

export const SAFE_POINTS = 10
/**
 * The n-th hot pickup in a chain adds HOT_POINTS × min(n, GAIN_CAP) to the pot.
 * The cap matters: past it each ember pays the same while the fuse keeps
 * shortening and the pot at stake keeps growing, so there is always a point
 * where banking is right.
 */
export const HOT_POINTS = 50
export const GAIN_CAP = 6
export const HOT_GROWTH = 2
export const SAFE_GROWTH = 1

/** Fuse slack: seconds beyond the shortest path, for the first ember of a chain. */
export const FUSE_SLACK_BASE = 3.6
export const FUSE_SLACK_PER_CHAIN = 0.4
export const FUSE_SLACK_MIN = 0.5

/**
 * How long a blocked head waits for a turn before the hit counts. A snake that
 * dies the instant it reaches a wall punishes a turn pressed a frame late; this
 * makes the wall a beat you can still save, not a trap.
 */
export const GRACE_SECONDS = 0.16

/** Turns you can queue ahead, so a fast double-turn is never dropped. */
export const TURN_BUFFER = 3

/** Hot pickups never spawn closer than this to the head. */
export const HOT_MIN_DISTANCE = 5
/** How much the board edge counts toward an ember's "tightness", relative to body. */
export const HOT_WALL_WEIGHT = 0.6

export interface Cell {
  x: number
  y: number
}

export type PickupKind = 'safe' | 'hot'

export interface Pickup extends Cell {
  kind: PickupKind
}

export interface CoilInput {
  dx: number
  dy: number
  phase: boolean
}

export type DeathCause = 'wall' | 'self' | 'timeup' | undefined

export interface CoilState {
  snake: Cell[]
  /** Direction of the move in progress (or being attempted while stalled). */
  direction: Cell
  /** Queued turns, applied one per move. */
  turns: Cell[]
  pickups: Pickup[]
  growth: number
  /** Banked score. Only this survives a death. */
  score: number
  /** Unbanked points riding on the current chain. */
  pot: number
  combo: number
  bestCombo: number
  bestBank: number
  banks: number
  pickupsEaten: number
  hotEaten: number
  /** The pot that was on the table when the run ended. */
  lostPot: number
  /** Seconds left before a riding pot fizzles. 0 when nothing is riding. */
  fuse: number
  /** What the fuse was lit with, for drawing how much is left. */
  fuseMax: number
  /** Pots lost to the fuse this run. */
  fizzles: number
  fizzledPoints: number
  phaseCharges: number
  phaseTimer: number
  moveTimer: number
  /** Cells travelled so far this run. */
  moves: number
  elapsed: number
  /** The snake waits for the first input instead of driving into a wall. */
  started: boolean
  /** True while the head is pressed against something, waiting out the grace. */
  stalled: boolean
  stallTime: number
  /** The cell the tail left on the last move, for smooth tail interpolation. */
  lastTail: Cell | undefined
  alive: boolean
  cause: DeathCause
  mode: 'endless' | 'sprint'
}

export function createState(rng: Rng, mode: 'endless' | 'sprint' = 'endless'): CoilState {
  const x = Math.floor(GRID_W / 2)
  const y = Math.floor(GRID_H * 0.62)
  const state: CoilState = {
    snake: [{ x, y }, { x, y: y + 1 }, { x, y: y + 2 }],
    direction: { x: 0, y: -1 },
    turns: [],
    pickups: [],
    growth: 0,
    score: 0,
    pot: 0,
    combo: 0,
    bestCombo: 0,
    bestBank: 0,
    banks: 0,
    pickupsEaten: 0,
    hotEaten: 0,
    lostPot: 0,
    fuse: 0,
    fuseMax: 0,
    fizzles: 0,
    fizzledPoints: 0,
    phaseCharges: START_PHASE_CHARGES,
    phaseTimer: 0,
    moveTimer: 0,
    moves: 0,
    elapsed: 0,
    started: false,
    stalled: false,
    stallTime: 0,
    lastTail: undefined,
    alive: true,
    cause: undefined,
    mode,
  }
  state.pickups = spawnPair(state, rng)
  return state
}

export function currentSpeed(state: CoilState): number {
  return Math.min(MAX_SPEED, BASE_SPEED + state.combo * SPEED_PER_COMBO)
}

/** 0..1 progress of the head between its last cell and its current one. */
export function moveProgress(state: CoilState): number {
  // Before the first real move there is no previous cell to slide from.
  if (!state.started || state.stalled || !state.alive || state.moves === 0) return 1
  return Math.min(1, state.moveTimer * currentSpeed(state))
}

/** Events a step can produce, so the renderer and audio can react without polling. */
export interface StepEvents {
  started?: boolean
  moved?: boolean
  turned?: boolean
  ate?: PickupKind
  /** Points added to the pot by a hot pickup. */
  potGain?: number
  /** Points moved into the score by a safe pickup. */
  banked?: number
  /** A riding pot burned out on its fuse; this many points were lost. */
  fizzled?: number
  phased?: boolean
  /** PHASE pressed with no charge left. */
  phaseDud?: boolean
  stalled?: boolean
  died?: DeathCause
}

function isReversal(a: Cell, b: Cell): boolean {
  return a.x === -b.x && a.y === -b.y
}

/** The way the head actually last travelled, from the neck to the head. */
function heading(state: CoilState): Cell {
  const head = state.snake[0]
  const neck = state.snake[1]
  if (!head || !neck) return state.direction
  return { x: head.x - neck.x, y: head.y - neck.y }
}

/**
 * Queue a turn. Turns are checked against the last *planned* direction, so a
 * quick "up, left" both land, but a planned U-turn into the neck is refused
 * rather than being an instant loss. Returns whether it was accepted.
 */
export function queueTurn(state: CoilState, dx: number, dy: number): boolean {
  if (!state.alive || (dx === 0 && dy === 0)) return false
  const turn = { x: Math.sign(dx), y: Math.sign(dy) }
  if (turn.x !== 0 && turn.y !== 0) return false

  if (!state.started) {
    // Before the first move every direction is allowed: pressing "back" turns
    // the snake around instead of being ignored.
    if (isReversal(turn, state.direction)) {
      state.snake.reverse()
      state.direction = heading(state)
    }
    state.started = true
    if (turn.x !== state.direction.x || turn.y !== state.direction.y) state.turns.push(turn)
    return true
  }

  if (state.turns.length >= TURN_BUFFER) return false
  // A stall can leave queued turns that now fold back into the neck; clear
  // them first, so they never block the turn that would save the run.
  if (state.stalled) {
    while (state.turns[0] && isReversal(state.turns[0], heading(state))) state.turns.shift()
  }
  const last = state.turns[state.turns.length - 1]
  const base = last ?? (state.stalled ? heading(state) : state.direction)
  const planned = last ?? state.direction
  if (turn.x === planned.x && turn.y === planned.y) return false
  if (isReversal(turn, base)) return false
  state.turns.push(turn)
  return true
}

export function step(state: CoilState, input: CoilInput, dt: number, rng: Rng): StepEvents {
  const events: StepEvents = {}
  if (!state.alive) return events

  if (input.dx !== 0 || input.dy !== 0) {
    const wasStarted = state.started
    if (queueTurn(state, input.dx, input.dy) && !wasStarted) events.started = true
  }
  if (!state.started) return events

  state.elapsed += dt

  if (state.mode === 'sprint' && state.elapsed >= SPRINT_SECONDS) {
    // Only banked points count, at the whistle as anywhere else: a pot still
    // riding when time runs out is lost, so the last seconds are a race to a pearl.
    state.alive = false
    state.cause = 'timeup'
    state.lostPot = state.pot
    state.pot = 0
    events.died = 'timeup'
    return events
  }

  if (state.phaseTimer > 0) state.phaseTimer = Math.max(0, state.phaseTimer - dt)

  if (input.phase && state.phaseTimer <= 0) {
    if (state.phaseCharges > 0) {
      state.phaseCharges -= 1
      state.phaseTimer = PHASE_DURATION
      events.phased = true
    } else {
      events.phaseDud = true
    }
  }

  if (state.pot > 0) {
    state.fuse -= dt
    if (state.fuse <= 0) {
      events.fizzled = state.pot
      state.fizzles += 1
      state.fizzledPoints += state.pot
      state.pot = 0
      state.combo = 0
      state.fuse = 0
      state.fuseMax = 0
    }
  }

  if (state.stalled) {
    state.stallTime += dt
    if (takeTurn(state)) events.turned = true
    const next = nextCell(state)
    if (!isFatal(state, next)) {
      state.stalled = false
      state.stallTime = 0
      state.moveTimer = 0
      move(state, next, rng, events)
    } else if (state.stallTime >= GRACE_SECONDS) {
      kill(state, outOfBounds(next) ? 'wall' : 'self', events)
    }
    return events
  }

  state.moveTimer += dt
  while (state.alive && !state.stalled && state.moveTimer >= 1 / currentSpeed(state)) {
    state.moveTimer -= 1 / currentSpeed(state)
    advance(state, rng, events)
  }

  return events
}

function nextCell(state: CoilState): Cell {
  const head = state.snake[0] ?? { x: 0, y: 0 }
  return { x: head.x + state.direction.x, y: head.y + state.direction.y }
}

function outOfBounds(cell: Cell): boolean {
  return cell.x < 0 || cell.y < 0 || cell.x >= GRID_W || cell.y >= GRID_H
}

function isFatal(state: CoilState, next: Cell): boolean {
  if (outOfBounds(next)) return true
  if (state.phaseTimer > 0) return false
  // The tail cell vacates on this move, so stepping onto it is legal.
  const body = state.growth > 0 ? state.snake : state.snake.slice(0, -1)
  return body.some((cell) => cell.x === next.x && cell.y === next.y)
}

/**
 * Apply the next queued turn. Turns were validated against the *planned* path
 * when queued, but a stall means a planned move never happened, so each one is
 * re-checked against the way the head really travelled: a turn that would now
 * fold back into the neck is dropped rather than obeyed.
 */
function takeTurn(state: CoilState): boolean {
  let turn = state.turns.shift()
  while (turn && isReversal(turn, heading(state))) turn = state.turns.shift()
  if (!turn) return false
  state.direction = turn
  return true
}

function advance(state: CoilState, rng: Rng, events: StepEvents): void {
  if (takeTurn(state)) events.turned = true

  const next = nextCell(state)
  if (isFatal(state, next)) {
    state.stalled = true
    state.stallTime = 0
    state.moveTimer = 0
    events.stalled = true
    return
  }
  move(state, next, rng, events)
}

function move(state: CoilState, next: Cell, rng: Rng, events: StepEvents): void {
  state.snake.unshift(next)
  state.moves += 1
  if (state.growth > 0) {
    state.growth -= 1
    state.lastTail = undefined
  } else {
    state.lastTail = state.snake.pop()
  }
  events.moved = true

  const eaten = state.pickups.find((p) => p.x === next.x && p.y === next.y)
  if (eaten) consume(state, eaten, rng, events)
}

function kill(state: CoilState, cause: DeathCause, events: StepEvents): void {
  state.alive = false
  state.cause = cause
  state.lostPot = state.pot
  state.pot = 0
  state.stalled = false
  events.died = cause
}

function bank(state: CoilState): void {
  state.score += state.pot
  state.bestBank = Math.max(state.bestBank, state.pot)
  if (state.pot > 0) state.banks += 1
  state.pot = 0
}

function consume(state: CoilState, pickup: Pickup, rng: Rng, events: StepEvents): void {
  if (pickup.kind === 'hot') {
    state.combo += 1
    state.bestCombo = Math.max(state.bestCombo, state.combo)
    const gain = HOT_POINTS * Math.min(state.combo, GAIN_CAP)
    state.pot += gain
    state.growth += HOT_GROWTH
    state.hotEaten += 1
    state.phaseCharges = Math.min(MAX_PHASE_CHARGES, state.phaseCharges + 1)
    events.potGain = gain
  } else {
    events.banked = state.pot + SAFE_POINTS
    state.score += SAFE_POINTS
    bank(state)
    state.combo = 0
    state.growth += SAFE_GROWTH
  }

  state.pickupsEaten += 1
  events.ate = pickup.kind
  state.pickups = spawnPair(state, rng)
  lightFuse(state)
}

export function fuseSlack(combo: number): number {
  return Math.max(FUSE_SLACK_MIN, FUSE_SLACK_BASE - FUSE_SLACK_PER_CHAIN * (combo - 1))
}

/**
 * Relight the fuse for a riding pot: the time to reach the farther of the two
 * pickups by the shortest open path at the current speed, plus the slack. Both
 * are always reachable in time on a clean line, so a fizzle is a routing or
 * nerve failure, never a trick.
 */
function lightFuse(state: CoilState): void {
  if (state.pot <= 0) {
    state.fuse = 0
    state.fuseMax = 0
    return
  }
  const distances = pathDistances(state)
  let farthest = 0
  for (const p of state.pickups) {
    farthest = Math.max(farthest, distances.get(`${p.x},${p.y}`) ?? 0)
  }
  state.fuse = farthest / currentSpeed(state) + fuseSlack(state.combo)
  state.fuseMax = state.fuse
}

/** Shortest open-path length from the head to every reachable cell, body (bar its tail) blocking. */
function pathDistances(state: CoilState): Map<string, number> {
  const head = state.snake[0]
  const dist = new Map<string, number>()
  if (!head) return dist
  const blocked = new Set(state.snake.slice(1, -1).map((c) => `${c.x},${c.y}`))
  const queue: Cell[] = [head]
  dist.set(`${head.x},${head.y}`, 0)
  for (let i = 0; i < queue.length; i++) {
    const cell = queue[i]!
    const d = dist.get(`${cell.x},${cell.y}`) ?? 0
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const n = { x: cell.x + dx, y: cell.y + dy }
      const key = `${n.x},${n.y}`
      if (outOfBounds(n) || blocked.has(key) || dist.has(key)) continue
      dist.set(key, d + 1)
      queue.push(n)
    }
  }
  return dist
}

interface Candidate {
  cell: Cell
  enclosure: number
  distance: number
}

/**
 * Spawn one safe and one hot pickup.
 *
 * Hot goes in the most boxed-in reachable cell at least HOT_MIN_DISTANCE from
 * the head: on an empty board that means hard against the walls and corners;
 * once you are long, inside the pockets of your own coils. Safe goes in open
 * ground a short trip away — never on the line straight ahead, so you do not
 * bank by accident. Both are always reachable: a pickup sealed inside your own
 * body would be a goal you cannot score, which is not a risk but a lie.
 */
export function spawnPair(state: CoilState, rng: Rng): Pickup[] {
  const head = state.snake[0]
  if (!head) return []
  const occupied = new Set(state.snake.map((c) => `${c.x},${c.y}`))
  const reachable = pathDistances(state)

  const all: Candidate[] = []
  for (let y = 0; y < GRID_H; y++) {
    for (let x = 0; x < GRID_W; x++) {
      const key = `${x},${y}`
      if (occupied.has(key)) continue
      all.push({
        cell: { x, y },
        enclosure: enclosureScore(x, y, occupied),
        distance: Math.abs(x - head.x) + Math.abs(y - head.y),
      })
    }
  }
  const open = all.filter((c) => reachable.has(`${c.cell.x},${c.cell.y}`))
  // Only ever offer what can be reached. If a single cell is left, it is a
  // pearl: the last thing a cornered snake should be denied is the chance to bank.
  if (open.length === 0) return []
  if (open.length === 1) return [{ ...open[0]!.cell, kind: 'safe' }]
  const pool = open

  const ahead = (c: Cell) => {
    const along = (c.x - head.x) * state.direction.x + (c.y - head.y) * state.direction.y
    const across = Math.abs((c.x - head.x) * state.direction.y - (c.y - head.y) * state.direction.x)
    return across === 0 && along > 0
  }
  // No free embers on the line you are already on: not straight ahead, and not
  // along the wall the head is riding — or a lap of the border would feed itself.
  const onHeadsWall = (c: Cell) =>
    (head.x === 0 && c.x === 0) || (head.y === 0 && c.y === 0)
    || (head.x === GRID_W - 1 && c.x === GRID_W - 1) || (head.y === GRID_H - 1 && c.y === GRID_H - 1)
  const fair = pool.filter((c) => c.distance >= HOT_MIN_DISTANCE && !ahead(c.cell) && !onHeadsWall(c.cell))
  const hotSource = (fair.length > 0 ? fair : pool)
    .map((c) => ({ ...c, tight: enclosureScore(c.cell.x, c.cell.y, occupied, HOT_WALL_WEIGHT) }))
    .sort((a, b) => b.tight - a.tight)
  const hotPool = hotSource.slice(0, Math.max(3, Math.ceil(hotSource.length * 0.1)))
  const hot = pick(hotPool, rng)
  if (!hot) return []

  const notHot = pool.filter((c) => (c.cell.x !== hot.cell.x || c.cell.y !== hot.cell.y) && !ahead(c.cell))
  // Nowhere off the line ahead: offer no pearl this time rather than one the
  // snake would bank by accident.
  if (notHot.length === 0) return [{ ...hot.cell, kind: 'hot' }]
  const byOpenness = [...notHot].sort((a, b) => a.enclosure - b.enclosure)
  const calm = byOpenness.slice(0, Math.max(1, Math.ceil(byOpenness.length * 0.5)))
  const preferred = calm.filter((c) =>
    c.distance >= 4 && c.distance <= 10
    && Math.abs(c.cell.x - hot.cell.x) + Math.abs(c.cell.y - hot.cell.y) >= 4)
  const safe = pick(preferred.length > 0 ? preferred : calm, rng)
  if (!safe) return []

  return [
    { ...hot.cell, kind: 'hot' },
    { ...safe.cell, kind: 'safe' },
  ]
}

function pick<T>(items: readonly T[], rng: Rng): T | undefined {
  if (items.length === 0) return undefined
  return items[rng.int(0, items.length - 1)]
}

/**
 * How boxed-in a cell is: blocked cells (body or outside the walls) in the 5×5
 * around it, the adjacent ring weighted double. `wallWeight` scales how much the
 * board edge counts against the body, so embers can prefer your coils to the rim.
 */
export function enclosureScore(x: number, y: number, occupied: Set<string>, wallWeight = 1): number {
  let score = 0
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      if (dx === 0 && dy === 0) continue
      const nx = x + dx
      const ny = y + dy
      const weight = 3 - Math.max(Math.abs(dx), Math.abs(dy))
      if (nx < 0 || ny < 0 || nx >= GRID_W || ny >= GRID_H) score += weight * wallWeight
      else if (occupied.has(`${nx},${ny}`)) score += weight
    }
  }
  return score
}

export function timeRemaining(state: CoilState): number {
  if (state.mode !== 'sprint') return Number.POSITIVE_INFINITY
  return Math.max(0, SPRINT_SECONDS - state.elapsed)
}
