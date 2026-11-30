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
import { formatScore } from '../../lib/math.ts'
import { getAudio, type DroneHandle } from '../../lib/audio.ts'
import {
  FUEL_CAPACITY, altitude, approachQuality, canDeploySpare, createState, deploySpare, nextCavern,
  padAt, step, type DescentState,
} from './simulation.ts'
import { createView, render, updateView, type RenderOptions } from './renderer.ts'
import { resetCamera, type ViewSignals } from './art/view.ts'
import { preloadBackdrop } from './art/backdrops.ts'

/** Beat between a resolved landing and the next cavern, so the result lands. */
const CAVERN_PAUSE = 1.6
/**
 * Beat between the run ending and the score screen. Long enough to watch the
 * hull come apart and understand why; short enough not to feel like a penalty.
 */
const END_BEAT = 1.35
/** Beat between a wreck and the spare drone being lowered in. */
const SPARE_BEAT = 1.5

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

/** The game-over line: say what actually happened AND what to try next from this run. */
export function summaryFor(state: DescentState): string {
  const history = state.padHistory
  let trailingChasms = 0
  for (let i = history.length - 1; i >= 0 && history[i] === 8; i--) trailingChasms += 1

  if (state.phase === 'stranded' || state.endedDry) {
    if (trailingChasms >= 2) {
      return `Ran dry after ${trailingChasms} chasms in a row — refuel at a 3-pip depot or ×3 outpost first.`
    }
    if (state.dryDepotsVisited > 0) {
      return 'Ran dry after a low-supply depot — when its fuel pips are low, take ×3 instead.'
    }
    if (state.landings >= 2 && history.every((m) => m === 1)) {
      return `Ran out after ${state.landings} depots in a row — try ×3 or ×8 while the tank is full.`
    }
    if (state.landings === 0) {
      return 'Ran dry before touchdown. Pulse THRUST in short bursts toward the glowing ×1 deck.'
    }
    if (state.phase === 'stranded') {
      return 'Stranded on bare rock — refuel at a 3-pip pad before running low.'
    }
    return 'Ran dry — refuel at a 3-pip depot or ×3 outpost before diving deeper.'
  }

  switch (state.crash) {
    case 'roof':
      return 'Hit the roof too fast. Ease off HARD BURN near stalactites.'
    case 'tilted':
      return 'Landed leaning too far. Let go of steer a beat before touchdown.'
    default: {
      const mult = state.lastLanding?.padMultiplier ?? 0
      if (mult >= 8) {
        return 'Too fast into the ×8 chasm. Brake above the spires before dropping in.'
      }
      if (mult > 0) {
        return `Too fast onto the ×${mult} pad. Pulse THRUST until the velocity arrow turns dotted green.`
      }
      return state.landings === 0
        ? 'Hit bare rock too fast. Tap THRUST to soften the drop onto the glowing ×1 pad.'
        : 'Hit rock too fast. Hold SURVEY to stop time and plan your approach.'
    }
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
    preloadBackdrop(state.terrain.biome)
    preloadBackdrop('crystal')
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

    // Desktop mouse controls (click-and-drag to thrust and steer; right-click to survey).
    // Strictly mouse-only so phone touch buttons keep their dedicated split layout.
    const mouse = {
      down: false,
      rightDown: false,
      shift: false,
      anchorX: 0,
      anchorY: 0,
      curX: 0,
      curY: 0,
      steer: 0 as -1 | 0 | 1,
    }
    const MOUSE_DEADZONE = 18

    const updateMouseSteer = (clientX: number, clientY: number) => {
      const rect = canvas.getBoundingClientRect()
      mouse.curX = clientX - rect.left
      mouse.curY = clientY - rect.top
      const dx = mouse.curX - mouse.anchorX
      mouse.steer = dx < -MOUSE_DEADZONE ? -1 : dx > MOUSE_DEADZONE ? 1 : 0
      view.mouseDrag.active = mouse.down
      view.mouseDrag.anchorX = mouse.anchorX
      view.mouseDrag.anchorY = mouse.anchorY
      view.mouseDrag.curX = mouse.curX
      view.mouseDrag.curY = mouse.curY
      view.mouseDrag.steer = mouse.steer
      view.mouseDrag.hardBurn = mouse.down && mouse.shift
    }

    const releaseMouse = () => {
      mouse.down = false
      mouse.rightDown = false
      mouse.shift = false
      mouse.steer = 0
      view.mouseDrag.active = false
    }

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return
      if (e.button === 2) {
        mouse.rightDown = true
        return
      }
      if (e.button !== 0) return
      const rect = canvas.getBoundingClientRect()
      mouse.down = true
      mouse.shift = e.shiftKey
      mouse.anchorX = e.clientX - rect.left
      mouse.anchorY = e.clientY - rect.top
      updateMouseSteer(e.clientX, e.clientY)
      try { canvas.setPointerCapture(e.pointerId) } catch { /* ignore */ }
    }

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || !mouse.down) return
      mouse.shift = e.shiftKey
      updateMouseSteer(e.clientX, e.clientY)
    }

    const onPointerUp = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return
      if (e.button === 2) {
        mouse.rightDown = false
        return
      }
      releaseMouse()
    }

    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault()
    }

    canvas.addEventListener('pointerdown', onPointerDown)
    canvas.addEventListener('pointermove', onPointerMove)
    canvas.addEventListener('pointerup', onPointerUp)
    canvas.addEventListener('pointercancel', releaseMouse)
    canvas.addEventListener('contextmenu', onContextMenu)
    window.addEventListener('blur', releaseMouse)

    const isPortrait = () => size.width < size.height * 0.85
    const motionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    const renderOptions: RenderOptions = {
      hardBurn: false,
      touch,
      insetTop: 0,
      insetBottom: 0,
      lampBoost: 1,
      sideControls: false,
      reducedMotion: motionQuery?.matches === true,
      thrustButton: undefined,
    }
    const onMotionChange = (e: MediaQueryListEvent) => {
      renderOptions.reducedMotion = e.matches
    }
    motionQuery?.addEventListener?.('change', onMotionChange)
    const CONTROLS_FALLBACK = 268
    const controlsInset = (): number => {
      const stack = canvas.parentElement?.querySelector('.touch-power')
      if (!stack) return CONTROLS_FALLBACK
      const top = stack.getBoundingClientRect().top - canvas.getBoundingClientRect().top
      return Math.max(120, size.height - top + 14)
    }
    const measureThrust = () => {
      const button = canvas.parentElement?.querySelector('.touch-thrust')
      if (!button) return undefined
      const rect = button.getBoundingClientRect()
      const origin = canvas.getBoundingClientRect()
      return {
        x: rect.left - origin.left + rect.width / 2,
        y: rect.top - origin.top + rect.height / 2,
        radius: rect.width / 2,
      }
    }
    let sinceMeasure = 0
    const layout = () => {
      const compact = size.width <= 560
      const shortLandscape = size.height <= 460 && size.width > size.height
      renderOptions.insetTop = shortLandscape ? 56 : compact ? 96 : 104
      renderOptions.insetBottom = shortLandscape ? 20 : touch ? controlsInset() : 12
      renderOptions.lampBoost = touch || compact ? 1.3 : 1.1
      renderOptions.sideControls = touch && shortLandscape
      renderOptions.thrustButton = touch ? measureThrust() : undefined
    }
    layout()
    resetCamera(view, isPortrait())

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
        primaryLabel: 'BONUS',
        primaryValue: `×${state.runMultiplier}`,
        secondaryLabel: 'CAVE',
        secondaryValue: String(state.cavern + 1),
        tertiaryLabel: 'SPARE',
        tertiaryValue: String(state.spares),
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
      const best = state.bestLanding
        ? `${formatScore(state.bestLanding.points)} (×${state.bestLanding.padMultiplier})`
        : '—'
      emitter.emit('gameover', {
        score: state.score,
        summary: summaryFor(state),
        stats: [
          { label: 'LANDINGS', value: String(state.landings) },
          { label: 'PERFECT', value: String(state.perfectLandings) },
          { label: 'BEST LANDING', value: best },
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

        const portrait = isPortrait()
        if (state.phase === 'wrecked' || state.phase === 'stranded') {
          endingFor += dt
          updateView(view, state, { ...QUIET, portrait }, dt)
          if (canDeploySpare(state)) {
            if (endingFor >= SPARE_BEAT && deploySpare(state, rng)) {
              endingFor = 0
              resetCamera(view, portrait)
              view.wreckedFor = 0
              view.fade = 1
              lowFuelWarned = state.fuel / FUEL_CAPACITY < 0.25 ? 1 : 0
              audio.play({ frequency: 392, endFrequency: 523, duration: 0.18, waveform: 'triangle', volume: 0.22 })
              audio.play({ frequency: 523, endFrequency: 784, duration: 0.26, waveform: 'sine', volume: 0.18, attack: 0.09 })
              emitHud()
            }
          } else if (endingFor >= END_BEAT) {
            finish()
          }
          input.endFrame()
          return
        }

        if (state.phase === 'landed') {
          transition += dt
          updateView(view, state, { ...QUIET, transition: transition / CAVERN_PAUSE, portrait }, dt)
          if (transition >= CAVERN_PAUSE) {
            transition = 0
            nextCavern(state, rng)
            preloadBackdrop(state.terrain.biome)
            resetCamera(view, portrait)
            lowFuelWarned = state.fuel / FUEL_CAPACITY < 0.25 ? 1 : 0
          }
          input.endFrame()
          emitHud()
          return
        }

        hardBurn = input.state.space || (mouse.down && mouse.shift)
        const events = step(state, {
          rotateLeft: input.state.left || input.pressed('left') || (mouse.down && mouse.steer < 0),
          rotateRight: input.state.right || input.pressed('right') || (mouse.down && mouse.steer > 0),
          thrust: input.state.up || input.pressed('up') || (mouse.down && !mouse.shift),
          survey: input.state.down || mouse.rightDown,
          hardBurn,
        }, dt, rng)

        if (events.released) {
          audio.play({ frequency: 300, endFrequency: 190, duration: 0.09, waveform: 'square', volume: 0.12 })
          juice.addTrauma(TRAUMA_SMALL * 0.4)
        }

        if (events.beaconCollected) {
          audio.play({ frequency: 660, endFrequency: 990, duration: 0.18, waveform: 'sine', volume: 0.24 })
          audio.play({ frequency: 990, endFrequency: 1320, duration: 0.24, waveform: 'triangle', volume: 0.18, attack: 0.08 })
          buzz(14)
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
            count: perfect ? 40 : 20,
            speed: [2.5, 10],
            life: [0.45, 1.15],
            size: [0.07, 0.2],
            hue: perfect ? 148 : 42,
          })
          // Joyful celebratory touchdown fanfare (warm two-note chord, or 3-note major arpeggio on PERFECT).
          if (perfect) {
            audio.play({ frequency: 523, endFrequency: 523, duration: 0.24, waveform: 'triangle', volume: 0.34 })
            audio.play({ frequency: 659, endFrequency: 659, duration: 0.28, waveform: 'sine', volume: 0.32, attack: 0.07 })
            audio.play({ frequency: 1046, endFrequency: 1174, duration: 0.52, waveform: 'sine', volume: 0.34, attack: 0.15 })
          } else {
            audio.play({ frequency: 392, endFrequency: 440, duration: 0.22, waveform: 'triangle', volume: 0.3 })
            audio.play({ frequency: 587, endFrequency: 659, duration: 0.32, waveform: 'sine', volume: 0.26, attack: 0.08 })
          }
          buzz(perfect ? [20, 45, 40] : 25)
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
          inUpdraft: events.inUpdraft === true,
          beaconCollected: events.beaconCollected,
          portrait,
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
        releaseMouse()
        thrustDrone?.setVolume(0)
      },
      resume: () => loop.resume(),
      destroy() {
        loop.stop()
        thrustDrone?.stop()
        input.destroy()
        canvas.removeEventListener('pointerdown', onPointerDown)
        canvas.removeEventListener('pointermove', onPointerMove)
        canvas.removeEventListener('pointerup', onPointerUp)
        canvas.removeEventListener('pointercancel', releaseMouse)
        canvas.removeEventListener('contextmenu', onContextMenu)
        window.removeEventListener('blur', releaseMouse)
        window.removeEventListener('resize', onResize)
        motionQuery?.removeEventListener?.('change', onMotionChange)
        emitter.clear()
      },
      on: emitter.on,
    }
  },
}

export default descent
