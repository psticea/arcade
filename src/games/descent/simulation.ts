import type { Rng } from '../../lib/prng.ts'
import { clamp } from '../../lib/math.ts'
import { fbm2 } from '../../lib/noise.ts'

/**
 * DESCENT — pure simulation.
 *
 * A survey drone flying down into procedurally generated caverns. There is no
 * numeric instrumentation by design: the renderer shows velocity as a vector,
 * fuel as flame length and attitude as the drone itself, so all the information
 * here is spatial rather than textual.
 *
 * Three things make the loop work, and they pull against each other:
 *
 * 1. **Fuel is the run.** It is never topped up for free — a landing returns
 *    fuel in proportion to how well it was flown, so a run ends when the pilot
 *    stops flying well, not when a timer expires.
 * 2. **The rich pads cost fuel to reach.** The x8 sits in a chasm between
 *    spires, so the pad that pays best is also the one that eats the resource
 *    keeping you alive.
 * 3. **The cavern closes in.** Every landing generates a rougher cave with
 *    longer stalactites, so the same flying buys less clearance each time.
 */

export const WORLD_WIDTH = 80
export const WORLD_HEIGHT = 52
export const TERRAIN_STEP = 0.5
export const SHIP_RADIUS = 0.75
/** Half the distance between the landing legs, in world units. */
export const LEG_SPREAD = 0.72

export const GRAVITY = 2.7
export const THRUST_ACCEL = 8.4
export const THRUST_RAMP = 0.14
export const HARD_BURN_MULTIPLIER = 2.2
/** Gentle lateral air drag inside the cave so letting go of steer settles sideways drift. */
export const LATERAL_DRAG = 0.14

/**
 * Steering is rate-controlled: holding a steer key turns the drone at a fixed
 * rate, and letting go stops the turn. With nothing held a gyro eases the hull
 * back to level. On a phone, with a thumb on a glass button, an undamped spin
 * that has to be caught by counter-steering made the first ten seconds a coin
 * toss; this keeps attitude a deliberate choice (lean to move, let go to
 * settle) without making the drone fly itself.
 */
export const ROTATE_RATE = 2.1
/** 1/s — how quickly the spin follows the steer keys. */
export const ROTATE_RESPONSE = 14
/** Gyro: rad/s of correction per radian of tilt, when no steer key is held. */
export const LEVEL_GAIN = 2.4
export const LEVEL_RATE = 1.2
/** The hull never leans further than this, so a held thumb cannot flip it. */
export const MAX_TILT = 1.2

export const FUEL_CAPACITY = 100
export const THRUST_BURN_RATE = 4.9
export const HARD_BURN_RATE = 14.7

export const MAX_SAFE_SPEED = 3.4
export const MAX_SAFE_TILT = 0.36
export const PERFECT_SPEED = 1.2
export const PERFECT_TILT = 0.10

/** Progressive safe landing envelope on the x1 depot across the first three caverns. */
export const INTRO_DEPOT_SAFE_SPEED = 4.8
export const INTRO_DEPOT_SAFE_TILT = 0.48

/**
 * Spare drones carried per run. The first wreck costs the drone, not the run:
 * a spare is lowered into the same cave while fuel remains, so one misjudged
 * drop teaches braking instead of sending a beginner back to the menu.
 */
export const SPARE_DRONES = 1

export const BEACON_POINTS = 900
export const BEACON_FUEL = 10
export const BEACON_RADIUS = 1.4

export type BiomeId = 'grotto' | 'crystal' | 'cistern' | 'hollow' | 'magma'

const DEEP_BIOMES: readonly BiomeId[] = ['crystal', 'cistern', 'hollow', 'magma']

/** Distinct cavern biomes as the expedition descends. */
export function biomeFor(cavern: number): BiomeId {
  if (cavern <= 0) return 'grotto'
  return DEEP_BIOMES[(cavern - 1) % DEEP_BIOMES.length] ?? 'crystal'
}

export function biomeName(biome: BiomeId): string {
  switch (biome) {
    case 'grotto': return 'SUNLIT GROTTO'
    case 'crystal': return 'CRYSTAL VAULT'
    case 'cistern': return 'SUNKEN CISTERN'
    case 'hollow': return 'GLOW HOLLOW'
    case 'magma': return 'MAGMA RIFT'
  }
}

export function safeSpeedFor(cavern: number, pad?: Pad): number {
  if (!pad) return MAX_SAFE_SPEED
  if (pad.multiplier === 1) {
    if (cavern === 0) return INTRO_DEPOT_SAFE_SPEED
    if (cavern === 1) return 4.5
    if (cavern === 2) return 4.1
    if (cavern === 3) return 3.75
  } else {
    if (cavern === 1) return 3.9
    if (cavern === 2) return 3.7
    if (cavern === 3) return 3.55
  }
  return MAX_SAFE_SPEED
}

export function safeTiltFor(cavern: number, pad?: Pad): number {
  if (!pad) return MAX_SAFE_TILT
  if (pad.multiplier === 1) {
    if (cavern === 0) return INTRO_DEPOT_SAFE_TILT
    if (cavern === 1) return 0.45
    if (cavern === 2) return 0.42
    if (cavern === 3) return 0.39
  }
  return MAX_SAFE_TILT
}

/** How much of the closing speed a slow touch on bare rock gives back. */
export const ROCK_RESTITUTION = 0.25
/** Fraction of sliding speed kept per contact step, so the legs grip. */
export const ROCK_GRIP = 0.86
/** A dry drone sitting still on rock this long is stranded, and the run ends. */
export const STRANDED_AFTER = 0.6
/** How far a footpad may overhang the deck edge and still count as on it. */
export const PAD_LIP = 0.12

/** Above this upward speed, touching the roof is a wreck rather than a scrape. */
export const CEILING_SAFE_SPEED = 4
/**
 * The main engine's climb governor. On THRUST alone the drone never rises
 * faster than this, which is below CEILING_SAFE_SPEED: a new pilot who holds
 * the big button and forgets to let go scrapes along the roof instead of
 * dying on it. Only a HARD BURN can drive the drone up into rock hard enough
 * to break it — the roof is a threat you choose, not one you stumble into.
 */
export const MAX_CLIMB = 3
/** How quickly the governor bleeds off a climb left over from a hard burn. */
export const GOVERNOR_BRAKE = 14
/** How far below the roof each cavern starts, and how fast it drops when let go. */
export const SPAWN_DEPTH = 5
export const RELEASE_DROP = 1.2
/** Altitude below which the exhaust starts pushing back off the rock. */
export const GROUND_EFFECT_HEIGHT = 4.5
export const GROUND_EFFECT_BOOST = 0.16

/** Fuel returned by a landing, before the quality and perfection bonuses. */
export const REFUEL_BASE = 16
export const REFUEL_QUALITY = 18
export const REFUEL_PERFECT = 8
/**
 * How much of a landing's fuel actually makes it into the tanks, per cavern.
 *
 * The drone is getting further from resupply, so recovery thins out with depth.
 * Without this the cave stops being able to end a run: clearance bottoms out at
 * MIN_CLEARANCE, so a pilot good enough to land cleanly could descend forever.
 * This is the clock, and it is one the player can hear ticking — the tank comes
 * back less full every time.
 */
export const REFUEL_DECAY = 0.118
export const REFUEL_FLOOR = 0.08

/**
 * Base fuel multiplier by pad tier:
 * - x1 DEPOT (1.90): rescue refill when full (3 pips), drops to half (2) or dry (1) on supply-shifted caverns.
 * - x3 OUTPOST (0.42): sustainable middle route (2 pips normally, boosted to 3-pip resupply when depot is dry).
 * - x8 CHASM (0.06): pure score gamble (1 dim pip, returns almost no fuel).
 */
export function padRefuel(multiplier: number): number {
  return multiplier >= 8 ? 0.06 : multiplier >= 3 ? 0.4 : 1.9
}

/** Effective fuel multiplier for a specific pad in this cavern (tier × per-cavern supply). */
export function padEffectiveRefuel(pad: Pad): number {
  return padRefuel(pad.multiplier) * pad.supply
}

/** Visual fuel pips (1..3) for a pad's actual supply in this cavern. */
export function padFuelPips(pad: Pad): 1 | 2 | 3 {
  const eff = padEffectiveRefuel(pad)
  return eff >= 1.1 ? 3 : eff >= 0.34 ? 2 : 1
}

/** The cave never pinches tighter than this between roof and floor. */
export const MIN_CLEARANCE = 11

export interface Pad {
  /** Left and right world x of the flat surface. */
  left: number
  right: number
  y: number
  multiplier: number
  /** Per-cavern fuel supply multiplier (e.g. 1.0 full, 0.5 half, 0.15 dry depot; 1.0-1.35 outpost). */
  supply: number
}

export interface Updraft {
  x: number
  width: number
  topY: number
  bottomY: number
  /** Upward acceleration (world units/s²) near the centre of the column. */
  strength: number
}

export interface SurveyBeacon {
  x: number
  y: number
  collected: boolean
}

export interface Terrain {
  /** Floor heights sampled every TERRAIN_STEP from x = 0. */
  heights: number[]
  /** Roof heights on the same sampling. Lower y is higher up. */
  ceilings: number[]
  pads: Pad[]
  biome: BiomeId
  updrafts: Updraft[]
  beacon: SurveyBeacon | undefined
}

export interface Ship {
  x: number
  y: number
  vx: number
  vy: number
  angle: number
  angularVelocity: number
  /** 0..1 ramped thrust level, so power builds rather than snapping on. */
  throttle: number
}

export interface DescentInput {
  rotateLeft: boolean
  rotateRight: boolean
  thrust: boolean
  survey: boolean
  hardBurn: boolean
}

export type DescentPhase = 'flying' | 'landed' | 'wrecked' | 'stranded'

/** What ended the run, so the game-over line can say what actually happened. */
export type CrashCause = 'impact' | 'tilted' | 'roof'

export interface DescentState {
  ship: Ship
  terrain: Terrain
  fuel: number
  score: number
  /** Permanent run multiplier; every perfect landing adds one. */
  runMultiplier: number
  landings: number
  perfectLandings: number
  cavern: number
  phase: DescentPhase
  /**
   * The drone holds station at the top of each cavern until the pilot first
   * touches a control, so every cave starts with a moment to read it.
   */
  holding: boolean
  /**
   * A hold is released only by a fresh press. A finger still on THRUST from the
   * last landing (or SPACE from the start screen) must not skip the overview.
   */
  holdArmed: boolean
  /** Set on the frame a landing or wreck resolves, for the shell to react to. */
  lastLanding: LandingResult | undefined
  /** Highest-scoring landing of the run, shown on the end screen. */
  bestLanding: { points: number; padMultiplier: number; perfect: boolean } | undefined
  /** History of pad multipliers landed on, for specific end-screen coaching. */
  padHistory: number[]
  /** Count of landings on half-supply or dry x1 depots. */
  dryDepotsVisited: number
  /** Consecutive landings on the x1 depot; consecutive depot visits yield diminishing fuel. */
  depotStreak: number
  crash: CrashCause | undefined
  /** Spare drones left to lower in after a wreck. */
  spares: number
  /** The drone now flying is a spare, launched after a wreck in this cavern. */
  onSpare: boolean
  /** True when the tanks were already empty at the moment the run ended. */
  endedDry: boolean
  /** Seconds the drone has sat still on bare rock. */
  restingFor: number
  surveying: boolean
  elapsed: number
  seed: number
}

export interface LandingResult {
  padMultiplier: number
  speed: number
  tilt: number
  softness: number
  perfect: boolean
  points: number
  /** Fuel actually recovered, after the capacity cap. */
  refuel: number
  /** Came down on an empty tank — a dead-stick landing. */
  onFumes: boolean
  /** The pad's safe touchdown limits, so feedback can show how close it was. */
  speedLimit: number
  tiltLimit: number
}

/**
 * Build a cavern.
 *
 * The floor is layered value noise rather than a sum of three sines: sines
 * repeat on a visible period, and by the fourth cavern the player recognises
 * the same ridge coming back. The roof is a second, independent field with
 * stalactites hung off it, and the two are then forced apart so the cave can
 * never pinch shut.
 */
export function createTerrain(rng: Rng, cavern: number): Terrain {
  const count = Math.round(WORLD_WIDTH / TERRAIN_STEP) + 1
  const heights = new Array<number>(count)
  const ceilings = new Array<number>(count)
  const biome = biomeFor(cavern)

  const roughness = cavern === 0 ? 0.45 : cavern === 1 ? 0.78 : 1 + cavern * 0.2
  const floorSeed = rng.range(0, 900)
  const roofSeed = rng.range(0, 900)
  // Keeping the baseline deep in the 52-unit world opens a tall, dramatic
  // cavern cavity so the portrait overview feels expansive rather than narrow.
  const baseline = WORLD_HEIGHT * 0.83
  // The roof keeps descending for the whole plausible length of a run, so the
  // cave is still closing in at the depth where fuel finally runs out.
  const roofBase = cavern === 0 ? 2.8 : 3.6 + Math.min(cavern * 0.48, 7.8)

  for (let i = 0; i < count; i++) {
    const x = i * TERRAIN_STEP
    const floor = (fbm2(x * 0.045 + floorSeed, floorSeed * 0.31, 3) - 0.5) * 12.5 * roughness
      + (fbm2(x * 0.17 + floorSeed, 40 + floorSeed * 0.11, 2) - 0.5) * 3.8 * roughness
    heights[i] = clamp(baseline + floor, WORLD_HEIGHT * 0.46, WORLD_HEIGHT - 1.8)

    const roof = (fbm2(x * 0.05 + roofSeed, roofSeed * 0.27, 3) - 0.5) * (cavern === 0 ? 3.2 : 5.8)
    ceilings[i] = clamp(roofBase + roof, 1.2, 12.5)
  }

  hangStalactites(ceilings, rng, cavern)
  const pads = carvePads(heights, rng, cavern)
  openClearance(heights, ceilings, pads)
  const updrafts = buildUpdrafts(heights, ceilings, pads, rng, cavern)
  const beacon = buildBeacon(heights, ceilings, pads, rng, cavern)

  return { heights, ceilings, pads, biome, updrafts, beacon }
}

/**
 * Hang stalactites off the roof.
 *
 * They are part of the collision profile, not decoration painted on top of it:
 * a spike that looks like it will take the drone's head off has to actually be
 * able to, or the cave stops being something the player can read.
 */
function hangStalactites(ceilings: number[], rng: Rng, cavern: number): void {
  const count = cavern === 0 ? 2 : 3 + Math.min(cavern, 12)
  for (let s = 0; s < count; s++) {
    // Keep the opening cavern's centre drop corridor clean.
    const centre = cavern === 0
      ? (s === 0 ? rng.range(7, 23) : rng.range(57, WORLD_WIDTH - 7))
      : rng.range(4, WORLD_WIDTH - 4)
    const length = cavern === 0
      ? rng.range(2, 3.6)
      : rng.range(2.5, 5 + Math.min(cavern * 0.7, 10))
    const halfWidth = rng.range(1.1, 2.4)
    const from = Math.max(0, Math.floor((centre - halfWidth) / TERRAIN_STEP))
    const to = Math.min(ceilings.length - 1, Math.ceil((centre + halfWidth) / TERRAIN_STEP))

    for (let i = from; i <= to; i++) {
      const x = i * TERRAIN_STEP
      // Smoothstep taper: a solid root and a fine point, not a triangle.
      const t = clamp(1 - Math.abs(x - centre) / halfWidth, 0, 1)
      ceilings[i] = (ceilings[i] ?? 0) + length * t * t * (3 - 2 * t)
    }
  }
}

/**
 * Cut three landing pads of decreasing width and increasing reward. The x8 pad
 * is sunk between two spires so reaching it costs real fuel and real nerve.
 * On the opening cavern, the wide x1 depot sits in the centre right beneath
 * the drop so a new pilot's first landing is welcoming and achievable, while
 * x3 and x8 still sit on the flanks for anyone who wants to chase points.
 */
function carvePads(heights: number[], rng: Rng, cavern: number): Pad[] {
  const wideSpan = cavern === 0 ? 10 : cavern === 1 ? 8.4 : cavern === 2 ? 7.6 : cavern === 3 ? 6.6 : 6
  const specs: { width: number; multiplier: number }[] = [
    { width: wideSpan * SHIP_RADIUS * 2, multiplier: 1 },
    { width: 3.3 * SHIP_RADIUS * 2, multiplier: 3 },
    { width: 2 * SHIP_RADIUS * 2, multiplier: 8 },
  ]

  // Vary depot & outpost fuel supply from Cavern 2 onward so the right pad
  // depends on reading THIS cavern's pips, not following a rote counter.
  let depotSupply = 1
  let outpostSupply = 1
  if (cavern >= 1) {
    const roll = rng.next()
    if (roll < 0.34) {
      // Dry depot (1 pip): fuel cache shifted to the x3 outpost (3 pips — 1.12 eff)!
      depotSupply = 0.08
      outpostSupply = 2.8
    } else if (roll < 0.62) {
      // Half-supply depot (2 pips): depot and outpost both offer 2 pips — x3 pays 3x more!
      depotSupply = 0.35
      outpostSupply = 1.0
    }
  }

  const pads: Pad[] = []
  const slots = [
    { min: 13, max: 27 },
    { min: 33, max: 47 },
    { min: 53, max: 67 },
  ]
  // Caverns 1-3 ease beginners in with x1 in the centre (staggered spawn offset).
  // From Cavern 4 onward, x8 always sits in a random flank chasm while x1 and x3
  // shuffle between the centre and the opposite flank.
  const x8Slot = rng.chance(0.5) ? 0 : 2
  const otherFlank = x8Slot === 0 ? 2 : 0
  let order: [number, number, number]
  if (cavern <= 2) {
    order = [1, otherFlank, x8Slot]
  } else if (rng.chance(0.45)) {
    order = [1, otherFlank, x8Slot]
  } else {
    order = [otherFlank, 1, x8Slot]
  }

  specs.forEach((spec, index) => {
    const slot = slots[order[index] ?? index]
    if (!slot) return
    const margin = spec.width / 2 + 1
    const lo = Math.min(slot.min + margin, (slot.min + slot.max) / 2)
    const hi = Math.max(slot.max - margin, (slot.min + slot.max) / 2)
    const centre = cavern === 0 && spec.multiplier === 1
      ? WORLD_WIDTH / 2 + rng.range(-2.5, 2.5)
      : rng.range(lo, hi)
    const left = centre - spec.width / 2
    const right = centre + spec.width / 2

    const startIndex = Math.max(0, Math.floor(left / TERRAIN_STEP))
    const endIndex = Math.min(heights.length - 1, Math.ceil(right / TERRAIN_STEP))

    // Deeper pads sit lower, so the valuable ones are also further to fall into.
    // On Caverns 1-3, the wide x1 depot eases down progressively toward full depth.
    const depthBias = spec.multiplier === 8
      ? 4.2 + cavern * 0.35
      : spec.multiplier === 3 ? 1.8 : (cavern === 0 ? -12.5 : 0)
    let level = 0
    for (let i = startIndex; i <= endIndex; i++) level += heights[i] ?? 0
    level = clamp(
      level / Math.max(1, endIndex - startIndex + 1) + depthBias,
      WORLD_HEIGHT * 0.48,
      WORLD_HEIGHT - 2.2,
    )

    for (let i = startIndex; i <= endIndex; i++) heights[i] = level

    if (cavern <= 2 && spec.multiplier === 1) {
      for (let i = 1; i <= 7; i++) {
        const t = i / 8
        const smooth = t * t * (3 - 2 * t)
        const li = startIndex - i
        const ri = endIndex + i
        if (li >= 0) heights[li] = level + ((heights[li] ?? level) - level) * smooth
        if (ri < heights.length) heights[ri] = level + ((heights[ri] ?? level) - level) * smooth
      }
    }

    if (spec.multiplier === 8) {
      const spireHeight = 9 + cavern * 0.5
      for (let i = 1; i <= 5; i++) {
        const leftIndex = startIndex - i
        const rightIndex = endIndex + i
        const falloff = (6 - i) / 6
        if (leftIndex >= 0) {
          heights[leftIndex] = Math.min(heights[leftIndex] ?? level, level - spireHeight * falloff)
        }
        if (rightIndex < heights.length) {
          heights[rightIndex] = Math.min(heights[rightIndex] ?? level, level - spireHeight * falloff)
        }
      }
    }

    const supply = spec.multiplier === 1 ? depotSupply : spec.multiplier === 3 ? outpostSupply : 1
    pads.push({ left, right, y: level, multiplier: spec.multiplier, supply })
  })

  return pads
}

/**
 * Place warm thermal updraft columns in open corridors between pads.
 * Updrafts never overlap a pad's landing column so they only ever help pilots
 * save fuel while traversing ridges between targets.
 */
function buildUpdrafts(
  heights: number[],
  ceilings: number[],
  pads: Pad[],
  rng: Rng,
  cavern: number,
): Updraft[] {
  if (cavern === 0) return []
  const targetCount = cavern >= 3 ? 2 : 1
  const sorted = [...pads].sort((a, b) => a.left - b.left)
  const corridors: { min: number; max: number }[] = []
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i]!
    const b = sorted[i + 1]!
    const min = a.right + 3.2
    const max = b.left - 3.2
    if (max - min >= 3.2) corridors.push({ min, max })
  }
  // Fallback outer corridors when an extra-wide early depot narrows an inner gap.
  const firstPad = sorted[0]
  const lastPad = sorted[sorted.length - 1]
  if (corridors.length < targetCount && firstPad && firstPad.left - 3.2 - 5 >= 3.2) {
    corridors.push({ min: 5, max: firstPad.left - 3.2 })
  }
  if (corridors.length < targetCount && lastPad && WORLD_WIDTH - 5 - (lastPad.right + 3.2) >= 3.2) {
    corridors.push({ min: lastPad.right + 3.2, max: WORLD_WIDTH - 5 })
  }
  const updrafts: Updraft[] = []
  for (let i = 0; i < corridors.length && updrafts.length < targetCount; i++) {
    const pick = corridors[(i + Math.floor(rng.next() * corridors.length)) % corridors.length]!
    const x = rng.range(pick.min + 0.8, pick.max - 0.8)
    if (updrafts.some((u) => Math.abs(u.x - x) < 8)) continue
    const idx = clamp(Math.round(x / TERRAIN_STEP), 0, heights.length - 1)
    const bottomY = heights[idx] ?? WORLD_HEIGHT - 4
    const roofY = ceilings[idx] ?? 4
    const span = bottomY - roofY
    if (span < MIN_CLEARANCE) continue
    updrafts.push({
      x,
      width: rng.range(4.2, 5.4),
      topY: roofY + 2.5,
      bottomY,
      strength: rng.range(2.05, 2.55),
    })
  }
  return updrafts
}

/**
 * Place one floating survey core per cavern on a genuinely tempting, slightly
 * riskier line — offset toward the x3/x8 flanks and tucked lower above rock
 * ridges so snagging it demands deliberate flying and pays 25-40% of a landing.
 */
function buildBeacon(
  heights: number[],
  ceilings: number[],
  pads: Pad[],
  rng: Rng,
  cavern: number,
): SurveyBeacon | undefined {
  const target = pads.find((p) => p.multiplier === (rng.chance(0.6) ? 8 : 3))
  const depot = pads.find((p) => p.multiplier === 1)
  const targetX = target ? (target.left + target.right) / 2 : WORLD_WIDTH * 0.25
  const depotX = depot ? (depot.left + depot.right) / 2 : WORLD_WIDTH / 2
  // Place the core along the lateral corridor toward the x8/x3 side so getting
  // it requires steering away from a straight drop, while keeping clear air
  // around it so a pilot never gets trapped against a spire wall.
  const x = clamp(
    cavern === 0
      ? depotX + (targetX - depotX) * 0.55
      : targetX + Math.sign(WORLD_WIDTH / 2 - targetX) * rng.range(5, 9),
    9,
    WORLD_WIDTH - 9,
  )
  const idx = clamp(Math.round(x / TERRAIN_STEP), 0, heights.length - 1)
  const roof = ceilings[idx] ?? 5
  const floor = heights[idx] ?? WORLD_HEIGHT - 8
  const gap = floor - roof
  if (gap < MIN_CLEARANCE + 2) return undefined
  const y = clamp(
    roof + gap * rng.range(0.42, 0.58),
    roof + 4.2,
    floor - 6.5,
  )
  return { x, y, collected: false }
}

/**
 * Force roof and floor apart.
 *
 * Generation is two independent fields, so nothing stops a stalactite growing
 * down into a spire and sealing the cave. Rather than reject and retry — which
 * would make generation take an unbounded time — the roof is simply lifted
 * wherever the gap has closed, and lifted further above the pads so every pad
 * keeps a column of clear air to descend through.
 */
function openClearance(heights: number[], ceilings: number[], pads: Pad[]): void {
  for (const pad of pads) {
    const from = Math.max(0, Math.floor((pad.left - 5) / TERRAIN_STEP))
    const to = Math.min(ceilings.length - 1, Math.ceil((pad.right + 5) / TERRAIN_STEP))
    for (let i = from; i <= to; i++) {
      ceilings[i] = Math.min(ceilings[i] ?? 0, Math.max(1.5, pad.y - MIN_CLEARANCE - 8))
    }
  }

  for (let i = 0; i < ceilings.length; i++) {
    const floor = heights[i] ?? WORLD_HEIGHT
    const roof = ceilings[i] ?? 0
    if (floor - roof < MIN_CLEARANCE) ceilings[i] = floor - MIN_CLEARANCE
    ceilings[i] = Math.max(1, ceilings[i] ?? 1)
  }
}

function sampleProfile(profile: number[], x: number, fallback: number): number {
  const raw = x / TERRAIN_STEP
  const index = Math.floor(raw)
  if (index < 0) return profile[0] ?? fallback
  if (index >= profile.length - 1) return profile[profile.length - 1] ?? fallback
  const a = profile[index] ?? fallback
  const b = profile[index + 1] ?? fallback
  return a + (b - a) * (raw - index)
}

export function terrainHeightAt(terrain: Terrain, x: number): number {
  return sampleProfile(terrain.heights, x, WORLD_HEIGHT)
}

export function terrainCeilingAt(terrain: Terrain, x: number): number {
  return sampleProfile(terrain.ceilings, x, 0)
}

export function padAt(terrain: Terrain, x: number): Pad | undefined {
  return terrain.pads.find((pad) => x >= pad.left && x <= pad.right)
}

/**
 * The pad both feet are standing on, if any.
 *
 * Checking only the hull's centre let a drone straddling the lip of the x8 —
 * one foot on the deck, the other propped on the spire beside it — count as a
 * landing while visibly hanging in the air.
 */
export function padUnderLegs(state: DescentState): Pad | undefined {
  const { ship, terrain } = state
  const span = Math.abs(Math.cos(ship.angle)) * LEG_SPREAD
  const left = ship.x - span
  const right = ship.x + span
  // The lip allows a footpad to overhang the deck edge, but never to rest on
  // the spire face beyond it: both feet must be on rock at deck level.
  return terrain.pads.find((pad) =>
    left >= pad.left - PAD_LIP && right <= pad.right + PAD_LIP
    && terrainHeightAt(terrain, left) >= pad.y - 0.002
    && terrainHeightAt(terrain, right) >= pad.y - 0.002)
}

/** Clearance between the drone's belly and the rock directly beneath it. */
export function altitude(state: DescentState): number {
  return Math.max(0, terrainHeightAt(state.terrain, state.ship.x) - state.ship.y - SHIP_RADIUS)
}

export function createState(rng: Rng, seed: number): DescentState {
  const terrain = createTerrain(rng, 0)
  return {
    ship: spawnShip(rng, terrain, 0),
    terrain,
    fuel: FUEL_CAPACITY,
    score: 0,
    runMultiplier: 1,
    landings: 0,
    perfectLandings: 0,
    cavern: 0,
    phase: 'flying',
    holding: true,
    holdArmed: false,
    lastLanding: undefined,
    bestLanding: undefined,
    padHistory: [],
    dryDepotsVisited: 0,
    depotStreak: 0,
    crash: undefined,
    spares: SPARE_DRONES,
    onSpare: false,
    endedDry: false,
    restingFor: 0,
    surveying: false,
    elapsed: 0,
    seed,
  }
}

/** A wrecked drone can be replaced while a spare and some fuel remain. */
export function canDeploySpare(state: DescentState): boolean {
  return state.phase === 'wrecked' && state.spares > 0 && state.fuel > 0
}

/**
 * Lower a spare drone into the same cavern after a wreck. Score, fuel, run
 * multiplier and the cave itself carry over; only the drone is new.
 */
export function deploySpare(state: DescentState, rng: Rng): boolean {
  if (!canDeploySpare(state)) return false
  state.spares -= 1
  state.onSpare = true
  state.ship = spawnShip(rng, state.terrain, state.cavern)
  state.phase = 'flying'
  state.holding = true
  state.holdArmed = false
  state.crash = undefined
  state.endedDry = false
  state.restingFor = 0
  state.lastLanding = undefined
  return true
}

/**
 * Drop in below the roof, never inside it, holding station until flown.
 * On caverns 1-3, ease the pilot into lateral navigation by spawning near a
 * pad (directly over the depot on cavern 1, within ~8 units on cavern 2 and
 * ~11 units on cavern 3) before opening to full-cave placement from cavern 4.
 */
/**
 * Staggered onboarding spawn:
 * - Cavern 1: directly over the extra-wide x1 depot (±1.5) for a joyful first win.
 * - Cavern 2: offset 6.0-7.2 units off the 12-unit depot edge so blind vertical
 *   tapping misses, teaching gentle lateral steering while staying forgiving.
 * - Cavern 3: offset 5.2-6.5 units off the 10.5-unit depot with 4.0 safe speed
 *   so there is no difficulty cliff from Cavern 2.
 * - Cavern 4+: balanced central spawn across the full cavern decision space.
 */
function spawnShip(rng: Rng, terrain: Terrain, cavern: number): Ship {
  const depot = terrain.pads.find((p) => p.multiplier === 1)
  let x: number
  if (cavern === 0 && depot) {
    x = clamp((depot.left + depot.right) / 2 + rng.range(-1.5, 1.5), 6, WORLD_WIDTH - 6)
  } else if (cavern === 1 && depot) {
    // 12.6-unit deck (half = 6.3, safe lip = 5.7): spawning 5.8-6.3u off centre
    // guarantees blind vertical tapping misses, while full drop height gives a
    // beginner plenty of time to nudge ~1.5u onto the wide forgiving deck.
    const centre = (depot.left + depot.right) / 2
    const side = rng.chance(0.5) ? 1 : -1
    x = clamp(centre + side * rng.range(5.8, 6.3), 6, WORLD_WIDTH - 6)
  } else if (cavern === 2 && depot) {
    // 11.4-unit deck (half = 5.7, safe lip = 5.1): gentle step at 5.2-6.0u with 4.1 safe speed.
    const centre = (depot.left + depot.right) / 2
    const side = rng.chance(0.5) ? 1 : -1
    x = clamp(centre + side * rng.range(5.2, 6.0), 6, WORLD_WIDTH - 6)
  } else if (cavern === 3 && depot) {
    const centre = (depot.left + depot.right) / 2
    const towardMid = Math.sign(WORLD_WIDTH / 2 - centre) || (rng.chance(0.5) ? 1 : -1)
    x = clamp(centre + towardMid * rng.range(6.2, 8.2), 8, WORLD_WIDTH - 8)
  } else {
    x = clamp(WORLD_WIDTH / 2 + rng.range(-7, 7), 8, WORLD_WIDTH - 8)
  }
  const roof = terrainCeilingAt(terrain, x)
  return {
    x,
    y: roof + SPAWN_DEPTH,
    vx: 0,
    vy: 0,
    angle: 0,
    angularVelocity: 0,
    throttle: 0,
  }
}

/** Advance to the next, harder cavern after a successful landing. */
export function nextCavern(state: DescentState, rng: Rng): void {
  state.cavern += 1
  state.terrain = createTerrain(rng, state.cavern)
  state.ship = spawnShip(rng, state.terrain, state.cavern)
  state.phase = 'flying'
  state.holding = true
  state.holdArmed = false
  state.restingFor = 0
  state.lastLanding = undefined
  state.onSpare = false
}

export interface BeaconPickup {
  x: number
  y: number
  points: number
  fuel: number
}

export interface DescentEvents {
  landed?: LandingResult
  wrecked?: LandingResult
  thrusting?: boolean
  outOfFuel?: boolean
  /** A survivable scrape along the roof. */
  scraped?: boolean
  /** Closing speed of a survivable touch on bare rock. */
  bumped?: number
  /** The tanks are dry and the drone has come to rest off a pad. */
  stranded?: boolean
  /** The pilot took the controls and the drone left its holding position. */
  released?: boolean
  /** 0..1 — how hard the exhaust is blowing dust off the rock below. */
  groundEffect?: number
  /** Drone is riding a thermal updraft column for free lift. */
  inUpdraft?: boolean
  /** Floating survey core collected mid-flight. */
  beaconCollected?: BeaconPickup
}

export function step(
  state: DescentState,
  input: DescentInput,
  dt: number,
  _rng: Rng,
): DescentEvents {
  const events: DescentEvents = {}
  if (state.phase !== 'flying') return events

  state.surveying = input.survey
  const ship = state.ship
  const steer = (input.rotateRight ? 1 : 0) - (input.rotateLeft ? 1 : 0)

  if (state.holding) {
    const touching = steer !== 0 || input.thrust || input.hardBurn
    if (!touching) state.holdArmed = true
    if (!touching || !state.holdArmed) return events
    state.holding = false
    events.released = true
    // The hoist lets go: the drone starts falling, so a pilot who presses and
    // holds THRUST first brakes the drop instead of rocketing into the roof.
    ship.vy = RELEASE_DROP
  }

  // SURVEY stops the clock. It is a planning tool, and on a phone it sits under
  // the same thumb as THRUST, so a survey that let the drone keep falling was a
  // survey nobody could afford to use.
  if (input.survey) return events

  state.elapsed += dt

  // Rate-controlled steering with a gyro that levels the hull when released.
  const targetSpin = steer !== 0
    ? steer * ROTATE_RATE
    : clamp(-normaliseAngle(ship.angle) * LEVEL_GAIN, -LEVEL_RATE, LEVEL_RATE)
  ship.angularVelocity += (targetSpin - ship.angularVelocity) * (1 - Math.exp(-ROTATE_RESPONSE * dt))
  ship.angle += ship.angularVelocity * dt
  if (Math.abs(ship.angle) > MAX_TILT) {
    ship.angle = Math.sign(ship.angle) * MAX_TILT
    ship.angularVelocity = 0
  }

  const wantsThrust = input.thrust || input.hardBurn
  const hasFuel = state.fuel > 0
  const target = !hasFuel ? 0 : input.hardBurn ? 1 : input.thrust ? 1 : 0

  // Power ramps in rather than snapping, so a tap is a nudge not a jolt.
  if (target > ship.throttle) {
    ship.throttle = Math.min(target, ship.throttle + dt / THRUST_RAMP)
  } else {
    ship.throttle = Math.max(target, ship.throttle - dt / (THRUST_RAMP * 0.6))
  }

  // Ground effect: exhaust bouncing off close rock gives a little back. Small
  // enough that it never rescues a bad approach, large enough that a pilot who
  // notices it starts hovering into pads instead of dropping onto them.
  const proximity = clamp(1 - altitude(state) / GROUND_EFFECT_HEIGHT, 0, 1)
  events.groundEffect = proximity

  if (wantsThrust && hasFuel && ship.throttle > 0) {
    const cushion = 1 + GROUND_EFFECT_BOOST * proximity
    const power = THRUST_ACCEL * ship.throttle * (input.hardBurn ? HARD_BURN_MULTIPLIER : 1) * cushion
    ship.vx += Math.sin(ship.angle) * power * dt
    ship.vy -= Math.cos(ship.angle) * power * dt
    const burn = (input.hardBurn ? HARD_BURN_RATE : THRUST_BURN_RATE) * ship.throttle * dt
    state.fuel = Math.max(0, state.fuel - burn)
    events.thrusting = true
    if (state.fuel === 0) events.outOfFuel = true
  }

  // Thermal updrafts give gentle free lift inside the column.
  for (const updraft of state.terrain.updrafts) {
    const half = updraft.width / 2
    const dx = Math.abs(ship.x - updraft.x)
    if (dx < half && ship.y >= updraft.topY && ship.y <= updraft.bottomY) {
      const falloff = 1 - (dx / half) * (dx / half)
      ship.vy -= updraft.strength * falloff * dt
      events.inUpdraft = true
    }
  }

  // Progressive air cushion above the x1 depot across Caverns 1-4 so difficulty
  // ramps smoothly without a cliff at Cavern 2 or Cavern 3.
  if (state.cavern <= 3 && ship.vy > 2.2) {
    const pad = padAt(state.terrain, ship.x)
    if (pad && pad.multiplier === 1) {
      const reach = state.cavern === 0 ? 9 : state.cavern === 1 ? 8 : state.cavern === 2 ? 7.5 : 5.5
      const strength = state.cavern === 0 ? 0.9 : state.cavern === 1 ? 0.65 : state.cavern === 2 ? 0.5 : 0.25
      const above = pad.y - (ship.y + SHIP_RADIUS)
      if (above > 0 && above < reach) {
        const cushion = (1 - above / reach) * strength
        ship.vy -= (ship.vy - 2.2) * cushion * dt
      }
    }
  }

  ship.vy += GRAVITY * dt
  ship.vx *= Math.exp(-LATERAL_DRAG * dt)
  if (!input.hardBurn && ship.vy < -MAX_CLIMB) {
    ship.vy = Math.min(-MAX_CLIMB, ship.vy + GOVERNOR_BRAKE * dt)
  }
  ship.x += ship.vx * dt
  ship.y += ship.vy * dt

  // Mid-flight survey core pickup.
  const beacon = state.terrain.beacon
  if (beacon && !beacon.collected) {
    if (Math.hypot(ship.x - beacon.x, ship.y - beacon.y) <= SHIP_RADIUS + BEACON_RADIUS) {
      beacon.collected = true
      const points = BEACON_POINTS * state.runMultiplier
      const gained = Math.max(0, Math.min(BEACON_FUEL, FUEL_CAPACITY - state.fuel))
      state.score += points
      state.fuel += gained
      events.beaconCollected = { x: beacon.x, y: beacon.y, points, fuel: gained }
    }
  }

  // The cavern is a closed box; the side walls bounce rather than kill.
  if (ship.x < SHIP_RADIUS) {
    ship.x = SHIP_RADIUS
    ship.vx = Math.abs(ship.vx) * 0.4
  } else if (ship.x > WORLD_WIDTH - SHIP_RADIUS) {
    ship.x = WORLD_WIDTH - SHIP_RADIUS
    ship.vx = -Math.abs(ship.vx) * 0.4
  }

  const roof = terrainCeilingAt(state.terrain, ship.x)
  if (ship.y - SHIP_RADIUS <= roof) {
    // Drifting into the roof is a scrape. Driving up into a stalactite is not.
    const closing = Math.max(0, -ship.vy)
    ship.y = roof + SHIP_RADIUS
    if (closing > CEILING_SAFE_SPEED) {
      wreck(state, events, 'roof')
      return events
    }
    ship.vy = Math.abs(ship.vy) * 0.3
    ship.vx *= 0.85
    events.scraped = true
  }

  const ground = groundUnderLegs(state)
  if (ship.y + SHIP_RADIUS >= ground) {
    resolveContact(state, ground, events, dt)
  } else {
    state.restingFor = 0
  }

  return events
}

/**
 * The rock under whichever leg reaches it first.
 *
 * Sampling only the centre lets the drone settle with a leg hanging over the
 * lip of a pad, which looks wrong and plays worse — the narrow x8 in particular
 * stops being a precision problem if only the middle has to be over rock.
 */
export function groundUnderLegs(state: DescentState): number {
  const { ship, terrain } = state
  const cos = Math.cos(ship.angle)
  let highest = Infinity
  for (const side of [-1, 1]) {
    highest = Math.min(highest, terrainHeightAt(terrain, ship.x + cos * LEG_SPREAD * side))
  }
  return highest
}

function wreck(state: DescentState, events: DescentEvents, cause: CrashCause): void {
  const ship = state.ship
  const pad = padUnderLegs(state)
  const result: LandingResult = {
    padMultiplier: 0,
    speed: Math.hypot(ship.vx, ship.vy),
    tilt: Math.abs(normaliseAngle(ship.angle)),
    softness: 0,
    perfect: false,
    points: 0,
    refuel: 0,
    onFumes: state.fuel <= 0,
    speedLimit: safeSpeedFor(state.cavern, pad),
    tiltLimit: safeTiltFor(state.cavern, pad),
  }
  state.phase = 'wrecked'
  state.crash = cause
  state.endedDry = state.fuel <= 0
  state.lastLanding = result
  events.wrecked = result
  ship.vx = 0
  ship.vy = 0
  ship.angularVelocity = 0
  ship.throttle = 0
}

/**
 * The drone has touched rock or a pad.
 *
 * Only two things end a run on contact: hitting anything faster than the safe
 * speed, or putting down on a pad leaning too far to stay upright. A slow touch
 * on bare rock just bumps — the legs take it and the drone can lift off again.
 * Ending the run there punished not being able to see a pad, not bad flying.
 */
function resolveContact(state: DescentState, ground: number, events: DescentEvents, dt: number): void {
  const ship = state.ship
  ship.y = ground - SHIP_RADIUS

  const speed = Math.hypot(ship.vx, ship.vy)
  const tilt = Math.abs(normaliseAngle(ship.angle))
  const pad = padUnderLegs(state)
  const maxSpeed = safeSpeedFor(state.cavern, pad)
  const maxTilt = safeTiltFor(state.cavern, pad)

  if (speed > maxSpeed) {
    wreck(state, events, 'impact')
    if (state.lastLanding) state.lastLanding.padMultiplier = pad?.multiplier ?? 0
    return
  }

  if (!pad) {
    bounceOffRock(state, events, dt)
    return
  }

  if (tilt > maxTilt) {
    wreck(state, events, 'tilted')
    if (state.lastLanding) state.lastLanding.padMultiplier = pad.multiplier
    return
  }

  land(state, pad, speed, tilt, events)
}

function bounceOffRock(state: DescentState, events: DescentEvents, dt: number): void {
  const ship = state.ship
  const terrain = state.terrain
  // Surface normal from the slope across the drone's footprint, pointing into air.
  const slope = (terrainHeightAt(terrain, ship.x + 0.8) - terrainHeightAt(terrain, ship.x - 0.8)) / 1.6
  const length = Math.hypot(slope, 1)
  const nx = slope / length
  const ny = -1 / length

  const closing = ship.vx * nx + ship.vy * ny
  if (closing < 0) {
    ship.vx -= (1 + ROCK_RESTITUTION) * closing * nx
    ship.vy -= (1 + ROCK_RESTITUTION) * closing * ny
    const along = ship.vx * -ny + ship.vy * nx
    ship.vx -= along * (1 - ROCK_GRIP) * -ny
    ship.vy -= along * (1 - ROCK_GRIP) * nx
    if (-closing > 0.6) events.bumped = -closing
  }

  if (Math.hypot(ship.vx, ship.vy) < 0.35) {
    state.restingFor += dt
  } else {
    state.restingFor = 0
  }

  if (state.fuel <= 0 && state.restingFor >= STRANDED_AFTER) {
    state.phase = 'stranded'
    state.endedDry = true
    ship.vx = 0
    ship.vy = 0
    ship.angularVelocity = 0
    ship.throttle = 0
    events.stranded = true
  }
}

function land(state: DescentState, pad: Pad, speed: number, tilt: number, events: DescentEvents): void {
  const ship = state.ship
  const maxSpeed = safeSpeedFor(state.cavern, pad)
  const softness = clamp(1 - speed / maxSpeed, 0, 1)
  const perfect = speed <= PERFECT_SPEED && tilt <= PERFECT_TILT

  const result: LandingResult = {
    padMultiplier: pad.multiplier,
    speed,
    tilt,
    softness,
    perfect,
    points: 0,
    refuel: 0,
    onFumes: state.fuel <= 0,
    speedLimit: maxSpeed,
    tiltLimit: safeTiltFor(state.cavern, pad),
  }

  ship.vx = 0
  ship.vy = 0
  ship.angularVelocity = 0
  ship.throttle = 0

  const fuelFraction = state.fuel / FUEL_CAPACITY
  result.points = Math.round(
    500 * pad.multiplier * state.runMultiplier * softness * (1 + 1.2 * fuelFraction),
  )
  // Consecutive x1 depot visits yield diminishing fuel (1.0 -> 0.65 -> 0.4),
  // discouraging timid depot-camping alongside per-cavern depot supply variation.
  const streakScale = pad.multiplier === 1
    ? (state.depotStreak === 0 ? 1 : state.depotStreak === 1 ? 0.65 : 0.4)
    : 1
  const offered = (REFUEL_BASE + REFUEL_QUALITY * softness + (perfect ? REFUEL_PERFECT : 0))
    * refuelScale(state.cavern) * padEffectiveRefuel(pad) * streakScale
  result.refuel = Math.max(0, Math.min(offered, FUEL_CAPACITY - state.fuel))
  state.fuel += result.refuel

  state.score += result.points
  state.landings += 1
  state.padHistory.push(pad.multiplier)
  if (pad.multiplier === 1) {
    state.depotStreak += 1
    if (pad.supply < 0.6) state.dryDepotsVisited += 1
  } else {
    state.depotStreak = 0
  }
  if (!state.bestLanding || result.points > state.bestLanding.points) {
    state.bestLanding = {
      points: result.points,
      padMultiplier: pad.multiplier,
      perfect,
    }
  }
  if (perfect) {
    state.perfectLandings += 1
    state.runMultiplier += 1
  }
  state.phase = 'landed'
  state.lastLanding = result
  events.landed = result
}

/** Fraction of a landing's fuel that reaches the tanks at a given depth. */
export function refuelScale(cavern: number): number {
  return Math.max(REFUEL_FLOOR, 1 - cavern * REFUEL_DECAY)
}

export function normaliseAngle(angle: number): number {
  let value = (angle + Math.PI) % (Math.PI * 2)
  if (value < 0) value += Math.PI * 2
  return value - Math.PI
}

/** 0..1 quality of the current approach, used to colour and shape cues. */
export function approachQuality(state: DescentState): number {
  const speed = Math.hypot(state.ship.vx, state.ship.vy)
  const tilt = Math.abs(normaliseAngle(state.ship.angle))
  const pad = padAt(state.terrain, state.ship.x)
  const speedScore = clamp(1 - speed / safeSpeedFor(state.cavern, pad), 0, 1)
  const tiltScore = clamp(1 - tilt / safeTiltFor(state.cavern, pad), 0, 1)
  return Math.min(speedScore, tiltScore)
}
