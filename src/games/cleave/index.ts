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
import { clearBonus, createState, step, type CleaveState } from './simulation.ts'
import {
  addFlash, addPopup, addUnzip, computeLayout, createView, levelColour, render,
  showBanner, updateView,
} from './renderer.ts'

const cleave: GameModule = {
  mount(canvas: HTMLCanvasElement, options: GameOptions): GameInstance {
    const emitter = createEmitter()
    const rng = createRng(options.seed)
    const input = createInputManager()
    const juice = createJuice(600)
    const audio = getAudio()
    const view = createView()
    const timers = new Set<number>()

    const state: CleaveState = createState(rng)
    let size = fitCanvas(canvas)
    let finished = false
    let lineDrone: DroneHandle | undefined

    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas 2D is not available in this browser')

    const onResize = () => { size = fitCanvas(canvas) }
    window.addEventListener('resize', onResize)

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

    const cellSize = () => computeLayout(size.width, size.height).cell

    const emitHud = () => {
      emitter.emit('hud', {
        score: state.score,
        primaryLabel: 'LEVEL',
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
      phrase([
        { frequency: 392, duration: 0.25, waveform: 'square', volume: 0.3 },
        { frequency: 311, duration: 0.25, waveform: 'square', volume: 0.3 },
        { frequency: 196, endFrequency: 98, duration: 0.8, waveform: 'sawtooth', volume: 0.35 },
      ], 0.22)
      emitter.emit('gameover', {
        score: state.score,
        summary: state.stats.levelsCleared > 0
          ? `Cleared ${state.stats.levelsCleared} level${state.stats.levelsCleared === 1 ? '' : 's'} before the jellyfish caught up.`
          : 'The jellyfish kept the field.',
        stats: [
          { label: 'LEVEL', value: String(state.level) },
          { label: 'BEST CUT', value: `${state.stats.bestCut.toFixed(1)}%` },
          { label: 'GEMS', value: String(state.stats.gems) },
          { label: 'CAPTURED', value: String(state.stats.trapped) },
        ],
      })
    }

    showBanner(view, 'LEVEL 1', 'CLAIM 75%', levelColour(1), 1.5)

    const loop = createGameLoop({
      step(dt) {
        if (finished) return
        input.beginFrame(dt)
        updateView(view, state, dt)
        if (!juice.update(dt)) {
          // Frozen for a beat: keep any fresh press for the first step after,
          // since that is exactly when players press to launch the next line.
          return
        }

        const direction = readDirection(input)
        const turn = input.pressed('left') ? { x: -1, y: 0 }
          : input.pressed('right') ? { x: 1, y: 0 }
            : input.pressed('up') ? { x: 0, y: -1 }
              : input.pressed('down') ? { x: 0, y: 1 }
                : null
        const events = step(state, { dx: direction.dx, dy: direction.dy, turn, surge: input.state.space }, dt, rng)
        const cell = cellSize()
        const colour = levelColour(state.level)

        if (events.startedCut) {
          audio.play({ frequency: 660, endFrequency: 880, duration: 0.07, waveform: 'square', volume: 0.16 })
          lineDrone ??= audio.drone(110, 0.04)
        }

        if (state.player.drawing && lineDrone) {
          lineDrone.setFrequency(110 + Math.min(state.trail.length, 120) * 3 + (state.surging ? 60 : 0))
          lineDrone.setVolume(0.05)
        }

        if (events.claimed) {
          stopDrone()
          const claim = events.claimed
          const big = claim.percent >= 12
          addFlash(view, claim.cells, claim.originX, claim.originY, colour)
          addPopup(view, claim.cx + 0.5, claim.cy + 0.5, `+${formatScore(claim.points)}`,
            big ? '#ffffff' : colour, big ? 1.6 : claim.percent >= 4 ? 1.15 : 0.85)
          if (claim.tier > 1) {
            addPopup(view, claim.cx + 0.5, claim.cy + 2.6, `BIG CUT ×${claim.tier}`, colour, 0.9)
          }
          if (claim.split) {
            showBanner(view, 'SPLIT!', 'BOTH SIDES OCCUPIED — CUT AGAIN', '#c86bff', 1.3)
          }
          if (claim.gems > 0) {
            addPopup(view, claim.cx + 0.5, claim.cy + 4.6, claim.gems > 1 ? `${claim.gems} GEMS` : 'GEM', '#ffd84a', 0.9)
          }
          if (claim.trapped > 0) {
            addPopup(view, claim.cx + 0.5, claim.cy - 3, 'CAPTURED!', '#ffffff', 1.4)
          }
          juice.addTrauma(big ? TRAUMA_BIG : TRAUMA_SMALL * 0.6)
          if (big || claim.trapped > 0) juice.freeze(big ? HITSTOP_LARGE : HITSTOP_SMALL)
          juice.burst((claim.originX + 0.5) * cell, (claim.originY + 0.5) * cell, {
            count: big ? 40 : 16, speed: [60, big ? 380 : 200], life: [0.3, 0.8], hue: 190,
          })

          const root = 330 + Math.min(claim.percent, 30) * 12
          phrase([
            { frequency: root, duration: 0.1, waveform: 'square', volume: 0.22 },
            { frequency: root * 1.26, duration: 0.1, waveform: 'square', volume: 0.22 },
            { frequency: root * 1.5, duration: big ? 0.35 : 0.16, waveform: 'square', volume: 0.24 },
          ], 0.055)
          if (claim.gems > 0) {
            phrase([
              { frequency: 1568, duration: 0.12, waveform: 'sine', volume: 0.25 },
              { frequency: 2093, duration: 0.3, waveform: 'sine', volume: 0.22 },
            ], 0.08)
          }
          if (claim.trapped > 0) {
            phrase([
              { frequency: 523, duration: 0.14, waveform: 'triangle', volume: 0.32 },
              { frequency: 659, duration: 0.14, waveform: 'triangle', volume: 0.32 },
              { frequency: 784, duration: 0.14, waveform: 'triangle', volume: 0.32 },
              { frequency: 1047, duration: 0.5, waveform: 'triangle', volume: 0.34 },
            ], 0.09)
          }
        }

        if (events.died) {
          stopDrone()
          const died = events.died
          addUnzip(view, died.trail, died.startX, died.startY)
          juice.addTrauma(TRAUMA_CATASTROPHE)
          juice.freeze(HITSTOP_HUGE)
          juice.burst((died.x + 0.5) * cell, (died.y + 0.5) * cell, {
            count: 50, speed: [80, 360], life: [0.5, 1.1], hue: died.cause === 'sparx' ? 48 : 345,
          })
          audio.noise(0.45, 0.35, 900)
          audio.play({ frequency: 440, endFrequency: 70, duration: 0.6, waveform: 'sawtooth', volume: 0.32 })
          if (state.lives > 0) {
            const label = died.cause === 'self' ? 'CROSSED YOUR LINE' : died.cause === 'sparx' ? 'SPARKED' : 'CUT!'
            showBanner(view, label, `${state.lives} ${state.lives === 1 ? 'LIFE' : 'LIVES'} LEFT`, '#ff3060', 1.1)
          }
        }

        if (events.extraLife) {
          showBanner(view, 'EXTRA LIFE', '', '#ffffff', 1.2)
          phrase([
            { frequency: 988, duration: 0.08, waveform: 'square', volume: 0.22 },
            { frequency: 1319, duration: 0.2, waveform: 'square', volume: 0.22 },
          ], 0.08)
        }

        if (events.levelClear) {
          const clear = events.levelClear
          showBanner(view,
            clear.perfect ? 'TOTAL CAPTURE' : 'CLEAR!',
            `${Math.floor(clear.percent)}%  ·  BONUS +${formatScore(clear.bonus)}`,
            colour, 2.4)
          juice.addTrauma(TRAUMA_BIG)
          phrase([523, 659, 784, 1047, 1319].map((f, i) => ({
            frequency: f, duration: i === 4 ? 0.5 : 0.12, waveform: 'square' as const, volume: 0.26,
          })), 0.1)
        }

        if (events.levelStart) {
          const p = state.level
          const sub = p === 2 ? 'SPARX HUNT THE EDGE' : p === 4 ? 'TWO JELLIES' : p === 7 ? 'THREE JELLIES' : 'CLAIM 75%'
          showBanner(view, `LEVEL ${p}`, sub, levelColour(p), 1.5)
          audio.play({ frequency: 440, endFrequency: 880, duration: 0.3, waveform: 'triangle', volume: 0.25 })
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
        lineDrone?.setVolume(0)
      },
      resume: () => loop.resume(),
      destroy() {
        loop.stop()
        stopDrone()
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
