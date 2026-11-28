import { describe, it, expect } from 'vitest'
import { GRID_H, GRID_W } from '../games/coil/simulation.ts'
import { playBot, playLap, type BotPolicy } from './coil-bot.ts'

const SEEDS = 12
/** A thumb, not a machine: every decision lands this late. */
const HUMAN = 0.15

function average(values: number[]): number {
  return values.reduce((a, b) => a + b, 0) / Math.max(1, values.length)
}

function meanScore(policy: BotPolicy, seconds: number, mode: 'endless' | 'sprint' = 'endless', reaction = HUMAN): number {
  return average(Array.from({ length: SEEDS }, (_, seed) => playBot(seed, policy, seconds, mode, reaction).state.score))
}

describe('COIL playability', () => {
  it('a competent bot scores on every seed and keeps eating', () => {
    const runs = Array.from({ length: SEEDS }, (_, seed) =>
      playBot(seed, { kind: 'banker', bankAt: 600 }, 30).state)
    for (const state of runs) expect(state.score).toBeGreaterThan(0)
    const eaten = runs.map((s) => s.pickupsEaten).sort((a, b) => a - b)
    expect(eaten[Math.floor(eaten.length / 2)]).toBeGreaterThanOrEqual(6)
  })

  it('never leaves the board', () => {
    for (let seed = 0; seed < SEEDS; seed++) {
      const { state } = playBot(seed, { kind: 'banker', bankAt: 1000 }, 30)
      for (const cell of state.snake) {
        expect(cell.x >= 0 && cell.y >= 0 && cell.x < GRID_W && cell.y < GRID_H).toBe(true)
      }
    }
  })

  /**
   * The design claim, checked at human reaction speed: the best time to bank is
   * in the middle. Banking every ember never builds a pot; riding until scared
   * hits the fuse or the wall. A pot of about a thousand — four or five embers —
   * beats both, so "one more?" has a real answer that changes with the board.
   */
  it('puts the best banking point in the middle, not at either extreme', () => {
    const early = meanScore({ kind: 'banker', bankAt: 150 }, 90)
    const middle = meanScore({ kind: 'banker', bankAt: 1000 }, 90)
    const greedy = meanScore({ kind: 'banker', bankAt: 4000 }, 90)
    const never = meanScore({ kind: 'hot' }, 90)
    const always = meanScore({ kind: 'safe' }, 90)
    expect(middle).toBeGreaterThan(early * 1.3)
    expect(middle).toBeGreaterThan(greedy * 2)
    expect(middle).toBeGreaterThan(never * 2)
    expect(middle).toBeGreaterThan(always * 2)
  })

  it('in SPRINT 60 the pearl still matters at the whistle', () => {
    const banker = meanScore({ kind: 'banker', bankAt: 1000 }, 61, 'sprint')
    const never = meanScore({ kind: 'hot' }, 61, 'sprint')
    expect(banker).toBeGreaterThan(never * 2)
  })

  it('a no-decision lap of the border scores far less than playing', () => {
    const lap = average(Array.from({ length: SEEDS }, (_, seed) => playLap(seed, 61).score))
    const play = meanScore({ kind: 'banker', bankAt: 1000 }, 61, 'sprint')
    expect(lap).toBeLessThan(play / 4)
  })

  it('greed has a price: riding long chains loses pots to the fuse or a crash', () => {
    const runs = Array.from({ length: SEEDS }, (_, seed) =>
      playBot(seed, { kind: 'banker', bankAt: 4000 }, 90, 'endless', HUMAN).state)
    expect(runs.filter((s) => s.fizzledPoints > 0 || s.lostPot > 0).length).toBeGreaterThan(SEEDS / 2)
  })

  it('PHASE gets used to cut through the body, and the run survives it', () => {
    const runs = Array.from({ length: SEEDS }, (_, seed) =>
      playBot(seed, { kind: 'banker', bankAt: 1500 }, 90))
    expect(runs.reduce((n, r) => n + r.phases, 0)).toBeGreaterThan(0)
    expect(runs.some((r) => r.phases > 0 && r.state.alive)).toBe(true)
  })
})
