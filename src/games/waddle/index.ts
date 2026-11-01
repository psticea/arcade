import type { GameModule, GameOptions, GameInstance } from '../../lib/types.ts'
import { createEmitter } from '../../lib/emitter.ts'
import { createRng } from '../../lib/prng.ts'
import { createInputManager, readDirection } from '../../lib/input.ts'
import { createGameLoop } from '../../lib/loop.ts'
import {
  createJuice, TRAUMA_SMALL, TRAUMA_BIG, TRAUMA_CATASTROPHE, HITSTOP_SMALL, HITSTOP_HUGE,
} from '../../lib/juice.ts'
import { fitCanvas } from '../../lib/neon.ts'
import { getAudio, type ToneSpec } from '../../lib/audio.ts'
import { formatScore } from '../../lib/math.ts'
import { NEST_COLS, clearBonus, createState, step, type WaddleState } from './simulation.ts'
import { addPopup, computeLayout, createView, render, showBanner, updateView } from './renderer.ts'

const waddle: GameModule = {
  mount(canvas: HTMLCanvasElement, options: GameOptions): GameInstance {
    const emitter = createEmitter()
    const rng = createRng(options.seed)
    const input = createInputManager()
    const juice = createJuice(500)
    const audio = getAudio()
    const view = createView()
    const timers = new Set<number>()

    const state: WaddleState = createState(rng)
    let size = fitCanvas(canvas)
    let finished = false

    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas 2D is not available in this browser')

    const onResize = () => { size = fitCanvas(canvas) }
    window.addEventListener('resize', onResize)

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

    /** A quack: a fast downward squeak with a nasal square wave. */
    const quack = (pitch = 1, volume = 0.22) => {
      audio.play({ frequency: 620 * pitch, endFrequency: 330 * pitch, duration: 0.12, waveform: 'sawtooth', volume })
      audio.play({ frequency: 900 * pitch, endFrequency: 500 * pitch, duration: 0.08, waveform: 'square', volume: volume * 0.5 })
    }

    const peep = (n: number) => {
      audio.play({ frequency: 1500 + n * 180, endFrequency: 2100 + n * 180, duration: 0.07, waveform: 'sine', volume: 0.2 })
    }

    const tile = () => computeLayout(size.width, size.height).tile

    const emitHud = () => {
      emitter.emit('hud', {
        score: state.score,
        primaryLabel: 'LEVEL',
        primaryValue: String(state.level),
        secondaryLabel: 'BONUS',
        secondaryValue: formatScore(clearBonus(state)),
        gauge: state.flap,
        gaugeLabel: 'FLAP',
      })
    }

    const finish = () => {
      if (finished) return
      finished = true
      phrase([
        { frequency: 523, duration: 0.18, waveform: 'triangle', volume: 0.3 },
        { frequency: 440, duration: 0.18, waveform: 'triangle', volume: 0.3 },
        { frequency: 349, duration: 0.5, waveform: 'triangle', volume: 0.3 },
      ], 0.2)
      emitter.emit('gameover', {
        score: state.score,
        summary: state.stats.delivered > 0
          ? `Mama brought ${state.stats.delivered} duckling${state.stats.delivered === 1 ? '' : 's'} home.`
          : 'Mama never made it back to the pond.',
        stats: [
          { label: 'LEVEL', value: String(state.level) },
          { label: 'DUCKLINGS HOME', value: String(state.stats.delivered) },
          { label: 'BIGGEST FAMILY', value: String(state.stats.biggestFamily) },
          { label: 'FLAPS', value: String(state.stats.flaps) },
        ],
      })
    }

    showBanner(view, 'LEVEL 1', 'BRING THE DUCKLINGS HOME', '#ffd84a', 1.6)

    const loop = createGameLoop({
      step(dt) {
        if (finished) return
        input.beginFrame(dt)
        updateView(view, state, dt)
        // During a freeze frame keep fresh presses for the first step after it.
        if (!juice.update(dt)) return

        const direction = readDirection(input)
        const turn = input.pressed('left') ? { x: -1, y: 0 }
          : input.pressed('right') ? { x: 1, y: 0 }
            : input.pressed('up') ? { x: 0, y: -1 }
              : input.pressed('down') ? { x: 0, y: 1 }
                : null
        const events = step(state, {
          dx: direction.dx, dy: direction.dy, turn, flap: input.pressed('space'),
        }, dt, rng)
        const T = tile()

        if (events.hopped) {
          audio.play({ frequency: 260 + (10 - state.duck.y) * 30, duration: 0.05, waveform: 'square', volume: 0.1 })
        }
        if (events.flapped) {
          audio.play({ frequency: 300, endFrequency: 900, duration: 0.22, waveform: 'triangle', volume: 0.25 })
          juice.burst((state.duck.fromX + 0.5) * T, (state.duck.fromY + 0.6) * T, {
            count: 10, speed: [40, 140], life: [0.3, 0.6], hue: 220, size: [2, 4],
          })
        }
        if (events.pickedUp) {
          const p = events.pickedUp
          view.joy = 0.5
          peep(p.carrying)
          addPopup(view, p.x + 0.5, p.y + 0.3, p.carrying === 3 ? 'FULL HOUSE!' : `+${formatScore(100 * state.level)}`, '#ffd84a', p.carrying === 3 ? 1.1 : 0.8)
          juice.burst((p.x + 0.5) * T, (p.y + 0.5) * T, { count: 12, speed: [40, 160], life: [0.3, 0.7], hue: 50 })
        }
        if (events.delivered) {
          const dl = events.delivered
          view.joy = 0.9
          const big = dl.count >= 3
          addPopup(view, dl.x + 0.5, dl.y - 0.2, `+${formatScore(dl.points)}`, big ? '#ffffff' : '#ffd84a', big ? 1.6 : 1.1)
          if (dl.count > 1) addPopup(view, dl.x + 0.5, dl.y - 0.9, `FAMILY ×${dl.count * dl.count}`, '#18d6c0', 0.9)
          juice.addTrauma(big ? TRAUMA_BIG : TRAUMA_SMALL)
          juice.freeze(HITSTOP_SMALL)
          juice.burst((dl.x + 0.5) * T, (dl.y + 0.6) * T, { count: 14 + dl.count * 10, speed: [60, 260], life: [0.4, 0.9], hue: 185 })
          quack(1.1, 0.25)
          phrase(Array.from({ length: dl.count + 1 }, (_, i) => ({
            frequency: 660 * Math.pow(1.26, i), duration: i === dl.count ? 0.3 : 0.09, waveform: 'square' as const, volume: 0.2,
          })), 0.07)
        }
        if (events.bumped) {
          const b = events.bumped
          juice.addTrauma(TRAUMA_CATASTROPHE)
          juice.freeze(HITSTOP_HUGE)
          juice.burst((b.x + 0.5) * T, (b.y + 0.5) * T, {
            count: 36, speed: [60, 280], life: [0.6, 1.3], hue: b.cause === 'car' ? 0 : 200, size: [2.5, 5],
          })
          if (b.cause === 'car') {
            audio.play({ frequency: 180, endFrequency: 90, duration: 0.25, waveform: 'square', volume: 0.3 })
            audio.play({ frequency: 900, endFrequency: 1800, duration: 0.15, waveform: 'sine', volume: 0.18 })
          } else {
            audio.noise(0.5, 0.3, 900)
          }
          quack(0.8, 0.3)
          if (state.lives > 0) {
            const title = b.cause === 'car' ? 'HONK!' : 'SPLOSH!'
            const sub = b.lost > 0 ? `${b.lost} DUCKLING${b.lost === 1 ? '' : 'S'} RAN BACK TO THE NEST` : `${state.lives} ${state.lives === 1 ? 'LIFE' : 'LIVES'} LEFT`
            showBanner(view, title, sub, '#ff4f6d', 1.2)
          }
        }
        if (events.extraLife) {
          showBanner(view, 'EXTRA LIFE', '', '#ffffff', 1.2)
          phrase([{ frequency: 988, duration: 0.08, volume: 0.2 }, { frequency: 1319, duration: 0.2, volume: 0.2 }], 0.08)
        }
        if (events.levelClear) {
          showBanner(view, 'ALL HOME!', `BONUS +${formatScore(events.levelClear.bonus)}`, '#ffd84a', 2.2)
          juice.addTrauma(TRAUMA_BIG)
          phrase([523, 659, 784, 1047, 1319].map((f, i) => ({
            frequency: f, duration: i === 4 ? 0.5 : 0.12, waveform: 'square' as const, volume: 0.24,
          })), 0.1)
        }
        if (events.levelStart) {
          const l = events.levelStart
          const sub = l === 2 ? 'WATCH FOR TURTLES THAT DIVE' : l === 4 ? 'SHORTER LOGS' : `${NEST_COLS.length} DUCKLINGS WAITING`
          showBanner(view, `LEVEL ${l}`, sub, '#ffd84a', 1.5)
          quack(1.2)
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
      pause: () => loop.pause(),
      resume: () => loop.resume(),
      destroy() {
        loop.stop()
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

export default waddle
