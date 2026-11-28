import type { GameDefinition } from '../lib/types.ts'

/**
 * The cabinet line-up.
 *
 * Every game is loaded dynamically so the shell stays small and a game's code
 * only downloads when someone chooses to play it.
 *
 * Each entry carries a `briefing`. These games are all deliberately wordless
 * while you play — no tutorial, no tooltips, no text in the world — which is
 * good for the playing and leaves the first thirty seconds as pure guesswork.
 * The briefing is the one place a game explains itself, so its numbers are
 * taken from the simulation constants rather than described loosely. If a rule
 * changes in a `simulation.ts`, it has to change here too.
 */
export const GAMES: GameDefinition[] = [
  {
    id: 'descent',
    name: 'DESCENT',
    tagline: 'No instruments. One lamp, one tank, a long way down.',
    arrows: '← → steer · ↑ thrust · ↓ survey',
    space: 'HARD BURN',
    accent: '#ffb000',
    modes: [
      { id: 'standard', name: 'EXPEDITION', description: 'One fuel budget. Land as deep as you dare.' },
      { id: 'daily', name: 'DAILY', description: "Today's caverns, the same for everyone." },
    ],
    touchKeys: ['left', 'right', 'up', 'down', 'space'],
    actionLabel: 'BURN',
    touchLayout: 'split',
    touchLabels: { primary: 'THRUST', secondary: 'BURN', tertiary: 'SURVEY' },
    briefing: {
      story: 'An expedition survey drone descending through living subterranean biomes — from a sunlit mossy grotto into crystal vaults, sunken cisterns, glow hollows and magma rifts.',
      goal: 'Pick a pad, then land on it softly and upright, both feet on the deck. The opening grotto puts a wide ×1 depot right below you; deeper caverns shuffle the pads and close in.',
      ends: 'You hit rock or a pad faster than the safe speed, touch down on a pad leaning too far, hard-burn up into the roof, or run dry and come to rest anywhere but a pad.',
      scoring: [
        'A landing pays 500 × pad value × run multiplier × softness × (1 + 1.2 × fuel remaining).',
        'Pads differ in kind: ×1 is the rescue depot (3 pips when full, but sometimes half or dry — check each cavern!), ×3 is the sustainable outpost (2 pips normally, 3-pip fuel cache when the depot is dry), and ×8 is the high-stakes chasm gamble (1 pip).',
        'Floating survey cores add 900 × run multiplier and +10 fuel mid-flight; thermal updraft plumes in deeper caverns give free lift.',
        'A perfect landing — almost stopped, almost level — permanently adds 1 to your run multiplier.',
      ],
      controls: [
        { keys: '← → / drag', touchKeys: '◀ ▶', action: 'Lean the drone while held. Let go and a gyro levels it again.', hold: true },
        { keys: '↑ / click', touchKeys: 'THRUST', action: 'Main engine. Pushes whichever way the drone is pointing, and burns fuel. Its climb is governed, so it alone can only scrape the roof.', hold: true },
        { keys: 'SPACE / ⇧+click', touchKeys: 'BURN', action: 'Hard burn — roughly double thrust for triple the fuel, with no climb limit.', hold: true },
        { keys: '↓ / right-click', touchKeys: 'SURVEY', action: 'Pull back to see the whole cavern and every pad. Time stops while you look.', hold: true },
      ],
      tip: 'Each cavern waits for your first touch. A slow bump on bare rock is harmless. Landings refuel you — less the deeper you go — and a dry tank can still glide onto a pad to refuel.',
    },
    load: () => import('../games/descent/index.ts'),
  },
  {
    id: 'cleave',
    name: 'CLEAVE',
    tagline: 'Sail out. Claim the lagoon. Do not let the jelly snip your line.',
    arrows: 'Steer · leave shore to cast a line',
    space: 'SURGE (hold)',
    accent: '#f4b942',
    modes: [
      { id: 'standard', name: 'ARCADE', description: 'Three boats. Claim 75% of each reef.' },
      { id: 'daily', name: 'DAILY', description: "Today's lagoons, the same for everyone." },
    ],
    touchKeys: ['left', 'right', 'up', 'down', 'space'],
    actionLabel: 'SURGE',
    touchLayout: 'swipe',
    briefing: {
      story: 'Your little skiff versus a mischievous lagoon jellyfish. Each reef has its own coral headlands and shoals — sail off shore to cast a rope across open water, and close the loop to raise warm sand.',
      goal: 'Leave shore, draw a clean line through open water, and reach shore or a coral headland again. The side without the jellyfish becomes sand. Claim 75% of the open water to clear the reef.',
      ends: 'You lose a boat if a jellyfish touches your unfinished line, if you cross your own line, or if a reef crab pinches you on shore. Three boats; extra ones at 100,000 and every 200,000 after, up to five.',
      scoring: [
        'Size multiplier: ×1 under 5%, ×1.5 from 5%, ×2.0 from 12%, ×2.4 from 22% (returns taper above 24%, so chained bold boxes beat reckless giant dives).',
        'Clean cuts (4.5%+ with three turns or fewer) add +20% and build a Chain multiplier up to ×2.75. Losing a boat resets the chain.',
        'Pearls pay 2,500 each. Closing a cut with a jellyfish inches away pays a 1,000 Close Call bonus. Cornering a jellyfish into a tiny pocket captures it for 15,000 (capture all to fill the reef).',
        'Clearing a reef pays a bonus starting at 20,000 that ticks down while you play (floor 4,000), plus 1,000 per percent past 75. Everything scales with the reef number.',
      ],
      controls: [
        { keys: '← → ↑ ↓', touchKeys: 'SWIPE', action: 'Glide along the sandbar, coral headlands, and boardwalks while held. Swipe or press into open water to cast a line — then you keep sailing, and swipes/arrows steer.', hold: true },
        { keys: 'SPACE', touchKeys: 'SURGE', action: 'Sail 70% faster while held to outrun a chasing jellyfish. Drains the SURGE bar; refills when you let go.', hold: true },
      ],
      tip: 'Use coral headlands as shortcuts to bridge coves! Long exposed lines make the jellyfish lock on and steer for your rope — watch the golden preview and hold SURGE to make shore.',
    },
    load: () => import('../games/cleave/index.ts'),
  },
  {
    id: 'waddle',
    name: 'WADDLE',
    tagline: 'Bring the ducklings home. Lead a longer line if you dare.',
    arrows: 'Hop one square',
    space: 'FLAP over danger',
    accent: '#ffd84a',
    modes: [
      { id: 'standard', name: 'ARCADE', description: 'Three lives. Get all five ducklings home.' },
      { id: 'daily', name: 'DAILY', description: "Today's traffic, the same for everyone." },
    ],
    touchKeys: ['left', 'right', 'up', 'down', 'space'],
    actionLabel: 'FLAP',
    touchLayout: 'swipe',
    briefing: {
      story: 'Mama Duck’s five ducklings are stuck in their nests across a river and a busy road.',
      goal: 'Land on a nest and that duckling joins the line behind you. Lead the line into the pond. All five home clears the level.',
      ends: 'Traffic or open water gets Mama: she loses a life and the line runs home. If a duckling is hit, it and everyone behind it run back to their nests, but Mama keeps her life. Three lives; more at 25,000 and each time your score doubles.',
      scoring: [
        'A family that reaches the pond together pays its size squared: 650 × 1, 4, 9, 16 or 25.',
        'Clearing the level pays a bonus that ticks down from 9,000; each break in the line takes 1,750 off it.',
        'Everything is multiplied by the level number.',
      ],
      controls: [
        { keys: '← → ↑ ↓ / CLICK', touchKeys: 'SWIPE', action: 'Hop one square (click or drag on desktop); keep holding to keep hopping. Tap to hop the way Mama faces. Ride logs and turtles across the river.', hold: true },
        { keys: 'SPACE / RIGHT-CLICK', touchKeys: 'FLAP', action: 'Hop two squares over whatever is in between — the dashed ring shows where (or click Mama). Recharges in under two seconds.' },
      ],
      tip: 'Every duckling slows your hops and has nowhere safe to wait. Pause on the middle grass to read a wide gap — three is the steady line; five pays 25× if you can keep them.',
    },
    load: () => import('../games/waddle/index.ts'),
  },
  {
    id: 'ballast',
    name: 'BALLAST',
    tagline: 'The stone is where the money is.',
    arrows: '—  (this one needs no arrows)',
    space: 'FLIP gravity',
    accent: '#7cf5c0',
    modes: [
      { id: 'standard', name: 'DESCENT', description: 'Sink. Ride the masonry. Do not touch it.' },
      { id: 'daily', name: 'DAILY', description: "Today's cathedral, the same shaft for everyone." },
    ],
    touchKeys: ['space'],
    actionLabel: 'FLIP',
    briefing: {
      story: 'A diving bell sinking through a drowned cathedral. Gravity pulls you sideways into one wall, and the only thing you can do is choose which wall.',
      goal: 'Sink as deep as you can while riding as close to the masonry as you dare. Deeper down, pointed arches, off-line censers, narrowed naves, lateral undertows and lantern-only abyssal stretches change the pace.',
      ends: 'You touch the stone. That is the only way to lose.',
      scoring: [
        'Every metre banks 1 point, wherever you are.',
        'Flying close to stone banks far more, scaled by how close you are and by your multiplier.',
        'The multiplier climbs only inside the earning band near a wall. The middle of the shaft earns almost nothing.',
        'Glowing votive censers sit off the safe line: wall-alcove censers pay 155 × multiplier (+0.45×), and tight under-spur censers pay 135 × multiplier (+0.4×) for hooking back beneath a spur after clearing its tip.',
        'Flipping resets the multiplier to ×1 — that is what a flip costs.',
      ],
      controls: [
        { keys: 'SPACE / click', touchKeys: 'TAP ANYWHERE', action: 'First press releases the bell from the surface. After that, each press flips which wall gravity pulls you toward — gravity accelerates, so flips take room to bite.' },
      ],
      tip: 'When you flip off a wall, an amber arc around the bell counts down 150ms — tap again before it closes to nudge your line and keep your multiplier.',
    },
    load: () => import('../games/ballast/index.ts'),
  },
]

export function findGame(id: string): GameDefinition | undefined {
  return GAMES.find((game) => game.id === id)
}
