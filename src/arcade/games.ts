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
    id: 'coil',
    name: 'COIL',
    tagline: 'The arena turns. Your hands do not.',
    arrows: 'Move (fixed world directions)',
    space: 'PHASE through your tail',
    accent: '#00ff88',
    modes: [
      { id: 'endless', name: 'ENDLESS', description: 'Run until you fold into yourself.' },
      { id: 'sprint', name: 'SPRINT 60', description: 'Sixty seconds. Pure score attack.' },
    ],
    touchKeys: ['left', 'right', 'up', 'down', 'space'],
    actionLabel: 'PHASE',
    briefing: {
      story: 'A snake in a rotating arena. Every five pickups the whole world turns a quarter turn — but your controls never do.',
      goal: 'Eat pickups and grow without hitting a wall or your own tail.',
      ends: 'You hit a wall, or run into your own tail while not phasing. In SPRINT 60 the run also ends when the clock does.',
      scoring: [
        'Safe pickup: 10 points. Hot pickup: 50 points.',
        'Both are multiplied by (1 + combo × 0.5).',
        'A hot pickup adds 1 to your combo. A safe pickup resets it to zero.',
        'Hot pickups spawn in the most enclosed cell on the board — the multiplier deliberately lives where it is most dangerous to go.',
      ],
      controls: [
        { keys: '← → ↑ ↓', touchKeys: 'D-PAD', action: 'Move. Keys map to fixed world directions and never rotate with the arena.' },
        { keys: 'SPACE', touchKeys: 'PHASE', action: 'Phase for 0.5s and pass through your own tail. Two charges maximum; each hot pickup refunds one.' },
      ],
      tip: 'Your combo also makes you faster, so every combo is harder to hold than the last.',
    },
    load: () => import('../games/coil/index.ts'),
  },
  {
    id: 'descent',
    name: 'DESCENT',
    tagline: 'No instruments. The world turns, not you.',
    arrows: '← → rotate · ↑ thrust · ↓ survey',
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
      story: 'A survey drone descending through a chain of caves, lit only by its own lamp. Each landing takes you one cavern deeper, and the roof comes down as you go.',
      goal: 'Land softly and upright on a pad. Every successful landing opens a deeper, tighter cavern.',
      ends: 'You touch down off-pad, too fast or too tilted; you hit the ceiling at speed; or your tanks run dry.',
      scoring: [
        'A landing pays 500 × pad value × run multiplier × softness × (1 + fuel remaining).',
        'Pads are worth ×1, ×3 and ×8. The ×8 sits in a chasm between two spires.',
        'Softness is how slowly you touched down — a gentle landing is worth several times a hard one.',
        'A perfect landing — almost stopped, almost level — permanently adds 1 to your run multiplier.',
      ],
      controls: [
        { keys: '← →', touchKeys: '◀ ▶', action: 'Rotate. There is no damping, so stopping a spin means turning back against it.', hold: true },
        { keys: '↑', touchKeys: 'THRUST', action: 'Main engine. Pushes whichever way the drone is pointing, and burns fuel.', hold: true },
        { keys: 'SPACE', touchKeys: 'BURN', action: 'Hard burn — roughly double thrust for triple the fuel.', hold: true },
        { keys: '↓', touchKeys: 'SURVEY', action: 'Zoom out to see the whole cavern and choose your pad.', hold: true },
      ],
      tip: 'A landing returns fuel in proportion to how well you flew it, and returns less of it the deeper you go. Fuel, not the cave, is what ends the run.',
    },
    load: () => import('../games/descent/index.ts'),
  },
  {
    id: 'cleave',
    name: 'CLEAVE',
    tagline: 'Draw a line. Claim the screen. Do not get cut.',
    arrows: 'Move · leave the land to draw',
    space: 'SURGE (hold)',
    accent: '#00e5ff',
    modes: [
      { id: 'standard', name: 'ARCADE', description: 'Three lives. Claim 75% to clear each level.' },
      { id: 'daily', name: 'DAILY', description: "Today's boards, the same for everyone." },
    ],
    touchKeys: ['left', 'right', 'up', 'down', 'space'],
    actionLabel: 'SURGE',
    briefing: {
      story: 'Your little ship versus a jellyfish made of light. Every line you finish turns open space into land — the classic Qix, kept simple.',
      goal: 'Fly off the edge, draw a line across the field, and get back to the edge. The side without the jellyfish fills in. Claim 75% to clear the level.',
      ends: 'You lose a ship if the jellyfish touches your unfinished line, if you fly into your own line, or if a Sparx catches you on the edge. Three ships; extra ones at 50,000 and every 100,000 after, up to five.',
      scoring: [
        'Bigger cuts pay a bigger multiplier: ×1 under 10% of the board, ×2 from 10%, ×3 from 20%…',
        'Gems: 2,500 each — draw over one or fence it in.',
        'Trap a jellyfish in a small pocket (it starts sweating) to capture it: 15,000. Capture every jellyfish and the whole board fills.',
        'Clearing a level pays a bonus that starts at 20,000 and ticks down while you play — fast clears pay most. Plus 1,000 per percent past 75. Everything is multiplied by the level number.',
      ],
      controls: [
        { keys: '← → ↑ ↓', touchKeys: 'D-PAD', action: 'On the edge and the glowing rails: move along them while held. Press toward the field to start a line — then you keep flying, and arrows steer.', hold: true },
        { keys: 'SPACE', touchKeys: 'SURGE', action: 'Fly much faster while held. Drains the SURGE bar; it refills when you let go.', hold: true },
      ],
      tip: 'From level 2, Sparx run along the edge after you. While you are out drawing they wait where you left — so come back somewhere else.',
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
      story: 'Mama Duck lives in the pond. Her five ducklings are stuck in their nests on the far bank — across a river of rapids and a busy road.',
      goal: 'Hop across and land on nests: each duckling joins a line that follows in your footsteps. Lead them into the pond. Get all five home to clear the level.',
      ends: 'A car or truck bumps Mama, or the rapids sweep her away: she loses a life and the whole line runs back to the nests. If a duckling is caught, it and every duckling behind it run back to their nests — but Mama keeps her life. Three lives; an extra one at 25,000 and again each time your score doubles, up to five.',
      scoring: [
        'Bigger families pay far more: a line of 1, 2, 3, 4 or 5 that makes it into the pond together pays 500, 2,000, 4,500, 8,000 or 12,500.',
        'Only the ducklings that make it count, and a hit breaks the line there — so a long line can lose most of its family at once.',
        'Each duckling you pick up: 100.',
        'Getting everyone home pays a bonus that starts at 10,000 and ticks down while you play. Every duckling that runs back to its nest takes 1,500 off it.',
        'Everything is multiplied by the level number.',
      ],
      controls: [
        { keys: '← → ↑ ↓', touchKeys: 'SWIPE', action: 'Hop one square. Hold a key to keep hopping. On a phone, one swipe is one hop — keep your finger down after a swipe to keep hopping — or tap to hop the way Mama faces. In the river, stand on logs and turtles — they carry you along.', hold: true },
        { keys: 'SPACE', touchKeys: 'FLAP', action: 'Flap two squares the way Mama faces — the dashed ring shows where — sailing over whatever is in between. Your line follows your footprints, so it skips that square too. Recharges in under two seconds.' },
      ],
      tip: 'A family waddles at the pace of its littlest member: every duckling in the line makes each hop slower, and the line has nowhere safe to wait. Every duckling you lose also costs bonus. A line of three is the steady choice; five pays 25× if you can keep them all.',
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
    ],
    touchKeys: ['space'],
    actionLabel: 'FLIP',
    briefing: {
      story: 'A diving bell sinking through a drowned cathedral. Gravity pulls you sideways into one wall, and the only thing you can do is choose which wall.',
      goal: 'Sink as deep as you can while riding as close to the masonry as you dare.',
      ends: 'You touch the stone. That is the only way to lose.',
      scoring: [
        'Every metre banks 1 point, wherever you are.',
        'Flying close to stone banks far more, scaled by how close you are and by your multiplier.',
        'The multiplier climbs only inside the earning band near a wall. The middle of the shaft earns almost nothing.',
        'Flipping resets the multiplier to ×1 — that is what a flip costs.',
      ],
      controls: [
        { keys: 'SPACE / click', touchKeys: 'TAP ANYWHERE', action: 'Flip which wall gravity pulls you toward. Gravity accelerates, so a flip takes time to bite.' },
      ],
      tip: 'Two flips inside about 150ms count as one, so the multiplier survives. It is a tight window, and it lets you adjust your line without paying for it.',
    },
    load: () => import('../games/ballast/index.ts'),
  },
]

export function findGame(id: string): GameDefinition | undefined {
  return GAMES.find((game) => game.id === id)
}
