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
export const BASE_LATERAL_GRAVITY = 42
export const LATERAL_GRAVITY = 120
export const OPENING_DEPTH = 460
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
export const OPENING_EXTRA_SPACING = 24
export const FIRST_OBSTACLE_DEPTH = 102
export const MAX_SAME_WALL_RUN = 2

/**
 * Opening teeth start genuinely short (35–39 for the first 2–3 spurs) so a
 * beginner with human reaction delay gets a 10s+ runway. Past OPENING_DEPTH,
 * teeth always reach past the centre line so sitting in the middle is never free.
 */
export const EARLY_MIN_REACH = 35
export const MIN_REACH = 54
export const MAX_REACH = 60

export const ARCH_UNLOCK_DEPTH = 260
export const SHRINE_UNLOCK_DEPTH = 175
export const SHRINE_TIGHT_OFFSET = 6.0
export const SHRINE_TIGHT_RADIUS = 5.0
export const SHRINE_TIGHT_BONUS = 230
export const SHRINE_TIGHT_MULT = 0.85
export const SHRINE_ALCOVE_OFFSET = 9.5
export const SHRINE_ALCOVE_RADIUS = 6.2
export const SHRINE_ALCOVE_BONUS = 180
export const SHRINE_ALCOVE_MULT = 0.65
export const SHRINE_PICKUP_RADIUS = SHRINE_TIGHT_RADIUS
export const SHRINE_BASE_BONUS = SHRINE_TIGHT_BONUS
export const SHRINE_MULTIPLIER_BOOST = SHRINE_TIGHT_MULT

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

export interface DeathInfo {
  x: number
  depth: number
  vx: number
  pull: 'left' | 'right'
  gravity: number
  /** Where the bell's lateral momentum would have come to rest under braking. */
  stoppingX: number
  /** Seconds of braking needed to arrest lateral velocity at impact. */
  brakeTime: number
  /** Extra metres of vertical descent required to arrest that lateral drift. */
  neededDepth: number
  hitSide: 'left' | 'right'
  hitKind: 'wall' | 'tooth' | 'arch'
  cause: DeathCause
  multiplierAtDeath: number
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

/** Open lateral channel [left, right] at an obstacle's widest point. */
export function obstacleChannel(obstacle: Obstacle): { left: number; right: number } {
  if (obstacle.side === 'left') {
    return {
      left: obstacle.reach,
      right: SHAFT_WIDTH - (obstacle.oppositeReach ?? 0),
    }
  }
  return {
    left: obstacle.oppositeReach ?? 0,
    right: SHAFT_WIDTH - obstacle.reach,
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
  generatedTo: number
  lastSide: 'left' | 'right'
  sameSideRun: number
  sinceArch: number
  sinceShrine: number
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
    generatedTo: 0,
    lastSide: 'left',
    sameSideRun: 0,
    sinceArch: 0,
    sinceShrine: 0,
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

/**
 * Generate teeth, pointed arches, and votive shrines ahead of the player.
 *
 * Opening obstacles are shorter and spaced wider so a beginner gets a fair
 * runway. Deeper down, teeth always reach past the centre, pointed arches
 * punctuate the descent with narrow gates, and votive shrines reward swinging
 * deep into the earning ribbon along the open wall.
 */
export function generateTo(state: BallastState, depth: number, rng: Rng): void {
  while (state.generatedTo < depth) {
    const isFirst = state.obstacles.length === 0
    const openingT = clamp(state.generatedTo / OPENING_DEPTH, 0, 1)
    const spacing = OBSTACLE_SPACING + OPENING_EXTRA_SPACING * (1 - openingT)
    const next = isFirst
      ? FIRST_OBSTACLE_DEPTH + rng.range(0, 8)
      : state.generatedTo + spacing + rng.range(-2, 10)

    const prev = state.obstacles[state.obstacles.length - 1]

    // Decide whether this formation is a pointed arch gate. Never place two
    // arches consecutively or before the transept unlocks.
    const wantArch = next >= ARCH_UNLOCK_DEPTH
      && prev?.kind !== 'arch'
      && state.sinceArch >= 3
      && rng.chance(state.sinceArch >= 5 ? 0.65 : 0.32)

    let obstacle: Obstacle
    if (wantArch) {
      obstacle = buildArch(next, prev, state.lastSide, state.sameSideRun, rng)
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
        // First 2-3 spurs (under ~225 m) stay around 35-39 so reactive players
        // survive 10s+; then reach rises cleanly to full MIN_REACH (54) by 460 m
        // so sitting in the centre is cut off around ~315 m.
        if (next < 225) {
          const earlyT = clamp((next - FIRST_OBSTACLE_DEPTH) / (225 - FIRST_OBSTACLE_DEPTH), 0, 1)
          const base = 35 + earlyT * 4.0
          reach = clamp(base + rng.range(-0.8, 0.8), EARLY_MIN_REACH, 40)
        } else {
          const midT = clamp((next - 225) / (OPENING_DEPTH - 225), 0, 1)
          const base = 40.5 + Math.pow(midT, 0.82) * (MIN_REACH - 40.5)
          reach = clamp(base + rng.range(-1.2, 1.2), 40, MIN_REACH)
        }
      } else {
        const deepDifficulty = clamp((next - OPENING_DEPTH) / 2400, 0, 1)
        const base = MIN_REACH + deepDifficulty * (MAX_REACH - MIN_REACH)
        reach = clamp(base + rng.range(-2, 2), MIN_REACH, MAX_REACH)
      }

      obstacle = {
        depth: next,
        side,
        reach,
        height: 15 + rng.range(0, 7),
        kind: 'tooth',
      }
    }

    // Enforce mathematical reachability from the previous obstacle with
    // headroom for human reaction time.
    if (prev) ensureReachable(prev, obstacle)

    state.obstacles.push(obstacle)
    state.generatedTo = obstacle.depth

    // Offer optional off-line votive censers so claiming one is a real decision:
    // either tucked very tight under a spur haunch (high risk, high reward) or
    // recessed along the opposite outer wall (detour risk, solid reward).
    state.sinceShrine += 1
    if (
      obstacle.kind === 'tooth'
      && obstacle.depth >= SHRINE_UNLOCK_DEPTH
      && state.sinceShrine >= 2
      && rng.chance(state.sinceShrine >= 4 ? 0.78 : 0.5)
    ) {
      const oppSide: 'left' | 'right' = obstacle.side === 'left' ? 'right' : 'left'
      const alcoveClear = !prev || (
        prev.side !== oppSide
        && (!prev.oppositeReach || obstacle.depth - prev.depth > prev.height + 22)
      )
      const wantAlcove = alcoveClear && rng.chance(0.55)

      if (wantAlcove) {
        const wallX = oppSide === 'left' ? 0 : SHAFT_WIDTH
        const censerX = oppSide === 'left' ? SHRINE_ALCOVE_OFFSET : SHAFT_WIDTH - SHRINE_ALCOVE_OFFSET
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
        const censerX = obstacle.side === 'left'
          ? obstacle.reach + SHRINE_TIGHT_OFFSET
          : SHAFT_WIDTH - obstacle.reach - SHRINE_TIGHT_OFFSET
        const anchorX = obstacle.side === 'left'
          ? obstacle.reach - 1.5
          : SHAFT_WIDTH - obstacle.reach + 1.5
        if (censerX > PLAYER_RADIUS + 5 && censerX < SHAFT_WIDTH - PLAYER_RADIUS - 5) {
          state.shrines.push({
            x: censerX,
            depth: obstacle.depth + obstacle.height * 0.52,
            anchorX,
            anchorDepth: obstacle.depth + obstacle.height * 0.16,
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
  rng: Rng,
): Obstacle {
  const deepT = clamp((depth - ARCH_UNLOCK_DEPTH) / 2200, 0, 1)
  const gapWidth = clamp(38 - deepT * 9 + rng.range(-1, 1.5), 28, 39)

  // Offset the passage so the longer pier alternates away from any same-wall
  // run and asks for an active line rather than sitting dead centre.
  const forceSwitch = sameSideRun >= MAX_SAME_WALL_RUN
  const biasDir = forceSwitch
    ? (lastSide === 'left' ? -1 : 1)
    : ((prev ? prev.side : lastSide) === 'left' ? 1 : -1)
  // Remember: if gapCenter > 50, leftReach > rightReach (side = 'left').
  // If gapCenter < 50, rightReach > leftReach (side = 'right').
  let gapCenter = 50 + biasDir * rng.range(7, 14)

  // Clamp the arch passage within comfortable reach of the previous opening.
  if (prev) {
    const prevChan = obstacleChannel(prev)
    const prevMid = (prevChan.left + prevChan.right) / 2
    const g = lateralGravityAt(prev.depth)
    const dt = (depth - prev.depth) / maxSinkSpeedAt(depth)
    const maxShift = 0.5 * g * dt * dt * 0.55
    gapCenter = clamp(gapCenter, prevMid - maxShift, prevMid + maxShift)
  }

  const minCenter = gapWidth / 2 + 12
  gapCenter = clamp(gapCenter, minCenter, SHAFT_WIDTH - minCenter)
  // If we must switch the dominant side, guarantee gapCenter stays on the needed side of 50.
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
 * under `lateralGravityAt(prev.depth)` and `maxSinkSpeedAt(curr.depth)`.
 */
function ensureReachable(prev: Obstacle, curr: Obstacle): void {
  const prevChan = obstacleChannel(prev)
  const currChan = obstacleChannel(curr)
  const g = lateralGravityAt(prev.depth)
  const maxSink = maxSinkSpeedAt(curr.depth)
  const timeAvailable = Math.max(0.1, (curr.depth - prev.depth) / maxSink)
  // Leave a 25% margin above rest-to-rest physics so the gap stays fair.
  const reachable = 0.5 * g * timeAvailable * timeAvailable * 0.75

  // Moving right: worst case leaving prev's right edge, entering curr's left edge.
  const shiftRight = (currChan.left + PLAYER_RADIUS) - (prevChan.right - PLAYER_RADIUS)
  // Moving left: worst case leaving prev's left edge, entering curr's right edge.
  const shiftLeft = (prevChan.left + PLAYER_RADIUS) - (currChan.right - PLAYER_RADIUS)
  const required = Math.max(shiftRight, shiftLeft)

  if (required > reachable) {
    // Push the obstacle slightly deeper so the crossing always has time.
    const neededTime = Math.sqrt((2 * (required / 0.75)) / g)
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

  if (state.holding) {
    if (!input.flip) return events
    state.holding = false
    events.released = true
  } else if (input.flip) {
    applyFlip(state, events)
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

  // Lateral gravity accelerates; it never teleports, which is what makes a late
  // flip fatal and an early one wasteful.
  const gravity = lateralGravityAt(state.depth)
  const direction = state.pull === 'right' ? 1 : -1
  state.vx += direction * gravity * dt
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

  // Drop obstacles and shrines that are well above the player. The bound is
  // generous because the renderer still draws features some way above the bell.
  if (state.obstacles.length > 64) {
    state.obstacles = state.obstacles.filter((o) => o.depth > state.depth - 220)
  }
  if (state.shrines.length > 32) {
    state.shrines = state.shrines.filter((s) => s.depth > state.depth - 220)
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
  const brakeTime = closingSpeed / Math.max(1, gravity)
  const neededDepth = Math.max(2, Math.round(state.sinkSpeed * brakeTime))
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

  return {
    x: state.x,
    depth: state.depth,
    vx: state.vx,
    pull: state.pull,
    gravity,
    stoppingX,
    brakeTime,
    neededDepth,
    hitSide,
    hitKind,
    cause,
    multiplierAtDeath: mult,
  }
}

/** Specific, quantitative end-of-run sentence naming what happened and how much room was needed. */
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
  const lateSec = Math.max(0.1, death.brakeTime).toFixed(1)
  const extraM = death.neededDepth
  switch (death.cause) {
    case 'wall_no_flip':
      return `Pulled into the ${death.hitSide} wall at ${depth}m without flipping — flip ~${lateSec}s earlier (${extraM}m sooner) before drift builds. ${tail}`
    case 'wall_late_flip':
      return `Flipped ~${lateSec}s too late for the ${death.hitSide} wall at ${depth}m — your path needed ${extraM}m more to brake. ${tail}`
    case 'tooth_late_flip':
      return `Flipped ~${lateSec}s too late for the spur at ${depth}m — your path needed ${extraM}m more depth to clear it. ${tail}`
    case 'tooth_into_stone':
      return `Drifted into the spur at ${depth}m — flip ~${lateSec}s earlier (${extraM}m ahead) when stone rises. ${tail}`
    case 'rode_too_tight':
      return `Rode too tight on a x${death.multiplierAtDeath.toFixed(1)} line at ${depth}m (${extraM}m short of braking room) — bank it a beat sooner. ${tail}`
    case 'arch_clipped':
      return `Clipped the arch pier at ${depth}m — line up ~${lateSec}s earlier (${extraM}m ahead) to centre the gate. ${tail}`
  }
}

function applyFlip(state: BallastState, events: BallastEvents): void {
  state.flips += 1
  state.pull = state.pull === 'right' ? 'left' : 'right'
  events.flipped = true

  if (state.sinceFlip <= DOUBLE_FLIP_WINDOW && state.pendingMultiplier > 1) {
    // A double flip inside the grace window is a lateral nudge that keeps the
    // hard-won multiplier — deliberately tight so it stays a skill.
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

/**
 * Score.
 *
 * Depth banks a flat rate so surviving deep is worth something regardless of
 * style, plus a proximity-scaled bonus that only pays inside the band near the
 * stone. The multiplier itself has diminishing returns past the soft cap, so a
 * long wall-ride is strong without making every other style pointless.
 */
function accrueScore(state: BallastState, distance: number, metres: number): void {
  if (metres <= 0) return

  const proximity = clamp(1 - distance / PROXIMITY_BAND, 0, 1)
  if (proximity > 0) {
    state.multiplier += MULTIPLIER_GAIN * proximity * metres / state.sinkSpeed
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

function measureStone(state: BallastState): StoneContact {
  let leftStone = 0
  let leftKind: 'wall' | 'tooth' | 'arch' = 'wall'
  let rightStone = SHAFT_WIDTH
  let rightKind: 'wall' | 'tooth' | 'arch' = 'wall'

  for (const obstacle of state.obstacles) {
    const primary = reachAt(obstacle, state.depth)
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
      const secondary = reachAtValue(obstacle, state.depth, obstacle.oppositeReach)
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

  const distLeft = state.x - PLAYER_RADIUS - leftStone
  const distRight = rightStone - (state.x + PLAYER_RADIUS)
  if (distLeft <= distRight) {
    return { distance: distLeft, hitSide: 'left', hitKind: leftKind }
  }
  return { distance: distRight, hitSide: 'right', hitKind: rightKind }
}

/**
 * Distance from the player's edge to the nearest stone, counting both the
 * shaft walls and any tooth or arch pier the player is currently level with.
 * Zero or less means contact.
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

/** The votive shrines the renderer should draw for the visible window. */
export function visibleShrines(state: BallastState, ahead = 420, behind = 90): Shrine[] {
  return state.shrines.filter(
    (s) => s.depth > state.depth - behind && s.depth < state.depth + ahead,
  )
}

/** True while the player is inside the earning ribbon. */
export function isEarning(state: BallastState): boolean {
  return distanceToStone(state) < PROXIMITY_BAND
}
