# Missing shipment loss — node #1431

Authority: [Missing freighter, stage 1](https://github.com/jcfischer/seelite/issues/563), D34, and the principal's instruction to deliver autonomously, as carried in the node's build brief.

Default: One event per galaxy, because that is the stated stage 1 proof boundary.
Default: Distant losses only; a materialised, nearby or engaged carrier cancels the reservation, because a pilot must never see a silent disappearance.
Default: The sealed pod's initial label is “Freighter survivor”, because this slice introduces no authored survivor identity.

Local entry reserves the existing selector's first qualifying operational voyage. Its bound deadline joins world-clock boundaries. At that deadline the carrier's instance, operational state and projected voyage are checked again. The live game also checks engagement, materialisation, distance and its player-arbitrated route. Cancellation frees the galaxy slot for a later entry.

A successful loss applies the ordinary non-player traffic destruction and scheduled replacement. The incident retains the original key, instance and voyage, its projected position, pirate damage, and an incomplete observation with an unidentified attacker. It writes no player knowledge, market charge, offence, combat credit or loose cargo. Replacement leaves the incident intact, including after resolution. Old incident rows without wreck facts remain readable.

Verification:

- The new `tests/missing-shipment-loss.test.ts` covers reservation, save round trips, short ticks versus a large catch-up through replacement, destruction/diversion/replacement cancellation, jump away and back, and resolution.
- The focused shipment, import-cycle and world-wiring run passed 83 tests. The final narrower shipment rerun passed 34 tests.
- The single full `npm test` run completed in 750.55 seconds: 9,146 passed and three stale extracted-Game fixture failures: two in `tests/field-contact.test.ts` and one in `tests/traffic-contents-cache.test.ts`. Their fixtures now bind the new production clock hook and reservation dependencies. Focused reruns passed all 28 field-contact/frame tests and the traffic cache test; the strengthened world-wiring rerun passed 28 tests. The worker does not repeat the full command; the supervisor reruns it on the committed tree.
- Typecheck, production build, formatting, script lint and comment lint passed.
- The extended station-route-traffic GPU probe passed on Apple M5 Pro / ANGLE Metal (1/1 selected probes, 38 seconds; 136 probes excluded). It exercises the actual game clock, confirms one disappearance while unrelated traffic continues, checks unchanged commander rewards, and cancels a nearby loss.

Evidence logs are outside the repository: `/tmp/node1431-focused.log`, `/tmp/node1431-focused2.log`, `/tmp/node1431-full-test.log`, `/tmp/node1431-probe.log`, `/tmp/node1431-selection.log`, and `/tmp/node1431-build.log`.

The worker does not open a PR. The supervisor owns PR Sage rounds and the final PR smoke gate. A local Claude audit attempt returned no findings before it was stopped; it is not claimed as a Sage pass. No rendering or authored visual change is included; merge remains the principal's action.
