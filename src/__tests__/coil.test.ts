import { describe, it, expect } from 'vitest'
import { createRng } from '../lib/prng.ts'
import {
  GRACE_SECONDS,
  GRID_H,
  GRID_W,
  HOT_MIN_DISTANCE,
  HOT_POINTS,
  MAX_PHASE_CHARGES,
  MAX_SPEED,
  PHASE_DURATION,
  SAFE_POINTS,
  SPRINT_SECONDS,
  BASE_SPEED,
  createState,
  currentSpeed,
  enclosureScore,
  fuseSlack,
  GAIN_CAP,
  moveProgress,
  queueTurn,
  spawnPair,
  step,
  timeRemaining,
  type CoilInput,
  type CoilState,
} from '../games/coil/simulation.ts'

const DT = 1 / 120
const NEUTRAL: CoilInput = { dx: 0, dy: 0, phase: false }

function run(state: CoilState, seconds: number, input: CoilInput = NEUTRAL, seed = 1) {
  const rng = createRng(seed)
  const events = []
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    events.push(step(state, input, DT, rng))
  }
  return events
}

/** A started state with no pickups in the way. */
function started(seed = 1, mode: 'endless' | 'sprint' = 'endless'): CoilState {
  const state = createState(createRng(seed), mode)
  state.pickups = []
  queueTurn(state, 0, -1)
  return state
}

/** Teleport a pickup onto the cell the head is about to enter. */
function placePickupInFront(state: CoilState, kind: 'hot' | 'safe') {
  const head = state.snake[0]!
  state.pickups = [{ x: head.x + state.direction.x, y: head.y + state.direction.y, kind }]
}

/** Step until the next move happens. */
function untilMove(state: CoilState, rng = createRng(1)) {
  for (let i = 0; i < 240; i++) {
    const events = step(state, NEUTRAL, DT, rng)
    if (events.moved || events.died || events.stalled) return events
  }
  return {}
}

/** Lay a straight snake heading `dir`, head at `head`. */
function lay(state: CoilState, head: { x: number; y: number }, dir: { x: number; y: number }, length = 3) {
  state.snake = Array.from({ length }, (_, i) => ({ x: head.x - dir.x * i, y: head.y - dir.y * i }))
  state.direction = dir
  state.turns = []
}

describe('COIL simulation', () => {
  describe('opening', () => {
    it('waits for the first input instead of driving into a wall', () => {
      const state = createState(createRng(1))
      const before = JSON.stringify(state.snake)
      run(state, 3)
      expect(state.alive).toBe(true)
      expect(state.started).toBe(false)
      expect(state.elapsed).toBe(0)
      expect(JSON.stringify(state.snake)).toBe(before)
    })

    it('starts on the first direction and moves that way', () => {
      const state = createState(createRng(1))
      state.pickups = []
      const head = { ...state.snake[0]! }
      const events = step(state, { dx: 1, dy: 0, phase: false }, DT, createRng(1))
      expect(events.started).toBe(true)
      // The head is drawn where it stands until it has actually moved — no jump back onto the neck.
      expect(moveProgress(state)).toBe(1)
      untilMove(state)
      expect(state.snake[0]).toEqual({ x: head.x + 1, y: head.y })
      expect(moveProgress(state)).toBeLessThan(0.1)
    })

    it('turns the snake around when the first input points backwards', () => {
      const state = createState(createRng(1))
      state.pickups = []
      const tail = { ...state.snake[state.snake.length - 1]! }
      queueTurn(state, 0, 1)
      untilMove(state)
      expect(state.snake[0]).toEqual({ x: tail.x, y: tail.y + 1 })
      expect(state.alive).toBe(true)
    })

    it('holds the sprint clock until the first move', () => {
      const state = createState(createRng(2), 'sprint')
      run(state, 5)
      expect(timeRemaining(state)).toBeCloseTo(SPRINT_SECONDS, 5)
    })
  })

  it('is deterministic for the same seed and inputs', () => {
    const play = () => {
      const state = createState(createRng(2024))
      run(state, 3, { dx: 1, dy: 0, phase: false }, 2024)
      return { snake: state.snake, score: state.score, pot: state.pot, pickups: state.pickups, alive: state.alive }
    }
    expect(play()).toEqual(play())
  })

  describe('turning', () => {
    it('keeps a quick double turn instead of dropping the second', () => {
      const state = started(3)
      lay(state, { x: 7, y: 12 }, { x: 0, y: -1 })
      state.moveTimer = 0
      // Both pressed inside one move interval.
      expect(queueTurn(state, -1, 0)).toBe(true)
      expect(queueTurn(state, 0, 1)).toBe(true)
      untilMove(state)
      expect(state.snake[0]).toEqual({ x: 6, y: 12 })
      untilMove(state)
      expect(state.snake[0]).toEqual({ x: 6, y: 13 })
    })

    it('refuses a reversal, including one planned through the queue', () => {
      const state = started(4)
      lay(state, { x: 7, y: 12 }, { x: 0, y: -1 })
      expect(queueTurn(state, 0, 1)).toBe(false)
      expect(queueTurn(state, 1, 0)).toBe(true)
      expect(queueTurn(state, -1, 0)).toBe(false)
      expect(queueTurn(state, 1, 0)).toBe(false)
    })
  })

  describe('walls and the grace beat', () => {
    it('holds at the wall for the grace beat, then dies of the wall', () => {
      const state = started(5)
      lay(state, { x: 7, y: 0 }, { x: 0, y: -1 })
      const rng = createRng(1)
      expect(untilMove(state, rng).stalled).toBe(true)
      expect(state.alive).toBe(true)
      run(state, GRACE_SECONDS * 0.8)
      expect(state.alive).toBe(true)
      run(state, GRACE_SECONDS * 0.5)
      expect(state.alive).toBe(false)
      expect(state.cause).toBe('wall')
    })

    it('drops a queued turn that a stall has turned into a fold back into the neck', () => {
      const state = started(17)
      lay(state, { x: 0, y: 8 }, { x: 0, y: -1 })
      state.moveTimer = 0
      // Left runs into the wall; down was only legal had left actually happened.
      queueTurn(state, -1, 0)
      queueTurn(state, 0, 1)
      expect(untilMove(state).stalled).toBe(true)
      // The rescue lands immediately, even with the stale turn still queued.
      expect(queueTurn(state, 0, -1)).toBe(true)
      step(state, NEUTRAL, DT, createRng(1))
      expect(state.alive).toBe(true)
      expect(state.snake[0]).toEqual({ x: 0, y: 7 })
    })

    it('a turn made during the grace beat saves the run', () => {
      const state = started(6)
      lay(state, { x: 7, y: 0 }, { x: 0, y: -1 })
      untilMove(state)
      expect(state.stalled).toBe(true)
      run(state, GRACE_SECONDS * 0.5)
      queueTurn(state, 1, 0)
      step(state, NEUTRAL, DT, createRng(1))
      expect(state.alive).toBe(true)
      expect(state.stalled).toBe(false)
      expect(state.snake[0]).toEqual({ x: 8, y: 0 })
    })

    it('biting your own body ends the run as self', () => {
      const state = started(7)
      state.snake = [
        { x: 5, y: 5 }, { x: 5, y: 6 }, { x: 6, y: 6 }, { x: 6, y: 5 }, { x: 6, y: 4 }, { x: 5, y: 4 }, { x: 4, y: 4 },
      ]
      state.direction = { x: 0, y: -1 }
      run(state, 1)
      expect(state.alive).toBe(false)
      expect(state.cause).toBe('self')
    })
  })

  describe('the pot', () => {
    it('hot pickups feed the pot by 50 × chain, grow by 2 and refund PHASE, but bank nothing', () => {
      const state = started(8)
      state.phaseCharges = 0
      for (let chain = 1; chain <= 3; chain++) {
        placePickupInFront(state, 'hot')
        const events = untilMove(state)
        expect(events.ate).toBe('hot')
        expect(events.potGain).toBe(HOT_POINTS * chain)
      }
      expect(state.pot).toBe(50 + 100 + 150)
      expect(state.combo).toBe(3)
      expect(state.score).toBe(0)
      expect(state.phaseCharges).toBe(MAX_PHASE_CHARGES)
      expect(state.growth).toBeGreaterThan(0)
    })

    it('past the gain cap, each ember pays the same', () => {
      const state = started(18)
      state.combo = GAIN_CAP + 3
      state.pot = 1000
      state.fuse = 10
      placePickupInFront(state, 'hot')
      expect(untilMove(state).potGain).toBe(HOT_POINTS * GAIN_CAP)
    })

    it('a safe pickup banks the pot plus its own points and cools you down', () => {
      const state = started(9)
      state.pot = 600
      state.fuse = 10
      state.combo = 4
      placePickupInFront(state, 'safe')
      const events = untilMove(state)
      expect(events.banked).toBe(600 + SAFE_POINTS)
      expect(state.score).toBe(600 + SAFE_POINTS)
      expect(state.pot).toBe(0)
      expect(state.fuse).toBe(0)
      expect(state.combo).toBe(0)
      expect(state.bestBank).toBe(600)
      expect(state.banks).toBe(1)
      expect(currentSpeed(state)).toBe(BASE_SPEED)
    })

    it('a crash loses whatever is riding', () => {
      const state = started(10)
      state.score = 120
      state.pot = 450
      state.fuse = 10
      lay(state, { x: 0, y: 5 }, { x: -1, y: 0 })
      run(state, 1)
      expect(state.alive).toBe(false)
      expect(state.score).toBe(120)
      expect(state.lostPot).toBe(450)
    })

    it('the sprint whistle forfeits whatever is still riding', () => {
      const state = started(11, 'sprint')
      state.score = 200
      state.pot = 300
      state.fuse = 10
      state.elapsed = SPRINT_SECONDS - DT / 2
      const events = step(state, NEUTRAL, DT, createRng(1))
      expect(events.died).toBe('timeup')
      expect(state.score).toBe(200)
      expect(state.lostPot).toBe(300)
    })
  })

  describe('the fuse', () => {
    it('an ember lights the fuse with the path to the farther pickup plus the slack', () => {
      const state = started(19)
      placePickupInFront(state, 'hot')
      untilMove(state)
      expect(state.pot).toBeGreaterThan(0)
      const head = state.snake[0]!
      // Path length is never shorter than Manhattan distance, so this is a floor.
      const farthest = Math.max(...state.pickups.map((p) => Math.abs(p.x - head.x) + Math.abs(p.y - head.y)))
      expect(state.fuseMax).toBeGreaterThanOrEqual(farthest / currentSpeed(state) + fuseSlack(1) - 1e-9)
      expect(state.fuse).toBeCloseTo(state.fuseMax, 5)
    })

    it('the slack shrinks with the chain but never vanishes', () => {
      expect(fuseSlack(1)).toBeGreaterThan(fuseSlack(4))
      expect(fuseSlack(4)).toBeGreaterThan(fuseSlack(8))
      expect(fuseSlack(100)).toBeGreaterThan(0)
    })

    it('burning out fizzles the pot and the chain, but the run goes on', () => {
      const state = started(20)
      lay(state, { x: 7, y: 20 }, { x: 0, y: -1 })
      state.pot = 350
      state.combo = 3
      state.fuse = 0.05
      state.fuseMax = 2
      const events = run(state, 0.1)
      expect(events.some((e) => e.fizzled === 350)).toBe(true)
      expect(state.alive).toBe(true)
      expect(state.pot).toBe(0)
      expect(state.combo).toBe(0)
      expect(state.score).toBe(0)
      expect(state.fizzledPoints).toBe(350)
    })

    it('does not burn while nothing is riding', () => {
      const state = started(21)
      lay(state, { x: 7, y: 20 }, { x: 0, y: -1 })
      const events = run(state, 1)
      expect(events.some((e) => e.fizzled !== undefined)).toBe(false)
    })
  })

  describe('spawning', () => {
    it('always offers one hot and one safe pickup, off the snake and on the board', () => {
      for (let seed = 0; seed < 40; seed++) {
        const state = createState(createRng(seed))
        expect(state.pickups.map((p) => p.kind).sort()).toEqual(['hot', 'safe'])
        const occupied = new Set(state.snake.map((c) => `${c.x},${c.y}`))
        for (const p of state.pickups) {
          expect(occupied.has(`${p.x},${p.y}`)).toBe(false)
          expect(p.x >= 0 && p.y >= 0 && p.x < GRID_W && p.y < GRID_H).toBe(true)
        }
      }
    })

    it('makes the opening a real choice: hot is farther and tighter, safe is near and open', () => {
      for (let seed = 0; seed < 80; seed++) {
        const state = createState(createRng(seed))
        const head = state.snake[0]!
        const hot = state.pickups.find((p) => p.kind === 'hot')!
        const safe = state.pickups.find((p) => p.kind === 'safe')!
        const dist = (p: { x: number; y: number }) => Math.abs(p.x - head.x) + Math.abs(p.y - head.y)
        const occupied = new Set(state.snake.map((c) => `${c.x},${c.y}`))
        expect(dist(hot)).toBeGreaterThanOrEqual(HOT_MIN_DISTANCE)
        expect(enclosureScore(hot.x, hot.y, occupied)).toBeGreaterThan(enclosureScore(safe.x, safe.y, occupied))
        // Never anywhere on the line straight ahead of the waiting snake, so it is never banked by accident.
        expect(safe.x === head.x && safe.y < head.y).toBe(false)
      }
    })

    it('never feeds an ember to a snake riding the wall, or straight ahead of it', () => {
      for (let seed = 0; seed < 60; seed++) {
        const state = createState(createRng(seed))
        // Heading down the left wall.
        lay(state, { x: 0, y: 10 }, { x: 0, y: 1 }, 5)
        const hot = spawnPair(state, createRng(seed)).find((p) => p.kind === 'hot')!
        expect(hot.x).not.toBe(0)
      }
      for (let seed = 0; seed < 60; seed++) {
        const state = createState(createRng(seed))
        lay(state, { x: 7, y: 12 }, { x: 1, y: 0 }, 4)
        const hot = spawnPair(state, createRng(seed)).find((p) => p.kind === 'hot')!
        expect(hot.y === 12 && hot.x > 7).toBe(false)
      }
    })

    it('offers only a pearl when a single reachable cell is left', () => {
      const state = createState(createRng(1))
      // Head boxed into the corner with one free cell beside it.
      state.snake = [{ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }, { x: 2, y: 0 }, { x: 10, y: 10 }]
      expect(spawnPair(state, createRng(3))).toEqual([{ x: 1, y: 0, kind: 'safe' }])
    })

    it('never hides a pickup where the snake cannot reach it', () => {
      const state = createState(createRng(1))
      // A sealed ring around (2..4, 2..4) — the most enclosed cells on the board.
      const ring = []
      for (let i = 1; i <= 5; i++) {
        ring.push({ x: i, y: 1 }, { x: i, y: 5 })
        if (i > 1 && i < 5) ring.push({ x: 1, y: i }, { x: 5, y: i })
      }
      state.snake = [{ x: 10, y: 15 }, ...ring, { x: 12, y: 20 }]
      for (let seed = 0; seed < 60; seed++) {
        for (const p of spawnPair(state, createRng(seed))) {
          const sealed = p.x >= 2 && p.x <= 4 && p.y >= 2 && p.y <= 4
          expect(sealed).toBe(false)
        }
      }
    })
  })

  describe('phase', () => {
    it('is spent on use', () => {
      const state = started(12)
      state.phaseCharges = 1
      const events = step(state, { dx: 0, dy: 0, phase: true }, DT, createRng(1))
      expect(events.phased).toBe(true)
      expect(state.phaseCharges).toBe(0)
      expect(state.phaseTimer).toBeCloseTo(PHASE_DURATION, 5)
    })

    it('cannot be used without a charge, and says so', () => {
      const state = started(13)
      state.phaseCharges = 0
      const events = step(state, { dx: 0, dy: 0, phase: true }, DT, createRng(1))
      expect(events.phased).toBeUndefined()
      expect(events.phaseDud).toBe(true)
      expect(state.phaseTimer).toBe(0)
    })

    it('carries the head through its own body', () => {
      const state = started(14)
      state.snake = [
        { x: 5, y: 5 }, { x: 5, y: 6 }, { x: 6, y: 6 }, { x: 6, y: 5 }, { x: 6, y: 4 }, { x: 5, y: 4 }, { x: 4, y: 4 },
      ]
      state.direction = { x: 0, y: -1 }
      state.phaseCharges = 1
      step(state, { dx: 0, dy: 0, phase: true }, DT, createRng(1))
      run(state, 0.4)
      expect(state.alive).toBe(true)
      expect(state.snake[0]!.y).toBeLessThan(4)
    })
  })

  it('speeds up with the chain and caps out', () => {
    const state = createState(createRng(15))
    expect(currentSpeed(state)).toBe(BASE_SPEED)
    state.combo = 4
    expect(currentSpeed(state)).toBeGreaterThan(BASE_SPEED)
    state.combo = 1000
    expect(currentSpeed(state)).toBe(MAX_SPEED)
  })

  it('does not advance once the run is over', () => {
    const state = started(16)
    lay(state, { x: 0, y: 5 }, { x: -1, y: 0 })
    run(state, 1)
    expect(state.alive).toBe(false)
    const frozen = JSON.stringify(state)
    run(state, 2, { dx: 1, dy: 0, phase: true })
    expect(JSON.stringify(state)).toBe(frozen)
  })
})
