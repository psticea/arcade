import type { GameDefinition } from '../lib/types.ts'
import descentArt from '../assets/art/descent.jpg'
import cleaveArt from '../assets/art/cleave.jpg'
import waddleArt from '../assets/art/waddle.jpg'
import ballastArt from '../assets/art/ballast.jpg'

/**
 * The cabinet line-up.
 *
 * Every game is loaded dynamically so the shell stays small and a game's code
 * only downloads when someone chooses to play it.
 *
 * Each entry carries a `briefing`. These games are all deliberately wordless
 * while you play — no tutorial, no tooltips, no text in the world — so the
 * briefing is the one place a game explains itself. It is written to be read
 * at a glance: short lines, plain words, only the numbers worth remembering.
 * Those numbers come from the simulation constants, so if a rule changes in a
 * `simulation.ts`, it has to change here too.
 */
export const GAMES: GameDefinition[] = [
  {
    id: 'descent',
    name: 'DESCENT',
    tagline: 'One lamp, one tank, a long way down.',
    art: descentArt,
    artFocus: '45% 26%',
    accent: '#ffb000',
    modes: [
      { id: 'standard', name: 'EXPEDITION', description: 'One fuel tank. Land as deep as you dare.' },
      { id: 'daily', name: 'DAILY', description: "Today's caves, the same for everyone." },
    ],
    touchKeys: ['left', 'right', 'up', 'down', 'space'],
    actionLabel: 'BURN',
    touchLayout: 'split',
    touchLabels: { primary: 'THRUST', secondary: 'BURN', tertiary: 'SURVEY' },
    briefing: {
      goal: 'Fly your drone down and land gently on a glowing pad. Every landing takes you one cave deeper.',
      controls: [
        { keys: '← → / drag', touchKeys: '◀ ▶', action: 'Tilt the drone', hold: true },
        { keys: '↑ / click', touchKeys: 'THRUST', action: 'Engine — uses fuel', hold: true },
        { keys: 'SPACE', touchKeys: 'BURN', action: 'Big burn — uses triple fuel', hold: true },
        { keys: '↓', touchKeys: 'SURVEY', action: 'See the whole cave — time stops', hold: true },
      ],
      points: [
        'Slow, level landings pay the most.',
        'Pads pay ×1, ×3 or ×8. The ×8 hides in a narrow chasm.',
        'A perfect landing raises your bonus for the rest of the run.',
      ],
      watchOut: 'Hitting rock or a pad too fast, landing tilted, or running dry away from a pad. You carry one spare drone.',
      tip: 'Hold THRUST early to brake, well before the pad. Landings refuel you — less the deeper you go.',
    },
    load: () => import('../games/descent/index.ts'),
  },
  {
    id: 'cleave',
    name: 'CLEAVE',
    tagline: 'Sail out. Claim the lagoon. Mind the jelly.',
    art: cleaveArt,
    artFocus: '50% 40%',
    accent: '#f4b942',
    modes: [
      { id: 'standard', name: 'ARCADE', description: 'Three boats. Claim 75% of each reef.' },
      { id: 'daily', name: 'DAILY', description: "Today's lagoons, the same for everyone." },
    ],
    touchKeys: ['left', 'right', 'up', 'down', 'space'],
    actionLabel: 'SURGE',
    touchLayout: 'swipe',
    briefing: {
      goal: 'Sail off the shore, draw a line across the water and get back to land. The side without the jellyfish turns to sand. Claim 75% to clear the reef.',
      controls: [
        { keys: '← → ↑ ↓', touchKeys: 'SWIPE', action: 'Steer — head into open water to start a line', hold: true },
        { keys: 'SPACE', touchKeys: 'SURGE', action: 'Sail faster while the bar lasts', hold: true },
      ],
      points: [
        'Bigger, cleaner cuts pay bigger multipliers.',
        'Pearls pay 2,500. Trapping a jellyfish in a tiny pocket pays 15,000.',
        'Clear a reef quickly for a big bonus.',
      ],
      watchOut: 'The jellyfish touching your unfinished line, crossing your own line, or a crab pinching you on shore.',
      tip: 'Coral headlands count as shore — hop between them to keep your lines short and safe.',
    },
    load: () => import('../games/cleave/index.ts'),
  },
  {
    id: 'waddle',
    name: 'WADDLE',
    tagline: 'Bring the ducklings home. The longer the line, the bigger the prize.',
    art: waddleArt,
    artFocus: '50% 56%',
    accent: '#ffd84a',
    modes: [
      { id: 'standard', name: 'ARCADE', description: 'Three lives. Get all five ducklings home.' },
      { id: 'daily', name: 'DAILY', description: "Today's traffic, the same for everyone." },
    ],
    touchKeys: ['left', 'right', 'up', 'down', 'space'],
    actionLabel: 'FLAP',
    touchLayout: 'swipe',
    briefing: {
      goal: 'Hop onto a nest to pick up a duckling, then lead your line home to the pond. Bring all five home to clear the level.',
      controls: [
        { keys: '← → ↑ ↓ / click', touchKeys: 'SWIPE', action: 'Hop one square — ride logs and turtles over the river', hold: true },
        { keys: 'SPACE / right-click', touchKeys: 'FLAP', action: 'Leap two squares over danger' },
      ],
      points: [
        'Bigger families pay much more: five ducklings home together pays 25× one.',
        'Clear the level quickly for a bonus.',
      ],
      watchOut: 'Cars, trucks and open water. A duckling that gets hit runs back to its nest — with everyone behind it.',
      tip: 'Three ducklings is a steady line. Rest on the middle grass to wait for a gap.',
    },
    load: () => import('../games/waddle/index.ts'),
  },
  {
    id: 'ballast',
    name: 'BALLAST',
    tagline: 'The stone is where the points are.',
    art: ballastArt,
    artFocus: '32% 30%',
    accent: '#7cf5c0',
    modes: [
      { id: 'standard', name: 'DESCENT', description: 'Sink. Ride the masonry. Do not touch it.' },
      { id: 'daily', name: 'DAILY', description: "Today's cathedral, the same for everyone." },
    ],
    touchKeys: ['space'],
    actionLabel: 'FLIP',
    briefing: {
      goal: 'Sink your diving bell as deep as you can through a drowned cathedral, riding close to the walls.',
      controls: [
        { keys: 'SPACE / click', touchKeys: 'TAP ANYWHERE', action: 'Drop the bell, then flip which wall pulls you' },
      ],
      points: [
        'Riding close to the stone builds your multiplier.',
        'Every flip resets it to ×1.',
        'Glowing censers near the walls pay a bonus.',
      ],
      watchOut: 'Touching the stone. That is the only way to lose.',
      tip: 'Tap twice quickly — while the amber ring shows — to nudge your line and keep your multiplier.',
    },
    load: () => import('../games/ballast/index.ts'),
  },
]

export function findGame(id: string): GameDefinition | undefined {
  return GAMES.find((game) => game.id === id)
}
