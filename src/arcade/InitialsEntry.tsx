import { Fragment, useReducer, useRef } from 'react'
import { useMenuKeys } from './useMenuKeys.ts'
import { getAudio, SFX } from '../lib/audio.ts'
import { formatScore } from '../lib/math.ts'

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 '

interface Props {
  score: number
  onSubmit: (initials: string) => void
  touch?: boolean
  /** Letters to start from — the last initials used — so confirming is one tap. */
  initial?: string
  /** False for a moment after the screen appears, so death-moment taps are ignored. */
  armed?: boolean
}

function toIndices(initials: string | undefined): number[] {
  // Saved initials are trimmed ("AB"), so pad them back with blanks, not A's.
  const padded = initials ? initials.padEnd(3, ' ').slice(0, 3) : 'AAA'
  return [...padded].map((character) => Math.max(0, ALPHABET.indexOf(character)))
}

/**
 * Classic three-letter entry, driven by the same five keys as the games.
 *
 * Position and letters live in refs rather than state: key presses can arrive
 * faster than React re-renders, and reading them from a stale closure meant a
 * quick triple-tap of SPACE never reached the commit.
 */
export function InitialsEntry({ score, onSubmit, touch, initial, armed = true }: Props) {
  const armedRef = useRef(armed)
  armedRef.current = armed
  const lettersRef = useRef(toIndices(initial))
  const positionRef = useRef(0)
  const submittedRef = useRef(false)
  const [, forceRender] = useReducer((n: number) => n + 1, 0)

  const commit = () => {
    if (submittedRef.current) return
    submittedRef.current = true
    const initials = lettersRef.current.map((i) => ALPHABET[i] ?? 'A').join('').trim()
    onSubmit(initials || 'AAA')
  }

  /** Step one slot's letter, shared by the keyboard and the touch buttons. */
  const cycle = (slot: number, delta: number) => {
    const value = lettersRef.current[slot] ?? 0
    lettersRef.current[slot] = (value + delta + ALPHABET.length) % ALPHABET.length
    positionRef.current = slot
    forceRender()
  }

  useMenuKeys((code) => {
    if (submittedRef.current || !armedRef.current) return
    const audio = getAudio()

    if (code === 'ArrowUp' || code === 'ArrowDown') {
      cycle(positionRef.current, code === 'ArrowUp' ? -1 : 1)
      audio.play(SFX.move())
    } else if (code === 'ArrowLeft') {
      positionRef.current = Math.max(0, positionRef.current - 1)
      audio.play(SFX.move())
      forceRender()
    } else if (code === 'ArrowRight') {
      positionRef.current = Math.min(2, positionRef.current + 1)
      audio.play(SFX.move())
      forceRender()
    } else if (code === 'Space' || code === 'Enter') {
      audio.play(SFX.select())
      if (positionRef.current < 2) {
        positionRef.current += 1
        forceRender()
      } else {
        commit()
      }
    } else if (code === 'Escape') {
      commit()
    }
  })

  return (
    <div className="overlay" data-settling={armed ? undefined : 'true'}>
      <div className="overlay-card is-initials">
        <h2 className="overlay-title">New high score</h2>
        <p className="overlay-score">{formatScore(score)}</p>
        <div className="initials" role="group" aria-label="Your initials">
          {lettersRef.current.map((letterIndex, i) => {
            const character = ALPHABET[letterIndex] ?? 'A'
            const active = i === positionRef.current
            const slot = (
              <span className={`initial${active ? ' is-active' : ''}`}>
                {character === ' ' ? '_' : character}
              </span>
            )
            return touch ? (
              <div key={i} className="initial-column">
                <button
                  type="button"
                  className="initial-step"
                  onClick={() => { cycle(i, -1); getAudio().play(SFX.move()) }}
                  aria-label={`Previous letter for position ${i + 1}`}
                >▲</button>
                {slot}
                <button
                  type="button"
                  className="initial-step"
                  onClick={() => { cycle(i, 1); getAudio().play(SFX.move()) }}
                  aria-label={`Next letter for position ${i + 1}`}
                >▼</button>
              </div>
            ) : (
              <Fragment key={i}>{slot}</Fragment>
            )
          })}
        </div>
        {/* Clickable on every device: a mouse-only desktop player has no other way out. */}
        <button type="button" className="briefing-start" onClick={commit}>
          CONFIRM
        </button>
        {!touch && (
          <p className="briefing-hint" aria-hidden="true">
            <kbd className="is-glyph">↑</kbd><kbd className="is-glyph">↓</kbd> letter <kbd>SPACE</kbd> next
          </p>
        )}
      </div>
    </div>
  )
}
