import { Fragment, useEffect, useMemo, useRef, type ReactNode } from 'react'
import type { GameDefinition } from '../lib/types.ts'
import { getAudio, SFX } from '../lib/audio.ts'
import { isTouchDevice } from './touch.ts'

interface Props {
  game: GameDefinition
  modeId: string
  /** Label for the primary button. Differs when opened from a paused run. */
  startLabel?: string
  onStart: () => void
  onBack: () => void
}

/**
 * The briefing.
 *
 * Every game here is wordless while you play — no tutorial, no tooltips, no
 * text in the world. That is deliberate and it is good for the playing, but it
 * leaves the first thirty seconds as pure guesswork. So this screen says it
 * once, at a size you can read from the sofa: the goal, the keys, how points
 * come, and what to watch out for. It shows before a game's first run and is
 * one tap away under HOW TO PLAY in the pause menu after that.
 */
export function GameBriefing({ game, modeId, startLabel, onStart, onBack }: Props) {
  const startRef = useRef<HTMLButtonElement>(null)
  const touch = useMemo(() => isTouchDevice(), [])
  const brief = game.briefing
  const mode = game.modes.find((m) => m.id === modeId) ?? game.modes[0]

  // Focus the primary action so a keyboard player can start without hunting.
  // `preventScroll` stops a phone from jumping past the rules to the button.
  useEffect(() => {
    startRef.current?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) return
      if (event.code === 'Space' || event.code === 'Enter') {
        event.preventDefault()
        onStart()
      } else if (event.code === 'Escape') {
        event.preventDefault()
        getAudio().play(SFX.back())
        onBack()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onStart, onBack])

  return (
    <div className="briefing" style={{ ['--accent' as string]: game.accent }}>
      <div className="briefing-layout">
        <figure className="briefing-poster">
          <img src={game.art} alt="" style={{ objectPosition: game.artFocus }} />
          <figcaption>
            <h1 className="briefing-title">{game.name}</h1>
            {mode && game.modes.length > 1 && <p className="briefing-mode">{mode.name}</p>}
          </figcaption>
        </figure>

        <div className="briefing-content">
          <p className="briefing-goal">{brief.goal}</p>

          <section className="briefing-section" aria-labelledby="briefing-controls">
            <h2 id="briefing-controls" className="briefing-heading">Controls</h2>
            <ul className="briefing-controls">
              {brief.controls.map((line) => (
                <li key={line.keys + line.action}>
                  <span className="briefing-keys">
                    <Keys label={touch && line.touchKeys ? line.touchKeys : line.keys} />
                  </span>
                  <span className="briefing-action">
                    {line.action}
                    {line.hold && <span className="briefing-hold">hold</span>}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <section className="briefing-section" aria-labelledby="briefing-points">
            <h2 id="briefing-points" className="briefing-heading">Points</h2>
            <ul className="briefing-points">
              {brief.points.map((rule) => <li key={rule}>{rule}</li>)}
            </ul>
          </section>

          <section className="briefing-section" aria-labelledby="briefing-watch">
            <h2 id="briefing-watch" className="briefing-heading">Watch out</h2>
            <p className="briefing-watch">{brief.watchOut}</p>
          </section>

          {brief.tip && <Tip>{brief.tip}</Tip>}

          <div className="briefing-actions">
            <button ref={startRef} type="button" className="briefing-start" onClick={onStart}>
              {!startLabel && (
                <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 3.5v13l11-6.5z" /></svg>
              )}
              {startLabel ?? 'START'}
            </button>
            {!startLabel && (
              <button type="button" className="briefing-back" onClick={onBack}>
                BACK
              </button>
            )}
            {!touch && (
              <p className="briefing-hint" aria-hidden="true">
                <kbd>SPACE</kbd> {startLabel ? 'close' : 'start'}
                {!startLabel && <><kbd>ESC</kbd> back</>}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

/** The accent tip block with a bulb, shared by the briefing and the end card. */
export function Tip({ children }: { children: ReactNode }) {
  return (
    <p className="briefing-tip">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z" />
      </svg>
      <span>{children}</span>
    </p>
  )
}

/** Single glyphs such as arrows get a keycap each. */
const isGlyph = (token: string) => [...token].length === 1

/**
 * Renders a control label as keycaps: 'SPACE / click' becomes two caps joined
 * by "or", and '← → ↑ ↓' becomes four caps side by side.
 */
function Keys({ label }: { label: string }) {
  const alternatives = label.split(' / ')
  return (
    <>
      {alternatives.map((alt, i) => {
        const tokens = alt.split(' ')
        const caps = tokens.every(isGlyph) ? tokens : [alt]
        return (
          <Fragment key={alt}>
            {i > 0 && <span className="briefing-or">or</span>}
            {caps.map((cap) => (
              <kbd key={cap} className={isGlyph(cap) ? 'is-glyph' : undefined}>{cap}</kbd>
            ))}
          </Fragment>
        )
      })}
    </>
  )
}
