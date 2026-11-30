import { useCallback, useEffect, useRef } from 'react'
import type { ArcadeKey, GameDefinition } from '../lib/types.ts'
import { holdKey, releaseKey } from './touch.ts'

interface Props {
  /** Which of the five keys this game actually uses. */
  keys: readonly ArcadeKey[]
  /** Label for the action button, e.g. "BLOOM" or "FLIP". */
  actionLabel: string
  /** Games needing only SPACE turn the whole play area into a tap target. */
  tapAnywhere?: boolean
  layout?: GameDefinition['touchLayout']
  labels?: GameDefinition['touchLabels']
  onPause: () => void
}

/**
 * On-screen controls for touch devices.
 *
 * Buttons hold their key for as long as a finger is down, so thrust, flippers
 * and the plunger charge behave the same as on a keyboard.
 */
export function TouchControls({ keys, actionLabel, tapAnywhere, layout, labels, onPause }: Props) {
  // Which key each finger is holding. Tracking per pointer is what makes two
  // thumbs work: lifting one must release only its own key, never the other's.
  const pointersRef = useRef(new Map<number, ArcadeKey>())
  // The button each finger is on, so it can show it is held: `:active` does not
  // fire once pointerdown is cancelled, which a held game button must do.
  const buttonsRef = useRef(new Map<number, HTMLElement>())

  const releasePointer = useCallback((pointerId: number) => {
    const button = buttonsRef.current.get(pointerId)
    if (button) {
      buttonsRef.current.delete(pointerId)
      if (![...buttonsRef.current.values()].includes(button)) delete button.dataset.held
    }
    const pointers = pointersRef.current
    const key = pointers.get(pointerId)
    if (key === undefined) return
    pointers.delete(pointerId)
    for (const other of pointers.values()) if (other === key) return
    releaseKey(key)
  }, [])

  // A finger lifted outside its button would otherwise leave the key stuck down.
  useEffect(() => {
    const onPointerEnd = (event: PointerEvent) => releasePointer(event.pointerId)
    const releaseAll = () => {
      for (const pointerId of [...pointersRef.current.keys()]) releasePointer(pointerId)
    }
    window.addEventListener('pointerup', onPointerEnd)
    window.addEventListener('pointercancel', onPointerEnd)
    window.addEventListener('blur', releaseAll)
    return () => {
      releaseAll()
      window.removeEventListener('pointerup', onPointerEnd)
      window.removeEventListener('pointercancel', onPointerEnd)
      window.removeEventListener('blur', releaseAll)
    }
  }, [releasePointer])

  const bind = useCallback((key: ArcadeKey) => ({
    onPointerDown: (event: React.PointerEvent) => {
      event.preventDefault()
      const pointers = pointersRef.current
      if (pointers.has(event.pointerId)) return
      // A second finger on a key that is already down is still a new press
      // (BALLAST's two-thumb double flip), so re-arm the edge.
      if ([...pointers.values()].includes(key)) releaseKey(key)
      pointers.set(event.pointerId, key)
      const button = event.currentTarget as HTMLElement
      buttonsRef.current.set(event.pointerId, button)
      button.dataset.held = 'true'
      holdKey(key)
    },
    onPointerUp: (event: React.PointerEvent) => {
      event.preventDefault()
      releasePointer(event.pointerId)
    },
    onPointerLeave: (event: React.PointerEvent) => releasePointer(event.pointerId),
    onContextMenu: (event: React.MouseEvent) => event.preventDefault(),
  }), [releasePointer])

  const uses = (key: ArcadeKey) => keys.includes(key)

  return (
    <div className="touch-controls" aria-hidden="true">
      <button type="button" className="touch-pause" onClick={onPause}>❙❙</button>

      {tapAnywhere ? (
        <button type="button" className="touch-anywhere" {...bind('space')}>
          <span>TAP ANYWHERE TO {actionLabel}</span>
        </button>
      ) : layout === 'split' ? (
        <SplitControls uses={uses} bind={bind} labels={labels} actionLabel={actionLabel} />
      ) : layout === 'swipe' ? (
        // The game reads swipes on the playfield itself; only its verb needs a button.
        uses('space') && (
          <div className="touch-split">
            <span />
            <div className="touch-power">
              <button type="button" className="touch-thrust" {...bind('space')}>
                {actionLabel}
              </button>
            </div>
          </div>
        )
      ) : (
        <div className="touch-pad">
          <div className="touch-dpad">
            {uses('up') && <button type="button" className="touch-btn up" {...bind('up')}>▲</button>}
            <div className="touch-row">
              {uses('left') && <button type="button" className="touch-btn" {...bind('left')}>◀</button>}
              {uses('right') && <button type="button" className="touch-btn" {...bind('right')}>▶</button>}
            </div>
            {uses('down') && <button type="button" className="touch-btn down" {...bind('down')}>▼</button>}
          </div>

          {uses('space') && (
            <button type="button" className="touch-action" {...bind('space')}>
              {actionLabel}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

type Binder = (key: ArcadeKey) => Record<string, unknown>

/**
 * Steering left, power right.
 *
 * A game needing rotation and thrust at the same moment cannot use a cross
 * d-pad: one thumb ends up covering two axes while the other reaches across the
 * screen for the action button. Splitting the two roles across the bottom
 * corners puts every control under a thumb that is already resting there, and
 * lets the buttons be much larger than a cross allows.
 *
 * The big button is whichever key the game holds most — `up` for a lander's
 * thrust, `space` for anything without one — so a game with only three verbs
 * still gets a proper primary rather than leaving the corner empty.
 */
function SplitControls({
  uses, bind, labels, actionLabel,
}: {
  uses: (key: ArcadeKey) => boolean
  bind: Binder
  labels: GameDefinition['touchLabels']
  actionLabel: string
}) {
  const primary: ArcadeKey = uses('up') ? 'up' : 'space'

  return (
    <div className="touch-split">
      <div className="touch-steer">
        {uses('left') && <button type="button" className="touch-round" {...bind('left')}>◀</button>}
        {uses('right') && <button type="button" className="touch-round" {...bind('right')}>▶</button>}
      </div>

      <div className="touch-power">
        {uses('down') && (
          <button type="button" className="touch-minor" {...bind('down')}>
            {labels?.tertiary ?? 'LOOK'}
          </button>
        )}
        {primary !== 'space' && uses('space') && (
          <button type="button" className="touch-minor is-hot" {...bind('space')}>
            {labels?.secondary ?? actionLabel}
          </button>
        )}
        {uses(primary) && (
          <button type="button" className="touch-thrust" {...bind(primary)}>
            {labels?.primary ?? actionLabel}
          </button>
        )}
      </div>
    </div>
  )
}
