import { describe, it, expect } from 'vitest'
import { createGestures, type GestureTarget } from '../games/cleave/gestures.ts'

function fakeTarget() {
  const listeners = new Map<string, Set<(e: PointerEvent) => void>>()
  const target: GestureTarget = {
    addEventListener(type, fn) {
      let set = listeners.get(type)
      if (!set) { set = new Set(); listeners.set(type, set) }
      set.add(fn)
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn)
    },
  }
  const emit = (type: string, x: number, y: number, opts: { id?: number; pointerType?: string; button?: number; buttons?: number } = {}) => {
    const e = {
      pointerId: opts.id ?? 1,
      pointerType: opts.pointerType ?? 'touch',
      button: opts.button ?? 0,
      buttons: opts.buttons ?? (type === 'pointerup' ? 0 : 1),
      clientX: x,
      clientY: y,
    } as PointerEvent
    for (const fn of listeners.get(type) ?? []) fn(e)
  }
  return { target, emit }
}

describe('CLEAVE gestures', () => {
  it('fires a directional turn on a touch swipe and holds that direction until lift', () => {
    const { target, emit } = fakeTarget()
    let t = 0
    const g = createGestures(target, () => 10, () => t)

    emit('pointerdown', 100, 300)
    emit('pointermove', 100, 270)
    expect(g.take()).toEqual({ x: 0, y: -1 })
    expect(g.held()).toEqual({ x: 0, y: -1 })

    emit('pointerup', 100, 260)
    expect(g.held()).toBeNull()
    expect(g.take()).toBeNull()
    g.destroy()
  })

  it('supports deliberate mid-drag bends without triggering on brief thumb curl', () => {
    const { target, emit } = fakeTarget()
    let t = 0
    const g = createGestures(target, () => 10, () => t)

    emit('pointerdown', 100, 300)
    emit('pointermove', 100, 270)
    expect(g.take()).toEqual({ x: 0, y: -1 })

    // Slight sideways curl right after the flick is ignored.
    t = 0.04
    emit('pointermove', 135, 265)
    expect(g.take()).toBeNull()

    // Deliberate perpendicular bend after TURN_AFTER fires a right turn.
    t = 0.2
    emit('pointermove', 170, 265)
    expect(g.take()).toEqual({ x: 1, y: 0 })
    expect(g.held()).toEqual({ x: 1, y: 0 })
    g.destroy()
  })

  it('resolves a short quick flick whose movement arrives on lift', () => {
    const { target, emit } = fakeTarget()
    const g = createGestures(target, () => 10, () => 0)

    emit('pointerdown', 100, 200)
    emit('pointerup', 118, 202)
    expect(g.take()).toEqual({ x: 1, y: 0 })
    g.destroy()
  })

  it('ignores stray stationary taps so accidental taps never launch the boat', () => {
    const { target, emit } = fakeTarget()
    const g = createGestures(target, () => 10, () => 0)

    emit('pointerdown', 100, 200)
    emit('pointerup', 103, 202)
    expect(g.take()).toBeNull()
    expect(g.held()).toBeNull()
    g.destroy()
  })

  it('also supports primary-button mouse drags on desktop', () => {
    const { target, emit } = fakeTarget()
    const g = createGestures(target, () => 12, () => 0)

    emit('pointerdown', 200, 200, { pointerType: 'mouse', button: 0, buttons: 1 })
    emit('pointermove', 230, 200, { pointerType: 'mouse', button: 0, buttons: 1 })
    expect(g.take()).toEqual({ x: 1, y: 0 })
    emit('pointerup', 230, 200, { pointerType: 'mouse', button: 0, buttons: 0 })
    expect(g.held()).toBeNull()
    g.destroy()
  })
})
