import type { Rng } from '../../lib/prng.ts'
import { clamp } from '../../lib/math.ts'

/**
 * BALLAST — pure simulation.
 *
 * You sink through a drowned cathedral. Sideways gravity pulls you toward one
 * wall; SPACE flips which wall. Riding close to the masonry compounds a
 * multiplier, and flipping resets it — so the decision every second is "bank it
 * or hold one more beat".
 *
 * Two problems in the original brief are resolved here:
 *
 * 1. The brief promised the cautious "metronome" and the greedy "diver" would
 *    score comparably, while also requiring centre play to score near-zero.
 *    Those cannot both hold when score is only `metre x multiplier`. Depth is
 *    therefore banked at a flat rate *plus* a proximity bonus, and the
 *    multiplier has diminishing returns above MULTIPLIER_SOFT_CAP, so surviving
 *    deep is worth something on its own and greed does not run away.
 *
 * 2. The brief never said where the gaps sit relative to the walls. Here the
 *    earning band is a ribbon just inside each wall, and obstacles are teeth
 *    that grow out of the walls — so riding the stone is exactly what puts you
 *    in danger, and gaps are always reachable from the opposite wall.
 */

export const SHAFT_WIDTH = 100
export const PLAYER_RADIUS = 3
export const WALL_MARGIN = 6

/** Gentle opening pull that ramps smoothly to full lateral gravity over OPENING_DEPTH. */
export const BASE_LATERAL_GRAVITY = 40
export const LATERAL_GRAVITY = 120
export const OPENING_DEPTH = 480
export const MAX_LATERAL_SPEED = 52
export const BASE_SINK_SPEED = 20
export const SINK_ACCELERATION = 0.38
export const MAX_SINK_SPEED = 58

/** Two flips inside this window count as one, preserving the multiplier. */
export const DOUBLE_FLIP_WINDOW = 0.15
export const MULTIPLIER_GAIN = 1.5
export const MULTIPLIER_SOFT_CAP = 8
/** Distance from the stone at which earning stops entirely. */
export const PROXIMITY_BAND = 22

export const OBSTACLE_SPACING = 54
export const OPENING_EXTRA_SPACING = 26
export const FIRST_OBSTACLE_DEPTH = 108
export const MAX_SAME_WALL_RUN = 2

/**
 * Opening teeth start genuinely short (34–38 for the first 2–3 spurs) so a
 * beginner with human reaction delay gets a 10s+ runway. Past OPENING_DEPTH,
 * teeth always reach past the centre line so sitting in the middle is never free.
 */
export const EARLY_MIN_REACH = 34
export const MIN_REACH = 54
export const MAX_REACH = 60

export const ARCH_UNLOCK_DEPTH = 260
export const SHRINE_UNLOCK_DEPTH = 175
/** Tight under-spur censers: tucked deeper under a spur's lower overhang with modest risk-matched payout. */
export const SHRINE_TIGHT_OFFSET = -7.5
export const SHRINE_TIGHT_RADIUS = 5.4
export const SHRINE_TIGHT_BONUS = 135
export const SHRINE_TIGHT_MULT = 0.4
/** Wall-alcove censers: sit along the opposite wall for a deliberate detour. */
export const SHRINE_ALCOVE_OFFSET = 9.5
export const SHRINE_ALCOVE_RADIUS = 6.2
export const SHRINE_ALCOVE_BONUS = 155
export const SHRINE_ALCOVE_MULT = 0.45
export const SHRINE_PICKUP_RADIUS = SHRINE_TIGHT_RADIUS
export const SHRINE_BASE_BONUS = SHRINE_TIGHT_BONUS
export const SHRINE_MULTIPLIER_BOOST = SHRINE_TIGHT_MULT

/** Deep-shaft chapters (past ~520 m) introduce pace changes in a per-run shuffled order. */
export const FIRST_ZONE_DEPTH = 520
export const NARROW_INSET = 9
export const NARROW_RAMP_METRES = 36
export const CURRENT_ACCEL = 48
export const CURRENT_RAMP_METRES = 24

export type ZoneKind = 'narrow' | 'current' | 'dark'

export interface ShaftZone {
  kind: ZoneKind
  startDepth: number
  endDepth: number
  /** For 'narrow': inset per wall in shaft units. For 'current': -1 (left) or +1 (right). For 'dark': 1. */
  strength: number
}

export type ObstacleKind = 'tooth' | 'arch'

export interface Obstacle {
  /** Depth in metres at the centre of the obstacle. */
  depth: number
  side: 'left' | 'right'
  /** How far the primary pier/tooth reaches into the shaft at its widest. */
  reach: number
  height: number
  kind: ObstacleKind
  /** For 'arch', how far the opposite-wall pier reaches into the shaft. */
  oppositeReach?: number
}

export type ShrineTier = 'tight' | 'alcove'

/**
 * A hanging votive censer placed off the default safe line so claiming one is
 * an intentional risk/reward choice: either tucked tight under a spur haunch
 * (`tight`, high reward) or recessed against the opposite wall (`alcove`, detour).
 */
export interface Shrine {
  /** World x in shaft units (0..SHAFT_WIDTH). */
  x: number
  depth: number
  /** Where its chain anchors on the spur or opposite wall. */
  anchorX: number
  anchorDepth: number
  side: 'left' | 'right'
  radius: number
  tier: ShrineTier
  bonusBase: number
  multBoost: number
  claimed: boolean
}

export type DeathCause =
  | 'wall_no_flip'
  | 'wall_late_flip'
  | 'tooth_into_stone'
  | 'tooth_late_flip'
  | 'rode_too_tight'
  | 'arch_clipped'

export interface ArcPoint {
  x: number
  depth: number
}

export interface DeathInfo {
  x: number
  depth: number
  vx: number
  pull: 'left' | 'right'
  gravity: number
  /** Where the bell's lateral momentum would have come to rest under braking. */
  stoppingX: number
  /**
   * Counterfactual lateness in seconds: the smallest time shift earlier for the
   * decisive flip (or latest flip before impact) that clears the fatal obstacle.
   */
  brakeTime: number
  /** Exact metres higher up the shaft that earlier flip would have occurred. */
  neededDepth: number
  /** True when the counterfactual search found a concrete clearing trajectory. */
  counterfactualFound: boolean
  /** Sampled safe trajectory points from the earlier flip past the fatal stone. */
  safeArc: ArcPoint[]
  hitSide: 'left' | 'right'
  hitKind: 'wall' | 'tooth' | 'arch'
  cause: DeathCause
  multiplierAtDeath: number
}

interface HistoryFrame {
  x: number
  vx: number
  depth: number
  sinkSpeed: number
  pull: 'left' | 'right'
  elapsed: number
  dt: number
  flipped: boolean
}

const HISTORY_LIMIT = 180

/** Smoothly ramped wall inset (per side, in shaft units) inside a 'narrow' zone. */
export function wallInsetAt(zones: readonly ShaftZone[], depth: number): number {
  let inset = 0
  for (const zone of zones) {
    if (zone.kind !== 'narrow') continue
    if (depth <= zone.startDepth || depth >= zone.endDepth) continue
    const inT = clamp((depth - zone.startDepth) / NARROW_RAMP_METRES, 0, 1)
    const outT = clamp((zone.endDepth - depth) / NARROW_RAMP_METRES, 0, 1)
    const k = Math.min(inT, outT)
    const smooth = k * k * (3 - 2 * k)
    inset = Math.max(inset, zone.strength * smooth)
  }
  return inset
}

/** Smoothly ramped lateral current acceleration (+right / -left) inside a 'current' zone. */
export function currentForceAt(zones: readonly ShaftZone[], depth: number): number {
  let force = 0
  for (const zone of zones) {
    if (zone.kind !== 'current') continue
    if (depth <= zone.startDepth || depth >= zone.endDepth) continue
    const inT = clamp((depth - zone.startDepth) / CURRENT_RAMP_METRES, 0, 1)
    const outT = clamp((zone.endDepth - depth) / CURRENT_RAMP_METRES, 0, 1)
    const k = Math.min(inT, outT)
    const smooth = k * k * (3 - 2 * k)
    force += zone.strength * CURRENT_ACCEL * smooth
  }
  return force
}

/** 0..1 ambient dimming inside a 'dark' lantern-only cathedral stretch. */
export function darknessAt(zones: readonly ShaftZone[], depth: number): number {
  let dim = 0
  for (const zone of zones) {
    if (zone.kind !== 'dark') continue
    if (depth <= zone.startDepth || depth >= zone.endDepth) continue
    const inT = clamp((depth - zone.startDepth) / 28, 0, 1)
    const outT = clamp((zone.endDepth - depth) / 28, 0, 1)
    const k = Math.min(inT, outT)
    const smooth = k * k * (3 - 2 * k)
    dim = Math.max(dim, smooth)
  }
  return dim
}

/** Return the active deep-shaft zone containing `depth`, if any. */
export function activeZoneAt(zones: readonly ShaftZone[], depth: number): ShaftZone | undefined {
  for (const zone of zones) {
    if (depth >= zone.startDepth && depth <= zone.endDepth) return zone
  }
  return undefined
}

/** Lateral gravity ramps gently across the first ~200 m, then reaches full pull by OPENING_DEPTH. */
export function lateralGravityAt(depth: number): number {
  if (depth >= OPENING_DEPTH) return LATERAL_GRAVITY
  if (depth <= 0) return BASE_LATERAL_GRAVITY
  const t = depth / OPENING_DEPTH
  const smooth = t * t * (2.2 - 1.2 * t)
  return BASE_LATERAL_GRAVITY + smooth * (LATERAL_GRAVITY - BASE_LATERAL_GRAVITY)
}

/** Conservative upper-bound sink speed at a given depth, used for reachability checks. */
export function maxSinkSpeedAt(depth: number): number {
  if (depth >= OPENING_DEPTH) return MAX_SINK_SPEED
  const approxTime = depth / BASE_SINK_SPEED
  return Math.min(MAX_SINK_SPEED, BASE_SINK_SPEED + approxTime * SINK_ACCELERATION + 4)
}

/**
 * How far a pier of `maxReach` reaches into the shaft at a given depth.
 *
 * A tooth is a carved spur, not a box: it is full width across its middle and
 * sweeps back to the wall at both ends, further and more gently above than
 * below. Collision reads this same profile, so the silhouette the player judges
 * *is* the hitbox — a shoulder that looks clippable is clippable, and threading
 * one close is a real skill rather than a cosmetic near-miss.
 */
export function reachAtValue(
  obstacle: Pick<Obstacle, 'depth' | 'height'>,
  depth: number,
  maxReach: number,
): number {
  const t = (depth - obstacle.depth) / obstacle.height
  const a = Math.abs(t)
  if (a >= 1) return 0
  const shoulder = t < 0 ? SHOULDER_ABOVE : SHOULDER_BELOW
  if (a <= shoulder) return maxReach
  const k = (a - shoulder) / (1 - shoulder)
  // Smoothstep, so there is no crease where the shoulder begins.
  return maxReach * (1 - k * k * (3 - 2 * k))
}

export function reachAt(obstacle: Pick<Obstacle, 'depth' | 'height' | 'reach'>, depth: number): number {
  return reachAtValue(obstacle, depth, obstacle.reach)
}

/** Open lateral channel [left, right] at an obstacle's widest point, accounting for any narrow nave. */
export function obstacleChannel(
  obstacle: Obstacle,
  zones: readonly ShaftZone[] = [],
): { left: number; right: number } {
  const inset = wallInsetAt(zones, obstacle.depth)
  if (obstacle.side === 'left') {
    return {
      left: Math.max(inset, obstacle.reach),
      right: SHAFT_WIDTH - Math.max(inset, obstacle.oppositeReach ?? 0),
    }
  }
  return {
    left: Math.max(inset, obstacle.oppositeReach ?? 0),
    right: SHAFT_WIDTH - Math.max(inset, obstacle.reach),
  }
}

/**
 * Where the taper starts, as a fraction of half-height. The long upper sweep
 * and the compact lower haunch are what make the form read as an arch springing
 * out of the wall instead of a shelf bolted to it.
 */
export const SHOULDER_ABOVE = 0.16
export const SHOULDER_BELOW = 0.4

export interface BallastInput {
  flip: boolean
}

export interface CreateStateOptions {
  /** Hold at the surface until the player's first tap/press. Defaults to true. */
  holding?: boolean
}

export interface BallastState {
  /** Lateral position across the shaft, 0..SHAFT_WIDTH. */
  x: number
  vx: number
  /** Metres descended. */
  depth: number
  sinkSpeed: number
  /** Which wall gravity currently pulls toward. */
  pull: 'left' | 'right'
  /** Suspended at the surface until the player's first tap/press. */
  holding: boolean
  multiplier: number
  score: number
  bestMultiplier: number
  /** Depth at which the best multiplier broke, for the end-of-run sentence. */
  bestMultiplierDepth: number
  flips: number
  doubleFlips: number
  shrinesClaimed: number
  /** Time since the previous flip, for the double-flip grace window. */
  sinceFlip: number
  /** Multiplier carried through the grace window, restored on a double flip. */
  pendingMultiplier: number
  obstacles: Obstacle[]
  shrines: Shrine[]
  zones: ShaftZone[]
  generatedTo: number
  zoneGeneratedTo: number
  zoneCycle: number
  zoneOrder: ZoneKind[]
  lastSide: 'left' | 'right'
  sameSideRun: number
  sinceArch: number
  sinceShrine: number
  /** Recent physics frames for exact counterfactual lateness replay at death. */
  history: HistoryFrame[]
  alive: boolean
  death: DeathInfo | undefined
  elapsed: number
}

export function createState(rng: Rng, options: CreateStateOptions = {}): BallastState {
  const state: BallastState = {
    x: SHAFT_WIDTH / 2,
    vx: 0,
    depth: 0,
    sinkSpeed: BASE_SINK_SPEED,
    pull: 'right',
    holding: options.holding ?? true,
    multiplier: 1,
    score: 0,
    bestMultiplier: 1,
    bestMultiplierDepth: 0,
    flips: 0,
    doubleFlips: 0,
    shrinesClaimed: 0,
    sinceFlip: Number.POSITIVE_INFINITY,
    pendingMultiplier: 1,
    obstacles: [],
    shrines: [],
    zones: [],
    generatedTo: 0,
    zoneGeneratedTo: FIRST_ZONE_DEPTH,
    zoneCycle: 0,
    zoneOrder: shuffleZones(rng),
    lastSide: 'left',
    sameSideRun: 0,
    sinceArch: 0,
    sinceShrine: 0,
    history: [],
    alive: true,
    death: undefined,
    elapsed: 0,
  }
  generateTo(state, 400, rng)
  // Aim the initial pull away from the very first tooth so release feels fair
  // and readable rather than immediately steering into stone.
  const first = state.obstacles[0]
  if (first) state.pull = first.side === 'left' ? 'right' : 'left'
  return state
}

function shuffleZones(rng: Rng): ZoneKind[] {
  const bag: ZoneKind[] = ['narrow', 'current', 'dark']
  for (let i = bag.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1))
    const tmp = bag[i]!
    bag[i] = bag[j]!
    bag[j] = tmp
  }
  return bag
}

/** Generate deep-shaft pace-change zones ahead of `depth` in a shuffled bag order per run. */
function generateZonesTo(state: BallastState, depth: number, rng: Rng): void {
  while (state.zoneGeneratedTo < depth) {
    const startDepth = state.zoneGeneratedTo + rng.range(10, 45)
    const length = 165 + rng.range(0, 45)
    const idx = state.zoneCycle % state.zoneOrder.length
    if (idx === 0 && state.zoneCycle > 0) {
      state.zoneOrder = shuffleZones(rng)
    }
    const kind = state.zoneOrder[idx] ?? 'narrow'
    state.zoneCycle += 1

    const strength = kind === 'narrow'
      ? NARROW_INSET
      : kind === 'current'
        ? (rng.chance(0.5) ? 1 : -1)
        : 1

    state.zones.push({
      kind,
      startDepth,
      endDepth: startDepth + length,
      strength,
    })
    state.zoneGeneratedTo = startDepth + length + 95 + rng.range(0, 45)
  }
}

/**
 * Generate teeth, pointed arches, deep-shaft chapters, and off-line votive
 * censers ahead of the player.
 */
export function generateTo(state: BallastState, depth: number, rng: Rng): void {
  generateZonesTo(state, depth + 240, rng)

  while (state.generatedTo < depth) {
    const isFirst = state.obstacles.length === 0
    const openingT = clamp(state.generatedTo / OPENING_DEPTH, 0, 1)
    const spacing = OBSTACLE_SPACING + OPENING_EXTRA_SPACING * (1 - openingT)
    const next = isFirst
      ? FIRST_OBSTACLE_DEPTH + rng.range(0, 8)
      : state.generatedTo + spacing + rng.range(-2, 10)

    const prev = state.obstacles[state.obstacles.length - 1]
    const insetAtNext = wallInsetAt(state.zones, next)

    // Decide whether this formation is a pointed arch gate. Never place two
    // arches consecutively, before the transept unlocks, or inside a narrow nave.
    const wantArch = next >= ARCH_UNLOCK_DEPTH
      && insetAtNext < 1
      && prev?.kind !== 'arch'
      && state.sinceArch >= 3
      && rng.chance(state.sinceArch >= 5 ? 0.65 : 0.32)

    let obstacle: Obstacle
    if (wantArch) {
      obstacle = buildArch(next, prev, state.lastSide, state.sameSideRun, state.zones, rng)
      state.sinceArch = 0
      state.sameSideRun = obstacle.side === state.lastSide ? state.sameSideRun + 1 : 1
      state.lastSide = obstacle.side
    } else {
      let side: 'left' | 'right'
      if (state.sameSideRun >= MAX_SAME_WALL_RUN) {
        side = state.lastSide === 'left' ? 'right' : 'left'
      } else {
        side = rng.chance(0.5) ? 'left' : 'right'
      }
      state.sameSideRun = side === state.lastSide ? state.sameSideRun + 1 : 1
      state.lastSide = side
      state.sinceArch += 1

      let reach: number
      if (next < OPENING_DEPTH) {
        if (next < 245) {
          const earlyT = clamp((next - FIRST_OBSTACLE_DEPTH) / (245 - FIRST_OBSTACLE_DEPTH), 0, 1)
          const base = 34 + earlyT * 4.5
          reach = clamp(base + rng.range(-0.7, 0.7), EARLY_MIN_REACH, 39.2)
        } else {
          const midT = clamp((next - 245) / (OPENING_DEPTH - 245), 0, 1)
          const base = 40 + Math.pow(midT, 0.8) * (MIN_REACH - 40)
          reach = clamp(base + rng.range(-1.2, 1.2), 39.5, MIN_REACH)
        }
      } else {
        const deepDifficulty = clamp((next - OPENING_DEPTH) / 2400, 0, 1)
        const base = MIN_REACH + deepDifficulty * (MAX_REACH - MIN_REACH)
        // Inside a narrowed nave, cap tooth reach so the remaining channel still
        // offers >= 33 units of clean passage while reaching past the centre.
        const maxNarrowReach = Math.max(MIN_REACH + 1, SHAFT_WIDTH - insetAtNext - 33)
        reach = clamp(base + rng.range(-2, 2), MIN_REACH, Math.min(MAX_REACH, maxNarrowReach))
      }

      obstacle = {
        depth: next,
        side,
        reach,
        height: 15 + rng.range(0, 7),
        kind: 'tooth',
      }
    }

    // Enforce mathematical reachability from the previous obstacle accounting
    // for local lateral gravity, narrow wall insets, and any lateral current.
    if (prev) ensureReachable(prev, obstacle, state.zones)

    state.obstacles.push(obstacle)
    state.generatedTo = obstacle.depth

    // Offer optional off-line votive censers so claiming one is a real decision:
    // either tucked near a spur's tapered lower sweep (high risk, high reward)
    // or mounted along the opposite outer wall (detour risk, solid reward).
    state.sinceShrine += 1
    if (
      obstacle.kind === 'tooth'
      && obstacle.depth >= SHRINE_UNLOCK_DEPTH
      && state.sinceShrine >= 2
      && rng.chance(state.sinceShrine >= 4 ? 0.78 : 0.5)
    ) {
      const oppSide: 'left' | 'right' = obstacle.side === 'left' ? 'right' : 'left'
      const alcoveInset = wallInsetAt(state.zones, obstacle.depth)
      const alcoveClear = !prev || (
        prev.side !== oppSide
        && (!prev.oppositeReach || obstacle.depth - prev.depth > prev.height + 22)
      )
      const wantAlcove = alcoveClear && rng.chance(0.5)

      if (wantAlcove) {
        const wallX = oppSide === 'left' ? alcoveInset : SHAFT_WIDTH - alcoveInset
        const censerX = oppSide === 'left'
          ? alcoveInset + SHRINE_ALCOVE_OFFSET
          : SHAFT_WIDTH - alcoveInset - SHRINE_ALCOVE_OFFSET
        state.shrines.push({
          x: censerX,
          depth: obstacle.depth + rng.range(-2, 4),
          anchorX: wallX,
          anchorDepth: obstacle.depth - 7,
          side: oppSide,
          radius: SHRINE_ALCOVE_RADIUS,
          tier: 'alcove',
          bonusBase: SHRINE_ALCOVE_BONUS,
          multBoost: SHRINE_ALCOVE_MULT,
          claimed: false,
        })
        state.sinceShrine = 0
      } else {
        // Hang the tight censer in the sheltered pocket beneath the spur's
        // lower sweep so players clear the tip first, then hook tightly under.
        const censerX = obstacle.side === 'left'
          ? obstacle.reach + SHRINE_TIGHT_OFFSET
          : SHAFT_WIDTH - obstacle.reach - SHRINE_TIGHT_OFFSET
        const anchorX = obstacle.side === 'left'
          ? obstacle.reach - 4
          : SHAFT_WIDTH - obstacle.reach + 4
        const minSafeX = alcoveInset + PLAYER_RADIUS + 6
        if (censerX > minSafeX && censerX < SHAFT_WIDTH - minSafeX) {
          state.shrines.push({
            x: censerX,
            depth: obstacle.depth + obstacle.height + 11,
            anchorX,
            anchorDepth: obstacle.depth + obstacle.height * 0.52,
            side: obstacle.side,
            radius: SHRINE_TIGHT_RADIUS,
            tier: 'tight',
            bonusBase: SHRINE_TIGHT_BONUS,
            multBoost: SHRINE_TIGHT_MULT,
            claimed: false,
          })
          state.sinceShrine = 0
        }
      }
    }
  }
}

function buildArch(
  depth: number,
  prev: Obstacle | undefined,
  lastSide: 'left' | 'right',
  sameSideRun: number,
  zones: readonly ShaftZone[],
  rng: Rng,
): Obstacle {
  const deepT = clamp((depth - ARCH_UNLOCK_DEPTH) / 2200, 0, 1)
  const gapWidth = clamp(38 - deepT * 9 + rng.range(-1, 1.5), 28, 39)

  const forceSwitch = sameSideRun >= MAX_SAME_WALL_RUN
  const biasDir = forceSwitch
    ? (lastSide === 'left' ? -1 : 1)
    : ((prev ? prev.side : lastSide) === 'left' ? 1 : -1)
  let gapCenter = 50 + biasDir * rng.range(7, 14)

  if (prev) {
    const prevChan = obstacleChannel(prev, zones)
    const prevMid = (prevChan.left + prevChan.right) / 2
    const g = Math.max(30, lateralGravityAt(prev.depth) - Math.abs(currentForceAt(zones, depth)))
    const dt = (depth - prev.depth) / maxSinkSpeedAt(depth)
    const maxShift = 0.5 * g * dt * dt * 0.55
    gapCenter = clamp(gapCenter, prevMid - maxShift, prevMid + maxShift)
  }

  const minCenter = gapWidth / 2 + 12
  gapCenter = clamp(gapCenter, minCenter, SHAFT_WIDTH - minCenter)
  if (forceSwitch) {
    if (lastSide === 'left') gapCenter = Math.min(gapCenter, 46)
    else gapCenter = Math.max(gapCenter, 54)
  }
  const leftReach = gapCenter - gapWidth / 2
  const rightReach = SHAFT_WIDTH - (gapCenter + gapWidth / 2)

  const side: 'left' | 'right' = leftReach >= rightReach ? 'left' : 'right'
  return {
    depth,
    side,
    reach: Math.max(leftReach, rightReach),
    oppositeReach: Math.min(leftReach, rightReach),
    height: 14 + rng.range(0, 4),
    kind: 'arch',
  }
}

/**
 * Guarantee the lateral crossing from `prev` to `curr` is coverable from rest
 * under the weakest local lateral acceleration (accounting for any current)
 * and `maxSinkSpeedAt(curr.depth)`.
 */
function ensureReachable(
  prev: Obstacle,
  curr: Obstacle,
  zones: readonly ShaftZone[],
): void {
  const prevChan = obstacleChannel(prev, zones)
  const currChan = obstacleChannel(curr, zones)
  const midDepth = (prev.depth + curr.depth) * 0.5
  const current = Math.max(
    Math.abs(currentForceAt(zones, prev.depth)),
    Math.abs(currentForceAt(zones, midDepth)),
    Math.abs(currentForceAt(zones, curr.depth)),
  )
  const g = Math.max(30, lateralGravityAt(prev.depth) - current)
  const maxSink = maxSinkSpeedAt(curr.depth)
  const timeAvailable = Math.max(0.1, (curr.depth - prev.depth) / maxSink)
  const reachable = 0.5 * g * timeAvailable * timeAvailable * 0.72

  const shiftRight = (currChan.left + PLAYER_RADIUS) - (prevChan.right - PLAYER_RADIUS)
  const shiftLeft = (prevChan.left + PLAYER_RADIUS) - (currChan.right - PLAYER_RADIUS)
  const required = Math.max(shiftRight, shiftLeft)

  if (required > reachable) {
    const neededTime = Math.sqrt((2 * (required / 0.72)) / g)
    curr.depth = Math.max(curr.depth, prev.depth + neededTime * maxSink + 2)
  }
}

export interface ShrineClaimEvent {
  x: number
  depth: number
  bonus: number
}

export interface BallastEvents {
  released?: boolean
  flipped?: boolean
  doubleFlip?: boolean
  multiplierBroke?: number
  shrineClaimed?: ShrineClaimEvent
  died?: boolean
  passed?: number
}

export function step(
  state: BallastState,
  input: BallastInput,
  dt: number,
  rng: Rng,
): BallastEvents {
  const events: BallastEvents = {}
  if (!state.alive) return events

  let didFlip = false
  if (state.holding) {
    if (!input.flip) return events
    state.holding = false
    events.released = true
  } else {
    // Record pre-step state + whether a flip fires on this frame so death can
    // replay the last ~1.5 s deterministically to compute exact lateness.
    if (state.history.length >= HISTORY_LIMIT) state.history.shift()
    state.history.push({
      x: state.x,
      vx: state.vx,
      depth: state.depth,
      sinkSpeed: state.sinkSpeed,
      pull: state.pull,
      elapsed: state.elapsed,
      dt,
      flipped: input.flip,
    })
    if (input.flip) {
      applyFlip(state, events)
      didFlip = true
    }
  }
  if (state.history.length === 0 && !didFlip) {
    state.history.push({
      x: state.x,
      vx: state.vx,
      depth: state.depth,
      sinkSpeed: state.sinkSpeed,
      pull: state.pull,
      elapsed: state.elapsed,
      dt,
      flipped: false,
    })
  }

  state.elapsed += dt
  state.sinceFlip += dt

  // Resolve a pending multiplier once the grace window closes.
  if (state.sinceFlip > DOUBLE_FLIP_WINDOW && state.pendingMultiplier > 1) {
    if (state.pendingMultiplier > state.bestMultiplier) {
      state.bestMultiplier = state.pendingMultiplier
      state.bestMultiplierDepth = state.depth
    }
    events.multiplierBroke = state.pendingMultiplier
    state.pendingMultiplier = 1
  }

  // Lateral gravity accelerates (plus any deep-shaft current); it never
  // teleports, which is what makes a late flip fatal and an early one wasteful.
  const gravity = lateralGravityAt(state.depth)
  const current = currentForceAt(state.zones, state.depth)
  const direction = state.pull === 'right' ? 1 : -1
  state.vx += (direction * gravity + current) * dt
  state.vx = clamp(state.vx, -MAX_LATERAL_SPEED, MAX_LATERAL_SPEED)
  state.x += state.vx * dt

  state.sinkSpeed = Math.min(MAX_SINK_SPEED, state.sinkSpeed + SINK_ACCELERATION * dt)
  const previousDepth = state.depth
  state.depth += state.sinkSpeed * dt

  generateTo(state, state.depth + 600, rng)

  const contact = measureStone(state)
  accrueScore(state, contact.distance, state.depth - previousDepth)
  checkShrines(state, events)

  if (contact.distance <= 0) {
    state.alive = false
    if (state.multiplier > state.bestMultiplier) {
      state.bestMultiplier = state.multiplier
      state.bestMultiplierDepth = state.depth
    }
    state.death = diagnoseDeath(state, contact.hitSide, contact.hitKind, gravity)
    events.died = true
  }

  // Drop features well above the player.
  if (state.obstacles.length > 64) {
    state.obstacles = state.obstacles.filter((o) => o.depth > state.depth - 220)
  }
  if (state.shrines.length > 32) {
    state.shrines = state.shrines.filter((s) => s.depth > state.depth - 220)
  }
  if (state.zones.length > 16) {
    state.zones = state.zones.filter((z) => z.endDepth > state.depth - 260)
  }

  return events
}

function checkShrines(state: BallastState, events: BallastEvents): void {
  for (const shrine of state.shrines) {
    if (shrine.claimed) continue
    const dx = state.x - shrine.x
    const dd = state.depth - shrine.depth
    if (dx * dx + dd * dd <= shrine.radius * shrine.radius) {
      shrine.claimed = true
      state.shrinesClaimed += 1
      state.multiplier += shrine.multBoost
      const bonus = Math.round(shrine.bonusBase * effectiveMultiplier(state))
      state.score += bonus
      events.shrineClaimed = {
        x: shrine.x,
        depth: shrine.depth,
        bonus,
      }
    }
  }
}

interface CounterfactualResult {
  found: boolean
  lateBySeconds: number
  neededDepth: number
  safeArc: ArcPoint[]
}

/**
 * Deterministic counterfactual replay over the last ~1.2 s of history.
 *
 * Searches for the *latest* flip timing that clears the fatal spot (surviving
 * at least `clearMargin` metres past impact depth) so the recap reports true
 * causal lateness ("flipped 0.14s too late") rather than impact speed / gravity.
 */
function findCounterfactualClear(
  state: BallastState,
  flippedAway: boolean,
): CounterfactualResult {
  const hist = state.history
  if (hist.length < 3) {
    return { found: false, lateBySeconds: 0, neededDepth: 0, safeArc: [] }
  }

  const deathDepth = state.depth
  const deathElapsed = state.elapsed
  const clearTargetDepth = deathDepth + 10

  // Find the most recent flip inside the history window (within ~1.05 s of death).
  let lastFlipIdx = -1
  for (let i = hist.length - 1; i >= 0; i--) {
    const h = hist[i]!
    if (deathElapsed - h.elapsed > 1.05) break
    if (h.flipped) {
      lastFlipIdx = i
      break
    }
  }

  // Helper: replay from hist[startIdx], replacing flip at `dropIdx` (if >= 0)
  // with a flip fired once elapsed >= `insertAtElapsed`.
  const tryReplay = (
    startIdx: number,
    insertAtElapsed: number,
    dropIdx: number,
  ): { cleared: boolean; flipDepth: number; arc: ArcPoint[] } => {
    const start = hist[startIdx]!
    let x = start.x
    let vx = start.vx
    let depth = start.depth
    let sinkSpeed = start.sinkSpeed
    let pull: 'left' | 'right' = start.pull
    let elapsed = start.elapsed
    let inserted = false
    let flipDepth = start.depth
    const arc: ArcPoint[] = []
    let nextArcDepth = -Infinity

    const advance = (stepDt: number, flipNow: boolean): boolean => {
      if (flipNow) pull = pull === 'right' ? 'left' : 'right'
      const g = lateralGravityAt(depth)
      const cur = currentForceAt(state.zones, depth)
      const dir = pull === 'right' ? 1 : -1
      vx = clamp(vx + (dir * g + cur) * stepDt, -MAX_LATERAL_SPEED, MAX_LATERAL_SPEED)
      x += vx * stepDt
      sinkSpeed = Math.min(MAX_SINK_SPEED, sinkSpeed + SINK_ACCELERATION * stepDt)
      depth += sinkSpeed * stepDt
      elapsed += stepDt
      if (inserted && depth >= nextArcDepth && arc.length < 14) {
        arc.push({ x, depth })
        nextArcDepth = depth + 4.5
      }
      return measureStoneAt(x, depth, state.obstacles, state.zones).distance > 0
    }

    for (let i = startIdx; i < hist.length; i++) {
      const h = hist[i]!
      let flipNow = h.flipped && i !== dropIdx
      if (!inserted && elapsed + 1e-6 >= insertAtElapsed) {
        inserted = true
        flipDepth = depth
        arc.push({ x, depth })
        nextArcDepth = depth + 4.5
        flipNow = !flipNow
      }
      if (!advance(h.dt, flipNow)) return { cleared: false, flipDepth, arc }
    }

    // Continue coasting past impact depth to confirm the obstacle is truly cleared.
    const postDt = 1 / 60
    let guard = 0
    while (depth < clearTargetDepth && guard < 48) {
      guard += 1
      if (!advance(postDt, false)) return { cleared: false, flipDepth, arc }
    }
    if (arc.length > 0) arc.push({ x, depth })
    return { cleared: depth >= clearTargetDepth, flipDepth, arc }
  }

  // Case A: player already flipped away (or flipped recently) -> search moving
  // that decisive last flip earlier in 0.02 s increments.
  if (lastFlipIdx >= 0 && flippedAway) {
    const lastFlip = hist[lastFlipIdx]!
    for (let shift = 0.02; shift <= 0.96; shift += 0.02) {
      const targetElapsed = lastFlip.elapsed - shift
      if (targetElapsed < hist[0]!.elapsed) break
      let startIdx = 0
      for (let i = lastFlipIdx; i >= 0; i--) {
        startIdx = i
        if (hist[i]!.elapsed <= targetElapsed) break
      }
      const res = tryReplay(startIdx, targetElapsed, lastFlipIdx)
      if (res.cleared) {
        const neededDepth = Math.max(1, Math.round(lastFlip.depth - res.flipDepth))
        return {
          found: true,
          lateBySeconds: Math.round(shift * 100) / 100,
          neededDepth,
          safeArc: res.arc,
        }
      }
    }
  }

  // Case B: player had not flipped yet (or moving last flip wasn't enough) ->
  // search inserting a flip `shift` seconds before impact.
  for (let shift = 0.04; shift <= 1.15; shift += 0.02) {
    const targetElapsed = deathElapsed - shift
    if (targetElapsed < hist[0]!.elapsed) break
    let startIdx = 0
    for (let i = hist.length - 1; i >= 0; i--) {
      startIdx = i
      if (hist[i]!.elapsed <= targetElapsed) break
    }
    const res = tryReplay(startIdx, targetElapsed, -1)
    if (res.cleared) {
      const neededDepth = Math.max(1, Math.round(deathDepth - res.flipDepth))
      return {
        found: true,
        lateBySeconds: Math.round(shift * 100) / 100,
        neededDepth,
        safeArc: res.arc,
      }
    }
  }

  return { found: false, lateBySeconds: 0, neededDepth: 0, safeArc: [] }
}

function diagnoseDeath(
  state: BallastState,
  hitSide: 'left' | 'right',
  hitKind: 'wall' | 'tooth' | 'arch',
  gravity: number,
): DeathInfo {
  const stoppingX = clamp(
    state.x + Math.sign(state.vx) * (state.vx * state.vx) / (2 * gravity),
    -24,
    SHAFT_WIDTH + 24,
  )
  const closingSpeed = Math.abs(state.vx)
  const rawBrakeTime = closingSpeed / Math.max(1, gravity)
  const flippedAway = (hitSide === 'left' && state.pull === 'right')
    || (hitSide === 'right' && state.pull === 'left')
  const mult = effectiveMultiplier(state)

  let cause: DeathCause
  if (hitKind === 'arch') {
    cause = 'arch_clipped'
  } else if (mult >= 2.2 && closingSpeed < 22) {
    cause = 'rode_too_tight'
  } else if (flippedAway) {
    cause = hitKind === 'wall' ? 'wall_late_flip' : 'tooth_late_flip'
  } else {
    cause = hitKind === 'wall' ? 'wall_no_flip' : 'tooth_into_stone'
  }

  const cf = findCounterfactualClear(state, flippedAway)
  const brakeTime = cf.found ? cf.lateBySeconds : Math.max(0.05, Math.round(rawBrakeTime * 100) / 100)
  const neededDepth = cf.found ? cf.neededDepth : Math.max(2, Math.round(state.sinkSpeed * rawBrakeTime))

  return {
    x: state.x,
    depth: state.depth,
    vx: state.vx,
    pull: state.pull,
    gravity,
    stoppingX,
    brakeTime,
    neededDepth,
    counterfactualFound: cf.found,
    safeArc: cf.safeArc,
    hitSide,
    hitKind,
    cause,
    multiplierAtDeath: mult,
  }
}

/** Format counterfactual lateness in actionable human terms (no sub-human "0.02s / 1m"). */
function formatTimingAdvice(sec: number, metres: number): { timing: string; metres: number } {
  if (sec < 0.08) {
    return { timing: 'a beat (~0.1s)', metres: Math.max(3, metres) }
  }
  const label = sec < 0.5 ? `${sec.toFixed(2)}s` : `${sec.toFixed(1)}s`
  return { timing: label, metres: Math.max(2, metres) }
}

/** Specific, counterfactual end-of-run sentence naming what happened and actionable timing needed. */
export function summaryFor(state: BallastState): string {
  const depth = Math.floor(state.depth)
  const best = `Best hold x${state.bestMultiplier.toFixed(1)}`
  const censerSuffix = state.shrinesClaimed > 0
    ? `, ${state.shrinesClaimed} ${state.shrinesClaimed === 1 ? 'censer' : 'censers'}`
    : ''
  const tail = `${best}${censerSuffix}.`

  const death = state.death
  if (!death) {
    return `${depth}m descended — ${tail}`
  }
  const { timing, metres: extraM } = formatTimingAdvice(death.brakeTime, death.neededDepth)
  switch (death.cause) {
    case 'wall_no_flip':
      return `Pulled into the ${death.hitSide} wall at ${depth}m — flipping ${timing} earlier (${extraM}m higher) clears it. ${tail}`
    case 'wall_late_flip':
      return `Flipped ${timing} too late for the ${death.hitSide} wall at ${depth}m — ${extraM}m higher clears it. ${tail}`
    case 'tooth_late_flip':
      return `Flipped ${timing} too late for the spur at ${depth}m — ${extraM}m higher clears it. ${tail}`
    case 'tooth_into_stone':
      return `Drifted into the spur at ${depth}m — flipping ${timing} earlier (${extraM}m higher) clears it. ${tail}`
    case 'rode_too_tight':
      return `Rode too tight on a x${death.multiplierAtDeath.toFixed(1)} line at ${depth}m — flipping ${timing} earlier (${extraM}m higher) banks it. ${tail}`
    case 'arch_clipped':
      return `Clipped the arch pier at ${depth}m — flipping ${timing} earlier (${extraM}m higher) threads the gate. ${tail}`
  }
}

function applyFlip(state: BallastState, events: BallastEvents): void {
  state.flips += 1
  state.pull = state.pull === 'right' ? 'left' : 'right'
  events.flipped = true

  if (state.sinceFlip <= DOUBLE_FLIP_WINDOW && state.pendingMultiplier > 1) {
    state.multiplier = state.pendingMultiplier
    state.pendingMultiplier = 1
    state.doubleFlips += 1
    events.doubleFlip = true
  } else {
    if (state.multiplier > state.bestMultiplier) {
      state.bestMultiplier = state.multiplier
      state.bestMultiplierDepth = state.depth
    }
    state.pendingMultiplier = state.multiplier
    state.multiplier = 1
  }
  state.sinceFlip = 0
}

function accrueScore(state: BallastState, distance: number, metres: number): void {
  if (metres <= 0) return

  const proximity = clamp(1 - distance / PROXIMITY_BAND, 0, 1)
  if (proximity > 0) {
    // Narrowing naves reward riding closer masonry slightly faster.
    const narrowBoost = wallInsetAt(state.zones, state.depth) > 2 ? 1.2 : 1
    state.multiplier += MULTIPLIER_GAIN * narrowBoost * proximity * metres / state.sinkSpeed
  }

  state.score += metres * 1
  state.score += metres * 6 * proximity * effectiveMultiplier(state)
}

/** Diminishing returns above the soft cap keep the multiplier from running away. */
export function effectiveMultiplier(state: BallastState): number {
  if (state.multiplier <= MULTIPLIER_SOFT_CAP) return state.multiplier
  return MULTIPLIER_SOFT_CAP + Math.sqrt(state.multiplier - MULTIPLIER_SOFT_CAP) * 2
}

interface StoneContact {
  distance: number
  hitSide: 'left' | 'right'
  hitKind: 'wall' | 'tooth' | 'arch'
}

function measureStoneAt(
  x: number,
  depth: number,
  obstacles: readonly Obstacle[],
  zones: readonly ShaftZone[],
): StoneContact {
  const inset = wallInsetAt(zones, depth)
  let leftStone = inset
  let leftKind: 'wall' | 'tooth' | 'arch' = 'wall'
  let rightStone = SHAFT_WIDTH - inset
  let rightKind: 'wall' | 'tooth' | 'arch' = 'wall'

  for (const obstacle of obstacles) {
    const primary = reachAt(obstacle, depth)
    if (primary > 0) {
      if (obstacle.side === 'left') {
        if (primary > leftStone) {
          leftStone = primary
          leftKind = obstacle.kind
        }
      } else {
        const edge = SHAFT_WIDTH - primary
        if (edge < rightStone) {
          rightStone = edge
          rightKind = obstacle.kind
        }
      }
    }
    if (obstacle.oppositeReach) {
      const secondary = reachAtValue(obstacle, depth, obstacle.oppositeReach)
      if (secondary > 0) {
        if (obstacle.side === 'left') {
          const edge = SHAFT_WIDTH - secondary
          if (edge < rightStone) {
            rightStone = edge
            rightKind = obstacle.kind
          }
        } else if (secondary > leftStone) {
          leftStone = secondary
          leftKind = obstacle.kind
        }
      }
    }
  }

  const distLeft = x - PLAYER_RADIUS - leftStone
  const distRight = rightStone - (x + PLAYER_RADIUS)
  if (distLeft <= distRight) {
    return { distance: distLeft, hitSide: 'left', hitKind: leftKind }
  }
  return { distance: distRight, hitSide: 'right', hitKind: rightKind }
}

function measureStone(state: BallastState): StoneContact {
  return measureStoneAt(state.x, state.depth, state.obstacles, state.zones)
}

/**
 * Distance from the player's edge to the nearest stone, counting both the
 * shaft walls (including narrow-nave buttresses) and any tooth or arch pier
 * the player is currently level with. Zero or less means contact.
 */
export function distanceToStone(state: BallastState): number {
  return measureStone(state).distance
}

/** The obstacles the renderer should draw for the visible window. */
export function visibleObstacles(state: BallastState, ahead = 420, behind = 90): Obstacle[] {
  return state.obstacles.filter(
    (o) => o.depth > state.depth - behind && o.depth < state.depth + ahead,
  )
}

/** The votive censers the renderer should draw for the visible window. */
export function visibleShrines(state: BallastState, ahead = 420, behind = 90): Shrine[] {
  return state.shrines.filter(
    (s) => s.depth > state.depth - behind && s.depth < state.depth + ahead,
  )
}

/** True while the player is inside the earning ribbon. */
export function isEarning(state: BallastState): boolean {
  return distanceToStone(state) < PROXIMITY_BAND
}
