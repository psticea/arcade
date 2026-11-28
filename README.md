# ARCADE

Five arcade cabinets in one page. **Arrow keys and space. Nothing else** — from
the cabinet select all the way through to entering your initials on the high
score table.

The constraint is the point. With the input fixed, the games cannot differentiate
on hardware, so they differentiate on *meaning*: what the arrows do, and what
SPACE does, is different in every cabinet.

| Cabinet | Arrows mean | SPACE | Ancestry |
| --- | --- | --- | --- |
| **COIL** | Steer (or swipe) | PHASE through your own body | Snake |
| **DESCENT** | Rotate · thrust · survey | HARD BURN | Lunar Lander |
| **CLEAVE** | Move · step off the land to draw | SURGE (hold) | Qix |
| **WADDLE** | Hop one square | FLAP two squares over danger | Frogger |
| **BALLAST** | *(unused — this one needs no arrows)* | FLIP gravity | Gravity-flip descent |

**Nothing in this arcade is violent.** There are no enemies, no weapons and
nothing is destroyed. Tension comes from pressure, scarcity and precision —
the same place Super Hexagon, Qix and Frogger get it.

## The games

### COIL — *one more ember, or bank it?*
A snake with a push-your-luck pot, on a portrait board built for a phone. Every
**ember** you eat adds to an unbanked pot — 50, then 100, then 150… up to 300
from the sixth — and makes you faster. A **pearl** banks the whole pot into
your score and cools you back down. Crash and the pot is gone. Embers sit in the
tightest spots on the board (near the walls early, inside your own coils later,
never on the line or wall you are already riding); pearls sit in open ground a
short trip away, and show in gold exactly what eating them would bank.

A riding pot burns on a **fuse** along the top of the board. Each ember relights
it with exactly the time the shortest open path to the next pickup needs, plus a
margin that shrinks as the chain grows. Early in a chain the next ember is a
stroll; deep in one only a clean line gets there, and if your own coils are in
the way the pearl is the right call. Let it burn out and the pot fizzles. The
decision every few seconds is the game: ride the chain, or cash out.

PHASE — half a second of passing through your own body — recharges *only* by
eating an ember, so the safety valve is earned exclusively through risk. The
snake waits for your first swipe or arrow, turns are buffered so a quick
double-turn always lands, and a head that reaches a wall a moment late strains
for a heartbeat before the hit counts, so a late turn can still save you.

Modes: **ENDLESS**, and **SPRINT 60**, where anything still riding at the
whistle is lost — the last seconds are a race to a pearl.

### DESCENT — *no instruments*
A survey drone landing in procedurally generated caverns, lit only by its own
lamp. There is **no numeric readout in the world**: velocity is a vector line
drawn from the hull, the pad under you glows green/amber/red by live approach
quality, fuel is the length of the flame, and a radar-altimeter pip speeds up and
changes pitch as you come down over a pad. Pad worth is the one thing written
down, because choosing a pad is the decision the game turns on.

Each cavern opens on the whole cave with the drone holding station at the top;
it drops on the first fresh press of a control (a finger still down from the last
landing does not count), and a legend under the cave spells out each pad's worth
and how much fuel it returns. In flight the camera follows the drone,
zoomed by altitude and banked only slightly, and SURVEY pulls back to the whole
cave again *and stops time* while held, so planning never costs altitude. Framing fits width *or* height, whichever is tighter, so a portrait
phone sees the full cavern rather than a slit, and the shot stays clear of the
HUD and the thumb controls; the controls' real height is measured, and a pad whose
label would fall behind them gets an edge marker instead.

Steering is rate-controlled: holding ◀/▶ leans the drone and letting go stops the
turn, after which a gyro eases it back to level. The lean is capped, so a held
thumb cannot flip it. The main engine's climb is governed below the roof's breaking
speed, so holding THRUST alone only ever scrapes the roof; a HARD BURN has no limit.

Three pads per cavern, in any order: ×1 wide, ×3 medium, ×8 narrow and sunk in a
chasm between spires. The ×1 is a fuel depot and gives back about twice the fuel
of the ×8, so the right pad depends on the tank and on where you are. Both feet
must be on the deck. A **perfect landing** adds +1 to a permanent run multiplier
applied to every later landing, so one good touchdown compounds for the rest of
the run.

Only hard contact ends a run: hitting anything faster than the safe speed,
touching down on a pad leaning too far, or hard-burning up into the roof. A
slow touch on bare rock just bumps, and you can lift off again. Fuel is the run's
clock — landings return some of it, less the deeper you go, and even a pilot who
lands only on depots runs the tank down within about ten caverns. Run dry and the
engine dies: glide onto a pad and you are refuelled; come to rest anywhere else
and you are stranded. When a run ends, the wreck plays out for a beat before the
score screen.

Modes: **EXPEDITION**, and **DAILY** (everyone flies the same caverns).

### CLEAVE — *draw a line, claim the screen*
Qix, kept simple. The outer ring is land. Step off it and you draw a line through
the open field, moving on your own like a snake — you can steer but not stop.
Reach land again and every pocket without a Qix in it fills with colour. Claim
75% to clear the level.

Lose a life if the Qix touches your unfinished line, if you run into your own
line, or if a Sparx catches you on the land. That is the whole rulebook.

The greed is in the scoring: a cut pays roughly the *square* of its size, so one
bold 20% slice beats ten timid 2% ones. Gems in the field pay when you claim the
cell they sit on, and a Qix fenced into a small enough pocket is captured —
capture the last one and the whole board fills. SURGE (hold SPACE) nearly doubles
your speed from a meter that refills when you let go, for outrunning a Qix to
the coast.

From level 2, Sparx hunt you across the land. They cannot enter the field, so
while you draw they go and wait where you left — come back somewhere else. Level
4 adds a second Qix and level 7 a third.

Modes: **ARCADE**, and **DAILY** (everyone plays the same boards).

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
front can cost most of the family — but never one of Mama's lives. Each break
in the line takes 1,500 off the level's clear bonus, so a careful player's best
line is usually three, not five. A bump on Mama
sends the whole line back. SPACE flaps two squares over whatever is in between — a
dashed ring shows where — and the line follows her footprints, so it skips that
square too.

The board is portrait and built for a phone: one swipe anywhere is one hop (keep
the finger down to keep hopping), tap to hop the way Mama faces, FLAP under the
right thumb. The art is a sunny storybook park with ink outlines — cars with headlight
eyes and grins, grumpy trucks, sleepy turtles that turn orange and sweat before
they dive, and ducklings that wave when Mama comes close.

Modes: **ARCADE**, and **DAILY** (everyone gets the same traffic).

### BALLAST — *the stone is where the money is*
You sink through a drowned cathedral. Sideways gravity pulls you toward one wall;
SPACE flips which. Riding close to the masonry compounds a multiplier, and
flipping resets it — so every second the question is *bank it, or hold one more
beat*. Two flips inside 150 ms count as one, letting you nudge your line without
losing the multiplier, at the cost of a genuinely tight window.

## Running it

```bash
npm install
npm run dev      # http://localhost:5173/arcade/
npm run build    # typecheck + production build
npm test         # 218 tests
```

Deployed to GitHub Pages from `main` (see `.github/workflows/deploy.yml`), which
is why `vite.config.ts` sets `base: '/arcade/'`.

## Touch

The arcade is keyboard-first, but it is fully playable on a phone.

On a coarse pointer the picker swaps its keyboard hints for tappable controls —
mode rows are real buttons and there is an explicit **PLAY** button, rather than
a second tap on the selected cabinet, which nobody could discover. In a game, an
on-screen pad appears: a d-pad, an action button labelled with that game's verb
(SURGE, FLAP, BURN, PHASE), and a pause button. BALLAST needs only one input,
so the whole screen is its tap target.

DESCENT uses a **split** layout instead of a cross: steering under the
left thumb, power under the right. It is sized from where thumbs actually rest
rather than from a grid — the bottom corners are reachable one-handed on a 390 px
phone and the middle of the bottom edge is not — so every control clears 44 px
comfortably and the primary verb is a 120 px target hard in the corner. The big
button is whichever key the game holds most: `↑` for a lander's thrust, SPACE for
a game without one, so a three-verb game still gets a proper primary rather than
leaving the corner empty.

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
  arcade/     the shell: cabinet picker, HUD, pause, game over, initials, scores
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

218 tests. The game rules run as pure simulations in Node; the touch controls and
initials entry run under jsdom.

Beyond the usual unit coverage, several tests exist to catch the failures that
would not show up while playing the game the way it was meant to be played:

- **COIL** — a path-finding bot (which spends PHASE to cut through its own body
  when boxed in) must score on every seed. Policy runs at a human 0.15s reaction
  delay assert that **the best time to bank is in the middle**: banking at about
  1,000 must beat banking after every ember, riding to 4,000, never banking and
  always taking the pearl. A no-decision lap of the border must score under a
  quarter of real play, and greedy chains must lose pots to the fuse or a crash.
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
