# Freight planned from origin stock and destination demand (node #1444)

## What runs

`src/freight-plan.ts` is reached only under `IndustryPolicy.freight`, which the
game never passes. A new missing-shipment reservation under that switch takes its
cargo line from the plan. `docs/specs/economy-trade.md` §12 has the rules.

## Fixtures

- Tests: seed 47, system 2 (one trade station, one refinery), in
  `tests/freight-plan.test.ts` and `tests/missing-shipment-plan.test.ts`.
- Measurement: `bun scripts/measure-industry.ts`, key `freight`: the first two
  seeds of `worldSeeds`, snapshot at 600 s.

## Results

| Seed | System | Voyage legs listed | Planned | Skipped |
|---|---|---|---|---|
| 2654435761 | 1 | 20 | 6 | 14 noncommercial; 3 of the planned flew empty for no demand |
| 1013904226 | 1 | 30 | 4 | 24 noncommercial, 2 in progress; 1 of the planned flew empty for no demand |

Real refinery example, seed 2654435761: `1:station-trade` to
`1:station-refinery` loads 34 t Metallic ore POOR and 26 t Metallic ore STD.

## Browser probe

`npm run probe:one missing-freighter`: 78/78 checks, on the first commit of the
branch. This is a partial run, not the smoke gate or the full suite.

## For the review at #1428

- Ore grades count as metallic ore, and a fresh refinery is short of nothing, so
  ore often fills the hold before Machinery. A voyage that carries only ore is
  never picked for a missing shipment, whose line must be a market commodity.
- A kind of demand with no shortfall (Machinery at a refinery) is bounded only by
  hold and origin stock.
