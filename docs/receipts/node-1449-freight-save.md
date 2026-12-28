# Node #1449: outstanding loads, cursors and changed stocks

`GalaxyEnvelope.freight` is optional and absent until the first committed event.
The rules are in `src/freight-state.ts` and `commitFreight` in
`src/world-state.ts`. No game path calls it: node #1453 is the first producer.

## Fixtures

- Headless: `tests/freight-save.test.ts`, world seed `0x5ee11e`, one load of
  12 t Food and 2 kg Gold from system 3 to system 7, through `serializeSave` and
  `parseSave`, with a failing `memorySaveBackend` write and a death restore.
- Browser: `npm run probe:one -- save` (hardware renderer, seed 42), one load of
  12 t Food written to IndexedDB and booted by the game.

## Results

`probe-save.mjs`: 45/45 checks in 407.8 s, peak load 4.9 on 18 cores (`--only save`, partial run). The remaining PR smoke probes (`probe-boot.mjs`, `probe-live-cockpit.mjs`, `probe-production-boot.mjs`) passed in 351 s at peak load 4.1.

- With no industry policy the load is refused.
- The load boots before arrival exactly as committed, and again after its loss
  with provenance, cursor and the source difference of -12 t.
- Over 38 settled transfers the serialized world stayed between 5541 and 5545
  characters, with no load or station row left.

## Defaults

- One row per leg: a load is unique by carrier, instance, voyage and direction,
  and holds source, destination and title as committed.
- Title is one of the two ends of the route.
- A delivery leaves only the carrier's cursor. A lost load stays until it is
  recovered or written off.
- 256 rows per galaxy.
- New loads need `IndustryPolicy.freight` and production needs `manufacture`.
  A committed load settles with either off.
- A station difference cannot go below the market's quantity cap, so it can
  never describe negative stock.
