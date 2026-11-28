import type { CoilState, StepEvents } from '../simulation.ts'

/**
 * Presentation-only state: floating score text, flashes, the smoothed heat of
 * the snake's colour. Lives outside the simulation so nothing here can change
 * what happens in a run, only how it looks.
 */
export interface Popup {
  /** Board-space position in cells. */
  x: number
  y: number
  text: string
  color: string
  size: number
  age: number
  life: number
}

export interface CoilView {
  time: number
  /** 0..1, eased toward the combo so colour shifts rather than snaps. */
  heat: number
  popups: Popup[]
  /** Seconds since the current pickup pair appeared. */
  spawnAge: number
  /** 1 on a hot bite, decays: drives the head's gulp. */
  gulp: number
  /** 1 on a bank, decays: drives the gold flash. */
  bankFlash: number
  /** Seconds since death, or -1 while alive. */
  deathAge: number
  /** Last pot value, for pulsing the pot readouts when it changes. */
  potPulse: number
  /** 1 on an empty PHASE press, decays: flashes the charges red. */
  dudFlash: number
  /** 1 when a pot fizzles on its fuse, decays. */
  fizzleFlash: number
  /** Swallowed pickups travelling down the body as bulges. */
  swallows: { age: number; hot: boolean }[]
}

export function createView(): CoilView {
  return {
    time: 0,
    heat: 0,
    popups: [],
    spawnAge: 0,
    gulp: 0,
    bankFlash: 0,
    deathAge: -1,
    potPulse: 0,
    dudFlash: 0,
    fizzleFlash: 0,
    swallows: [],
  }
}

export const HEAT_FULL_COMBO = 8

export function addPopup(view: CoilView, popup: Omit<Popup, 'age'>): void {
  view.popups.push({ ...popup, age: 0 })
  if (view.popups.length > 12) view.popups.shift()
}

export function updateView(view: CoilView, state: CoilState, events: StepEvents, dt: number): void {
  view.time += dt
  view.spawnAge += dt
  const targetHeat = state.alive ? Math.min(1, state.combo / HEAT_FULL_COMBO) : view.heat
  view.heat += (targetHeat - view.heat) * Math.min(1, dt * 6)
  view.gulp = Math.max(0, view.gulp - dt * 5)
  view.bankFlash = Math.max(0, view.bankFlash - dt * 2.2)
  view.potPulse = Math.max(0, view.potPulse - dt * 3)
  view.dudFlash = Math.max(0, view.dudFlash - dt * 4)
  view.fizzleFlash = Math.max(0, view.fizzleFlash - dt * 1.8)
  if (events.phaseDud) view.dudFlash = 1
  if (events.fizzled) view.fizzleFlash = 1
  if (view.deathAge >= 0) view.deathAge += dt

  if (events.ate) {
    view.spawnAge = 0
    view.swallows.push({ age: 0, hot: events.ate === 'hot' })
    if (events.ate === 'hot') {
      view.gulp = 1
      view.potPulse = 1
    } else {
      view.bankFlash = 1
    }
  }
  if (events.died && view.deathAge < 0) view.deathAge = 0

  for (const popup of view.popups) popup.age += dt
  view.popups = view.popups.filter((p) => p.age < p.life)
  for (const swallow of view.swallows) swallow.age += dt
  view.swallows = view.swallows.filter((s) => s.age * SWALLOW_SPEED < state.snake.length + 1)
}

/** Body segments per second a swallowed pickup travels toward the tail. */
export const SWALLOW_SPEED = 10
