import type { Rng } from '../../../lib/prng.ts'
import { clamp, damp } from '../../../lib/math.ts'
import {
  GROUND_EFFECT_HEIGHT,
  LEG_SPREAD,
  SHIP_RADIUS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  altitude,
  terrainHeightAt,
  type DescentState,
} from '../simulation.ts'

/**
 * Presentation state for DESCENT.
 *
 * The simulation is pure and knows nothing about dust or suspension travel, so
 * everything the eye needs but the physics does not lives here and is advanced
 * on the same fixed timestep from a seeded stream. Pools are sized once.
 */

const DUST_COUNT = 160
const DEBRIS_COUNT = 9

export interface Camera {
  angle: number
  /**
   * World units that must fit across and down the usable screen. The renderer
   * takes whichever is tighter, so a portrait phone is framed by width and a
   * landscape monitor by height, instead of one fixed axis cropping the other.
   */
  fitW: number
  fitH: number
  /** Where the camera is actually looking, damped behind the drone. */
  x: number
  y: number
  /** 0..1 down the usable screen where the look point sits. */
  anchor: number
}

export interface DustMote {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  maxLife: number
  size: number
  /** 0 normal exhaust, 1 hard burn — hotter and shorter-lived. */
  heat: number
}

/** A piece of hull thrown clear by a wreck. */
export interface Fragment {
  x: number
  y: number
  vx: number
  vy: number
  angle: number
  spin: number
  size: number
  /** 1 → 0: how hot the torn edge still is. */
  heat: number
  shape: number
}

export interface DescentView {
  time: number
  camera: Camera
  /** 0 extended, 1 fully compressed. Springs on touchdown. */
  legs: number
  legVelocity: number
  /** Lamp brightness, wandering slightly so the pool of light is never static. */
  lamp: number
  dust: DustMote[]
  dustCursor: number
  sinceDust: number
  debris: Fragment[]
  /** 1 → 0 after a landing resolves. */
  landFlash: number
  /** 1 → 0 after scraping the roof or bumping rock. */
  scrapeFlash: number
  /** Seconds since the drone was wrecked or stranded, for the settle-and-fade. */
  wreckedFor: number
  /** Seconds since the current landing resolved, for the callout. */
  landedFor: number
  /** 0..1 black over the frame, for the cut between caverns. */
  fade: number
  rng: Rng
}

export function createView(rng: Rng, state: DescentState): DescentView {
  const camera: Camera = { angle: 0, fitW: 0, fitH: 0, x: 0, y: 0, anchor: 0.5 }
  frameOverview(camera)
  return {
    time: 0,
    camera,
    legs: 0,
    legVelocity: 0,
    lamp: 1,
    dust: Array.from({ length: DUST_COUNT }, () => ({
      x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 1, size: 0.1, heat: 0,
    })),
    dustCursor: 0,
    sinceDust: 0,
    debris: Array.from({ length: DEBRIS_COUNT }, () => ({
      x: state.ship.x, y: state.ship.y, vx: 0, vy: 0, angle: 0, spin: 0, size: 0, heat: 0, shape: 0,
    })),
    landFlash: 0,
    scrapeFlash: 0,
    wreckedFor: 0,
    landedFor: 0,
    fade: 1,
    rng,
  }
}

export interface ViewSignals {
  thrusting: boolean
  hardBurn: boolean
  groundEffect: number
  scraped: boolean
  /** Closing speed of a survivable rock bump, 0 if none. */
  bumped: number
  landed: boolean
  wrecked: boolean
  /** 0..1 how far through the pause between caverns we are. */
  transition: number
}

export function updateView(
  view: DescentView,
  state: DescentState,
  signals: ViewSignals,
  dt: number,
): void {
  view.time += dt

  if (signals.landed) {
    view.landFlash = 1
    view.landedFor = 0
    touchdownPuff(view, state, 14)
  }
  if (signals.scraped) view.scrapeFlash = 1
  if (signals.bumped > 0) {
    view.scrapeFlash = Math.max(view.scrapeFlash, clamp(signals.bumped / 3, 0.3, 0.8))
    touchdownPuff(view, state, Math.round(4 + signals.bumped * 3))
  }
  if (signals.wrecked) shatter(view, state)

  view.landFlash = Math.max(0, view.landFlash - dt * 1.6)
  view.scrapeFlash = Math.max(0, view.scrapeFlash - dt * 3.2)
  if (state.phase === 'wrecked' || state.phase === 'stranded') view.wreckedFor += dt
  if (state.phase === 'landed') view.landedFor += dt

  // Cut to black at the end of the pause between caverns, and back up after.
  const fadeTarget = state.phase === 'landed' && signals.transition > 0.78 ? 1 : 0
  view.fade = fadeTarget > view.fade
    ? Math.min(1, view.fade + dt * 4.5)
    : Math.max(0, view.fade - dt * 2.4)

  // --- Suspension -------------------------------------------------------------
  // The legs take the landing so the hull does not have to. Compression is a
  // spring driven by descent rate on contact, and it is the only thing that
  // makes a soft touchdown *look* soft.
  const target = state.phase === 'landed' ? clamp(1 - (state.lastLanding?.softness ?? 1), 0.12, 1) : 0
  if (signals.landed) view.legVelocity += clamp((state.lastLanding?.speed ?? 0) * 0.6 + 0.9, 0.4, 3)
  if (signals.bumped > 0) view.legVelocity += clamp(signals.bumped * 0.5, 0.2, 1.5)
  view.legVelocity += (target - view.legs) * 90 * dt
  view.legVelocity *= Math.exp(-9 * dt)
  view.legs = clamp(view.legs + view.legVelocity * dt, 0, 1)

  // A lamp that wanders slightly keeps the pool of light from looking painted on.
  const flicker = 0.94 + Math.sin(view.time * 5.1) * 0.03 + Math.sin(view.time * 17.3) * 0.02
    + (view.rng.chance(dt * 0.35) ? -0.16 : 0)
  const dead = state.phase === 'wrecked' || state.phase === 'stranded'
  view.lamp = damp(view.lamp, dead ? 0.15 : flicker, dead ? 2.5 : 11, dt)

  updateDust(view, state, signals, dt)
  updateDebris(view, state, dt)
  updateCamera(view.camera, state, dt)
}

/** A ring of dust kicked off the rock by the feet arriving. */
function touchdownPuff(view: DescentView, state: DescentState, count: number): void {
  const { ship } = state
  for (let i = 0; i < count; i++) {
    const mote = view.dust[view.dustCursor]
    view.dustCursor = (view.dustCursor + 1) % view.dust.length
    if (!mote) continue
    const side = i % 2 === 0 ? -1 : 1
    const footX = ship.x + side * LEG_SPREAD
    mote.x = footX + view.rng.range(-0.2, 0.2)
    mote.y = terrainHeightAt(state.terrain, footX) - view.rng.range(0, 0.15)
    mote.vx = side * view.rng.range(1.5, 6)
    mote.vy = -view.rng.range(0.2, 1.6)
    mote.maxLife = view.rng.range(0.5, 1.2)
    mote.life = mote.maxLife
    mote.size = view.rng.range(0.08, 0.24)
    mote.heat = 0
  }
}

/** Break the hull into pieces at the moment of the wreck. */
function shatter(view: DescentView, state: DescentState): void {
  const { ship } = state
  view.debris.forEach((piece, i) => {
    const angle = (i / view.debris.length) * Math.PI * 2 + view.rng.range(-0.3, 0.3)
    const speed = view.rng.range(3, 9)
    piece.x = ship.x + Math.cos(angle) * 0.3
    piece.y = ship.y + Math.sin(angle) * 0.3
    piece.vx = Math.cos(angle) * speed
    piece.vy = Math.sin(angle) * speed - view.rng.range(2, 5)
    piece.angle = view.rng.range(0, Math.PI * 2)
    piece.spin = view.rng.range(-12, 12)
    piece.size = view.rng.range(0.18, 0.42)
    piece.heat = 1
    piece.shape = i % 3
  })
}

function updateDebris(view: DescentView, state: DescentState, dt: number): void {
  if (state.phase !== 'wrecked') return
  for (const piece of view.debris) {
    if (piece.size <= 0) continue
    piece.vy += 9 * dt
    piece.x += piece.vx * dt
    piece.y += piece.vy * dt
    piece.angle += piece.spin * dt
    piece.heat = Math.max(0, piece.heat - dt * 0.7)
    const floor = terrainHeightAt(state.terrain, piece.x) - piece.size * 0.4
    if (piece.y > floor) {
      piece.y = floor
      piece.vy = -Math.abs(piece.vy) * 0.3
      piece.vx *= 0.55
      piece.spin *= 0.5
    }
  }
}

/**
 * Dust blown off the rock by the exhaust.
 *
 * It only appears inside ground effect, which makes it a *reading* of altitude
 * rather than decoration: a pilot who sees dust knows the rock is close enough
 * that the engine is starting to push back, without any gauge saying so.
 */
function updateDust(
  view: DescentView,
  state: DescentState,
  signals: ViewSignals,
  dt: number,
): void {
  const { ship } = state
  view.sinceDust += dt

  const blowing = signals.thrusting && signals.groundEffect > 0.05 && state.phase === 'flying'
  const interval = 0.014 / Math.max(0.15, signals.groundEffect)
  if (blowing && view.sinceDust >= interval) {
    view.sinceDust = 0
    const ground = terrainHeightAt(state.terrain, ship.x)
    const spread = 1 + signals.groundEffect * 2.5
    const count = signals.hardBurn ? 3 : 2
    for (let i = 0; i < count; i++) {
      const mote = view.dust[view.dustCursor]
      view.dustCursor = (view.dustCursor + 1) % view.dust.length
      if (!mote) continue
      const side = view.rng.chance(0.5) ? -1 : 1
      mote.x = ship.x + view.rng.range(-0.5, 0.5)
      mote.y = ground - view.rng.range(0, 0.3)
      mote.vx = side * view.rng.range(2, 9) * spread * 0.5 + ship.vx * 0.3
      mote.vy = -view.rng.range(0.4, 3.2)
      mote.maxLife = view.rng.range(0.35, 1.1)
      mote.life = mote.maxLife
      mote.size = view.rng.range(0.06, 0.22)
      mote.heat = signals.hardBurn ? 1 : 0
    }
  }

  for (const mote of view.dust) {
    if (mote.life <= 0) continue
    mote.life -= dt
    mote.x += mote.vx * dt
    mote.y += mote.vy * dt
    mote.vx *= Math.exp(-2.6 * dt)
    mote.vy = mote.vy * Math.exp(-2.2 * dt) + 0.9 * dt
  }
}

/** Frame the whole cavern: used while holding at the top and while surveying. */
function frameOverview(camera: Camera): void {
  camera.fitW = WORLD_WIDTH + 4
  camera.fitH = WORLD_HEIGHT + 2
  camera.x = WORLD_WIDTH / 2
  camera.y = WORLD_HEIGHT / 2
  camera.anchor = 0.5
}

/** Cut straight to the overview, for the start of a new cavern. */
export function resetCamera(view: DescentView): void {
  frameOverview(view.camera)
  view.camera.angle = 0
  view.legs = 0
  view.legVelocity = 0
}

/** Look target for the overview, reused so the camera allocates nothing. */
const overview: Camera = { angle: 0, fitW: 0, fitH: 0, x: 0, y: 0, anchor: 0.5 }
frameOverview(overview)

/**
 * The camera.
 *
 * Two shots. While the drone holds station at the top of a cavern, and while
 * the pilot holds SURVEY, it pulls back to the whole cave — every pad, every
 * spire — because choosing where to land is the game's main decision and it
 * cannot be made through a keyhole. In flight it follows the drone, zoomed by
 * altitude so the rock underneath is always in frame and the final approach
 * is a close-up, the way the original Lunar Lander did it.
 *
 * It banks a little with the drone for weight, but only a little: on a phone,
 * with a thumb on each side of the screen, losing track of which way is down
 * is the difference between a hard game and an unfair one.
 */
export function updateCamera(camera: Camera, state: DescentState, dt: number): void {
  const wide = state.holding || state.surveying
  camera.angle = damp(camera.angle, wide ? 0 : -state.ship.angle * 0.12, 6, dt)

  // SURVEY stops the clock, so its pull-back can be quick without costing the
  // pilot anything; the hold overview eases out more gently.
  const pull = state.surveying ? 8 : 4
  if (wide) {
    camera.fitW = damp(camera.fitW, overview.fitW, pull, dt)
    camera.fitH = damp(camera.fitH, overview.fitH, pull, dt)
    camera.x = damp(camera.x, overview.x, pull, dt)
    camera.y = damp(camera.y, overview.y, pull, dt)
    camera.anchor = damp(camera.anchor, overview.anchor, pull, dt)
    return
  }

  const clearance = altitude(state)
  // High up the zoom stays wide enough to keep a pad or two in frame; it only
  // closes in for the last stretch of an approach.
  const framed = clamp(clearance * 1.4 + 14, 18, 52)
  camera.fitH = damp(camera.fitH, framed, 4.5, dt)
  camera.fitW = damp(camera.fitW, framed * 0.8, 4.5, dt)
  camera.anchor = damp(camera.anchor, 0.36, 4.5, dt)

  // Lead the camera slightly into the direction of travel, and drop it so the
  // ground the drone is heading for is on screen before it is needed.
  const leadX = clamp(state.ship.vx * 0.5, -5, 5)
  const leadY = clamp(state.ship.vy * 0.35, -3, 4)
  camera.x = damp(camera.x, state.ship.x + leadX, 6, dt)
  camera.y = damp(camera.y, state.ship.y + leadY, 6, dt)
}

/** How hard the exhaust is currently blasting the rock, for the renderer. */
export function groundEffectNow(state: DescentState): number {
  return clamp(1 - altitude(state) / GROUND_EFFECT_HEIGHT, 0, 1)
}

/** World-space point the exhaust leaves the drone from. */
export function nozzle(state: DescentState, out: { x: number; y: number }): void {
  const { ship } = state
  out.x = ship.x - Math.sin(ship.angle) * SHIP_RADIUS * 0.95
  out.y = ship.y + Math.cos(ship.angle) * SHIP_RADIUS * 0.95
}
