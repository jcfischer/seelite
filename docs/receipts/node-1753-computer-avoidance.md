# The docking computer flies round the station

The line-up flew one straight line to the corridor entry and avoided nothing. A
pilot who engaged the computer from behind or beside a station was flown into it.
The line-up now goes round the station and the ships staged there. The design is
in `docs/specs/docking.md` §7; this file holds the figures.

## Before and after

Headless, with the harness that flies `Game`'s own computer step. Every form in
play, every hull a berth admits, 120 directions at 0.5, 0.9, 1.4, 2.5, 5 and
12 km. Trade forms d and f were flown with three assembly seeds. Spins were 0.6,
1.8 and 3 rpm, with a still axis and with the fastest orbit's swing. The step was
0.05 s, and the megaship stood in each shipyard. A start counts as inside when
the ship's centre is in a solid or the hull overlaps one. Those are listed
separately. No run timed out.

| Form | Open starts | Docked before | Hit before | Docked now | Hit now | Let go now |
|---|---|---|---|---|---|---|
| Trade a | 5,648 | 5,038 | 610 | 5,578 | 8 | 62 |
| Trade b | 6,343 | 5,281 | 1,062 | 6,291 | 1 | 51 |
| Trade c | 6,295 | 5,479 | 816 | 6,122 | 7 | 166 |
| Trade d | 19,261 | 17,491 | 1,770 | 19,243 | 0 | 18 |
| Trade e | 6,342 | 5,308 | 1,034 | 6,277 | 9 | 56 |
| Trade f | 16,411 | 12,860 | 3,551 | 16,239 | 18 | 154 |
| Shipyard a | 6,367 | 6,091 | 276 | 6,344 | 0 | 23 |
| Shipyard b | 6,286 | 5,894 | 392 | 6,243 | 0 | 43 |
| Shipyard c | 6,396 | 5,948 | 448 | 6,393 | 1 | 2 |
| Refinery a | 5,997 | 5,234 | 763 | 5,986 | 0 | 11 |
| Refinery b | 5,742 | 5,219 | 523 | 5,731 | 0 | 11 |
| Refinery c | 6,013 | 5,498 | 515 | 5,991 | 0 | 22 |
| Refinery d | 6,157 | 5,541 | 616 | 6,126 | 1 | 30 |
| Outpost e | 5,040 | 4,731 | 309 | 5,040 | 0 | 0 |
| All | 108,298 | 95,613 | 12,685 | 107,604 | 45 | 649 |

| Hull | Open starts | Docked before | Hit before | Docked now | Hit now | Let go now |
|---|---|---|---|---|---|---|
| Courier | 12,279 | 11,001 | 1,278 | 12,221 | 3 | 55 |
| Interceptor | 12,185 | 10,969 | 1,216 | 12,119 | 5 | 61 |
| Freighter | 12,179 | 10,538 | 1,641 | 12,083 | 8 | 88 |
| Miner | 11,417 | 9,761 | 1,656 | 11,322 | 6 | 89 |
| Patrol | 12,223 | 11,056 | 1,167 | 12,167 | 3 | 53 |
| Explorer | 11,397 | 9,799 | 1,598 | 11,297 | 2 | 98 |
| Raider | 12,223 | 11,041 | 1,182 | 12,166 | 6 | 51 |
| Tug | 12,175 | 10,642 | 1,533 | 12,087 | 5 | 83 |
| Prospector | 12,220 | 10,806 | 1,414 | 12,142 | 7 | 71 |

**Every run that docked before still docks**, compared run by run at 0.05 s and
again at 1/60 s. Of the runs that docked both times, 72 % take the same time. The
median change is 0 s, the 90th percentile 5 s and the 99th 17 s. The worst is
40 s longer at 0.05 s and 37 s at 1/60 s. The best is 28 s shorter. A typical
dock takes 64 s.

## The hits that remain

In all 45 the ship's centre starts at most 52 m from a solid. 42 start 0.5 km
from the station's centre, and 41 of the 45 are struck within half a second, at
up to 0.15 km/s: a turning part reaches the waiting ship before any way out is
flown. The other four touch later, at 0.016 km/s or less. Three of those are one
Freighter start at Trade f, 1.4 km out and 12 m from a part, flown with three
assembly seeds. At 1/60 s there are 34 hits, all from 0.5 km, of which one comes
later than half a second, at no speed.

A frame rate that varies between 1/120 and 1/30 s adds a few. Of 76,800 runs from
0.5 to 2.5 km, 125 open starts touch something. 8 of those have the centre more
than 50 m clear. The fastest touch later than half a second is 0.10 km/s. The old
code was not flown at that cadence.

The same 45 starts hit before this change, and so do the 34 at 1/60 s. The
principal accepted these 45 hits on 2026-12-30.

## Engaged at speed

The ship heads straight at the station's centre when the computer is engaged, at
0.5 km/s from 1.4, 2.5 and 5 km and at 1 km/s from 2.5, 5 and 12 km. Everything
else is as above, with the old code flown from the same starts.

| Speed | Open starts | Docked before | Hit before | Docked now | Hit now | Let go now |
|---|---|---|---|---|---|---|
| 0.5 km/s | 57,176 | 51,345 | 5,831 | 56,461 | 48 | 667 |
| 1 km/s | 57,546 | 54,173 | 3,373 | 57,482 | 0 | 64 |

Every run that docked before still docks. The 48 hits come within 0.25 s, and all
of them hit before too. A first build held its thrust while the ship coasted in
among the parts, and lost 36 runs that used to dock. The computer now tries the
old line-up's own curve at once when the ship's course would coast into the drum.
A ship let go at speed is still moving, and the pilot has to stop it: the longest
of these took 12 s to be let go.

## Starts inside or against a solid

Of 6,902, 614 docked before and 6,288 hit. Now 4,224 dock, 2,429 are let go and
249 hit something else on the way or are struck. What the ship already overlaps
does not stop it from leaving, as in ordinary flight. Trade b, c and e account
for 195 of the 249.

## Letting go

The glass reads "AUTOPILOT OFF · no clear way out · fly clear first". Of the 649
open starts let go from rest, the furthest has its centre 202 m from a solid. The
computer decides after 0.5 s at the median and 2.3 s at most, and gives no thrust
while it looks.

## Cost

Measured with `performance.now()` around the route, five form and hull pairs at a
1/60 s step, on an Apple M5 Pro with some other load.

| Tick | Median | 99th percentile | Worst |
|---|---|---|---|
| Outside the drum, or on a chosen way | 0.0003 ms | 0.002 ms | |
| Looking for a way out, or checking a tight one again, by pair | 0.5 to 3.5 ms | 4 to 22 ms | 78 ms |

**A search can drop frames.** A second run of the same five pairs counted what one
approach pays, over 720 starts at rest each, inside starts included. The two runs
found 63 ms and 78 ms for the worst tick, so neither is a ceiling. At 60 Hz, 78 ms
is more than four frames.

| Pair | Approaches that rehearse | Rehearsing ticks in those, median / most | Approaches with a tick over 16.7 ms | Most such ticks in one | Worst tick |
|---|---|---|---|---|---|
| Refinery d, Freighter | 203 | 25 / 77 | 21 | 27 | 78 ms |
| Trade f, Miner | 434 | 33 / 102 | 64 | 19 | 41 ms |
| Trade a, Courier | 120 | 17 / 65 | 0 | 0 | 16 ms |
| Shipyard b, Miner | 216 | 32 / 84 | 1 | 1 | 20 ms |
| Shipyard b, Courier | 210 | 13 / 63 | 0 | 0 | 11 ms |

Frame times during a search were not measured in the running game. A follow-up node
takes the slow ticks.

A search is bounded by the flight it rehearses and not by wall clock, so at one
frame rate it finds the same way on any machine. One rehearsal always finishes in
the tick that starts it: spread over several, it would describe a station that has turned since.

## In the running game

Seed 47, Courier, on the GPU, engaged from behind each station: Shipyard a, b and
c at 2.2 km with the megaship berthed, Trade c at 2.5 km and Refinery a at 2 km.
All five docked in 71 to 77 s with no impact. From a start among the girders of
Shipyard b the computer let go after 0.8 s with the ship at rest, and the glass
showed the text above. Captures are in `seelite-looks/1753/browser/`.

## What was tried and rejected

- **A sphere round the station.** At Trade f the corridor entry lies close to it
  or inside it.
- **Waypoints written by hand.** They go stale when a station's geometry changes.
- **Thrusting while the nose still turns.** The curve then depends on the frame
  rate, and a rehearsal no longer predicts it. Only the old line-up's own curve is
  flown so, because runs that dock today depend on it.
- **The whole search in one tick.** It froze a frame for up to 2.8 s.

## Not covered

- Moving Traffic is not avoided.
- A trade carrier made solid with the draft shape from node #1712 was flown round
  at all six trade forms: 3,238 of 3,240 runs docked and two were let go, with
  the Courier, Freighter and Miner from 2.5 km out. It stays display-only here.
- Engaging at speed was measured only for a course straight at the station's
  centre.
- The cost was not measured on a slower machine.

## What the test samples

`tests/computer-avoidance.test.ts` flies 48 directions per form, one hull and one
distance each, from 0.9 to 12 km and at 0.6 or 3 rpm. It repeats those at 0.9 and
1.4 km at a varying frame rate, and flies every admitted hull from behind the
megaship. It also engages at 1 km/s from 5 and 12 km, and flies five of the runs
that the first build lost at speed. It has no time limit of its own. The route, the
rehearsal and the computer's step have unit tests in `approach-route`,
`exit-rehearsal`, `docking-computer-route` and `station-obstacles`.
