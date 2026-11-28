import { createRng } from '../lib/prng.ts'
import {
  GRID_H,
  GRID_W,
  createState,
  step,
  type CoilInput,
  type CoilState,
} from '../games/coil/simulation.ts'

export const BOT_DT = 1 / 120

/** Which pickup the bot is after: always hot, always safe, or hot until the pot reaches a bar. */
export type BotPolicy = { kind: 'hot' } | { kind: 'safe' } | { kind: 'banker'; bankAt: number }

/**
 * A competent bot: head for its chosen pickup, but only into cells that keep
 * enough of the board reachable (flood fill). When every honest move is boxed
 * in it spends a PHASE charge to cut through its own body, as a player would.
 */
export function decide(state: CoilState, policy: BotPolicy): CoilInput {
  const head = state.snake[0]
  if (!head) return { dx: 0, dy: 0, phase: false }

  const target = pickTarget(state, policy)
  const options = [
    { dx: 1, dy: 0 }, { dx: -1, dy: 0 }, { dx: 0, dy: 1 }, { dx: 0, dy: -1 },
  ].filter((o) => !(o.dx === -state.direction.x && o.dy === -state.direction.y))

  const body = new Set(state.snake.slice(0, -1).map((c) => `${c.x},${c.y}`))
  // A bot that wants the chain steers around the pearl rather than banking by accident.
  const wantsHot = target?.kind === 'hot'
  const pearl = state.pickups.find((p) => p.kind === 'safe')
  if (wantsHot && pearl) body.add(`${pearl.x},${pearl.y}`)
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < GRID_W && y < GRID_H

  const score = (allowBody: boolean) => options
    .filter((o) => inside(head.x + o.dx, head.y + o.dy)
      && (allowBody || !body.has(`${head.x + o.dx},${head.y + o.dy}`)))
    .map((o) => {
      const nx = head.x + o.dx
      const ny = head.y + o.dy
      return {
        o,
        space: reachable(nx, ny, body),
        distance: target ? Math.abs(nx - target.x) + Math.abs(ny - target.y) : 0,
      }
    })

  const honest = score(false)
  const roomy = honest.filter((s) => s.space > state.snake.length)
  if (roomy.length > 0) {
    roomy.sort((a, b) => a.distance - b.distance || b.space - a.space)
    return { ...roomy[0]!.o, phase: false }
  }

  // Boxed in. Cut through the body if a charge allows; otherwise take the roomiest.
  if (state.phaseCharges > 0 && state.phaseTimer <= 0) {
    const through = score(true).sort((a, b) => b.space - a.space)
    if (through[0]) return { ...through[0].o, phase: true }
  }
  honest.sort((a, b) => b.space - a.space)
  const best = honest[0]
  return best ? { ...best.o, phase: false } : { dx: 0, dy: 0, phase: false }
}

function reachable(sx: number, sy: number, blocked: Set<string>): number {
  const seen = new Set<string>([`${sx},${sy}`])
  const queue: [number, number][] = [[sx, sy]]
  while (queue.length > 0) {
    const cell = queue.pop()
    if (!cell) break
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = cell[0] + dx
      const ny = cell[1] + dy
      const key = `${nx},${ny}`
      if (nx < 0 || ny < 0 || nx >= GRID_W || ny >= GRID_H) continue
      if (blocked.has(key) || seen.has(key)) continue
      seen.add(key)
      queue.push([nx, ny])
    }
  }
  return seen.size
}

function pickTarget(state: CoilState, policy: BotPolicy) {
  const want = policy.kind === 'banker'
    ? (state.pot >= policy.bankAt ? 'safe' : 'hot')
    : policy.kind
  return state.pickups.find((p) => p.kind === want) ?? state.pickups[0]
}

export interface BotRun {
  state: CoilState
  phases: number
}

/**
 * Play one run. `reaction` delays every decision by that many seconds, standing
 * in for a human's thumb: a perfect-reflex bot never feels the speed ramp,
 * which is the very thing that makes a long chain dangerous.
 */
export function playBot(
  seed: number,
  policy: BotPolicy,
  seconds = 45,
  mode: 'endless' | 'sprint' = 'endless',
  reaction = 0,
): BotRun {
  const rng = createRng(seed)
  const state = createState(rng, mode)
  let lastKey = ''
  let phases = 0
  let now = 0
  const queue: { at: number; input: CoilInput }[] = []

  for (let i = 0; i < Math.round(seconds / BOT_DT) && state.alive; i++) {
    const head = state.snake[0]
    const key = head ? `${head.x},${head.y}:${state.stalled}` : ''
    // Decide once per cell, not at the simulation rate.
    if (key !== lastKey) {
      lastKey = key
      queue.push({ at: now + reaction, input: decide(state, policy) })
    }
    let input: CoilInput = { dx: 0, dy: 0, phase: false }
    while (queue[0] && queue[0].at <= now + 1e-9) input = queue.shift()!.input
    const events = step(state, input, BOT_DT, rng)
    if (events.phased) phases += 1
    now += BOT_DT
  }
  return { state, phases }
}
