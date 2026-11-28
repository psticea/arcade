import { describe, it, expect } from 'vitest'
import { createRng } from '../lib/prng.ts'
import {
  BUMP_TIME, COLS, FINAL_BUMP_TIME, FIRST_EXTRA_LIFE, FLAP_RECHARGE, HOP_PER_DUCKLING, MEDIAN_ROW, NEST_COLS, NEST_ROW, POINTS, POND_ROW, READY_TIME, RING,
  buildSummary, clearBonus, createState, flapTarget, gapBounds, hopTime, laneAt, levelParams, recommendedLineSize, setupLevel, step, supportAt, trafficAt,
  type Dir, type WaddleEvents, type WaddleInput, type WaddleState,
} from '../games/waddle/simulation.ts'

const DT = 1 / 120
const NONE: WaddleInput = { dx: 0, dy: 0 }
const UP: Dir = { x: 0, y: -1 }
const DOWN: Dir = { x: 0, y: 1 }
const LEFT: Dir = { x: -1, y: 0 }
const RIGHT: Dir = { x: 1, y: 0 }
const MID = Math.floor(COLS / 2)

function playing(seed = 1): WaddleState {
  const state = createState(createRng(seed))
  state.phase = 'play'
  return state
}

/** Empty every lane so a test controls exactly what Mama meets. */
function clearLanes(state: WaddleState): void {
  for (const lane of state.lanes) lane.things = []
}

function place(state: WaddleState, x: number, y: number): void {
  const d = state.duck
  d.x = d.fromX = x
  d.y = d.fromY = y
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

/** Mama standing on the first nest with its duckling just picked up. */
function withDuckling(): WaddleState {
  const state = playing()
  clearLanes(state)
  bridgeRiver(state)
  place(state, NEST_COLS[0], NEST_ROW + 1)
  hop(state, UP)
  return state
}

function parkCar(state: WaddleState, row: number, x: number): void {
  const lane = laneAt(state, row)
  if (!lane) throw new Error(`no lane on row ${row}`)
  lane.speed = 0
  lane.things = [{ x, len: 1, dives: false, phase: 0, look: 0 }]
}

describe('WADDLE board', () => {
  it('starts with Mama in the pond and every duckling waiting', () => {
    const state = playing()
    expect(state.duck.y).toBe(POND_ROW)
    expect(state.nests).toEqual(NEST_COLS.map(() => 'waiting'))
    expect(state.line).toEqual([])
  })

  it('every gap in every lane, including the one across the wrap, stays inside its bounds', () => {
    for (let seed = 0; seed < 20; seed++) {
      for (let level = 1; level <= 10; level++) {
        const rng = createRng(seed)
        const state = createState(rng)
        state.level = level
        setupLevel(state, rng)
        for (const lane of state.lanes) {
          const { min, max } = gapBounds(lane.kind, level)
          const things = [...lane.things].sort((a, b) => a.x - b.x)
          expect(things.length).toBeGreaterThan(0)
          things.forEach((cur, i) => {
            const next = things[(i + 1) % things.length]
            if (!next) return
            const nextX = i + 1 < things.length ? next.x : next.x + RING
            const gap = nextX - (cur.x + cur.len)
            expect(gap).toBeGreaterThanOrEqual(min - 1e-9)
            expect(gap).toBeLessThanOrEqual(max + 1e-9)
          })
        }
      }
    }
  })

  it('level 1 opens with a clear first-road gap and ignores held keys after respawn until released', () => {
    for (let seed = 0; seed < 12; seed++) {
      const state = createState(createRng(seed))
      run(state, READY_TIME + 0.02, NONE, seed)
      expect(state.phase).toBe('play')
      expect(trafficAt(state, POND_ROW - 1, MID)).toBe(false)
      expect(trafficAt(state, POND_ROW - 2, MID)).toBe(false)
    }

    const state = playing()
    clearLanes(state)
    parkCar(state, POND_ROW - 1, MID)
    hop(state, UP)
    expect(state.phase).toBe('bumped')
    run(state, BUMP_TIME + 0.4, { dx: 0, dy: -1 })
    expect(state.phase).toBe('play')
    expect(state.duck.y).toBe(POND_ROW)
    hop(state, LEFT)
    expect(state.duck.x).toBe(MID - 1)
  })

  it('levels 5+ rotate distinct park themes, hold express until level 8, and slow speed growth after level 5', () => {
    expect(levelParams(6).speed - levelParams(5).speed).toBeLessThan(levelParams(5).speed - levelParams(4).speed)
    const seen = new Set<string>()
    for (let seed = 0; seed < 16; seed++) {
      const rng = createRng(seed)
      const state = createState(rng)
      let prev = state.theme
      for (let level = 5; level <= 9; level++) {
        state.level = level
        setupLevel(state, rng)
        expect(state.theme).not.toBe('park')
        if (level < 8) expect(state.theme).not.toBe('express')
        if (level > 5) expect(state.theme).not.toBe(prev)
        prev = state.theme
        seen.add(state.theme)
        const river = state.lanes.filter((l) => l.row < MEDIAN_ROW).sort((a, b) => a.row - b.row)
        const road = state.lanes.filter((l) => l.row > MEDIAN_ROW).sort((a, b) => a.row - b.row)
        for (let i = 1; i < river.length; i++) expect(river[i]?.dir).toBe(-(river[i - 1]?.dir ?? 1))
        for (let i = 1; i < road.length; i++) expect(road[i]?.dir).toBe(-(road[i - 1]?.dir ?? 1))
      }
    }
    expect(seen.size).toBe(4)
  })
})

describe('WADDLE feedback', () => {
  it('names where and why the line broke and suggests a line size and next move', () => {
    const state = playing()
    clearLanes(state)
    place(state, MID, POND_ROW - 1)
    state.stats.delivered = 2
    state.stats.biggestFamily = 2
    state.stats.reachedNests = true
    state.line = [0, 1, 2, 3].map((i) => ({
      x: MID, y: POND_ROW - 2 - i, fromX: MID, fromY: POND_ROW - 2 - i, hop: 1, hopTime: 0.13, flying: false, nest: i, fresh: false,
    }))
    for (let i = 0; i < 4; i++) state.nests[i] = 'following'
    parkCar(state, POND_ROW - 4, MID)
    const log = run(state, 0.05)
    const info = log.find((e) => e.breakInfo)?.breakInfo
    expect(info?.ducklingPos).toBe(3)
    expect(info?.lineLength).toBe(4)
    const summary = buildSummary(state)
    expect(summary).toMatch(/#3 of 4/)
    expect(summary).toMatch(/lane/)
    expect(summary).toMatch(/grass/i)
    expect(summary).toContain(String(recommendedLineSize(state)))
  })

  it('gives zero-delivery runs a concrete next move and scaffolds clean small-line runs upward', () => {
    const early = playing()
    clearLanes(early)
    parkCar(early, POND_ROW - 1, MID)
    hop(early, UP)
    const earlyMsg = buildSummary(early)
    expect(earlyMsg).toMatch(/first road lane/)
    expect(earlyMsg).toMatch(/FLAP|gap/i)

    const clean = playing()
    clean.stats.delivered = 5
    clean.stats.biggestFamily = 1
    clean.stats.breaks = 0
    expect(recommendedLineSize(clean)).toBe(2)
    expect(buildSummary(clean)).toMatch(/2 ducklings/i)

    clean.stats.biggestFamily = 2
    expect(recommendedLineSize(clean)).toBe(3)
    expect(buildSummary(clean)).toMatch(/line of 3/i)
  })

  it('coaches on the most common cause of death and mentions lives lost on zero-break runs', () => {
    const state = playing()
    clearLanes(state)
    state.stats.delivered = 6
    state.stats.biggestFamily = 3
    state.stats.breaks = 0
    // Lose 2 lives to cars, then final 3rd life to the river.
    parkCar(state, POND_ROW - 1, MID)
    hop(state, UP)
    run(state, BUMP_TIME + 0.05)
    hop(state, UP)
    run(state, BUMP_TIME + 0.05)
    place(state, MID, MEDIAN_ROW)
    hop(state, UP)
    const summary = buildSummary(state)
    expect(summary).toMatch(/3 lives/i)
    expect(summary).toMatch(/traffic|first road lane/i)
    expect(summary).not.toMatch(/^(Steady|Strong) run/i)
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

  it('cannot hop off the board, and bumping the edge says so', () => {
    const state = playing()
    clearLanes(state)
    expect(hop(state, DOWN).some((e) => e.bonked)).toBe(true)
    expect(state.duck.y).toBe(POND_ROW)
    place(state, 0, POND_ROW)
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
    expect(state.duck.x).toBe(MID + 1)
  })

  it('a press or FLAP during the ready beat is kept for the first move', () => {
    const state = createState(createRng(1))
    clearLanes(state)
    expect(state.phase).toBe('ready')
    step(state, { dx: 0, dy: 0, turn: UP }, DT, createRng(1))
    run(state, 2)
    expect(state.duck.y).toBe(POND_ROW - 1)

    const flapped = createState(createRng(1))
    clearLanes(flapped)
    expect(flapped.phase).toBe('ready')
    step(flapped, { dx: 0, dy: 0, flap: true }, DT, createRng(1))
    run(flapped, 2)
    expect(flapped.duck.y).toBe(POND_ROW - 2)
    expect(flapped.stats.flaps).toBe(1)
  })

  it('a flap covers two squares and recharges', () => {
    const state = playing()
    clearLanes(state)
    const rng = createRng(6)
    expect(flapTarget(state)).toEqual({ x: MID, y: POND_ROW - 2 })
    const e = step(state, { dx: 0, dy: 0, flap: true }, DT, rng)
    expect(e.flapped).toBe(true)
    run(state, 0.4)
    expect(state.duck.y).toBe(POND_ROW - 2)
    expect(state.flap).toBeLessThan(1)
    expect(flapTarget(state)).toBeNull()
    run(state, FLAP_RECHARGE)
    expect(state.flap).toBe(1)
  })

  it('a flap sails over a car in the square between', () => {
    const state = playing()
    clearLanes(state)
    place(state, MID, MEDIAN_ROW + 1)
    parkCar(state, MEDIAN_ROW + 2, MID - 0.5)
    state.duck.facing = DOWN
    const rng = createRng(7)
    step(state, { dx: 0, dy: 0, flap: true }, DT, rng)
    const log = run(state, 0.5)
    expect(log.some((e) => e.bumped)).toBe(false)
    expect(state.duck.y).toBe(MEDIAN_ROW + 3)
  })

  it('a flap toward a side edge shortens to one square, as it does at the top and bottom', () => {
    const state = playing()
    clearLanes(state)
    place(state, 1, POND_ROW)
    state.duck.facing = LEFT
    expect(flapTarget(state)).toEqual({ x: 0, y: POND_ROW })
    const e = step(state, { dx: 0, dy: 0, flap: true }, DT, createRng(1))
    expect(e.flapped).toBe(true)
    run(state, 0.4)
    expect(state.duck.x).toBe(0)
  })

  it('hopping off a moving log onto the bank lands on a whole square', () => {
    const state = playing()
    clearLanes(state)
    const lane = laneAt(state, MEDIAN_ROW - 1)
    if (!lane) throw new Error('no lane')
    lane.things = [{ x: 0, len: COLS, dives: false, phase: 0, look: 0 }]
    place(state, 3.37, MEDIAN_ROW - 1)
    hop(state, DOWN)
    expect(state.duck.y).toBe(MEDIAN_ROW)
    expect(Number.isInteger(state.duck.x)).toBe(true)
    run(state, 0.5)
    expect(Number.isInteger(state.duck.x)).toBe(true)
  })
})

describe('WADDLE dangers', () => {
  it('a car bumps Mama, costs a life, and the whole line runs back to the nests', () => {
    const state = withDuckling()
    hop(state, RIGHT)
    hop(state, RIGHT)
    expect(state.line.length).toBe(2)
    clearLanes(state)
    place(state, MID, POND_ROW)
    parkCar(state, POND_ROW - 1, MID - 0.2)
    const lives = state.lives
    const log = hop(state, UP)
    const bump = log.find((e) => e.bumped)?.bumped
    expect(bump?.cause).toBe('car')
    expect(bump?.scattered.length).toBe(2)
    expect(state.lives).toBe(lives - 1)
    expect(state.nests[0]).toBe('waiting')
    expect(state.nests[1]).toBe('waiting')
    expect(state.line).toEqual([])
  })

  it('a routine bump is brief, and only the last one lingers', () => {
    expect(BUMP_TIME).toBeLessThanOrEqual(1)
    expect(FINAL_BUMP_TIME).toBeGreaterThan(BUMP_TIME)
    const state = playing()
    clearLanes(state)
    place(state, MID, MEDIAN_ROW)
    const first = hop(state, UP).find((e) => e.bumped)?.bumped
    expect(first?.final).toBe(false)
    run(state, BUMP_TIME + 0.05)
    expect(state.phase).toBe('play')
  })

  it('open water sweeps Mama away; a log carries her along', () => {
    const swept = playing()
    clearLanes(swept)
    place(swept, MID, MEDIAN_ROW)
    expect(hop(swept, UP).find((e) => e.bumped)?.bumped?.cause).toBe('rapids')

    const riding = playing()
    clearLanes(riding)
    place(riding, MID, MEDIAN_ROW)
    const lane = laneAt(riding, MEDIAN_ROW - 1)
    if (!lane) throw new Error('no lane')
    lane.things = [{ x: 2, len: 5, dives: false, phase: 0, look: 0 }]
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
    place(state, lane.dir > 0 ? COLS - 2 : 1, MEDIAN_ROW - 1)
    const log = run(state, 3)
    expect(log.some((e) => e.bumped?.cause === 'rapids')).toBe(true)
  })

  it('a diving turtle stops holding Mama up', () => {
    const state = playing()
    clearLanes(state)
    const lane = laneAt(state, 2)
    if (!lane) throw new Error('no lane')
    lane.speed = 0
    lane.things = [{ x: 3, len: 3, dives: true, phase: 0, look: 0 }]
    place(state, 4, 2)
    const log = run(state, 5)
    expect(log.some((e) => e.bumped?.cause === 'rapids')).toBe(true)
  })

  it('the run ends after the last life', () => {
    const state = playing()
    state.lives = 1
    clearLanes(state)
    place(state, MID, MEDIAN_ROW)
    expect(hop(state, UP).find((e) => e.bumped)?.bumped?.final).toBe(true)
    const log = run(state, 2)
    expect(log.some((e) => e.gameOver)).toBe(true)
    expect(state.phase).toBe('over')
  })
})

describe('WADDLE family', () => {
  it('landing on a nest adds its duckling to the line, which then follows in Mama\'s footsteps', () => {
    const state = withDuckling()
    expect(state.line.map((d) => d.nest)).toEqual([0])
    expect(state.nests[0]).toBe('following')
    // The duckling sits tight on its nest for Mama's first step, then trails her.
    hop(state, RIGHT)
    expect([state.line[0]?.x, state.line[0]?.y]).toEqual([0, NEST_ROW])
    hop(state, RIGHT)
    // Landing on the next nest puts its duckling first; the older one has stepped into Mama's last square.
    expect(state.line.map((d) => d.nest)).toEqual([1, 0])
    expect([state.line[1]?.x, state.line[1]?.y]).toEqual([1, NEST_ROW])
    hop(state, DOWN)
    // Nearest first: the new duckling right behind Mama, the older one behind it.
    expect([state.line[0]?.x, state.line[0]?.y]).toEqual([2, NEST_ROW])
    expect([state.line[1]?.x, state.line[1]?.y]).toEqual([1, NEST_ROW])
  })

  it('a car that catches a duckling sends it home to its nest, and Mama keeps her life', () => {
    const state = withDuckling()
    clearLanes(state)
    place(state, MID, POND_ROW - 2)
    const dl = state.line[0]
    if (!dl) throw new Error('no duckling')
    dl.fresh = false
    dl.x = dl.fromX = MID
    dl.y = dl.fromY = POND_ROW - 3
    hop(state, DOWN)
    expect(state.line[0]?.y).toBe(POND_ROW - 2)
    parkCar(state, POND_ROW - 2, MID)
    const lives = state.lives
    const log = run(state, 0.1)
    const lost = log.flatMap((e) => e.lost ?? [])
    expect(lost.map((l) => l.nest)).toEqual([0])
    expect(lost[0]?.cause).toBe('car')
    expect(state.lives).toBe(lives)
    expect(state.phase).toBe('play')
    expect(state.nests[0]).toBe('waiting')
    expect(state.line).toEqual([])
  })

  it('a hit breaks the line: the caught duckling and everyone behind it run home, the ones ahead stay', () => {
    const state = playing()
    clearLanes(state)
    place(state, MID, POND_ROW - 1)
    state.line = [0, 1, 2].map((i) => ({
      x: MID, y: POND_ROW - 2 - i, fromX: MID, fromY: POND_ROW - 2 - i, hop: 1, hopTime: 0.13, flying: false, nest: i, fresh: false,
    }))
    for (let i = 0; i < 3; i++) state.nests[i] = 'following'
    parkCar(state, POND_ROW - 3, MID)
    const lost = run(state, 0.05).flatMap((e) => e.lost ?? [])
    expect(lost.map((l) => [l.nest, l.hit])).toEqual([[1, true], [2, false]])
    expect(state.line.map((d) => d.nest)).toEqual([0])
    expect(state.nests).toEqual(['following', 'waiting', 'waiting', 'waiting', 'waiting'])
  })

  it('a bigger family waddles slower', () => {
    const state = playing()
    clearLanes(state)
    const alone = hopTime(state)
    state.line = [0, 1, 2].map((i) => ({
      x: MID, y: POND_ROW, fromX: MID, fromY: POND_ROW, hop: 1, hopTime: 0.13, flying: false, nest: i, fresh: false,
    }))
    expect(hopTime(state)).toBeCloseTo(alone + 3 * HOP_PER_DUCKLING)
    step(state, { dx: 0, dy: 0, turn: UP }, DT, createRng(1))
    expect(state.duck.hopTime).toBeCloseTo(alone + 3 * HOP_PER_DUCKLING)
  })

  it('in the pond the line waddles in after Mama and pays the square of the family size', () => {
    for (const n of [1, 2, 3, 5]) {
      const state = playing()
      clearLanes(state)
      place(state, MID, POND_ROW - 1)
      state.line = Array.from({ length: n }, (_, i) => ({
        x: MID, y: POND_ROW - 2 - i, fromX: MID, fromY: POND_ROW - 2 - i, hop: 1, hopTime: 0.13, flying: false, nest: i, fresh: false,
      }))
      for (let i = 0; i < n; i++) state.nests[i] = 'following'
      const log = [...hop(state, DOWN), ...run(state, 2)]
      const arrivals = log.flatMap((e) => e.arrived ?? [])
      expect(arrivals.map((a) => a.count)).toEqual(Array.from({ length: n }, (_, i) => i + 1))
      const delivered = log.filter((e) => e.delivered)
      expect(delivered.length).toBe(1)
      expect(delivered[0]?.delivered?.points).toBe(POINTS.delivery * n * n)
      expect(state.nests.filter((s) => s === 'home').length).toBe(n)
    }
  })

  it('a duckling lost on the way leaves the trip paying only for those who made it', () => {
    const state = playing()
    clearLanes(state)
    place(state, MID, POND_ROW - 1)
    state.line = [0, 1, 2].map((i) => ({
      x: MID, y: POND_ROW - 2 - i, fromX: MID, fromY: POND_ROW - 2 - i, hop: 1, hopTime: 0.13, flying: false, nest: i, fresh: false,
    }))
    for (let i = 0; i < 3; i++) state.nests[i] = 'following'
    // The last duckling will have to cross this car's lane.
    const lane = laneAt(state, POND_ROW - 3)
    if (!lane) throw new Error('no lane')
    lane.speed = 0
    lane.things = [{ x: MID + 0.6, len: 1, dives: false, phase: 0, look: 0 }]
    const log = [...hop(state, DOWN), ...run(state, 2)]
    expect(log.flatMap((e) => e.lost ?? []).length).toBeGreaterThanOrEqual(1)
    const paid = log.find((e) => e.delivered)?.delivered
    expect(paid?.count).toBeLessThan(3)
    expect(paid?.points).toBe(POINTS.delivery * (paid?.count ?? 0) ** 2)
  })

  it('a bump in the same moment the last duckling gets home still clears the level', () => {
    const state = playing()
    clearLanes(state)
    place(state, MID, POND_ROW)
    state.duck.facing = UP
    state.nests = ['following', 'home', 'home', 'home', 'home']
    state.line = [{ x: MID, y: POND_ROW - 1, fromX: MID, fromY: POND_ROW - 1, hop: 1, hopTime: 0.13, flying: false, nest: 0, fresh: false }]
    parkCar(state, POND_ROW - 2, MID)
    const rng = createRng(2)
    const log = [step(state, { dx: 0, dy: 0, flap: true }, DT, rng), ...run(state, 0.5)]
    expect(log.some((e) => e.levelClear)).toBe(true)
    expect(log.some((e) => e.bumped)).toBe(false)
    expect(state.phase).toBe('clear')
  })

  it('walking back out of the pond pays the trip so far; stragglers start a new one', () => {
    const state = playing()
    clearLanes(state)
    place(state, MID, POND_ROW)
    state.line = [0, 1, 2].map((i) => ({
      x: MID, y: POND_ROW - 1 - i, fromX: MID, fromY: POND_ROW - 1 - i, hop: 1, hopTime: 0.13, flying: false, nest: i, fresh: false,
    }))
    for (let i = 0; i < 3; i++) state.nests[i] = 'following'
    const rng = createRng(3)
    let arrived = 0
    for (let i = 0; i < 200 && arrived === 0; i++) arrived += step(state, NONE, DT, rng).arrived?.length ?? 0
    const log = [...hop(state, UP), ...run(state, 0.3)]
    const paid = log.find((e) => e.delivered)?.delivered
    expect(paid).toBeDefined()
    expect(paid?.count).toBeLessThan(3)
    expect(paid?.points).toBe(POINTS.delivery * (paid?.count ?? 0) ** 2)
    expect(state.trip).toBe(0)
    expect(state.line.length).toBe(3 - (paid?.count ?? 0))
    // Walking on up through the stragglers never stacks two of them on one square.
    for (let i = 0; i < 4; i++) {
      hop(state, UP)
      const squares = state.line.map((d) => `${d.x},${d.y}`)
      expect(new Set(squares).size).toBe(squares.length)
    }
  })

  it('getting everyone home clears the level, and the next one is faster', () => {
    const state = playing()
    clearLanes(state)
    place(state, MID, POND_ROW - 1)
    state.nests = state.nests.map(() => 'home')
    state.nests[0] = 'following'
    state.line = [{ x: MID, y: POND_ROW - 2, fromX: MID, fromY: POND_ROW - 2, hop: 1, hopTime: 0.13, flying: false, nest: 0, fresh: false }]
    const log = [...hop(state, DOWN), ...run(state, 1)]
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
    state.levelBreaks = 2
    expect(clearBonus(state)).toBe(POINTS.clearStart - 50 * POINTS.clearDrainPerSecond - 2 * POINTS.clearBreakPenalty)
    state.levelBreaks = 0
    state.levelTime = 1e6
    expect(clearBonus(state)).toBe(POINTS.clearFloor)
    // Losses still cost at the floor, down to nothing.
    state.levelBreaks = 1
    expect(clearBonus(state)).toBe(Math.max(0, POINTS.clearFloor - POINTS.clearBreakPenalty))
    state.levelBreaks = 10
    expect(clearBonus(state)).toBe(0)
  })

  it('a break in the line costs clear bonus once, however many ducklings ran home', () => {
    const state = playing()
    clearLanes(state)
    place(state, MID, POND_ROW - 1)
    state.line = [0, 1].map((i) => ({
      x: MID, y: POND_ROW - 2 - i, fromX: MID, fromY: POND_ROW - 2 - i, hop: 1, hopTime: 0.13, flying: false, nest: i, fresh: false,
    }))
    state.nests[0] = state.nests[1] = 'following'
    const before = clearBonus(state)
    parkCar(state, POND_ROW - 2, MID)
    run(state, 0.02)
    expect(state.stats.lost).toBe(2)
    expect(state.levelBreaks).toBe(1)
    expect(clearBonus(state)).toBe(before - POINTS.clearBreakPenalty)
  })

  it('extra lives come at 25,000 and then each time the score doubles', () => {
    const state = playing()
    clearLanes(state)
    place(state, MID, POND_ROW - 1)
    state.lives = 1
    state.score = FIRST_EXTRA_LIFE - 100
    state.line = [{ x: MID, y: POND_ROW - 2, fromX: MID, fromY: POND_ROW - 2, hop: 1, hopTime: 0.13, flying: false, nest: 0, fresh: false }]
    state.nests[0] = 'following'
    const log = [...hop(state, DOWN), ...run(state, 1)]
    expect(log.some((e) => e.extraLife)).toBe(true)
    expect(state.lives).toBe(2)
    expect(state.nextExtraLife).toBe(FIRST_EXTRA_LIFE * 2)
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
 * A lookahead bot. Whenever Mama is standing still it tries every move in a
 * copy of the game, throws away the ones that get her bumped in the next half
 * second, and takes the one that gets closest to where she is going — with a
 * penalty for each duckling the move would cost.
 *
 * It fetches up to `family` ducklings per trip, then heads home.
 */
const BOT_DT = 1 / 60
const LOOK_DT = BOT_DT

/** untilClear stops at the first cleared level; otherwise the bot plays on through levels for seconds. */
function playBot(seed: number, family: number, level = 1, seconds = 240, untilClear = true, look = 36, lossPenalty = 4) {
  const rng = createRng(seed)
  const state = createState(rng)
  state.level = level
  setupLevel(state, rng)
  let fetching = true
  let cleared = false
  let cooldown = 0
  for (let i = 0; i < seconds / BOT_DT && state.phase !== 'over' && !(cleared && untilClear); i++) {
    let input = NONE
    const waiting = state.nests.map((s, n) => (s === 'waiting' ? n : -1)).filter((n) => n >= 0)
    if (fetching && (state.line.length >= family || waiting.length === 0)) fetching = false
    if (!fetching && state.line.length === 0 && waiting.length > 0) fetching = true
    if (state.phase === 'play' && state.duck.hop >= 1 && cooldown <= 0) {
      input = botMove(state, fetching, waiting, look, lossPenalty)
      cooldown = input.turn ? 0 : 3
    }
    cooldown -= 1
    const e = step(state, input, BOT_DT, rng)
    if (e.levelClear) cleared = true
  }
  return { cleared, time: state.levelTime, score: state.score, lost: state.stats.lost, bumps: state.stats.bumps, delivered: state.stats.delivered }
}

function botMove(state: WaddleState, fetching: boolean, waiting: number[], look: number, lossPenalty: number): WaddleInput {
  const d = state.duck
  // Cross the river away from the edges, where logs carry you off; walk the safe bank to the nest.
  const inland = (x: number) => Math.max(2, Math.min(COLS - 3, x))
  let tx = inland(Math.round(d.x))
  let ty = POND_ROW
  if (fetching && waiting.length > 0) {
    ty = NEST_ROW
    const nest = waiting.map((n) => NEST_COLS[n] ?? 0).sort((a, b) => Math.abs(a - d.x) - Math.abs(b - d.x))[0] ?? tx
    tx = d.y === NEST_ROW ? nest : inland(nest)
  }
  const options: (Dir | null)[] = [UP, DOWN, LEFT, RIGHT, null]
  let best: Dir | null = null
  let bestCost = Infinity
  for (const dir of options) {
    const copy = structuredClone(state)
    const rng = createRng(1)
    let bumped = false
    step(copy, { dx: 0, dy: 0, turn: dir }, LOOK_DT, rng)
    for (let i = 0; i < look && !bumped; i++) bumped = step(copy, NONE, LOOK_DT, rng).bumped !== undefined || copy.phase === 'bumped'
    if (bumped) continue
    const lost = copy.stats.lost - state.stats.lost
    const cost = Math.abs(copy.duck.y - ty) * 3 + Math.abs(copy.duck.x - tx) + (dir === null ? 0.5 : 0) + lost * lossPenalty
    if (cost < bestCost) {
      bestCost = cost
      best = dir
    }
  }
  return { dx: 0, dy: 0, turn: best }
}

describe('WADDLE playability', () => {
  it('a cautious bot gets the whole family home on level 1 on most seeds', () => {
    const results = Array.from({ length: 20 }, (_, seed) => playBot(seed, 2))
    expect(results.filter((r) => r.cleared).length).toBeGreaterThanOrEqual(14)
  })

  it('no family size dominates: a careful bot scores most with a middling line, and skilled play beats random/rushing', () => {
    // A careful player looks well ahead and hates losing ducklings.
    const seeds = Array.from({ length: 6 }, (_, seed) => seed)
    const session = (family: number) => seeds.map((s) => playBot(s, family, 1, 150, false, 80, 25))
    const total = (rs: ReturnType<typeof playBot>[], k: 'score' | 'lost') => rs.reduce((a, r) => a + r[k], 0)
    const [two, three, five] = [session(2), session(3), session(5)]
    // Longer lines pay more per trip, so three beats two...
    expect(total(three, 'score')).toBeGreaterThan(total(two, 'score'))
    // ...but the full line loses far more ducklings, and each one costs clear bonus, so it scores less than three.
    expect(total(five, 'lost')).toBeGreaterThan(total(three, 'lost') * 3)
    expect(total(three, 'score')).toBeGreaterThan(total(five, 'score'))

    // Random and blind-rushing inputs score near zero compared to skilled play,
    // while Level 1 is gentle enough that a rushing child reaches the middle grass most runs.
    const randomScores = seeds.map((seed) => {
      const rng = createRng(seed)
      const moveRng = createRng(seed + 100)
      const state = createState(rng)
      for (let i = 0; i < 60 * 60 && state.phase !== 'over'; i++) {
        const turn = i % 15 === 0 ? ([UP, DOWN, LEFT, RIGHT][moveRng.int(0, 3)] ?? UP) : null
        step(state, { dx: 0, dy: 0, turn }, BOT_DT, rng)
      }
      return state.score
    })
    let rusherReachedMedian = 0
    const rusherScores = seeds.map((seed) => {
      const rng = createRng(seed)
      const state = createState(rng)
      let minY = POND_ROW
      for (let i = 0; i < 60 * 60 && state.phase !== 'over'; i++) {
        const turn = i % 21 === 0 ? UP : null
        step(state, { dx: 0, dy: 0, turn }, BOT_DT, rng)
        if (state.duck.y < minY) minY = state.duck.y
      }
      if (minY <= MEDIAN_ROW) rusherReachedMedian += 1
      return state.score
    })
    const randomTotal = randomScores.reduce((a, b) => a + b, 0)
    const rusherTotal = rusherScores.reduce((a, b) => a + b, 0)
    expect(rusherReachedMedian).toBeGreaterThanOrEqual(4)
    expect(total(three, 'score')).toBeGreaterThan(randomTotal * 5 + 5000)
    expect(total(three, 'score')).toBeGreaterThan(rusherTotal * 5 + 5000)
  })

  it('at human reaction delay (250 ms), a line of 3 clearly outscores playing 1 at a time', () => {
    const delay = 15 // 250 ms at 60 Hz
    const playDelayed = (seed: number, family: number) => {
      const rng = createRng(seed)
      const state = createState(rng)
      let fetching = true
      let cooldown = 0
      const pending: { at: number; dir: Dir }[] = []
      for (let i = 0; i < 240 / BOT_DT && state.phase !== 'over'; i++) {
        const waiting = state.nests.map((s, n) => (s === 'waiting' ? n : -1)).filter((n) => n >= 0)
        if (fetching && (state.line.length >= family || waiting.length === 0)) fetching = false
        if (!fetching && state.line.length === 0 && state.trip === 0 && waiting.length > 0) fetching = true
        if (state.phase === 'play' && state.duck.hop >= 1 && cooldown <= 0 && pending.length === 0) {
          const d = state.duck
          const inland = (x: number) => Math.max(2, Math.min(COLS - 3, x))
          let tx = inland(Math.round(d.x))
          let ty = POND_ROW
          if (fetching && waiting.length > 0) {
            ty = NEST_ROW
            const nest = waiting.map((n) => NEST_COLS[n] ?? 0).sort((a, b) => Math.abs(a - d.x) - Math.abs(b - d.x))[0] ?? tx
            tx = d.y === NEST_ROW ? nest : inland(nest)
          }
          let best: Dir | null = null
          let bestCost = Infinity
          for (const dir of [UP, DOWN, LEFT, RIGHT, null]) {
            const copy = structuredClone(state)
            const simRng = createRng(1)
            let bumped = false
            for (let k = 0; k < delay && !bumped; k++) bumped = step(copy, NONE, LOOK_DT, simRng).bumped !== undefined
            if (!bumped) bumped = step(copy, { dx: 0, dy: 0, turn: dir }, LOOK_DT, simRng).bumped !== undefined
            for (let k = 0; k < 60 && !bumped; k++) bumped = step(copy, NONE, LOOK_DT, simRng).bumped !== undefined || copy.phase === 'bumped'
            if (bumped) continue
            const lost = copy.stats.lost - state.stats.lost
            const cost = Math.abs(copy.duck.y - ty) * 3 + Math.abs(copy.duck.x - tx) + (dir === null ? 0.5 : 0) + lost * 25
            if (cost < bestCost) {
              bestCost = cost
              best = dir
            }
          }
          if (best) {
            pending.push({ at: i + delay, dir: best })
            cooldown = delay + 2
          } else {
            cooldown = 3
          }
        }
        cooldown -= 1
        const turn = pending[0] && pending[0].at <= i ? (pending.shift()?.dir ?? null) : null
        step(state, { dx: 0, dy: 0, turn }, BOT_DT, rng)
      }
      return state.score
    }
    const seeds = [1, 2, 3, 4, 5, 6]
    const one = seeds.reduce((a, s) => a + playDelayed(s, 1), 0)
    const three = seeds.reduce((a, s) => a + playDelayed(s, 3), 0)
    expect(three).toBeGreaterThan(one * 1.35)
  })
})
