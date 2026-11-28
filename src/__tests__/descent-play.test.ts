import { describe, it, expect } from 'vitest'
import { createRng } from '../lib/prng.ts'
import { clamp } from '../lib/math.ts'
import {
  MAX_SAFE_SPEED,
  SHIP_RADIUS,
  createState,
  nextCavern,
  padAt,
  padEffectiveRefuel,
  step,
  terrainHeightAt,
  type DescentInput,
  type DescentState,
} from '../games/descent/simulation.ts'

const DT = 1 / 120

function released(state: DescentState): DescentState {
  state.holding = false
  return state
}
/**
 * A PD autopilot: hold altitude while translating toward the pad, level out
 * once lined up, then descend at a rate that shrinks with altitude. It exists
 * to prove a landing is actually achievable with the tuned constants — if the
 * flight model is unflyable, this test fails. `aimError` shifts where it
 * thinks the pad centre is, standing in for a human pilot's misjudgement. imError offsets where it thinks
 * the pad centre is, standing in for a human pilot's misjudgement.
 */
function autopilot(state: DescentState, targetMultiplier: number, aimError = 0): DescentInput {
  const ship = state.ship
  const pad = state.terrain.pads.find((p) => p.multiplier === targetMultiplier)
  const input: DescentInput = {
    rotateLeft: false, rotateRight: false, thrust: false, survey: false, hardBurn: false,
  }
  if (!pad) return input

  const padX = (pad.left + pad.right) / 2 + aimError
  const dx = padX - ship.x
  const linedUp = Math.abs(dx) < 0.5

  // Lean to translate: desired lateral velocity, converted into a tilt target.
  const desiredVx = clamp(dx * 0.6, -3, 3)
  const desiredAngle = linedUp && Math.abs(ship.vx) < 0.5
    ? 0
    : clamp((desiredVx - ship.vx) * 0.12, -0.32, 0.32)

  // Steering is rate-controlled with a levelling gyro, so the autopilot leans
  // by pulsing the steer keys toward a target angle, as a thumb would.
  const angleError = desiredAngle - ship.angle
  const control = angleError * 5
  if (control > 0.08) input.rotateRight = true
  else if (control < -0.08) input.rotateLeft = true

  const ground = terrainHeightAt(state.terrain, ship.x)
  const altitude = ground - (ship.y + SHIP_RADIUS)

  // Hold a safe cruise height until lined up, then ease down onto the pad.
  const desiredVy = linedUp
    ? clamp(0.25 + altitude * 0.35, 0.25, 2.5)
    : clamp((altitude - 14) * 0.8, -2.5, 2.5)

  if (ship.vy > desiredVy && Math.abs(ship.angle) < 0.7) input.thrust = true
  return input
}

function flyTo(seed: number, multiplier: number, seconds = 60, aimError = 0) {
  const rng = createRng(seed)
  const state = released(createState(rng, seed))
  const steps = Math.round(seconds / DT)
  for (let i = 0; i < steps && state.phase === 'flying'; i++) {
    step(state, autopilot(state, multiplier, aimError), DT, rng)
  }
  return state
}

describe('DESCENT playability', () => {
  it('an autopilot can land on the wide pad from most starts', () => {
    let landed = 0
    for (let seed = 0; seed < 12; seed++) {
      if (flyTo(seed, 1).phase === 'landed') landed += 1
    }
    // The flight model must be flyable; a simple controller should mostly cope.
    expect(landed).toBeGreaterThanOrEqual(9)
  })

  it('landings are within the safe envelope, not lucky wrecks', () => {
    for (let seed = 0; seed < 12; seed++) {
      const state = flyTo(seed, 1)
      if (state.phase !== 'landed') continue
      const landing = state.lastLanding!
      expect(landing.speed).toBeLessThanOrEqual(MAX_SAFE_SPEED)
      expect(landing.padMultiplier).toBeGreaterThan(0)
      expect(state.score).toBeGreaterThan(0)
    }
  })

  it('the narrow x8 pad punishes misjudgement that the wide one forgives', () => {
    // The same spread of aiming errors, from dead centre to a metre and a bit
    // off. The wide pad absorbs all of it; the x8 only the best of it.
    let wide = 0
    let narrow = 0
    for (let seed = 0; seed < 12; seed++) {
      const aimError = ((seed % 7) - 3) * 0.4
      if (flyTo(seed, 1, 60, aimError).phase === 'landed') wide += 1
      if (flyTo(seed, 8, 60, aimError).phase === 'landed') narrow += 1
    }
    expect(wide).toBeGreaterThan(narrow)
    expect(narrow).toBeGreaterThan(0)
  })

  it('fuel is a real budget across a multi-cavern run', () => {
    const rng = createRng(3)
    const state = released(createState(rng, 3))
    let caverns = 0
    for (let attempt = 0; attempt < 6; attempt++) {
      const steps = Math.round(60 / DT)
      for (let i = 0; i < steps && state.phase === 'flying'; i++) {
        step(state, autopilot(state, 1), DT, rng)
      }
      if (state.phase !== 'landed') break
      caverns += 1
      nextCavern(state, rng)
      released(state)
    }
    expect(caverns).toBeGreaterThan(0)
    // No refills: fuel only ever goes down.
    expect(state.fuel).toBeLessThan(100)
  })

  it('a drone that never thrusts always wrecks', () => {
    for (let seed = 0; seed < 8; seed++) {
      const rng = createRng(seed)
      const state = released(createState(rng, seed))
      const idle: DescentInput = {
        rotateLeft: false, rotateRight: false, thrust: false, survey: false, hardBurn: false,
      }
      for (let i = 0; i < Math.round(30 / DT) && state.phase === 'flying'; i++) {
        step(state, idle, DT, rng)
      }
      expect(state.phase).toBe('wrecked')
    }
  })

  it('the ship stays inside the world for an entire flight', () => {
    for (let seed = 0; seed < 8; seed++) {
      const rng = createRng(seed)
      const state = released(createState(rng, seed))
      for (let i = 0; i < Math.round(30 / DT) && state.phase === 'flying'; i++) {
        step(state, autopilot(state, 3), DT, rng)
        expect(state.ship.x).toBeGreaterThanOrEqual(SHIP_RADIUS - 0.001)
        expect(state.ship.x).toBeLessThanOrEqual(80 - SHIP_RADIUS + 0.001)
        expect(Number.isFinite(state.ship.y)).toBe(true)
      }
    }
  })

  it('never reports a landing off a pad', () => {
    for (let seed = 0; seed < 12; seed++) {
      const state = flyTo(seed, 3)
      if (state.phase === 'landed') {
        expect(padAt(state.terrain, state.ship.x)).toBeDefined()
      }
    }
  })
})

/**
 * A capable pilot: flies low and direct, clearing only the rock in its way, the
 * way a practised human does. `aim` is its misjudgement of the pad centre.
 */
function efficientPilot(state: DescentState, multiplier: number, aim: number): DescentInput {
  const ship = state.ship
  const input: DescentInput = {
    rotateLeft: false, rotateRight: false, thrust: false, survey: false, hardBurn: false,
  }
  const pad = state.terrain.pads.find((p) => p.multiplier === multiplier)
  if (!pad) return input
  const padX = (pad.left + pad.right) / 2 + aim
  const dx = padX - ship.x
  const linedUp = Math.abs(dx) < 0.4
  const desiredVx = clamp(dx * 0.9, -5, 5)
  const desiredAngle = linedUp && Math.abs(ship.vx) < 0.4 ? 0 : clamp((desiredVx - ship.vx) * 0.2, -0.45, 0.45)
  const control = (desiredAngle - ship.angle) * 5
  if (control > 0.08) input.rotateRight = true
  else if (control < -0.08) input.rotateLeft = true
  let peak = Infinity
  for (let x = Math.min(ship.x, padX); x <= Math.max(ship.x, padX); x += 0.5) {
    peak = Math.min(peak, terrainHeightAt(state.terrain, x))
  }
  const clearance = peak - (ship.y + SHIP_RADIUS)
  const abovePad = pad.y - (ship.y + SHIP_RADIUS)
  const desiredVy = linedUp || Math.abs(dx) < 1
    ? clamp(0.6 + abovePad * 0.35, 0.6, 3.2)
    : clamp((clearance - 4) * 0.7, -2.5, 4)
  if (ship.vy > desiredVy && Math.abs(ship.angle) < 0.8) input.thrust = true
  return input
}

function expedition(seed: number, choose: (state: DescentState) => number) {
  const rng = createRng(seed)
  const state = released(createState(rng, seed))
  const aims = createRng(seed * 31 + 7)
  const fuelAfter: number[] = []
  for (let cavern = 0; cavern < 40; cavern++) {
    const multiplier = choose(state)
    const aim = aims.range(-0.5, 0.5)
    for (let i = 0; i < 60 / DT && state.phase === 'flying'; i++) {
      step(state, efficientPilot(state, multiplier, aim), DT, rng)
    }
    if (state.phase !== 'landed') break
    fuelAfter.push(state.fuel)
    nextCavern(state, rng)
    released(state)
  }
  return { score: state.score, caverns: state.cavern, fuelAfter }
}

/**
 * Read THIS cavern's live fuel supply and alternate chasm gambles with whichever
 * pad (full x1 depot or boosted x3 outpost) actually carries the fuel reserve.
 */
function readCaveSupply(state: DescentState): number {
  const depot = state.terrain.pads.find((p) => p.multiplier === 1)!
  const outpost = state.terrain.pads.find((p) => p.multiplier === 3)!
  const bestFuelPad = padEffectiveRefuel(outpost) >= padEffectiveRefuel(depot) ? 3 : 1
  return state.landings % 2 === 0 ? 8 : bestFuelPad
}

/** Rote counter ignoring each cavern's fuel supply (always alternates x8 and x1). */
function roteAlternate(state: DescentState): number {
  return state.landings % 2 === 0 ? 8 : 1
}

/** Blindly drop onto whichever pad is horizontally closest, ignoring fuel. */
function nearestPad(state: DescentState): number {
  let best = 1
  let bestDist = Infinity
  for (const pad of state.terrain.pads) {
    const d = Math.abs((pad.left + pad.right) / 2 - state.ship.x)
    if (d < bestDist) {
      bestDist = d
      best = pad.multiplier
    }
  }
  return best
}

describe('DESCENT fuel clock', () => {
  it('reading cavern supply and tank beats rote alternation, nearest-pad, and single-pad play', () => {
    let safeScore = 0
    let outpostScore = 0
    let nearestScore = 0
    let chasmScore = 0
    let roteScore = 0
    let caveReaderScore = 0
    for (let seed = 0; seed < 24; seed++) {
      const safe = expedition(seed, () => 1)
      expect(safe.caverns).toBeLessThan(25)
      expect(Math.min(...safe.fuelAfter.slice(3, 10))).toBeLessThan(70)
      safeScore += safe.score
      outpostScore += expedition(seed, () => 3).score
      nearestScore += expedition(seed, nearestPad).score
      chasmScore += expedition(seed, () => 8).score
      roteScore += expedition(seed, roteAlternate).score
      caveReaderScore += expedition(seed, readCaveSupply).score
    }
    expect(caveReaderScore).toBeGreaterThan(roteScore * 1.15)
    expect(caveReaderScore).toBeGreaterThan(nearestScore * 1.2)
    expect(caveReaderScore).toBeGreaterThan(outpostScore * 1.15)
    expect(caveReaderScore).toBeGreaterThan(safeScore * 2.5)
    expect(caveReaderScore).toBeGreaterThan(chasmScore * 1.8)
    // x3 is genuinely viable — never a dead option.
    expect(outpostScore).toBeGreaterThan(safeScore * 1.5)
  })

  it('ramps difficulty smoothly across caverns 1-3 without a cliff, and cavern 2 needs steering', () => {
    const idle: DescentInput = {
      rotateLeft: false, rotateRight: false, thrust: false, survey: false, hardBurn: false,
    }
    const noviceLands = (depth: number, seeds = 40) => {
      let landed = 0
      const stepDt = 1 / 60
      for (let seed = 0; seed < seeds; seed++) {
        const rng = createRng(seed)
        const st = createState(rng, seed)
        for (let c = 0; c < depth; c++) nextCavern(st, rng)
        released(st)
        const b = createRng(seed * 7 + 1)
        const hist: { vy: number; x: number }[] = []
        let thrust = false
        let steer = 0
        let steerT = 0
        for (let i = 0; i < Math.round(60 / stepDt) && st.phase === 'flying'; i++) {
          hist.push({ vy: st.ship.vy, x: st.ship.x })
          const seen = hist[Math.max(0, hist.length - 1 - Math.round(0.25 / stepDt))]!
          if (seen.vy > 3) thrust = true
          else if (seen.vy < 0.2) thrust = false
          steerT -= stepDt
          if (steerT <= 0) {
            steerT = b.range(0.2, 0.6)
            const pad = st.terrain.pads.find((p) => p.multiplier === 1)!
            const dx = (pad.left + pad.right) / 2 - seen.x
            steer = Math.abs(dx) < 2 ? 0 : Math.sign(dx)
            if (b.chance(0.15)) steer = b.chance(0.5) ? 1 : -1
          }
          const tilt = st.ship.angle
          step(st, {
            ...idle,
            thrust,
            rotateLeft: steer < 0 && tilt > -0.3,
            rotateRight: steer > 0 && tilt < 0.3,
          }, stepDt, rng)
        }
        if (st.phase === 'landed') landed += 1
      }
      return landed
    }

    const blindTapLands = (depth: number, seeds = 40) => {
      let landed = 0
      const stepDt = 1 / 60
      for (let seed = 0; seed < seeds; seed++) {
        const rng = createRng(seed)
        const st = createState(rng, seed)
        for (let c = 0; c < depth; c++) nextCavern(st, rng)
        released(st)
        for (let i = 0; i < Math.round(40 / stepDt) && st.phase === 'flying'; i++) {
          step(st, { ...idle, thrust: (i * stepDt) % 0.6 < 0.24 }, stepDt, rng)
        }
        if (st.phase === 'landed') landed += 1
      }
      return landed
    }

    const c1 = noviceLands(0)
    const c2 = noviceLands(1)
    const c3 = noviceLands(2)
    const c5 = noviceLands(4)
    expect(c1).toBeGreaterThanOrEqual(30)
    expect(c2).toBeGreaterThanOrEqual(Math.floor(c1 * 0.6))
    // No cliff at cavern 3 either!
    expect(c3).toBeGreaterThanOrEqual(Math.floor(c2 * 0.6))
    expect(c3).toBeGreaterThan(c5)
    // Cavern 1 welcomes blind tapping; Cavern 2 requires steering.
    expect(blindTapLands(0)).toBeGreaterThanOrEqual(35)
    expect(blindTapLands(1)).toBeLessThan(15)
  })

  it('welcomes beginners on Cavern 1 while escalating so random play fails deeper down', () => {
    const idle: DescentInput = {
      rotateLeft: false, rotateRight: false, thrust: false, survey: false, hardBurn: false,
    }
    let tapLands = 0
    let randomC0Lands = 0
    let randomC2Lands = 0

    for (let seed = 0; seed < 40; seed++) {
      // Casual rhythmic THRUST tapping (no steering) on Cavern 1.
      const tapRng = createRng(seed)
      const tapState = released(createState(tapRng, seed))
      for (let i = 0; i < Math.round(30 / DT) && tapState.phase === 'flying'; i++) {
        step(tapState, { ...idle, thrust: (i * DT) % 0.6 < 0.24 }, DT, tapRng)
      }
      if (tapState.phase === 'landed') tapLands += 1

      // Random mashing on Cavern 1 vs Cavern 3.
      for (const depth of [0, 2] as const) {
        const rng = createRng(seed)
        const bot = createRng(seed * 97 + 13)
        const st = createState(rng, seed)
        for (let c = 0; c < depth; c++) nextCavern(st, rng)
        released(st)
        let hold = 0
        let cur = { ...idle }
        for (let i = 0; i < Math.round(35 / DT) && st.phase === 'flying'; i++) {
          hold -= DT
          if (hold <= 0) {
            hold = bot.range(0.12, 0.35)
            cur = {
              rotateLeft: bot.chance(0.18),
              rotateRight: bot.chance(0.18),
              thrust: bot.chance(0.42),
              survey: false,
              hardBurn: false,
            }
          }
          step(st, cur, DT, rng)
        }
        if (st.phase === 'landed') {
          if (depth === 0) randomC0Lands += 1
          else randomC2Lands += 1
        }
      }
    }

    expect(tapLands).toBeGreaterThanOrEqual(35)
    expect(randomC0Lands).toBeGreaterThan(0)
    expect(randomC0Lands).toBeGreaterThan(randomC2Lands)
  })
})
