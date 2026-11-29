import { useEffect, useMemo, useState } from 'react'
import { GAMES } from './games.ts'
import { useMenuKeys } from './useMenuKeys.ts'
import { getBestScore } from './scores.ts'
import { isTouchDevice } from './touch.ts'
import { getAudio, SFX } from '../lib/audio.ts'
import { formatScore } from '../lib/math.ts'
import type { GameDefinition } from '../lib/types.ts'

interface Props {
  onSelect: (game: GameDefinition, modeId: string) => void
}

/**
 * The home page: a wall of four screen prints.
 *
 * Every game is always on screen as a painted poster. The chosen one swings
 * open to fill most of the wall — title, mode and a big PLAY — while the rest
 * stay as narrow spines you can tap to open instead. On a phone the same wall
 * stacks vertically.
 *
 * Driven by the keyboard (← → game, ↑ ↓ mode, SPACE play), but every control
 * is also a real button, because a touch device has no arrow keys.
 */
export function GamePicker({ onSelect }: Props) {
  const [index, setIndex] = useState(0)
  const [modeIndex, setModeIndex] = useState(0)

  const game = GAMES[index]
  const audio = useMemo(() => getAudio(), [])
  const touch = useMemo(() => isTouchDevice(), [])

  useEffect(() => {
    setModeIndex(0)
  }, [index])

  const open = (i: number) => {
    audio.unlock()
    if (i === index) return
    setIndex(i)
    audio.play(SFX.move())
  }

  const chooseMode = (m: number) => {
    audio.unlock()
    setModeIndex(m)
    audio.play(SFX.move())
  }

  const start = () => {
    if (!game) return
    const chosen = game.modes[modeIndex] ?? game.modes[0]
    if (!chosen) return
    audio.unlock()
    audio.play(SFX.coin())
    onSelect(game, chosen.id)
  }

  useMenuKeys((code) => {
    audio.unlock()
    if (!game) return

    if (code === 'ArrowLeft') {
      open((index - 1 + GAMES.length) % GAMES.length)
    } else if (code === 'ArrowRight') {
      open((index + 1) % GAMES.length)
    } else if (code === 'ArrowUp' && game.modes.length > 1) {
      chooseMode((modeIndex - 1 + game.modes.length) % game.modes.length)
    } else if (code === 'ArrowDown' && game.modes.length > 1) {
      chooseMode((modeIndex + 1) % game.modes.length)
    } else if (code === 'Space' || code === 'Enter') {
      start()
    }
  })

  if (!game) return null

  return (
    <div className="lobby" style={{ ['--accent' as string]: game.accent }}>
      <header className="lobby-head">
        <h1 className="lobby-mark">ARCADE</h1>
        {!touch && (
          <p className="lobby-keys" aria-hidden="true">
            <kbd>←</kbd><kbd>→</kbd><span>game</span>
            <kbd>↑</kbd><kbd>↓</kbd><span>mode</span>
            <kbd className="is-wide">SPACE</kbd><span>play</span>
          </p>
        )}
      </header>

      <div className="wall">
        {GAMES.map((entry, i) => {
          const isOpen = i === index
          const shownMode = isOpen ? modeIndex : 0
          const mode = entry.modes[shownMode] ?? entry.modes[0]
          const best = mode ? getBestScore(window.localStorage, entry.id, mode.id) : 0

          return (
            <article
              key={entry.id}
              className={`poster${isOpen ? ' is-open' : ''}`}
              style={{ ['--accent' as string]: entry.accent }}
              aria-label={entry.name}
              aria-current={isOpen || undefined}
            >
              <img
                className="poster-art"
                src={entry.art}
                alt=""
                draggable={false}
                style={{ objectPosition: entry.artFocus }}
              />

              <button
                type="button"
                className="poster-spine"
                inert={isOpen}
                onClick={() => open(i)}
              >
                <span className="poster-spine-name">{entry.name}</span>
              </button>

              <div className="poster-body" inert={!isOpen}>
                <h2 className="poster-title">{entry.name}</h2>
                <p className="poster-tagline">{entry.tagline}</p>

                {entry.modes.length > 1 && (
                  <div className="poster-modes" role="radiogroup" aria-label="Mode">
                    {entry.modes.map((m, mi) => (
                      <button
                        key={m.id}
                        type="button"
                        role="radio"
                        aria-checked={mi === shownMode}
                        className={`poster-mode${mi === shownMode ? ' is-selected' : ''}`}
                        onClick={() => chooseMode(mi)}
                      >
                        {m.name}
                      </button>
                    ))}
                  </div>
                )}
                {mode && <p className="poster-mode-desc">{mode.description}</p>}

                <div className="poster-actions">
                  <button type="button" className="poster-play" onClick={start}>
                    <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 3.5v13l11-6.5z" /></svg>
                    PLAY
                  </button>
                  {best > 0 && (
                    <p className="poster-best">
                      <span>BEST</span> {formatScore(best)}
                    </p>
                  )}
                </div>
              </div>
            </article>
          )
        })}
      </div>
    </div>
  )
}
