import type { GameModule, GameOptions, GameInstance } from '../../lib/types.ts'
import { createEmitter } from '../../lib/emitter.ts'
import { createRng } from '../../lib/prng.ts'
import { createInputManager, readDirection } from '../../lib/input.ts'
import { createGameLoop } from '../../lib/loop.ts'
import {
  createJuice, TRAUMA_SMALL, TRAUMA_BIG, TRAUMA_CATASTROPHE, HITSTOP_SMALL, HITSTOP_LARGE,
} from '../../lib/juice.ts'
import { fitCanvas } from '../../lib/neon.ts'
import { getAudio, type ToneSpec } from '../../lib/audio.ts'
import { formatScore } from '../../lib/math.ts'
import {
  NEST_COLS, POINTS, POND_ROW, buildSummary, clearBonus, createState, duckPosition, isRiver, step, themeBannerSub,
  type BreakRecord, type WaddleState,
} from './simulation.ts'
import { addPopup, addRunaway, addSwimmer, computeLayout, createView, render, showBanner, showCoach, updateView } from './renderer.ts'
import { burst } from './art/fx.ts'
import { createGestures } from './gestures.ts'
import * as P from './art/palette.ts'

const FEATHERS = ['#ffffff', '#f1f2fa'] as const
const SPLASH = ['#ffffff', '#bfe8ff', '#8fd3ff'] as const
const FLUFF = [P.DUCKLING, '#fff2b0'] as const

const waddle: GameModule = {
  mount(canvas: HTMLCanvasElement, options: GameOptions): GameInstance {
    const emitter = createEmitter()
    const rng = createRng(options.seed)
    const input = createInputManager()
    const juice = createJuice(64)
    const audio = getAudio()
    const touch = typeof window !== 'undefined'
      && (window.matchMedia?.('(pointer: coarse)').matches === true || (navigator.maxTouchPoints ?? 0) > 0)
    const view = createView(touch)
    const timers = new Set<number>()

    const state: WaddleState = createState(rng)
    // Lets screenshot scripts stage a scene in development; stripped from builds.
    if (import.meta.env.DEV) (window as unknown as { __waddle?: WaddleState }).__waddle = state
    let size = fitCanvas(canvas)
    let finished = false

    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas 2D is not available in this browser')

    const onResize = () => { size = fitCanvas(canvas) }
    window.addEventListener('resize', onResize)

    const tile = () => computeLayout(size.width, size.height, touch).tile
    const mamaPoint = () => {
      const layout = computeLayout(size.width, size.height, touch)
      const pos = duckPosition(state)
      return {
        x: layout.ox + (pos.x + 0.5) * layout.tile,
        y: layout.oy + (pos.y + 0.58) * layout.tile,
      }
    }
    const gestures = createGestures(canvas, tile, undefined, mamaPoint)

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

    const later = (ms: number, fn: () => void) => {
      const id = window.setTimeout(() => {
        timers.delete(id)
        fn()
      }, ms)
      timers.add(id)
    }

    /** A quack: a fast downward squeak with a nasal edge. */
    const quack = (pitch = 1, volume = 0.22) => {
      audio.play({ frequency: 620 * pitch, endFrequency: 330 * pitch, duration: 0.12, waveform: 'sawtooth', volume })
      audio.play({ frequency: 900 * pitch, endFrequency: 500 * pitch, duration: 0.08, waveform: 'square', volume: volume * 0.5 })
    }

    const peep = (n: number, volume = 0.2) => {
      audio.play({ frequency: 1500 + n * 180, endFrequency: 2100 + n * 180, duration: 0.07, waveform: 'sine', volume })
    }

    /**
     * A quiet park bed under the play: now and then a songbird's two-note
     * chirp or the hush of the river. Sparse and soft, so it sets the scene
     * without ever competing with the sounds that matter.
     */
    let ambientIn = 1.5
    const ambience = (dt: number) => {
      ambientIn -= dt
      if (ambientIn > 0) return
      ambientIn = 2.2 + Math.random() * 3.5
      if (Math.random() < 0.65) {
        const f = 2400 + Math.random() * 900
        audio.play({ frequency: f, endFrequency: f * 1.18, duration: 0.06, waveform: 'sine', volume: 0.035 })
        later(110, () => audio.play({ frequency: f * 0.9, endFrequency: f * 1.25, duration: 0.08, waveform: 'sine', volume: 0.03 }))
      } else {
        audio.noise(1.1, 0.025, 500)
      }
    }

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
        summary: buildSummary(state),
        stats: [
          { label: 'LEVEL', value: String(state.level) },
          { label: 'DUCKLINGS HOME', value: String(state.stats.delivered) },
          { label: 'BEST LINE', value: String(state.stats.biggestFamily) },
          { label: 'LINE BREAKS', value: String(state.stats.breaks) },
        ],
      })
    }

    const breakCoachText = (b: BreakRecord): string => {
      if (b.divingTurtle) return 'TURTLE DOVE UNDER THE LINE · HOP OFF WHEN ORANGE'
      if (b.lineLength >= 4) return 'LONG LINE CAUGHT · TRY 2 OR 3 AT A TIME'
      if (b.cause === 'car') return 'LINE BROKE ON THE ROAD · WAIT ON THE GRASS FOR A GAP'
      return 'LINE SPLIT IN THE RIVER · WAIT FOR ALIGNED LOGS'
    }

    showBanner(view, 'LEVEL 1', 'BRING THE DUCKLINGS HOME', P.GOLD, 1.6)

    const loop = createGameLoop({
      step(dt) {
        if (finished) return
        input.beginFrame(dt)
        updateView(view, state, dt)
        // During a freeze frame keep fresh presses for the first step after it.
        if (!juice.update(dt)) return
        if (state.phase === 'play' || state.phase === 'ready') ambience(dt)

        const keys = readDirection(input)
        const swipeHeld = gestures.held()
        view.holdCharge = gestures.holdProgress()
        const direction = keys.dx !== 0 || keys.dy !== 0 || !swipeHeld ? keys : { dx: swipeHeld.x, dy: swipeHeld.y }
        const turn = input.pressed('left') ? { x: -1, y: 0 }
          : input.pressed('right') ? { x: 1, y: 0 }
            : input.pressed('up') ? { x: 0, y: -1 }
              : input.pressed('down') ? { x: 0, y: 1 }
                : gestures.take(state.duck.facing)
        const bonusBefore = clearBonus(state)
        const fromX = state.duck.x
        const fromY = state.duck.y
        const events = step(state, {
          dx: direction.dx, dy: direction.dy, turn, flap: input.pressed('space') || gestures.takeFlap(),
        }, dt, rng)

        if (events.hopped) {
          audio.play({ frequency: 260 + (POND_ROW - state.duck.y) * 26, duration: 0.05, waveform: 'square', volume: 0.08 })
          if (isRiver(fromY)) burst(view.particles, 'drop', fromX + 0.5, fromY + 0.8, { count: 3, speed: [0.6, 1.4], life: [0.25, 0.4], size: [0.03, 0.05], colours: SPLASH, angle: -Math.PI / 2, spread: 1.6 })
          else burst(view.particles, 'puff', fromX + 0.5, fromY + 0.85, { count: 2, speed: [0.2, 0.5], life: [0.25, 0.35], size: [0.06, 0.09], colours: ['#ffffff'] })
        }
        if (events.bonked) {
          audio.play({ frequency: 140, endFrequency: 90, duration: 0.08, waveform: 'triangle', volume: 0.18 })
          juice.addTrauma(0.12)
        }
        if (events.flapped) {
          audio.play({ frequency: 300, endFrequency: 900, duration: 0.22, waveform: 'triangle', volume: 0.25 })
          burst(view.particles, 'feather', fromX + 0.5, fromY + 0.5, { count: 7, speed: [0.6, 1.6], life: [0.5, 0.9], size: [0.07, 0.11], colours: FEATHERS })
        }
        if (events.pickedUp) {
          const p = events.pickedUp
          const n = p.family
          view.joy = 0.45
          phrase([1500, 1680].map((f) => ({ frequency: f + n * 180, endFrequency: f + 600 + n * 180, duration: 0.07, waveform: 'sine' as const, volume: 0.18 })), 0.07)
          // Replace any still-fresh nest pickup popup so "LINE OF 2 ×4" never piles up against "+100".
          if (n >= 2) view.popups = view.popups.filter((pop) => pop.y > 2.2)
          addPopup(view, p.x + 0.5, p.y + 1.45, n >= 2 ? `LINE OF ${n} ×${n * n}` : `+${formatScore(100 * state.level)}`, n >= 3 ? P.GOLD : '#ffffff', n >= 2 ? 0.9 : 0.75, 0.35)
          burst(view.particles, 'spark', p.x + 0.5, p.y + 0.5, { count: 8, speed: [1, 2.4], life: [0.3, 0.6], size: [0.06, 0.1], colours: [P.GOLD, '#ffffff'] })
        }
        for (const a of events.arrived ?? []) {
          peep(a.count + 2, 0.22)
          audio.play({ frequency: 420, endFrequency: 220, duration: 0.08, waveform: 'sine', volume: 0.15 })
          addSwimmer(view, a.nest, a.x)
          addPopup(view, a.x + 0.5, a.y - 0.5, String(a.count), P.GOLD, 0.8 + a.count * 0.08)
          burst(view.particles, 'drop', a.x + 0.5, a.y + 0.6, { count: 8, speed: [1, 2.2], life: [0.3, 0.55], size: [0.03, 0.06], colours: SPLASH, angle: -Math.PI / 2, spread: 2 })
        }
        const lost = events.lost ?? []
        for (const l of lost) {
          addRunaway(view, l.nest, l.x, l.y)
          if (!l.hit) continue
          // Float the break callouts away from Mama's surviving line so they never cover a "!" warning.
          const awayDown = state.duck.y < l.y
          const drift = awayDown ? 0.35 : -0.75
          addPopup(view, l.x + 0.5, l.y + (awayDown ? 0.15 : -0.15), lost.length > 1 ? `PEEP! −${lost.length}` : 'PEEP!', P.CORAL, 0.75 + lost.length * 0.08, drift)
          const deducted = Math.min(bonusBefore, POINTS.clearBreakPenalty * state.level)
          if (deducted > 0) addPopup(view, l.x + 0.5, l.y + (awayDown ? 0.9 : -0.9), `BONUS −${formatScore(deducted)}`, '#ffffff', 0.75, drift)
          audio.play({ frequency: 1900, endFrequency: 900, duration: 0.18, waveform: 'sine', volume: 0.2 })
          if (l.cause === 'car') audio.play({ frequency: 520, duration: 0.09, waveform: 'square', volume: 0.12 })
          burst(view.particles, l.cause === 'car' ? 'feather' : 'drop', l.x + 0.5, l.y + 0.5, {
            count: 6, speed: [0.6, 1.8], life: [0.4, 0.7], size: l.cause === 'car' ? [0.05, 0.08] : [0.03, 0.06],
            colours: l.cause === 'car' ? FLUFF : SPLASH,
          })
          juice.addTrauma(0.12 + lost.length * 0.04)
        }
        if (events.breakInfo) showCoach(view, breakCoachText(events.breakInfo))
        // A chorus of falling peeps as the rest of the line scatters.
        if (lost.length > 1) {
          phrase(lost.slice(1).map((_, i) => ({ frequency: 1700 - i * 150, endFrequency: 1100 - i * 120, duration: 0.09, waveform: 'sine' as const, volume: 0.12 })), 0.06)
        }
        if (events.delivered) {
          // The celebration grows with the family: a pat for one, a party for five.
          const dl = events.delivered
          const n = dl.count
          view.joy = 1
          view.cheer = 0.6 + n * 0.35
          addPopup(view, dl.x + 0.5, dl.y - 1.2, `+${formatScore(dl.points)}`, n >= 3 ? P.GOLD : '#ffffff', 0.9 + n * 0.15)
          if (n > 1) addPopup(view, dl.x + 0.5, dl.y - 2.1, `FAMILY ×${n * n}`, P.TEAL, 0.8 + n * 0.08)
          juice.addTrauma([0, 0.12, 0.2, 0.32, 0.45, 0.6][n] ?? 0.6)
          if (n >= 3) juice.freeze(HITSTOP_SMALL)
          burst(view.particles, 'heart', dl.x + 0.5, dl.y + 0.3, { count: 3 + n * 3, speed: [0.8, 1.6 + n * 0.4], life: [0.7, 1.2], size: [0.08, 0.13], colours: [P.HEART, '#ff9fc4'], angle: -Math.PI / 2, spread: 2.4 })
          burst(view.particles, 'drop', dl.x + 0.5, dl.y + 0.6, { count: 6 + n * 4, speed: [1.2, 2 + n * 0.5], life: [0.4, 0.7], size: [0.03, 0.06], colours: SPLASH, angle: -Math.PI / 2, spread: 2.6 })
          if (n >= 4) {
            for (let k = 0; k < 3; k++) {
              burst(view.particles, 'spark', 1 + k * 3.5, POND_ROW - 0.5, { count: 8, speed: [1.5, 3.5], life: [0.6, 1.1], size: [0.07, 0.12], colours: [P.GOLD, '#ffffff', P.HEART, P.TEAL], angle: -Math.PI / 2, spread: 2 })
            }
            showBanner(view, n === 5 ? 'WHOLE FAMILY!' : 'BIG FAMILY!', `${n} AT ONCE · ×${n * n}`, P.GOLD, 1.5)
          }
          quack(1.1, 0.25)
          if (n >= 3) later(140, () => quack(1.25, 0.2))
          phrase(Array.from({ length: n + 2 }, (_, i) => ({
            frequency: 660 * Math.pow(1.26, i), duration: i === n + 1 ? 0.2 + n * 0.08 : 0.09, waveform: 'square' as const, volume: 0.14 + n * 0.015,
          })), 0.07)
        }
        if (events.bumped) {
          const b = events.bumped
          gestures.clear()
          view.sweptAway = b.cause === 'rapids'
          // A routine bump is a pratfall, not a tragedy; only the last one lingers.
          juice.addTrauma(b.final ? TRAUMA_CATASTROPHE : TRAUMA_SMALL)
          juice.freeze(b.final ? HITSTOP_LARGE : HITSTOP_SMALL)
          if (b.cause === 'car') {
            burst(view.particles, 'feather', b.x + 0.5, b.y + 0.4, { count: 16, speed: [1, 3.2], life: [0.6, 1.2], size: [0.07, 0.12], colours: FEATHERS })
            audio.play({ frequency: 330, endFrequency: 300, duration: 0.18, waveform: 'square', volume: 0.22 })
            audio.play({ frequency: 415, endFrequency: 380, duration: 0.18, waveform: 'square', volume: 0.16 })
          } else {
            burst(view.particles, 'drop', b.x + 0.5, b.y + 0.6, { count: 18, speed: [1.5, 3.5], life: [0.4, 0.8], size: [0.04, 0.08], colours: SPLASH, angle: -Math.PI / 2, spread: 2.2 })
            audio.noise(0.4, 0.25, 900)
          }
          quack(0.8, 0.28)
          for (const s of b.scattered) addRunaway(view, s.nest, s.x, s.y)
          const title = b.cause === 'car' ? 'HONK!' : 'SPLOSH!'
          const sub = b.final ? 'THAT WAS THE LAST LIFE'
            : b.scattered.length > 0 ? 'THE LITTLE ONES RAN BACK HOME'
              : `${state.lives} ${state.lives === 1 ? 'LIFE' : 'LIVES'} LEFT`
          showBanner(view, title, sub, P.CORAL, b.final ? 1.3 : 1.0)
          if (!b.final && state.stats.delivered === 0 && !state.stats.reachedNests && b.cause === 'car') {
            showCoach(view, 'WAIT FOR A GAP · FLAP LEAPS TWO LANES')
          }
        }
        if (events.extraLife) {
          showBanner(view, 'EXTRA LIFE', '', '#ffffff', 1.2)
          phrase([{ frequency: 988, duration: 0.08, volume: 0.2 }, { frequency: 1319, duration: 0.2, volume: 0.2 }], 0.08)
        }
        if (events.levelClear) {
          // Never announce an empty bonus: a family that made it home is the headline.
          const bonus = events.levelClear.bonus
          showBanner(view, 'ALL HOME!', bonus > 0 ? `CLEAR BONUS +${formatScore(bonus)}` : 'THE WHOLE FAMILY IS SAFE', P.GOLD, 2.2)
          view.cheer = 2.4
          juice.addTrauma(TRAUMA_BIG)
          burst(view.particles, 'spark', 4.5, POND_ROW - 2, { count: 24, speed: [2, 5], life: [0.6, 1.1], size: [0.08, 0.13], colours: [P.GOLD, '#ffffff', P.HEART, P.TEAL] })
          phrase([523, 659, 784, 1047, 1319].map((f, i) => ({
            frequency: f, duration: i === 4 ? 0.5 : 0.12, waveform: 'square' as const, volume: 0.22,
          })), 0.1)
        }
        if (events.levelStart) {
          const l = events.levelStart
          const sub = l === 2 ? 'WATCH FOR TURTLES THAT DIVE'
            : l === 4 ? 'SHORTER LOGS'
              : l >= 5 ? themeBannerSub(state.theme)
                : `${NEST_COLS.length} DUCKLINGS WAITING`
          showBanner(view, `LEVEL ${l}`, sub, P.GOLD, 1.5)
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
      pause: () => {
        gestures.clear()
        loop.pause()
      },
      resume: () => loop.resume(),
      destroy() {
        loop.stop()
        for (const id of timers) window.clearTimeout(id)
        timers.clear()
        input.destroy()
        gestures.destroy()
        window.removeEventListener('resize', onResize)
        emitter.clear()
      },
      on: emitter.on,
    }
  },
}

export default waddle
