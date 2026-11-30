/**
 * Shared vocabulary for the arcade.
 *
 * Every game is a `GameModule` that the shell mounts onto a canvas. Games never
 * import each other, and the shell never reaches into a game's internals — the
 * only channel is this contract.
 */

/** The five keys every game is restricted to. */
export type ArcadeKey = 'left' | 'right' | 'up' | 'down' | 'space'

/** Which keys are held right now. */
export type InputState = Record<ArcadeKey, boolean>

export function emptyInput(): InputState {
  return { left: false, right: false, up: false, down: false, space: false }
}

/** A live HUD reading. Games push these; the shell renders them. */
export interface HudState {
  score: number
  /** Primary secondary stat, e.g. multiplier or depth. */
  primaryLabel: string
  primaryValue: string
  /** Optional third readout. */
  secondaryLabel?: string
  secondaryValue?: string
  /** Optional fourth readout, e.g. spare lives. */
  tertiaryLabel?: string
  tertiaryValue?: string
  /** 0..1 resource bar, e.g. light or fuel. Omitted means no bar. */
  gauge?: number
  gaugeLabel?: string
}

export interface GameOverPayload {
  score: number
  /** Short human sentence about how the run ended. */
  summary: string
  /** Named end-of-run stats shown on the game-over screen. */
  stats: { label: string; value: string }[]
}

export interface GameEvents {
  hud: HudState
  gameover: GameOverPayload
}

export type GameEventName = keyof GameEvents

export interface GameOptions {
  seed: number
  /** Optional per-game variant, e.g. 'standard' | 'daily'. */
  mode?: string
}

export interface GameInstance {
  pause(): void
  resume(): void
  /** Tear down completely: cancel frames, drop listeners, release resources. */
  destroy(): void
  on<E extends GameEventName>(event: E, handler: (payload: GameEvents[E]) => void): () => void
}

export interface GameModule {
  mount(canvas: HTMLCanvasElement, options: GameOptions): GameInstance
}

export interface GameMode {
  id: string
  name: string
  description: string
}

/** One line of the controls table in a game's briefing. */
export interface ControlLine {
  /**
   * The keys, as the player sees them. Alternatives are separated by ' / '
   * ('SPACE / click'); arrow glyphs separated by spaces ('← →') each get
   * their own keycap.
   */
  keys: string
  /** The same control on a touch device, when it differs. */
  touchKeys?: string
  /** What it does, in a few plain words. */
  action: string
  /** Whether it is tapped or held — the difference is often the whole skill. */
  hold?: boolean
}

/**
 * The briefing shown before a game starts.
 *
 * Every game in this arcade is deliberately wordless while you play, which is
 * good for the playing and terrible for the first thirty seconds. This is the
 * one place the game is allowed to explain itself, and it is read at a glance
 * by players of every age — so every field is a short line in plain words,
 * not the full rulebook.
 */
export interface GameBriefing {
  /** What the player is trying to do, in one or two short sentences. */
  goal: string
  controls: ControlLine[]
  /** How points are earned, most important first. Three short lines at most. */
  points: string[]
  /** What ends the run or costs a life, in one sentence. */
  watchOut: string
  /** The one thing an expert knows that a beginner does not. */
  tip?: string
}

/** Catalogue entry used by the picker. Loader is dynamic so games code-split. */
export interface GameDefinition {
  id: string
  name: string
  tagline: string
  /** Portrait key art (2:3), used by the launcher and the briefing. */
  art: string
  /** CSS `object-position` keeping the art's subject in frame when cropped. */
  artFocus: string
  accent: string
  modes: GameMode[]
  /** Which of the five keys this game uses, for the on-screen touch controls. */
  touchKeys: readonly ArcadeKey[]
  /** Short verb for the touch action button, e.g. "BLOOM". */
  actionLabel: string
  /**
   * How to lay the on-screen controls out.
   *
   * `dpad` is the default cross plus an action button. `split` puts steering
   * under the left thumb and power under the right, which is the only layout
   * that works for a game needing both at once — a cross forces one thumb to
   * cover two axes and the other to reach across the screen. `swipe` is for
   * games that steer by swiping the playfield themselves: no d-pad, just the
   * action button in the right thumb's corner, and the canvas keeps its full
   * height.
   */
  touchLayout?: 'dpad' | 'split' | 'swipe'
  /** Labels for the `split` layout's right-hand cluster. */
  touchLabels?: { primary: string; secondary?: string; tertiary?: string }
  /** Goal, controls, points and dangers, shown before the game starts. */
  briefing: GameBriefing
  load: () => Promise<{ default: GameModule }>
}
