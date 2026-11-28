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
    tagline: 'One more ember, or bank it?',
    arrows: 'Steer the snake',
    space: 'PHASE through your tail',
    accent: '#f3d27a',
    modes: [
      { id: 'endless', name: 'ENDLESS', description: 'Bank as much as you can before you bite.' },
      { id: 'sprint', name: 'SPRINT 60', description: 'Sixty seconds. Anything unbanked at the whistle is lost.' },
    ],
    touchKeys: ['left', 'right', 'up', 'down', 'space'],
    actionLabel: 'PHASE',
    touchLayout: 'swipe',
    briefing: {
      story: 'A jade snake on a lacquered board, hungry for embers. Embers make it hot, fast and rich — until it is not.',
      goal: 'Eat embers to build a pot, then eat a pearl to bank it before the fuse burns out or you crash.',
      ends: 'You hit the wall or bite your own body (unless phasing). In SPRINT 60 the run also ends when the clock does.',
      scoring: [
        'Each ember in a row adds more to the pot: 50, 100, 150… up to 300 each from the sixth on.',
        'A pearl banks the whole pot into your score, plus 10, and resets the chain.',
        'While a pot rides, a fuse burns along the top of the board. Each ember relights it with just enough time to reach the next pickup, plus a margin that shrinks the longer the chain. If it burns out, the pot fizzles.',
        'Crash, or let the clock run out in SPRINT 60, and the pot is lost. Only banked points count.',
        'Each ember also makes you faster (up to double speed) and grows you by 2. A pearl grows you by 1 and slows you back down.',
      ],
      controls: [
        { keys: '← → ↑ ↓', touchKeys: 'SWIPE', action: 'Turn. The snake waits for your first move. Turns queue up, so a quick double-turn always lands.' },
        { keys: 'SPACE', touchKeys: 'PHASE', action: 'Pass through your own body for 0.5s. Two charges at most; every ember refunds one.' },
      ],
      tip: 'Deep in a chain the fuse only allows a clean line. If your own coils are between you and the ember, take the pearl.',
    },
    load: () => import('../games/coil/index.ts'),
  },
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
      story: 'A survey drone descending through a chain of caves, lit only by its own lamp. Each landing takes you one cavern deeper, and the roof comes down as you go.',
      goal: 'Pick a pad, then land on it softly and upright, both feet on the deck. Every landing opens a deeper, tighter cavern.',
      ends: 'You hit rock or a pad faster than the safe speed, touch down on a pad leaning too far, hard-burn up into the roof, or run dry and come to rest anywhere but a pad.',
      scoring: [
        'A landing pays 500 × pad value × run multiplier × softness × (1 + fuel remaining).',
        'Pads are worth ×1, ×3 and ×8. The ×8 sits in a chasm between two spires; the ×1 is a fuel depot and gives back about twice the fuel the ×8 does.',
        'Softness is how slowly you touched down — a gentle landing is worth several times a hard one.',
        'A perfect landing — almost stopped, almost level — permanently adds 1 to your run multiplier.',
      ],
      controls: [
        { keys: '← →', touchKeys: '◀ ▶', action: 'Lean the drone while held. Let go and a gyro levels it again.', hold: true },
        { keys: '↑', touchKeys: 'THRUST', action: 'Main engine. Pushes whichever way the drone is pointing, and burns fuel. Its climb is governed, so it alone can only scrape the roof.', hold: true },
        { keys: 'SPACE', touchKeys: 'BURN', action: 'Hard burn — roughly double thrust for triple the fuel, with no climb limit.', hold: true },
        { keys: '↓', touchKeys: 'SURVEY', action: 'Pull back to see the whole cavern and every pad. Time stops while you look.', hold: true },
      ],
      tip: 'Each cavern waits for your first touch. A slow bump on bare rock is harmless. Landings refuel you — less the deeper you go — and a dry tank can still glide onto a pad to refuel.',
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
    tagline: 'Bring the ducklings home. Carry three if you dare.',
    arrows: 'Hop one square',
    space: 'FLAP over danger',
    accent: '#ffd84a',
    modes: [
      { id: 'standard', name: 'ARCADE', description: 'Three lives. Get all six ducklings home.' },
      { id: 'daily', name: 'DAILY', description: "Today's traffic, the same for everyone." },
    ],
    touchKeys: ['left', 'right', 'up', 'down', 'space'],
    actionLabel: 'FLAP',
    briefing: {
      story: 'Mama Duck lives in the pond. Her six ducklings are stuck in their nests on the far bank — across a busy road and a river of rapids.',
      goal: 'Hop across, pick up ducklings from their nests, and bring them back to the pond. Get all six home to clear the level.',
      ends: 'A car or truck bumps you, or the rapids sweep you away: you lose a life, and any ducklings you were carrying run back to their nests. Three lives; extra ones at 20,000 and every 40,000 after, up to five.',
      scoring: [
        'Bigger families pay far more: bringing home 1, 2 or 3 ducklings at once pays 500, 2,000 or 4,500.',
        'Each duckling you pick up: 100.',
        'Getting everyone home pays a bonus that starts at 10,000 and ticks down while you play.',
        'Everything is multiplied by the level number.',
      ],
      controls: [
        { keys: '← → ↑ ↓', touchKeys: 'D-PAD', action: 'Hop one square. Hold to keep hopping. In the river, stand on logs and turtles — they carry you along.', hold: true },
        { keys: 'SPACE', touchKeys: 'FLAP', action: 'Flap two squares in the direction you are facing, sailing over whatever is in between. Recharges in under two seconds.' },
      ],
      tip: 'Every duckling on your back makes your hops a little slower. Three at once pays nine times one — if you can get them across.',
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
