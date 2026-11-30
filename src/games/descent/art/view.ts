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
  type BeaconPickup,
  type DescentState,
} from '../simulation.ts'

/**
 * Presentation state for DESCENT.
 *
 * The simulation is pure and knows nothing about dust, sparks or suspension
 * travel, so everything the eye needs lives here and advances on the same
 * fixed timestep from a seeded stream. Pools are sized once.
 */

const DUST_COUNT = 160
const DEBRIS_COUNT = 9
const CELEBRATION_COUNT = 56
const FUEL_BEAD_COUNT = 16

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

/** Celebratory spark fired on landing or beacon pickup. */
export interface CelebrationSpark {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  maxLife: number
  size: number
  /** 0 gold, 1 emerald, 2 sky/tier. */
  kind: number
}

/** Glowing amber fuel bead arcing from the landing pad up into the drone. */
export interface FuelBead {
  startX: number
  startY: number
  delay: number
  progress: number
  active: boolean
}

export interface BeaconPopup {
  x: number
  y: number
  points: number
  fuel: number
  age: number
}

export interface MouseDragIndicator {
  active: boolean
  anchorX: number
  anchorY: number
  curX: number
  curY: number
  steer: -1 | 0 | 1
  hardBurn: boolean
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
  sparks: CelebrationSpark[]
  fuelBeads: FuelBead[]
  beaconPopup: BeaconPopup | undefined
  debris: Fragment[]
  /** 1 → 0 after a landing resolves. */
  landFlash: number
  /** 1 → 0 after scraping the roof or bumping rock. */
  scrapeFlash: number
  /** 0..1 smooth indicator for riding an updraft. */
  updraftGlow: number
  /** Seconds since the drone was wrecked or stranded, for the settle-and-fade. */
  wreckedFor: number
  /** Seconds since the current landing resolved, for the callout. */
  landedFor: number
  /** 0..1 black over the frame, for the cut between caverns. */
  fade: number
  /** Desktop mouse drag steering state for optional HUD reticle. */
  mouseDrag: MouseDragIndicator
  rng: Rng
}

export function createView(rng: Rng, state: DescentState): DescentView {
  const camera: Camera = { angle: 0, fitW: 0, fitH: 0, x: 0, y: 0, anchor: 0.5 }
  frameOverview(camera, false)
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
    sparks: Array.from({ length: CELEBRATION_COUNT }, () => ({
      x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 1, size: 0.12, kind: 0,
    })),
    fuelBeads: Array.from({ length: FUEL_BEAD_COUNT }, () => ({
      startX: 0, startY: 0, delay: 0, progress: 0, active: false,
    })),
    beaconPopup: undefined,
    debris: Array.from({ length: DEBRIS_COUNT }, () => ({
      x: state.ship.x, y: state.ship.y, vx: 0, vy: 0, angle: 0, spin: 0, size: 0, heat: 0, shape: 0,
    })),
    landFlash: 0,
    scrapeFlash: 0,
    updraftGlow: 0,
    wreckedFor: 0,
    landedFor: 0,
    fade: 1,
    mouseDrag: { active: false, anchorX: 0, anchorY: 0, curX: 0, curY: 0, steer: 0, hardBurn: false },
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
  inUpdraft?: boolean
  beaconCollected?: BeaconPickup
  portrait?: boolean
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
    touchdownPuff(view, state, 18)
    spawnCelebration(view, state)
  }
  if (signals.beaconCollected) {
    view.beaconPopup = {
      x: signals.beaconCollected.x,
      y: signals.beaconCollected.y,
      points: signals.beaconCollected.points,
      fuel: signals.beaconCollected.fuel,
      age: 0,
    }
    spawnBeaconBurst(view, signals.beaconCollected.x, signals.beaconCollected.y)
  }
  if (signals.scraped) view.scrapeFlash = 1
  if (signals.bumped > 0) {
    view.scrapeFlash = Math.max(view.scrapeFlash, clamp(signals.bumped / 3, 0.3, 0.8))
    touchdownPuff(view, state, Math.round(4 + signals.bumped * 3))
  }
  if (signals.wrecked) shatter(view, state)

  view.landFlash = Math.max(0, view.landFlash - dt * 1.6)
  view.scrapeFlash = Math.max(0, view.scrapeFlash - dt * 3.2)
  view.updraftGlow = damp(view.updraftGlow, signals.inUpdraft ? 1 : 0, 8, dt)
  if (state.phase === 'wrecked' || state.phase === 'stranded') view.wreckedFor += dt
  if (state.phase === 'landed') view.landedFor += dt
  if (view.beaconPopup) {
    view.beaconPopup.age += dt
    if (view.beaconPopup.age > 1.5) view.beaconPopup = undefined
  }

  // Cut to black at the end of the pause between caverns, and back up after.
  const fadeTarget = state.phase === 'landed' && signals.transition > 0.78 ? 1 : 0
  view.fade = fadeTarget > view.fade
    ? Math.min(1, view.fade + dt * 4.5)
    : Math.max(0, view.fade - dt * 2.4)

  // --- Suspension -------------------------------------------------------------
  const target = state.phase === 'landed' ? clamp(1 - (state.lastLanding?.softness ?? 1), 0.12, 1) : 0
  if (signals.landed) view.legVelocity += clamp((state.lastLanding?.speed ?? 0) * 0.6 + 0.9, 0.4, 3)
  if (signals.bumped > 0) view.legVelocity += clamp(signals.bumped * 0.5, 0.2, 1.5)
  view.legVelocity += (target - view.legs) * 90 * dt
  view.legVelocity *= Math.exp(-9 * dt)
  view.legs = clamp(view.legs + view.legVelocity * dt, 0, 1)

  // A lamp that wanders slightly keeps the pool of light from looking painted on.
  const flicker = 0.95 + Math.sin(view.time * 5.1) * 0.025 + Math.sin(view.time * 17.3) * 0.015
    + (view.rng.chance(dt * 0.25) ? -0.12 : 0)
  const dead = state.phase === 'wrecked' || state.phase === 'stranded'
  view.lamp = damp(view.lamp, dead ? 0.15 : flicker, dead ? 2.5 : 11, dt)

  updateDust(view, state, signals, dt)
  updateCelebration(view, dt)
  updateDebris(view, state, dt)
  updateCamera(view.camera, state, dt, signals.portrait ?? false)
}

function spawnCelebration(view: DescentView, state: DescentState): void {
  const { ship } = state
  const perfect = state.lastLanding?.perfect === true
  const count = perfect ? CELEBRATION_COUNT : Math.round(CELEBRATION_COUNT * 0.55)
  const groundY = terrainHeightAt(state.terrain, ship.x)

  for (let i = 0; i < count; i++) {
    const s = view.sparks[i]
    if (!s) continue
    const side = i % 2 === 0 ? -1 : 1
    const angle = -Math.PI / 2 + view.rng.range(-1.15, 1.15)
    const speed = view.rng.range(perfect ? 4.5 : 2.8, perfect ? 13 : 8.5)
    s.x = ship.x + side * LEG_SPREAD * view.rng.range(0.4, 1.1)
    s.y = groundY - view.rng.range(0.05, 0.35)
    s.vx = Math.cos(angle) * speed
    s.vy = Math.sin(angle) * speed - view.rng.range(1, 3.5)
    s.maxLife = view.rng.range(0.55, perfect ? 1.35 : 0.95)
    s.life = s.maxLife
    s.size = view.rng.range(0.1, perfect ? 0.24 : 0.18)
    s.kind = perfect ? (i % 3 === 0 ? 1 : 0) : (i % 2 === 0 ? 0 : 2)
  }

  // Glowing amber fuel beads stream up from the deck into the drone's belly.
  const refuel = state.lastLanding?.refuel ?? 0
  const beadCount = refuel > 0.5 ? clamp(Math.round(refuel / 2.2), 4, FUEL_BEAD_COUNT) : 0
  for (let i = 0; i < view.fuelBeads.length; i++) {
    const b = view.fuelBeads[i]!
    if (i < beadCount) {
      const side = i % 2 === 0 ? -1 : 1
      b.startX = ship.x + side * view.rng.range(0.9, 2.6)
      b.startY = groundY - 0.12
      b.delay = i * 0.065
      b.progress = 0
      b.active = true
    } else {
      b.active = false
    }
  }
}

function spawnBeaconBurst(view: DescentView, x: number, y: number): void {
  for (let i = 0; i < 24; i++) {
    const s = view.sparks[i]
    if (!s) continue
    const angle = (i / 24) * Math.PI * 2 + view.rng.range(-0.15, 0.15)
    const speed = view.rng.range(2.5, 8)
    s.x = x
    s.y = y
    s.vx = Math.cos(angle) * speed
    s.vy = Math.sin(angle) * speed
    s.maxLife = view.rng.range(0.45, 0.9)
    s.life = s.maxLife
    s.size = view.rng.range(0.09, 0.2)
    s.kind = i % 2 === 0 ? 0 : 1
  }
}

function updateCelebration(view: DescentView, dt: number): void {
  for (const s of view.sparks) {
    if (s.life <= 0) continue
    s.life -= dt
    s.x += s.vx * dt
    s.y += s.vy * dt
    s.vx *= Math.exp(-1.8 * dt)
    s.vy += 5.5 * dt
  }
  for (const b of view.fuelBeads) {
    if (!b.active) continue
    if (b.delay > 0) {
      b.delay -= dt
      continue
    }
    b.progress += dt * 1.7
    if (b.progress >= 1) b.active = false
  }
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

/** World units framed across and down when the whole cave is shown. */
export const OVERVIEW_FIT_PORTRAIT = 68.5
export const OVERVIEW_FIT_WIDE = WORLD_WIDTH + 4
export const OVERVIEW_FIT_H = WORLD_HEIGHT + 2

/**
 * Frame the whole cavern: on portrait phones, pads sit within x ∈ [13..67], so
 * framing 68 world units across zooms the cave in noticeably bigger and fills
 * the viewport cleanly between the top header and the bottom legend cards.
 */
function frameOverview(camera: Camera, portrait: boolean): void {
  camera.fitW = portrait ? OVERVIEW_FIT_PORTRAIT : OVERVIEW_FIT_WIDE
  camera.fitH = OVERVIEW_FIT_H
  camera.x = WORLD_WIDTH / 2
  camera.y = portrait ? WORLD_HEIGHT * 0.48 : WORLD_HEIGHT / 2
  camera.anchor = portrait ? 0.45 : 0.5
}

/** Cut straight to the overview, for the start of a new cavern. */
export function resetCamera(view: DescentView, portrait = false): void {
  frameOverview(view.camera, portrait)
  view.camera.angle = 0
  view.legs = 0
  view.legVelocity = 0
  view.beaconPopup = undefined
  for (const b of view.fuelBeads) b.active = false
}

const overview: Camera = { angle: 0, fitW: 0, fitH: 0, x: 0, y: 0, anchor: 0.5 }

export function updateCamera(
  camera: Camera,
  state: DescentState,
  dt: number,
  portrait = false,
): void {
  const wide = state.holding || state.surveying
  camera.angle = damp(camera.angle, wide ? 0 : -state.ship.angle * 0.12, 6, dt)

  const pull = state.surveying ? 8 : 4
  if (wide) {
    frameOverview(overview, portrait)
    camera.fitW = damp(camera.fitW, overview.fitW, pull, dt)
    camera.fitH = damp(camera.fitH, overview.fitH, pull, dt)
    camera.x = damp(camera.x, overview.x, pull, dt)
    camera.y = damp(camera.y, overview.y, pull, dt)
    camera.anchor = damp(camera.anchor, overview.anchor, pull, dt)
    return
  }

  const clearance = altitude(state)
  const framed = clamp(clearance * 1.4 + 14, 18, 52)
  camera.fitH = damp(camera.fitH, framed, 4.5, dt)
  camera.fitW = damp(camera.fitW, framed * 0.8, 4.5, dt)
  camera.anchor = damp(camera.anchor, 0.36, 4.5, dt)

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
