import { describe, it, expect } from 'vitest'
import { createRng } from '../lib/prng.ts'
import {
  CAPTURE_CELLS, CLAIMED, COLS, FIELD_SPEED, INTERIOR, MAX_QIX_SPEED, OPEN, ROWS, TRAIL,
  POINTS, SPARX_SAFE_STEPS, claimedPercent, clearBonus, coastDistances, createState, cutPoints,
  findOpenRegions, index, isWalkable, levelParams, previewCut, qixLineDistance, setupLevel, step,
  type CleaveEvents, type CleaveInput, type CleaveState,
} from '../games/cleave/simulation.ts'
import { deathSummary } from '../games/cleave/index.ts'

const DT = 1 / 120
const NONE: CleaveInput = { dx: 0, dy: 0, surge: false }

function readyState(seed = 1): CleaveState {
  const rng = createRng(seed)
  const state = createState(rng)
  state.phase = 'play'
  return state
}

/** Flatten coral outcrops for synthetic exact-area geometry tests. */
function openRectangle(state: CleaveState): CleaveState {
  for (let y = 1; y < ROWS - 1; y++) {
    for (let x = 1; x < COLS - 1; x++) {
      const c = index(x, y)
      state.grid[c] = OPEN
      state.rock[c] = 0
    }
  }
  state.openStart = INTERIOR
  return state
}

/** Park every Qix somewhere harmless so a test controls exactly what happens. */
function parkQix(state: CleaveState, x = COLS - 6, y = 6): void {
  for (const q of state.qix) {
    q.x = x + 0.5
    q.y = y + 0.5
    q.speed = 0
  }
}

/** Hold one direction until the player has moved `cells` cells. */
function drive(state: CleaveState, dx: number, dy: number, cells: number, seed = 9): CleaveEvents[] {
  const rng = createRng(seed)
  const log: CleaveEvents[] = []
  let moved = 0
  for (let i = 0; i < 20_000 && moved < cells && state.phase === 'play'; i++) {
    const events = step(state, { dx, dy, turn: { x: dx, y: dy }, surge: false }, DT, rng)
    if (events.moved || events.died) moved += 1
    log.push(events)
  }
  return log
}

describe('CLEAVE board', () => {
  it('starts with border ring plus connected coral outcrops and 0% player-claimed', () => {
    const shapes = new Set<string>()
    for (let seed = 0; seed < 12; seed++) {
      const rng = createRng(seed + 10)
      const state = createState(rng)
      shapes.add(state.reefShape)
      let open = 0
      let rocks = 0
      for (let y = 0; y < ROWS; y++) {
        for (let x = 0; x < COLS; x++) {
          const border = x === 0 || y === 0 || x === COLS - 1 || y === ROWS - 1
          const c = index(x, y)
          if (border) {
            expect(state.grid[c]).toBe(CLAIMED)
          } else if (state.rock[c] === 1) {
            expect(state.grid[c]).toBe(CLAIMED)
            rocks += 1
          } else {
            expect(state.grid[c]).toBe(OPEN)
            open += 1
          }
        }
      }
      expect(rocks).toBeGreaterThan(0)
      expect(open).toBe(state.openStart)
      expect(claimedPercent(state)).toBe(0)
      // Open water stays one connected lagoon and every coast cell is reachable.
      expect(findOpenRegions(state.grid).cells.length).toBe(1)

      state.level = (seed % 5) + 1
      setupLevel(state, rng)
      shapes.add(state.reefShape)
    }
    expect(shapes.size).toBeGreaterThanOrEqual(4)
  })

  it('caps alerted jellyfish speed strictly below boat field speed on every reef', () => {
    expect(MAX_QIX_SPEED).toBeLessThan(FIELD_SPEED)
    for (let lv = 1; lv <= 10; lv++) {
      const p = levelParams(lv)
      expect(p.qixSpeed).toBeLessThan(FIELD_SPEED)
      expect(Math.min(MAX_QIX_SPEED, p.qixSpeed * 1.38)).toBeLessThan(FIELD_SPEED)
    }
  })

  it('places every Qix and gem in the open field', () => {
    for (let seed = 0; seed < 20; seed++) {
      const state = readyState(seed)
      for (const q of state.qix) expect(state.grid[index(Math.floor(q.x), Math.floor(q.y))]).toBe(OPEN)
      for (const g of state.gems) expect(state.grid[index(g.x, g.y)]).toBe(OPEN)
      expect(state.gems.length).toBe(levelParams(1).gems)
    }
  })

  it('finds separate open regions', () => {
    const state = openRectangle(readyState())
    for (let y = 1; y < ROWS - 1; y++) state.grid[index(20, y)] = CLAIMED
    const regions = findOpenRegions(state.grid)
    expect(regions.cells.length).toBe(2)
    expect(regions.cells.reduce((n, r) => n + r.length, 0)).toBe(INTERIOR - (ROWS - 2))
  })
})

describe('CLEAVE movement', () => {
  it('on land the player moves only while an arrow is held', () => {
    const state = readyState()
    parkQix(state)
    const startX = state.player.x
    drive(state, -1, 0, 3)
    expect(state.player.x).toBe(startX - 3)
    const rng = createRng(2)
    for (let i = 0; i < 240; i++) step(state, NONE, DT, rng)
    expect(state.player.x).toBe(startX - 3)
    expect(state.player.drawing).toBe(false)
  })

  it('stepping into the field starts a line that keeps moving without input', () => {
    const state = readyState()
    parkQix(state)
    const log = drive(state, 0, -1, 1)
    expect(log.some((e) => e.startedCut)).toBe(true)
    expect(state.player.drawing).toBe(true)
    const y = state.player.y
    const rng = createRng(3)
    for (let i = 0; i < 60; i++) step(state, NONE, DT, rng)
    expect(state.player.y).toBeLessThan(y)
    for (const cell of state.trail) expect(state.grid[cell]).toBe(TRAIL)
  })

  it('ignores a request to reverse while drawing', () => {
    const state = readyState()
    parkQix(state)
    drive(state, 0, -1, 3)
    const rng = createRng(4)
    for (let i = 0; i < 30; i++) step(state, { dx: 0, dy: 1, surge: false }, DT, rng)
    expect(state.player.dir).toEqual({ x: 0, y: -1 })
    expect(state.phase).toBe('play')
  })

  it('surge moves the player faster and drains the meter', () => {
    const plain = readyState()
    const surged = readyState()
    parkQix(plain)
    parkQix(surged)
    const rng = createRng(5)
    for (let i = 0; i < 60; i++) {
      step(plain, { dx: -1, dy: 0, surge: false }, DT, rng)
      step(surged, { dx: -1, dy: 0, surge: true }, DT, rng)
    }
    expect(surged.player.x).toBeLessThan(plain.player.x)
    expect(surged.surge).toBeLessThan(1)
  })

  it('a tapped turn survives the old arrow still being held', () => {
    const state = readyState()
    parkQix(state)
    drive(state, 0, -1, 4)
    const rng = createRng(11)
    // Tap right once, while up stays held the whole time.
    step(state, { dx: 0, dy: -1, turn: { x: 1, y: 0 }, surge: false }, DT, rng)
    for (let i = 0; i < 30; i++) step(state, { dx: 0, dy: -1, surge: false }, DT, rng)
    expect(state.player.dir).toEqual({ x: 1, y: 0 })
  })

  it('two quick taps queue a U-turn', () => {
    const state = readyState()
    parkQix(state)
    drive(state, 0, -1, 6)
    const x = state.player.x
    const rng = createRng(12)
    step(state, { dx: 0, dy: 0, turn: { x: 1, y: 0 }, surge: false }, DT, rng)
    step(state, { dx: 0, dy: 0, turn: { x: 0, y: 1 }, surge: false }, DT, rng)
    for (let i = 0; i < 40; i++) step(state, NONE, DT, rng)
    expect(state.player.dir).toEqual({ x: 0, y: 1 })
    expect(state.player.x).toBe(x + 1)
  })

  it('holding an arrow along the coast does not tip you into the field at once', () => {
    const state = readyState()
    parkQix(state)
    const rng = createRng(13)
    step(state, NONE, DT, rng)
    // Held (not freshly pressed) up, from the bottom edge: wait on the ledge first.
    for (let i = 0; i < 6; i++) step(state, { dx: 0, dy: -1, surge: false }, DT, rng)
    expect(state.player.drawing).toBe(false)
    for (let i = 0; i < 40; i++) step(state, { dx: 0, dy: -1, surge: false }, DT, rng)
    expect(state.player.drawing).toBe(true)
  })

  it('a fresh press launches into the field even mid-run along the coast', () => {
    const state = readyState()
    parkQix(state)
    const rng = createRng(16)
    step(state, NONE, DT, rng)
    step(state, { dx: -1, dy: 0, turn: { x: -1, y: 0 }, surge: false }, DT, rng)
    step(state, { dx: -1, dy: 0, surge: false }, DT, rng)
    expect(state.player.drawing).toBe(false)
    step(state, { dx: -1, dy: 0, turn: { x: 0, y: -1 }, surge: false }, DT, rng)
    expect(state.player.drawing).toBe(true)
  })

  it('an emptied surge stays off until SPACE is released', () => {
    const state = readyState()
    parkQix(state)
    drive(state, 0, -1, 1)
    const rng = createRng(14)
    for (let i = 0; i < 200 && state.surge > 0; i++) step(state, { dx: 0, dy: 0, surge: true }, DT, rng)
    expect(state.surge).toBe(0)
    step(state, { dx: 0, dy: 0, surge: true }, DT, rng)
    step(state, { dx: 0, dy: 0, surge: true }, DT, rng)
    expect(state.surging).toBe(false)
    expect(state.surge).toBeGreaterThan(0)
  })
})

describe('CLEAVE claiming', () => {
  it('a closed line fills the side without the Qix, and only that side', () => {
    const state = openRectangle(readyState())
    parkQix(state, COLS - 8, ROWS / 2)
    state.gems = []
    // From the bottom middle, go up 10, then left until the land: a box to the left.
    drive(state, 0, -1, 10)
    const log = drive(state, -1, 0, COLS)
    const claim = log.find((e) => e.claimed)?.claimed
    expect(claim).toBeDefined()
    expect(state.player.drawing).toBe(false)
    const boxCells = (COLS / 2) * 10
    expect(claim?.cells.length).toBe(boxCells)
    expect(state.claimed).toBe(boxCells)
    // The Qix side is untouched.
    expect(state.grid[index(COLS - 8, ROWS / 2)]).toBe(OPEN)
    expect(claim?.clean).toBe(true)
    expect(state.score).toBe(cutPoints(boxCells, 1, 1, true))
  })

  it('score-earned lives stop at the cap', () => {
    const state = openRectangle(readyState())
    parkQix(state, COLS - 8, ROWS / 2)
    state.lives = 5
    state.score = 99_999
    drive(state, 0, -1, 10)
    drive(state, -1, 0, COLS)
    expect(state.score).toBeGreaterThan(100_000)
    expect(state.lives).toBe(5)
  })

  it('never sets a Sparx down next to the ship that just closed a line', () => {
    const state = openRectangle(readyState())
    parkQix(state, COLS - 8, ROWS / 2)
    state.player.x = state.player.px = 20
    state.sparx = [{ x: 19, y: 0, px: 19, py: 0, progress: 1, moveTimer: 0, speed: 0 }]
    drive(state, 0, -1, ROWS)
    expect(state.phase).toBe('play')
    expect(state.player.drawing).toBe(false)
    const fromShip = coastDistances(state, index(state.player.x, state.player.y))
    const s = state.sparx[0]
    expect(s).toBeDefined()
    expect(fromShip[index(s?.x ?? 0, s?.y ?? 0)]).toBeGreaterThanOrEqual(SPARX_SAFE_STEPS)
  })

  it('the clear bonus ticks down with time and stops at its floor', () => {
    const state = readyState()
    expect(clearBonus(state)).toBe(POINTS.clearStart)
    state.levelTime = 60
    expect(clearBonus(state)).toBe(POINTS.clearStart - 60 * POINTS.clearDrainPerSecond)
    state.levelTime = 10_000
    expect(clearBonus(state)).toBe(POINTS.clearFloor)
  })

  it('respawn protection covers the jellyfish too', () => {
    const state = openRectangle(readyState())
    parkQix(state, state.player.x, ROWS - 6)
    state.invulnerable = 5
    const log = drive(state, 0, -1, 8)
    expect(log.some((e) => e.died)).toBe(false)
  })

  it('a line that separates two jellyfish says so', () => {
    const state = openRectangle(readyState())
    const [a, b] = [state.qix[0], { ...(state.qix[0] as NonNullable<typeof state.qix[0]>) }]
    if (!a) throw new Error('no qix')
    state.qix = [a, b]
    parkQix(state, 8, ROWS / 2)
    b.x = COLS - 8 + 0.5
    state.player.x = state.player.px = COLS / 2
    const log = drive(state, 0, -1, ROWS)
    const claim = log.find((e) => e.claimed)?.claimed
    expect(claim?.split).toBe(true)
    expect(claim?.cells.length).toBe(ROWS - 2)
  })

  it('a jellyfish cannot pass through a one-cell wall', () => {
    const state = openRectangle(readyState())
    state.qix = state.qix.slice(0, 1)
    for (let y = 1; y < ROWS - 1; y++) state.grid[index(30, y)] = CLAIMED
    const q = state.qix[0]
    if (!q) throw new Error('no qix')
    q.x = 27.5
    q.y = 20.5
    q.heading = 0
    q.speed = 15
    q.turnTimer = 1e9
    const rng = createRng(15)
    for (let i = 0; i < 240; i++) step(state, NONE, DT, rng)
    expect(q.x).toBeLessThan(30)
  })

  it('collects a gem whose cell is claimed', () => {
    const state = openRectangle(readyState())
    parkQix(state, COLS - 8, 8)
    state.gems = [{ x: 10, y: ROWS - 4, taken: false }]
    drive(state, 0, -1, 6)
    const log = drive(state, -1, 0, COLS)
    expect(log.find((e) => e.claimed)?.claimed?.gems).toBe(1)
    expect(state.gems[0]?.taken).toBe(true)
    expect(state.stats.gems).toBe(1)
  })

  it('bigger clean cuts pay superlinearly more, while past-24% bisectors taper', () => {
    const small = cutPoints(Math.round(INTERIOR * 0.02), 1, 1, false)
    const large = cutPoints(Math.round(INTERIOR * 0.2), 1, 1, true)
    expect(large).toBeGreaterThan(small * 10 * 2.2)
    // Two chained clean 20% cuts decisively beat one lucky 50% opening bisector.
    const twoClean = cutPoints(Math.round(INTERIOR * 0.2), 1, 1, true)
      + cutPoints(Math.round(INTERIOR * 0.2), 1, 2, true)
    const oneBisector = cutPoints(Math.round(INTERIOR * 0.5), 1, 1, true)
    expect(twoClean).toBeGreaterThan(oneBisector * 1.1)
  })

  it('clean cuts build a streak multiplier that resets on death', () => {
    const state = openRectangle(readyState())
    parkQix(state, COLS - 6, 8)
    state.gems = []
    // First clean box on bottom-left
    drive(state, 0, -1, 10)
    const log1 = drive(state, -1, 0, COLS)
    expect(log1.find((e) => e.claimed)?.claimed?.streak).toBe(1)
    expect(state.streak).toBe(1)

    // Second clean box right above box 1 (player is on left shore at x=0, y=ROWS-11)
    drive(state, 0, -1, 10)
    drive(state, 1, 0, 14)
    drive(state, 0, 1, 14)
    expect(state.player.drawing).toBe(false)
    expect(state.streak).toBe(2)

    // Crossing own line resets streak and records exact cause
    state.player.x = state.player.px = Math.floor(COLS / 2) + 4
    state.player.y = state.player.py = ROWS - 1
    drive(state, 0, -1, 6)
    drive(state, 1, 0, 3)
    drive(state, 0, 1, 2)
    drive(state, -1, 0, 4)
    expect(state.lastDeathCause).toBe('self')
    expect(state.streak).toBe(0)
  })

  it('previewCut predicts claimed area toward shore and warns on self-crossing', () => {
    const state = openRectangle(readyState())
    parkQix(state, COLS - 6, 8)
    drive(state, 0, -1, 10)
    drive(state, -1, 0, 3)
    const preview = previewCut(state)
    expect(preview).not.toBeNull()
    expect(preview?.selfHit).toBeUndefined()
    expect(preview?.percent ?? 0).toBeGreaterThan(8)
    expect(preview?.landX).toBe(0)

    // Turn down then right directly toward our own vertical trail
    drive(state, 0, 1, 3)
    const rng = createRng(21)
    step(state, { dx: 1, dy: 0, turn: { x: 1, y: 0 }, surge: false }, DT, rng)
    const dangerPreview = previewCut(state)
    expect(dangerPreview?.selfHit).toBeDefined()
    expect(dangerPreview?.selfHit?.x).toBe(Math.floor(COLS / 2))
  })

  it('a long exposed line alerts the jellyfish to pursue it', () => {
    const state = openRectangle(readyState(3))
    const q = state.qix[0]
    if (!q) throw new Error('no qix')
    q.x = 8.5
    q.y = 20.5
    q.heading = Math.PI
    q.turnTimer = 10
    drive(state, 0, -1, 20)
    expect(q.alert).toBeGreaterThan(0.35)
  })

  it('a Qix fenced into a small pocket is trapped, and trapping the last one fills the board', () => {
    const state = openRectangle(readyState())
    state.qix = state.qix.slice(0, 1)
    // A pocket at the bottom-left corner: 5 wide, 5 tall — well under the capture size.
    expect(25).toBeLessThanOrEqual(CAPTURE_CELLS)
    parkQix(state, 3, ROWS - 4)
    state.player.x = 6
    state.player.y = ROWS - 1
    drive(state, 0, -1, 6)
    const log = drive(state, -1, 0, 10)
    const claim = log.find((e) => e.claimed)?.claimed
    expect(claim?.trapped).toBe(1)
    expect(state.qix.length).toBe(0)
    expect(state.claimed).toBe(state.openStart)
    expect(log.some((e) => e.levelClear?.perfect)).toBe(true)
  })

  it('claiming 75% clears the level and the next level is harder', () => {
    const state = openRectangle(readyState())
    parkQix(state, COLS - 4, ROWS / 2)
    state.player.x = COLS - 8
    state.player.y = ROWS - 1
    drive(state, 0, -1, 1)
    // Head straight to the top, which closes a strip; that alone is small.
    const log = drive(state, 0, -1, ROWS)
    expect(log.some((e) => e.claimed)).toBe(true)
    // Strip everything left of x = COLS-8: comfortably more than 75%.
    expect(claimedPercent(state)).toBeGreaterThan(75)
    expect(state.phase).toBe('clear')
    const rng = createRng(6)
    let started: number | undefined
    for (let i = 0; i < 600 && started === undefined; i++) started = step(state, NONE, DT, rng).levelStart
    expect(started).toBe(2)
    expect(state.claimed).toBe(0)
    expect(state.sparx.length).toBe(levelParams(2).sparx)
  })
})

describe('CLEAVE end-card coaching', () => {
  it('diagnoses close launches, unsurgd long sweeps, and scaffolds upward after clears', () => {
    const closeState = readyState()
    closeState.lastDeathCause = 'qix'
    closeState.deathLog = [
      { cause: 'qix', launchDist: 6.5, trailLen: 10, surged: false, level: 1 },
      { cause: 'qix', launchDist: 8.0, trailLen: 11, surged: false, level: 1 },
      { cause: 'self', launchDist: 18, trailLen: 14, surged: false, level: 1 },
    ]
    expect(deathSummary(closeState)).toContain('2 of 3 boats were snipped after launching within 10 cells')

    const longState = readyState()
    longState.lastDeathCause = 'qix'
    longState.deathLog = [
      { cause: 'qix', launchDist: 20, trailLen: 24, surged: false, level: 1 },
      { cause: 'qix', launchDist: 22, trailLen: 26, surged: false, level: 1 },
    ]
    expect(deathSummary(longState)).toContain('2 of 2 lines were snipped on long sweeps without SURGE')

    const advanced = readyState()
    advanced.stats.levelsCleared = 2
    advanced.stats.bestCut = 18.5
    advanced.stats.bestStreak = 4
    advanced.stats.bigCuts = 3
    advanced.lastDeathCause = 'sparx'
    advanced.deathLog = [{ cause: 'sparx', launchDist: Infinity, trailLen: 0, surged: false, level: 3 }]
    const text = deathSummary(advanced)
    expect(text).toContain('Cleared 2 reefs')
    expect(text).toContain('corner a sweating jellyfish')
  })
})

describe('CLEAVE losing lives', () => {
  it('a Qix touching the line costs a life and erases the line', () => {
    const state = readyState()
    parkQix(state, state.player.x, ROWS - 8)
    const lives = state.lives
    const log = drive(state, 0, -1, 10)
    const died = log.find((e) => e.died)?.died
    expect(died?.cause).toBe('qix')
    expect(state.lives).toBe(lives - 1)
    expect(state.trail.length).toBe(0)
    for (let i = 0; i < state.grid.length; i++) expect(state.grid[i]).not.toBe(TRAIL)
    expect(state.player.y).toBe(ROWS - 1)
  })

  it('running into your own line costs a life', () => {
    const state = readyState()
    parkQix(state)
    drive(state, 0, -1, 6)
    drive(state, -1, 0, 3)
    drive(state, 0, 1, 2)
    const log = drive(state, 1, 0, 4)
    expect(log.find((e) => e.died)?.died?.cause).toBe('self')
  })

  it('a Sparx reaching the player on land costs a life', () => {
    const state = readyState()
    parkQix(state)
    state.sparx = [{ x: state.player.x - 3, y: ROWS - 1, px: state.player.x - 3, py: ROWS - 1, progress: 1, moveTimer: 0, speed: 8 }]
    const rng = createRng(7)
    let died: CleaveEvents['died']
    for (let i = 0; i < 240 && !died; i++) died = step(state, NONE, DT, rng).died
    expect(died?.cause).toBe('sparx')
  })

  it('the run ends after the last life', () => {
    const state = readyState()
    state.lives = 1
    parkQix(state, state.player.x, ROWS - 6)
    drive(state, 0, -1, 10)
    const rng = createRng(8)
    let over = false
    for (let i = 0; i < 600 && !over; i++) over = step(state, NONE, DT, rng).gameOver === true
    expect(over).toBe(true)
    expect(state.phase).toBe('over')
  })
})

describe('CLEAVE determinism', () => {
  it('the same seed and inputs produce the same game', () => {
    const run = () => {
      const rng = createRng(42)
      const state = createState(rng)
      const script: CleaveInput[] = [
        { dx: -1, dy: 0, surge: false }, { dx: 0, dy: -1, surge: false },
        { dx: 1, dy: 0, surge: true }, { dx: 0, dy: 1, surge: false },
      ]
      for (let i = 0; i < 120 * 20; i++) step(state, script[Math.floor(i / 70) % script.length] ?? NONE, DT, rng)
      return { score: state.score, claimed: state.claimed, lives: state.lives, qix: state.qix.map((q) => [q.x, q.y]) }
    }
    expect(run()).toEqual(run())
  })
})

/**
 * A cautious strip-cutter. It walks the land to an entry point far from every
 * Qix, dives a few cells, runs parallel to the coast, then heads for the
 * nearest land. It is not a good player — it is proof that the first level is
 * winnable by plain, careful play.
 */
function botInput(state: CleaveState, plan: { dirs: { x: number; y: number }[] }): CleaveInput {
  const p = state.player
  const { grid } = state
  const qixFar = (x: number, y: number, margin: number) =>
    state.qix.every((q) => Math.hypot(q.x - x, q.y - y) > margin)

  if (p.drawing) {
    const next = plan.dirs.shift()
    if (next) return { dx: next.x, dy: next.y, turn: next, surge: false }
    // Plan used up: take the shortest route through open field back to land.
    const route = bfs(grid, index(p.x, p.y), (c) => grid[c] === CLAIMED, (c) => grid[c] === OPEN || grid[c] === CLAIMED)
    if (route !== undefined) {
      const dx = (route % COLS) - p.x
      const dy = Math.floor(route / COLS) - p.y
      if (!(dx === -p.dir.x && dy === -p.dir.y)) return { dx, dy, turn: { x: dx, y: dy }, surge: !qixFar(p.x, p.y, 8) }
    }
    const side = { x: p.dir.y !== 0 ? 1 : 0, y: p.dir.x !== 0 ? 1 : 0 }
    return { dx: side.x, dy: side.y, turn: side, surge: false }
  }

  // On land: if standing next to a safe stretch of field, dive.
  for (const d of [{ x: 0, y: -1 }, { x: 0, y: 1 }, { x: -1, y: 0 }, { x: 1, y: 0 }]) {
    const fx = p.x + d.x
    const fy = p.y + d.y
    if (fx < 0 || fy < 0 || fx >= COLS || fy >= ROWS) continue
    if (grid[index(fx, fy)] !== OPEN) continue
    if (!qixFar(fx, fy, 11)) continue
    const avail = openRun(grid, fx, fy, d)
    const depth = Math.min(4, Math.max(1, avail - 1))
    const side = { x: d.y !== 0 ? 1 : 0, y: d.x !== 0 ? 1 : 0 }
    const along = openRun(grid, fx + d.x * depth, fy + d.y * depth, side) > openRun(grid, fx + d.x * depth, fy + d.y * depth, { x: -side.x, y: -side.y })
      ? side : { x: -side.x, y: -side.y }
    plan.dirs = [
      ...Array.from({ length: depth }, () => d),
      ...Array.from({ length: 9 }, () => along),
      ...Array.from({ length: depth + 2 }, () => ({ x: -d.x, y: -d.y })),
    ]
    return { dx: d.x, dy: d.y, turn: d, surge: false }
  }

  // Otherwise walk the land towards the coast cell farthest from any Qix.
  let best = -1
  let bestScore = -Infinity
  for (let c = 0; c < grid.length; c++) {
    if (grid[c] !== CLAIMED) continue
    const x = c % COLS
    const y = Math.floor(c / COLS)
    const coast = [c - 1, c + 1, c - COLS, c + COLS].some((n) => n >= 0 && n < grid.length && grid[n] === OPEN)
    if (!coast) continue
    const score = Math.min(...state.qix.map((q) => Math.hypot(q.x - x, q.y - y))) - Math.hypot(x - p.x, y - p.y) * 0.15
    if (score > bestScore) { bestScore = score; best = c }
  }
  if (best < 0) return NONE
  const route = bfs(grid, index(p.x, p.y), (c) => c === best, (c) => isWalkable(state, c))
  if (route === undefined) return NONE
  return { dx: (route % COLS) - p.x, dy: Math.floor(route / COLS) - p.y, surge: false }
}

function openRun(grid: Uint8Array, x: number, y: number, d: { x: number; y: number }): number {
  let n = 0
  while (x >= 0 && y >= 0 && x < COLS && y < ROWS && grid[index(x, y)] === OPEN) { n += 1; x += d.x; y += d.y }
  return n
}

/** First step of a shortest path from `from` to any cell satisfying `goal`. */
function bfs(grid: Uint8Array, from: number, goal: (c: number) => boolean, walk: (c: number) => boolean): number | undefined {
  const parent = new Int32Array(grid.length).fill(-2)
  parent[from] = -1
  const queue = [from]
  for (let head = 0; head < queue.length; head++) {
    const cell = queue[head] as number
    if (cell !== from && goal(cell)) {
      let c = cell
      while (parent[c] !== from) c = parent[c] as number
      return c
    }
    const x = cell % COLS
    const ns = [x > 0 ? cell - 1 : -1, x < COLS - 1 ? cell + 1 : -1, cell - COLS, cell + COLS]
    for (const n of ns) {
      if (n < 0 || n >= grid.length || parent[n] !== -2) continue
      if (!walk(n) && !goal(n)) continue
      parent[n] = cell
      queue.push(n)
    }
  }
  return undefined
}

function playBot(seed: number, seconds: number) {
  const rng = createRng(seed)
  const state = createState(rng)
  const plan = { dirs: [] as { x: number; y: number }[] }
  let decision = NONE
  let lastKey = ''
  let cleared = false
  for (let i = 0; i < seconds / DT && state.phase !== 'over' && !cleared; i++) {
    const key = `${state.player.x},${state.player.y},${state.player.drawing},${state.phase}`
    if (key !== lastKey) {
      lastKey = key
      decision = state.phase === 'play' ? botInput(state, plan) : NONE
      if (!state.player.drawing && state.phase !== 'play') plan.dirs = []
    }
    const events = step(state, decision, DT, rng)
    if (events.died) plan.dirs = []
    if (events.levelClear) cleared = true
  }
  return { state, cleared }
}

describe('CLEAVE playability', () => {
  it('a cautious bot clears level 1 on most seeds', () => {
    const results = Array.from({ length: 20 }, (_, seed) => playBot(seed, 240))
    const cleared = results.filter((r) => r.cleared).length
    expect(cleared).toBeGreaterThanOrEqual(14)
  })

  it('never leaves line cells behind or claims past the board', () => {
    for (let seed = 0; seed < 10; seed++) {
      const { state } = playBot(seed, 90)
      expect(state.claimed).toBeLessThanOrEqual(INTERIOR)
      if (!state.player.drawing) {
        for (let i = 0; i < state.grid.length; i++) expect(state.grid[i]).not.toBe(TRAIL)
      }
    }
  })

  it('deliberate skilled play decisively beats reckless dives, hold-up, and random mashing', () => {
    interface Profile {
      diveMin: number; diveMax: number; runMin: number; runMax: number
      safeMargin: number; bailDist: number; useSurge: boolean; seekGems: boolean
    }
    const runProfile = (profile: Profile, seeds: number, seconds: number) => {
      const scores: number[] = []
      for (let seed = 0; seed < seeds; seed++) {
        const rng = createRng(seed + 100)
        const state = createState(rng)
        const plan = { dirs: [] as { x: number; y: number }[] }
        let decision = NONE
        let lastKey = ''
        for (let i = 0; i < seconds / DT && state.phase !== 'over'; i++) {
          const key = `${state.player.x},${state.player.y},${state.player.drawing},${state.phase}`
          if (key !== lastKey) {
            lastKey = key
            decision = state.phase === 'play' ? profileInput(state, plan, profile) : NONE
            if (!state.player.drawing && state.phase !== 'play') plan.dirs = []
          }
          const events = step(state, decision, DT, rng)
          if (events.died) plan.dirs = []
        }
        scores.push(state.score)
      }
      scores.sort((a, b) => a - b)
      return {
        avg: scores.reduce((a, b) => a + b, 0) / scores.length,
        med: scores[Math.floor(scores.length / 2)] ?? 0,
      }
    }

    const profileInput = (state: CleaveState, plan: { dirs: { x: number; y: number }[] }, profile: Profile): CleaveInput => {
      const p = state.player
      const { grid } = state
      const minQix = (x: number, y: number) =>
        state.qix.reduce((m, q) => Math.min(m, Math.hypot(q.x - x, q.y - y)), Infinity)
      if (p.drawing) {
        const lineDist = qixLineDistance(state)
        if (lineDist >= profile.bailDist) {
          const next = plan.dirs.shift()
          if (next) return { dx: next.x, dy: next.y, turn: next, surge: profile.useSurge && lineDist < profile.bailDist + 3.5 }
        } else {
          plan.dirs = []
        }
        const route = bfs(grid, index(p.x, p.y), (c) => grid[c] === CLAIMED, (c) => grid[c] === OPEN || grid[c] === CLAIMED)
        if (route !== undefined) {
          const dx = (route % COLS) - p.x
          const dy = Math.floor(route / COLS) - p.y
          if (!(dx === -p.dir.x && dy === -p.dir.y)) {
            return { dx, dy, turn: { x: dx, y: dy }, surge: profile.useSurge && lineDist < profile.bailDist + 4 }
          }
        }
        const side = { x: p.dir.y !== 0 ? 1 : 0, y: p.dir.x !== 0 ? 1 : 0 }
        return { dx: side.x, dy: side.y, turn: side, surge: profile.useSurge }
      }

      for (const d of [{ x: 0, y: -1 }, { x: 0, y: 1 }, { x: -1, y: 0 }, { x: 1, y: 0 }]) {
        const fx = p.x + d.x
        const fy = p.y + d.y
        if (fx < 0 || fy < 0 || fx >= COLS || fy >= ROWS) continue
        if (grid[index(fx, fy)] !== OPEN) continue
        if (minQix(fx, fy) < profile.safeMargin) continue
        const depthAvail = openRun(grid, fx, fy, d)
        if (depthAvail < 3) continue
        const depth = Math.min(Math.max(profile.diveMin, Math.min(profile.diveMax, Math.floor(depthAvail * 0.65))), depthAvail - 1)
        const side = { x: d.y !== 0 ? 1 : 0, y: d.x !== 0 ? 1 : 0 }
        const opp = { x: -side.x, y: -side.y }
        const runA = openRun(grid, fx + d.x * depth, fy + d.y * depth, side)
        const runB = openRun(grid, fx + d.x * depth, fy + d.y * depth, opp)
        const along = runA >= runB ? side : opp
        const availAlong = along === side ? runA : runB
        const run = Math.min(profile.runMax, Math.max(profile.runMin, Math.min(availAlong, profile.runMax)))
        plan.dirs = [
          ...Array.from({ length: Math.max(1, depth - 1) }, () => d),
          ...Array.from({ length: Math.max(1, run) }, () => along),
          ...Array.from({ length: depth + 2 }, () => ({ x: -d.x, y: -d.y })),
        ]
        return { dx: d.x, dy: d.y, turn: d, surge: false }
      }

      let best = -1
      let bestScore = -Infinity
      for (let c = 0; c < grid.length; c++) {
        if (grid[c] !== CLAIMED) continue
        const x = c % COLS
        const y = Math.floor(c / COLS)
        const coast = [c - 1, c + 1, c - COLS, c + COLS].some((n) => n >= 0 && n < grid.length && grid[n] === OPEN)
        if (!coast) continue
        const score = minQix(x, y) - Math.hypot(x - p.x, y - p.y) * 0.18
        if (score > bestScore) { bestScore = score; best = c }
      }
      if (best < 0) return NONE
      const route = bfs(grid, index(p.x, p.y), (c) => c === best, (c) => isWalkable(state, c))
      if (route === undefined) return NONE
      return { dx: (route % COLS) - p.x, dy: Math.floor(route / COLS) - p.y, surge: false }
    }

    const runFixed = (seeds: number, seconds: number, fn: (rng: ReturnType<typeof createRng>) => CleaveInput) => {
      let total = 0
      for (let seed = 0; seed < seeds; seed++) {
        const rng = createRng(seed + 100)
        const botRng = createRng(seed + 999)
        const state = createState(rng)
        let input = NONE
        for (let i = 0; i < seconds / DT && state.phase !== 'over'; i++) {
          if (i % 24 === 0) input = fn(botRng)
          step(state, input, DT, rng)
        }
        total += state.score
      }
      return total / seeds
    }

    const SEEDS = 12
    const SECONDS = 75
    const skilled = runProfile({ diveMin: 7, diveMax: 12, runMin: 12, runMax: 19, safeMargin: 13, bailDist: 7.5, useSurge: true, seekGems: true }, SEEDS, SECONDS)
    const cautious = runProfile({ diveMin: 3, diveMax: 4, runMin: 6, runMax: 10, safeMargin: 12, bailDist: 8, useSurge: false, seekGems: false }, SEEDS, SECONDS)
    const reckless = runProfile({ diveMin: 16, diveMax: 24, runMin: 20, runMax: 30, safeMargin: 7, bailDist: 3, useSurge: true, seekGems: false }, SEEDS, SECONDS)
    const holdUp = runFixed(SEEDS, SECONDS, () => ({ dx: 0, dy: -1, turn: { x: 0, y: -1 }, surge: false }))
    const DIRS = [{ x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }]
    const random = runFixed(SEEDS, SECONDS, (r) => {
      const d = r.pick(DIRS)
      return { dx: d.x, dy: d.y, turn: d, surge: r.chance(0.25) }
    })

    expect(skilled.avg).toBeGreaterThan(reckless.avg * 2)
    expect(skilled.med).toBeGreaterThan(reckless.med * 2)
    expect(skilled.avg).toBeGreaterThan(cautious.avg * 2)
    expect(cautious.avg).toBeGreaterThan(holdUp * 3 + 2_000)
    expect(cautious.avg).toBeGreaterThan(random * 3 + 2_000)
  })
})
