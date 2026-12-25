# Node #1619: ring ice and water

## What was built

- **Deposit.** A silicate-class ring fragment is ice. Metallic, gold, platinum
  and gem fragments yield ore as before.
- **Conversion.** 5 t of ice give 4 t of water. Expected water is
  `floor(surface tonnes × 4 / 5)`. Water leaves as whole tonnes; sub-tonne cut
  progress is kept while the laser stays on the same rock.
- **Rate.** Fired laser rate (t/s of rock) × the grade's ore share × 4/5.
  A size 1 grade E laser: 0.1 × 0.5 × 0.8 = 0.04 t/s of water.
- **Depletion.** A fragment's row gains a `water` debit, recovering at the same
  10 t/h as ore. `surface` and `deep` debits are untouched, so the drill still
  takes the silicate core and saved ore depletion reads as before.
- **Save.** Schema 25 admits Water cargo, its accounting pool and the `water`
  debit. Older records load unchanged; a record below 25 carrying any of the
  three is refused.

## Proposed balance, for review

Water asks, before the station's bid cut: refinery 8 Cr/t (propellant),
shipyard 7 Cr/t (life support), trade 5 Cr/t. The price does not move with
economy or epoch. Selling lowers it through the ordinary deficit response.
No shelf: water cannot be bought, so it has no buy-and-resell loop.

Measured at DIANINCE (seed `0x5ee11e`, system 9,
economy 1, TL 10, bid cut 19.6 %), averaged over 48 market epochs with no
deficit. "Ore mix" weights every raw ore bid by the charted field's family and
grade odds.

| Station | Water Cr/t | Ore mix Cr/t | Silicate STD | Metallic STD | Gold STD |
| --- | --- | --- | --- | --- | --- |
| refinery | 6.40 | 4.09 | 1.35 | 4.36 | 10.85 |
| shipyard | 5.60 | 4.26 | 1.55 | 4.17 | 11.43 |
| trade | 4.00 | 4.19 | 1.47 | 4.24 | 11.22 |

Net credits at the refinery. Mining and selling cost no credits, so net is the
sale. Times are extraction only, size 1 grade E laser.

| Run | Per tonne | Per trip | Extraction time | Cr/s |
| --- | --- | --- | --- | --- |
| Courier, water, 20 t | 6.40 | 128 | 500 s | 0.26 |
| Courier, ore mix, 20 t | 4.09 | 82 | 400 s | 0.20 |
| Courier, gold STD, 20 t | 10.85 | 217 | 400 s | 0.54 |
| Longwall, water, 40 t general hold | 6.40 | 256 | — | — |
| Longwall, ore mix, 3,000 t skips | 4.09 | 12,270 | — | — |

Water beats an average raw ore load and trails a precious one. It does not
compete with a Longwall ore run. Ore refined at a refinery is worth more than
the raw figures above.

## Evidence

- `tests/ring-water.test.ts`: conversion, catalogue, demand, hold and mass,
  sale, save round-trip and pre-water load, death, a failed and a repeated
  commit, survey line, extraction, depletion.
- `scripts/probe-ring-water.mjs`: survey, mining, hold, docking, market sale and
  reload in the running game. Captures go to `/tmp/seelite-1619-ring-water`
  and are not committed.
