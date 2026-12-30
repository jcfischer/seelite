# The trade carrier staged at trade stations is solid

A Bastion is parked at a trade station for half of every ten minutes. Until now
it was a picture. A pilot who flies into it now gets the megaship's impact (node
#1712), by the same damage law and with the same rules for a ship caught inside.

Evidence is in `seelite-looks/1768/`: scripts in `scripts/`, figures in `data/`,
browser captures in `browser/`.

## Shape

`src/staged-hulls.ts` holds the boxes in the ship's own frame: 109 for the
Bastion, and 114 while the Lance on its deck is drawn.

| Largest gap on the drawn hull, sampled at 1.5 m | Without the Lance |
|---|---|
| Drawn part standing outside the shape | 4.6 m |
| Surface of the shape standing in empty space | 8.6 m |

The unit test samples more coarsely and holds 4.1 m and 7.9 m with the Lance.
The megaship reads 5.7 m and 9.6 m in the same test.

The shape exists only while the finished model is drawn, and follows its pose. The
Lance appears only near the player, after the carrier, so a change of shape also
leaves the whole hull untested until a ship caught in it has left.

## Docking computer

399,600 pairs of runs: six trade forms, nine admitted hulls, forms d and f with
three assembly seeds, each start flown with and without the carrier. "Open" means
that the ship starts outside every solid and touches nothing.

| Starts | Pairs | Lost | Lost, open | Open: let go | Open: hit the carrier | Open: failed entry | Won |
|---|---|---|---|---|---|---|---|
| At rest, 0.5 to 12 km, step 0.05 s | 64,800 | 14 | 1 | 1 | 0 | 0 | 13 |
| The same, step 1/60 s | 64,800 | 10 | 1 | 1 | 0 | 0 | 7 |
| At rest, uneven steps | 43,200 | 33 | 6 | 3 | 0 | 3 | 26 |
| 0.5 km/s towards the station | 32,400 | 27 | 11 | 3 | 8 | 0 | 69 |
| 1 km/s towards the station | 32,400 | 5 | 5 | 5 | 0 | 0 | 15 |
| At rest, 0.15 to 0.9 km from the carrier | 54,000 | 1,175 | 206 | 202 | 3 | 1 | 0 |
| 0.1 km/s towards the carrier, from 0.3 to 0.9 km | 32,400 | 247 | 247 | 244 | 3 | 0 | 0 |
| 0.5 km/s towards the carrier, from 0.5 to 2.5 km | 43,200 | 623 | 623 | 623 | 0 | 0 | 8 |
| 1 km/s towards the carrier, from 1.5 to 5 km | 32,400 | 75 | 75 | 74 | 0 | 1 | 19 |

"Lost" docks without the carrier and not with it. "Won" is the reverse. "Let go"
means that the computer finds no way out and hands the ship back. Of the 2,209 lost
runs, 2,109 are let go, 95 hit something and 5 fail at the entrance. All are in
`data/lost-runs.tsv`, each with its start, outcome and cause.

**The criterion "no open start hits the carrier" is not met.** One more open start
(form a, 0.5 km/s) hits it that was let go before. The open hits are of three kinds:

- **Too late to stop (9).** Form a, every hull, one direction: the ship starts
  54 m from the carrier, already flying at it at 0.5 km/s. It hits after 0.1 s.
- **Turning beside the hull (3).** Form f, raider, one start under three seeds.
  The ship starts at rest with its centre 30 m from the hull and touches it at
  5 m/s after 0.07 s.
- **A fault in the search for a way out (3).** Form b with miner and raider, form e
  with freighter. The ship stops beside the carrier, then flies into it at 0.27
  to 0.40 km/s. `src/approach-route.ts` rehearses an exit until the ship is
  out of the station's drum, but judges "out" by where the station stood when the
  search began. The station swings on its orbit, so a ship hovering just inside
  the drum's edge counts as out before it has moved, and the exit is accepted
  untested. The fault is older than this node. With the drum judged at the
  rehearsed moment, in a scratch copy, all three dock, and no other outcome changes
  in the 86,400 runs of the two slow rows beside the carrier. The patch is
  `scripts/frame-fix-experiment.ts`. It is not in this change, because
  that file belongs to #1765.

Five open runs reach the entrance and fail a check there, at form d with a Courier
(three seeds), form b with a tug, and one at 1 km/s. The first two were flown again
with the start moved by 1 cm to 10 m, and docked every time.

Causes of the lost runs: the carrier stands in the way in 2,147. In 62 the ship is
far from it, but the carrier widens the drum inside which an exit must be rehearsed
(form a from 0.62 to 1.40 km, form f from 3.24 to 4.43 km). A test with specks at
the drum's edge instead of a carrier told the two apart.

When the carrier appears during the flight:
32,400 runs from 1.4 to 5 km had no open hit. Of 32,400 from 0.3 to 0.9 km of the
carrier, 29 open runs hit it, all within 0.13 s of its appearance.

Time to dock, where both runs dock: median change 0 s; 99 of 100 change by less than
12 s; the worst is 28 s slower.

The corridor, the lines from the Traffic holds, the launch path and a held launch
are clear of the carrier at every trade form. Tests hold all four.

## Cost

One tick of the player's flight, headless, median:

| Distance from the carrier | With it | Without |
|---|---|---|
| 0.12 km | 0.036 to 0.054 ms | 0.005 to 0.012 ms |
| 0.4 km | 0.006 to 0.011 ms | 0.005 to 0.010 ms |
| 1 and 3 km | 0.006 to 0.007 ms | 0.005 to 0.006 ms |

The docking computer's search, headless at 1/60 s, for #1765:

| Starts | Runs that search, without → with | Median searching tick | Runs with a tick over 16.7 ms | Worst tick |
|---|---|---|---|---|
| a, Courier, round the station | 120 → 232 of 720 | 1.5 → 1.6 ms | 1 → 1 | 21.5 → 20.0 ms |
| b, freighter, round the station | 72 → 133 of 720 | 2.1 → 1.4 ms | 1 → 1 | 18.7 → 27.0 ms |
| e, Courier, round the station | 104 → 127 of 720 | 1.2 → 1.1 ms | 0 → 1 | 13.8 → 18.1 ms |
| f, miner, round the station | 434 → 434 of 720 | 3.7 → 5.3 ms | 60 → 119 | 54.0 → 59.1 ms |
| a, Courier, round the carrier | 10 → 288 of 480 | 0.8 → 0.7 ms | 0 → 0 | 4.6 → 15.0 ms |
| f, miner, round the carrier | 7 → 352 of 480 | 0.3 → 1.7 ms | 0 → 2 | 3.3 → 21.4 ms |

**The search stutter of #1765 gets worse.** At form f with a miner, twice as many
runs have a tick longer than a frame.

## Browser check

Hardware GPU, seed 42, a Courier, systems 4, 1, 0, 5, 3 and 205 for forms a to f.
All six forms gave the same result:

| Flight | Result |
|---|---|
| At the carrier at 0.1 km/s, not solid | Passes through the centre |
| The same, solid | Stops 60 m from the centre, 30 damage |
| At the parked Lance at 0.1 km/s | Stops 52 m from it, 30 to 32 damage |
| At the carrier at 6 km/s | Stops at the hull; the ship is destroyed |
| Placed inside it | Flies out, no impact |
| Docking computer from beside the carrier, then launch | Docks and launches, no impact |

The computer docks in 71.5 to 76.8 s, against 68.7 to 74.5 s without the carrier. It
passes 0.47 to 0.54 km from the carrier's centre. The longest step took 10.7 to
15.1 ms, against 1.3 to 2.2 ms: this is the search again. Figures are in
`browser/after.json`.
