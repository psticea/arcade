# ARCADE

Four arcade cabinets in one page. **Arrow keys and space. Nothing else** — from
the cabinet select all the way through to entering your initials on the high
score table.

The constraint is the point. With the input fixed, the games cannot differentiate
on hardware, so they differentiate on *meaning*: what the arrows do, and what
SPACE does, is different in every cabinet.

| Cabinet | Arrows mean | SPACE | Ancestry |
| --- | --- | --- | --- |
| **DESCENT** | Tilt · thrust | *(unused)* | Lunar Lander |
| **CLEAVE** | Move · step off the land to draw | SURGE (hold) | Qix |
| **WADDLE** | Hop one square | FLAP two squares over danger | Frogger |
| **BALLAST** | *(unused — this one needs no arrows)* | FLIP gravity | Gravity-flip descent |

**Nothing in this arcade is violent.** There are no enemies, no weapons and
nothing is destroyed. Tension comes from pressure, scarcity and precision —
the same place Super Hexagon, Qix and Frogger get it.

## The games

### DESCENT — *no instruments*
An expedition survey drone landing in procedurally generated subterranean biomes
(Sunlit Grotto, Crystal Vault, Sunken Cistern, Glow Hollow and Magma Rift), lit
by its own lamp and biome atmosphere. There is **no numeric readout in the world**:
velocity is a vector line drawn from the hull (shifting from dotted to solid
double-chevron above safe speed), the pad under you signals live approach quality
by colour *and* shape (solid + chevrons when good, dashed when fair, hazard
stripes and warning strobes when too fast or tilted), fuel is the length of the
flame, and a radar-altimeter pip speeds up and changes pitch as you come down
over a pad. Pad worth is the one thing written down, because choosing a pad is
the decision the game turns on.

Each cavern opens on the whole cave with the drone holding station at the top;
it drops on the first fresh press of a control (keyboard, touch, or desktop
click-and-drag to thrust and steer), and a legend under
the cave spells out each pad's worth and live fuel supply for *this* cavern.
Caverns 1–4 ease pilots in progressively — Cavern 1 opens directly above an
extra-wide ×1 depot in the Sunlit Grotto, Cavern 2 nudges the drop just past
the depot edge so gentle steering is needed, and Caverns 3–4 gradually tighten
tolerances and air cushion without a sudden cliff. From Cavern 2 onward, depot
supply varies per cavern (full 3-pip depot, half 2-pip depot, or dry 1-pip
depot with the 3-pip fuel cache shifted to the ×3 outpost) and consecutive
depot visits return diminishing fuel — so the best pad always depends on
reading *this* cave and your tank, never a rote pattern. Deeper caverns also
introduce tapered thermal updraft plumes for free lift and floating survey
cores (+900 × run mult, +10 fuel). In flight the camera follows the drone,
zoomed by altitude and banked only slightly; the hold at the top of each cave
is the moment to read the whole cave and plan.

Steering is rate-controlled: holding ◀/▶ leans the drone and letting go stops the
turn, after which a gyro eases it back to level. The lean is capped, so a held
thumb cannot flip it. The main engine's climb is governed below the roof's breaking
speed, so holding THRUST only ever scrapes the roof. There is one engine and one
way to use it: THRUST. An earlier HARD BURN and a time-stopping SURVEY were cut —
they were two more buttons for jobs THRUST and the opening hold already do.

Three pads per cavern, in any order: ×1 wide, ×3 medium, ×8 narrow and sunk in a
chasm between spires. The ×1 is a fuel depot and gives back about twice the fuel
of the ×8, so the right pad depends on the tank and on where you are. Both feet
must be on the deck. A **perfect landing** adds +1 to a permanent run bonus
applied to every later landing, so one good touchdown compounds for the rest of
the run.

Only hard contact wrecks the drone: hitting anything faster than the safe speed,
or touching down on a pad leaning too far. A
slow touch on bare rock just bumps, and you can lift off again. Each run carries
**one spare drone**: after the first wreck, while fuel remains, a spare is lowered
into the same cave with the score, fuel and bonus intact, so one misjudged drop
teaches braking instead of ending the run. Fuel is the run's
clock — landings return some of it, less the deeper you go, and even a pilot who
lands only on depots runs the tank down within about ten caverns. Run dry and the
engine dies: glide onto a pad and you are refuelled; come to rest anywhere else
and you are stranded. When a run ends, the wreck plays out for a beat before the
score screen.

Every touchdown prints a card with two meters — SPEED and LEVEL — marking where
the landing fell against the green PERFECT zone and the pad's safe limit, so a
firm landing shows exactly how much slower would have counted. In the first
caves a ring around THRUST says TAP while the drone waits, and HOLD when it is
falling too fast with the engine off.

The look is the poster's: each biome has a printed backdrop plate (layered
paper-cut ledges, grain, beams from the roof) behind the procedural rock, and
every readout, pad tag, legend card and thumb button is a cream paper tag with
condensed ink type and a hard offset shadow, under a fine paper grain.

Modes: **EXPEDITION**, and **DAILY** (everyone flies the same caverns).

### CLEAVE — *sail out, claim the lagoon*
Qix in a sunlit coral lagoon, built portrait-first for a phone. Each reef is
shaped by pre-claimed coral headlands, twin capes, shoals, or jetties that vary
by seed and reef number, giving every board its own bays to bridge. Swipe or
step off the shore and your little skiff casts a buoy rope across open water,
moving on its own like a snake — you steer but cannot stop. Reach shore or a
coral headland again and every open pocket without a jellyfish fills with sand.
Claim 75% of the open water to clear the reef.

Lose a boat if a jellyfish snips your unfinished line, if you cross your own
line, or if a reef crab catches you on the sandbar. Long exposed lines make the
jellyfish lock on and steer toward your rope (capped strictly below boat speed
so medium boxes stay viable on later reefs, while turn agility and jelly count
escalate), and a live golden cut preview plus a top-layer red `×` self-cross
warning let you read the geometry as you steer.

Deliberate, tidy cuts win the score: size tiers climb from ×1 up to a capped
×2.4 (with diminishing return past 24%), and clean cuts of 4.5%+ with three
turns or fewer earn a +20% bonus and chain a streak multiplier up to ×2.75
(reset on death). Pearls pay when you claim their water, close-call escapes pay
a bonus, and cornering a jellyfish into a small pocket (it sweats in panic)
captures it — capture the last one and the whole lagoon fills. A brief card
between reefs reports your best cut and chain, and the end card gives one tip:
your most repeated mistake (close launches, long unsurg'd sweeps, self-crosses,
or shore crabs) or, once you are clearing reefs, your next goal. SURGE (hold SPACE or the bottom-right thumb
button) boosts speed by 70% to beat a chasing jellyfish back to shore.

From reef 2, snappy reef crabs patrol the shore and boardwalks and wait where
you launched — so land somewhere else. Reef 4 adds a second jellyfish and reef
7 a third.

Modes: **ARCADE**, and **DAILY** (everyone plays the same lagoons).

### WADDLE — *bring the ducklings home*
Frogger, with a family. Mama Duck lives in the pond at the bottom; her five
ducklings wait in nests on the far bank, across a river of rapids and a busy
road. Hop over and land on a nest: that duckling joins a line that follows in
Mama's exact footsteps. Lead the line back and it waddles into the pond after
her. Cars and trucks bump Mama; in the river only logs and turtles hold her up,
and some turtles dive.

The gamble is the length of the line. A family that makes it home together pays
the *square* of its size — one, four, nine, sixteen or twenty-five times — but
the family waddles at the pace of its littlest member (every duckling slows each
hop), and every duckling is one more square of line still standing in the road or
riding the river behind Mama, with nowhere safe to wait. A caught duckling runs
back to its nest and everyone behind it panics and follows, so a hit near the
front can cost most of the family — but never one of Mama's lives. Each break in the line takes 1,750 off the level's clear bonus, so a careful
player's best line is usually three, not five. A bump on Mama
sends the whole line back. SPACE flaps two squares over whatever is in between — a
dashed ring shows where — and the line follows her footprints, so it skips that
square too.

The board is portrait and built for a phone: one swipe anywhere is one hop (keep
the finger down to keep hopping), tap to hop the way Mama faces, FLAP under the
right thumb; on desktop, arrows or clicking/dragging the board hop and SPACE or
right-clicking flaps. Traffic flow and lane mix vary between runs, and from
level 5 the park rotates distinct illustrated conditions (Autumn Rush, Rainy
Tide, Dusk Current, and Twilight Express from level 8). The art is a sunny
storybook park with ink outlines — cars with headlight eyes and grins, grumpy
trucks, sleepy turtles that turn orange and sweat before they dive, and
ducklings that wave when Mama comes close.

Modes: **ARCADE**, and **DAILY** (everyone gets the same traffic).

### BALLAST — *the stone is where the money is*
You sink through a drowned cathedral. Each run holds at the surface until your
first tap, click, or SPACE press, then opens gently (short spurs and light pull
for the first ~245 m) before sideways gravity and corbel spurs ramp to full
strength by 480 m. Sideways gravity pulls you toward one wall; SPACE, click, or
tapping anywhere flips which. Riding close to the masonry compounds a
multiplier, and flipping resets it — so every second the question is *bank it,
or hold one more beat*. Two flips inside 150 ms count as one, telegraphed by a
closing amber arc around the bell, letting you nudge your line without losing
the multiplier. Deeper down, narrow pointed arches, off-line votive censers
(wall-alcove detours or high-payout pockets tucked beneath a spur's lower arch),
and deep-shaft chapters in a shuffled order per run (narrowing Choir naves,
strong lateral undertow currents, and lantern-only abyssal stretches) shift the
rhythm. On impact, the deterministic sim replays the last second to find the
latest flip that would have cleared, drawing the counterfactual safe arc during
the epitaph beat and reporting actionable timing in the recap.

Modes: **DESCENT**, and **DAILY** (everyone descends the same cathedral).

## Running it

```bash
npm install
npm run dev      # http://localhost:5173/arcade/
npm run build    # typecheck + production build
npm test         # 227 tests
```

Deployed to GitHub Pages from `main` (see `.github/workflows/deploy.yml`), which
is why `vite.config.ts` sets `base: '/arcade/'`.

## Touch

The arcade is keyboard-first, but it is fully playable on a phone.

On a coarse pointer the lobby hides its keyboard hints. Every print on the wall
is a real button that opens it, modes are tappable, and there is an explicit
**PLAY** button rather than a second tap on the selected game, which nobody
could discover. In a game, an
on-screen pad appears: a d-pad, an action button labelled with that game's verb
(SURGE, FLAP), and a pause button. BALLAST needs only one input,
so the whole screen is its tap target.

DESCENT uses a **split** layout instead of a cross: steering under the
left thumb, power under the right. It is sized from where thumbs actually rest
rather than from a grid — the bottom corners are reachable one-handed on a 390 px
phone and the middle of the bottom edge is not — so every control clears 44 px
comfortably and the primary verb is the largest target, hard in the corner. The big
button is whichever key the game holds most: `↑` for a lander's thrust, SPACE for
a game without one.

In DESCENT the chrome is deliberately quiet, because the cave is the game: three
translucent discs of one family (◀ ▶ and an 88 px THRUST) and a single slim paper
strip across the top — score, a full-width fuel bar and the cave number, with the
bonus and spare appearing only when they matter. A held button shows it is held
from a `data-held` marker rather than `:active`, which sticks on some phones.

The pad works by dispatching the same keyboard events a physical key would, so
the games, the pause handler, the menus and the initials entry need no touch
handling of their own — there is one input path, not two. Buttons hold their key
while a finger is down, so thrust, hops and surge behave exactly
as they do on a keyboard, and a finger lifted outside a button still releases it.

Games that show a cross pad shrink their canvas above it, so no playfield or
readout ever sits underneath the controls. The split layout tucks into the
corners instead and can overlay a full-height canvas.

## How it is built

```
src/
  arcade/     the shell: print-wall lobby, briefing, HUD, pause, game over, initials, scores
  assets/art/ one screen-print key-art poster per game (lobby + briefing)
  games/      one folder per cabinet, each exporting a GameModule
  lib/        prng · loop · input · juice · neon · audio · math · emitter
```

Each game exports a `GameModule` with `mount(canvas, options)` returning
`{ pause, resume, destroy, on }`. Games never import one another, and every game
is behind a dynamic import, so a cabinet's code only downloads when you choose to
play it — the shell itself is a few kilobytes.

**Simulation is pure and separate from rendering.** Every game's `simulation.ts`
is `step(state, input, dt, rng) → events` with no DOM and no canvas, which is what
makes the whole thing testable in Node.

Shared foundations, all decided by measurement rather than taste:

- **Fixed timestep** at 1/120 s with an accumulator and a 250 ms clamp, so a
  backgrounded tab cannot fast-forward a run.
- **Seeded randomness** everywhere (`sfc32` seeded via `splitmix32`) — no bare
  `Math.random()` in any simulation. Runs are reproducible, which is what makes
  the daily seed and the deterministic tests possible.
- **Input** reads `event.code`, clears on blur, and prefers a key that was *just
  pressed* over one merely held so a quick tap is never dropped between two
  simulation steps. Auto-repeat is used rather than discarded: a repeat is not a
  new press, but it is the only evidence a game gets that a key is down when it
  mounts mid-hold — dropping repeats meant holding SPACE through "SPACE to start"
  left the key unregistered until you released it, which is exactly wrong for the
  two cabinets whose main verb is a held SPACE.
- **Game feel** from one shared module: trauma-squared screen shake (decay 6/s,
  max 16 px), hitstop of 50/100/167 ms, and pooled particles.
- **Neon** is layered strokes with additive compositing. `shadowBlur` is blurred
  in software and would destroy the frame budget.
- **Audio** is entirely synthesized at runtime — there are no audio files. The
  `AudioContext` is created lazily on the first key press, so the first run has
  sound just like every later one.
- **Scores** live in `localStorage`, per game and per mode. Nothing leaves the
  device.

## Tests

227 tests. The game rules run as pure simulations in Node; the touch controls and
initials entry run under jsdom.

Beyond the usual unit coverage, several tests exist to catch the failures that
would not show up while playing the game the way it was meant to be played:

- **DESCENT** — a PD autopilot must land on at least 9 of 12 seeds, which is what
  proves the flight model is actually flyable rather than merely coherent; given
  the same spread of aiming errors it must land the wide pad more often than the
  ×8; holding THRUST and never letting go must scrape the roof, never break on it;
  and a capable pilot landing only on the ×1 depot must still run its tank down and
  score well under one that picks pads by position and fuel.
- **WADDLE** — a lookahead bot must get all five ducklings home on level 1 on at
  least 14 of 20 seeds; every generated lane gap, including the one across the
  wrap, must stay inside its bounds; and a careful lookahead bot asserts that
  **no family size dominates** — over a 150-second session a line of three
  outscores both two and five, because the full line breaks far more often and
  every break costs clear bonus (even below the bonus floor). Gesture tests pin
  the phone controls: a flick of any length is one hop, a short swipe or a flick
  whose movement arrives only on release hops that way (never forward), a thumb
  curling at the end of a flick adds nothing, a brief pause before lifting never
  repeats, and only a deliberate hold does.
- **BALLAST** — headless policy runs assert that **no strategy dominates**: sitting
  in the safe centre scores almost nothing, micro-flipping loses to a committed
  line, spamming the double-flip loses to using it sparingly, and both the
  recklessly tight line and the timid wide line lose to a balanced one.
- **CLEAVE** — a cautious strip-cutting bot must clear level 1 on at least 14
  of 20 seeds, which proves the first board is winnable by plain careful play;
  the fill, capture, gem and life-loss rules are each pinned by a hand-built
  scenario.

## Known deviations

Two problems in the original BALLAST brief could not be implemented as written,
and were resolved rather than papered over:

1. **The brief's two playstyles could not score comparably.** It promised that a
   cautious "metronome" and a greedy "diver" would land in the same score band,
   while also requiring centre play to score near-zero. Both cannot hold when
   score is only `metre × multiplier`. Depth is therefore banked at a flat rate
   *plus* a proximity-scaled bonus, and the multiplier has diminishing returns
   above ×8. Simulation confirms the result is an **interior optimum** — neither
   extreme wins — rather than the two symmetric styles the brief predicted.

2. **The brief never specified where gaps sit relative to the walls**, which is
   the single thing the whole loop depends on. Here the earning band is a ribbon
   just inside each wall, and obstacles are teeth growing out of the walls that
   reach *past the centre line*. Riding the stone is therefore exactly what puts
   you in danger, and the middle of the shaft is never a free ride. Teeth
   alternate walls, no wall may run clear for more than two in a row, and a test
   asserts every gap is reachable from the previous one given sink speed and
   lateral acceleration.

The arcade is also **desktop keyboard-first** in its design, rather than the
mobile-first framing of the BALLAST brief — it shares a cabinet with four
keyboard games. Touch is fully supported (see above), but the games were tuned
for a keyboard.
