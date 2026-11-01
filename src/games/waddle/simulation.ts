/**
 * WADDLE — Frogger, with a family.
 *
 * Mama Duck lives in the pond at the bottom. Her ducklings are stuck in nests
 * on the far bank, across a busy road and a river of rapids. Fetch them and
 * bring them home.
 *
 * The whole game is five rules:
 *   1. Arrows hop one square. Hold to keep hopping.
 *   2. A car or truck bumps you, and the rapids sweep you away: lose a life.
 *      In the river, ride the logs and turtles — the water itself is too fast.
 *   3. Hop onto a nest to pick up its duckling. Carry up to three, on your back.
 *      Each one makes your hops a little slower.
 *   4. Hop into the pond to deliver. A bigger family pays far more: 1, 4 or 9×.
 *   5. SPACE flaps: a two-square hop over whatever is in between. It recharges.
 *
 * Pure: no DOM, no canvas. `step()` mutates state and returns events.
 */
import type { Rng } from '../../lib/prng.ts'

export const COLS = 13
export const ROWS = 11
export const NEST_ROW = 0
export const MEDIAN_ROW = 5
export const POND_ROW = ROWS - 1
export const NEST_COLS = [1, 3, 5, 7, 9, 11] as const
export const MAX_CARRY = 3

/** Lanes wrap around a ring a little wider than the screen. */
export const RING = COLS + 7

export const START_LIVES = 3
export const MAX_LIVES = 5
export const FIRST_EXTRA_LIFE = 20_000
export const EXTRA_LIFE_EVERY = 40_000

export const HOP_TIME = 0.13
export const HOP_PER_DUCKLING = 0.035
export const FLAP_TIME = 0.3
export const FLAP_RECHARGE = 1.6

/** Half-width of Mama's body for collisions, in squares. */
export const DUCK_HALF = 0.32
/** How far past a log's end Mama can stand and still be on it. */
export const SUPPORT_SLACK = 0.18

export const READY_TIME = 1.5
export const BUMP_TIME = 1.3
export const CLEAR_TIME = 2.4

/** Turtles that dive: surfaced, then a warning, then under. Seconds. */
export const DIVE_CYCLE = 5
export const DIVE_WARN_AT = 3.0
export const DIVE_UNDER_AT = 3.9

export const POINTS = {
  pickup: 100,
  delivery: 500,
  clearStart: 10_000,
  clearFloor: 2_000,
  clearDrainPerSecond: 60,
} as const

export type LaneKind = 'car' | 'truck' | 'log' | 'turtle'
export type Phase = 'ready' | 'play' | 'bumped' | 'clear' | 'over'
export type BumpCause = 'car' | 'rapids'
export type NestState = 'waiting' | 'carried' | 'home'

export interface Dir { x: number; y: number }

export interface Thing {
  /** Left edge on the lane's ring, in squares. */
  x: number
  len: number
  /** Turtles only: whether this group dives, and its offset in the dive cycle. */
  dives: boolean
  phase: number
  /** Purely cosmetic, so each car can wear its own colour. */
  look: number
}

export interface Lane {
  row: number
  kind: LaneKind
  dir: 1 | -1
  speed: number
  things: Thing[]
}

export interface Duck {
  /** Where the current hop ends. Float on the river, whole squares on land. */
  x: number
  y: number
  fromX: number
  fromY: number
  /** 0..1 through the current hop; 1 means standing still. */
  hop: number
  hopTime: number
  flying: boolean
  facing: Dir
}

export interface WaddleState {
  lanes: Lane[]
  duck: Duck
  nests: NestState[]
  /** Nest indices of the ducklings on Mama's back, bottom first. */
  carried: number[]
  queued: Dir | null
  queuedFlap: boolean
  /** 0..1. Full means a flap is ready. */
  flap: number
  level: number
  lives: number
  score: number
  nextExtraLife: number
  phase: Phase
  phaseTimer: number
  /** Seconds of play on this level; the clear bonus counts down with it. */
  levelTime: number
  /** Seconds since the level was laid out; drives the lanes and the dive cycle. */
  clock: number
  elapsed: number
  stats: {
    delivered: number
    biggestFamily: number
    bumps: number
    levelsCleared: number
    flaps: number
  }
}

export interface WaddleInput {
  /** Held direction: keeps Mama hopping. */
  dx: number
  dy: number
  /** An arrow pressed fresh this step. Queued if Mama is mid-hop. */
  turn?: Dir | null
  /** SPACE pressed fresh this step. */
  flap?: boolean
}

export interface WaddleEvents {
  hopped?: boolean
  flapped?: boolean
  pickedUp?: { nest: number; x: number; y: number; carrying: number }
  delivered?: { count: number; points: number; x: number; y: number }
  bumped?: { cause: BumpCause; x: number; y: number; lost: number }
  levelClear?: { level: number; bonus: number }
  levelStart?: number
  extraLife?: boolean
  gameOver?: boolean
}

export function isRiver(row: number): boolean {
  return row >= 1 && row < MEDIAN_ROW
}

export function isRoad(row: number): boolean {
  return row > MEDIAN_ROW && row < POND_ROW
}

/** Difficulty for a level, in one place so the briefing can quote it. */
export function levelParams(level: number) {
  return {
    speed: Math.min(2.2, 1 + 0.13 * (level - 1)),
    divers: level >= 2,
    shortLogs: level >= 4,
    roadGap: Math.max(2.0, 2.6 - 0.08 * (level - 1)),
  }
}

interface LaneSpec { row: number; kind: LaneKind; dir: 1 | -1; speed: number }

const LANE_SPECS: LaneSpec[] = [
  { row: 1, kind: 'log', dir: 1, speed: 1.1 },
  { row: 2, kind: 'turtle', dir: -1, speed: 1.4 },
  { row: 3, kind: 'log', dir: 1, speed: 0.8 },
  { row: 4, kind: 'turtle', dir: -1, speed: 1.2 },
  { row: 6, kind: 'car', dir: -1, speed: 1.5 },
  { row: 7, kind: 'truck', dir: 1, speed: 1.0 },
  { row: 8, kind: 'car', dir: -1, speed: 2.1 },
  { row: 9, kind: 'car', dir: 1, speed: 1.3 },
]

function makeLane(spec: LaneSpec, level: number, rng: Rng): Lane {
  const params = levelParams(level)
  const things: Thing[] = []
  const river = spec.kind === 'log' || spec.kind === 'turtle'
  const gapMin = river ? 1.4 : params.roadGap
  const gapMax = river ? Math.min(3.4, 2.4 + 0.1 * (level - 1)) : params.roadGap + 2.2
  const length = (): number => {
    switch (spec.kind) {
      case 'car': return 1
      case 'truck': return 2
      case 'log': return params.shortLogs ? rng.int(2, 3) : rng.int(3, 4)
      case 'turtle': return rng.int(2, 3)
    }
  }

  let x = rng.range(0, 1.5)
  let len = length()
  while (x + len + gapMin <= RING) {
    const dives = spec.kind === 'turtle' && params.divers && rng.chance(0.4)
    things.push({ x, len, dives, phase: rng.range(0, DIVE_CYCLE), look: rng.int(0, 5) })
    x += len + rng.range(gapMin, gapMax)
    len = length()
  }
  return { row: spec.row, kind: spec.kind, dir: spec.dir, speed: spec.speed * params.speed, things }
}

export function createState(rng: Rng): WaddleState {
  const state: WaddleState = {
    lanes: [],
    duck: {
      x: 0, y: 0, fromX: 0, fromY: 0, hop: 1, hopTime: HOP_TIME, flying: false, facing: { x: 0, y: -1 },
    },
    nests: [],
    carried: [],
    queued: null,
    queuedFlap: false,
    flap: 1,
    level: 1,
    lives: START_LIVES,
    score: 0,
    nextExtraLife: FIRST_EXTRA_LIFE,
    phase: 'ready',
    phaseTimer: READY_TIME,
    levelTime: 0,
    clock: 0,
    elapsed: 0,
    stats: { delivered: 0, biggestFamily: 0, bumps: 0, levelsCleared: 0, flaps: 0 },
  }
  setupLevel(state, rng)
  return state
}

export function setupLevel(state: WaddleState, rng: Rng): void {
  state.lanes = LANE_SPECS.map((spec) => makeLane(spec, state.level, rng))
  state.nests = NEST_COLS.map(() => 'waiting')
  state.carried = []
  state.levelTime = 0
  state.clock = 0
  state.flap = 1
  state.phase = 'ready'
  state.phaseTimer = READY_TIME
  respawn(state)
}

function respawn(state: WaddleState): void {
  const d = state.duck
  d.x = d.fromX = Math.floor(COLS / 2)
  d.y = d.fromY = POND_ROW
  d.hop = 1
  d.flying = false
  d.facing = { x: 0, y: -1 }
  state.queued = null
  state.queuedFlap = false
}

export function laneAt(state: WaddleState, row: number): Lane | undefined {
  return state.lanes.find((l) => l.row === row)
}

/** Where a turtle group is in its dive: 0 surfaced, 1 warning, 2 under. */
export function diveStage(state: WaddleState, thing: Thing): 0 | 1 | 2 {
  if (!thing.dives) return 0
  const t = (state.clock + thing.phase) % DIVE_CYCLE
  return t >= DIVE_UNDER_AT ? 2 : t >= DIVE_WARN_AT ? 1 : 0
}

/** Mama's drawn position: part-way through her hop. */
export function duckPosition(state: WaddleState): { x: number; y: number } {
  const d = state.duck
  const t = d.hop >= 1 ? 1 : d.hop
  return { x: d.fromX + (d.x - d.fromX) * t, y: d.fromY + (d.y - d.fromY) * t }
}

/** The row Mama counts as being on: the one she left until halfway, then the one she is landing on. */
function rowNow(state: WaddleState): number {
  const d = state.duck
  return d.hop < 0.5 ? d.fromY : d.y
}

/** Visit every on-screen copy of a thing's span: the ring wraps around the screen. */
function spans(thing: Thing): [number, number][] {
  return [-RING, 0, RING].map((offset) => [thing.x + offset, thing.x + offset + thing.len])
}

function overlaps(thing: Thing, a: number, b: number): boolean {
  return spans(thing).some(([s, e]) => a < e && b > s)
}

export function step(state: WaddleState, input: WaddleInput, dt: number, rng: Rng): WaddleEvents {
  const events: WaddleEvents = {}
  state.elapsed += dt

  switch (state.phase) {
    case 'over':
      return events
    case 'ready':
      moveLanes(state, dt)
      state.phaseTimer -= dt
      if (state.phaseTimer <= 0) state.phase = 'play'
      return events
    case 'bumped':
      moveLanes(state, dt)
      state.phaseTimer -= dt
      if (state.phaseTimer <= 0) {
        if (state.lives <= 0) {
          state.phase = 'over'
          events.gameOver = true
        } else {
          respawn(state)
          state.phase = 'play'
        }
      }
      return events
    case 'clear':
      moveLanes(state, dt)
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

  state.levelTime += dt
  state.flap = Math.min(1, state.flap + dt / FLAP_RECHARGE)
  moveLanes(state, dt)
  rideRiver(state, dt)

  const d = state.duck
  if (d.hop < 1) {
    if (input.turn) state.queued = input.turn
    if (input.flap) state.queuedFlap = true
    d.hop = Math.min(1, d.hop + dt / d.hopTime)
    if (d.hop >= 1) land(state, events)
  } else {
    startMove(state, input, events)
  }

  if (state.phase === 'play') checkDanger(state, events)
  return events
}

function moveLanes(state: WaddleState, dt: number): void {
  state.clock += dt
  for (const lane of state.lanes) {
    for (const thing of lane.things) {
      thing.x = (((thing.x + lane.dir * lane.speed * dt) % RING) + RING) % RING
    }
  }
}

/** Standing on a log or a turtle carries Mama with it. */
function rideRiver(state: WaddleState, dt: number): void {
  const d = state.duck
  if (d.flying) return
  const row = rowNow(state)
  if (!isRiver(row)) return
  const lane = laneAt(state, row)
  if (!lane) return
  const drift = lane.dir * lane.speed * dt
  d.x += drift
  d.fromX += drift
}

function hopTime(state: WaddleState): number {
  return HOP_TIME + HOP_PER_DUCKLING * state.carried.length
}

function startMove(state: WaddleState, input: WaddleInput, events: WaddleEvents): void {
  const d = state.duck
  const wantFlap = input.flap === true || state.queuedFlap
  state.queuedFlap = false

  if (wantFlap && state.flap >= 1) {
    const dir = input.turn ?? state.queued ?? d.facing
    state.queued = null
    if (beginHop(state, dir, 2, true)) {
      state.flap = 0
      state.stats.flaps += 1
      events.flapped = true
      return
    }
  }

  const held: Dir | null = input.dx !== 0 ? { x: Math.sign(input.dx), y: 0 }
    : input.dy !== 0 ? { x: 0, y: Math.sign(input.dy) } : null
  const dir = input.turn ?? state.queued ?? held
  state.queued = null
  if (dir && beginHop(state, dir, 1, false)) events.hopped = true
}

/** Start a hop of `distance` squares. Returns false if it would leave the board. */
function beginHop(state: WaddleState, dir: Dir, distance: number, flying: boolean): boolean {
  const d = state.duck
  let dist = distance
  let ty = d.y + dir.y * dist
  if (ty < 0 || ty >= ROWS) {
    dist = 1
    ty = d.y + dir.y
    if (ty < 0 || ty >= ROWS) return false
  }
  let tx = d.x + dir.x * dist
  // On land Mama stands on whole squares; on the river she is wherever the log took her.
  if (!isRiver(ty)) tx = Math.round(tx)
  if (tx < 0 || tx > COLS - 1) {
    if (dir.x !== 0) return false
    tx = Math.max(0, Math.min(COLS - 1, tx))
  }
  d.fromX = d.x
  d.fromY = d.y
  d.x = tx
  d.y = ty
  d.hop = 0
  d.hopTime = (flying ? FLAP_TIME : hopTime(state))
  d.flying = flying
  d.facing = dir
  return true
}

function land(state: WaddleState, events: WaddleEvents): void {
  const d = state.duck
  d.flying = false
  d.fromX = d.x
  d.fromY = d.y

  if (d.y === NEST_ROW) {
    const nest = NEST_COLS.findIndex((c) => Math.abs(c - d.x) < 0.5)
    if (nest >= 0 && state.nests[nest] === 'waiting' && state.carried.length < MAX_CARRY) {
      state.nests[nest] = 'carried'
      state.carried.push(nest)
      addScore(state, POINTS.pickup * state.level, events)
      events.pickedUp = { nest, x: d.x, y: d.y, carrying: state.carried.length }
    }
  }

  if (d.y === POND_ROW && state.carried.length > 0) deliver(state, events)
}

function deliver(state: WaddleState, events: WaddleEvents): void {
  const n = state.carried.length
  const points = POINTS.delivery * n * n * state.level
  for (const nest of state.carried) state.nests[nest] = 'home'
  state.carried = []
  state.stats.delivered += n
  state.stats.biggestFamily = Math.max(state.stats.biggestFamily, n)
  addScore(state, points, events)
  events.delivered = { count: n, points, x: state.duck.x, y: state.duck.y }

  if (state.nests.every((s) => s === 'home')) {
    const bonus = clearBonus(state)
    addScore(state, bonus, events)
    state.stats.levelsCleared += 1
    state.phase = 'clear'
    state.phaseTimer = CLEAR_TIME
    events.levelClear = { level: state.level, bonus }
  }
}

/** What clearing the level right now would pay. */
export function clearBonus(state: WaddleState): number {
  const ticked = POINTS.clearStart - POINTS.clearDrainPerSecond * state.levelTime
  return Math.max(POINTS.clearFloor, Math.round(ticked / 10) * 10) * state.level
}

function addScore(state: WaddleState, points: number, events: WaddleEvents): void {
  state.score += points
  while (state.score >= state.nextExtraLife) {
    state.nextExtraLife += EXTRA_LIFE_EVERY
    if (state.lives < MAX_LIVES) {
      state.lives += 1
      events.extraLife = true
    }
  }
}

/** Is there a log or a surfaced turtle under this x on this river row? */
export function supportAt(state: WaddleState, row: number, x: number): boolean {
  const lane = laneAt(state, row)
  if (!lane) return false
  const centre = x + 0.5
  return lane.things.some((t) =>
    diveStage(state, t) < 2 && overlaps(t, centre - SUPPORT_SLACK, centre + SUPPORT_SLACK))
}

/** Is a car or truck touching Mama on this road row? */
export function trafficAt(state: WaddleState, row: number, x: number): boolean {
  const lane = laneAt(state, row)
  if (!lane) return false
  const centre = x + 0.5
  return lane.things.some((t) => overlaps(t, centre - DUCK_HALF, centre + DUCK_HALF))
}

function checkDanger(state: WaddleState, events: WaddleEvents): void {
  const d = state.duck
  if (d.flying) return
  const pos = duckPosition(state)
  const row = rowNow(state)

  if (isRoad(row) && trafficAt(state, row, pos.x)) {
    bump(state, 'car', events)
    return
  }

  // In the river only a landed duck is judged; mid-hop she is in the air.
  if (d.hop >= 1 && isRiver(d.y)) {
    const offEdge = d.x < -0.45 || d.x > COLS - 0.55
    if (offEdge || !supportAt(state, d.y, d.x)) bump(state, 'rapids', events)
  }
}

function bump(state: WaddleState, cause: BumpCause, events: WaddleEvents): void {
  const pos = duckPosition(state)
  const lost = state.carried.length
  for (const nest of state.carried) state.nests[nest] = 'waiting'
  state.carried = []
  state.lives -= 1
  state.stats.bumps += 1
  state.phase = 'bumped'
  state.phaseTimer = BUMP_TIME
  state.duck.hop = 1
  state.duck.flying = false
  events.bumped = { cause, x: pos.x, y: pos.y, lost }
}
