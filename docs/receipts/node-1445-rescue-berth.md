# Node #1445 — rescue berth

The optional Rescue berth is a size-one E-grade utility fitting. Equipment buys it through the existing stock and fit path. The Requests Journal offers explicit transfer to the berth and back to the sealed pod, including in flight. Safe handover clears the occupied place. The survivor remains incident custody and cannot become saleable cargo.

Default: One size-one E-grade utility option named Rescue berth, because one seat is the bounded entry option requested by the node.
Default: Cargo-scoop price and mass weights, zero continuous power draw and trade rung zero, because this reuses its entry cost and power class without altering existing fits.
Default: Its entry row is always available with the existing essentials, because a deterministic stock row makes the optional fitting accessible without changing other stock draws.
Default: Refuse hull exchange while a rescue berth is occupied, because explicit disembarkation or return to the pod gives the pilot a reversible way to exchange safely.
Default: Invalid or duplicate saved occupancy returns the survivor to the sealed pod without deleting custody, because the additive field must not strand a survivor when a checkpoint restores another fitting.

The optional berth slot is on the incident's pod record. Absent means the legacy sealed pod. No version bump or irreversible migration is required. Cargo capacity and carried mass are projected separately, including the flown mass and Equipment handling preview. The pilot's escape pod remains its own fitting. Occupied fitting replacement and removal are refused by the commerce operation and reflected in Equipment.

## Verification

TDD: `tests/rescue-berth.test.ts` first failed on the missing mass projection export. Six production-interface cases cover transfer, repeat and capacity refusal, a no-fitting control, stock and purchase, occupied commerce refusals, load/checkpoint reconciliation and separate escape-pod preservation. The durable case injects a failed write, commits boarding, reads the live record back, commits landing and reads the checkpoint back.

Focused rescue suite: 6 passed, 43 assertions. Existing rescue/handover/save-model and catalogue/outfitting tests were exercised during implementation. Typecheck, build, formatting and ESLint checks passed during implementation; final full-suite and browser results follow below.

Browser contract: `scripts/lib/probe-rescue-berth.mjs` is called by the existing outfitting launcher. It uses seed 47, system 2, the reproducible incident helper, and actual Equipment and Journal controls. It fits the berth, transfers the held survivor in flight, checks the one-tonne gain, reloads, checks occupied removal disclosure and withheld removal, explicitly disembarks, and removes the empty fitting. Placement suppresses automatic handover only during the final dock fixture so the occupied Equipment state and explicit landing control can both be observed. This is a contract fixture, not an uninterrupted rescue voyage. The existing missing-freighter voyage probe remains separate.

Probe selection was inspected with `npm run probe:select -- --base origin/main --head HEAD`. Only the node-required outfitting probe is run by this worker. The supervisor owns the reviewed-head smoke gate and Sage review after creating the PR; this worker is forbidden to open or comment on a PR. Visual approval and approval of the changelog sentence remain with the principal.

Comment slice: one narration comment removed from station stock; its row-keyed seeded draw remains in code, and the historical catalogue/stock hashes still assert existing rows unchanged. ESLint suppression count falls from 5 to 4. Independent read-only reviewer `/root/comment_slice_review` returned PASS with no scope or correctness findings, no restoration, no application edits and no additional encoding needed.

Final headless run (once, per worker SOP): 9,838 passed and two stale structural expectations failed across 587 files, 903.64 seconds. Both expectations were corrected: the world-writer allowlist now includes berth reconciliation, and the long-range tank's historical hash excludes the newly added berth while retaining its old hashes for every pre-existing row. Their targeted reruns passed (28 wiring tests and 12 long-range-tank tests). After the browser exposed the pending-save console cache, the refresh was corrected and 42 affected rescue/wiring/cockpit tests passed. The final typecheck and build passed. Logs: `/tmp/berth-full-test.log`, `/tmp/berth-wiring-test.log`, `/tmp/berth-tank-test.log`, `/tmp/berth-refresh-tests.log`, `/tmp/berth-tsc-final.log`, `/tmp/berth-build-final.log`.
