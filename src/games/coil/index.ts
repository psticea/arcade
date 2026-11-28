import type { GameModule, GameOptions, GameInstance } from '../../lib/types.ts'
import { createEmitter } from '../../lib/emitter.ts'
import { createRng } from '../../lib/prng.ts'
import { createInputManager } from '../../lib/input.ts'
import { createGameLoop } from '../../lib/loop.ts'
import { createJuice, TRAUMA_SMALL, TRAUMA_BIG, TRAUMA_CATASTROPHE, HITSTOP_HUGE } from '../../lib/juice.ts'
import { fitCanvas } from '../../lib/neon.ts'
import { getAudio, type DroneHandle } from '../../lib/audio.ts'
import {
  SPRINT_SECONDS, createState, queueTurn, step, timeRemaining, type CoilState, type StepEvents,
} from './simulation.ts'
import { render, type RenderCache } from './renderer.ts'
import { computeLayout } from './art/layout.ts'
import { addPopup, createView, updateView } from './art/view.ts'
import { PALETTE } from './art/palette.ts'

/** Let the crash land before the game-over card covers it. */
const DEATH_BEAT = 0.9
const TIMEUP_BEAT = 0.7
const HOT_HITSTOP = 0.035

/** Rising notes for a hot chain: each bite in a chain sings one step higher. */
const CHAIN_STEPS = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24]

const DIRECTIONS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  KeyA: [-1, 0],
  KeyD: [1, 0],
  KeyW: [0, -1],
  KeyS: [0, 1],
}

function isTouch(): boolean {
  return window.matchMedia?.('(pointer: coarse)').matches === true || (navigator.maxTouchPoints ?? 0) > 0
}

function buzz(pattern: number | number[]): void {
  try {
    navigator.vibrate?.(pattern)
  } catch {
    // Haptics are a nicety; browsers that refuse them lose nothing.
  }
}

const coil: GameModule = {
  mount(canvas: HTMLCanvasElement, options: GameOptions): GameInstance {
    const emitter = createEmitter()
    const rng = createRng(options.seed)
    const input = createInputManager()
    const juice = createJuice(320)
    const audio = getAudio()
    const mode = options.mode === 'sprint' ? 'sprint' : 'endless'
    const touch = isTouch()

    const state: CoilState = createState(rng, mode)
    // Dev builds expose the live state so phone-viewport playtests can be scripted.
    if (import.meta.env.DEV) (window as unknown as { __coil?: CoilState }).__coil = state
    const view = createView()
    const cache: RenderCache = {}
    let size = fitCanvas(canvas)
    let finished = false
    let paused = false
    let endingIn = -1
    let bed: DroneHandle | undefined
    let heatDrone: DroneHandle | undefined
    let audioTick = 0

    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas 2D is not available in this browser')

    const onResize = () => { size = fitCanvas(canvas) }
    window.addEventListener('resize', onResize)

    // Turns are taken from key and swipe events in the order they happened, and
    // fed to the simulation even through a freeze frame, so nothing is dropped.
    const pendingTurns: [number, number][] = []

    const onKeyDown = (event: KeyboardEvent) => {
      const dir = DIRECTIONS[event.code]
      if (!dir || event.repeat || finished || paused) return
      pendingTurns.push(dir)
    }
    window.addEventListener('keydown', onKeyDown)

    // Swipe anywhere that is not a button. A drag that keeps going turns again
    // each time it travels far enough, so a whole zig-zag fits in one stroke.
    let swipe: { id: number; x: number; y: number } | undefined
    const swipeThreshold = () => Math.max(14, computeLayout(size.width, size.height, touch).cell * 0.6)
    const onPointerDown = (event: PointerEvent) => {
      if (finished || paused || swipe) return
      const target = event.target as Element | null
      if (target?.closest?.('button, a, input, .overlay')) return
      swipe = { id: event.pointerId, x: event.clientX, y: event.clientY }
    }
    const onPointerMove = (event: PointerEvent) => {
      if (!swipe || event.pointerId !== swipe.id) return
      const dx = event.clientX - swipe.x
      const dy = event.clientY - swipe.y
      if (Math.max(Math.abs(dx), Math.abs(dy)) < swipeThreshold()) return
      pendingTurns.push(Math.abs(dx) > Math.abs(dy) ? [Math.sign(dx), 0] : [0, Math.sign(dy)])
      swipe.x = event.clientX
      swipe.y = event.clientY
    }
    const onPointerEnd = (event: PointerEvent) => {
      if (swipe && event.pointerId === swipe.id) swipe = undefined
    }
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerEnd)
    window.addEventListener('pointercancel', onPointerEnd)

    const emitHud = () => {
      emitter.emit('hud', {
        score: state.score,
        primaryLabel: state.combo > 0 && state.alive ? `POT ×${state.combo}` : 'POT',
        primaryValue: state.pot > 0 ? String(state.pot) : '—',
        secondaryLabel: mode === 'sprint' ? 'TIME' : 'LENGTH',
        secondaryValue: mode === 'sprint'
          ? timeRemaining(state).toFixed(1)
          : String(state.snake.length),
      })
    }

    const stopDrones = () => {
      bed?.stop()
      heatDrone?.stop()
      bed = undefined
      heatDrone = undefined
    }

    const finish = () => {
      if (finished) return
      finished = true
      stopDrones()
      const lost = state.lostPot
      const summary = state.cause === 'timeup'
        ? lost > 0 ? `Time — with ${lost} still riding. Bank before the whistle.` : 'Time. Everything was banked.'
        : lost > 0
          ? `${state.cause === 'wall' ? 'Hit the wall' : 'Bit your own tail'} with ${lost} unbanked. One too many.`
          : state.cause === 'wall' ? 'You met the wall.' : 'You bit your own tail.'
      emitter.emit('gameover', {
        score: state.score,
        summary,
        stats: [
          { label: 'LOST', value: String(lost) },
          { label: 'BEST BANK', value: String(state.bestBank) },
          { label: 'BEST CHAIN', value: `×${state.bestCombo}` },
          { label: 'FIZZLED', value: String(state.fizzledPoints) },
          { label: 'BANKS', value: String(state.banks) },
          { label: 'LENGTH', value: String(state.snake.length) },
          { label: 'TIME', value: `${state.elapsed.toFixed(1)}s` },
        ],
      })
    }

    const react = (events: StepEvents) => {
      const { cell } = computeLayout(size.width, size.height, touch)
      const head = state.snake[0]
      const hx = head ? (head.x + 0.5) * cell : 0
      const hy = head ? (head.y + 0.5) * cell : 0

      if (events.started) {
        audio.play({ frequency: 330, endFrequency: 660, duration: 0.12, waveform: 'triangle', volume: 0.2 })
        bed = audio.drone(55, 0.03)
        heatDrone = audio.drone(110, 0)
      }
      if (events.phaseDud) {
        audio.play({ frequency: 140, endFrequency: 90, duration: 0.09, waveform: 'square', volume: 0.14 })
        buzz(8)
      }

      if (events.fizzled && head) {
        audio.noise(0.5, 0.22, 2400)
        audio.play({ frequency: 330, endFrequency: 140, duration: 0.45, waveform: 'triangle', volume: 0.22 })
        juice.burst(hx, hy, { count: 16, speed: [20, 90], life: [0.5, 1], size: [2, 4], hue: 30 })
        addPopup(view, {
          x: head.x, y: head.y, text: `FIZZLED −${events.fizzled}`,
          color: '#a9b4b0', size: 0.62, life: 1.3,
        })
        buzz([20, 30, 20])
      }

      if (events.ate === 'hot' && head) {
        const note = CHAIN_STEPS[Math.min(state.combo - 1, CHAIN_STEPS.length - 1)] ?? 0
        const f = 392 * Math.pow(2, note / 12)
        audio.play({ frequency: f, endFrequency: f * 1.5, duration: 0.16, waveform: 'triangle', volume: 0.34 })
        audio.play({ frequency: f * 2, duration: 0.06, waveform: 'square', volume: 0.08 })
        juice.addTrauma(TRAUMA_SMALL)
        juice.freeze(HOT_HITSTOP)
        juice.burst(hx, hy, { count: 14, speed: [40, 170], life: [0.25, 0.55], size: [2, 4], hue: 24 })
        addPopup(view, {
          x: head.x, y: head.y, text: `+${events.potGain ?? 0}`,
          color: PALETTE.hotMid, size: 0.62, life: 0.8,
        })
        buzz(10)
      }

      if (events.ate === 'safe' && head) {
        const banked = events.banked ?? 0
        const big = banked >= 300
        audio.play({ frequency: 784, endFrequency: 1046, duration: 0.14, waveform: 'sine', volume: 0.3 })
        if (banked > 10) {
          window.setTimeout(() => audio.play({ frequency: 1046, endFrequency: 1568, duration: 0.22, waveform: 'sine', volume: 0.28 }), 70)
          if (big) window.setTimeout(() => audio.play({ frequency: 1568, endFrequency: 2093, duration: 0.3, waveform: 'triangle', volume: 0.22 }), 150)
          juice.addTrauma(big ? TRAUMA_BIG : TRAUMA_SMALL)
          juice.burst(hx, hy, { count: big ? 34 : 18, speed: [60, big ? 260 : 180], life: [0.4, 0.9], size: [2, 4.5], hue: 45 })
          addPopup(view, {
            x: head.x, y: head.y, text: `BANK +${banked}`,
            color: PALETTE.gold, size: big ? 0.9 : 0.72, life: 1.2,
          })
          buzz([12, 40, 18])
        } else {
          juice.burst(hx, hy, { count: 8, speed: [30, 110], life: [0.2, 0.45], hue: 205 })
          addPopup(view, { x: head.x, y: head.y, text: '+10', color: PALETTE.pearlMid, size: 0.5, life: 0.7 })
        }
      }

      if (events.phased) {
        audio.play({ frequency: 1400, endFrequency: 300, duration: 0.3, waveform: 'sine', volume: 0.26 })
        audio.noise(0.22, 0.08, 3200)
        buzz(15)
      }

      if (events.stalled) {
        audio.play({ frequency: 150, endFrequency: 110, duration: 0.12, waveform: 'square', volume: 0.16 })
        buzz(20)
      }

      if (events.died) {
        stopDrones()
        if (events.died === 'timeup') {
          endingIn = TIMEUP_BEAT
          audio.play({ frequency: 523, endFrequency: 1046, duration: 0.4, waveform: 'triangle', volume: 0.3 })
          if (state.lostPot > 0 && head) {
            addPopup(view, { x: head.x, y: head.y, text: `−${state.lostPot}`, color: PALETTE.danger, size: 0.9, life: 1.2 })
            juice.burst(hx, hy, { count: 20, speed: [30, 140], life: [0.5, 1], hue: 30 })
          }
        } else {
          endingIn = DEATH_BEAT
          juice.addTrauma(TRAUMA_CATASTROPHE)
          juice.freeze(HITSTOP_HUGE)
          juice.burst(hx, hy, { count: 44, speed: [60, 300], life: [0.5, 1.1], size: [2, 5], hue: 150 })
          audio.noise(0.45, 0.35, 900)
          audio.play({ frequency: 220, endFrequency: 55, duration: 0.8, waveform: 'sawtooth', volume: 0.32 })
          buzz([40, 30, 90])
          if (state.lostPot > 0 && head) {
            juice.burst(hx, hy, { count: 24, speed: [30, 160], life: [0.6, 1.2], size: [2, 4], hue: 45 })
            addPopup(view, {
              x: head.x, y: head.y, text: `−${state.lostPot}`,
              color: PALETTE.danger, size: 0.95, life: DEATH_BEAT + 0.4,
            })
            window.setTimeout(() => audio.play({ frequency: 440, endFrequency: 110, duration: 0.6, waveform: 'triangle', volume: 0.24 }), 160)
          }
        }
      }
    }

    const updateDrones = (dt: number) => {
      audioTick += dt
      if (audioTick < 0.1 || !bed) return
      audioTick = 0
      bed.setFrequency(55 * (1 + view.heat * 0.5))
      heatDrone?.setFrequency(110 * (1 + view.heat * 0.5))
      heatDrone?.setVolume(0.028 * view.heat)
    }

    // The fuse ticks in its last stretch, faster as it burns down.
    let tickIn = 0
    const updateFuseTick = (dt: number) => {
      if (state.pot <= 0 || !state.alive || state.fuse > 1.5) {
        tickIn = 0
        return
      }
      tickIn -= dt
      if (tickIn > 0) return
      tickIn = 0.12 + state.fuse * 0.18
      audio.play({ frequency: 1800, duration: 0.03, waveform: 'square', volume: 0.06, jitter: 0 })
    }

    /** Feedback the instant a turn is accepted, not when the next cell is reached. */
    const turnTick = () => {
      audio.play({ frequency: 1250, duration: 0.03, waveform: 'triangle', volume: 0.08, jitter: 0.03 })
      buzz(6)
    }

    const loop = createGameLoop({
      step(dt) {
        if (finished) return

        if (endingIn >= 0) {
          juice.update(dt)
          updateView(view, state, {}, dt)
          emitHud()
          endingIn -= dt
          if (endingIn < 0) finish()
          return
        }

        let started = false
        for (const [dx, dy] of pendingTurns) {
          const was = state.started
          if (queueTurn(state, dx, dy)) {
            if (!was) started = true
            else turnTick()
          }
        }
        pendingTurns.length = 0

        input.beginFrame(dt)
        if (!juice.update(dt)) {
          // Frozen: keep any SPACE press for the first live frame after.
          if (started) react({ started })
          updateView(view, state, {}, dt)
          return
        }

        const events = step(state, { dx: 0, dy: 0, phase: input.pressed('space') }, dt, rng)
        if (started) events.started = true
        react(events)
        updateView(view, state, events, dt)
        updateDrones(dt)
        updateFuseTick(dt)
        input.endFrame()
        emitHud()
      },
      render() {
        render(ctx, state, view, juice, size.width, size.height, touch, cache)
      },
    })

    emitHud()
    loop.start()

    return {
      pause() {
        paused = true
        swipe = undefined
        pendingTurns.length = 0
        bed?.setVolume(0)
        heatDrone?.setVolume(0)
        loop.pause()
      },
      resume() {
        paused = false
        bed?.setVolume(0.03)
        loop.resume()
      },
      destroy() {
        loop.stop()
        stopDrones()
        input.destroy()
        window.removeEventListener('resize', onResize)
        window.removeEventListener('keydown', onKeyDown)
        window.removeEventListener('pointerdown', onPointerDown)
        window.removeEventListener('pointermove', onPointerMove)
        window.removeEventListener('pointerup', onPointerEnd)
        window.removeEventListener('pointercancel', onPointerEnd)
        emitter.clear()
      },
      on: emitter.on,
    }
  },
}

export default coil
export { SPRINT_SECONDS }
