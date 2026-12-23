# Node #1437 — missing-shipment handovers

Settled by [missing freighter stage 1, D34](https://github.com/jcfischer/seelite/issues/563) and the principal's instruction to deliver autonomously.

Defaults applied from the node: ordinary salvage pricing for the cargo only, quoted once and saved before payment; rescue and recorder are named report outcomes with no cash; the claim lasts until return; ordinary salvage expiry is unchanged.

Choices made here:

- An operational lawful station is a market station (not a raider outpost) that is in operational condition, is not refusing the pilot by law and has not turned hostile. A single service outage does not block a handover.
- The survivor transfers by itself on docking. A failed save leaves a "Transfer survivor" button.
- The refinery posts the salvage pay when the pilot docks there with the tonne.
- A tonne returned before the shortage lands makes the shortage one tonne smaller when it does.

`tests/missing-shipment-handoff.test.ts` covers every order, an abandoned item, wrong station, outpost, hostile and witnessing ports, double action, the price, the shortage (outstanding, recovered, not yet applied), a failed write and retry, reload, death and no respawn.

`scripts/probe-requests.mjs` returns the tonne and recorder, reloads, recovers the pod, docks, reloads again and reads all three outcomes. 79 of 80 checks passed. The one red, "Communications carries the relayed report", is also red on an unmodified copy of the merge base. This is one probe, not the full suite.

After review round 1 the unit suite passed 9,372 tests across 562 files; the adopt-effects and shortage assertions came after that run and were covered by the affected tests. The changed-line mutation gate passed: six files, 350 mutants, zero survivors. The probe was re-run on the final source with the same result.

Hold merge for the principal: the Board and Journal show new text.

After review round 2 the rescue scheduling moved from `Game` into `ShipmentHandoverQueue`, tested against a real save store. The `requests` probe passed on that source.

After review round 3 only the rescue's own stale save reopens a failed rescue, and the probe waits on the queue's `saving` flag instead of the removed one. The `requests` probe passed 79 of 80 and then 80 of 80; the first red was "Communications carries the relayed report". The unit suite passed 9,377 tests across 562 files.
