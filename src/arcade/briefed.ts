/**
 * Which games the player has already been briefed on.
 *
 * The briefing is worth one read, not one per run: after the first, START
 * drops the player straight into play and the rules stay one tap away under
 * HOW TO PLAY in the pause menu.
 */

const STORAGE_KEY = 'arcade.briefed.v1'

function read(storage: Storage): string[] {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(STORAGE_KEY) ?? '[]')
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

export function hasBeenBriefed(storage: Storage, gameId: string): boolean {
  return read(storage).includes(gameId)
}

export function markBriefed(storage: Storage, gameId: string): void {
  const ids = read(storage)
  if (ids.includes(gameId)) return
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify([...ids, gameId]))
  } catch {
    // Storage full or disabled: the player simply sees the briefing again.
  }
}
