import { describe, it, expect } from 'vitest'
import { SWIPE_HOLD_REPEAT, createGestures, type GestureTarget } from '../games/waddle/gestures.ts'

const TILE = 42
const FACING = { x: 0, y: -1 }

/** A fake canvas and clock: feed it a finger's or mouse's path and count the hops it asks for. */
function rig(opts?: { throwCapture?: boolean; mama?: { x: number; y: number } }) {
  const listeners = new Map<string, (e: PointerEvent) => void>()
  const target: GestureTarget = {
    addEventListener: (type, fn) => listeners.set(type, fn),
    removeEventListener: (type) => listeners.delete(type),
    setPointerCapture: opts?.throwCapture ? () => { throw new Error('InvalidStateError') } : undefined,
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
  }
  let t = 0
  const gestures = createGestures(target, () => TILE, () => t, opts?.mama ? () => opts.mama! : undefined)
  const hops: string[] = []
  const fire = (type: string, x: number, y: number, pointerType = 'touch', button = 0) =>
    listeners.get(type)?.({ pointerId: 1, pointerType, button, clientX: x, clientY: y } as PointerEvent)
  const collect = () => {
    const d = gestures.take(FACING)
    if (d) hops.push(`${d.x},${d.y}`)
  }
  /** Drag through `points`, `stepMs` apart, collecting hops as a game loop would. */
  const drag = (points: [number, number][], stepMs = 10, holdMs = 0, pointerType = 'touch') => {
    const [first, ...rest] = points
    if (!first) return
    fire('pointerdown', first[0], first[1], pointerType)
    for (const [x, y] of rest) {
      t += stepMs / 1000
      fire('pointermove', x, y, pointerType)
      collect()
    }
    for (let held = 0; held < holdMs; held += 16) {
      t += 0.016
      const h = gestures.held()
      if (h) hops.push(`held ${h.x},${h.y}`)
    }
    const last = rest[rest.length - 1] ?? first
    fire('pointerup', last[0], last[1], pointerType)
    collect()
  }
  return { gestures, hops, drag, fire, advance: (s: number) => { t += s } }
}

const line = (x: number, y: number, dx: number, dy: number, n = 8): [number, number][] =>
  Array.from({ length: n + 1 }, (_, i) => [x + (dx * i) / n, y + (dy * i) / n])

describe('WADDLE gestures', () => {
  it('one flick is one hop, however long', () => {
    for (const length of [30, 60, 120, 220]) {
      const { hops, drag } = rig()
      drag(line(150, 700, 0, -length))
      expect(hops).toEqual(['0,-1'])
    }
  })

  it('a thumb curling sideways at the end of a flick does not add a hop', () => {
    const { hops, drag } = rig()
    drag([...line(150, 700, 0, -70, 6), ...line(150, 630, 45, -5, 4).slice(1)])
    expect(hops).toEqual(['0,-1'])
  })

  it('a deliberate turn mid-drag hops the new way', () => {
    const { hops, drag } = rig()
    drag([...line(150, 700, 0, -60, 6), ...line(150, 640, 80, 0, 8).slice(1)], 30)
    expect(hops).toEqual(['0,-1', '1,0'])
  })

  it('pausing briefly before lifting does not repeat; holding still on purpose does', () => {
    const brief = rig()
    brief.drag(line(150, 700, 0, -60), 10, SWIPE_HOLD_REPEAT * 1000 - 100)
    expect(brief.hops).toEqual(['0,-1'])
    const held = rig()
    held.drag(line(150, 700, 0, -60), 10, SWIPE_HOLD_REPEAT * 1000 + 200)
    expect(held.hops[0]).toBe('0,-1')
    expect(held.hops.slice(1).every((h) => h === 'held 0,-1')).toBe(true)
    expect(held.hops.length).toBeGreaterThan(1)
  })

  it('short swipes and flicks whose movement arrives on release hop that way, never forward', () => {
    const shortLeft = rig()
    shortLeft.drag([[150, 700], [142, 700], [134, 700]], 25)
    expect(shortLeft.hops).toEqual(['-1,0'])
    const lateFlick = rig()
    lateFlick.fire('pointerdown', 150, 700)
    lateFlick.advance(0.016)
    lateFlick.fire('pointermove', 138, 700)
    lateFlick.advance(0.016)
    lateFlick.fire('pointerup', 70, 700)
    expect(lateFlick.gestures.take(FACING)).toEqual({ x: -1, y: 0 })
    const downSwipe = rig()
    downSwipe.drag([[150, 700], [150, 713]], 20)
    expect(downSwipe.hops).toEqual(['0,1'])
  })

  it('a finger that barely moves is a tap; a long still press is nothing', () => {
    const wobble = rig()
    wobble.drag([[150, 700], [154, 703]], 20)
    expect(wobble.hops).toEqual(['0,-1'])
    const press = rig()
    press.fire('pointerdown', 150, 700)
    press.advance(0.6)
    press.fire('pointerup', 151, 700)
    expect(press.gestures.take(FACING)).toBeNull()
  })

  it('a quick tap hops the way Mama faces; a throwing setPointerCapture never breaks swipes', () => {
    const tap = rig()
    tap.drag([[150, 700]])
    expect(tap.hops).toEqual(['0,-1'])

    const guarded = rig({ throwCapture: true })
    guarded.drag(line(150, 700, 0, -60))
    expect(guarded.hops).toEqual(['0,-1'])
  })

  it('desktop mouse clicks hop toward the click, drags swipe-hop, and clicking Mama or right-click flaps', () => {
    const mouse = rig({ mama: { x: 200, y: 400 } })
    // Click right of Mama -> hop right
    mouse.drag([[310, 405]], 10, 0, 'mouse')
    // Click above Mama -> hop up
    mouse.drag([[205, 300]], 10, 0, 'mouse')
    // Drag left -> hop left
    mouse.drag(line(200, 400, -70, 0), 10, 0, 'mouse')
    expect(mouse.hops).toEqual(['1,0', '0,-1', '-1,0'])
    expect(mouse.gestures.takeFlap()).toBe(false)

    // Click right on Mama -> flap
    mouse.drag([[204, 398]], 10, 0, 'mouse')
    expect(mouse.gestures.takeFlap()).toBe(true)
    expect(mouse.gestures.takeFlap()).toBe(false)

    // Right-click -> flap
    mouse.fire('pointerdown', 120, 200, 'mouse', 2)
    expect(mouse.gestures.takeFlap()).toBe(true)
  })
})
