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

The station structure that nodes #1538, #1539 and #1543 added leaves the carrier where
it was. At all six forms its distance to the station's solids, the corridor and the
lines from the Traffic holds is the same as before them (`scripts/place.ts`). The
nearest station solid is 597 m away, at form a.

## Docking computer

399,600 pairs of runs on main with #1765: six trade forms, nine admitted hulls, forms d
and f with three assembly seeds, each start flown with and without the carrier. "Open"
means that the ship starts outside every solid and touches nothing. Figures are in
`after-1765/data/`.

| Starts | Pairs | Lost | Lost, open | Open: let go | Open: hit the carrier | Open: failed entry | Won |
|---|---|---|---|---|---|---|---|
| At rest, 0.5 to 12 km, step 0.05 s | 64,800 | 16 | 1 | 1 | 0 | 0 | 14 |
| The same, step 1/60 s | 64,800 | 9 | 1 | 1 | 0 | 0 | 8 |
| At rest, uneven steps | 43,200 | 34 | 6 | 3 | 0 | 3 | 25 |
| 0.5 km/s towards the station | 32,400 | 27 | 11 | 3 | 8 | 0 | 69 |
| 1 km/s towards the station | 32,400 | 5 | 5 | 5 | 0 | 0 | 15 |
| At rest, 0.15 to 0.9 km from the carrier | 54,000 | 1,175 | 206 | 202 | 3 | 1 | 0 |
| 0.1 km/s towards the carrier, from 0.3 to 0.9 km | 32,400 | 244 | 244 | 244 | 0 | 0 | 0 |
| 0.5 km/s towards the carrier, from 0.5 to 2.5 km | 43,200 | 623 | 623 | 623 | 0 | 0 | 8 |
| 1 km/s towards the carrier, from 1.5 to 5 km | 32,400 | 75 | 75 | 74 | 0 | 1 | 19 |

"Lost" docks without the carrier and not with it. "Won" is the reverse. "Let go"
means that the computer finds no way out and hands the ship back. Of the 2,208 lost
runs, 2,110 are let go, 93 hit something and 5 fail at the entrance. All are in
`after-1765/data/lost-runs.tsv`, each with its start, outcome and cause.

**Twelve open starts hit the carrier**, so the criterion "no open start hits the
carrier" is not met to the letter:

- **Too late to stop (9).** Form a, every hull, one direction: the ship starts
  54 m from the carrier, already flying at it at 0.5 km/s. It hits after 0.1 s. One of
  them was let go without the carrier, so it is not among the lost runs.
- **Turning beside the hull (3).** Form f, raider, one start under three seeds.
  The ship starts at rest with its centre 30 m from the hull and touches it at
  5 m/s after 0.07 s.

When the carrier appears during the flight: 32,400 runs from 1.4 to 5 km had no open
hit. Of 32,400 from 0.3 to 0.9 km of the carrier, 29 open runs hit it, all within
0.13 s of its appearance.

**Accepted by the principal on 2026-12-31:** the 12 hits, the 29 where the carrier
appears beside the ship, and the lost runs, at the figures of the first sweep.

**Against the first sweep**, which was flown before #1765: three open starts that flew
into the carrier after stopping beside it now dock (form b with miner and raider, form e
with freighter). The fault was in the search and is fixed in #1765. The lost runs were
2,209. The other changed outcomes are at starts inside the station or touching it, with
and without the carrier alike, except one where the carrier appears mid-flight.

Five open runs reach the entrance and fail a check there, at form d with a Courier
(three seeds), form b with a tug, and one at 1 km/s. The cause is not known. The first
two were flown again with the start moved by 1 cm to 10 m, and docked every time.

Causes of the lost runs: the carrier stands in the way in 2,144. In 64 the ship is
far from it, but the carrier widens the drum inside which an exit must be rehearsed.

Time to dock, where both runs dock: median change 0 s; 99 of 100 change by less than
12 s; the worst is 28 s slower.

The corridor, the lines from the Traffic holds, the launch path and a held launch
are clear of the carrier at every trade form. Tests hold all four.

## Cost

One tick of the player's flight, headless, median:

| Distance from the carrier | With it | Without |
|---|---|---|
| 0.12 km | 0.033 to 0.046 ms | 0.005 to 0.010 ms |
| 0.4 km | 0.005 to 0.009 ms | 0.005 to 0.009 ms |
| 1 and 3 km | 0.005 to 0.007 ms | 0.005 to 0.007 ms |

The docking computer's search, headless at 1/60 s, on main with #1765:

| Starts | Runs that search, without → with | Median searching tick | 99th percentile |
|---|---|---|---|
| a, Courier, round the station | 120 → 232 of 720 | 0.4 → 0.4 ms | 1.7 → 2.2 ms |
| b, freighter, round the station | 72 → 133 of 720 | 1.0 → 0.7 ms | 4.7 → 4.8 ms |
| e, Courier, round the station | 104 → 127 of 720 | 0.7 → 0.6 ms | 4.3 → 4.9 ms |
| f, miner, round the station | 434 → 434 of 720 | 0.8 → 0.9 ms | 3.4 → 3.7 ms |
| a, Courier, round the carrier | 10 → 288 of 480 | 0.4 → 0.3 ms | 2.7 → 1.5 ms |
| f, miner, round the carrier | 7 → 352 of 480 | 0.3 → 0.7 ms | 1.2 → 2.6 ms |

The machine was busy (load 13 to 22), so the slowest ticks by the clock, up to 70 ms, are
pauses of the process. In all six cases with the carrier, each of the later ticks over
16.7 ms had 5.5 ms of processor time or less. The first search tick of a fresh process
took 5.3 to 23.6 ms, within the 27 ms the principal accepted for #1765.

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
passes 0.47 to 0.54 km from the carrier's centre. The longest flight step, with the
search beside the solid carrier in it, took 9.4 to 13.7 ms, against 1.6 to 2.4 ms without.
Figures are in `after-1765/browser/after-1765.json`.

## Frame times beside the solid carrier

The flights above step the game by script. Here the game's own animation loop flew, on
the GPU lane at 1280 by 800, from the twelve starts round the carrier whose busiest
search tick rehearses the most flight. A frame is late when it takes over one and a half
times the usual frame of about 11 ms. The control is the same ship at rest with the
computer off.

| Case, carrier solid | Searching frames | Late while searching | Late, control | Longest while searching | Longest, control | Search per frame, median and worst |
|---|---|---|---|---|---|---|
| a, Courier | 80 | 8.8 % | 12.2 % | 27.4 ms | 27.3 ms | 0.7, 3.7 ms |
| b, freighter | 158 | 11.4 % | 16.3 % | 27.4 ms | 42.6 ms | 1.7, 10.4 ms |
| f, miner | 117 | 16.2 % | 14.3 % | 27.3 ms | 42.0 ms | 1.9, 5.3 ms |

The search beside the carrier does not make frames late more often than the ship at
rest does. No search took over 16.7 ms, and there were no impacts and no page errors.

- **No pair to compare with.** With the carrier not solid, only 2 of the 36 runs searched
  at all, for 11 frames. That is why the control is the comparison.
- **Thirteen of the 36 solid runs were cut short** after one or two searching frames,
  because the clearance ran out. The script jumps the clock to bring the carrier back,
  and a clearance from the run before was then about to lapse. The 23 runs that were
  not cut have 341 of the 355 searching frames. Their late shares are 9.2 %, 11.8 % and
  16.1 %.
- Solid was measured before not solid at every start, so warm-up would count against
  the solid case.

Figures are in `after-1765/browser/carrier-frames.json`.
