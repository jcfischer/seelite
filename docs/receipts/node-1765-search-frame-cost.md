# The docking computer's search no longer holds up a frame

A ship engaged inside the drum round a station rehearses ways out
(`docs/specs/docking.md` §7). One tick of that search could cost several frames.
The search now costs a fraction of a frame and finds the same ways out.

Evidence is in `seelite-looks/1765/`: scripts in `scripts/`, runs and logs in
`data/`, browser records in `browser/`.

## Cause

In the ticks over 10 ms, 97 % of the time at refinery d and 89 % at trade f went into
the sweep against the station.

- **Refinery d.** Its proxy is one list of 9,114 boxes. A box was ruled out only by
  its bounding sphere, so every box whose sphere came near paid for a full distance
  query: 130 a sweep on average in those ticks, and up to about 490.
- **Trade f.** Every sweep walked about 120 primitives, though only a few were close.
  One tick can hold several hundred sweeps.
- **The first search at a station** measured the drum by listing eight corner
  objects for every box, which took 12 ms at refinery d.

## Change

- `src/near-solids.ts` hands the sweep only what the hull can meet in that step.
  It rules out a box by the faces of both boxes, for the whole step. A box that the
  hull plainly overlaps at the start needs no query either, because the sweep
  leaves it untested.
- Each solid has a free way round the ship. A step inside it does not ask about
  that solid at all.
- The narrowed list keeps the order and the reach of the whole one, because the
  sweep sizes its steps by that reach. The answers are the same to the bit.
- The drum is measured without the corner objects. All 42 drums compared equal
  main's to the bit.

Nothing is spread over ticks, so no answer describes a station that has turned
since. The search is still bounded by the flight it rehearses, never by wall clock.

**The older fault.** A rehearsal ended once the ship was out of the drum as it
stood when the search began. It now ends when the ship is out of the drum as it
stands at that moment of the flight.

## Outcomes, run by run against main

Each start was flown by main and by this change, from the same commit. The arms are
those of #1753 and #1768: every form in play, every admitted hull, 120 directions.
"Identical" means the same outcome, time, phase and impact speed.

| Starts | Pairs | Identical | Lost | New hits | Let go, before and after |
|---|---|---|---|---|---|
| At rest, 0.5 to 12 km, step 0.05 s | 115,200 | 115,195 | 0 | 0 | 3,078, 3,078 |
| The same, step 1/60 s | 115,200 | 115,199 | 0 | 0 | 2,975, 2,975 |
| At rest, uneven steps | 76,800 | 76,798 | 0 | 0 | 3,063, 3,063 |
| 0.5 km/s towards the station | 57,600 | 57,594 | 0 | 0 | 768, 768 |
| 1 km/s towards the station | 57,600 | 57,596 | 0 | 0 | 77, 77 |

With the trade carrier of #1769 solid, on scratch copies that join its branch with
main and with this change:

| Starts | Pairs | Identical | Lost | New hits | Let go, before and after |
|---|---|---|---|---|---|
| At rest, step 0.05 s | 64,800 | 64,797 | 0 | 0 | 1,351, 1,351 |
| The same, step 1/60 s | 64,800 | 64,798 | 0 | 0 | 1,234, 1,234 |
| At rest, uneven steps | 43,200 | 43,199 | 0 | 0 | 1,265, 1,265 |
| 0.5 km/s towards the station | 32,400 | 32,394 | 0 | 0 | 558, 558 |
| 1 km/s towards the station | 32,400 | 32,397 | 0 | 0 | 44, 44 |
| At rest, 0.15 to 0.9 km from the carrier | 54,000 | 53,992 | 0 | 0 | 1,171, 1,171 |
| 0.1 km/s towards the carrier | 32,400 | 32,391 | 0 | 0 | 277, 277 |
| 0.5 km/s towards the carrier | 43,200 | 43,192 | 0 | 0 | 858, 858 |
| 1 km/s towards the carrier | 32,400 | 32,391 | 0 | 0 | 344, 344 |

**Three outcomes changed, all from a hit to a dock.** They are the three starts that
#1768 named for the older fault: trade b with the Miner (docks after 89.7 s) and the
Raider (66.7 s), and trade e with the Freighter (73.0 s).

The other runs that are not identical dock too, at another time: at worst 3.1 s later
without the carrier and 7.6 s later with it. They come from the older fault's fix
alone. The twelve affected files without the carrier were flown with only the first
commit, and equal main's byte for byte.

Two later code changes came after these flights: the drum's measurement, whose drums
equal main's to the bit, and small changes to the broad phase for the mutation check.
The first arm was flown again on the final code and gave the same result.

## Cost of a searching tick

Headless at 1/60 s, on an Apple M5 Pro with other load, timed round
`ApproachRoute.leg` for every tick that rehearses. The flights are deterministic, so
each case was flown three times in one process. "Worst" is the slowest tick as the
clock saw it, over the three passes. "Least of three" takes for each tick the least of
its three times, which leaves out most of what the other load adds.

| Case, 720 starts each | Runs that search | Worst, main | Worst, now | Least of three, main | Least of three, now | Runs with a tick over 16.7 ms, main | Now |
|---|---|---|---|---|---|---|---|
| Refinery d, Freighter | 203 | 69.6 ms | 12.0 ms | 50.4 ms | 3.9 ms | 18 to 20 | 0 |
| Trade f, Miner | 434 | 51.0 ms | 14.3 ms | 32.7 ms | 4.9 ms | 65 to 72 | 0 |
| Trade a, Courier | 120 | 15.0 ms | 5.2 ms | 5.1 ms | 1.9 ms | 0 | 0 |
| Shipyard b, Miner | 216 | 29.6 ms | 8.4 ms | 25.3 ms | 7.4 ms | 2 to 3 | 0 |
| Shipyard b, Courier | 210 | 13.0 ms | 3.6 ms | 10.7 ms | 2.0 ms | 0 | 0 |

With the carrier solid, the cases of #1769's receipt. Starts round the carrier are
480, at 0.15, 0.3, 0.5 and 0.9 km:

| Case | Runs that search | Worst, main | Worst, now | Least of three, main | Least of three, now | Runs with a tick over 16.7 ms, main | Now |
|---|---|---|---|---|---|---|---|
| a, Courier, round the station | 232 | 51.5 ms | 4.7 ms | 11.6 ms | 2.5 ms | 0 to 6 | 0 |
| b, Freighter, round the station | 133 | 32.2 ms | 10.9 ms | 13.4 ms | 5.6 ms | 0 to 1 | 0 |
| e, Courier, round the station | 127 | 20.7 ms | 8.7 ms | 7.9 ms | 3.8 ms | 0 to 1 | 0 |
| f, Miner, round the station | 434 | 55.4 ms | 17.6 ms | 47.5 ms | 5.9 ms | 108 to 122 | 0 to 1 |
| a, Courier, round the carrier | 302 | 17.8 ms | 4.9 ms | 11.7 ms | 2.6 ms | 0 to 1 | 0 |
| f, Miner, round the carrier | 362 | 30.2 ms | 12.9 ms | 20.4 ms | 5.3 ms | 6 to 8 | 0 |

**The limit holds in every pass above but one.** Form f with the Miner and the solid
carrier had one tick of 17.6 ms, in the first pass. Two causes of slow ticks remain in
single passes, and the processor time of the tick tells them apart
(`data/cold.log`, `data/cold-both.log`):

- **The first search tick of a process.** In that case it took 18 to 21 ms in eight
  fresh processes out of eight, with 90 to 104 ms of processor time over all threads,
  which points to the engine compiling the code. Without the
  carrier it took 18.1 ms in the one run that listed it, and at refinery d 14.2 ms.
  Main's took 44.3 ms with the carrier. In the running game the first search tick took
  3.5 to 10.5 ms.
- **The machine pausing the process.** Later ticks of up to 43 ms had 1 to 4 ms of
  processor time. Main has such pauses too, and besides them ticks with 40 to 85 ms of
  processor time.

**The final code, on ordinary single passes.** The tables are from the code before those
small changes. On the final code each of the eleven cases was flown once more in a fresh
process, at a load of 13 to 22 (`data/ordinary-passes.log`). Eight of them had ticks
over 16.7 ms by the clock, 58.5 ms the longest. The log lists each case's
six slowest ticks:

- **First ticks.** The first tick at form f without the carrier took 26.7 ms, with 82 ms
  of processor time over all threads.
- **Later ticks.** Those over 16.7 ms by the clock had 8.6 ms of processor time or less,
  so the machine had paused the process. The second tick of one process had 23.2 ms
  over all threads, in 6.7 ms by the clock. The other later ticks listed had 13.6 ms at
  most, in 6.0 ms by the clock.

So on a busy machine the clock alone does not keep to the limit, though the search's own
work does after the first tick.

An earlier series, on a busier machine and before the last code commit, had single ticks
over 16.7 ms in five passes, with 28.9 ms the highest. Each was in one pass of three, and
the least of three was 6.2 ms at most in those cases.

## Frame times in the running game

Main (f176d441) and this change were served side by side and measured in turn, two
rounds each, on the GPU lane at 1280 by 800. Each case flew the twelve starts whose
searches cost main the most. A frame is the time from one flight step to the next. It
is late when it takes over one and a half times the usual frame of about 10.9 ms. The
control is the ship at rest at the same start with the computer off.

| Case | Version | Longest frame while searching | Late frames while searching | Late frames, control | Slowest search tick | Search ticks over 16.7 ms |
|---|---|---|---|---|---|---|
| Refinery d, Freighter | main | 91.8, 83.0 ms | 35 %, 28 % | 14 %, 14 % | 88.4, 78.9 ms | 61, 55 |
| | now | 27.5, 27.4 ms | 16 %, 14 % | 13 %, 15 % | 10.5, 9.5 ms | 0, 0 |
| Trade f, Miner | main | 46.9, 44.4 ms | 31 %, 26 % | 15 %, 14 % | 44.8, 42.3 ms | 39, 32 |
| | now | 27.3, 27.4 ms | 14 %, 17 % | 15 %, 15 % | 21.2, 9.8 ms | 1, 0 |
| Shipyard b, Courier | main | 27.4, 40.4 ms | 14 %, 12 % | 16 %, 14 % | 21.4, 22.7 ms | 5, 3 |
| | now | 27.7, 27.4 ms | 14 %, 13 % | 15 %, 16 % | 6.1, 5.4 ms | 0, 0 |

The control's longest frame was 27.4 ms, so a frame of that length is not the search's.

**One tick of 21.2 ms remains unexplained.** It fell in the first round at trade f. The
frame before it took 44 ms, of which the flight step used 0.3 ms, so something outside
the step was holding up the page then. Whether the same thing slowed the tick was not
measured. The same start flown 40 more times gave 959 searching ticks, 8.0 ms at worst.

## Exceptions to the 16.7 ms limit

The principal accepted two exceptions on 2026-12-31:

- **E1:** the first search tick of a fresh process, up to 27 ms headless. It was
  measured at 18 to 27 ms at form f with the Miner.
- **E2:** the one tick of 21.2 ms in the running game. It is still unexplained.

## Tests

- `tests/near-solids.test.ts`: the narrowed sweep equals the full sweep over random
  solids and motions, and the free way is never longer than the way to a solid. The
  tests count queries and hold no time limit (#1736).
- `tests/near-rehearsal.test.ts`: whole rehearsals at four real stations, flown once with
  the near solids and once with every solid, agree to the bit in the answer and in every
  step. It goes red when the broad phase reaches too short or its free way is too long.
- `tests/near-solids.test.ts` also holds the broad phase to being tight. The changed-line
  mutation check has no survivor over 375 mutants. Mutants that only change the cost are
  excused in the code, each with its reason.
- `tests/approach-route.test.ts` and `tests/exit-rehearsal.test.ts`: a rehearsal goes
  on until the ship is out of the drum as it then stands. Both fail on the old code.
- One fixture in `tests/exit-rehearsal.test.ts` gave the ship an up vector parallel to
  its nose. It is corrected, and the corrected file passes on main's code too.
- `tests/docking-model.test.ts` passes with `DOCKING_MODEL_DEEP=1`.

`Game`, the rehearsal and the harness still fly the same step (#648).

## The budget at other frame rates

Sage suggested capping the search budget at 60 Hz. It is unchanged: the budget is
seconds of rehearsed flight in proportion to the tick, and the rehearsal flies in steps
of the tick's length, so the steps per tick hardly depend on the frame rate.

## Limits

- The figures are from one machine. A slower one was not measured.
- The running game was not measured with the carrier solid, only the headless harness.
- The time limit has no automatic guard, because a wall-clock test is ruled out (#1736).
