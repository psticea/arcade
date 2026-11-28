import type { Dir } from './simulation.ts'

/**
 * Swipes and taps on the board itself, so WADDLE plays one-handed on a phone,
 * plus natural click-or-drag steering for a desktop mouse.
 *
 * - One swipe (or mouse drag) is exactly one hop, however long the flick:
 *   thumbs overshoot, and an extra hop into traffic is the worst thing a
 *   control can do here.
 * - Turning mid-drag hops the new way, but only for a deliberate turn: a thumb
 *   naturally curls sideways at the end of a flick, so a turn must travel a
 *   full square, outweigh any drift along the first swipe, and come after the
 *   flick itself is over.
 * - Holding still after a swipe repeats that hop, like holding a key — after a
 *   pause long enough that a hesitant lift never triggers it.
 * - Touch tap hops the way Mama faces; desktop mouse click hops one square
 *   toward the click (or flaps when clicking Mama herself / right-clicking).
 */
export const SWIPE_HOLD_REPEAT = 0.55
const TURN_AFTER = 0.15
const TAP_TIME = 0.3
/** A release that moved less than this from where the pointer went down is a tap/click; more is a swipe/drag. */
const TAP_SLOP = 10

export interface GestureTarget {
  addEventListener(type: string, listener: (e: PointerEvent) => void): void
  removeEventListener(type: string, listener: (e: PointerEvent) => void): void
  setPointerCapture?(id: number): void
  getBoundingClientRect?(): { left: number; top: number }
}

export interface Gestures {
  /** The hop asked for since the last call, if any; 'forward' taps become `facing`. */
  take(facing: Dir): Dir | null
  /** Whether a mouse flap (click on Mama or right-click) was triggered since the last call. */
  takeFlap(): boolean
  /** The direction a pointer is holding still after a swipe, once held long enough to repeat. */
  held(): Dir | null
  /** 0..1 while a pointer is holding after a swipe, for the charge ring under Mama. */
  holdProgress(): number
  clear(): void
  destroy(): void
}

export function createGestures(
  target: GestureTarget,
  tile: () => number,
  now: () => number = () => performance.now() / 1000,
  mamaPoint?: () => { x: number; y: number } | null,
): Gestures {
  let id = -1
  let activeMouse = false
  let ax = 0
  let ay = 0
  let sx = 0
  let sy = 0
  let started = 0
  let firedAt = 0
  let lastMove = 0
  let dir: Dir | null = null
  let turn: Dir | 'forward' | null = null
  let flapPending = false

  const fire = (d: Dir, x: number, y: number) => {
    dir = d
    turn = d
    firedAt = now()
    ax = x
    ay = y
  }

  const down = (e: PointerEvent) => {
    const isMouse = e.pointerType === 'mouse'
    if (isMouse) {
      if (e.button === 2) {
        flapPending = true
        return
      }
      if (e.button !== undefined && e.button !== 0) return
    }
    if (id !== -1) return
    id = e.pointerId
    activeMouse = isMouse
    ax = sx = e.clientX
    ay = sy = e.clientY
    started = now()
    lastMove = started
    dir = null
    try {
      target.setPointerCapture?.(e.pointerId)
    } catch {
      // Synthetic or already-ended pointers can reject capture; tracking still works.
    }
  }

  const move = (e: PointerEvent) => {
    if (e.pointerId !== id) return
    const dx = e.clientX - ax
    const dy = e.clientY - ay
    if (Math.hypot(dx, dy) < 6) return
    lastMove = now()
    const swipe = Math.max(20, tile() * 0.45)

    if (!dir) {
      if (Math.hypot(dx, dy) < swipe) return
      fire(Math.abs(dx) > Math.abs(dy) ? { x: Math.sign(dx), y: 0 } : { x: 0, y: Math.sign(dy) }, e.clientX, e.clientY)
      return
    }

    // Measure against the current direction: along it, and across it.
    const along = dx * dir.x + dy * dir.y
    const across = dir.x !== 0 ? dy : dx
    if (along > 0 && along >= Math.abs(across)) {
      // Drifting on the same way: follow the finger, never fire again.
      ax = e.clientX
      ay = e.clientY
      return
    }
    const turnDistance = Math.max(48, tile() * 1.15)
    if (now() - firedAt < TURN_AFTER) return
    if (Math.abs(across) >= turnDistance && Math.abs(across) > Math.abs(along) * 1.5) {
      fire(dir.x !== 0 ? { x: 0, y: Math.sign(across) } : { x: Math.sign(across), y: 0 }, e.clientX, e.clientY)
    } else if (-along >= turnDistance && -along > Math.abs(across) * 1.5) {
      fire({ x: -dir.x, y: -dir.y }, e.clientX, e.clientY)
    }
  }

  const up = (e: PointerEvent) => {
    if (e.pointerId !== id) return
    if (!dir) {
      // Short swipes, and flicks whose movement only arrives with the lift,
      // resolve from where the finger came up — never as a hop forward.
      const dx = e.clientX - sx
      const dy = e.clientY - sy
      if (Math.hypot(dx, dy) >= TAP_SLOP) {
        turn = Math.abs(dx) > Math.abs(dy) ? { x: Math.sign(dx), y: 0 } : { x: 0, y: Math.sign(dy) }
      } else if (now() - started < TAP_TIME) {
        if (activeMouse && mamaPoint) {
          const mama = mamaPoint()
          if (mama) {
            const rect = target.getBoundingClientRect?.() ?? { left: 0, top: 0 }
            const mx = e.clientX - rect.left - mama.x
            const my = e.clientY - rect.top - mama.y
            if (Math.hypot(mx, my) < tile() * 0.55) {
              flapPending = true
            } else {
              turn = Math.abs(mx) >= Math.abs(my)
                ? { x: Math.sign(mx) || 1, y: 0 }
                : { x: 0, y: Math.sign(my) || -1 }
            }
          } else {
            turn = 'forward'
          }
        } else {
          turn = 'forward'
        }
      }
    }
    id = -1
    activeMouse = false
    dir = null
  }

  const cancel = (e: PointerEvent) => {
    if (e.pointerId !== id) return
    id = -1
    activeMouse = false
    dir = null
  }

  const contextMenu = (e: PointerEvent) => {
    e.preventDefault?.()
  }

  target.addEventListener('pointerdown', down)
  target.addEventListener('pointermove', move)
  target.addEventListener('pointerup', up)
  target.addEventListener('pointercancel', cancel)
  target.addEventListener('contextmenu', contextMenu)

  const stillFor = () => now() - Math.max(firedAt, lastMove)

  return {
    take(facing) {
      const t = turn
      turn = null
      return t === 'forward' ? { ...facing } : t
    },
    takeFlap() {
      const f = flapPending
      flapPending = false
      return f
    },
    held() {
      return dir && stillFor() > SWIPE_HOLD_REPEAT ? dir : null
    },
    holdProgress() {
      return dir ? Math.min(1, stillFor() / SWIPE_HOLD_REPEAT) : 0
    },
    clear() {
      turn = null
      flapPending = false
      dir = null
      id = -1
      activeMouse = false
    },
    destroy() {
      target.removeEventListener('pointerdown', down)
      target.removeEventListener('pointermove', move)
      target.removeEventListener('pointerup', up)
      target.removeEventListener('pointercancel', cancel)
      target.removeEventListener('contextmenu', contextMenu)
    },
  }
}
