import { describe, it, expect } from 'vitest'
import { createRng } from '../lib/prng.ts'
import {
  ARCH_UNLOCK_DEPTH,
  BASE_LATERAL_GRAVITY,
  DOUBLE_FLIP_WINDOW,
  EARLY_MIN_REACH,
  FIRST_ZONE_DEPTH,
  LATERAL_GRAVITY,
  MAX_SAME_WALL_RUN,
  OBSTACLE_SPACING,
  OPENING_DEPTH,
  PLAYER_RADIUS,
  PROXIMITY_BAND,
  SHAFT_WIDTH,
  SHOULDER_ABOVE,
  SHOULDER_BELOW,
  SHRINE_UNLOCK_DEPTH,
  createState,
  currentForceAt,
  darknessAt,
  distanceToStone,
  effectiveMultiplier,
  generateTo,
  lateralGravityAt,
  maxSinkSpeedAt,
  obstacleChannel,
  reachAt,
  step,
  summaryFor,
  wallInsetAt,
  type BallastState,
  type Obstacle,
} from '../games/ballast/simulation.ts'

const DT = 1 / 120

/** Helper that starts a run already released from the surface hold. */
function liveState(seed: number): BallastState {
  return createState(createRng(seed), { holding: false })
}

describe('BALLAST generation', () => {
  it('is deterministic for a seed', () => {
    const a = createState(createRng(5))
    const b = createState(createRng(5))
    expect(a.obstacles).toEqual(b.obstacles)
    expect(a.shrines).toEqual(b.shrines)
  })

  it('ramps difficulty gently over the opening 500m then reaches full strength', () => {
    expect(lateralGravityAt(0)).toBe(BASE_LATERAL_GRAVITY)
    expect(lateralGravityAt(0)).toBeLessThan(LATERAL_GRAVITY)
    expect(lateralGravityAt(OPENING_DEPTH)).toBe(LATERAL_GRAVITY)

    const earlyReaches: number[] = []
    const deepReaches: number[] = []
    for (let seed = 0; seed < 20; seed++) {
      const state = liveState(seed)
      generateTo(state, 2000, createRng(seed + 1))
      for (const obstacle of state.obstacles) {
        if (obstacle.kind !== 'tooth') continue
        if (obstacle.depth < 180) earlyReaches.push(obstacle.reach)
        if (obstacle.depth >= OPENING_DEPTH) deepReaches.push(obstacle.reach)
      }
    }
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
    expect(mean(earlyReaches)).toBeGreaterThanOrEqual(EARLY_MIN_REACH)
    expect(mean(earlyReaches)).toBeLessThan(48)
    expect(mean(deepReaches)).toBeGreaterThan(54)
  })

  it('introduces pointed arches and both off-line censer tiers as depth grows', () => {
    let arches = 0
    let tightCensers = 0
    let alcoveCensers = 0
    for (let seed = 0; seed < 16; seed++) {
      const state = liveState(seed)
      generateTo(state, 2000, createRng(seed + 4))
      for (const o of state.obstacles) {
        if (o.kind === 'arch') {
          expect(o.depth).toBeGreaterThanOrEqual(ARCH_UNLOCK_DEPTH)
          expect(o.oppositeReach ?? 0).toBeGreaterThan(0)
          arches += 1
        }
      }
      for (const s of state.shrines) {
        expect(s.depth).toBeGreaterThanOrEqual(SHRINE_UNLOCK_DEPTH - 5)
        if (s.tier === 'tight') tightCensers += 1
        else alcoveCensers += 1
      }
    }
    expect(arches).toBeGreaterThan(20)
    expect(tightCensers).toBeGreaterThan(10)
    expect(alcoveCensers).toBeGreaterThan(10)
  })

  it('never lets one wall run clear for too long', () => {
    for (let seed = 0; seed < 25; seed++) {
      const state = liveState(seed)
      generateTo(state, 6000, createRng(seed + 1))
      const sorted = [...state.obstacles].sort((a, b) => a.depth - b.depth)
      let run = 0
      let previous: string | undefined
      for (const obstacle of sorted) {
        run = obstacle.side === previous ? run + 1 : 1
        previous = obstacle.side
        expect(run).toBeLessThanOrEqual(MAX_SAME_WALL_RUN)
      }
    }
  })

  it('keeps every gap reachable from the previous one', () => {
    for (let seed = 0; seed < 25; seed++) {
      const state = liveState(seed)
      generateTo(state, 6000, createRng(seed + 2))
      const sorted = [...state.obstacles].sort((a, b) => a.depth - b.depth)

      for (let i = 1; i < sorted.length; i++) {
        const previous = sorted[i - 1]!
        const current = sorted[i]!
        const prevChan = obstacleChannel(previous)
        const currChan = obstacleChannel(current)

        const shiftRight = (currChan.left + PLAYER_RADIUS) - (prevChan.right - PLAYER_RADIUS)
        const shiftLeft = (prevChan.left + PLAYER_RADIUS) - (currChan.right - PLAYER_RADIUS)
        const crossing = Math.max(shiftRight, shiftLeft)
        if (crossing <= 0) continue

        const g = lateralGravityAt(previous.depth)
        const timeAvailable = (current.depth - previous.depth) / maxSinkSpeedAt(current.depth)
        // Conservative: assume the player starts the crossing from rest.
        const reachable = 0.5 * g * timeAvailable * timeAvailable
        expect(reachable).toBeGreaterThan(crossing)
      }
    }
  })

  it('deep teeth reach past the centre so the middle is never a free ride', () => {
    for (let seed = 0; seed < 25; seed++) {
      const state = liveState(seed)
      generateTo(state, 6000, createRng(seed + 3))
      for (const obstacle of state.obstacles) {
        if (obstacle.kind !== 'tooth' || obstacle.depth < OPENING_DEPTH) continue
        expect(obstacle.reach).toBeGreaterThan(SHAFT_WIDTH / 2 + PLAYER_RADIUS)
      }
    }
  })

  it('keeps a survivable channel at every depth', () => {
    for (let seed = 0; seed < 25; seed++) {
      const state = liveState(seed)
      generateTo(state, 6000, createRng(seed + 2))
      for (const obstacle of state.obstacles) {
        const channel = obstacleChannel(obstacle)
        expect(channel.right - channel.left).toBeGreaterThan(PLAYER_RADIUS * 2 + 16)
      }
    }
  })

  it('spaces obstacles apart', () => {
    const state = liveState(9)
    generateTo(state, 4000, createRng(10))
    const sorted = [...state.obstacles].sort((a, b) => a.depth - b.depth)
    for (let i = 1; i < sorted.length; i++) {
      expect(sorted[i]!.depth - sorted[i - 1]!.depth).toBeGreaterThan(OBSTACLE_SPACING - 10)
    }
  })

  it('generates ahead of the player as the run continues', () => {
    const state = liveState(11)
    const initial = state.generatedTo
    const rng = createRng(12)
    for (let i = 0; i < 2000; i++) step(state, { flip: i % 60 === 0 }, DT, rng)
    expect(state.generatedTo).toBeGreaterThan(initial)
  })
})

describe('BALLAST start hold and physics', () => {
  it('holds at the surface until the first flip input releases it', () => {
    const state = createState(createRng(1))
    const rng = createRng(1)
    expect(state.holding).toBe(true)
    const initialPull = state.pull

    // Sitting idle for two full seconds never moves or kills the bell.
    for (let i = 0; i < 240; i++) {
      step(state, { flip: false }, DT, rng)
    }
    expect(state.holding).toBe(true)
    expect(state.depth).toBe(0)
    expect(state.x).toBe(SHAFT_WIDTH / 2)
    expect(state.alive).toBe(true)

    // The first tap releases the bell into the shown pull direction without
    // counting as a reversal flip.
    const released = step(state, { flip: true }, DT, rng)
    expect(released.released).toBe(true)
    expect(state.holding).toBe(false)
    expect(state.pull).toBe(initialPull)
    expect(state.flips).toBe(0)
    expect(state.depth).toBeGreaterThan(0)
  })

  it('gravity accelerates laterally rather than teleporting', () => {
    const state = liveState(1)
    state.pull = 'right'
    const rng = createRng(1)
    const speeds: number[] = []
    for (let i = 0; i < 30; i++) {
      step(state, { flip: false }, DT, rng)
      speeds.push(state.vx)
    }
    expect(speeds[0]!).toBeGreaterThan(0)
    expect(speeds[29]!).toBeGreaterThan(speeds[0]!)
  })

  it('crossing the shaft takes a measurable, tuned time', () => {
    const state = liveState(2)
    state.x = SHAFT_WIDTH / 2
    state.vx = 0
    state.pull = 'right'
    const rng = createRng(2)
    let elapsed = 0
    while (state.alive && elapsed < 5) {
      step(state, { flip: false }, DT, rng)
      elapsed += DT
      if (state.x > SHAFT_WIDTH - PROXIMITY_BAND) break
    }
    expect(elapsed).toBeGreaterThan(0.2)
    expect(elapsed).toBeLessThan(3)
  })

  it('a flip reverses the pull', () => {
    const state = liveState(3)
    const before = state.pull
    step(state, { flip: true }, DT, createRng(1))
    expect(state.pull).not.toBe(before)
    expect(state.flips).toBe(1)
  })

  it('sink speed rises with depth and is capped', () => {
    const state = liveState(4)
    const initial = state.sinkSpeed
    const rng = createRng(4)
    for (let i = 0; i < 4000 && state.alive; i++) step(state, { flip: i % 45 === 0 }, DT, rng)
    expect(state.sinkSpeed).toBeGreaterThan(initial)
    expect(state.sinkSpeed).toBeLessThanOrEqual(62)
  })

  it('contact with stone ends the run and records a quantitative death diagnosis', () => {
    const state = liveState(6)
    state.x = PLAYER_RADIUS - 1
    state.pull = 'right'
    state.vx = -30
    state.shrinesClaimed = 2
    const events = step(state, { flip: false }, DT, createRng(1))
    expect(events.died).toBe(true)
    expect(state.alive).toBe(false)
    expect(state.death?.cause).toBe('wall_late_flip')
    expect(state.death?.brakeTime).toBeGreaterThan(0.2)
    expect(state.death?.neededDepth).toBeGreaterThan(2)
    const recap = summaryFor(state)
    expect(recap).toMatch(/Flipped \d+\.\d+s too late/i)
    expect(recap).toMatch(/\d+m higher clears it/i)
    // Censers are on the stats row; the coaching line does not repeat them.
    expect(recap).not.toMatch(/censer/i)
  })

  it('counterfactual lateness replay finds a real clearing shift for late-flip deaths', () => {
    const dt60 = 1 / 60
    let tested = 0
    let clearedByAdvice = 0
    let clearedByHalf = 0
    for (let seed = 0; seed < 24; seed++) {
      const rng = createRng(seed)
      const state = createState(rng, { holding: false })
      const pilot = makePilot(8, seed)
      const flips: number[] = []
      let frame = 0
      for (; frame < 60 * 120 && state.alive; frame++) {
        const fl = pilot(state, dt60)
        if (fl) flips.push(frame)
        step(state, { flip: fl }, dt60, rng)
      }
      const d = state.death
      if (!d || !d.cause.includes('late_flip') || !d.counterfactualFound) continue
      tested += 1
      expect(d.safeArc.length).toBeGreaterThanOrEqual(2)

      const replay = (shiftSec: number) => {
        const last = flips[flips.length - 1]!
        const moved = Math.max(0, last - Math.round(shiftSec * 60))
        const set = new Set([...flips.slice(0, -1), moved])
        const r2 = createRng(seed)
        const s2 = createState(r2, { holding: false })
        for (let f = 0; f < frame + 90 && s2.alive; f++) {
          step(s2, { flip: set.has(f) }, dt60, r2)
        }
        return s2.alive || s2.depth > d.depth + 8
      }
      if (replay(d.brakeTime)) clearedByAdvice += 1
      if (replay(d.brakeTime * 0.5)) clearedByHalf += 1
    }
    expect(tested).toBeGreaterThan(8)
    expect(clearedByAdvice / tested).toBeGreaterThanOrEqual(0.85)
    expect(clearedByAdvice).toBeGreaterThan(clearedByHalf)
  })

  it('formats sub-human counterfactual shifts (< 0.08s) as an actionable beat (~0.1s)', () => {
    const state = liveState(12)
    state.death = {
      x: 50, depth: 300, vx: -15, pull: 'right', gravity: 120,
      stoppingX: 49, brakeTime: 0.02, neededDepth: 1,
      counterfactualFound: true, safeArc: [], hitSide: 'left',
      hitKind: 'tooth', cause: 'tooth_late_flip', multiplierAtDeath: 2.0,
    }
    const recap = summaryFor(state)
    expect(recap).toContain('a beat (~0.1s)')
    expect(recap).toContain('3m higher')
    expect(recap).not.toContain('0.02s')
  })

  it('shuffles deep-shaft chapter order across runs while remaining deterministic per seed', () => {
    const firstKinds = new Set<string>()
    for (let seed = 0; seed < 20; seed++) {
      const a = liveState(seed)
      const b = liveState(seed)
      generateTo(a, 1400, createRng(seed + 1))
      generateTo(b, 1400, createRng(seed + 1))
      expect(a.zones).toEqual(b.zones)
      if (a.zones[0]) firstKinds.add(a.zones[0].kind)
    }
    expect(firstKinds.size).toBeGreaterThanOrEqual(2)
  })

  it('generates deep-shaft pace chapters (narrow, current, dark) with reachable gaps', () => {
    const state = liveState(7)
    generateTo(state, 2400, createRng(8))
    const kinds = new Set(state.zones.map((z) => z.kind))
    expect(kinds.has('narrow')).toBe(true)
    expect(kinds.has('current')).toBe(true)
    expect(kinds.has('dark')).toBe(true)
    for (const z of state.zones) {
      expect(z.startDepth).toBeGreaterThanOrEqual(FIRST_ZONE_DEPTH)
      const mid = (z.startDepth + z.endDepth) / 2
      if (z.kind === 'narrow') expect(wallInsetAt(state.zones, mid)).toBeGreaterThan(5)
      if (z.kind === 'current') expect(Math.abs(currentForceAt(state.zones, mid))).toBeGreaterThan(15)
      if (z.kind === 'dark') expect(darknessAt(state.zones, mid)).toBeGreaterThan(0.5)
    }
    // Every consecutive obstacle gap stays reachable even under current & narrow insets.
    const sorted = [...state.obstacles].sort((a, b) => a.depth - b.depth)
    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1]!
      const curr = sorted[i]!
      const prevChan = obstacleChannel(prev, state.zones)
      const currChan = obstacleChannel(curr, state.zones)
      expect(currChan.right - currChan.left).toBeGreaterThan(PLAYER_RADIUS * 2 + 16)
      const crossing = Math.max(
        (currChan.left + PLAYER_RADIUS) - (prevChan.right - PLAYER_RADIUS),
        (prevChan.left + PLAYER_RADIUS) - (currChan.right - PLAYER_RADIUS),
      )
      if (crossing <= 0) continue
      const gMin = Math.max(
        30,
        lateralGravityAt(prev.depth) - Math.max(
          Math.abs(currentForceAt(state.zones, prev.depth)),
          Math.abs(currentForceAt(state.zones, curr.depth)),
        ),
      )
      const dtAvail = (curr.depth - prev.depth) / maxSinkSpeedAt(curr.depth)
      expect(0.5 * gMin * dtAvail * dtAvail).toBeGreaterThan(crossing)
    }
  })

  it('diagnoses riding too tight separately from late flips', () => {
    const state = liveState(6)
    state.multiplier = 4
    state.x = PLAYER_RADIUS - 0.5
    state.vx = -8
    state.pull = 'left'
    step(state, { flip: false }, DT, createRng(1))
    expect(state.death?.cause).toBe('rode_too_tight')
    expect(summaryFor(state)).toMatch(/Rode too tight/i)
  })

  it('does not simulate once the run is over', () => {
    const state = liveState(7)
    state.x = -5
    step(state, { flip: false }, DT, createRng(1))
    const frozen = JSON.stringify(state)
    for (let i = 0; i < 100; i++) step(state, { flip: true }, DT, createRng(1))
    expect(JSON.stringify(state)).toBe(frozen)
  })

  it('is deterministic for identical seeds and inputs', () => {
    const play = () => {
      const state = liveState(8)
      const rng = createRng(8)
      for (let i = 0; i < 2000; i++) step(state, { flip: i % 50 === 0 }, DT, rng)
      return JSON.stringify(state)
    }
    expect(play()).toBe(play())
  })
})

describe('BALLAST tooth, arch and shrine mechanics', () => {
  const tooth: Obstacle = { depth: 500, side: 'left', reach: 58, height: 18, kind: 'tooth' }

  it('is at full reach across the middle of the tooth', () => {
    expect(reachAt(tooth, 500)).toBe(58)
    expect(reachAt(tooth, 500 - tooth.height * SHOULDER_ABOVE * 0.9)).toBe(58)
    expect(reachAt(tooth, 500 + tooth.height * SHOULDER_BELOW * 0.9)).toBe(58)
  })

  it('returns to the wall at both ends', () => {
    expect(reachAt(tooth, 500 - tooth.height)).toBe(0)
    expect(reachAt(tooth, 500 + tooth.height)).toBe(0)
    expect(reachAt(tooth, 500 + tooth.height * 2)).toBe(0)
  })

  it('never widens as you move away from the centre', () => {
    let previous = Infinity
    for (let t = 0; t <= 1; t += 0.02) {
      const value = reachAt(tooth, 500 + t * tooth.height)
      expect(value).toBeLessThanOrEqual(previous + 1e-9)
      previous = value
    }
  })

  it('sweeps back further above than below', () => {
    const above = reachAt(tooth, 500 - tooth.height * 0.5)
    const below = reachAt(tooth, 500 + tooth.height * 0.5)
    expect(above).toBeLessThan(below)
  })

  it('collision follows the drawn profile, not a bounding box', () => {
    const state = liveState(40)
    state.obstacles = [{ ...tooth }]
    state.depth = 500 + tooth.height * 0.92
    state.x = tooth.reach - 10
    expect(distanceToStone(state)).toBeGreaterThan(0)

    state.depth = 500
    expect(distanceToStone(state)).toBeLessThan(0)
  })

  it('arches check both opposing piers honestly', () => {
    const state = liveState(41)
    state.obstacles = [{
      depth: 500, side: 'left', reach: 42, oppositeReach: 28, height: 16, kind: 'arch',
    }]
    state.depth = 500
    // Centre of gap [42, 72] is 57 -> safe.
    state.x = 57
    expect(distanceToStone(state)).toBeGreaterThan(0)
    // Clipping the opposite (right) pier at x = 72 -> contact.
    state.x = 71
    expect(distanceToStone(state)).toBeLessThan(0)
  })

  it('claiming a votive censer awards tier-scaled bonus score and multiplier', () => {
    const state = liveState(42)
    state.obstacles = []
    state.generatedTo = 1e9
    state.depth = 298
    state.x = 64
    state.vx = 0
    state.shrines = [{
      x: 64, depth: 300, anchorX: 54, anchorDepth: 294, side: 'left',
      radius: 5.5, tier: 'tight', bonusBase: 230, multBoost: 0.85, claimed: false,
    }]
    const beforeScore = state.score
    const beforeMult = state.multiplier
    const events = step(state, { flip: false }, DT, createRng(1))
    expect(events.shrineClaimed).toBeDefined()
    expect(state.shrinesClaimed).toBe(1)
    expect(state.multiplier).toBeGreaterThan(beforeMult + 0.8)
    expect(state.score).toBeGreaterThan(beforeScore + 200)
  })
})

describe('BALLAST multiplier', () => {
  it('climbs only inside the proximity band', () => {
    const centre = liveState(20)
    centre.obstacles = []
    centre.shrines = []
    const rng = createRng(20)
    for (let i = 0; i < 200; i++) {
      centre.x = SHAFT_WIDTH / 2
      centre.vx = 0
      centre.generatedTo = 1e9
      step(centre, { flip: false }, DT, rng)
    }
    expect(centre.multiplier).toBeCloseTo(1, 3)

    const rider = liveState(20)
    rider.obstacles = []
    rider.shrines = []
    const rng2 = createRng(20)
    for (let i = 0; i < 200; i++) {
      rider.x = SHAFT_WIDTH - PLAYER_RADIUS - 2
      rider.vx = 0
      rider.generatedTo = 1e9
      step(rider, { flip: false }, DT, rng2)
      if (!rider.alive) break
    }
    expect(rider.multiplier).toBeGreaterThan(1.2)
  })

  it('a flip resets the multiplier', () => {
    const state = liveState(21)
    state.multiplier = 9
    step(state, { flip: true }, DT, createRng(1))
    expect(state.multiplier).toBe(1)
  })

  it('a double flip inside the grace window preserves the multiplier', () => {
    const state = liveState(22)
    state.multiplier = 9
    const rng = createRng(1)
    step(state, { flip: true }, DT, rng)
    expect(state.multiplier).toBe(1)
    const events = step(state, { flip: true }, DT, rng)
    expect(events.doubleFlip).toBe(true)
    expect(state.multiplier).toBe(9)
  })

  it('a second flip after the window does not restore the multiplier', () => {
    const state = liveState(23)
    state.multiplier = 9
    const rng = createRng(1)
    step(state, { flip: true }, DT, rng)
    for (let i = 0; i < Math.ceil(DOUBLE_FLIP_WINDOW / DT) + 4; i++) {
      step(state, { flip: false }, DT, rng)
    }
    const events = step(state, { flip: true }, DT, rng)
    expect(events.doubleFlip).toBeUndefined()
    expect(state.multiplier).toBe(1)
  })

  it('has diminishing returns above the soft cap', () => {
    const state = liveState(24)
    state.multiplier = 8
    const atCap = effectiveMultiplier(state)
    state.multiplier = 16
    const doubled = effectiveMultiplier(state)
    expect(doubled).toBeGreaterThan(atCap)
    expect(doubled).toBeLessThan(atCap * 2)
  })

  it('records where the best multiplier broke', () => {
    const state = liveState(25)
    state.multiplier = 7
    state.depth = 420
    step(state, { flip: true }, DT, createRng(1))
    expect(state.bestMultiplier).toBeCloseTo(7, 3)
    expect(state.bestMultiplierDepth).toBeCloseTo(420, 0)
  })
})

type Pilot = (state: BallastState, dt: number) => boolean

/** The next obstacle the player has to clear. */
function nextObstacle(state: BallastState): Obstacle | undefined {
  let next: Obstacle | undefined
  for (const obstacle of state.obstacles) {
    if (obstacle.depth + obstacle.height < state.depth) continue
    if (!next || obstacle.depth < next.depth) next = obstacle
  }
  return next
}

/**
 * Hold a line `margin` metres past the tip of the next tooth (or biased inside
 * an arch channel). A small margin skims the stone for maximum earning with no
 * room for error; a large one is safe but earns almost nothing.
 */
function makePilot(margin: number, seed: number): Pilot {
  const noise = createRng(seed + 5000)
  let sinceDecision = 0
  const REACTION = 0.075
  const SLOPPINESS = 3

  return (state, dt) => {
    sinceDecision += dt
    if (sinceDecision < REACTION) return false
    sinceDecision = 0

    const next = nextObstacle(state)
    let target = SHAFT_WIDTH / 2
    if (next) {
      const chan = obstacleChannel(next)
      if (next.kind === 'arch') {
        const safeLeft = chan.left + PLAYER_RADIUS
        const safeRight = chan.right - PLAYER_RADIUS
        const mid = (safeLeft + safeRight) / 2
        // Bold pilots hug the closer pier; timid pilots aim straight down the centre.
        target = next.side === 'left'
          ? Math.min(mid, safeLeft + margin)
          : Math.max(mid, safeRight - margin)
      } else {
        target = next.side === 'left'
          ? Math.min(SHAFT_WIDTH - PLAYER_RADIUS, chan.left + PLAYER_RADIUS + margin)
          : Math.max(PLAYER_RADIUS, chan.right - PLAYER_RADIUS - margin)
      }
    }

    const g = lateralGravityAt(state.depth)
    const perceivedX = state.x + noise.range(-SLOPPINESS, SLOPPINESS)
    const stopping = perceivedX
      + Math.sign(state.vx) * (state.vx * state.vx) / (2 * g)

    return (state.pull === 'right' && stopping > target)
      || (state.pull === 'left' && stopping < target)
  }
}

/** Ignores the slalom entirely and tries to sit in the middle of the shaft. */
function centrePilot(): Pilot {
  return (state) => {
    const middle = SHAFT_WIDTH / 2
    return (state.pull === 'right' && state.x > middle)
      || (state.pull === 'left' && state.x < middle)
  }
}

/** Random tapping pilot — should lose handily to intentional play. */
function randomPilot(seed: number): Pilot {
  const rng = createRng(seed + 9000)
  return (_state, dt) => rng.chance(dt * 2.2)
}

const MARGINS = {
  reckless: 2,
  greedy: 5,
  balanced: 8,
  cautious: 16,
  timid: 30,
} as const

function playMargin(margin: number, seed: number, maxSeconds = 90): BallastState {
  const rng = createRng(seed)
  const state = createState(rng, { holding: false })
  const pilot = makePilot(margin, seed)
  const frames = Math.round(maxSeconds / DT)
  for (let frame = 0; frame < frames && state.alive; frame++) {
    step(state, { flip: pilot(state, DT) }, DT, rng)
  }
  return state
}

function playPilot(pilot: Pilot, seed: number, maxSeconds = 90): BallastState {
  const rng = createRng(seed)
  const state = createState(rng, { holding: false })
  const frames = Math.round(maxSeconds / DT)
  for (let frame = 0; frame < frames && state.alive; frame++) {
    step(state, { flip: pilot(state, DT) }, DT, rng)
  }
  return state
}

const SEEDS = 16

function averageMarginScore(margin: number): number {
  let total = 0
  for (let seed = 0; seed < SEEDS; seed++) total += playMargin(margin, seed).score
  return total / SEEDS
}

describe('BALLAST balance — no policy may dominate', () => {
  it('ignoring the slalom to sit in the centre scores almost nothing', () => {
    let centreTotal = 0
    for (let seed = 0; seed < SEEDS; seed++) {
      centreTotal += playPilot(centrePilot(), seed).score
    }
    const centre = centreTotal / SEEDS
    expect(averageMarginScore(MARGINS.balanced)).toBeGreaterThan(centre * 4)
  })

  it('has an interior optimum — neither extreme wins', () => {
    const balanced = averageMarginScore(MARGINS.balanced)
    expect(balanced).toBeGreaterThan(averageMarginScore(MARGINS.reckless))
    expect(balanced).toBeGreaterThan(averageMarginScore(MARGINS.timid))
  })

  it('leaning greedy pays better than playing it safe', () => {
    expect(averageMarginScore(MARGINS.greedy))
      .toBeGreaterThan(averageMarginScore(MARGINS.cautious))
  })

  it('beats random tapping decisively', () => {
    let randomTotal = 0
    for (let seed = 0; seed < SEEDS; seed++) {
      randomTotal += playPilot(randomPilot(seed), seed).score
    }
    expect(averageMarginScore(MARGINS.balanced)).toBeGreaterThan((randomTotal / SEEDS) * 3)
  })

  it('high-frequency flipping scores worse than a committed line', () => {
    let microTotal = 0
    for (let seed = 0; seed < SEEDS; seed++) {
      const base = makePilot(MARGINS.balanced, seed)
      let frame = 0
      const micro: Pilot = (state, dt) => {
        frame += 1
        return base(state, dt) || frame % 9 === 0
      }
      microTotal += playPilot(micro, seed).score
    }
    expect(averageMarginScore(MARGINS.balanced)).toBeGreaterThan(microTotal / SEEDS)
  })

  it('always double-flipping does not beat using it sparingly', () => {
    let doubleTotal = 0
    for (let seed = 0; seed < SEEDS; seed++) {
      const base = makePilot(MARGINS.balanced, seed)
      let frame = 0
      const spammer: Pilot = (state, dt) => {
        frame += 1
        return base(state, dt) || frame % 24 === 0 || frame % 24 === 1
      }
      doubleTotal += playPilot(spammer, seed).score
    }
    expect(averageMarginScore(MARGINS.balanced)).toBeGreaterThan(doubleTotal / SEEDS)
  })

  it('never flipping is the worst policy of all', () => {
    let neverTotal = 0
    for (let seed = 0; seed < SEEDS; seed++) {
      neverTotal += playPilot(() => false, seed).score
    }
    const never = neverTotal / SEEDS
    expect(averageMarginScore(MARGINS.balanced)).toBeGreaterThan(never)
    expect(averageMarginScore(MARGINS.cautious)).toBeGreaterThan(never)
  })

  it('every policy eventually dies — the shaft is not survivable forever', () => {
    for (const margin of Object.values(MARGINS)) {
      expect(playMargin(margin, 0, 400).alive).toBe(false)
    }
    expect(playPilot(centrePilot(), 0, 400).alive).toBe(false)
  })

  it('gives a reactive beginner with 280 ms input latency a ~10 s+ opening', () => {
    const times: number[] = []
    for (let seed = 0; seed < 30; seed++) {
      const noise = createRng(seed + 5000)
      let since = 0
      const queue: { t: number }[] = []
      const beginner: Pilot = (state, dt) => {
        for (const q of queue) q.t -= dt
        while (queue.length && queue[0]!.t <= 0) {
          queue.shift()
          since = 0
          return true
        }
        since += dt
        if (since < 0.15) return false
        since = 0
        const next = nextObstacle(state)
        let target = SHAFT_WIDTH / 2
        if (next) {
          const chan = obstacleChannel(next)
          target = next.kind === 'arch'
            ? (chan.left + chan.right) / 2
            : next.side === 'left'
              ? Math.min(SHAFT_WIDTH - PLAYER_RADIUS, chan.left + PLAYER_RADIUS + 16)
              : Math.max(PLAYER_RADIUS, chan.right - PLAYER_RADIUS - 16)
        }
        const g = lateralGravityAt(state.depth)
        const px = state.x + noise.range(-8, 8)
        const stop = px + Math.sign(state.vx) * (state.vx * state.vx) / (2 * g)
        const want = (state.pull === 'right' && stop > target) || (state.pull === 'left' && stop < target)
        if (want && !queue.length) queue.push({ t: 0.28 })
        return false
      }
      times.push(playPilot(beginner, seed, 60).elapsed)
    }
    times.sort((a, b) => a - b)
    const median = times[Math.floor(times.length / 2)]!
    expect(median).toBeGreaterThanOrEqual(10)
  })

  it('keeps balanced beating greedy and cautious under 200 ms human lead latency', () => {
    const makeAnticipating = (margin: number, seed: number): Pilot => {
      const rng = createRng(seed + 7000)
      let since = 0
      let pending = -1
      return (state, dt) => {
        if (pending >= 0) {
          pending -= dt
          if (pending < 0) {
            pending = -1
            since = 0
            return true
          }
        }
        since += dt
        if (since < 0.05 || pending >= 0) return false
        since = 0
        const next = nextObstacle(state)
        let target = SHAFT_WIDTH / 2
        if (next) {
          const chan = obstacleChannel(next)
          if (next.kind === 'arch') {
            const sl = chan.left + PLAYER_RADIUS
            const sr = chan.right - PLAYER_RADIUS
            const mid = (sl + sr) / 2
            target = next.side === 'left' ? Math.min(mid, sl + margin) : Math.max(mid, sr - margin)
          } else {
            target = next.side === 'left'
              ? Math.min(SHAFT_WIDTH - PLAYER_RADIUS, chan.left + PLAYER_RADIUS + margin)
              : Math.max(PLAYER_RADIUS, chan.right - PLAYER_RADIUS - margin)
          }
        }
        const g = lateralGravityAt(state.depth)
        const dir = state.pull === 'right' ? 1 : -1
        const vx = Math.max(-52, Math.min(52, state.vx + dir * g * 0.2))
        const x = state.x + ((state.vx + vx) / 2) * 0.2 + rng.range(-4, 4)
        const stop = x + Math.sign(vx) * (vx * vx) / (2 * g)
        const want = (state.pull === 'right' && stop > target) || (state.pull === 'left' && stop < target)
        if (want) pending = Math.max(0, 0.2 + rng.range(-0.06, 0.06))
        return false
      }
    }

    const avg = (margin: number) => {
      let total = 0
      for (let s = 0; s < 30; s++) total += playPilot(makeAnticipating(margin, s), s, 120).score
      return total / 30
    }
    const balanced = avg(8)
    expect(balanced).toBeGreaterThan(avg(5))
    expect(balanced).toBeGreaterThan(avg(16))
  })

  it('hooking every tight censer after clearing the tip stays within ±15% of ignoring them at 200 ms, and cautious+tight never beats balanced', () => {
    const makeHookPilot = (margin: number, seed: number, hookTight: boolean): Pilot => {
      const rng = createRng(seed + 7000)
      let since = 0
      let pending = -1
      return (state, dt) => {
        if (pending >= 0) {
          pending -= dt
          if (pending < 0) {
            pending = -1
            since = 0
            return true
          }
        }
        since += dt
        if (since < 0.05 || pending >= 0) return false
        since = 0
        const nx = nextObstacle(state)
        let target = SHAFT_WIDTH / 2
        if (nx) {
          const ch = obstacleChannel(nx, state.zones)
          if (nx.kind === 'arch') {
            const sl = ch.left + PLAYER_RADIUS
            const sr = ch.right - PLAYER_RADIUS
            const mid = (sl + sr) / 2
            target = nx.side === 'left' ? Math.min(mid, sl + margin) : Math.max(mid, sr - margin)
          } else {
            target = nx.side === 'left'
              ? Math.min(SHAFT_WIDTH - PLAYER_RADIUS, ch.left + PLAYER_RADIUS + margin)
              : Math.max(PLAYER_RADIUS, ch.right - PLAYER_RADIUS - margin)
          }
        }
        if (hookTight) {
          let sh: (typeof state.shrines)[number] | undefined
          for (const candidate of state.shrines) {
            if (candidate.claimed || candidate.tier !== 'tight' || candidate.depth < state.depth - 2) continue
            if (!sh || candidate.depth < sh.depth) sh = candidate
          }
          if (sh && sh.depth - state.depth < 40) {
            const spur = state.obstacles.find((o) => Math.abs(o.depth + o.height + 11 - sh!.depth) < 0.01)
            const lead = state.depth + state.sinkSpeed * 0.3
            if (spur && lead > spur.depth + spur.height * 0.55) target = sh.x
          }
        }
        const g = lateralGravityAt(state.depth)
        const cur = currentForceAt(state.zones, state.depth)
        const dir = state.pull === 'right' ? 1 : -1
        const vx = Math.max(-52, Math.min(52, state.vx + (dir * g + cur) * 0.2))
        const x = state.x + ((state.vx + vx) / 2) * 0.2 + rng.range(-4, 4)
        const gb = Math.max(5, g - Math.sign(vx) * cur)
        const stop = x + Math.sign(vx) * (vx * vx) / (2 * gb)
        const want = (state.pull === 'right' && stop > target) || (state.pull === 'left' && stop < target)
        if (want) pending = Math.max(0, 0.2 + rng.range(-0.06, 0.06))
        return false
      }
    }

    const avg = (margin: number, hookTight: boolean) => {
      let total = 0
      const seeds = 40
      for (let s = 0; s < seeds; s++) {
        total += playPilot(makeHookPilot(margin, s, hookTight), s, 180).score
      }
      return total / seeds
    }

    const balancedIgnore = avg(8, false)
    const balancedTight = avg(8, true)
    const cautiousTight = avg(16, true)

    // Hooking every tight censer at 200 ms must stay within ±15% of ignoring them (a real trade-off, never a free double-score).
    expect(balancedTight).toBeGreaterThanOrEqual(balancedIgnore * 0.85)
    expect(balancedTight).toBeLessThanOrEqual(balancedIgnore * 1.15)
    // Cautious play + tight censers must not overtake balanced stone-riding.
    expect(cautiousTight).toBeLessThanOrEqual(balancedIgnore * 1.02)
  })
})
