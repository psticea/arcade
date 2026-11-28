import type { GameModule, GameOptions, GameInstance } from '../../lib/types.ts'
import { createEmitter } from '../../lib/emitter.ts'
import { createRng } from '../../lib/prng.ts'
import { createInputManager } from '../../lib/input.ts'
import { createGameLoop } from '../../lib/loop.ts'
import { createJuice, TRAUMA_CATASTROPHE, HITSTOP_HUGE } from '../../lib/juice.ts'
import { fitCanvas } from '../../lib/neon.ts'
import { getAudio, type DroneHandle } from '../../lib/audio.ts'
import {
  SHAFT_WIDTH,
  createState,
  effectiveMultiplier,
  isEarning,
  step,
  summaryFor,
  type BallastState,
} from './simulation.ts'
import { bellScreenPosition, computeShaftScale, render } from './renderer.ts'
import { createView, pushCallout, updateView } from './art/view.ts'

/**
 * Quiet beat after hitstop ends before Game Over opens, so the impact burst,
 * epitaph dim, and stopping-path diagnostic actually land.
 */
const END_BEAT = 1.0

function isCoarsePointer(): boolean {
  return window.matchMedia?.('(pointer: coarse)').matches === true
    || (navigator.maxTouchPoints ?? 0) > 0
}

const ballast: GameModule = {
  mount(canvas: HTMLCanvasElement, options: GameOptions): GameInstance {
    const emitter = createEmitter()
    const rng = createRng(options.seed)
    const input = createInputManager()
    const juice = createJuice(384)
    const audio = getAudio()
    const touch = isCoarsePointer()

    const state: BallastState = createState(rng)
    // Presentation animation draws from its own stream so adding a bubble never
    // changes the shaft the player descends.
    const view = createView(createRng(options.seed ^ 0x5bd1e5))
    let size = fitCanvas(canvas)
    let finished = false
    let paused = false
    let endingFor = 0
    let queuedPointerFlips = 0
    let drone: DroneHandle | undefined
    let harmonic: DroneHandle | undefined

    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas 2D is not available in this browser')

    const onResize = () => { size = fitCanvas(canvas) }
    window.addEventListener('resize', onResize)

    // Desktop click (and pen/non-overlay pointer) handler promised by the
    // briefing. On touch devices `.touch-anywhere` sits over the canvas and
    // dispatches Space, so we ignore touch pointers here to avoid double flips.
    const onPointerDown = (event: PointerEvent) => {
      if (paused || finished || !state.alive) return
      if (event.defaultPrevented) return
      if (touch && event.pointerType === 'touch') return
      if (event.pointerType === 'mouse' && event.button !== 0) return
      event.preventDefault()
      audio.unlock()
      queuedPointerFlips += 1
    }
    canvas.addEventListener('pointerdown', onPointerDown)

    const emitHud = () => {
      emitter.emit('hud', {
        score: state.score,
        primaryLabel: 'DEPTH',
        primaryValue: `${Math.floor(state.depth)}m`,
        secondaryLabel: 'MULT',
        secondaryValue: `x${effectiveMultiplier(state).toFixed(1)}`,
      })
    }

    const stopDrones = () => {
      drone?.stop()
      harmonic?.stop()
      drone = undefined
      harmonic = undefined
    }

    const finish = () => {
      if (finished) return
      finished = true
      stopDrones()

      emitter.emit('gameover', {
        score: state.score,
        summary: summaryFor(state),
        stats: [
          { label: 'DEPTH', value: `${Math.floor(state.depth)}m` },
          { label: 'BEST MULT', value: `x${state.bestMultiplier.toFixed(1)}` },
          { label: 'CENSERS', value: String(state.shrinesClaimed) },
          { label: 'DOUBLE FLIPS', value: String(state.doubleFlips) },
        ],
      })
    }

    const loop = createGameLoop({
      step(dt) {
        if (finished) return
        input.beginFrame(dt)
        if (!juice.update(dt)) {
          input.endFrame()
          return
        }

        if (!state.alive) {
          queuedPointerFlips = 0
          updateView(view, state, dt, size.width, size.height)
          endingFor -= dt
          input.endFrame()
          if (endingFor <= 0) finish()
          return
        }

        const pointerFlip = queuedPointerFlips > 0
        if (pointerFlip) queuedPointerFlips -= 1
        const flip = input.pressed('space') || pointerFlip

        const events = step(state, { flip }, dt, rng)

        if (events.released) {
          audio.play({ frequency: 210, endFrequency: 320, duration: 0.22, waveform: 'sine', volume: 0.2 })
        }

        if (!state.holding) {
          if (!drone) {
            drone = audio.drone(38, 0.05)
            harmonic = audio.drone(76, 0.02)
          }
          // The drone tracks sink speed; the harmonic tracks the multiplier and
          // snaps back on a flip, so greed is audible as it accumulates.
          drone?.setFrequency(30 + state.sinkSpeed * 0.5)
          harmonic?.setFrequency(76 * Math.pow(2, Math.min(state.multiplier, 16) / 14))
          harmonic?.setVolume(isEarning(state) ? 0.035 : 0.008)
        }

        if (events.flipped && !events.doubleFlip) {
          audio.play({ frequency: 250, endFrequency: 150, duration: 0.18, waveform: 'sine', volume: 0.2 })
        }
        if (events.doubleFlip) {
          audio.play({ frequency: 520, endFrequency: 740, duration: 0.16, waveform: 'sine', volume: 0.25 })
          const heldMult = effectiveMultiplier(state)
          // Suppress "x1.0 HELD" when the saved multiplier rounds to 1.0, and
          // offset the badge away from the bell and pull chevrons.
          if (heldMult >= 1.15) {
            const awayX = state.x + (state.pull === 'right' ? -22 : 22)
            pushCallout(view, `×${heldMult.toFixed(1)} HELD`, awayX, state.depth - 26, true)
          }
        }
        if (events.shrineClaimed) {
          const claim = events.shrineClaimed
          audio.play({ frequency: 587, endFrequency: 880, duration: 0.22, waveform: 'sine', volume: 0.2 })
          audio.play({ frequency: 880, endFrequency: 1175, duration: 0.24, waveform: 'triangle', volume: 0.14 })
          const scale = computeShaftScale(size.width, size.height)
          const originX = (size.width - SHAFT_WIDTH * scale) / 2
          const sx = originX + claim.x * scale
          const sy = size.height * 0.34 + (claim.depth - state.depth) * scale
          juice.burst(sx, sy, {
            count: 20, speed: [45, 170], life: [0.3, 0.75], hue: 40,
          })
          // Offset bonus label into open water above the censer so it stays clear of the bell.
          const labelX = claim.x < SHAFT_WIDTH / 2 ? claim.x + 14 : claim.x - 14
          pushCallout(view, `+${claim.bonus}`, labelX, claim.depth - 14, true)
        }
        if (events.died) {
          stopDrones()
          // The loudest sound in the game lands on the exact frame of contact.
          audio.play({ frequency: 96, endFrequency: 42, duration: 2.2, waveform: 'sine', volume: 0.5 })
          audio.play({ frequency: 144, endFrequency: 60, duration: 1.8, waveform: 'triangle', volume: 0.3 })

          const bell = bellScreenPosition(state, size.width, size.height)
          juice.addTrauma(TRAUMA_CATASTROPHE)
          juice.freeze(HITSTOP_HUGE)
          juice.burst(bell.x, bell.y, {
            count: 44, speed: [60, 300], life: [0.5, 1.35], hue: 160,
          })
          if (state.bestMultiplier >= 1.5) {
            juice.burst(bell.x, bell.y, {
              count: 18, speed: [40, 210], life: [0.35, 0.95], hue: 40,
            })
          }
          endingFor = END_BEAT
        }

        updateView(view, state, dt, size.width, size.height)
        input.endFrame()
        emitHud()
      },
      render() {
        render(ctx, state, juice, view, size.width, size.height, { touch })
      },
    })

    emitHud()
    loop.start()

    return {
      pause() {
        paused = true
        queuedPointerFlips = 0
        loop.pause()
        drone?.setVolume(0)
        harmonic?.setVolume(0)
      },
      resume() {
        paused = false
        loop.resume()
        drone?.setVolume(0.05)
      },
      destroy() {
        loop.stop()
        stopDrones()
        input.destroy()
        canvas.removeEventListener('pointerdown', onPointerDown)
        window.removeEventListener('resize', onResize)
        emitter.clear()
      },
      on: emitter.on,
    }
  },
}

export default ballast
