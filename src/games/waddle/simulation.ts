/**
 * WADDLE — Frogger, with a family.
 *
 * Mama Duck lives in the pond at the bottom. Her ducklings are stuck in nests
 * on the far bank, across a river of rapids and a busy road. Fetch them and
 * bring them home.
 *
 * The whole game is five rules:
 *   1. Arrows hop one square. Hold to keep hopping.
 *   2. A car or truck bumps Mama, and the rapids sweep her away: lose a life.
 *      In the river, ride the logs and turtles — the water itself is too fast.
 *   3. Hop onto a nest and its duckling joins the line behind you. Ducklings
 *      follow in your exact footsteps, one square behind each other. A car or
 *      the rapids that catch a duckling send it running back to its nest — and
 *      every duckling behind it panics and runs home too.
 *   4. Get to the pond and the line waddles in after you. A bigger family pays
 *      far more: 1, 4, 9, 16 or 25×. The longer the line, the longer it sits in
 *      the traffic — and it has nowhere safe to wait.
 *   5. SPACE flaps: a two-square hop over whatever is in between. It recharges.
 *      The line follows your footprints, so it skips that square too.
 *
 * Pure: no DOM, no canvas. `step()` mutates state and returns events.
 */
import type { Rng } from '../../lib/prng.ts'

export const COLS = 9
export const ROWS = 13
export const NEST_ROW = 0
export const MEDIAN_ROW = 6
export const POND_ROW = ROWS - 1
export const NEST_COLS = [0, 2, 4, 6, 8] as const
/** Every duckling can join one line; the line's length is the gamble. */
export const MAX_FAMILY = NEST_COLS.length

/** Lanes wrap around a ring a little wider than the screen. */
export const RING = COLS + 7

export const START_LIVES = 3
export const MAX_LIVES = 5
/** Extra lives at 25,000, then each time the score doubles, so a long run cannot stockpile them. */
export const FIRST_EXTRA_LIFE = 25_000

export const HOP_TIME = 0.13
/** A family waddles at the pace of its littlest member: each duckling in the line slows every hop. */
export const HOP_PER_DUCKLING = 0.03
/** How quickly the line waddles into the pond once Mama is there. */
export const POND_STEP_TIME = 0.15
export const FLAP_TIME = 0.3
export const FLAP_RECHARGE = 1.6

/** Half-widths for collisions, in squares. Ducklings are smaller, forgiving targets. */
export const DUCK_HALF = 0.32
export const DUCKLING_HALF = 0.19
/** How far past a log's end a bird can stand and still be on it. */
export const SUPPORT_SLACK = 0.18
export const DUCKLING_SUPPORT_SLACK = 0.28

export const READY_TIME = 1.2
export const BUMP_TIME = 0.9
/** The last bump lingers a little so the moment lands before the results. */
export const FINAL_BUMP_TIME = 1.2
export const CLEAR_TIME = 2.4

/** Turtles that dive: surfaced, then a warning, then under. Seconds. */
export const DIVE_CYCLE = 5
export const DIVE_WARN_AT = 3.0
export const DIVE_UNDER_AT = 3.9

export const POINTS = {
  pickup: 100,
  delivery: 650,
  clearStart: 9_000,
  clearFloor: 1_500,
  clearDrainPerSecond: 60,
  /** Every break in the line takes this off the level's clear bonus. */
  clearBreakPenalty: 1_750,
} as const

export type LaneKind = 'car' | 'truck' | 'log' | 'turtle'
export type Phase = 'ready' | 'play' | 'bumped' | 'clear' | 'over'
export type BumpCause = 'car' | 'rapids'
export type NestState = 'waiting' | 'following' | 'home'
export type LevelTheme = 'park' | 'lorries' | 'turtles' | 'express' | 'rapids'

export interface BreakRecord {
  row: number
  laneLabel: string
  cause: BumpCause
  divingTurtle: boolean
  /** 1-based position in the line (1 = right behind Mama). */
  ducklingPos: number
  lineLength: number
  lostCount: number
}

export interface BumpRecord {
  row: number
  laneLabel: string
  cause: BumpCause
  divingTurtle: boolean
  lineLength: number
}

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

/** Anything that hops square to square: Mama and every duckling. */
export interface Hopper {
  /** Where the current hop ends. Float on the river, whole squares on land. */
  x: number
  y: number
  fromX: number
  fromY: number
  /** 0..1 through the current hop; 1 means standing still. */
  hop: number
  hopTime: number
  /** Airborne for the whole hop: nothing on the ground can touch it. */
  flying: boolean
}

export interface Duck extends Hopper {
  facing: Dir
}

export interface Duckling extends Hopper {
  nest: number
  /**
   * Just picked up and still sitting in its nest under Mama. On her next move
   * it is already exactly one step behind her, so the line holds still once.
   */
  fresh: boolean
}

export interface WaddleState {
  lanes: Lane[]
  duck: Duck
  nests: NestState[]
  /** The family following Mama, nearest first. */
  line: Duckling[]
  /** Ducklings that reached the pond on this trip; paid out when the line is in. */
  trip: number
  queued: Dir | null
  queuedFlap: boolean
  /** Ignore held directions after a bump until released or freshly pressed. */
  respawnLock: boolean
  /** 0..1. Full means a flap is ready. */
  flap: number
  level: number
  theme: LevelTheme
  lives: number
  score: number
  nextExtraLife: number
  phase: Phase
  phaseTimer: number
  /** Seconds of play on this level; the clear bonus counts down with it. */
  levelTime: number
  /** Times the line was broken on this level; each break costs clear bonus. */
  levelBreaks: number
  /** Seconds since the level was laid out; drives the lanes and the dive cycle. */
  clock: number
  elapsed: number
  stats: {
    delivered: number
    deliveries: number
    biggestFamily: number
    bumps: number
    lost: number
    breaks: number
    levelsCleared: number
    flaps: number
    reachedNests: boolean
    lastBreak: BreakRecord | null
    worstBreak: BreakRecord | null
    lastBump: BumpRecord | null
    bumpCounts: { car: number; rapids: number; divingTurtle: number }
    bumpLanes: Record<string, number>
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

export interface Spot { nest: number; x: number; y: number }

export interface WaddleEvents {
  hopped?: boolean
  flapped?: boolean
  /** A fresh press ran into the edge of the board. */
  bonked?: boolean
  pickedUp?: { nest: number; x: number; y: number; family: number }
  /** Ducklings that reached the pond this step; `count` is the trip so far. */
  arrived?: { nest: number; x: number; y: number; count: number }[]
  /**
   * Ducklings running back to their nests. `hit` marks the one that was
   * caught; the rest were behind it in the line and panicked.
   */
  lost?: (Spot & { cause: BumpCause; hit: boolean })[]
  /** Structured details of the break that caused `lost`, for coaching and end-of-run feedback. */
  breakInfo?: BreakRecord
  delivered?: { count: number; points: number; x: number; y: number }
  bumped?: { cause: BumpCause; x: number; y: number; scattered: Spot[]; final: boolean; info: BumpRecord }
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
  const speed = level === 1 ? 0.72
    : level <= 5 ? 1.0 + 0.14 * (level - 2)
      : Math.min(2.05, 1.42 + 0.07 * (level - 5))
  return {
    speed,
    divers: level >= 2,
    shortLogs: level >= 4,
    roadGap: level === 1 ? 4.4 : Math.max(2.15, 2.6 - 0.06 * (level - 2)),
    riverGapMax: Math.min(3.0, 2.5 + 0.08 * (level - 1)),
  }
}

/** Gaps between things in a lane, in squares, measured all the way round the ring. */
export function gapBounds(kind: LaneKind, level: number): { min: number; max: number } {
  const p = levelParams(level)
  return kind === 'log' || kind === 'turtle'
    ? { min: 1.2, max: p.riverGapMax }
    : { min: p.roadGap, max: p.roadGap + (level === 1 ? 3.2 : 2.2) }
}

interface LaneSpec { row: number; kind: LaneKind; dir: 1 | -1; speed: number; diveChance?: number; longLog?: boolean }

const EARLY_THEMES: readonly LevelTheme[] = ['lorries', 'turtles', 'rapids']
const LATE_THEMES: readonly LevelTheme[] = ['lorries', 'turtles', 'rapids', 'express']

export function themeBannerSub(theme: LevelTheme): string {
  switch (theme) {
    case 'lorries': return 'AUTUMN RUSH · TWO LORRY LANES'
    case 'turtles': return 'RAINY TIDE · EXTRA DIVING TURTLES'
    case 'express': return 'TWILIGHT EXPRESS · TWO FAST LANES'
    case 'rapids': return 'DUSK CURRENT · FAST RIVER LOGS'
    case 'park': return `${NEST_COLS.length} DUCKLINGS WAITING`
  }
}

function chooseTheme(level: number, previous: LevelTheme, rng: Rng): LevelTheme {
  if (level < 5) return 'park'
  const pool = level >= 8 ? LATE_THEMES : EARLY_THEMES
  const options = pool.filter((t) => t !== previous)
  return options[rng.int(0, options.length - 1)] ?? 'lorries'
}

/** Top to bottom. Directions always alternate so every lane reads at a glance. */
function laneSpecsFor(level: number, theme: LevelTheme, rng: Rng): LaneSpec[] {
  const flip: 1 | -1 = rng.chance(0.5) ? -1 : 1
  const d = (base: 1 | -1): 1 | -1 => (base * flip) as 1 | -1

  // River rows 1..5
  let river: LaneSpec[]
  if (theme === 'turtles') {
    river = [
      { row: 1, kind: 'turtle', dir: d(1), speed: 1.15, diveChance: 0.55 },
      { row: 2, kind: 'log', dir: d(-1), speed: 1.0 },
      { row: 3, kind: 'turtle', dir: d(1), speed: 1.05, diveChance: 0.55 },
      { row: 4, kind: 'log', dir: d(-1), speed: 0.9 },
      { row: 5, kind: 'turtle', dir: d(1), speed: 1.1, diveChance: 0.5 },
    ]
  } else if (theme === 'rapids') {
    river = [
      { row: 1, kind: 'log', dir: d(1), speed: 1.35, longLog: true },
      { row: 2, kind: 'turtle', dir: d(-1), speed: 1.25 },
      { row: 3, kind: 'log', dir: d(1), speed: 1.25, longLog: true },
      { row: 4, kind: 'turtle', dir: d(-1), speed: 1.1 },
      { row: 5, kind: 'log', dir: d(1), speed: 0.95 },
    ]
  } else {
    river = [
      { row: 1, kind: 'log', dir: d(1), speed: 1.1 },
      { row: 2, kind: 'turtle', dir: d(-1), speed: 1.3 },
      { row: 3, kind: 'log', dir: d(1), speed: 0.8 },
      { row: 4, kind: 'turtle', dir: d(-1), speed: 1.1 },
      { row: 5, kind: 'log', dir: d(1), speed: 0.95 },
    ]
  }

  // Road rows 7..11. Level 1 keeps row 11 calm; level 2+ adds light seeded swaps.
  let road: LaneSpec[]
  if (theme === 'lorries') {
    road = [
      { row: 7, kind: 'car', dir: d(-1), speed: 1.45 },
      { row: 8, kind: 'truck', dir: d(1), speed: 0.95 },
      { row: 9, kind: 'car', dir: d(-1), speed: 1.9 },
      { row: 10, kind: 'truck', dir: d(1), speed: 0.85 },
      { row: 11, kind: 'car', dir: d(-1), speed: 1.05 },
    ]
  } else if (theme === 'express') {
    road = [
      { row: 7, kind: 'car', dir: d(-1), speed: 1.72 },
      { row: 8, kind: 'car', dir: d(1), speed: 1.78 },
      { row: 9, kind: 'truck', dir: d(-1), speed: 0.9 },
      { row: 10, kind: 'car', dir: d(1), speed: 1.3 },
      { row: 11, kind: 'car', dir: d(-1), speed: 1.0 },
    ]
  } else if (level >= 2 && rng.chance(0.5)) {
    road = [
      { row: 7, kind: 'car', dir: d(-1), speed: 1.95 },
      { row: 8, kind: 'car', dir: d(1), speed: 1.45 },
      { row: 9, kind: 'car', dir: d(-1), speed: 1.3 },
      { row: 10, kind: 'truck', dir: d(1), speed: 0.9 },
      { row: 11, kind: 'car', dir: d(-1), speed: 0.95 },
    ]
  } else {
    road = [
      { row: 7, kind: 'car', dir: d(-1), speed: 1.5 },
      { row: 8, kind: 'car', dir: d(1), speed: 2.0 },
      { row: 9, kind: 'truck', dir: d(-1), speed: 0.9 },
      { row: 10, kind: 'car', dir: d(1), speed: 1.35 },
      { row: 11, kind: 'car', dir: d(-1), speed: level === 1 ? 0.85 : 1.0 },
    ]
  }

  return [...river, ...road]
}

/**
 * Lay a lane's things out round the ring so that every gap — including the one
 * across the wrap — lands inside the lane's bounds.
 */
function makeLane(spec: LaneSpec, level: number, rng: Rng): Lane {
  const params = levelParams(level)
  const { min, max } = gapBounds(spec.kind, level)
  const sizes = (): [number, number] => {
    switch (spec.kind) {
      case 'car': return [1, 1]
      case 'truck': return [2, 2]
      case 'log': return params.shortLogs && !spec.longLog ? [2, 3] : [3, 4]
      case 'turtle': return [2, 3]
    }
  }
  const [shortest, longest] = sizes()

  const lens: number[] = []
  let total = 0
  const target = (min + max) / 2
  for (;;) {
    const len = rng.int(shortest, longest)
    if (lens.length > 0 && total + len + (lens.length + 1) * target > RING) break
    lens.push(len)
    total += len
  }
  while (lens.length > 1 && (RING - total) / lens.length < min) total -= lens.pop() ?? 0
  while ((RING - total) / lens.length > max && (RING - total - shortest) / (lens.length + 1) >= min) {
    lens.push(shortest)
    total += shortest
  }

  const average = (RING - total) / lens.length
  const gaps = lens.map(() => average)
  const wiggle = Math.max(0, Math.min(average - min, max - average, 0.8))
  for (let i = 0; i + 1 < gaps.length; i += 2) {
    const j = rng.range(-wiggle, wiggle)
    gaps[i] = average + j
    gaps[i + 1] = average - j
  }

  const things: Thing[] = []
  let x = rng.range(0, RING)
  const diveChance = spec.diveChance ?? 0.4
  lens.forEach((len, i) => {
    const dives = spec.kind === 'turtle' && params.divers && rng.chance(diveChance)
    things.push({ x: x % RING, len, dives, phase: rng.range(0, DIVE_CYCLE), look: rng.int(0, 5) })
    x += len + (gaps[i] ?? average)
  })
  return { row: spec.row, kind: spec.kind, dir: spec.dir, speed: spec.speed * params.speed, things }
}

/**
 * Rotate a lane's ring uniformly so its widest gap sits over `targetX` at
 * `atClock` seconds. Every inter-car gap is preserved identically.
 */
function openStartingGap(lane: Lane, targetX: number, atClock = READY_TIME): void {
  if (lane.things.length === 0) return
  const sorted = [...lane.things].sort((a, b) => a.x - b.x)
  let bestMid = 0
  let bestGap = -1
  for (let i = 0; i < sorted.length; i++) {
    const cur = sorted[i]
    const next = sorted[(i + 1) % sorted.length]
    if (!cur || !next) continue
    const nextX = i + 1 < sorted.length ? next.x : next.x + RING
    const gap = nextX - (cur.x + cur.len)
    if (gap > bestGap) {
      bestGap = gap
      bestMid = cur.x + cur.len + gap / 2
    }
  }
  const futureMid = bestMid + lane.dir * lane.speed * atClock
  const shift = targetX - futureMid
  for (const t of lane.things) {
    t.x = (((t.x + shift) % RING) + RING) % RING
  }
}

export function createState(rng: Rng): WaddleState {
  const state: WaddleState = {
    lanes: [],
    duck: {
      x: 0, y: 0, fromX: 0, fromY: 0, hop: 1, hopTime: HOP_TIME, flying: false, facing: { x: 0, y: -1 },
    },
    nests: [],
    line: [],
    trip: 0,
    queued: null,
    queuedFlap: false,
    respawnLock: false,
    flap: 1,
    level: 1,
    theme: 'park',
    lives: START_LIVES,
    score: 0,
    nextExtraLife: FIRST_EXTRA_LIFE,
    phase: 'ready',
    phaseTimer: READY_TIME,
    levelTime: 0,
    levelBreaks: 0,
    clock: 0,
    elapsed: 0,
    stats: {
      delivered: 0,
      deliveries: 0,
      biggestFamily: 0,
      bumps: 0,
      lost: 0,
      breaks: 0,
      levelsCleared: 0,
      flaps: 0,
      reachedNests: false,
      lastBreak: null,
      worstBreak: null,
      lastBump: null,
      bumpCounts: { car: 0, rapids: 0, divingTurtle: 0 },
      bumpLanes: {},
    },
  }
  setupLevel(state, rng)
  return state
}

export function setupLevel(state: WaddleState, rng: Rng): void {
  state.theme = chooseTheme(state.level, state.theme, rng)
  state.lanes = laneSpecsFor(state.level, state.theme, rng).map((spec) => makeLane(spec, state.level, rng))
  if (state.level === 1) {
    const mid = Math.floor(COLS / 2) + 0.5
    const row11 = state.lanes.find((l) => l.row === POND_ROW - 1)
    const row10 = state.lanes.find((l) => l.row === POND_ROW - 2)
    const row9 = state.lanes.find((l) => l.row === POND_ROW - 3)
    if (row11) openStartingGap(row11, mid, READY_TIME)
    if (row10) openStartingGap(row10, mid, READY_TIME + 0.3)
    if (row9) openStartingGap(row9, mid, READY_TIME + 0.65)
  }
  state.nests = NEST_COLS.map(() => 'waiting')
  state.line = []
  state.trip = 0
  state.levelTime = 0
  state.levelBreaks = 0
  state.clock = 0
  state.flap = 1
  state.phase = 'ready'
  state.phaseTimer = READY_TIME
  respawn(state, false)
}

function respawn(state: WaddleState, lockHeld = true): void {
  const d = state.duck
  d.x = d.fromX = Math.floor(COLS / 2)
  d.y = d.fromY = POND_ROW
  d.hop = 1
  d.flying = false
  d.facing = { x: 0, y: -1 }
  state.queued = null
  state.queuedFlap = false
  state.respawnLock = lockHeld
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

/** A hopper's drawn position: part-way through its hop. */
export function hopperPosition(h: Hopper): { x: number; y: number } {
  const t = h.hop >= 1 ? 1 : h.hop
  return { x: h.fromX + (h.x - h.fromX) * t, y: h.fromY + (h.y - h.fromY) * t }
}

export function duckPosition(state: WaddleState): { x: number; y: number } {
  return hopperPosition(state.duck)
}

/** The row a hopper counts as being on: the one it left until halfway, then the one it lands on. */
function rowNow(h: Hopper): number {
  return h.hop < 0.5 ? h.fromY : h.y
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
      // Keep an eager first press (hop or flap) rather than swallowing it.
      if (input.turn) state.queued = input.turn
      if (input.flap) state.queuedFlap = true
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
          // Belt and braces: a level whose family is all home must never resume.
          clearIfAllHome(state, events)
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
  ride(state, state.duck, dt)
  for (const dl of state.line) ride(state, dl, dt)

  // Ducklings already mid-hop move first, so any hop the line starts below
  // begins this step at zero, in lockstep with Mama's.
  for (const dl of [...state.line]) {
    if (dl.hop >= 1) continue
    dl.hop = Math.min(1, dl.hop + dt / dl.hopTime)
    if (dl.hop >= 1) landDuckling(state, dl, events)
  }

  const d = state.duck
  let moved = false
  if (d.hop < 1) {
    if (input.turn) state.queued = input.turn
    if (input.flap) state.queuedFlap = true
    d.hop = Math.min(1, d.hop + dt / d.hopTime)
    if (d.hop >= 1) land(state, events)
  } else {
    moved = startMove(state, input, events)
  }

  // Standing in the pond, Mama calls the line in one waddle at a time.
  const front = state.line[0]
  if (!moved && state.phase === 'play' && d.hop >= 1 && d.y === POND_ROW && front && front.hop >= 1) {
    advanceLine(state, POND_STEP_TIME)
  }

  if (state.phase === 'play') settleTrip(state, events)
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

function drift(state: WaddleState, row: number, dt: number): number {
  if (!isRiver(row)) return 0
  const lane = laneAt(state, row)
  return lane ? lane.dir * lane.speed * dt : 0
}

/**
 * Logs and turtles carry whatever stands on them. Mid-hop, the take-off point
 * rides the row being left and the landing point rides the row being reached,
 * so a hop from a log onto the bank lands on a whole square.
 */
function ride(state: WaddleState, h: Hopper, dt: number): void {
  h.x += drift(state, h.y, dt)
  if (h.hop < 1) h.fromX += drift(state, h.fromY, dt)
  else h.fromX = h.x
}

/** Where a hop of up to `distance` squares would land, shortened to stay on the board. */
function planHop(h: Hopper, dir: Dir, distance: number): { x: number; y: number } | null {
  for (let dist = distance; dist >= 1; dist--) {
    const ty = h.y + dir.y * dist
    if (ty < 0 || ty >= ROWS) continue
    let tx = h.x + dir.x * dist
    // On land everything stands on whole squares; on the river, wherever the log took it.
    if (!isRiver(ty)) tx = Math.round(tx)
    if (dir.x === 0) tx = Math.max(isRiver(ty) ? -0.4 : 0, Math.min(isRiver(ty) ? COLS - 0.6 : COLS - 1, tx))
    else if (tx < -0.4 || tx > COLS - 0.6) continue
    return { x: tx, y: ty }
  }
  return null
}

/** Where a flap would land right now, or null if it is not charged or has nowhere to go. */
export function flapTarget(state: WaddleState): { x: number; y: number } | null {
  if (state.phase !== 'play' || state.flap < 1) return null
  return planHop(state.duck, state.duck.facing, 2)
}

function startMove(state: WaddleState, input: WaddleInput, events: WaddleEvents): boolean {
  const d = state.duck
  if (state.respawnLock) {
    if (input.dx === 0 && input.dy === 0) state.respawnLock = false
    else if (input.turn || input.flap) state.respawnLock = false
  }
  const wantFlap = input.flap === true || state.queuedFlap
  state.queuedFlap = false

  if (wantFlap && state.flap >= 1) {
    const dir = input.turn ?? state.queued ?? d.facing
    state.queued = null
    if (moveDuck(state, dir, 2, true)) {
      state.flap = 0
      state.stats.flaps += 1
      events.flapped = true
      return true
    }
    events.bonked = true
    return false
  }

  const fresh = input.turn ?? state.queued
  const held: Dir | null = state.respawnLock ? null
    : input.dx !== 0 ? { x: Math.sign(input.dx), y: 0 }
      : input.dy !== 0 ? { x: 0, y: Math.sign(input.dy) } : null
  const dir = fresh ?? held
  state.queued = null
  if (!dir) return false
  if (moveDuck(state, dir, 1, false)) {
    events.hopped = true
    return true
  }
  d.facing = dir
  if (fresh) events.bonked = true
  return false
}

/** How long a hop takes with the current line in tow. */
export function hopTime(state: WaddleState): number {
  return HOP_TIME + HOP_PER_DUCKLING * state.line.length
}

function moveDuck(state: WaddleState, dir: Dir, distance: number, flying: boolean): boolean {
  const d = state.duck
  const to = planHop(d, dir, distance)
  if (!to) return false
  const time = flying ? FLAP_TIME : hopTime(state)
  d.fromX = d.x
  d.fromY = d.y
  d.x = to.x
  d.y = to.y
  d.hop = 0
  d.hopTime = time
  d.flying = flying
  d.facing = dir
  advanceLine(state, time)
  return true
}

/** Each duckling hops to where the one ahead of it is standing; the first to where Mama was. */
function advanceLine(state: WaddleState, time: number): void {
  const line = state.line
  const first = line[0]
  if (!first) return
  if (first.fresh) {
    first.fresh = false
    return
  }
  let leadX = state.duck.fromX
  let leadY = state.duck.fromY
  for (const dl of line) {
    // Already on (or stepping into) that square — say Mama called them into the
    // pond and then walked back out through them. It stays, and so does everyone
    // behind it, rather than hopping in place and bunching up.
    if (dl.y === leadY && Math.abs(dl.x - leadX) < 1e-6) return
    const nextX = dl.x
    const nextY = dl.y
    const pos = hopperPosition(dl)
    dl.fromX = pos.x
    dl.fromY = dl.hop < 0.5 ? dl.fromY : dl.y
    dl.x = leadX
    dl.y = leadY
    dl.hop = 0
    dl.hopTime = time
    dl.flying = false
    leadX = nextX
    leadY = nextY
  }
}

function land(state: WaddleState, events: WaddleEvents): void {
  const d = state.duck
  d.flying = false
  d.fromX = d.x
  d.fromY = d.y

  if (d.y === NEST_ROW) {
    state.stats.reachedNests = true
    const nest = NEST_COLS.findIndex((c) => Math.abs(c - d.x) < 0.5)
    const col = NEST_COLS[nest]
    if (col !== undefined && state.nests[nest] === 'waiting' && state.line.length < MAX_FAMILY) {
      state.nests[nest] = 'following'
      state.line.unshift({
        x: col, y: NEST_ROW, fromX: col, fromY: NEST_ROW, hop: 1, hopTime: HOP_TIME, flying: false, nest, fresh: true,
      })
      addScore(state, POINTS.pickup * state.level, events)
      events.pickedUp = { nest, x: d.x, y: d.y, family: state.line.length }
    }
  }
}

function landDuckling(state: WaddleState, dl: Duckling, events: WaddleEvents): void {
  dl.fromX = dl.x
  dl.fromY = dl.y
  if (dl.y !== POND_ROW) return
  state.line.splice(state.line.indexOf(dl), 1)
  state.nests[dl.nest] = 'home'
  state.trip += 1
  events.arrived ??= []
  events.arrived.push({ nest: dl.nest, x: dl.x, y: dl.y, count: state.trip })
}

/**
 * A trip pays for the family that made it into the pond together, once the
 * rest of the line is in or lost — or once Mama walks back out of the pond,
 * so stragglers can't be banked into a later trip.
 */
function settleTrip(state: WaddleState, events: WaddleEvents, allowClear = true): void {
  if (state.trip === 0) return
  const walkedOff = state.duck.y !== POND_ROW && !state.line.some((dl) => dl.y === POND_ROW)
  if (state.line.length > 0 && !walkedOff) return
  const n = state.trip
  state.trip = 0
  const points = POINTS.delivery * n * n * state.level
  state.stats.delivered += n
  state.stats.deliveries += 1
  state.stats.biggestFamily = Math.max(state.stats.biggestFamily, n)
  addScore(state, points, events)
  events.delivered = { count: n, points, x: state.duck.x, y: state.duck.y }
  if (allowClear) clearIfAllHome(state, events)
}

function clearIfAllHome(state: WaddleState, events: WaddleEvents): void {
  if (!state.nests.every((s) => s === 'home')) return
  const bonus = clearBonus(state)
  addScore(state, bonus, events)
  state.stats.levelsCleared += 1
  state.phase = 'clear'
  state.phaseTimer = CLEAR_TIME
  events.levelClear = { level: state.level, bonus }
}

/** What clearing the level right now would pay. */
export function clearBonus(state: WaddleState): number {
  const ticked = POINTS.clearStart - POINTS.clearDrainPerSecond * state.levelTime
  const timed = Math.max(POINTS.clearFloor, Math.round(ticked / 10) * 10)
  // Breaks come off after the floor, so every one of them always costs.
  return Math.max(0, timed - POINTS.clearBreakPenalty * state.levelBreaks) * state.level
}

function addScore(state: WaddleState, points: number, events: WaddleEvents): void {
  state.score += points
  while (state.score >= state.nextExtraLife) {
    state.nextExtraLife *= 2
    if (state.lives < MAX_LIVES) {
      state.lives += 1
      events.extraLife = true
    }
  }
}

/** Is there a log or a surfaced turtle under this x on this river row? */
export function supportAt(state: WaddleState, row: number, x: number, slack = SUPPORT_SLACK): boolean {
  const lane = laneAt(state, row)
  if (!lane) return false
  const centre = x + 0.5
  return lane.things.some((t) =>
    diveStage(state, t) < 2 && overlaps(t, centre - slack, centre + slack))
}

/** Is a car or truck touching something this wide on this road row? */
export function trafficAt(state: WaddleState, row: number, x: number, half = DUCK_HALF): boolean {
  const lane = laneAt(state, row)
  if (!lane) return false
  const centre = x + 0.5
  return lane.things.some((t) => overlaps(t, centre - half, centre + half))
}

/** What would catch this hopper right now, if anything. */
function hazard(state: WaddleState, h: Hopper, half: number, isDuckling = false): BumpCause | null {
  if (h.flying) return null
  const pos = hopperPosition(h)
  const row = rowNow(h)
  // Ducklings clear a bumper at the peak of their hop (a fixed 90 ms arc, so
  // slower long lines don't gain extra airtime from waddling slower).
  const hopElapsed = h.hop * h.hopTime
  const airborneDuckling = isDuckling && h.hop < 1 && hopElapsed > 0.02 && hopElapsed < 0.11
  if (!airborneDuckling && isRoad(row) && trafficAt(state, row, pos.x, half)) return 'car'
  // In the river only a landed hopper is judged; mid-hop it is in the air.
  if (h.hop >= 1 && isRiver(h.y)) {
    const offEdge = h.x < -0.45 || h.x > COLS - 0.55
    const slack = isDuckling ? DUCKLING_SUPPORT_SLACK : SUPPORT_SLACK
    if (offEdge || !supportAt(state, h.y, h.x, slack)) return 'rapids'
  }
  return null
}

/** Human-readable name for a lane, used in coaching and end-of-run feedback. */
export function laneLabel(lane: Lane | undefined, row: number): string {
  if (!lane) return isRoad(row) ? 'road' : isRiver(row) ? 'river' : 'park'
  if (lane.kind === 'truck') return 'truck lane'
  if (lane.kind === 'turtle') {
    return row <= 2 ? 'upper turtle lane' : row >= 4 ? 'lower turtle lane' : 'middle turtle lane'
  }
  if (lane.kind === 'log') {
    if (row === 1) return 'top river lane'
    if (row === 5) return 'bottom river lane'
    return 'middle river lane'
  }
  const roadIndex = POND_ROW - row
  if (lane.speed >= 1.55) return 'fast road lane'
  if (roadIndex === 1) return 'first road lane'
  if (roadIndex === 2) return 'second road lane'
  if (roadIndex === 3) return 'middle road lane'
  if (roadIndex === 4) return 'fourth road lane'
  return 'top road lane'
}

function onSubmergedTurtle(state: WaddleState, row: number, x: number): boolean {
  const lane = laneAt(state, row)
  if (!lane || lane.kind !== 'turtle') return false
  const centre = x + 0.5
  return lane.things.some((t) =>
    diveStage(state, t) === 2 && overlaps(t, centre - SUPPORT_SLACK, centre + SUPPORT_SLACK))
}

function checkDanger(state: WaddleState, events: WaddleEvents): void {
  const cause = hazard(state, state.duck, DUCK_HALF)
  if (cause) {
    bump(state, cause, events)
    return
  }
  for (let i = 0; i < state.line.length; i++) {
    const dl = state.line[i]
    if (!dl) continue
    const caught = hazard(state, dl, DUCKLING_HALF, true)
    if (!caught) continue
    // The ones behind it panic and run home too: the line breaks where it was hit.
    // Only the break itself costs bonus, however many ran home.
    const lineLength = state.line.length
    const pos = hopperPosition(dl)
    const row = rowNow(dl)
    const divingTurtle = caught === 'rapids' && onSubmergedTurtle(state, row, pos.x)
    const fled = state.line.splice(i)
    const info: BreakRecord = {
      row,
      laneLabel: laneLabel(laneAt(state, row), row),
      cause: caught,
      divingTurtle,
      ducklingPos: i + 1,
      lineLength,
      lostCount: fled.length,
    }
    state.levelBreaks += 1
    state.stats.breaks += 1
    state.stats.lastBreak = info
    if (!state.stats.worstBreak || info.lostCount >= state.stats.worstBreak.lostCount) {
      state.stats.worstBreak = info
    }
    events.breakInfo = info
    events.lost ??= []
    for (const f of fled) {
      state.nests[f.nest] = 'waiting'
      state.stats.lost += 1
      events.lost.push({ nest: f.nest, ...hopperPosition(f), cause: caught, hit: f === dl })
    }
    return
  }
}

function bump(state: WaddleState, cause: BumpCause, events: WaddleEvents): void {
  const pos = duckPosition(state)
  const row = rowNow(state.duck)
  const info: BumpRecord = {
    row,
    laneLabel: laneLabel(laneAt(state, row), row),
    cause,
    divingTurtle: cause === 'rapids' && onSubmergedTurtle(state, row, pos.x),
    lineLength: state.line.length,
  }
  const scattered: Spot[] = state.line.map((dl) => ({ nest: dl.nest, ...hopperPosition(dl) }))
  for (const dl of state.line) state.nests[dl.nest] = 'waiting'
  state.line = []
  // Anyone who already made it to the pond this trip still counts.
  settleTrip(state, events, false)
  state.lives -= 1
  state.stats.bumps += 1
  state.stats.lastBump = info
  if (info.divingTurtle) state.stats.bumpCounts.divingTurtle += 1
  else if (info.cause === 'car') state.stats.bumpCounts.car += 1
  else state.stats.bumpCounts.rapids += 1
  state.stats.bumpLanes[info.laneLabel] = (state.stats.bumpLanes[info.laneLabel] ?? 0) + 1
  state.phase = 'bumped'
  state.phaseTimer = state.lives <= 0 ? FINAL_BUMP_TIME : BUMP_TIME
  state.duck.hop = 1
  state.duck.flying = false
  events.bumped = { cause, x: pos.x, y: pos.y, scattered, final: state.lives <= 0, info }
}

/** Suggest a target line size for the next run based on how this run went. */
export function recommendedLineSize(state: WaddleState): number {
  const { delivered, biggestFamily, breaks, worstBreak } = state.stats
  if (delivered === 0) return 2
  if (breaks === 0) {
    if (biggestFamily <= 1) return 2
    if (biggestFamily === 2) return 3
    return Math.min(4, biggestFamily + 1)
  }
  const brokeAt = worstBreak?.lineLength ?? biggestFamily
  if (brokeAt >= 4) return delivered >= 5 ? 3 : 2
  if (brokeAt === 3 && breaks >= 2) return 2
  return Math.max(2, Math.min(3, brokeAt))
}

function ducklingSlot(b: BreakRecord): string {
  if (b.lineLength <= 1) return 'Your duckling'
  if (b.ducklingPos === b.lineLength) return `The tail duckling (#${b.ducklingPos} of ${b.lineLength})`
  if (b.ducklingPos === 1) return `The front duckling (#1 of ${b.lineLength})`
  return `Duckling #${b.ducklingPos} of ${b.lineLength}`
}

type DeathCause = 'car' | 'rapids' | 'divingTurtle'

function topBumpSummary(state: WaddleState): { cause: DeathCause; lane: string; count: number } {
  const { bumpCounts, bumpLanes, lastBump } = state.stats
  const lastCause: DeathCause = lastBump?.divingTurtle ? 'divingTurtle'
    : lastBump?.cause === 'rapids' ? 'rapids' : 'car'
  const ranked: [DeathCause, number][] = [
    ['car', bumpCounts.car],
    ['divingTurtle', bumpCounts.divingTurtle],
    ['rapids', bumpCounts.rapids],
  ]
  ranked.sort((a, b) => b[1] - a[1] || (b[0] === lastCause ? 1 : a[0] === lastCause ? -1 : 0))
  const [cause, count] = ranked[0] ?? [lastCause, 0]

  let bestLane = lastBump?.laneLabel ?? (cause === 'car' ? 'road' : 'river')
  let bestLaneCount = -1
  for (const [lane, n] of Object.entries(bumpLanes)) {
    if (n > bestLaneCount || (n === bestLaneCount && lane === lastBump?.laneLabel)) {
      bestLane = lane
      bestLaneCount = n
    }
  }
  return { cause, lane: bestLane, count }
}

/**
 * Specific, actionable end-of-round feedback: names the most common cause of
 * lives lost or where the line broke (which lane, which duckling), and
 * suggests what to try next.
 */
export function buildSummary(state: WaddleState): string {
  const { delivered, biggestFamily, breaks, bumps, reachedNests, worstBreak, lastBump } = state.stats
  const target = recommendedLineSize(state)
  const top = topBumpSummary(state)
  const livesWord = `${bumps} ${bumps === 1 ? 'life' : 'lives'}`

  if (delivered === 0) {
    if (!reachedNests) {
      if (top.cause === 'divingTurtle') {
        return `Diving turtles cost ${livesWord} (most in the ${top.lane}). Hop off as soon as turtles turn orange, then grab 1 or 2 ducklings.`
      }
      if (top.cause === 'rapids') {
        return `The river swept Mama off in the ${top.lane} before reaching a nest. Wait on the middle grass for a wide log, and start with a line of ${target}.`
      }
      return `Caught by traffic in the ${top.lane} before reaching the nests. Wait at the pond edge for a clear gap, or use FLAP to leap two lanes.`
    }
    if (worstBreak) {
      const who = ducklingSlot(worstBreak)
      if (worstBreak.divingTurtle) {
        return `A diving turtle dropped ${who.toLowerCase()} in the ${worstBreak.laneLabel}. Hop off when turtles turn orange, and try bringing 2 home first.`
      }
      if (worstBreak.cause === 'car') {
        return `${who} was caught in the ${worstBreak.laneLabel}. Wait on the middle grass for a wider gap, and try bringing 2 home first.`
      }
      return `${who} slipped in the ${worstBreak.laneLabel}. Wait for aligned river logs before stepping off, and try a line of 2 first.`
    }
    const lead = lastBump && lastBump.lineLength > 0 ? ` leading ${lastBump.lineLength}` : ''
    return `Mama lost ${livesWord} (most in the ${top.lane}${lead}). Pause on the middle grass to read the gap, and try a line of ${target} first.`
  }

  if (breaks > 0 && worstBreak) {
    const who = ducklingSlot(worstBreak)
    if (worstBreak.divingTurtle) {
      return `A diving turtle caught ${who.toLowerCase()} in the ${worstBreak.laneLabel}. Hop off when turtles turn orange, and try lines of ${target}.`
    }
    if (worstBreak.cause === 'car') {
      return `${who} was caught in the ${worstBreak.laneLabel}. Wait on the middle grass for a wider gap, and try lines of ${target}.`
    }
    return `${who} slipped in the ${worstBreak.laneLabel}. Line up two river logs before stepping off, and try lines of ${target}.`
  }

  const hazardPhrase = top.cause === 'divingTurtle'
    ? `diving turtles in the ${top.lane}`
    : top.cause === 'rapids'
      ? `the rapids in the ${top.lane}`
      : `traffic in the ${top.lane}`
  const hazardTip = top.cause === 'divingTurtle'
    ? 'hop off as soon as turtles turn orange'
    : top.cause === 'rapids'
      ? 'wait for aligned logs before stepping off'
      : 'save FLAP to leap past tight cars'

  if (biggestFamily <= 1) {
    const lossNote = bumps > 0 ? `, losing ${livesWord} mostly to ${hazardPhrase}` : ''
    return `${delivered} home with zero line breaks${lossNote}. Next run, ${hazardTip} and try leading ${target} ducklings together for ×${target * target} points.`
  }
  if (biggestFamily === 2) {
    const lossNote = bumps > 0 ? ` (${livesWord} lost, mostly to ${hazardPhrase})` : ''
    return `${delivered} home in pairs with zero breaks${lossNote}. Try a line of ${target} next for ×${target * target} points, and ${hazardTip}.`
  }
  const lossNote = bumps > 0 ? `, losing ${livesWord} mostly to ${hazardPhrase}` : ''
  return `${delivered} home in lines up to ${biggestFamily} with zero breaks${lossNote}. Next time ${hazardTip}, or push for a line of ${target} when lanes align.`
}
