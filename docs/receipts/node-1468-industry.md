# Industrial balance review for #1428

The freight trial cuts the median pilot-facing local margin from 170.40 to
163.15 Cr. It also more than doubles the median guided save. Advancing one
industrial refinery by 30 days synchronously takes about a second on the test
host. Review catch-up and the market seed discrepancy before enabling this.
This measurement changes no game setting. #1427 and #1428 remain open.

## Replay corpus 1, world generator 11

From the reviewed checkout with dependencies installed, run

```sh
bun test tests/industry-balance.test.ts
bun scripts/measure-industry.ts > /tmp/1468-balance.json
node -e 'console.dir(require("/tmp/1468-balance.json").balance, {depth: 5})'
npm run probe:select -- --base origin/main --head HEAD
SEELITE_PROBE_RENDERER=hardware node scripts/measure-industry-frames.mjs
npm run probe:one -- shipyard
npm run probe:one -- outfitting
npm run probe:one -- station-route-traffic
```

Keep the browser runs separate on a quiet machine. The PR receipt records
hardware, observed timings, verification and raw evidence paths. The frame
instrument measures presentation intervals on a moving game clock at high
quality, 1440 × 900, DPR 2, AA off. It boots fresh pages in control, candidate,
candidate, control order, warms 60 frames and records 120 per block. Both start
at the first trade freighter's voyage 1 departure in system 2 of seed 47.
The candidate must still have that physical load. Compare the mean to 16.7 ms
and count intervals over 25 ms as late, using the navigation instrument's
reference values. This covers steady flight with freight in transit. The
synchronous catch-up measurement below covers a different cost.

### A route to try

Use the shipyard command above. Its isolated browser fixture grants the
required rungs, sets the internal yard switch and starts a Courier at seed 2
with 100,000 Cr and 3.5 t Alloys. In Shipyard, start a Freighter project and
deposit 1 t. Reload. At the other yard the same hull has no reservation.
Return to the original yard, deposit 2 t, inspect the outstanding 7 t and
the 0.5 t left in the hold, then buy the hull and reload. The probe captures
`yard-deposit.png`. There is no public activation URL.

For the price comparison, replay the headless test at seed 47, galaxy 0,
system 21, Shipyard. Begin each trial in a Courier with 500,000 Cr, top rungs
and reach granted. Buy the listed materials locally, order the Freighter with
hold use, reload, repeat the ticket and trade back for a Courier. Separately,
deposit 3 t Alloys, confirm cancellation, try to cancel again, and reclaim
one tonne three times across saves. Cash, trade credit, cargo basis and world
must match the save just before starting the project.

| Supply | Materials bought, Cr | Net yard bill, Cr | Round trip, Cr |
| --- | ---: | ---: | ---: |
| Default | 0 | 48,300 | −9,200 |
| Candidate shelf | 0 | 48,300 | −9,200 |
| Personal 3 t Alloys | 108 | 48,189 | −9,197 |
| Personal 10 t Alloys, 2 t Machinery, 1 t Computers | 500 | 47,781 | −9,181 |

All four get 62,100 Cr on Freighter resale. Depleting those shelves blocks
the unsupplied recipe only in the candidate. The grade E cargo scoop, docking
computer and rescue berth still fit. The separate `yard` catalogue comparison
covers 7 hulls and 164 module rows, including incompatible fits.

## Earnings and scarcity

The original top-level arms retain the unchanged clock and save equality
check. Use `balance.pairs` for the scheduled comparison. Each pair follows
the same six haulers out and back in galaxy 0. Only the candidate dispatches
12 loads with freight, recovery and manufacture enabled. At minute 30, start
each branch from the same scheduled checkpoint. Market arms use the matching
yard switch. This is a finite traffic sample, with no continuing departures
after the initial 12.

Fly 24 modelled ten-minute legs between the first sampled receiving station
with a local counterpart and that counterpart. Wait in five-minute steps
for damaged markets to reopen. At each departure choose the best currently
profitable legal tonne good that fits and is affordable. Sell at the actual
arrival price. Travel and waiting can erase a margin. All 192 refuel checks
per arm passed. No local pilot reached the 1,450 Cr docking computer.

The docked game seeds quotes with the world seed. Freight planning and the
original trade corpus use the system record seed. These affect shelf and
price draws. Reconcile the choice before tuning. For example, seed 1013904226
gains 2.70 Cr on the planning convention but loses 8.90 Cr on the cockpit
convention. Each pair of columns below is default then candidate, in Cr.

| Seed | System | Cockpit | Cockpit trial | Planning | Planning trial | Greedy route upgrade min, both |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2654435761 | 250 | 209.6 | 193.0 | 241.2 | 227.7 | 14.25 |
| 1013904226 | 25 | 130.1 | 121.2 | 114.7 | 117.4 | 29.58 |
| 3668339987 | 94 | 20.8 | 20.4 | 19.2 | 19.2 | 46.48 |
| 2027808452 | 36 | 180.7 | 172.9 | 317.8 | 292.2 | 13.38 |
| 387276917 | 52 | −14.3 | −14.3 | 0 | 0 | 31.80 |
| 3041712678 | 31 | 267.4 | 251.6 | 125.1 | 82.0 | 11.47 |
| 1401181143 | 146 | 633.1 | 612.6 | 496.3 | 487.9 | 51.00 |
| 4055616904 | 95 | 160.1 | 153.4 | 120.3 | 111.6 | 13.47 |

There were 85 versus 84 cockpit stockouts in 4,800 departure quotes per
arm. Six station-good pairs per arm were still out on the last visit.
Longest observed recovery between visits was 165 minutes in both arms at
seed 387276917. On the planning convention there were 85 versus 87 stockouts
and a 225-minute longest recovery. The legacy shipment deficit lasted up
to 110 minutes. A separate 56 t outbound ore shock at seed 47 left the
origin empty for the first two samples. The recovering shelf had 20 t after
60 minutes. With recovery disabled the shelf was still empty at 120 minutes.

The upgrade column isolates availability. Replay the greedy trader's first
hour of hops from 100 Cr with shopping off. At each stop use its accumulated
margin less fuel to try the grade E docking computer in u1 through Outfitting.
The first successful purchase takes a median 21.92 minutes. Both arms share
the income path by design. The original one-tonne guided eight-hour route
has median local and interstellar gross margins of −3.00 and −1.25 Cr in
both arms, before fuel.

Other earnings are per event. A sanctioned kill followed by docking banks
85 Cr, and first arrival and docking earn two exploration kinds and zero Cr.
At seed 47, system 2, 10 t of rich metallic ore sell for 102 Cr, and 10 t
of Machinery sell for 601 Cr in either arm. The baseline uses loose cargo.
The candidate takes the Machinery from the player-destroyed shipment and
refuses another recovery after sale and reload. These fixtures omit time
to mine or fight and the cost of legal consequences.

## Disruption and cost

At seed 47, system 59, losing 31 t Machinery to a raider cuts the next
refinery delivery from 32 to 28 t Alloys. The yard holds 69 t instead of
73. Replacing the Machinery before production or selling the missing 4 t
Alloys at the yard restores 73 t. Check `supplyStep` for the notice and
the empty downstream, return and unrelated notice lists.

The guided final save grows from a median 3,840 to 8,352 bytes. The largest
trial is 9,087 bytes at seed 2027808452. The separate freight-only sparse
replay uses at most four work units per batch. In `balance.month` one
industrial refinery instead ran 1,440 periods over 30 days, about 942 ms
in one headless sample versus 0.04 ms for the control. This synchronous
cost exceeds one frame many times over. Recheck on the target machine and
decide whether to bound this work before activation.
