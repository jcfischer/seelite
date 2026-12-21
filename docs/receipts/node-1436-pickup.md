# Node #1436 — missing-shipment pickup

Settled by [missing freighter stage 1, D34](https://github.com/jcfischer/seelite/issues/563) and the principal's instruction to deliver autonomously. Defaults: one named survivor per sealed pod, one whole tonne from the bound real manifest under the refinery claim, the remainder lost, and a recorder that is information rather than cargo mass.

The incident's item states remain the only custody source. Recovery changes a wreck item to held; the existing world save and death restoration carry that state. The hold, flight mass, commerce, hull transfer and refinery capacity project physical held items alongside entrusted request cargo. Nothing is added to owned goods, sale inventory, commodity accounting or ordinary death drops. Existing saves need no migration.

All three tethers use the production scoop's fitted range, relative speed and energy admission, with the usual flying/non-cruise restriction. Production has no separate shield-state admission rule. A data pickup spends the normal scoop energy charge while adding zero tonnes. Recorder text reads the saved loss time and incomplete incoming-fire observation; it supplies no attacker identity or contact and leaves existing loss facts intact.

`tests/missing-shipment-pickup.test.ts` exercises every pickup order, whole-item refusal, near-full and full holds, no gear, insufficient charge, speed/range refusal, duplicates, stale contacts, leaving cargo behind, save round trips, death custody, mass, sale and hull transfer. The live extension of `scripts/probe-derelict.mjs` flies approaches with insufficient room, recovers what fits, reloads the envelope and checks both hold and remaining tethers.

The focused hardware derelict run passed (1/1); this is selected coverage, not a full probe-suite pass. Typecheck, formatting, ESLint and production build passed during implementation. Final gate results are recorded below when their foreground runs finish.

Sage review belongs to the supervisor's PR stage: this worker is forbidden to push or open a PR. Hold merge for the principal's judgement of the visible hold text and the changelog sentence.
