import { describe, it, expect } from 'vitest'
import { createRng } from '../lib/prng.ts'
import {
  BEACON_FUEL,
  BEACON_POINTS,
  CEILING_SAFE_SPEED,
  FUEL_CAPACITY,
  GRAVITY,
  GROUND_EFFECT_HEIGHT,
  LEG_SPREAD,
  LEVEL_RATE,
  MAX_SAFE_SPEED,
  MAX_CLIMB,
  MAX_SAFE_TILT,
  MAX_TILT,
  MIN_CLEARANCE,
  PAD_LIP,
  PERFECT_SPEED,
  PERFECT_TILT,
  REFUEL_BASE,
  REFUEL_PERFECT,
  REFUEL_QUALITY,
  ROTATE_RATE,
  SHIP_RADIUS,
  SPARE_DRONES,
  SPAWN_DEPTH,
  STRANDED_AFTER,
  TERRAIN_STEP,
  WORLD_WIDTH,
  approachQuality,
  altitude,
  biomeFor,
  canDeploySpare,
  createState,
  createTerrain,
  deploySpare,
  groundUnderLegs,
  nextCavern,
  normaliseAngle,
  padAt,
  padEffectiveRefuel,
  padFuelPips,
  padRefuel,
  padUnderLegs,
  refuelScale,
  step,
  terrainCeilingAt,
  terrainHeightAt,
  type DescentInput,
  type DescentState,
} from '../games/descent/simulation.ts'
import { summaryFor } from '../games/descent/index.ts'

const DT = 1 / 120
const IDLE: DescentInput = {
  rotateLeft: false, rotateRight: false, thrust: false, survey: false, hardBurn: false,
}

/** Skip the hold at the top of the cavern, as if the pilot had taken control. */
function released(state: DescentState): DescentState {
  state.holding = false
  return state
}

function run(state: DescentState, seconds: number, input: DescentInput = IDLE, seed = 1) {
  const rng = createRng(seed)
  const events = []
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    events.push(step(state, input, DT, rng))
  }
  return events
}

describe('DESCENT terrain', () => {
  it('is deterministic for a seed', () => {
    const a = createTerrain(createRng(42), 0)
    const b = createTerrain(createRng(42), 0)
    expect(a.heights).toEqual(b.heights)
    expect(a.pads).toEqual(b.pads)
  })

  it('differs between seeds', () => {
    const a = createTerrain(createRng(1), 0)
    const b = createTerrain(createRng(2), 0)
    expect(a.heights).not.toEqual(b.heights)
  })

  it('always produces the three pad tiers', () => {
    for (let seed = 0; seed < 40; seed++) {
      const terrain = createTerrain(createRng(seed), 0)
      const multipliers = terrain.pads.map((p) => p.multiplier).sort((a, b) => a - b)
      expect(multipliers).toEqual([1, 3, 8])
    }
  })

  it('makes richer pads narrower', () => {
    for (let seed = 0; seed < 20; seed++) {
      const terrain = createTerrain(createRng(seed), 0)
      const byMultiplier = new Map(terrain.pads.map((p) => [p.multiplier, p.right - p.left]))
      const wide = byMultiplier.get(1) ?? 0
      const medium = byMultiplier.get(3) ?? 0
      const narrow = byMultiplier.get(8) ?? 0
      expect(wide).toBeGreaterThan(medium)
      expect(medium).toBeGreaterThan(narrow)
    }
  })

  it('keeps pads inside the world and truly flat', () => {
    for (let seed = 0; seed < 20; seed++) {
      const terrain = createTerrain(createRng(seed), 0)
      for (const pad of terrain.pads) {
        expect(pad.left).toBeGreaterThanOrEqual(0)
        expect(pad.right).toBeLessThanOrEqual(WORLD_WIDTH)
        const samples = 6
        for (let i = 0; i <= samples; i++) {
          const x = pad.left + ((pad.right - pad.left) * i) / samples
          expect(terrainHeightAt(terrain, x)).toBeCloseTo(pad.y, 4)
        }
      }
    }
  })

  it('pads do not overlap', () => {
    for (let seed = 0; seed < 30; seed++) {
      const pads = [...createTerrain(createRng(seed), 0).pads].sort((a, b) => a.left - b.left)
      for (let i = 1; i < pads.length; i++) {
        expect(pads[i]!.left).toBeGreaterThan(pads[i - 1]!.right)
      }
    }
  })

  it('padAt finds a pad only within its span', () => {
    const terrain = createTerrain(createRng(3), 0)
    const pad = terrain.pads[0]!
    expect(padAt(terrain, (pad.left + pad.right) / 2)).toBe(pad)
    expect(padAt(terrain, pad.left - TERRAIN_STEP * 4)).not.toBe(pad)
  })
})

describe('DESCENT flight model', () => {
  it('falls under gravity with no thrust', () => {
    const state = released(createState(createRng(5), 5))
    const before = state.ship.vy
    run(state, 0.5)
    expect(state.ship.vy).toBeGreaterThan(before)
    expect(state.ship.vy).toBeCloseTo(before + GRAVITY * 0.5, 1)
  })

  it('thrust opposes gravity and burns fuel', () => {
    const state = released(createState(createRng(5), 5))
    state.ship.angle = 0
    state.ship.vy = 0
    run(state, 0.6, { ...IDLE, thrust: true })
    expect(state.fuel).toBeLessThan(FUEL_CAPACITY)
    // With ramping, half a second of thrust should already beat gravity.
    expect(state.ship.vy).toBeLessThan(GRAVITY * 0.6)
  })

  it('hard burn costs materially more fuel than normal thrust', () => {
    const normal = released(createState(createRng(5), 5))
    run(normal, 1, { ...IDLE, thrust: true })
    const hard = released(createState(createRng(5), 5))
    run(hard, 1, { ...IDLE, hardBurn: true })
    expect(FUEL_CAPACITY - hard.fuel).toBeGreaterThan((FUEL_CAPACITY - normal.fuel) * 2)
  })

  it('steering is rate-controlled: the turn stops when the key is let go', () => {
    const state = released(createState(createRng(6), 6))
    run(state, 0.3, { ...IDLE, rotateLeft: true })
    expect(state.ship.angularVelocity).toBeLessThan(-ROTATE_RATE * 0.9)
    const leaned = state.ship.angle
    run(state, 0.4)
    // No lingering spin: the gyro is already easing the hull back, not past.
    expect(Math.abs(state.ship.angularVelocity)).toBeLessThanOrEqual(LEVEL_RATE + 1e-9)
    expect(Math.abs(state.ship.angle)).toBeLessThan(Math.abs(leaned))
  })

  it('the gyro levels a released hull without overshooting', () => {
    const state = released(createState(createRng(6), 6))
    state.ship.angle = 0.8
    run(state, 2.5)
    expect(Math.abs(state.ship.angle)).toBeLessThan(0.01)
    expect(state.ship.angle).toBeGreaterThanOrEqual(-1e-6)
  })

  it('a held steer key cannot roll the drone past its tilt limit', () => {
    const state = released(createState(createRng(6), 6))
    run(state, 3, { ...IDLE, rotateRight: true })
    expect(state.ship.angle).toBeCloseTo(MAX_TILT, 6)
  })

  it('a pilot who holds THRUST and never lets go scrapes the roof, never dies on it', () => {
    // The first thing a new player does is press the big button and keep it
    // pressed. The climb governor keeps that below the roof's breaking speed.
    for (let seed = 0; seed < 12; seed++) {
      const rng = createRng(seed)
      const state = createState(rng, seed)
      for (let cavern = 0; cavern < 6; cavern++) {
        if (cavern > 0) nextCavern(state, rng)
        step(state, IDLE, DT, rng)
        let scraped = false
        for (let i = 0; i < Math.round(8 / DT); i++) {
          scraped = step(state, { ...IDLE, thrust: true }, DT, rng).scraped === true || scraped
          expect(state.ship.vy).toBeGreaterThanOrEqual(-MAX_CLIMB - 1e-9)
        }
        expect(state.holding).toBe(false)
        expect(scraped).toBe(true)
        expect(state.phase).toBe('flying')
        state.fuel = FUEL_CAPACITY
      }
    }
  })

  it('a hard burn can still drive the drone into the roof hard enough to break it', () => {
    const rng = createRng(4)
    const state = released(createState(rng, 4))
    run(state, 4, { ...IDLE, hardBurn: true })
    expect(state.phase).toBe('wrecked')
    expect(state.crash).toBe('roof')
  })

  it('a finger still down from the last cavern does not release the next hold', () => {
    const rng = createRng(5)
    const state = createState(rng, 5)
    run(state, 1, { ...IDLE, thrust: true, rotateLeft: true })
    expect(state.holding).toBe(true)
    step(state, IDLE, DT, rng)
    expect(step(state, { ...IDLE, thrust: true }, DT, rng).released).toBe(true)

    nextCavern(state, rng)
    run(state, 1, { ...IDLE, thrust: true })
    expect(state.holding).toBe(true)
  })

  it('SURVEY stops the clock in flight', () => {
    const state = released(createState(createRng(6), 6))
    run(state, 0.5)
    const before = JSON.stringify(state.ship)
    const fuel = state.fuel
    run(state, 2, { ...IDLE, survey: true, thrust: true })
    expect(JSON.stringify(state.ship)).toBe(before)
    expect(state.fuel).toBe(fuel)
    expect(state.surveying).toBe(true)
  })

  it('holds station until the pilot first touches a control', () => {
    const state = createState(createRng(6), 6)
    const start = { ...state.ship }
    run(state, 3, { ...IDLE, survey: true })
    expect(state.holding).toBe(true)
    expect(state.ship.y).toBe(start.y)
    expect(state.fuel).toBe(FUEL_CAPACITY)

    const events = step(state, { ...IDLE, thrust: true }, DT, createRng(1))
    expect(events.released).toBe(true)
    expect(state.holding).toBe(false)
  })

  it('throttle ramps rather than snapping to full', () => {
    const state = released(createState(createRng(7), 7))
    step(state, { ...IDLE, thrust: true }, DT, createRng(1))
    expect(state.ship.throttle).toBeGreaterThan(0)
    expect(state.ship.throttle).toBeLessThan(0.2)
  })

  it('cannot thrust once the tanks are dry', () => {
    const state = released(createState(createRng(8), 8))
    state.fuel = 0
    const before = state.ship.vy
    run(state, 0.4, { ...IDLE, thrust: true })
    expect(state.fuel).toBe(0)
    expect(state.ship.vy).toBeGreaterThan(before)
  })

  it('bounces off the cavern walls instead of ending the run', () => {
    const state = released(createState(createRng(9), 9))
    state.ship.x = SHIP_RADIUS + 0.05
    state.ship.vx = -8
    run(state, 0.1)
    expect(state.ship.x).toBeGreaterThanOrEqual(SHIP_RADIUS)
    expect(state.ship.vx).toBeGreaterThan(0)
    expect(state.phase).toBe('flying')
  })

  it('is deterministic for identical seeds and inputs', () => {
    const play = () => {
      const state = released(createState(createRng(1234), 1234))
      run(state, 2, { ...IDLE, thrust: true, rotateLeft: true }, 1234)
      return JSON.stringify(state)
    }
    expect(play()).toBe(play())
  })
})

/** Place the drone already in contact with a chosen pad at a given speed and tilt. */
function dropOnto(
  state: DescentState,
  multiplier: number,
  speed: number,
  tilt: number,
): DescentState {
  const pad = state.terrain.pads.find((p) => p.multiplier === multiplier)!
  state.ship.x = (pad.left + pad.right) / 2
  state.ship.y = pad.y - SHIP_RADIUS + 0.05
  state.ship.vx = 0
  state.ship.vy = speed
  state.ship.angle = tilt
  state.ship.angularVelocity = 0
  step(state, IDLE, DT, createRng(1))
  return state
}

describe('DESCENT landing', () => {
  it('a gentle upright touchdown on a pad succeeds', () => {
    const state = dropOnto(released(createState(createRng(11), 11)), 1, 0.5, 0)
    expect(state.phase).toBe('landed')
    expect(state.landings).toBe(1)
    expect(state.score).toBeGreaterThan(0)
  })

  it('too fast wrecks the drone', () => {
    const state = dropOnto(released(createState(createRng(11), 11)), 1, MAX_SAFE_SPEED + 2, 0)
    expect(state.phase).toBe('wrecked')
    expect(state.score).toBe(0)
  })

  it('too tilted wrecks the drone', () => {
    const state = dropOnto(released(createState(createRng(11), 11)), 1, 0.5, MAX_SAFE_TILT + 0.2)
    expect(state.phase).toBe('wrecked')
  })

  it('a slow touch on bare rock bumps instead of ending the run', () => {
    const state = released(createState(createRng(12), 12))
    // Find an x that is not on any pad, on fairly flat rock.
    let x = 2
    while (padAt(state.terrain, x) && x < WORLD_WIDTH - 2) x += 1
    state.ship.x = x
    state.ship.y = terrainHeightAt(state.terrain, x) - SHIP_RADIUS + 0.05
    state.ship.vy = 1.5
    state.ship.angle = 0
    const events = step(state, IDLE, DT, createRng(1))
    expect(state.phase).toBe('flying')
    expect(events.bumped ?? 0).toBeGreaterThan(0)
    expect(state.ship.vy).toBeLessThan(0)
    expect(state.score).toBe(0)
  })

  it('a fast hit on bare rock wrecks the drone', () => {
    const state = released(createState(createRng(12), 12))
    let x = 2
    while (padAt(state.terrain, x) && x < WORLD_WIDTH - 2) x += 1
    state.ship.x = x
    state.ship.y = terrainHeightAt(state.terrain, x) - SHIP_RADIUS + 0.05
    state.ship.vy = MAX_SAFE_SPEED + 1
    step(state, IDLE, DT, createRng(1))
    expect(state.phase).toBe('wrecked')
    expect(state.crash).toBe('impact')
  })

  it('a foot hanging over the deck edge is not a landing', () => {
    const state = released(createState(createRng(14), 14))
    const pad = state.terrain.pads.find((p) => p.multiplier === 8)!
    state.ship.x = pad.left + 0.1
    state.ship.y = groundUnderLegs(state) - SHIP_RADIUS + 0.05
    state.ship.vy = 0.5
    state.ship.angle = 0
    step(state, IDLE, DT, createRng(1))
    expect(padAt(state.terrain, state.ship.x)).toBe(pad)
    expect(padUnderLegs(state)).toBeUndefined()
    expect(state.phase).not.toBe('landed')
  })

  it('never lands with a foot propped on the spire beside the x8', () => {
    // Sweep the whole lip zone on both sides of the x8 across many caverns: any
    // landing must leave the belly sitting on the deck, not hanging above it.
    for (let seed = 0; seed < 60; seed++) {
      for (const cavern of [0, 3]) {
        const base = released(createState(createRng(seed), seed))
        base.terrain = createTerrain(createRng(seed * 7 + cavern), cavern)
        const pad = base.terrain.pads.find((p) => p.multiplier === 8)!
        const span = LEG_SPREAD
        for (const x of [pad.left + span - PAD_LIP, pad.right - span + PAD_LIP]) {
          const state = released(createState(createRng(seed), seed))
          state.terrain = base.terrain
          state.ship.x = x
          state.ship.angle = 0
          state.ship.y = groundUnderLegs(state) - SHIP_RADIUS + 0.02
          state.ship.vy = 0.4
          step(state, IDLE, DT, createRng(1))
          if (state.phase === 'landed') {
            expect(state.ship.y + SHIP_RADIUS).toBeCloseTo(pad.y, 3)
          }
        }
      }
    }
  })

  it('reports why a run ended', () => {
    const tilted = dropOnto(released(createState(createRng(11), 11)), 1, 0.5, MAX_SAFE_TILT + 0.2)
    expect(tilted.crash).toBe('tilted')
    const fast = dropOnto(released(createState(createRng(11), 11)), 1, MAX_SAFE_SPEED + 2, 0)
    expect(fast.crash).toBe('impact')
  })

  it('a perfect landing banks a permanent run multiplier', () => {
    const state = dropOnto(released(createState(createRng(13), 13)), 1, PERFECT_SPEED * 0.5, PERFECT_TILT * 0.5)
    expect(state.lastLanding?.perfect).toBe(true)
    expect(state.perfectLandings).toBe(1)
    expect(state.runMultiplier).toBe(2)
  })

  it('a merely safe landing does not raise the run multiplier', () => {
    const state = dropOnto(released(createState(createRng(13), 13)), 1, MAX_SAFE_SPEED * 0.8, 0)
    expect(state.phase).toBe('landed')
    expect(state.lastLanding?.perfect).toBe(false)
    expect(state.runMultiplier).toBe(1)
  })

  it('richer pads pay more for the same landing', () => {
    const cheap = dropOnto(released(createState(createRng(14), 14)), 1, 0.4, 0)
    const rich = dropOnto(released(createState(createRng(14), 14)), 8, 0.4, 0)
    expect(rich.score).toBeGreaterThan(cheap.score * 4)
  })

  it('softer landings pay more than harder ones', () => {
    const soft = dropOnto(released(createState(createRng(15), 15)), 3, 0.3, 0)
    const hard = dropOnto(released(createState(createRng(15), 15)), 3, MAX_SAFE_SPEED * 0.9, 0)
    expect(soft.score).toBeGreaterThan(hard.score)
  })

  it('unspent fuel increases the payout', () => {
    const full = dropOnto(released(createState(createRng(16), 16)), 3, 0.4, 0)
    const empty = released(createState(createRng(16), 16))
    empty.fuel = 0
    dropOnto(empty, 3, 0.4, 0)
    expect(full.score).toBeGreaterThan(empty.score)
  })

  it('the run multiplier compounds across landings', () => {
    const state = released(createState(createRng(17), 17))
    state.runMultiplier = 5
    dropOnto(state, 1, 0.4, 0)
    const boosted = state.score

    const plain = released(createState(createRng(17), 17))
    dropOnto(plain, 1, 0.4, 0)
    expect(boosted).toBeCloseTo(plain.score * 5, -1)
  })

  it('advances to a fresh, harder cavern after landing', () => {
    const state = dropOnto(released(createState(createRng(18), 18)), 1, 0.4, 0)
    const first = state.terrain.heights.slice()
    nextCavern(state, createRng(19))
    expect(state.cavern).toBe(1)
    expect(state.phase).toBe('flying')
    expect(state.terrain.heights).not.toEqual(first)
    expect(state.ship.y).toBeCloseTo(terrainCeilingAt(state.terrain, state.ship.x) + SPAWN_DEPTH, 6)
    expect(state.holding).toBe(true)
  })

  it('does not keep simulating once wrecked', () => {
    const state = dropOnto(released(createState(createRng(20), 20)), 1, MAX_SAFE_SPEED + 4, 0)
    const frozen = JSON.stringify(state)
    run(state, 1)
    expect(JSON.stringify(state)).toBe(frozen)
  })

  it('records the pad limits so feedback can show how close a landing was', () => {
    const state = dropOnto(released(createState(createRng(21), 21)), 3, 0.6, 0.05)
    expect(state.lastLanding?.speedLimit).toBeGreaterThan(state.lastLanding?.speed ?? Infinity)
    expect(state.lastLanding?.tiltLimit).toBeGreaterThan(PERFECT_TILT)
  })
})

describe('DESCENT spare drone', () => {
  it('lowers a spare into the same cave after the first wreck, keeping score and fuel', () => {
    const state = dropOnto(released(createState(createRng(22), 22)), 1, MAX_SAFE_SPEED + 3, 0)
    state.score = 1234
    const fuel = state.fuel
    const terrain = state.terrain
    expect(state.spares).toBe(SPARE_DRONES)
    expect(canDeploySpare(state)).toBe(true)

    expect(deploySpare(state, createRng(5))).toBe(true)
    expect(state.phase).toBe('flying')
    expect(state.holding).toBe(true)
    expect(state.onSpare).toBe(true)
    expect(state.spares).toBe(SPARE_DRONES - 1)
    expect(state.terrain).toBe(terrain)
    expect(state.score).toBe(1234)
    expect(state.fuel).toBe(fuel)
    expect(state.crash).toBeUndefined()
    expect(state.ship.y).toBeCloseTo(terrainCeilingAt(state.terrain, state.ship.x) + SPAWN_DEPTH, 6)
  })

  it('ends the run on a wreck once the spares are gone', () => {
    const state = dropOnto(released(createState(createRng(23), 23)), 1, MAX_SAFE_SPEED + 3, 0)
    deploySpare(state, createRng(5))
    dropOnto(released(state), 1, MAX_SAFE_SPEED + 3, 0)
    expect(state.phase).toBe('wrecked')
    expect(canDeploySpare(state)).toBe(false)
    expect(deploySpare(state, createRng(6))).toBe(false)
    expect(state.phase).toBe('wrecked')
  })

  it('cannot launch a spare on an empty tank or after being stranded', () => {
    const dry = released(createState(createRng(24), 24))
    dry.fuel = 0
    dropOnto(dry, 1, MAX_SAFE_SPEED + 3, 0)
    expect(dry.phase).toBe('wrecked')
    expect(deploySpare(dry, createRng(5))).toBe(false)

    const flying = released(createState(createRng(25), 25))
    expect(deploySpare(flying, createRng(5))).toBe(false)
    expect(flying.spares).toBe(SPARE_DRONES)
  })

  it('clears the spare flag on reaching the next cave', () => {
    const state = dropOnto(released(createState(createRng(26), 26)), 1, MAX_SAFE_SPEED + 3, 0)
    deploySpare(state, createRng(5))
    dropOnto(released(state), 1, 0.5, 0)
    expect(state.phase).toBe('landed')
    nextCavern(state, createRng(7))
    expect(state.onSpare).toBe(false)
  })
})

describe('DESCENT cavern roof', () => {
  it('always leaves a flyable gap between roof and floor', () => {
    // Roof and floor are independent noise fields, so nothing in generation
    // stops a stalactite growing into a spire and sealing the cave.
    for (let seed = 0; seed < 30; seed++) {
      for (const cavern of [0, 4, 9]) {
        const terrain = createTerrain(createRng(seed), cavern)
        for (let i = 0; i < terrain.heights.length; i++) {
          const gap = (terrain.heights[i] ?? 0) - (terrain.ceilings[i] ?? 0)
          expect(gap).toBeGreaterThanOrEqual(MIN_CLEARANCE - 1e-6)
        }
      }
    }
  })

  it('leaves a clear column of air above every pad', () => {
    for (let seed = 0; seed < 20; seed++) {
      const terrain = createTerrain(createRng(seed), 3)
      for (const pad of terrain.pads) {
        for (let x = pad.left; x <= pad.right; x += TERRAIN_STEP) {
          expect(pad.y - terrainCeilingAt(terrain, x)).toBeGreaterThan(MIN_CLEARANCE)
        }
      }
    }
  })

  it('spawns the drone below the roof rather than inside it', () => {
    for (let seed = 0; seed < 20; seed++) {
      const rng = createRng(seed)
      const state = released(createState(rng, seed))
      expect(state.ship.y - SHIP_RADIUS).toBeGreaterThan(terrainCeilingAt(state.terrain, state.ship.x))
      for (let i = 0; i < 6; i++) {
        nextCavern(state, rng)
        expect(state.ship.y - SHIP_RADIUS)
          .toBeGreaterThan(terrainCeilingAt(state.terrain, state.ship.x))
      }
    }
  })

  it('scrapes on a slow roof touch and wrecks on a fast one', () => {
    const rng = createRng(7)
    const slow = released(createState(rng, 7))
    slow.ship.y = terrainCeilingAt(slow.terrain, slow.ship.x) + SHIP_RADIUS + 0.3
    slow.ship.vx = 0
    slow.ship.vy = -1.6
    let scraped = false
    for (let i = 0; i < 120 && slow.phase === 'flying' && !scraped; i++) {
      scraped = step(slow, IDLE, DT, rng).scraped === true
    }
    expect(scraped).toBe(true)
    expect(slow.phase).toBe('flying')

    const fast = released(createState(createRng(7), 7))
    fast.ship.y = terrainCeilingAt(fast.terrain, fast.ship.x) + SHIP_RADIUS + 0.3
    fast.ship.vx = 0
    fast.ship.vy = -(CEILING_SAFE_SPEED + 2)
    for (let i = 0; i < 120 && fast.phase === 'flying'; i++) step(fast, IDLE, DT, rng)
    expect(fast.phase).toBe('wrecked')
  })

  it('roughens the cave as the run goes on', () => {
    // Averaged over seeds, because any single pair of caverns can buck it.
    const clearanceFor = (cavern: number) => {
      let total = 0
      let samples = 0
      for (let seed = 0; seed < 24; seed++) {
        const terrain = createTerrain(createRng(seed), cavern)
        for (let i = 0; i < terrain.heights.length; i++) {
          total += (terrain.heights[i] ?? 0) - (terrain.ceilings[i] ?? 0)
          samples += 1
        }
      }
      return total / samples
    }
    expect(clearanceFor(8)).toBeLessThan(clearanceFor(0))
  })
})

describe('DESCENT landing legs', () => {
  it('touches down on whichever leg reaches rock first', () => {
    const state = released(createState(createRng(11), 11))
    state.terrain.heights = state.terrain.heights.map(() => 40)
    // Raise the rock under the left leg only.
    const leftIndex = Math.round((20 - LEG_SPREAD) / TERRAIN_STEP)
    state.terrain.heights[leftIndex] = 30
    state.ship.x = 20
    state.ship.angle = 0
    expect(groundUnderLegs(state)).toBeLessThan(40)
  })

  it('reports altitude from the belly, not the centre', () => {
    const state = released(createState(createRng(12), 12))
    state.terrain.heights = state.terrain.heights.map(() => 40)
    state.ship.x = 20
    state.ship.y = 30
    expect(altitude(state)).toBeCloseTo(40 - 30 - SHIP_RADIUS, 5)
  })
})

describe('DESCENT fuel loop', () => {
  function landCleanly(state: DescentState, speed: number) {
    const pad = state.terrain.pads[0]!
    state.ship.x = (pad.left + pad.right) / 2
    state.ship.y = pad.y - SHIP_RADIUS - 0.12
    state.ship.angle = 0
    state.ship.angularVelocity = 0
    state.ship.vx = 0
    state.ship.vy = speed
    const rng = createRng(1)
    for (let i = 0; i < 400 && state.phase === 'flying'; i++) {
      const events = step(state, IDLE, DT, rng)
      if (events.landed || events.wrecked) return events
    }
    return {}
  }

  it('returns fuel in proportion to how well the landing was flown', () => {
    const soft = released(createState(createRng(21), 21))
    soft.fuel = 30
    const softResult = landCleanly(soft, 0.2).landed
    const hard = released(createState(createRng(21), 21))
    hard.fuel = 30
    const hardResult = landCleanly(hard, MAX_SAFE_SPEED * 0.7).landed

    expect(softResult).toBeDefined()
    expect(hardResult).toBeDefined()
    expect(softResult?.refuel ?? 0).toBeGreaterThan(hardResult?.refuel ?? 0)
    expect(soft.fuel).toBeGreaterThan(30)
  })

  it('never returns more fuel than the tank holds', () => {
    const state = released(createState(createRng(22), 22))
    state.fuel = FUEL_CAPACITY - 3
    const result = landCleanly(state, 0.2).landed
    expect(result).toBeDefined()
    expect(state.fuel).toBeLessThanOrEqual(FUEL_CAPACITY)
    expect(result?.refuel ?? 0).toBeLessThanOrEqual(3 + 1e-9)
  })

  it('a wreck returns nothing', () => {
    const state = released(createState(createRng(23), 23))
    state.fuel = 40
    state.ship.x = 2
    state.ship.y = terrainHeightAt(state.terrain, 2) - SHIP_RADIUS - 0.4
    state.ship.vy = MAX_SAFE_SPEED + 2
    const rng = createRng(1)
    let wrecked
    for (let i = 0; i < 400 && state.phase === 'flying'; i++) {
      wrecked = step(state, IDLE, DT, rng).wrecked ?? wrecked
    }
    expect(wrecked).toBeDefined()
    expect(state.fuel).toBe(40)
  })

  it('the best possible landing never refills the tank', () => {
    // If one great landing paid for the whole flight that reached it, fuel
    // would stop being the thing the run is spending and the loop would have
    // no floor. The drain has to be slowed by good flying, never reversed.
    const best = (REFUEL_BASE + REFUEL_QUALITY + REFUEL_PERFECT) * padRefuel(1)
    expect(best).toBeLessThan(FUEL_CAPACITY * 0.9)
  })

  it('the wide pad refuels more than the x8, which pays more points', () => {
    const wide = released(createState(createRng(24), 24))
    wide.fuel = 20
    const narrow = released(createState(createRng(24), 24))
    narrow.fuel = 20
    const onWide = dropOnto(wide, 1, 0.4, 0).lastLanding!
    const onNarrow = dropOnto(narrow, 8, 0.4, 0).lastLanding!
    expect(onWide.refuel).toBeGreaterThan(onNarrow.refuel * 1.5)
    expect(onNarrow.points).toBeGreaterThan(onWide.points * 4)
  })

  it('returns less fuel the deeper the run goes', () => {
    // Clearance bottoms out at MIN_CLEARANCE, so the cave alone can never end a
    // run: a pilot good enough to keep landing cleanly would descend forever.
    // The thinning tank is the clock that guarantees an ending.
    expect(refuelScale(0)).toBe(1)
    expect(refuelScale(8)).toBeLessThan(refuelScale(2))
    expect(refuelScale(200)).toBeGreaterThan(0)
    expect(refuelScale(200)).toBeLessThan(0.5)

    const shallow = released(createState(createRng(25), 25))
    shallow.fuel = 20
    const deep = released(createState(createRng(25), 25))
    deep.fuel = 20
    deep.cavern = 12
    expect((landCleanly(shallow, 0.2).landed?.refuel ?? 0))
      .toBeGreaterThan(landCleanly(deep, 0.2).landed?.refuel ?? 0)
  })
})

describe('DESCENT running dry', () => {
  it('a dead-stick landing on a pad still refuels and the run goes on', () => {
    const state = released(createState(createRng(26), 26))
    state.fuel = 0
    const pad = state.terrain.pads[0]!
    state.ship.x = (pad.left + pad.right) / 2
    state.ship.y = pad.y - SHIP_RADIUS - 0.1
    state.ship.vy = 0.6
    const rng = createRng(1)
    let landed
    for (let i = 0; i < 200 && state.phase === 'flying'; i++) {
      landed = step(state, { ...IDLE, thrust: true }, DT, rng).landed ?? landed
    }
    expect(landed?.onFumes).toBe(true)
    expect(state.phase).toBe('landed')
    expect(state.fuel).toBeGreaterThan(0)
  })

  it('a dry drone that comes to rest on bare rock is stranded', () => {
    const state = released(createState(createRng(27), 27))
    let x = 2
    while (padAt(state.terrain, x) && x < WORLD_WIDTH - 2) x += 1
    state.fuel = 0
    state.ship.x = x
    state.ship.y = terrainHeightAt(state.terrain, x) - SHIP_RADIUS - 0.2
    state.ship.vy = 0.5
    const rng = createRng(1)
    let stranded = false
    for (let i = 0; i < Math.round(4 / DT) && state.phase === 'flying'; i++) {
      stranded = step(state, { ...IDLE, thrust: true }, DT, rng).stranded === true || stranded
    }
    expect(stranded).toBe(true)
    expect(state.phase).toBe('stranded')
    expect(state.endedDry).toBe(true)
  })

  it('a drone with fuel can sit on rock and lift off again', () => {
    const state = released(createState(createRng(27), 27))
    let x = 2
    while (padAt(state.terrain, x) && x < WORLD_WIDTH - 2) x += 1
    state.ship.x = x
    state.ship.y = terrainHeightAt(state.terrain, x) - SHIP_RADIUS - 0.2
    run(state, STRANDED_AFTER * 3)
    expect(state.phase).toBe('flying')
    const resting = state.ship.y
    run(state, 1, { ...IDLE, thrust: true })
    expect(state.ship.y).toBeLessThan(resting - 0.5)
  })
})

describe('DESCENT ground effect', () => {
  it('reports how close the exhaust is to the rock', () => {
    const state = released(createState(createRng(31), 31))
    state.terrain.heights = state.terrain.heights.map(() => 40)
    state.ship.x = 20

    state.ship.y = 40 - SHIP_RADIUS - GROUND_EFFECT_HEIGHT * 2
    expect(step(state, IDLE, DT, createRng(1)).groundEffect).toBe(0)

    state.ship.y = 40 - SHIP_RADIUS - 0.4
    state.ship.vy = 0
    expect(step(state, IDLE, DT, createRng(1)).groundEffect ?? 0).toBeGreaterThan(0.8)
  })

  it('helps near the rock but never rescues a bad approach', () => {
    const lift = (start: number) => {
      const state = released(createState(createRng(32), 32))
      state.terrain.heights = state.terrain.heights.map(() => 40)
      state.ship.x = 20
      state.ship.y = start
      state.ship.vy = 0
      state.ship.throttle = 1
      const thrusting: DescentInput = { ...IDLE, thrust: true }
      step(state, thrusting, DT, createRng(1))
      return -state.ship.vy
    }
    const low = lift(40 - SHIP_RADIUS - 0.5)
    const high = lift(40 - SHIP_RADIUS - GROUND_EFFECT_HEIGHT * 3)
    expect(low).toBeGreaterThan(high)
    // Still a nudge, not a second engine.
    expect(low).toBeLessThan(high * 1.3)
  })
})

describe('DESCENT feedback', () => {  it('approach quality falls as speed rises', () => {
    const state = released(createState(createRng(21), 21))
    state.ship.vx = 0
    state.ship.vy = 0
    state.ship.angle = 0
    const calm = approachQuality(state)
    state.ship.vy = MAX_SAFE_SPEED * 0.95
    const rushed = approachQuality(state)
    expect(calm).toBeGreaterThan(rushed)
    expect(calm).toBeLessThanOrEqual(1)
    expect(rushed).toBeGreaterThanOrEqual(0)
  })

  it('approach quality falls as tilt rises', () => {
    const state = released(createState(createRng(21), 21))
    state.ship.vx = 0
    state.ship.vy = 0
    state.ship.angle = 0
    const level = approachQuality(state)
    state.ship.angle = MAX_SAFE_TILT * 0.9
    expect(approachQuality(state)).toBeLessThan(level)
  })

  it('normaliseAngle wraps into -PI..PI', () => {
    expect(normaliseAngle(0)).toBeCloseTo(0, 6)
    expect(normaliseAngle(Math.PI * 2)).toBeCloseTo(0, 6)
    expect(normaliseAngle(Math.PI * 2.5)).toBeCloseTo(Math.PI * 0.5, 6)
    expect(normaliseAngle(-Math.PI * 2.5)).toBeCloseTo(-Math.PI * 0.5, 6)
  })
})

describe('DESCENT biomes, updrafts and survey cores', () => {
  it('progresses through distinct cavern biomes as depth increases', () => {
    expect(biomeFor(0)).toBe('grotto')
    expect(biomeFor(1)).toBe('crystal')
    expect(biomeFor(2)).toBe('cistern')
    expect(biomeFor(3)).toBe('hollow')
    expect(biomeFor(4)).toBe('magma')
    expect(biomeFor(5)).toBe('crystal')
  })

  it('aligns the opening grotto drop directly over a wide central x1 depot', () => {
    for (let seed = 0; seed < 20; seed++) {
      const state = createState(createRng(seed), seed)
      const depot = state.terrain.pads.find((p) => p.multiplier === 1)!
      expect(state.ship.x).toBeGreaterThan(depot.left + 2)
      expect(state.ship.x).toBeLessThan(depot.right - 2)
      expect(depot.right - depot.left).toBeGreaterThan(13)
    }
  })

  it('places thermal updrafts clear of landing pads and provides gentle upward lift', () => {
    let found = 0
    for (let seed = 0; seed < 20; seed++) {
      const terrain = createTerrain(createRng(seed), 2)
      for (const updraft of terrain.updrafts) {
        found += 1
        for (const pad of terrain.pads) {
          const gap = Math.max(pad.left - updraft.x, updraft.x - pad.right)
          expect(gap).toBeGreaterThan(2)
        }
      }
    }
    expect(found).toBeGreaterThan(0)

    const rng = createRng(4)
    const state = released(createState(rng, 4))
    nextCavern(state, rng)
    released(state)
    const updraft = state.terrain.updrafts[0]!
    expect(updraft).toBeDefined()
    state.ship.x = updraft.x
    state.ship.y = (updraft.topY + updraft.bottomY) / 2
    state.ship.vy = 0
    const ev = step(state, IDLE, DT, rng)
    expect(ev.inUpdraft).toBe(true)
    // Lift counters most of gravity so fall acceleration is noticeably gentler.
    expect(state.ship.vy).toBeLessThan(GRAVITY * DT * 0.5)
  })

  it('collects a floating survey core once for points and fuel', () => {
    const rng = createRng(7)
    const state = released(createState(rng, 7))
    const beacon = state.terrain.beacon!
    expect(beacon).toBeDefined()
    state.fuel = 50
    state.runMultiplier = 3
    state.ship.x = beacon.x
    state.ship.y = beacon.y
    state.ship.vx = 0
    state.ship.vy = 0

    const first = step(state, IDLE, DT, rng)
    expect(first.beaconCollected).toBeDefined()
    expect(first.beaconCollected?.points).toBe(BEACON_POINTS * 3)
    expect(first.beaconCollected?.fuel).toBeCloseTo(BEACON_FUEL, 5)
    expect(state.score).toBe(BEACON_POINTS * 3)
    expect(state.fuel).toBeCloseTo(50 + BEACON_FUEL, 5)

    // Cannot be collected twice.
    const second = step(state, IDLE, DT, rng)
    expect(second.beaconCollected).toBeUndefined()
  })

  it('tracks the best landing across a multi-cavern run', () => {
    const rng = createRng(9)
    const state = released(createState(rng, 9))
    expect(state.bestLanding).toBeUndefined()
    dropOnto(state, 1, 0.4, 0)
    const first = state.bestLanding!
    expect(first.padMultiplier).toBe(1)
    expect(first.points).toBeGreaterThan(0)
    nextCavern(state, rng)
    released(state)
    dropOnto(state, 8, 0.4, 0)
    expect(state.bestLanding!.padMultiplier).toBe(8)
    expect(state.bestLanding!.points).toBeGreaterThan(first.points)
  })

  it('varies depot and outpost fuel supply per cavern and diminishes consecutive depot refuels', () => {
    const depotPips = new Set<number>()
    const outpostPips = new Set<number>()
    for (let seed = 0; seed < 40; seed++) {
      const terrain = createTerrain(createRng(seed), 2)
      const depot = terrain.pads.find((p) => p.multiplier === 1)!
      const outpost = terrain.pads.find((p) => p.multiplier === 3)!
      const chasm = terrain.pads.find((p) => p.multiplier === 8)!
      depotPips.add(padFuelPips(depot))
      outpostPips.add(padFuelPips(outpost))
      expect(padFuelPips(chasm)).toBe(1)
      expect(padFuelPips(outpost)).toBeGreaterThanOrEqual(2)
      // On a dry depot cavern, the x3 outpost becomes the highest-fuel pad.
      if (padFuelPips(depot) === 1) {
        expect(padEffectiveRefuel(outpost)).toBeGreaterThan(padEffectiveRefuel(depot))
      }
    }
    expect(depotPips.has(3)).toBe(true)
    expect(depotPips.has(1)).toBe(true)
    expect(outpostPips.has(2)).toBe(true)
    expect(outpostPips.has(3)).toBe(true)

    // Back-to-back depot landings yield diminishing fuel.
    const a = released(createState(createRng(3), 3))
    a.fuel = 20
    a.depotStreak = 0
    const firstRefuel = dropOnto(a, 1, 0.4, 0).lastLanding!.refuel
    const b = released(createState(createRng(3), 3))
    b.fuel = 20
    b.depotStreak = 2
    const repeatRefuel = dropOnto(b, 1, 0.4, 0).lastLanding!.refuel
    expect(repeatRefuel).toBeLessThan(firstRefuel * 0.6)
  })

  it('gives specific, run-tailored coaching on the end screen', () => {
    const chasms = released(createState(createRng(1), 1))
    chasms.phase = 'stranded'
    chasms.endedDry = true
    chasms.padHistory = [1, 8, 8, 8]
    chasms.landings = 4
    expect(summaryFor(chasms)).toMatch(/3 chasms in a row/i)

    const depots = released(createState(createRng(2), 2))
    depots.phase = 'wrecked'
    depots.endedDry = true
    depots.padHistory = [1, 1, 1]
    depots.landings = 3
    expect(summaryFor(depots)).toMatch(/3 depots/i)

    const dryDepot = released(createState(createRng(3), 3))
    dryDepot.phase = 'wrecked'
    dryDepot.endedDry = true
    dryDepot.dryDepotsVisited = 1
    dryDepot.padHistory = [1, 3]
    dryDepot.landings = 2
    expect(summaryFor(dryDepot)).toMatch(/low-supply depot/i)

    const roof = released(createState(createRng(4), 4))
    roof.phase = 'wrecked'
    roof.crash = 'roof'
    expect(summaryFor(roof)).toMatch(/HARD BURN/i)
  })
})
