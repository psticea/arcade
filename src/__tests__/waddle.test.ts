import { describe, it, expect } from 'vitest'
import { createRng } from '../lib/prng.ts'
import {
  COLS, FLAP_RECHARGE, HOP_PER_DUCKLING, HOP_TIME, MAX_CARRY, MEDIAN_ROW, NEST_COLS, NEST_ROW, POINTS,
  POND_ROW, clearBonus, createState, laneAt, levelParams, setupLevel, step, supportAt,
  type Dir, type WaddleEvents, type WaddleInput, type WaddleState,
} from '../games/waddle/simulation.ts'

const DT = 1 / 120
const NONE: WaddleInput = { dx: 0, dy: 0 }
const UP: Dir = { x: 0, y: -1 }
const DOWN: Dir = { x: 0, y: 1 }
const LEFT: Dir = { x: -1, y: 0 }
const RIGHT: Dir = { x: 1, y: 0 }

function playing(seed = 1): WaddleState {
  const state = createState(createRng(seed))
  state.phase = 'play'
  return state
}

/** Empty every lane so a test controls exactly what Mama meets. */
function clearLanes(state: WaddleState): void {
  for (const lane of state.lanes) lane.things = []
}

function run(state: WaddleState, seconds: number, input: WaddleInput = NONE, seed = 3): WaddleEvents[] {
  const rng = createRng(seed)
  const log: WaddleEvents[] = []
  for (let i = 0; i < seconds / DT; i++) log.push(step(state, input, DT, rng))
  return log
}

/** Press a direction once and let the hop finish. */
function hop(state: WaddleState, dir: Dir, seed = 4): WaddleEvents[] {
  const rng = createRng(seed)
  const log = [step(state, { dx: 0, dy: 0, turn: dir }, DT, rng)]
  for (let i = 0; i < 60 && state.duck.hop < 1; i++) log.push(step(state, NONE, DT, rng))
  log.push(step(state, NONE, DT, rng))
  return log
}

/** Put a log under every river square so Mama can walk straight across. */
function bridgeRiver(state: WaddleState): void {
  for (const lane of state.lanes) {
    if (lane.kind === 'log' || lane.kind === 'turtle') {
      lane.speed = 0
      lane.things = [{ x: -1, len: COLS + 2, dives: false, phase: 0, look: 0 }]
    }
  }
}

describe('WADDLE board', () => {
  it('starts with Mama in the pond and six ducklings waiting', () => {
    const state = playing()
    expect(state.duck.y).toBe(POND_ROW)
    expect(state.nests).toEqual(NEST_COLS.map(() => 'waiting'))
    expect(state.carried).toEqual([])
  })

  it('every lane has room to cross: road gaps wide enough, river gaps a hop or less', () => {
    for (let seed = 0; seed < 20; seed++) {
      for (let level = 1; level <= 8; level++) {
        const rng = createRng(seed)
        const state = createState(rng)
        state.level = level
        setupLevel(state, rng)
        for (const lane of state.lanes) {
          const things = [...lane.things].sort((a, b) => a.x - b.x)
          for (let i = 1; i < things.length; i++) {
            const prev = things[i - 1]
            const cur = things[i]
            if (!prev || !cur) continue
            const gap = cur.x - (prev.x + prev.len)
            if (lane.kind === 'car' || lane.kind === 'truck') expect(gap).toBeGreaterThanOrEqual(levelParams(level).roadGap - 1e-9)
            else expect(gap).toBeLessThanOrEqual(3.4 + 1e-9)
          }
        }
      }
    }
  })
})

describe('WADDLE hopping', () => {
  it('a press hops exactly one square, and holding keeps hopping', () => {
    const state = playing()
    clearLanes(state)
    hop(state, UP)
    expect(state.duck.y).toBe(POND_ROW - 1)
    run(state, 0.5, { dx: 0, dy: -1 })
    expect(state.duck.y).toBeLessThan(POND_ROW - 2)
  })

  it('cannot hop off the board', () => {
    const state = playing()
    clearLanes(state)
    hop(state, DOWN)
    expect(state.duck.y).toBe(POND_ROW)
    state.duck.x = state.duck.fromX = 0
    hop(state, LEFT)
    expect(state.duck.x).toBe(0)
  })

  it('a press during a hop is queued, not lost', () => {
    const state = playing()
    clearLanes(state)
    const rng = createRng(5)
    step(state, { dx: 0, dy: 0, turn: UP }, DT, rng)
    step(state, { dx: 0, dy: 0, turn: RIGHT }, DT, rng)
    run(state, 0.5)
    expect(state.duck.y).toBe(POND_ROW - 1)
    expect(state.duck.x).toBe(Math.floor(COLS / 2) + 1)
  })

  it('a flap covers two squares and recharges', () => {
    const state = playing()
    clearLanes(state)
    const rng = createRng(6)
    const e = step(state, { dx: 0, dy: 0, flap: true }, DT, rng)
    expect(e.flapped).toBe(true)
    run(state, 0.4)
    expect(state.duck.y).toBe(POND_ROW - 2)
    expect(state.flap).toBeLessThan(1)
    run(state, FLAP_RECHARGE)
    expect(state.flap).toBe(1)
  })

  it('a flap sails over a car in the square between', () => {
    const state = playing()
    clearLanes(state)
    state.duck.x = state.duck.fromX = 6
    state.duck.y = state.duck.fromY = MEDIAN_ROW + 1
    const lane = laneAt(state, MEDIAN_ROW + 2)
    if (!lane) throw new Error('no lane')
    lane.speed = 0
    lane.things = [{ x: 5.5, len: 1, dives: false, phase: 0, look: 0 }]
    state.duck.facing = DOWN
    const rng = createRng(7)
    step(state, { dx: 0, dy: 0, flap: true }, DT, rng)
    const log = run(state, 0.5)
    expect(log.some((e) => e.bumped)).toBe(false)
    expect(state.duck.y).toBe(MEDIAN_ROW + 3)
  })
})

describe('WADDLE dangers', () => {
  it('a car bumps Mama, costs a life, and sends carried ducklings back', () => {
    const state = playing()
    clearLanes(state)
    state.carried = [0, 1]
    state.nests[0] = 'carried'
    state.nests[1] = 'carried'
    const lane = laneAt(state, POND_ROW - 1)
    if (!lane) throw new Error('no lane')
    lane.speed = 0
    lane.things = [{ x: 5.8, len: 1, dives: false, phase: 0, look: 0 }]
    const lives = state.lives
    const log = hop(state, UP)
    const bump = log.find((e) => e.bumped)?.bumped
    expect(bump?.cause).toBe('car')
    expect(bump?.lost).toBe(2)
    expect(state.lives).toBe(lives - 1)
    expect(state.nests[0]).toBe('waiting')
    expect(state.carried).toEqual([])
  })

  it('open water sweeps Mama away; a log carries her along', () => {
    const swept = playing()
    clearLanes(swept)
    swept.duck.x = swept.duck.fromX = 6
    swept.duck.y = swept.duck.fromY = MEDIAN_ROW
    const log = hop(swept, UP)
    expect(log.find((e) => e.bumped)?.bumped?.cause).toBe('rapids')

    const riding = playing()
    clearLanes(riding)
    riding.duck.x = riding.duck.fromX = 6
    riding.duck.y = riding.duck.fromY = MEDIAN_ROW
    const lane = laneAt(riding, MEDIAN_ROW - 1)
    if (!lane) throw new Error('no lane')
    lane.things = [{ x: 4, len: 5, dives: false, phase: 0, look: 0 }]
    hop(riding, UP)
    expect(riding.phase).toBe('play')
    const x = riding.duck.x
    run(riding, 0.5)
    expect(riding.duck.x).not.toBe(x)
    expect(supportAt(riding, riding.duck.y, riding.duck.x)).toBe(true)
  })

  it('a log that carries Mama off the edge sweeps her away', () => {
    const state = playing()
    clearLanes(state)
    const lane = laneAt(state, MEDIAN_ROW - 1)
    if (!lane) throw new Error('no lane')
    lane.things = [{ x: -10, len: 40, dives: false, phase: 0, look: 0 }]
    state.duck.x = state.duck.fromX = lane.dir > 0 ? COLS - 2 : 1
    state.duck.y = state.duck.fromY = MEDIAN_ROW - 1
    const log = run(state, 3)
    expect(log.some((e) => e.bumped?.cause === 'rapids')).toBe(true)
  })

  it('a diving turtle stops holding Mama up', () => {
    const state = playing()
    clearLanes(state)
    const lane = laneAt(state, 2)
    if (!lane) throw new Error('no lane')
    lane.speed = 0
    lane.things = [{ x: 5, len: 3, dives: true, phase: 0, look: 0 }]
    state.duck.x = state.duck.fromX = 6
    state.duck.y = state.duck.fromY = 2
    const log = run(state, 5)
    expect(log.some((e) => e.bumped?.cause === 'rapids')).toBe(true)
  })

  it('the run ends after the last life', () => {
    const state = playing()
    state.lives = 1
    clearLanes(state)
    state.duck.y = state.duck.fromY = MEDIAN_ROW
    hop(state, UP)
    const log = run(state, 2)
    expect(log.some((e) => e.gameOver)).toBe(true)
    expect(state.phase).toBe('over')
  })
})

describe('WADDLE family', () => {
  it('picks up a duckling by landing on its nest, up to three, and gets slower', () => {
    const state = playing()
    clearLanes(state)
    state.duck.x = state.duck.fromX = NEST_COLS[0]
    state.duck.y = state.duck.fromY = NEST_ROW + 1
    bridgeRiver(state)
    const log = hop(state, UP)
    expect(log.find((e) => e.pickedUp)?.pickedUp?.nest).toBe(0)
    expect(state.carried).toEqual([0])
    for (let i = 0; i < 8; i++) hop(state, RIGHT)
    expect(state.carried.length).toBe(MAX_CARRY)
    expect(state.nests.filter((s) => s === 'waiting').length).toBe(NEST_COLS.length - MAX_CARRY)
    const rng = createRng(8)
    step(state, { dx: 0, dy: 0, turn: DOWN }, DT, rng)
    expect(state.duck.hopTime).toBeCloseTo(HOP_TIME + HOP_PER_DUCKLING * MAX_CARRY)
  })

  it('delivering pays the square of the family size', () => {
    for (const n of [1, 2, 3]) {
      const state = playing()
      clearLanes(state)
      state.duck.y = state.duck.fromY = POND_ROW - 1
      state.carried = Array.from({ length: n }, (_, i) => i)
      for (let i = 0; i < n; i++) state.nests[i] = 'carried'
      const log = hop(state, DOWN)
      const d = log.find((e) => e.delivered)?.delivered
      expect(d?.points).toBe(POINTS.delivery * n * n)
      expect(state.nests.filter((s) => s === 'home').length).toBe(n)
    }
  })

  it('getting everyone home clears the level, and the next one is faster', () => {
    const state = playing()
    clearLanes(state)
    state.duck.y = state.duck.fromY = POND_ROW - 1
    state.nests = state.nests.map(() => 'home')
    state.nests[0] = 'carried'
    state.carried = [0]
    const log = hop(state, DOWN)
    expect(log.some((e) => e.levelClear)).toBe(true)
    let started: number | undefined
    const rng = createRng(9)
    for (let i = 0; i < 600 && started === undefined; i++) started = step(state, NONE, DT, rng).levelStart
    expect(started).toBe(2)
    expect(state.nests.every((s) => s === 'waiting')).toBe(true)
    expect(levelParams(2).speed).toBeGreaterThan(levelParams(1).speed)
  })

  it('the clear bonus ticks down and stops at its floor', () => {
    const state = playing()
    expect(clearBonus(state)).toBe(POINTS.clearStart)
    state.levelTime = 50
    expect(clearBonus(state)).toBe(POINTS.clearStart - 50 * POINTS.clearDrainPerSecond)
    state.levelTime = 1e6
    expect(clearBonus(state)).toBe(POINTS.clearFloor)
  })
})

describe('WADDLE determinism', () => {
  it('the same seed and inputs give the same game', () => {
    const play = () => {
      const state = createState(createRng(42))
      const rng = createRng(42)
      for (let i = 0; i < 120 * 20; i++) {
        const k = Math.floor(i / 40) % 4
        const turn = i % 40 === 0 ? [UP, LEFT, UP, RIGHT][k] ?? null : null
        step(state, { dx: 0, dy: 0, turn, flap: i % 300 === 0 }, DT, rng)
      }
      return { score: state.score, lives: state.lives, x: state.duck.x, y: state.duck.y, nests: state.nests }
    }
    expect(play()).toEqual(play())
  })
})

/**
 * A cautious bot: whenever Mama is standing still, try every move in a copy of
 * the game and keep only the ones that survive the next half second, then take
 * the one that gets closest to where she is going.
 */
function botMove(state: WaddleState): WaddleInput {
  const d = state.duck
  const waiting = state.nests.map((s, i) => (s === 'waiting' ? i : -1)).filter((i) => i >= 0)
  const fetching = state.carried.length < Math.min(MAX_CARRY, state.carried.length + waiting.length) && waiting.length > 0
  let tx = Math.floor(COLS / 2)
  let ty = POND_ROW
  if (fetching) {
    ty = NEST_ROW
    tx = waiting.map((i) => NEST_COLS[i] ?? 0).sort((a, b) => Math.abs(a - d.x) - Math.abs(b - d.x))[0] ?? tx
  }

  const options: (Dir | null)[] = [UP, DOWN, LEFT, RIGHT, null]
  let best: Dir | null = null
  let bestCost = Infinity
  for (const dir of options) {
    const copy = structuredClone(state)
    const rng = createRng(1)
    let bumped = false
    step(copy, { dx: 0, dy: 0, turn: dir }, DT, rng)
    for (let i = 0; i < 70 && !bumped; i++) bumped = step(copy, NONE, DT, rng).bumped !== undefined || copy.phase !== 'play'
    if (bumped && copy.phase !== 'clear') continue
    const cost = Math.abs(copy.duck.y - ty) * 3 + Math.abs(copy.duck.x - tx) + (dir === null ? 0.5 : 0)
    if (cost < bestCost) {
      bestCost = cost
      best = dir
    }
  }
  return { dx: 0, dy: 0, turn: best }
}

function playBot(seed: number, seconds: number) {
  const rng = createRng(seed)
  const state = createState(rng)
  let cleared = false
  let cooldown = 0
  for (let i = 0; i < seconds / DT && state.phase !== 'over' && !cleared; i++) {
    let input = NONE
    if (state.phase === 'play' && state.duck.hop >= 1 && cooldown <= 0) {
      input = botMove(state)
      cooldown = input.turn ? 0 : 4
    }
    cooldown -= 1
    const e = step(state, input, DT, rng)
    if (e.levelClear) cleared = true
  }
  return { state, cleared }
}

describe('WADDLE playability', () => {
  it('a cautious bot gets the whole family home on level 1 on most seeds', () => {
    const results = Array.from({ length: 20 }, (_, seed) => playBot(seed, 240))
    const cleared = results.filter((r) => r.cleared).length
    expect(cleared).toBeGreaterThanOrEqual(14)
  })
})
