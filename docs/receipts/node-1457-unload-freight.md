# Node #1457: freight settled at physical unloading

A completed docking credits the port that received the freight load. A missed
industrial delivery leaves its destination short against the intact control,
with no second stage 1 deficit. The internal industry switch stays absent in
play, so no new departure commits a freight load before node #1428.

## Reversible defaults

- Default: Treat the missing credit as the shortage for departures after freight activation, and keep the old deficit path for earlier losses, because a second charge would count one loss twice.
- Default: Snapshot legacy stock deficits on the first physical departure, because new stock movements must survive price-mark decay.
- Default: Retire unrecoverable loads into cumulative per-good cursor totals after the canister recovery window, because the cursor already prevents duplicate departure replay.
- Default: Replay unobserved committed legs with the production Traffic projectors, because an absent pilot must not strand a freight load or invent a departure.
- Default: Settle previously committed freight after its switch turns off, because a saved obligation must finish consistently.
- Default: Keep one bounded unload completion per resumed freight load, because the incident summary precedes docking and may retire first.
- Default: Keep the till's stock and price writes in one named world writer, because Holdings must adopt one outcome at the event clock.
- Default: Read an absent departure timestamp as negative infinity, because it cannot prove a later departure.
- Default: Cache replay projections under weak keys of immutable loads, because releasing a load should release its cache.

New save fields are optional. No migration is made.

- Default: Refuse a live receipt at a port other than the booked one, because the booked completion owns that freight load.

## Headless measurement

`bun scripts/measure-industry.ts` prints the `unloading` rows and throws on any
unaccounted tonne. Fixture: seed 47, system 2, local freighter
`2:station-trade/traffic-00`, origin `2:station-trade`, destination
`2:station-refinery`.

First outbound voyage, 56 t Metallic ore POOR:

| Arm | Carrier | Destination | Recovered | Lost | Unaccounted |
|---|---:|---:|---:|---:|---:|
| intact | 0 | 56 | 0 | 0 | 0 |
| pirate | 0 | 0 | 0 | 56 | 0 |
| player | 0 | 0 | 0 | 56 | 0 |
| partial | 0 | 0 | 20 | 36 | 0 |
| waiting | 56 | 0 | 0 | 0 | 0 |
| delayed | 0 | 56 | 0 | 0 | 0 |
| retry | 0 | 56 | 0 | 0 | 0 |

First bound Machinery delivery:

| Arm | Good | Destination | Recovered | Lost | Unaccounted |
|---|---|---:|---:|---:|---:|
| incident-intact | Machinery | 10 | 0 | 0 | 0 |
| incident-intact | Metallic ore POOR | 29 | 0 | 0 | 0 |
| stolen-resale | Machinery | 0 | 1 | 9 | 0 |
| stolen-resale | Metallic ore POOR | 0 | 0 | 29 | 0 |

The recovered Machinery tonne in `stolen-resale` is in stock at
`0:station-refinery`.

## Browser probes

Hardware lane, one probe at a time, after the merge of `origin/main` at
`6d3ead65`:

- `station-route-traffic`: 51/51 (`/tmp/n1457-route.log`). The real docking callback raised Metallic ore POOR at the destination from 28 t to 84 t with the switch off again, and a reload did not credit it twice.
- `missing-freighter`: 95/95 (`/tmp/n1457-mf.log`).

The selector expands this diff to the broad set. This node ran only these two
probes and claims no suite pass. It makes no visual judgement.

## Host gates

- `npm test`: 12,513 passed, 0 failed.
- `npm run test:mutation:changed`: the first run left two survivors on the incident guard in `src/settle-freight.ts`. A test added after the unit run fails against that mutant, and the rerun left 0 survivors in 755 mutants across 14 files. `tests/unload-freight.test.ts` was run alone with the added test: 61 passed.
- Typecheck, build, format, script lint, comment lint and launcher wiring passed.
