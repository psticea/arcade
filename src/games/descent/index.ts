import type { GameModule, GameOptions, GameInstance } from '../../lib/types.ts'
import { createEmitter } from '../../lib/emitter.ts'
import { createRng } from '../../lib/prng.ts'
import { createInputManager } from '../../lib/input.ts'
import { createGameLoop } from '../../lib/loop.ts'
import {
  createJuice, TRAUMA_SMALL, TRAUMA_BIG, TRAUMA_CATASTROPHE,
  HITSTOP_LARGE, HITSTOP_HUGE,
} from '../../lib/juice.ts'
import { fitCanvas } from '../../lib/neon.ts'
import { getAudio, type DroneHandle } from '../../lib/audio.ts'
import {
  FUEL_CAPACITY, altitude, approachQuality, createState, nextCavern, padAt, step,
  type DescentState,
} from './simulation.ts'
import { createView, render, updateView, type RenderOptions } from './renderer.ts'
import { resetCamera, type ViewSignals } from './art/view.ts'

/** Beat between a resolved landing and the next cavern, so the result lands. */
const CAVERN_PAUSE = 1.6
/**
 * Beat between the run ending and the score screen. Long enough to watch the
 * hull come apart and understand why; short enough not to feel like a penalty.
 */
const END_BEAT = 1.35

const QUIET: ViewSignals = {
  thrusting: false, hardBurn: false, groundEffect: 0, scraped: false,
  bumped: 0, landed: false, wrecked: false, transition: 0,
}

function isCoarsePointer(): boolean {
  return window.matchMedia?.('(pointer: coarse)').matches === true
    || (navigator.maxTouchPoints ?? 0) > 0
}

function buzz(pattern: number | number[]): void {
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try { navigator.vibrate(pattern) } catch { /* unsupported: silently skip */ }
  }
}

/** The game-over line: say what actually happened, in the pilot's terms. */
export function summaryFor(state: DescentState): string {
  if (state.phase === 'stranded') {
    return 'Out of fuel and stranded on bare rock. A dead-stick glide onto a pad would have refuelled you.'
  }
  switch (state.crash) {
    case 'roof':
      return 'Struck the roof too fast. The drone broke up.'
    case 'tilted':
      return 'Touched the pad leaning too far and tipped over.'
    default:
      if (state.endedDry) return 'Tanks ran dry and the drone fell.'
      return (state.lastLanding?.padMultiplier ?? 0) > 0
        ? 'Came down on the pad too fast. The legs gave way.'
        : 'Hit the rock too fast. The drone broke up.'
  }
}

const descent: GameModule = {
  mount(canvas: HTMLCanvasElement, options: GameOptions): GameInstance {
    const emitter = createEmitter()
    const rng = createRng(options.seed)
    const input = createInputManager()
    const juice = createJuice(400)
    const audio = getAudio()
    const touch = isCoarsePointer()

    const state: DescentState = createState(rng, options.seed)
    // Presentation draws from its own stream, so adding a dust mote never
    // changes the cavern the pilot is flying.
    const view = createView(createRng(options.seed ^ 0x2b1c4d), state)
    let size = fitCanvas(canvas)
    let finished = false
    let transition = 0
    let endingFor = 0
    let hardBurn = false
    let thrustDrone: DroneHandle | undefined
    let beepTimer = 0
    let sinceScrape = 1
    let lowFuelWarned = 0

    const renderOptions: RenderOptions = {
      hardBurn: false, touch, insetTop: 0, insetBottom: 0, lampBoost: 1, sideControls: false,
    }
    // Keep the shot clear of the HUD at the top and, on a phone, of the thumb
    // controls, so a pad is never framed under a button. The right-hand stack
    // (SURVEY, BURN, THRUST) is the tallest thing on screen; its real top edge
    // is measured rather than guessed, because its size changes with the
    // viewport and a guess that is 50 px short hides a pad behind SURVEY.
    const CONTROLS_FALLBACK = 268
    const controlsInset = (): number => {
      const stack = canvas.parentElement?.querySelector('.touch-power')
      if (!stack) return CONTROLS_FALLBACK
      const top = stack.getBoundingClientRect().top - canvas.getBoundingClientRect().top
      return Math.max(120, size.height - top + 14)
    }
    let sinceMeasure = 0
    const layout = () => {
      const compact = size.width <= 560
      const shortLandscape = size.height <= 460 && size.width > size.height
      // A short landscape phone keeps its controls in the side corners, so the
      // cave can use nearly the full height between them.
      renderOptions.insetTop = shortLandscape ? 56 : compact ? 82 : 96
      renderOptions.insetBottom = shortLandscape ? 20 : touch ? controlsInset() : 12
      renderOptions.lampBoost = touch || compact ? 1.3 : 1.1
      renderOptions.sideControls = touch && shortLandscape
    }
    layout()

    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas 2D is not available in this browser')

    const onResize = () => {
      size = fitCanvas(canvas)
      layout()
    }
    window.addEventListener('resize', onResize)

    const emitHud = () => {
      emitter.emit('hud', {
        score: state.score,
        primaryLabel: 'RUN MULT',
        primaryValue: `x${state.runMultiplier}`,
        secondaryLabel: 'CAVERN',
        secondaryValue: String(state.cavern + 1),
        gauge: state.fuel / FUEL_CAPACITY,
        gaugeLabel: 'FUEL',
      })
    }

    const silenceEngine = () => {
      thrustDrone?.stop()
      thrustDrone = undefined
    }

    const finish = () => {
      if (finished) return
      finished = true
      silenceEngine()
      emitter.emit('gameover', {
        score: state.score,
        summary: summaryFor(state),
        stats: [
          { label: 'LANDINGS', value: String(state.landings) },
          { label: 'PERFECT', value: String(state.perfectLandings) },
          { label: 'RUN MULT', value: `x${state.runMultiplier}` },
          { label: 'DEEPEST', value: `CAVERN ${state.cavern + 1}` },
        ],
      })
    }

    /** Radar-altimeter pips over a pad: faster as it nears, pitched by approach. */
    const altimeter = (dt: number) => {
      if (state.holding || state.surveying || !padAt(state.terrain, state.ship.x)) {
        beepTimer = 0
        return
      }
      const height = altitude(state)
      if (height > 9) return
      beepTimer -= dt
      if (beepTimer > 0) return
      beepTimer = 0.09 + height * 0.05
      const quality = approachQuality(state)
      audio.play({
        frequency: quality > 0.66 ? 1040 : quality > 0.33 ? 760 : 470,
        duration: 0.045,
        waveform: 'sine',
        volume: 0.07,
      })
    }

    const fuelWarnings = () => {
      const fraction = state.fuel / FUEL_CAPACITY
      const level = fraction <= 0 ? 3 : fraction < 0.1 ? 2 : fraction < 0.25 ? 1 : 0
      if (level <= lowFuelWarned) return
      lowFuelWarned = level
      if (level === 3) {
        audio.play({ frequency: 150, endFrequency: 40, duration: 0.55, waveform: 'sawtooth', volume: 0.22 })
        buzz([30, 40, 30])
      } else {
        audio.play({ frequency: 620, endFrequency: 560, duration: 0.09, waveform: 'square', volume: 0.12 })
        audio.play({ frequency: 470, endFrequency: 420, duration: 0.12, waveform: 'square', volume: 0.1, attack: 0.1 })
      }
    }

    const loop = createGameLoop({
      step(dt) {
        if (finished) return
        input.beginFrame(dt)
        // The touch controls mount after the game does, and move on rotation.
        sinceMeasure += dt
        if (touch && sinceMeasure > 0.5) {
          sinceMeasure = 0
          layout()
        }
        if (!juice.update(dt)) {
          input.endFrame()
          return
        }

        if (state.phase === 'wrecked' || state.phase === 'stranded') {
          endingFor += dt
          updateView(view, state, QUIET, dt)
          if (endingFor >= END_BEAT) finish()
          input.endFrame()
          return
        }

        if (state.phase === 'landed') {
          transition += dt
          updateView(view, state, { ...QUIET, transition: transition / CAVERN_PAUSE }, dt)
          if (transition >= CAVERN_PAUSE) {
            transition = 0
            nextCavern(state, rng)
            resetCamera(view)
            lowFuelWarned = state.fuel / FUEL_CAPACITY < 0.25 ? 1 : 0
          }
          input.endFrame()
          emitHud()
          return
        }

        hardBurn = input.state.space
        const events = step(state, {
          rotateLeft: input.state.left || input.pressed('left'),
          rotateRight: input.state.right || input.pressed('right'),
          thrust: input.state.up || input.pressed('up'),
          survey: input.state.down,
          hardBurn,
        }, dt, rng)

        if (events.released) {
          audio.play({ frequency: 300, endFrequency: 190, duration: 0.09, waveform: 'square', volume: 0.12 })
          juice.addTrauma(TRAUMA_SMALL * 0.4)
        }

        if (events.thrusting) {
          if (!thrustDrone) thrustDrone = audio.drone(70, 0.05)
          thrustDrone?.setFrequency(hardBurn ? 130 : 78)
          thrustDrone?.setVolume(hardBurn ? 0.1 : 0.05)
          if (hardBurn) juice.addTrauma(dt * 0.9)
        } else {
          thrustDrone?.setVolume(0)
        }

        fuelWarnings()
        altimeter(dt)

        // A drone held against the roof scrapes every step; sound it as a grind,
        // not a hundred and twenty impacts a second.
        sinceScrape += dt
        if (events.scraped && sinceScrape > 0.22) {
          sinceScrape = 0
          juice.addTrauma(TRAUMA_SMALL * 0.5)
          audio.noise(0.12, 0.14, 1400)
        }

        if (events.bumped) {
          const hit = Math.min(1, events.bumped / 3)
          juice.addTrauma(TRAUMA_SMALL * (0.4 + hit))
          audio.play({ frequency: 110, endFrequency: 50, duration: 0.14, waveform: 'sine', volume: 0.25 + hit * 0.2 })
          audio.noise(0.08, 0.12 + hit * 0.15, 600)
          buzz(12 + Math.round(hit * 20))
        }

        if (events.landed) {
          const perfect = events.landed.perfect
          juice.addTrauma(perfect ? TRAUMA_BIG : TRAUMA_SMALL)
          juice.freeze(HITSTOP_LARGE)
          juice.burst(state.ship.x, state.ship.y, {
            count: perfect ? 34 : 14,
            speed: [2, 9],
            life: [0.4, 1],
            size: [0.06, 0.18],
            hue: perfect ? 150 : 40,
          })
          audio.play(perfect
            ? { frequency: 520, endFrequency: 1180, duration: 0.5, waveform: 'sine', volume: 0.42 }
            : { frequency: 320, endFrequency: 470, duration: 0.28, waveform: 'triangle', volume: 0.32 })
          if (perfect) {
            audio.play({ frequency: 780, endFrequency: 1560, duration: 0.6, waveform: 'sine', volume: 0.26 })
          }
          buzz(perfect ? [20, 50, 40] : 25)
          thrustDrone?.setVolume(0)
        }

        if (events.wrecked) {
          juice.addTrauma(TRAUMA_CATASTROPHE)
          juice.freeze(HITSTOP_HUGE)
          juice.burst(state.ship.x, state.ship.y, {
            count: 56, speed: [3, 16], life: [0.5, 1.4], size: [0.08, 0.26], hue: 22,
          })
          silenceEngine()
          audio.noise(0.7, 0.45, 700)
          audio.play({ frequency: 180, endFrequency: 40, duration: 0.9, waveform: 'sawtooth', volume: 0.4 })
          buzz([70, 40, 120])
        }

        if (events.stranded) {
          silenceEngine()
          audio.play({ frequency: 240, endFrequency: 70, duration: 1, waveform: 'triangle', volume: 0.28 })
        }

        updateView(view, state, {
          thrusting: events.thrusting === true,
          hardBurn,
          groundEffect: events.groundEffect ?? 0,
          scraped: events.scraped === true,
          bumped: events.bumped ?? 0,
          landed: events.landed !== undefined,
          wrecked: events.wrecked !== undefined,
          transition: 0,
        }, dt)

        input.endFrame()
        emitHud()
      },
      render() {
        renderOptions.hardBurn = hardBurn && state.phase === 'flying'
        render(ctx, state, view, juice, size.width, size.height, renderOptions)
      },
    })

    emitHud()
    loop.start()

    // Development builds expose the live state so a scripted browser can fly
    // and photograph real gameplay. Stripped from production builds.
    if (import.meta.env.DEV) {
      (window as unknown as { __descent?: unknown }).__descent = { state, view }
    }

    return {
      pause() {
        loop.pause()
        thrustDrone?.setVolume(0)
      },
      resume: () => loop.resume(),
      destroy() {
        loop.stop()
        thrustDrone?.stop()
        input.destroy()
        window.removeEventListener('resize', onResize)
        emitter.clear()
      },
      on: emitter.on,
    }
  },
}

export default descent
