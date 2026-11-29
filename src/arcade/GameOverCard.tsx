import type { GameDefinition, GameOverPayload } from '../lib/types.ts'
import { formatScore } from '../lib/math.ts'
import { Tip } from './GameBriefing.tsx'
import type { ScoreEntry } from './scores.ts'

interface Props {
  game: GameDefinition
  modeName: string
  result: GameOverPayload
  board: ScoreEntry[]
  /** Date of the board entry this run just made, if it made one. */
  entryDate?: string
  touch: boolean
  armed: boolean
  onRestart: () => void
  onExit: () => void
}

const PODIUM = 3

/**
 * The end of a run, printed on the same paper as the lobby and the briefing:
 * the game's print with its name, the score big enough to read from the sofa,
 * the run's numbers, one tip, and the podium.
 */
export function GameOverCard({ game, modeName, result, board, entryDate, touch, armed, onRestart, onExit }: Props) {
  const score = Math.floor(result.score)
  const mine = entryDate ? board.findIndex((entry) => entry.date === entryDate) : -1
  const isBest = mine === 0 && score > 0
  const rows = board.slice(0, PODIUM).map((entry, i) => ({ entry, rank: i + 1 }))
  // A run that placed just off the podium still sees its own row.
  if (mine >= PODIUM) rows.push({ entry: board[mine]!, rank: mine + 1 })

  return (
    <div className="overlay" data-settling={armed ? undefined : 'true'}>
      <section className="end-card" aria-labelledby="end-title">
        <figure className="end-poster">
          <img src={game.art} alt="" style={{ objectPosition: game.artFocus }} />
          <figcaption>
            <h2 id="end-title" className="end-title">{game.name}</h2>
            {game.modes.length > 1 && <p className="end-mode">{modeName}</p>}
          </figcaption>
        </figure>

        <div className="end-body">
          <div className="end-score">
            <p className="end-points">
              <span className="sr-only">Score </span>
              {formatScore(result.score)}
            </p>
            {isBest && <p className="end-stamp">New best</p>}
          </div>

          <dl className="end-stats">
            {result.stats.map((stat) => (
              <div key={stat.label}>
                <dt>{stat.label}</dt>
                <dd>{stat.value}</dd>
              </div>
            ))}
          </dl>

          {result.summary && <Tip>{result.summary}</Tip>}

          {rows.length > 0 && (
            <section aria-labelledby="end-board-title">
              <h3 id="end-board-title" className="briefing-heading">Top scores</h3>
              <ol className="end-board">
                {rows.map(({ entry, rank }) => (
                  <li key={`${entry.date}-${rank}`} className={entry.date === entryDate ? 'is-mine' : undefined}>
                    <span className="end-rank">{rank}</span>
                    <span className="end-initials">{entry.initials || '—'}</span>
                    <span className="end-board-points">{formatScore(entry.score)}</span>
                  </li>
                ))}
              </ol>
            </section>
          )}

          <div className="end-actions">
            <button type="button" className="briefing-start" onClick={onRestart}>
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 3.5v13l11-6.5z" /></svg>
              PLAY AGAIN
            </button>
            <button type="button" className="briefing-back" onClick={onExit}>ARCADE</button>
            {!touch && (
              <p className="briefing-hint" aria-hidden="true">
                <kbd>SPACE</kbd> again <kbd>ESC</kbd> arcade
              </p>
            )}
          </div>
        </div>
      </section>
    </div>
  )
}
