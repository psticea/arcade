import type { GameModule, GameOptions, GameInstance } from '../../lib/types.ts'
import { createEmitter } from '../../lib/emitter.ts'
import { createRng } from '../../lib/prng.ts'
import { createInputManager, readDirection } from '../../lib/input.ts'
import { createGameLoop } from '../../lib/loop.ts'
import {
  createJuice, TRAUMA_SMALL, TRAUMA_BIG, TRAUMA_CATASTROPHE,
  HITSTOP_SMALL, HITSTOP_LARGE, HITSTOP_HUGE,
} from '../../lib/juice.ts'
import { fitCanvas } from '../../lib/neon.ts'
import { getAudio, type DroneHandle, type ToneSpec } from '../../lib/audio.ts'
import { formatScore } from '../../lib/math.ts'
import {
  clearBonus, createState, step, streakMultiplier,
  type CleaveState, type DeathCause,
} from './simulation.ts'
import {
  addFlash, addImpact, addPopup, addUnzip, computeLayout, createView, levelColour, render,
  showBanner, updateView,
} from './renderer.ts'
import { createGestures } from './gestures.ts'
import * as P from './palette.ts'

const PENTATONIC = [330, 370, 415, 494, 554, 659] as const

function deathSummary(state: CleaveState): string {
  const cleared = state.stats.levelsCleared
  const prefix = cleared > 0
    ? `Cleared ${cleared} reef${cleared === 1 ? '' : 's'}. `
    : ''
  const cause: DeathCause | undefined = state.lastDeathCause
  if (cause === 'self') {
    return `${prefix}You crossed your own line — watch the red × warning and leave space to turn.`
  }
  if (cause === 'sparx') {
    return `${prefix}A reef crab caught you on shore — step into open water or land away from where you left.`
  }
  if (cleared > 0) {
    return `${prefix}A jellyfish snipped your line — tidy cuts and SURGE beat its chase.`
  }
  return 'A jellyfish snipped your line. Cut on the far side of the reef and use SURGE to reach shore.'
}

const cleave: GameModule = {
  mount(canvas: HTMLCanvasElement, options: GameOptions): GameInstance {
    const emitter = createEmitter()
    const rng = createRng(options.seed)
    const input = createInputManager()
    const juice = createJuice(400)
    const audio = getAudio()
    const touch = typeof window !== 'undefined'
      && (window.matchMedia?.('(pointer: coarse)').matches === true || (navigator.maxTouchPoints ?? 0) > 0)
    const view = createView(touch)
    const timers = new Set<number>()

    const state: CleaveState = createState(rng)
    if (import.meta.env.DEV) (window as unknown as { __cleave?: CleaveState }).__cleave = state
    let size = fitCanvas(canvas)
    let finished = false
    let lineDrone: DroneHandle | undefined
    let coachedTangle = false

    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas 2D is not available in this browser')

    const onResize = () => { size = fitCanvas(canvas) }
    window.addEventListener('resize', onResize)

    const cellSize = () => computeLayout(size.width, size.height, touch).cell
    const gestures = createGestures(canvas, cellSize)

    /** Play a phrase of notes, `gap` seconds apart. */
    const phrase = (notes: ToneSpec[], gap: number) => {
      notes.forEach((note, i) => {
        if (i === 0) {
          audio.play(note)
          return
        }
        const id = window.setTimeout(() => {
          timers.delete(id)
          audio.play(note)
        }, i * gap * 1000)
        timers.add(id)
      })
    }

    /** Soft sunlit ocean swell bed under play, never competing with cues. */
    let swellIn = 2.0
    const ambience = (dt: number) => {
      swellIn -= dt
      if (swellIn > 0) return
      swellIn = 3.2 + Math.random() * 3.0
      audio.noise(1.3, 0.022, 420)
    }

    const emitHud = () => {
      emitter.emit('hud', {
        score: state.score,
        primaryLabel: 'REEF',
        primaryValue: String(state.level),
        secondaryLabel: 'BONUS',
        secondaryValue: formatScore(clearBonus(state)),
        gauge: state.surge,
        gaugeLabel: 'SURGE',
      })
    }

    const stopDrone = () => {
      lineDrone?.stop()
      lineDrone = undefined
    }

    const finish = () => {
      if (finished) return
      finished = true
      stopDrone()
      gestures.clear()
      phrase([
        { frequency: 392, duration: 0.22, waveform: 'triangle', volume: 0.28 },
        { frequency: 330, duration: 0.22, waveform: 'triangle', volume: 0.28 },
        { frequency: 262, endFrequency: 196, duration: 0.65, waveform: 'triangle', volume: 0.3 },
      ], 0.2)
      const bestChain = state.stats.bestStreak >= 2
        ? `×${streakMultiplier(state.stats.bestStreak).toFixed(2).replace(/0$/, '')}`
        : '×1'
      emitter.emit('gameover', {
        score: state.score,
        summary: deathSummary(state),
        stats: [
          { label: 'REEF', value: String(state.level) },
          { label: 'BEST CUT', value: `${state.stats.bestCut.toFixed(1)}%` },
          { label: 'BEST CHAIN', value: bestChain },
          state.stats.trapped > 0
            ? { label: 'CAPTURED', value: String(state.stats.trapped) }
            : { label: 'PEARLS', value: String(state.stats.gems) },
        ],
      })
    }

    showBanner(view, 'REEF 1', 'CLAIM 75% OF THE LAGOON', levelColour(1), 1.2)

    const loop = createGameLoop({
      step(dt) {
        if (finished) return
        input.beginFrame(dt)
        updateView(view, state, dt)
        if (!juice.update(dt)) {
          return
        }
        if (state.phase === 'play' || state.phase === 'ready') ambience(dt)

        const keys = readDirection(input)
        const swipeHeld = gestures.held()
        const direction = keys.dx !== 0 || keys.dy !== 0 || !swipeHeld
          ? keys
          : { dx: swipeHeld.x, dy: swipeHeld.y }
        const turn = input.pressed('left') ? { x: -1, y: 0 }
          : input.pressed('right') ? { x: 1, y: 0 }
            : input.pressed('up') ? { x: 0, y: -1 }
              : input.pressed('down') ? { x: 0, y: 1 }
                : gestures.take()
        const events = step(
          state,
          { dx: direction.dx, dy: direction.dy, turn, surge: input.state.space },
          dt,
          rng,
        )
        const cell = cellSize()
        const colour = levelColour(state.level)

        if (events.startedCut) {
          audio.play({ frequency: 520, endFrequency: 720, duration: 0.08, waveform: 'triangle', volume: 0.16 })
          lineDrone ??= audio.drone(130, 0.032)
        }

        if (state.player.drawing && lineDrone) {
          const maxAlert = state.qix.reduce((m, q) => Math.max(m, q.alert), 0)
          lineDrone.setFrequency(130 + Math.min(state.trail.length, 80) * 2.8 + maxAlert * 75 + (state.surging ? 45 : 0))
          lineDrone.setVolume(0.036 + maxAlert * 0.024)
        }

        if (events.claimed) {
          stopDrone()
          const claim = events.claimed
          const big = claim.percent >= 12
          addFlash(view, claim.cells, claim.originX, claim.originY, colour)
          addPopup(view, claim.cx + 0.5, claim.cy + 0.5, `+${formatScore(claim.points)}`,
            big ? '#fffaf0' : colour, big ? 1.45 : claim.percent >= 5 ? 1.12 : 0.88)

          let stackY = claim.cy + 2.5
          if (claim.clean) {
            const label = claim.streak >= 2
              ? `CLEAN CHAIN ×${streakMultiplier(claim.streak).toFixed(2).replace(/0$/, '')}`
              : claim.tier >= 4
                ? `BOLD CUT ×${claim.sizeMult}`
                : claim.tier >= 3
                  ? `GREAT CUT ×${claim.sizeMult}`
                  : 'CLEAN CUT!'
            addPopup(view, claim.cx + 0.5, stackY, label, P.GOLD, 0.92)
            stackY += 2.2
          } else if (claim.tier >= 3 && !claim.split) {
            addPopup(view, claim.cx + 0.5, stackY, `BIG CUT ×${claim.sizeMult}`, colour, 0.88)
            stackY += 2.2
          } else if (!coachedTangle && !claim.split && claim.bends >= 5 && state.level <= 2) {
            coachedTangle = true
            addPopup(view, claim.cx + 0.5, stackY, 'TIDY BOXES PAY MORE', '#fffaf0', 0.8)
            stackY += 2.2
          }

          if (claim.closeCall) {
            addPopup(view, claim.cx + 0.5, claim.cy - 2.3, 'CLOSE CALL!', P.GOOD_GREEN, 1.0)
            audio.play({ frequency: 1319, endFrequency: 1568, duration: 0.14, waveform: 'sine', volume: 0.22 })
          }
          if (claim.split) {
            showBanner(view, 'SPLIT!', 'BOTH SIDES OCCUPIED — SEAL ONE', P.JELLY_LIGHT, 1.25)
          }
          if (claim.gems > 0) {
            addPopup(view, claim.cx + 0.5, stackY, claim.gems > 1 ? `${claim.gems} PEARLS!` : 'PEARL!', P.PEARL_GOLD, 0.95)
          }
          if (claim.trapped > 0) {
            addPopup(view, claim.cx + 0.5, claim.cy - 3.6, 'CAPTURED!', '#fffaf0', 1.35)
          }

          juice.addTrauma(big ? TRAUMA_BIG * 0.7 : TRAUMA_SMALL * 0.55)
          if (big || claim.trapped > 0) juice.freeze(big ? HITSTOP_LARGE * 0.85 : HITSTOP_SMALL)
          juice.burst((claim.originX + 0.5) * cell, (claim.originY + 0.5) * cell, {
            count: big ? 30 : 14, speed: [50, big ? 280 : 170], life: [0.28, 0.72], hue: 42,
          })

          const root = PENTATONIC[Math.min(PENTATONIC.length - 1, Math.max(0, claim.streak - 1))] ?? 330
          phrase([
            { frequency: root, duration: 0.1, waveform: 'triangle', volume: 0.24 },
            { frequency: root * 1.25, duration: 0.1, waveform: 'triangle', volume: 0.24 },
            { frequency: root * 1.5, duration: big ? 0.3 : 0.16, waveform: 'sine', volume: 0.26 },
          ], 0.05)
          if (claim.gems > 0) {
            phrase([
              { frequency: 1047, duration: 0.12, waveform: 'sine', volume: 0.24 },
              { frequency: 1319, duration: 0.12, waveform: 'sine', volume: 0.22 },
              { frequency: 1568, duration: 0.26, waveform: 'sine', volume: 0.22 },
            ], 0.065)
          }
          if (claim.trapped > 0) {
            phrase([
              { frequency: 523, duration: 0.13, waveform: 'triangle', volume: 0.3 },
              { frequency: 659, duration: 0.13, waveform: 'triangle', volume: 0.3 },
              { frequency: 784, duration: 0.13, waveform: 'triangle', volume: 0.3 },
              { frequency: 1047, duration: 0.45, waveform: 'triangle', volume: 0.32 },
            ], 0.085)
          }
        }

        if (events.died) {
          stopDrone()
          gestures.clear()
          const died = events.died
          addUnzip(view, died.trail, died.startX, died.startY)
          addImpact(view, died.x, died.y, died.cause === 'sparx' ? P.CRAB_SHELL : P.WARN_RED)
          juice.addTrauma(TRAUMA_CATASTROPHE * 0.75)
          juice.freeze(HITSTOP_HUGE * 0.8)
          juice.burst((died.x + 0.5) * cell, (died.y + 0.5) * cell, {
            count: 34, speed: [70, 290], life: [0.4, 0.9], hue: died.cause === 'sparx' ? 22 : 350,
          })
          audio.noise(0.32, 0.24, 650)
          audio.play({ frequency: 340, endFrequency: 95, duration: 0.45, waveform: 'triangle', volume: 0.28 })
          if (state.lives > 0) {
            const title = died.cause === 'self'
              ? 'CROSSED YOUR LINE!'
              : died.cause === 'sparx'
                ? 'PINCHED ON SHORE!'
                : 'LINE SNIPPED!'
            const sub = died.cause === 'self'
              ? `LEAVE ROOM TO TURN · ${state.lives} LEFT`
              : died.cause === 'sparx'
                ? `CRABS WAIT WHERE YOU LEFT · ${state.lives} LEFT`
                : `JELLYFISH TOUCHED YOUR LINE · ${state.lives} LEFT`
            showBanner(view, title, sub, P.WARN_RED, 1.15)
          }
        }

        if (events.extraLife) {
          showBanner(view, 'EXTRA BOAT!', '', P.GOOD_GREEN, 1.2)
          phrase([
            { frequency: 784, duration: 0.09, waveform: 'triangle', volume: 0.24 },
            { frequency: 1047, duration: 0.22, waveform: 'triangle', volume: 0.24 },
          ], 0.08)
        }

        if (events.levelClear) {
          gestures.clear()
          const clear = events.levelClear
          showBanner(view,
            clear.perfect ? 'TOTAL CAPTURE!' : 'REEF CLAIMED!',
            `${Math.floor(clear.percent)}%  ·  BONUS +${formatScore(clear.bonus)}`,
            colour, 2.2)
          juice.addTrauma(TRAUMA_BIG * 0.7)
          phrase([523, 659, 784, 1047, 1319].map((f, i) => ({
            frequency: f, duration: i === 4 ? 0.45 : 0.11, waveform: 'triangle' as const, volume: 0.26,
          })), 0.09)
        }

        if (events.levelStart) {
          const p = state.level
          const sub = p === 2
            ? 'REEF CRABS PATROL THE SHORE'
            : p === 4
              ? 'TWO JELLYFISH IN THE LAGOON'
              : p === 7
                ? 'THREE JELLYFISH!'
                : `${P.biomeFor(p).name} · CLAIM 75%`
          showBanner(view, `REEF ${p}`, sub, levelColour(p), 1.35)
          audio.play({ frequency: 440, endFrequency: 784, duration: 0.26, waveform: 'triangle', volume: 0.24 })
        }

        if (events.gameOver) finish()

        input.endFrame()
        emitHud()
      },
      render() {
        render(ctx, state, view, juice, size.width, size.height)
      },
    })

    emitHud()
    loop.start()

    return {
      pause() {
        loop.pause()
        gestures.clear()
        lineDrone?.setVolume(0)
      },
      resume: () => loop.resume(),
      destroy() {
        loop.stop()
        stopDrone()
        gestures.destroy()
        for (const id of timers) window.clearTimeout(id)
        timers.clear()
        input.destroy()
        window.removeEventListener('resize', onResize)
        emitter.clear()
      },
      on: emitter.on,
    }
  },
}

export default cleave
