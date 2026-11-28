import type { Dir } from './simulation.ts'

/**
 * Swipes and drags on the board for CLEAVE — one-handed on a phone, and
 * mouse-drag friendly on a desktop.
 *
 * Tailored to Qix movement:
 *   - While drawing in the water, each swipe or deliberate mid-drag bend queues
 *     a clean 90-degree turn. Accidental thumb curl at the end of a flick is
 *     filtered out so you never veer into your own line by mistake.
 *   - While on shore, swiping starts moving that way and keeping your finger
 *     down glides smoothly along the coast — lifting stops immediately.
 *   - Works with touch pointers and primary-button mouse drags (so keyboard,
 *     touch, and mouse all play cleanly).
 */
const TURN_AFTER = 0.11
const RELEASE_SWIPE_SLOP = 12

export interface GestureTarget {
  addEventListener(type: string, listener: (e: PointerEvent) => void): void
  removeEventListener(type: string, listener: (e: PointerEvent) => void): void
  setPointerCapture?(id: number): void
}

export interface Gestures {
  /** Fresh directional swipe/turn since the last call, if any. */
  take(): Dir | null
  /** Direction currently held by an active touch/drag after a swipe. */
  held(): Dir | null
  clear(): void
  destroy(): void
}

export function createGestures(
  target: GestureTarget,
  cellSize: () => number,
  now: () => number = () => performance.now() / 1000,
): Gestures {
  let id = -1
  let ax = 0
  let ay = 0
  let sx = 0
  let sy = 0
  let firedAt = 0
  let dir: Dir | null = null
  const queue: Dir[] = []

  const fire = (d: Dir, x: number, y: number) => {
    dir = d
    if (queue.length < 2) queue.push(d)
    firedAt = now()
    ax = x
    ay = y
  }

  const down = (e: PointerEvent) => {
    if (id !== -1) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    id = e.pointerId
    ax = sx = e.clientX
    ay = sy = e.clientY
    dir = null
    try {
      target.setPointerCapture?.(e.pointerId)
    } catch {
      // Synthetic pointer events or detached targets may reject capture.
    }
  }

  const move = (e: PointerEvent) => {
    if (e.pointerId !== id) return
    if (e.pointerType === 'mouse' && (e.buttons & 1) === 0) {
      id = -1
      dir = null
      return
    }
    const dx = e.clientX - ax
    const dy = e.clientY - ay
    if (Math.hypot(dx, dy) < 5) return
    const swipe = Math.max(16, cellSize() * 1.35)

    if (!dir) {
      if (Math.hypot(dx, dy) < swipe) return
      fire(
        Math.abs(dx) > Math.abs(dy) ? { x: Math.sign(dx), y: 0 } : { x: 0, y: Math.sign(dy) },
        e.clientX,
        e.clientY,
      )
      return
    }

    const along = dx * dir.x + dy * dir.y
    const across = dir.x !== 0 ? dy : dx
    if (along > 0 && along >= Math.abs(across)) {
      ax = e.clientX
      ay = e.clientY
      return
    }
    const turnDistance = Math.max(26, cellSize() * 2.2)
    if (now() - firedAt < TURN_AFTER) return
    if (Math.abs(across) >= turnDistance && Math.abs(across) > Math.abs(along) * 1.45) {
      fire(
        dir.x !== 0 ? { x: 0, y: Math.sign(across) } : { x: Math.sign(across), y: 0 },
        e.clientX,
        e.clientY,
      )
    } else if (-along >= turnDistance && -along > Math.abs(across) * 1.45) {
      fire({ x: -dir.x, y: -dir.y }, e.clientX, e.clientY)
    }
  }

  const up = (e: PointerEvent) => {
    if (e.pointerId !== id) return
    if (!dir) {
      const dx = e.clientX - sx
      const dy = e.clientY - sy
      if (Math.hypot(dx, dy) >= RELEASE_SWIPE_SLOP) {
        const d = Math.abs(dx) > Math.abs(dy) ? { x: Math.sign(dx), y: 0 } : { x: 0, y: Math.sign(dy) }
        if (queue.length < 2) queue.push(d)
      }
    }
    id = -1
    dir = null
  }

  const cancel = (e: PointerEvent) => {
    if (e.pointerId !== id) return
    id = -1
    dir = null
  }

  target.addEventListener('pointerdown', down)
  target.addEventListener('pointermove', move)
  target.addEventListener('pointerup', up)
  target.addEventListener('pointercancel', cancel)

  return {
    take() {
      return queue.shift() ?? null
    },
    held() {
      return dir
    },
    clear() {
      queue.length = 0
      dir = null
      id = -1
    },
    destroy() {
      target.removeEventListener('pointerdown', down)
      target.removeEventListener('pointermove', move)
      target.removeEventListener('pointerup', up)
      target.removeEventListener('pointercancel', cancel)
    },
  }
}
