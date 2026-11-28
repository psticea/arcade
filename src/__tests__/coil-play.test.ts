import { describe, it, expect } from 'vitest'
import { GRID_H, GRID_W } from '../games/coil/simulation.ts'
import { playBot } from './coil-bot.ts'

const SEEDS = 12

function average(values: number[]): number {
  return values.reduce((a, b) => a + b, 0) / Math.max(1, values.length)
}

describe('COIL playability', () => {
  it('a competent bot scores on every seed and keeps eating', () => {
    const runs = Array.from({ length: SEEDS }, (_, seed) =>
      playBot(seed, { kind: 'banker', bankAt: 750 }, 30).state)
    for (const state of runs) expect(state.score).toBeGreaterThan(0)
    const eaten = runs.map((s) => s.pickupsEaten).sort((a, b) => a - b)
    expect(eaten[Math.floor(eaten.length / 2)]).toBeGreaterThanOrEqual(8)
  })

  it('never leaves the board', () => {
    for (let seed = 0; seed < SEEDS; seed++) {
      const { state } = playBot(seed, { kind: 'banker', bankAt: 1500 }, 30)
      for (const cell of state.snake) {
        expect(cell.x >= 0 && cell.y >= 0 && cell.x < GRID_W && cell.y < GRID_H).toBe(true)
      }
    }
  })

  /**
   * The design claim, checked: neither extreme is a dominant strategy. Never
   * banking throws every chain away; banking every pickup never builds one.
   * Only a player who rides a chain and then cashes it in scores well.
   */
  it('rewards riding a chain and then banking over either extreme', () => {
    const score = (policy: Parameters<typeof playBot>[1]) =>
      average(Array.from({ length: SEEDS }, (_, seed) => playBot(seed, policy, 60).state.score))
    const neverBank = score({ kind: 'hot' })
    const alwaysBank = score({ kind: 'safe' })
    const rider = score({ kind: 'banker', bankAt: 1000 })
    expect(rider).toBeGreaterThan(neverBank * 3)
    expect(rider).toBeGreaterThan(alwaysBank * 3)
  })

  it('greed has a price: a human-speed bot riding long chains loses pots', () => {
    const lost = Array.from({ length: SEEDS }, (_, seed) =>
      playBot(seed, { kind: 'banker', bankAt: 3000 }, 90, 'endless', 0.15).state.lostPot)
    expect(lost.filter((pot) => pot > 0).length).toBeGreaterThan(0)
  })

  it('PHASE gets used to cut through the body, and the run survives it', () => {
    const runs = Array.from({ length: SEEDS }, (_, seed) =>
      playBot(seed, { kind: 'banker', bankAt: 1500 }, 90))
    expect(runs.reduce((n, r) => n + r.phases, 0)).toBeGreaterThan(0)
    expect(runs.some((r) => r.phases > 0 && r.state.alive)).toBe(true)
  })
})
